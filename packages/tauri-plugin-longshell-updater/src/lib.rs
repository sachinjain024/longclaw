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
//! **What each system does today.** Checks work on macOS, Windows and Linux.
//! On macOS an installed app replaces its own bundle, in an order that never
//! leaves the app missing ([`bundle_replace`]). On Windows and Linux,
//! downloading and installing answer `unsupported` with the reason `install`,
//! and change nothing. A copy that cannot update itself at all, such as a
//! development build, reports its updates as `unavailable`, makes no request,
//! and answers the same way.
//!
//! Tauri's own updater does the request and the signature check. This plugin
//! adds it to the app itself, and grants none of its commands.

mod adapter;
#[cfg(target_os = "macos")]
pub mod bundle_replace;
mod path;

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

/// The names of what an install that was cut short can leave behind, so the
/// next launch knows them and removes them.
///
/// An app that changes these stops removing what its earlier versions left.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Leftovers {
    /// Marks the two folders an install makes beside the app:
    /// `.<bundle>.<beside>-update-<token>` and
    /// `.<bundle>.<beside>-previous-<token>`.
    pub beside: &'static str,
    /// Marks the folder it makes in the temporary folder:
    /// `<scratch>-update-<token>`.
    pub scratch: &'static str,
}

/// Which copy of the app is running, as far as updating it goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ThisCopy {
    /// A copy that cannot update itself, such as a development build. Its
    /// updates are `unavailable`, and it makes no request.
    Development,
    /// A copy that can ask whether a newer version exists and cannot install
    /// one.
    ChecksOnly,
    /// An installed app that can replace itself, and where it is. On macOS
    /// this is the `.app` the process is running out of.
    Installed(PathBuf),
}

impl ThisCopy {
    /// What this process is. On macOS it is installed if it runs out of a
    /// `.app`, and a development build otherwise. On Windows and Linux a
    /// build with debug assertions is a development build, and any other can
    /// check and cannot yet install.
    pub fn detect() -> Self {
        #[cfg(target_os = "macos")]
        {
            match running_bundle() {
                Some(bundle) => Self::Installed(bundle),
                None => Self::Development,
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            if cfg!(debug_assertions) {
                Self::Development
            } else {
                Self::ChecksOnly
            }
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
    // Read where an install is: on macOS, so far.
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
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

    /// The app's answer to "is it safe to restart?": yes, or no with the
    /// error the pane is to show. It is asked before anything is installed,
    /// and again once the update is in place and new saves are held off.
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
                if !(cfg!(target_os = "macos") && matches!(copy, ThisCopy::Installed(_))) {
                    path = path.without_install();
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
/// while a save is running.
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

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use std::path::Path;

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
