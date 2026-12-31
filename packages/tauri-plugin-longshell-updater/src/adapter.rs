//! Tauri's updater, behind [`crate::Updater`].
//!
//! Everything that is a decision is in `path.rs` and nothing here: this file
//! carries a decision out. It exists so that `path.rs` can be read, and
//! driven by a test, without a network and without Tauri.
//!
//! **Bounded, and off the main thread.** Tauri's updater is async and
//! [`crate::Updater`] is not, so each call spawns one future on the app's
//! async runtime and waits for it here with a budget. The caller is a
//! blocking thread, so no frame, no keystroke and no save ever waits on a
//! socket. When the budget runs out the attempt is abandoned and reported as
//! offline. There is no second try.
//!
//! **A fault in the configuration is an update that is unavailable, never an
//! app that does not launch.** So is an update address on a host the app does
//! not allow.

use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Runtime, Url};
use tauri_plugin_updater::{Error as PluginError, Update, UpdaterExt};

#[cfg(target_os = "linux")]
use crate::appimage_replace;
#[cfg(target_os = "macos")]
use crate::bundle_replace;
#[cfg(windows)]
use crate::windows_install;
use crate::{InstallerType, Release, Settings, ThisCopy, UpdateFault, Updater};

/// The whole budget for one check: connect, request and read.
///
/// Short on purpose. A blocked host, a sign-in page or a firewall that drops
/// the connection must cost a background thread ten seconds and the person
/// nothing: the pane is not waiting on it and neither is anything else.
const CHECK_BUDGET: Duration = Duration::from_secs(10);

/// The budget for the download, which is a real file over a real connection
/// and is bounded rather than short.
const DOWNLOAD_BUDGET: Duration = Duration::from_secs(600);

/// One frame of a download, or its end.
///
/// One channel rather than two, so the waiting thread has a single thing to
/// wait on and a partial download cannot outlive the result that ended it.
enum DownloadEvent {
    Chunk(u64, Option<u64>),
    Done(Result<Vec<u8>, UpdateFault>),
}

/// Tauri's updater, holding what the two presses need between them.
struct TauriUpdater<R: Runtime> {
    app: AppHandle<R>,
    settings: Arc<Settings>,
    /// The installed app this process is running out of, if it can replace
    /// itself.
    #[cfg_attr(not(any(target_os = "macos", target_os = "linux")), allow(dead_code))]
    installed_at: Option<std::path::PathBuf>,
    /// On Windows, the installer that put this process's program where it is.
    #[cfg_attr(not(windows), allow(dead_code))]
    installed_by: Option<InstallerType>,
    /// What the last successful check found. Kept because `download` needs
    /// Tauri's own object and not merely the version.
    pending: Mutex<Option<Arc<Update>>>,
    /// The verified bytes, waiting for the second press.
    downloaded: Mutex<Option<Vec<u8>>>,
}

/// The update addresses the app set: in Rust, or in `plugins.updater` of its
/// Tauri configuration. An address that cannot be read is `None`, which no
/// host allows.
fn update_addresses<R: Runtime>(app: &AppHandle<R>, settings: &Settings) -> Vec<Option<Url>> {
    let set_in_rust = settings.update_addresses.clone();
    let addresses = set_in_rust.unwrap_or_else(|| {
        app.config()
            .plugins
            .0
            .get("updater")
            .and_then(|updater| updater.get("endpoints"))
            .and_then(|endpoints| endpoints.as_array())
            .map(|endpoints| {
                endpoints
                    .iter()
                    .map(|endpoint| endpoint.as_str().unwrap_or_default().to_owned())
                    .collect()
            })
            .unwrap_or_default()
    });
    addresses
        .iter()
        .map(|address| Url::parse(address).ok())
        .collect()
}

/// Whether the app set a public key: in Rust, or in `plugins.updater` of its
/// Tauri configuration. Without one no download could ever be verified.
fn has_public_key<R: Runtime>(app: &AppHandle<R>, settings: &Settings) -> bool {
    let key = settings.public_key.clone().or_else(|| {
        app.config()
            .plugins
            .0
            .get("updater")
            .and_then(|updater| updater.get("pubkey"))
            .and_then(|key| key.as_str())
            .map(str::to_owned)
    });
    key.is_some_and(|key| !key.trim().is_empty())
}

/// The updater for this process, or `None` when there is none.
///
/// `None` is the honest answer each time: a copy that cannot update itself
/// has nothing to ask for, and neither has one with no address, no public
/// key, no usable configuration, or an address on a host the app does not
/// allow. Each
/// reaches the pane as `unavailable`, and none makes a request.
pub(crate) fn attach<R: Runtime>(
    app: &AppHandle<R>,
    settings: Arc<Settings>,
    copy: &ThisCopy,
    transport_started: bool,
) -> Option<Arc<dyn Updater>> {
    let (installed_at, installed_by) = match copy {
        ThisCopy::Development => return None,
        ThisCopy::ChecksOnly => (None, None),
        ThisCopy::Installed(at) => (Some(at.clone()), None),
        ThisCopy::InstalledBy(installer, folder) => (Some(folder.clone()), Some(*installer)),
    };
    if !transport_started {
        settings.report("the updater's configuration could not be read, so updates are off");
        return None;
    }
    let addresses = update_addresses(app, &settings);
    if addresses.is_empty() {
        return None;
    }
    // An address and no key would offer a check and a download that can
    // never be verified. A key that is there and wrong is not caught here:
    // the download fails its check, and is thrown away.
    if !has_public_key(app, &settings) {
        settings.report("the app set an update address and no public key, so updates are off");
        return None;
    }
    for address in &addresses {
        let host = address.as_ref().and_then(|address| address.host_str());
        if !settings.allows(host) {
            settings.report(&format!(
                "an update address is on a host the app does not allow ({}), so updates are off",
                host.unwrap_or("none")
            ));
            return None;
        }
    }
    // Built and dropped: this asks whether the configuration is usable at
    // all, before anything has been promised to a person. A builder is cheap
    // and makes no request.
    if let Err(error) = app.updater_builder().build() {
        settings.report(&format!(
            "the updater could not be set up ({error}), so updates are off"
        ));
        return None;
    }
    // Whatever an install that was cut short left beside the app, collected
    // on a blocking thread so launch never waits on a directory listing.
    #[cfg(target_os = "macos")]
    if let Some(bundle) = installed_at.clone() {
        let names = settings.leftovers;
        tauri::async_runtime::spawn_blocking(move || bundle_replace::sweep(&bundle, names));
    }
    #[cfg(target_os = "linux")]
    if let Some(appimage) = installed_at.clone() {
        let names = settings.leftovers;
        tauri::async_runtime::spawn_blocking(move || appimage_replace::sweep(&appimage, names));
    }
    Some(Arc::new(TauriUpdater {
        app: app.clone(),
        settings,
        installed_at,
        installed_by,
        pending: Mutex::new(None),
        downloaded: Mutex::new(None),
    }))
}

impl<R: Runtime> Updater for TauriUpdater<R> {
    fn check(&self) -> Result<Option<Release>, UpdateFault> {
        let app = self.app.clone();
        let found = attempt(CHECK_BUDGET, async move {
            let builder = app.updater_builder();
            // In place of Tauri's step before the app ends, which hides every
            // window before the installer is started: if it then does not
            // start, the app would be left with none. This one makes the
            // app's last writes. It asks nothing, since an answer given here
            // would have nowhere to go.
            #[cfg(windows)]
            let builder = builder.on_before_exit(longshell_core::make_last_writes);
            let updater = builder
                .timeout(CHECK_BUDGET)
                .build()
                .map_err(|error| fault_of(&error))?;
            updater.check().await.map_err(|error| fault_of(&error))
        })?;

        let release = found.as_ref().map(release_of);

        // A new answer retires the old download: what was verified was the
        // file the previous answer named. A check that comes back with the
        // same release retires nothing, and the difference matters. If this
        // cleared the bytes every time while `path.rs` cleared its own
        // `downloaded` flag only when the release changed, a check landing
        // between the two presses would leave the flag true and the bytes
        // gone, and the restart would fail as a download that had in fact
        // succeeded.
        //
        // The comparison is over `Release`, which is the same value and the
        // same `PartialEq` that `path.rs` decides with. Comparing Tauri's
        // own `Update` instead would be a second rule over richer data: its
        // date is a whole date and time where a `Release`'s is the day, so a
        // release published again at a different hour would clear the bytes
        // here and leave the flag true there.
        {
            let pending = self.pending.lock().expect("update pending lock");
            if pending.as_ref().map(|update| release_of(update)) != release {
                *self.downloaded.lock().expect("update download lock") = None;
            }
        }

        *self.pending.lock().expect("update pending lock") = found.map(Arc::new);
        Ok(release)
    }

    fn download(&self, progress: &mut dyn FnMut(u64, Option<u64>)) -> Result<(), UpdateFault> {
        let pending = self
            .pending
            .lock()
            .expect("update pending lock")
            .clone()
            .ok_or(UpdateFault::CorruptDownload)?;

        // The update server names the file, so the file's address is checked
        // too, before anything is asked of it.
        let host = pending.download_url.host_str();
        if !self.settings.allows(host) {
            self.settings.report(&format!(
                "the update is on a host the app does not allow ({}), so it was not downloaded",
                host.unwrap_or("none")
            ));
            return Err(UpdateFault::Blocked);
        }

        let fetched = Arc::clone(&pending);
        let (sender, receiver) = mpsc::channel();
        let frames = sender.clone();
        tauri::async_runtime::spawn(async move {
            let mut received: u64 = 0;
            let downloaded = pending
                .download(
                    |chunk, total| {
                        received += chunk as u64;
                        let _ = frames.send(DownloadEvent::Chunk(received, total));
                    },
                    || {},
                )
                .await
                .map_err(|error| fault_of(&error));
            let _ = sender.send(DownloadEvent::Done(downloaded));
        });

        loop {
            match receiver.recv_timeout(DOWNLOAD_BUDGET) {
                Ok(DownloadEvent::Chunk(received, total)) => progress(received, total),
                Ok(DownloadEvent::Done(Ok(bytes))) => {
                    // Verified, and nothing is on disk yet. A file this copy
                    // may not install is dropped here, so the restart is
                    // never offered.
                    self.may_install(&bytes)?;
                    // A check may have found another version meanwhile. The
                    // bytes and the version they are of are kept together.
                    *self.pending.lock().expect("update pending lock") = Some(fetched);
                    *self.downloaded.lock().expect("update download lock") = Some(bytes);
                    return Ok(());
                }
                // The partial file is dropped with the future. The installed
                // app was never touched.
                Ok(DownloadEvent::Done(Err(fault))) => return Err(fault),
                Err(RecvTimeoutError::Timeout) => return Err(UpdateFault::CorruptDownload),
                Err(RecvTimeoutError::Disconnected) => return Err(UpdateFault::CorruptDownload),
            }
        }
    }

    fn install(&self) -> Result<(), UpdateFault> {
        // Nothing was checked, so nothing can have been downloaded for it.
        if self.pending.lock().expect("update pending lock").is_none() {
            return Err(UpdateFault::CorruptDownload);
        }

        self.replace_bundle()
    }

    fn install_ends_the_app(&self) -> bool {
        cfg!(windows)
    }

    /// macOS and Linux have the app replaced in place and the process still
    /// running the old one, so the relaunch is this plugin's to do. `restart`
    /// never returns. On Linux, Tauri starts the AppImage's file again, which
    /// is the new version by then.
    ///
    /// It is called with new saves held off. Called from a blocking thread,
    /// as it is, Tauri's restart asks the main thread to exit and waits: the
    /// exit event runs there, which is where an app makes its last writes.
    fn restart(&self) -> Result<(), UpdateFault> {
        self.app.restart();
    }
}

impl<R: Runtime> TauriUpdater<R> {
    /// Tauri's updater verified these bytes, and putting them in place is
    /// this plugin's. Tauri's own install can lose the bundle in three ways
    /// that this replacement cannot.
    #[cfg(target_os = "macos")]
    fn replace_bundle(&self) -> Result<(), UpdateFault> {
        let bundle = self
            .installed_at
            .as_deref()
            .ok_or(UpdateFault::InstallFailed)?;
        // `install` is reached on a blocking thread, so the prompt waiting
        // for the main thread to answer is a wait and not a deadlock.
        let app = self.app.clone();
        let prompt = longshell_core::privileged::MainThreadPrompt::new(move |job| {
            app.run_on_main_thread(job)
                .map_err(|error| error.to_string())
        });
        install_keeping_bytes(&self.downloaded, |bytes| {
            bundle_replace::replace(bytes, bundle, self.settings.leftovers, &prompt)
                .map_err(|error| install_fault_of(&self.settings, &error))
        })
    }

    /// Tauri's updater verified these bytes, and putting them in place is
    /// this plugin's. Tauri's own install moves the AppImage away and then
    /// writes the new one at its path, which leaves part of a file there if
    /// it is cut short. This replacement cannot.
    #[cfg(target_os = "linux")]
    fn replace_bundle(&self) -> Result<(), UpdateFault> {
        let appimage = self
            .installed_at
            .as_deref()
            .ok_or(UpdateFault::InstallFailed)?;
        install_keeping_bytes(&self.downloaded, |bytes| {
            appimage_replace::replace(bytes, appimage, self.settings.leftovers)
                .map_err(|error| install_fault_of(&self.settings, &error))
        })
    }

    /// Has Tauri's updater write the verified bytes to a new folder in the
    /// person's temporary files, make the app's last writes, and start them as
    /// an installer. If the installer starts, the process ends inside this
    /// call and it never returns. It is called with new saves held off.
    #[cfg(windows)]
    fn replace_bundle(&self) -> Result<(), UpdateFault> {
        let pending = self
            .pending
            .lock()
            .expect("update pending lock")
            .clone()
            .ok_or(UpdateFault::CorruptDownload)?;
        install_keeping_bytes(&self.downloaded, |bytes| {
            windows_install::may_write_the_installer()
                .map_err(|why| install_fault_of(&self.settings, &why))?;
            pending.install(bytes).map_err(|error| {
                let why = format!("the installer did not start: {error}");
                install_fault_of(&self.settings, &why)
            })
        })
    }

    /// No other system installs, and a copy there is refused before it gets
    /// here.
    #[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
    fn replace_bundle(&self) -> Result<(), UpdateFault> {
        Err(UpdateFault::InstallFailed)
    }

    /// Whether a verified download is one this copy can install. On Windows it
    /// must be an installer of the type that installed this copy. Elsewhere
    /// the replacement reads the file itself.
    fn may_install(&self, bytes: &[u8]) -> Result<(), UpdateFault> {
        #[cfg(windows)]
        {
            let installed_by = self.installed_by.ok_or(UpdateFault::InstallFailed)?;
            windows_install::same_type(bytes, installed_by)
                .map_err(|why| install_fault_of(&self.settings, &why))?;
        }
        #[cfg(not(windows))]
        let _ = bytes;
        Ok(())
    }
}

/// Runs one future on the app's async runtime and waits for it here, once.
///
/// The wait is a blocking thread's to make: the commands hand these calls to
/// `spawn_blocking`, so nothing that draws a frame is on this stack. A budget
/// that runs out is reported as offline rather than retried, which is the whole
/// of the retry policy.
fn attempt<T, F>(budget: Duration, future: F) -> Result<T, UpdateFault>
where
    F: std::future::Future<Output = Result<T, UpdateFault>> + Send + 'static,
    T: Send + 'static,
{
    let (sender, receiver) = mpsc::channel();
    tauri::async_runtime::spawn(async move {
        let _ = sender.send(future.await);
    });
    match receiver.recv_timeout(budget) {
        Ok(result) => result,
        Err(_) => Err(UpdateFault::Offline),
    }
}

/// What one of Tauri's releases is, in this plugin's own words.
///
/// One function rather than a mapping at each call site, because `check` both
/// returns this value and decides against it whether the cached download still
/// belongs to the release on offer, and `path.rs` decides the same question
/// over the same type with the same `PartialEq`.
fn release_of(update: &Update) -> Release {
    Release {
        version: update.version.clone(),
        // `Date`'s own spelling is the ISO one, which is what the pane formats
        // from and what the manifest carries.
        date: update.date.map(|when| when.date().to_string()),
        notes: update.body.clone(),
    }
}

/// Hands the verified bytes to an install, and keeps them when it fails.
///
/// **The bytes are the retry.** Taking them out of the cache and installing in
/// one movement is what made `Try again` a button that could not work: the
/// press consumed the only copy of a 6MB file that had already been downloaded
/// and cryptographically verified, and every press after the first found an
/// empty cache and returned `CorruptDownload` before touching a disk. The pane
/// showed the same sentence instantly, which is indistinguishable from nothing
/// happening.
///
/// The lock is not held across the install, deliberately: on macOS that call
/// can put an AppleScript prompt on the main thread and wait for a person, and
/// a mutex held for the length of that would be a mutex held for minutes.
/// Taking the bytes out and putting them back is the version of this that
/// blocks nothing.
///
/// This is a free function so the behaviour has a seam: `TauriUpdater` needs a
/// real `AppHandle` and a real release, and neither exists in the suite.
#[cfg_attr(
    not(any(target_os = "macos", target_os = "linux", windows)),
    allow(dead_code)
)]
fn install_keeping_bytes<F>(cache: &Mutex<Option<Vec<u8>>>, install: F) -> Result<(), UpdateFault>
where
    F: FnOnce(&[u8]) -> Result<(), UpdateFault>,
{
    let bytes = cache
        .lock()
        .expect("update download lock")
        .take()
        .ok_or(UpdateFault::CorruptDownload)?;

    match install(&bytes) {
        Ok(()) => Ok(()),
        Err(fault) => {
            *cache.lock().expect("update download lock") = Some(bytes);
            Err(fault)
        }
    }
}

/// What a failed *install* is. Never a download that did not arrive.
///
/// `fault_of` ends in a `_` arm that reads an unnamed error as a damaged
/// download, which is the right default while a file is being fetched and the
/// wrong one once it is on disk and verified. Every filesystem failure while
/// replacing the app — permission denied, a rename across mount points, a
/// full disk — came through that arm and reached the pane as *The download
/// didn't finish*, pointing every diagnosis at the network. One real fault
/// was an archive the updater could not extract, and the sentence describing it
/// named the one step that had worked.
///
/// **Every one of them, with no exception carved out.** Sorting an install
/// failure into `Unavailable` would say *this build has no updater to check
/// with* to someone whose build had just checked, downloaded and verified —
/// the same kind of lie, told one arm further along. By the time this runs,
/// `attach` has confirmed a bundle, a check has succeeded and a file is on
/// disk: whatever went wrong, it went wrong while installing.
///
/// The replacement's error names the step that failed, and none of them is an
/// exception either: a refused archive, a failed swap and a cancelled password
/// prompt all leave the version the person had, and all say so in one sentence.
/// The step and its cause go to the app first, so the sentence is not all a
/// report can quote. `error` is the bundle replacement's on macOS, the
/// AppImage replacement's on Linux, and on Windows why no installer started.
#[cfg(any(target_os = "macos", target_os = "linux", windows))]
fn install_fault_of(settings: &Settings, error: &dyn std::fmt::Display) -> UpdateFault {
    settings.report(&error.to_string());
    UpdateFault::InstallFailed
}

/// What one of Tauri's failures is, in the closed set the pane switches on.
///
/// The variants are grouped by what a person can do about them, which is the
/// only distinction a reason is for: reach the network, read the manifest,
/// trust the file, or nothing. `Error` is `#[non_exhaustive]`, so an unnamed
/// variant is a download that did not arrive intact rather than a silent
/// success — the safe default when the alternative is installing something.
fn fault_of(error: &PluginError) -> UpdateFault {
    match error {
        PluginError::EmptyEndpoints
        | PluginError::UnsupportedArch
        | PluginError::UnsupportedOs
        | PluginError::UrlParse(_)
        | PluginError::FailedToDetermineExtractPath => UpdateFault::Unavailable,
        PluginError::Reqwest(inner) => {
            if inner.is_connect() || inner.is_timeout() {
                UpdateFault::Offline
            } else {
                UpdateFault::Blocked
            }
        }
        PluginError::Network(_) => UpdateFault::Offline,
        PluginError::ReleaseNotFound
        | PluginError::Serialization(_)
        | PluginError::Semver(_)
        | PluginError::TargetNotFound(_)
        | PluginError::TargetsNotFound(_) => UpdateFault::BadManifest,
        PluginError::Minisign(_) | PluginError::Base64(_) | PluginError::SignatureUtf8(_) => {
            UpdateFault::BadSignature
        }
        _ => UpdateFault::CorruptDownload,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The defect this guards against: `Try again` does nothing.
    ///
    /// Nothing about the *cause* of the install failure matters here — what
    /// matters is that the second press is a real second attempt rather than a
    /// refusal issued against a cache the first press emptied.
    #[test]
    fn a_failed_install_leaves_the_bytes_for_the_next_press() {
        let cache = Mutex::new(Some(b"the verified archive".to_vec()));

        let first = install_keeping_bytes(&cache, |_| Err(UpdateFault::InstallFailed));
        assert_eq!(first, Err(UpdateFault::InstallFailed));

        let mut seen: Option<Vec<u8>> = None;
        let second = install_keeping_bytes(&cache, |bytes| {
            seen = Some(bytes.to_vec());
            Ok(())
        });
        assert_eq!(second, Ok(()));
        assert_eq!(
            seen.as_deref(),
            Some(&b"the verified archive"[..]),
            "the retry must install the file the first press downloaded, not refuse"
        );
    }

    /// The other half: a success consumes them, so a restart that did not
    /// happen cannot install a second time from a stale copy.
    #[test]
    fn a_successful_install_consumes_the_bytes() {
        let cache = Mutex::new(Some(b"the verified archive".to_vec()));

        assert_eq!(install_keeping_bytes(&cache, |_| Ok(())), Ok(()));
        assert!(cache.lock().expect("lock").is_none());

        assert_eq!(
            install_keeping_bytes(&cache, |_| Ok(())),
            Err(UpdateFault::CorruptDownload),
            "with nothing downloaded there is nothing to install"
        );
    }

    /// With no download at all the install is never attempted — the refusal
    /// comes from the cache being empty, not from a failed replacement.
    #[test]
    fn nothing_downloaded_is_refused_without_attempting_an_install() {
        let cache: Mutex<Option<Vec<u8>>> = Mutex::new(None);
        let mut attempted = false;

        let result = install_keeping_bytes(&cache, |_| {
            attempted = true;
            Ok(())
        });

        assert_eq!(result, Err(UpdateFault::CorruptDownload));
        assert!(!attempted);
    }

    /// The same on Linux: an AppImage that could not be replaced is a failed
    /// install at every step, and the app is told which step.
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn an_appimage_that_could_not_be_replaced_is_a_failed_install_and_the_app_is_told_the_step() {
        use crate::appimage_replace::{ReplaceError, Step};

        let reported = Arc::new(Mutex::new(Vec::new()));
        let seen = Arc::clone(&reported);
        let settings = Settings {
            app: longshell_core::AppNames {
                display: "Notes",
                file_tag: "notes",
            },
            allowed_hosts: Vec::new(),
            update_addresses: None,
            public_key: None,
            leftovers: crate::Leftovers {
                beside: "notes",
                scratch: "notes",
            },
            report: Some(Box::new(move |what: &str| {
                seen.lock().unwrap().push(what.to_owned())
            })),
        };

        for step in [
            Step::Check,
            Step::Find,
            Step::Stage,
            Step::Write,
            Step::Replace,
        ] {
            let error = ReplaceError {
                step,
                source: std::io::Error::from(std::io::ErrorKind::PermissionDenied),
            };
            assert_eq!(
                install_fault_of(&settings, &error),
                UpdateFault::InstallFailed,
                "at {step:?}"
            );
        }
        let reported = reported.lock().unwrap();
        assert_eq!(reported.len(), 5);
        assert!(
            reported[2].starts_with("AppImage replacement failed at Stage: "),
            "{}",
            reported[2]
        );
    }

    /// An install that fails on the filesystem is an install failure, and says
    /// so. Reporting it as a download that did not finish is what sent
    /// a diagnosis at the network for a day.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_filesystem_failure_while_installing_is_not_a_failed_download() {
        use crate::bundle_replace::{ReplaceError, Step};
        use crate::Leftovers;

        let reported = Arc::new(Mutex::new(Vec::new()));
        let seen = Arc::clone(&reported);
        let settings = Settings {
            app: longshell_core::AppNames {
                display: "Notes",
                file_tag: "notes",
            },
            allowed_hosts: Vec::new(),
            update_addresses: None,
            public_key: None,
            leftovers: Leftovers {
                beside: "notes",
                scratch: "notes",
            },
            report: Some(Box::new(move |what: &str| {
                seen.lock().unwrap().push(what.to_owned())
            })),
        };

        for step in [
            Step::Stage,
            Step::Unpack,
            Step::Check,
            Step::Swap,
            Step::Fallback,
            Step::Privileged,
        ] {
            let error = ReplaceError {
                step,
                source: std::io::Error::new(
                    std::io::ErrorKind::PermissionDenied,
                    "failed to unpack `._Notes.app`",
                ),
            };
            assert_eq!(
                install_fault_of(&settings, &error),
                UpdateFault::InstallFailed,
                "at {step:?}"
            );
        }
        // Each one was told to the app, with the step that failed.
        assert_eq!(reported.lock().unwrap().len(), 6);

        let io = PluginError::Io(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "failed to unpack `._Notes.app`",
        ));
        assert_eq!(
            fault_of(&io),
            UpdateFault::CorruptDownload,
            "the download path keeps its default: mid-fetch, an unnamed error is a damaged file"
        );
    }
}
