//! Updates for a desktop app: it checks for a newer version, downloads and
//! verifies it, installs it, and restarts.
//!
//! **Two presses.** One downloads and verifies, a second installs and
//! restarts. Nothing is downloaded before the first, and the signature is
//! always checked: a file that does not match the app's public key is thrown
//! away.
//!
//! **The app sets everything in Rust.** The update address and the public key
//! are given to [`Builder`], or are read from `plugins.updater` in the app's
//! Tauri configuration, where Tauri's own updater keeps them. The hosts the
//! app may speak to are given to [`Builder::new`], and an address on any
//! other host is refused before a request is made. No command takes an
//! address, a key or a file from the window.
//!
//! **No request the app did not ask for.** Automatic checks are off unless
//! the app turns them on with [`Builder::automatic_checks`]. While they are
//! off, a check is made only when a person presses _Check now_.
//!
//! **A restart never interrupts a save.** See
//! [`UpdatePath::install_and_restart`], and [`Builder::restart_check`] for the
//! app's own say.
//!
//! **What each system does today.** On macOS an installed app replaces its
//! own bundle, in an order that never leaves the app missing
//! (`bundle_replace`). On Linux an app that runs out of an AppImage replaces
//! that one file, by a rename that never leaves the path empty or holding
//! part of a file (`appimage_replace`). The update it is served is the new
//! AppImage file itself. On Windows an app that was installed by its NSIS or
//! its MSI installer is updated by a newer installer of the same type, which
//! Tauri's updater starts (`windows_install`).
//!
//! **On Windows the app closes before the update is in place.** The installer
//! replaces the app's files once the app has ended, so a failure after that
//! cannot be said in the app, and the old version does not always survive it.
//! The README of `@longshell/updater` says what a test showed for each type
//! and case. Give [`Builder::download_page`], so the pane can show where to
//! install the app from before a person presses _Restart to update_.
//!
//! **A copy that cannot update itself** reports its updates as `unavailable`,
//! makes no request, and answers a download or an install with `unsupported`
//! and the reason `install`. That is a development build on every system, on
//! Linux any copy that does not run out of an AppImage (one installed from a
//! `.deb` or an `.rpm` belongs to the system's package manager, which is what
//! updates it), and on Windows any copy that does not run from the folder its
//! own installer recorded for it.
//!
//! Tauri's own updater does the request and the signature check. This plugin
//! adds it to the app itself, and grants none of its commands.

mod adapter;
// Compiled for the tests of every Unix as well, since it is plain file
// handling and Linux is not where everybody builds.
#[cfg(any(target_os = "linux", all(unix, test)))]
pub mod appimage_replace;
#[cfg(target_os = "macos")]
pub mod bundle_replace;
mod kept_file;
mod path;
// Compiled on every system, since [`ThisCopy`] names what it finds and its
// decisions are plain ones. Only Windows acts on them.
#[cfg_attr(not(windows), allow(dead_code))]
mod windows_install;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use longshell_core::{AppNames, Error, ErrorCode, Result, UnsupportedReason};
use tauri::ipc::Channel;
use tauri::plugin::{Plugin, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime};

pub use path::{
    cannot_update_itself, restart_guard, Clock, Release, RestartCheck, Schedule, SystemClock,
    UpdateFault, UpdatePath, UpdateProgress, UpdateState, UpdateStatus, Updater, CHECK_INTERVAL_MS,
};
pub use windows_install::InstallerType;

/// The names of what an install that was cut short can leave behind, so the
/// next launch knows them and removes them.
///
/// An app that changes these stops removing what its earlier versions left.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Leftovers {
    /// Marks what an install makes beside the app. On macOS, two folders:
    /// `.<bundle>.<beside>-update-<token>` and
    /// `.<bundle>.<beside>-previous-<token>`. On Linux, one file:
    /// `.<AppImage>.<beside>-update-<token>`.
    pub beside: &'static str,
    /// Marks the folder it makes in the temporary folder, on macOS:
    /// `<scratch>-update-<token>`.
    pub scratch: &'static str,
}

/// Which copy of the app is running, as far as updating it goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ThisCopy {
    /// A copy that cannot update itself, such as a development build, one
    /// on Linux that the system's package manager installed, or one on Windows
    /// that was copied out of the folder it was installed in. Its updates are
    /// `unavailable`, and it makes no request.
    Development,
    /// A copy that can ask whether a newer version exists and cannot install
    /// one.
    ChecksOnly,
    /// An installed app that can replace itself, and where it is. On macOS
    /// this is the `.app` the process is running out of, and on Linux the
    /// AppImage file.
    Installed(PathBuf),
    /// An app on Windows that runs from the folder its own installer put it
    /// in: which installer, and the folder. It is updated by an installer of
    /// the same type and by no other.
    InstalledBy(InstallerType, PathBuf),
}

impl ThisCopy {
    /// What this process is. On macOS it is installed if it runs out of a
    /// `.app`, on Linux if it runs out of an AppImage, and on Windows if it
    /// runs from the folder its own installer recorded for it. Where it runs
    /// from decides, and not whether it is a debug build. Any other copy
    /// cannot update itself.
    pub fn detect() -> Self {
        #[cfg(target_os = "macos")]
        {
            match running_bundle() {
                Some(bundle) => Self::Installed(bundle),
                None => Self::Development,
            }
        }
        #[cfg(target_os = "linux")]
        {
            match running_appimage() {
                Some(appimage) => Self::Installed(appimage),
                None => Self::Development,
            }
        }
        #[cfg(windows)]
        {
            match windows_install::this_copy() {
                Some((installer, folder)) => Self::InstalledBy(installer, folder),
                None => Self::Development,
            }
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
        Self::Development
    }

    /// Whether this copy can install an update on the system it runs on.
    fn installs(&self) -> bool {
        match self {
            Self::Development | Self::ChecksOnly => false,
            Self::Installed(_) => cfg!(any(target_os = "macos", target_os = "linux")),
            Self::InstalledBy(..) => cfg!(windows),
        }
    }
}

/// The `.app` this process is running out of, if it is running out of one:
/// `<name>.app/Contents/MacOS/<binary>` and nothing else.
#[cfg(target_os = "macos")]
fn running_bundle() -> Option<PathBuf> {
    let running = std::fs::canonicalize(std::env::current_exe().ok()?).ok()?;
    app_bundle_of(&running)
}

#[cfg(target_os = "macos")]
fn app_bundle_of(running: &std::path::Path) -> Option<PathBuf> {
    let macos_dir = running.parent()?;
    if macos_dir.file_name()? != "MacOS" {
        return None;
    }
    let contents = macos_dir.parent()?;
    if contents.file_name()? != "Contents" {
        return None;
    }
    let bundle = contents.parent()?;
    (bundle.extension()? == "app").then(|| bundle.to_path_buf())
}

/// The AppImage this process is running out of, if it is running out of one.
///
/// An AppImage tells the program inside it where its file is (`APPIMAGE`) and
/// where its contents are for this run (`APPDIR`). Both are handed on to
/// whatever that program starts, so a development build started from a
/// terminal that is itself an AppImage finds another app's two values. They
/// are believed only by a program that is inside the contents they name.
#[cfg(target_os = "linux")]
fn running_appimage() -> Option<PathBuf> {
    let running = std::fs::canonicalize(std::env::current_exe().ok()?).ok()?;
    let contents = std::fs::canonicalize(std::env::var_os("APPDIR")?).ok()?;
    let file = std::fs::canonicalize(std::env::var_os("APPIMAGE")?).ok()?;
    let mut start = [0u8; 16];
    let read = std::io::Read::read(&mut std::fs::File::open(&file).ok()?, &mut start).ok()?;
    appimage_of(&running, &contents, &file, &start[..read])
}

/// `file`, if `running` is a program inside `contents` and `file` starts as
/// an AppImage does. The three paths are real ones, with no link in them.
#[cfg(any(target_os = "linux", all(unix, test)))]
fn appimage_of(
    running: &std::path::Path,
    contents: &std::path::Path,
    file: &std::path::Path,
    start_of_file: &[u8],
) -> Option<PathBuf> {
    let inside = running != contents && running.starts_with(contents);
    (inside && contents.is_absolute() && appimage_replace::is_appimage(start_of_file))
        .then(|| file.to_path_buf())
}

/// The two pages the pane can open in the browser. The app opens them, so
/// the addresses and the sentence for a browser that would not open are its
/// own, and the window names neither.
pub trait Links: Send + Sync {
    /// Opens the page a person downloads the app from: the way out when an
    /// update cannot finish.
    fn open_download_page(&self) -> Result<()>;

    /// Opens the release notes. `version` is the version on offer, if a
    /// check found one. It comes from the update server and never from the
    /// window.
    fn open_release_notes(&self, version: Option<&str>) -> Result<()>;
}

/// What an app is told went wrong, in words for a log.
type Report = Box<dyn Fn(&str) + Send + Sync>;

/// What the app set, as the rest of the plugin reads it.
pub(crate) struct Settings {
    pub(crate) app: AppNames,
    pub(crate) allowed_hosts: Vec<String>,
    pub(crate) update_addresses: Option<Vec<String>>,
    pub(crate) public_key: Option<String>,
    // Read where an install is: on macOS and Linux, so far.
    #[cfg_attr(not(any(target_os = "macos", target_os = "linux")), allow(dead_code))]
    pub(crate) leftovers: Leftovers,
    pub(crate) report: Option<Report>,
}

impl Settings {
    /// Tells the app what went wrong, in words for a log.
    pub(crate) fn report(&self, what: &str) {
        if let Some(report) = &self.report {
            report(what);
        }
    }

    pub(crate) fn allows(&self, host: Option<&str>) -> bool {
        host.is_some_and(|host| self.allowed_hosts.iter().any(|allowed| allowed == host))
    }
}

/// Builds the plugin.
pub struct Builder {
    settings: Settings,
    automatic: bool,
    links: Option<Arc<dyn Links>>,
    download_page: Option<String>,
    restart_check: Option<RestartCheck>,
    clock: Arc<dyn Clock>,
    this_copy: Option<ThisCopy>,
}

impl Builder {
    /// `app` is what the app calls itself, in a message and in the name of a
    /// temporary folder. `allowed_hosts` is every host an update may be asked
    /// of or downloaded from, such as `["updates.example.com"]`: an address
    /// on any other host is refused before a request is made.
    pub fn new(app: AppNames, allowed_hosts: &[&str]) -> Self {
        Self {
            settings: Settings {
                app,
                allowed_hosts: allowed_hosts
                    .iter()
                    .map(|host| (*host).to_owned())
                    .collect(),
                update_addresses: None,
                public_key: None,
                leftovers: Leftovers {
                    beside: app.file_tag,
                    scratch: app.file_tag,
                },
                report: None,
            },
            automatic: false,
            links: None,
            download_page: None,
            restart_check: None,
            clock: Arc::new(SystemClock),
            this_copy: None,
        }
    }

    /// Where the app asks whether a newer version exists. Left unset, the
    /// addresses are read from `plugins.updater.endpoints` in the app's Tauri
    /// configuration.
    pub fn update_address(mut self, address: impl Into<String>) -> Self {
        self.settings
            .update_addresses
            .get_or_insert_with(Vec::new)
            .push(address.into());
        self
    }

    /// The public key a download must match. Left unset, it is read from
    /// `plugins.updater.pubkey` in the app's Tauri configuration.
    pub fn public_key(mut self, key: impl Into<String>) -> Self {
        self.settings.public_key = Some(key.into());
        self
    }

    /// Turns automatic checks on. They are off unless the app says so here.
    /// While they are off, a check nobody pressed for is refused before any
    /// request is made, whatever the window asks.
    pub fn automatic_checks(mut self, on: bool) -> Self {
        self.automatic = on;
        self
    }

    /// The pages the pane can open. Without them, the two commands that open
    /// a page answer `unsupported`.
    pub fn links(mut self, links: impl Links + 'static) -> Self {
        self.links = Some(Arc::new(links));
        self
    }

    /// The address a person downloads the app from, such as
    /// `https://example.com/download`. On Windows the pane shows it beside
    /// _Restart to update_ before it is pressed: the app closes while the
    /// update installs, and may not be there to say where to install it from
    /// again. The other systems do not show it. The pane opens the page
    /// through [`Links::open_download_page`], which takes no address, so give
    /// both the same one.
    pub fn download_page(mut self, address: impl Into<String>) -> Self {
        self.download_page = Some(address.into());
        self
    }

    /// The app's answer to "is it safe to restart?": yes, or no with the
    /// error the pane is to show. It is asked before anything is installed,
    /// and again once new saves are held off: on macOS and Linux when the
    /// update is in place, and on Windows before the installer is started.
    /// Saves that are running are always waited for, whatever it says.
    pub fn restart_check(mut self, check: impl Fn() -> Result<()> + Send + Sync + 'static) -> Self {
        self.restart_check = Some(Arc::new(check));
        self
    }

    /// The names of what an install that was cut short leaves behind. Left
    /// unset, both are the app's `file_tag`.
    pub fn leftovers(mut self, leftovers: Leftovers) -> Self {
        self.settings.leftovers = leftovers;
        self
    }

    /// The hosts given to [`Builder::new`], so an app's test can hold the list
    /// its plugin is built with.
    pub fn allowed_hosts(&self) -> &[String] {
        &self.settings.allowed_hosts
    }

    /// The names given to [`Builder::leftovers`], or the app's `file_tag` for
    /// both, so an app's test can hold them too.
    pub fn leftover_names(&self) -> Leftovers {
        self.settings.leftovers
    }

    /// Called with what went wrong, in words for a log, when an install fails
    /// or an address is refused. The pane shows one sentence. This is the
    /// detail behind it.
    pub fn on_failure(mut self, report: impl Fn(&str) + Send + Sync + 'static) -> Self {
        self.settings.report = Some(Box::new(report));
        self
    }

    /// The time. Leave it alone outside a test.
    pub fn clock(mut self, clock: Arc<dyn Clock>) -> Self {
        self.clock = clock;
        self
    }

    /// Which copy of the app this is. Leave it alone outside a test: the
    /// plugin finds out for itself.
    pub fn this_copy(mut self, copy: ThisCopy) -> Self {
        self.this_copy = Some(copy);
        self
    }

    /// Adds the plugin to the app, and Tauri's own updater with it, which
    /// makes the request and checks the signature. Do not add Tauri's updater
    /// yourself as well.
    pub fn add_to<R: Runtime>(self, app: tauri::Builder<R>) -> tauri::Builder<R> {
        let usable = Arc::new(AtomicBool::new(false));
        let transport = Transport {
            inner: tauri_plugin_updater::Builder::new().build(),
            update_addresses: self.settings.update_addresses.clone(),
            public_key: self.settings.public_key.clone(),
            usable: Arc::clone(&usable),
        };
        app.plugin(transport).plugin(self.build(usable))
    }

    fn build<R: Runtime>(self, usable: Arc<AtomicBool>) -> TauriPlugin<R> {
        let Self {
            settings,
            automatic,
            links,
            download_page,
            restart_check,
            clock,
            this_copy,
        } = self;
        tauri::plugin::Builder::new("longshell-updater")
            .invoke_handler(tauri::generate_handler![
                status,
                check,
                next_check,
                download,
                install,
                open_download_page,
                open_release_notes
            ])
            .setup(move |app, _api| {
                let app_names = settings.app;
                let copy = this_copy.unwrap_or_else(ThisCopy::detect);
                if matches!(copy, ThisCopy::InstalledBy(..)) && download_page.is_none() {
                    settings.report(
                        "the app set no download page, so the update pane cannot show \
                         where to install it from again",
                    );
                }
                let updater = adapter::attach(
                    app,
                    Arc::new(settings),
                    &copy,
                    usable.load(Ordering::SeqCst),
                );
                let mut path = UpdatePath::new(
                    app_names,
                    updater,
                    clock,
                    app.package_info().version.to_string(),
                )
                .automatic_checks(automatic);
                if !copy.installs() {
                    path = path.without_install();
                }
                if let Some(address) = download_page {
                    path = path.with_download_page(address);
                }
                if let Some(check) = restart_check {
                    path = path.with_restart_check(check);
                }
                app.manage(Arc::new(path));
                app.manage(OpenLinks(links));
                Ok(())
            })
            .build()
    }
}

/// Tauri's own updater, added under its own name and handed the address and
/// the key the app set in Rust.
///
/// It is added here so that an app has one thing to add, and so that a fault
/// in its configuration is an update that is unavailable and never an app
/// that does not launch.
struct Transport<R: Runtime> {
    inner: TauriPlugin<R, tauri_plugin_updater::Config>,
    update_addresses: Option<Vec<String>>,
    public_key: Option<String>,
    usable: Arc<AtomicBool>,
}

impl<R: Runtime> Plugin<R> for Transport<R> {
    fn name(&self) -> &'static str {
        self.inner.name()
    }

    fn initialize(
        &mut self,
        app: &AppHandle<R>,
        config: serde_json::Value,
    ) -> std::result::Result<(), Box<dyn std::error::Error>> {
        let mut config = match config {
            serde_json::Value::Object(config) => config,
            _ => serde_json::Map::new(),
        };
        if let Some(addresses) = &self.update_addresses {
            config.insert("endpoints".to_owned(), serde_json::json!(addresses));
        }
        if let Some(key) = &self.public_key {
            config.insert("pubkey".to_owned(), serde_json::json!(key));
        }
        // With no key there is nothing a download could match, and
        // `adapter::attach` makes the update unavailable. Tauri's updater
        // would refuse to start without the field, and the app with it.
        config
            .entry("pubkey".to_owned())
            .or_insert_with(|| serde_json::json!(""));
        let started = self
            .inner
            .initialize(app, serde_json::Value::Object(config))
            .is_ok();
        self.usable.store(started, Ordering::SeqCst);
        Ok(())
    }

    fn on_event(&mut self, app: &AppHandle<R>, event: &tauri::RunEvent) {
        self.inner.on_event(app, event);
    }

    fn extend_api(&mut self, invoke: tauri::ipc::Invoke<R>) -> bool {
        self.inner.extend_api(invoke)
    }
}

struct OpenLinks(Option<Arc<dyn Links>>);

fn updates<R: Runtime>(app: &AppHandle<R>) -> Arc<UpdatePath> {
    Arc::clone(app.state::<Arc<UpdatePath>>().inner())
}

/// Runs work that may wait on the network, a disk or a person away from the
/// thread that draws the window.
async fn off_the_main_thread<T, F>(work: F) -> Result<T>
where
    F: FnOnce() -> Result<T> + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| {
            Error::new(
                ErrorCode::Io,
                format!("The background worker did not finish: {error}"),
                true,
            )
        })?
}

/// What the pane draws. It makes no request.
#[tauri::command]
fn status<R: Runtime>(app: AppHandle<R>) -> UpdateStatus {
    updates(&app).status()
}

/// Asks whether a newer version exists. With `force`, it is _Check now_ and
/// always makes one request. Without it, it is a check nobody pressed for,
/// and `schedule` carries the person's choice and when a check last
/// succeeded: a request is made only if the app turned automatic checks on,
/// the person has them on, and one is due.
#[tauri::command]
async fn check<R: Runtime>(
    app: AppHandle<R>,
    force: bool,
    schedule: Option<Schedule>,
) -> Result<UpdateStatus> {
    let updates = updates(&app);
    off_the_main_thread(move || match (force, schedule) {
        (true, _) => updates.check_now(),
        (false, Some(schedule)) => updates.check_scheduled(&schedule),
        // A check nobody pressed for, with no word of the person's choice.
        (false, None) => Ok(updates.status()),
    })
    .await
}

/// How long until the next automatic check is due, in milliseconds, or
/// nothing if none will be made. It makes no request.
#[tauri::command]
fn next_check<R: Runtime>(app: AppHandle<R>, schedule: Schedule) -> Option<u64> {
    updates(&app).next_check_in(&schedule)
}

/// The first press. Fetches and verifies the version on offer, and reports
/// how far it has got on `on_progress`.
#[tauri::command]
async fn download<R: Runtime>(
    app: AppHandle<R>,
    on_progress: Channel<UpdateProgress>,
) -> Result<UpdateStatus> {
    let updates = updates(&app);
    let version = updates.pending_version().unwrap_or_default();
    off_the_main_thread(move || {
        let _ = on_progress.send(UpdateProgress::Started {
            version: version.clone(),
            total: None,
        });
        let outcome = updates.download(&mut |received, total| {
            let _ = on_progress.send(UpdateProgress::Progress { received, total });
        });
        if outcome.is_ok() {
            let _ = on_progress.send(UpdateProgress::Finished { version });
        }
        outcome
    })
    .await
}

/// The second press: installs what was downloaded, and restarts. It refuses
/// while a save is running. On Windows it starts the installer, and the app
/// ends.
#[tauri::command]
async fn install<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    let updates = updates(&app);
    off_the_main_thread(move || updates.install_and_restart()).await
}

fn no_links(operation: &str) -> Error {
    Error::unsupported(
        operation,
        None,
        UnsupportedReason::Platform,
        "This app has no page to open.",
    )
}

/// Opens the page the app is downloaded from, in the browser.
#[tauri::command]
fn open_download_page<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    match &app.state::<OpenLinks>().0 {
        Some(links) => links.open_download_page(),
        None => Err(no_links("open_download_page")),
    }
}

/// Opens the release notes in the browser, for the version on offer if a
/// check found one.
#[tauri::command]
fn open_release_notes<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    match &app.state::<OpenLinks>().0 {
        Some(links) => links.open_release_notes(updates(&app).pending_version().as_deref()),
        None => Err(no_links("open_release_notes")),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::path::Path;

    /// What an AppImage starts with.
    const START: &[u8] = b"\x7fELF\x02\x01\x01\x00AI\x02\x00\x00\x00\x00\x00";

    #[test]
    fn only_a_program_inside_the_contents_of_an_appimage_is_installed() {
        let file = Path::new("/home/sam/Apps/Notes.AppImage");
        let contents = Path::new("/tmp/.mount_NotesAbCdEf");
        assert_eq!(
            appimage_of(
                Path::new("/tmp/.mount_NotesAbCdEf/usr/bin/notes"),
                contents,
                file,
                START
            ),
            Some(file.to_path_buf())
        );
        // A development build that was handed another app's two values.
        for elsewhere in [
            "/work/target/debug/notes",
            "/tmp/.mount_NotesAbCdEf",
            "/tmp/.mount_NotesAbCdEf2/usr/bin/notes",
            "/tmp/.mount_Other/usr/bin/notes",
        ] {
            assert_eq!(
                appimage_of(Path::new(elsewhere), contents, file, START),
                None,
                "{elsewhere}"
            );
        }
        // And a file that is not an AppImage is not one to replace.
        assert_eq!(
            appimage_of(
                Path::new("/tmp/.mount_NotesAbCdEf/usr/bin/notes"),
                contents,
                file,
                b"#!/bin/sh"
            ),
            None
        );
    }

    #[test]
    fn the_builder_gives_back_the_hosts_and_the_leftover_names_it_was_given() {
        let app = AppNames {
            display: "Notes",
            file_tag: "notes",
        };
        let builder = Builder::new(app, &["updates.example.com", "files.example.com"]);
        assert_eq!(
            builder.allowed_hosts(),
            ["updates.example.com", "files.example.com"]
        );
        let unset = Leftovers {
            beside: "notes",
            scratch: "notes",
        };
        assert_eq!(builder.leftover_names(), unset);

        let given = Leftovers {
            beside: "nt",
            scratch: "notes",
        };
        assert_eq!(builder.leftovers(given).leftover_names(), given);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn only_a_binary_inside_an_app_bundle_is_installed() {
        assert_eq!(
            app_bundle_of(Path::new("/Applications/Notes.app/Contents/MacOS/notes")),
            Some(PathBuf::from("/Applications/Notes.app"))
        );
        for elsewhere in [
            "/work/target/debug/notes",
            "/work/Notes.app/Contents/Resources/notes",
            "/work/Notes/Contents/MacOS/notes",
            "/work/MacOS/notes",
        ] {
            assert_eq!(app_bundle_of(Path::new(elsewhere)), None, "{elsewhere}");
        }
    }
}
