//! What an update decides, apart from the code that carries it out.
//!
//! Tauri's updater makes the request and checks the signature. What it cannot
//! decide is when a check may be made, whether a download may be installed
//! yet, when the app may restart, and what each failure is called when it
//! reaches the window. Those decisions are here, behind [`Updater`], so a test
//! can drive every state the update pane can be in without a network.
//!
//! **Nothing here is needed for the app to work.** A copy that cannot update
//! itself is [`UpdateState::Unavailable`], which is a state and never an
//! error. A check that fails, fails once: nothing here tries again, and the
//! only thing that makes a second request is the next time a check is due or
//! the next press of _Check now_.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use longshell_core::{
    writes_in_flight, AppNames, Error, ErrorCode, RestartHold, Result, UnsupportedReason,
};
use serde::{Deserialize, Serialize};

/// How long after a check the next automatic one is due: one day.
pub const CHECK_INTERVAL_MS: u64 = 24 * 60 * 60 * 1000;

/// Where the update stands. Each is a different sentence in the pane, and a
/// different button.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdateState {
    /// This copy of the app cannot update itself: a development build, for
    /// one. Nothing is offered and nothing is wrong.
    Unavailable,
    /// Nothing newer is known of.
    UpToDate,
    /// A newer version exists. It is not downloaded until someone presses.
    Available,
}

/// The version on offer, as the update server describes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub version: String,
    pub date: Option<String>,
    /// The release notes the server sent. The app decides how to draw them.
    pub notes: Option<String>,
}

/// Everything the pane needs to draw itself, in one answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub state: UpdateState,
    /// The version that is running. Present in every state.
    pub current_version: String,
    /// Absent unless `state` is `available`.
    pub available: Option<Release>,
    /// Whether the version on offer is downloaded and verified, which is what
    /// turns the pane's one press into two.
    pub downloaded: bool,
    /// Whether the app turned automatic checks on. The pane shows a person
    /// their own choice only when it did.
    pub automatic: bool,
    /// When a check last succeeded while the app has been running, in
    /// milliseconds since 1970, or nothing if none has. A failed check never
    /// changes it. The app stores it, and passes it back in a [`Schedule`].
    pub last_success_at: Option<u64>,
    /// Where a person downloads the app from, for the pane to show beside
    /// _Restart to update_. Present only where the app has closed by the time
    /// an install can fail, which is on Windows: the app may not be there to
    /// say so afterwards. Left out everywhere else.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_page: Option<String>,
}

/// The download, as it happens.
///
/// `total` is optional because the server may not say. A pane that assumed a
/// total would draw a bar for a number it does not have.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "event",
    content = "data",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum UpdateProgress {
    Started { version: String, total: Option<u64> },
    Progress { received: u64, total: Option<u64> },
    Finished { version: String },
}

/// Why an update could not do what was asked.
///
/// A closed set, carried in the error's context as `reason`, because the pane
/// turns each into a different sentence.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpdateFault {
    /// No network at all.
    Offline,
    /// A network that answered, but not with the update: a proxy, a sign-in
    /// page, a firewall that blocks the server, or an address the app does
    /// not allow.
    Blocked,
    /// The answer came and is not one this build can read.
    BadManifest,
    /// The download does not match the app's public key. The file is
    /// discarded. This is the one failure that is about trust.
    BadSignature,
    /// The download did not finish, or finished damaged.
    CorruptDownload,
    /// The file arrived and was verified, and putting it in place did not
    /// work. Separate from `CorruptDownload` because it is the opposite
    /// news: the download was the part that went right.
    InstallFailed,
    /// The updater could not be asked at all: it has no address to ask, or
    /// no build for this system.
    Unavailable,
    /// A restart was asked for while a save was still running.
    WriteInFlight,
}

impl UpdateFault {
    /// Every reason, in the order the window knows them.
    pub const ALL: [Self; 8] = [
        Self::Offline,
        Self::Blocked,
        Self::BadManifest,
        Self::BadSignature,
        Self::CorruptDownload,
        Self::InstallFailed,
        Self::Unavailable,
        Self::WriteInFlight,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Offline => "offline",
            Self::Blocked => "blocked",
            Self::BadManifest => "badManifest",
            Self::BadSignature => "badSignature",
            Self::CorruptDownload => "corruptDownload",
            Self::InstallFailed => "installFailed",
            Self::Unavailable => "unavailable",
            Self::WriteInFlight => "writeInFlight",
        }
    }

    fn code(self) -> ErrorCode {
        match self {
            // A save still running is not a failure of what was asked for,
            // but a refusal to do it now.
            Self::WriteInFlight => ErrorCode::Conflict,
            _ => ErrorCode::Io,
        }
    }

    /// A sentence for a place that has none of its own, such as a log. The
    /// pane has its own for every reason.
    fn message(self, app: &AppNames) -> String {
        let name = app.display;
        match self {
            Self::Offline => format!("{name} could not reach the update host."),
            Self::Blocked => {
                "Something on this network answered instead of the update host.".to_owned()
            }
            Self::BadManifest => "The update manifest could not be read.".to_owned(),
            Self::BadSignature => {
                "The download could not be verified and was discarded.".to_owned()
            }
            Self::CorruptDownload => "The download did not finish.".to_owned(),
            Self::InstallFailed => "The update could not be installed.".to_owned(),
            Self::Unavailable => "This build has no updater to check with.".to_owned(),
            Self::WriteInFlight => {
                format!("{name} is still saving. The restart will wait for it.")
            }
        }
    }

    /// The error the window gets. Every one but an updater that cannot be
    /// asked is worth a second press.
    pub fn error(self, app: &AppNames) -> Error {
        Error::new(self.code(), self.message(app), self != Self::Unavailable)
            .with_context("reason", self.as_str())
    }
}

/// What a copy that cannot update itself answers when it is asked to
/// download or install: `unsupported`, with the reason `install`. Nothing has
/// changed when it is returned.
pub fn cannot_update_itself(app: &AppNames, operation: &str) -> Error {
    Error::unsupported(
        operation,
        None,
        UnsupportedReason::Install,
        format!("This copy of {} cannot update itself.", app.display),
    )
}

/// The code that carries an update out, as the only thing this module needs
/// from it.
///
/// Four calls, each one a whole act with an end. Installing and restarting
/// are two, because what happens between them is decided here: the restart
/// waits for saves, and holds new ones off. Nothing can be cancelled or tried
/// again: a failed attempt ends.
pub trait Updater: Send + Sync {
    /// One attempt. `Ok(None)` means the running version is the newest.
    fn check(&self) -> std::result::Result<Option<Release>, UpdateFault>;

    /// Fetches and verifies `release`, which a check found, reporting the
    /// bytes received and, when the server said so, the total. A failure
    /// leaves the installed app untouched and keeps no partial file.
    fn download(
        &self,
        release: &Release,
        progress: &mut dyn FnMut(u64, Option<u64>),
    ) -> std::result::Result<(), UpdateFault>;

    /// Puts `release` in place, and leaves the app running the version it
    /// was. If the file it kept is of any other release it is refused as a
    /// download that did not finish. A failure leaves the installed app as it
    /// was, and the verified download ready for another try.
    ///
    /// Where [`install_ends_the_app`](Self::install_ends_the_app) says so it
    /// starts an installer instead, makes the app's last writes, and ends the
    /// process. It is then called with new saves held off, and returns only
    /// if the installer did not start.
    fn install(&self, release: &Release) -> std::result::Result<(), UpdateFault>;

    /// Whether [`install`](Self::install) ends this process, as it does on
    /// Windows. The saves are then held off and the app is asked again before
    /// the install, since there is no moment after it.
    fn install_ends_the_app(&self) -> bool {
        false
    }

    /// Ends this process and opens the version now in place. In an app it
    /// never returns. It is called with new saves held off, and what the app
    /// writes as it exits is the last thing written.
    fn restart(&self) -> std::result::Result<(), UpdateFault>;
}

/// The app's own answer to "is it safe to restart?": yes, or no with the
/// error the pane is to show.
///
/// Asked twice, before anything is installed and again once new saves are held
/// off: on macOS and Linux when the update is in place, and on Windows before
/// the installer is started. Saves in flight are always checked as
/// well, whatever this says, so an app that registers nothing is still never
/// cut off in the middle of one.
pub type RestartCheck = Arc<dyn Fn() -> Result<()> + Send + Sync>;

/// The key in an error's context that says who refused a restart, and the
/// value for the app's own [`RestartCheck`]. The pane then shows the error's
/// message, which the app wrote.
const REFUSED_BY: (&str, &str) = ("refusedBy", "app");

/// The time. A test moves it by hand, and so does not wait a day.
pub trait Clock: Send + Sync {
    /// Milliseconds since 1970.
    fn now_ms(&self) -> u64;
}

/// The system's clock, for the running app.
pub struct SystemClock;

impl Clock for SystemClock {
    fn now_ms(&self) -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|since| since.as_millis() as u64)
            .unwrap_or(0)
    }
}

/// What the app passes in with a check that nobody pressed for: the person's
/// choice, and when a check last succeeded. The app stores both.
///
/// It is read before the check, so a person who turned automatic checks off
/// has no request made for them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    /// Whether the person has automatic checks on.
    pub automatic: bool,
    /// When a check last succeeded, in milliseconds since 1970, from where
    /// the app stores it. Nothing if none ever has.
    #[serde(default)]
    pub last_success_at: Option<u64>,
}

/// The version on offer, and whether its file is downloaded and verified.
/// Both are read and written under one lock, and the [`Updater`] is always
/// told which release is meant, so no file goes by another version's name.
struct Offer {
    release: Release,
    downloaded: bool,
}

/// The update, for one run of the app.
///
/// `updater` is `None` in a copy that cannot update itself, which is the whole
/// of what "unavailable" means here.
pub struct UpdatePath {
    app: AppNames,
    updater: Option<Arc<dyn Updater>>,
    clock: Arc<dyn Clock>,
    current_version: String,
    /// The app's setting. While it is off, no check is made unless a person
    /// presses for one.
    automatic: bool,
    /// Whether this copy can download and install what a check finds.
    installs: bool,
    /// Held for the length of a request, so that two checks asked for at once
    /// are one request: the second waits, and then finds the first already
    /// made.
    checking: Mutex<()>,
    /// When a check was last tried in this run, whether or not it worked.
    last_attempt: Mutex<Option<u64>>,
    /// When one last worked in this run.
    last_success: Mutex<Option<u64>>,
    offer: Mutex<Option<Offer>>,
    /// The update is in place and the app has not restarted yet: the restart
    /// was refused after the install, and is waiting to be asked for again.
    /// From here on nothing is checked for, downloaded or installed, and a
    /// press tries the restart and nothing else.
    installed: AtomicBool,
    restart_check: Option<RestartCheck>,
    download_page: Option<String>,
}

impl UpdatePath {
    /// `app` is what the app calls itself in a message.
    pub fn new(
        app: AppNames,
        updater: Option<Arc<dyn Updater>>,
        clock: Arc<dyn Clock>,
        current_version: impl Into<String>,
    ) -> Self {
        Self {
            app,
            updater,
            clock,
            current_version: current_version.into(),
            automatic: false,
            installs: true,
            checking: Mutex::new(()),
            last_attempt: Mutex::new(None),
            last_success: Mutex::new(None),
            offer: Mutex::new(None),
            installed: AtomicBool::new(false),
            restart_check: None,
            download_page: None,
        }
    }

    /// Turns automatic checks on or off for the app. They are off unless the
    /// app says so here.
    pub fn automatic_checks(mut self, on: bool) -> Self {
        self.automatic = on;
        self
    }

    /// For a copy that can check for a newer version and cannot install one.
    /// Downloading and installing answer `unsupported`, and change nothing.
    pub fn without_install(mut self) -> Self {
        self.installs = false;
        self
    }

    /// Registers the app's answer to "is it safe to restart?".
    pub fn with_restart_check(mut self, check: RestartCheck) -> Self {
        self.restart_check = Some(check);
        self
    }

    /// Sets the address a person downloads the app from. The pane is given it
    /// only where the app closes before the update is in place.
    pub fn with_download_page(mut self, address: impl Into<String>) -> Self {
        self.download_page = Some(address.into());
        self
    }

    /// What the pane should draw. It makes no request, so a pane may ask as
    /// often as it draws.
    pub fn status(&self) -> UpdateStatus {
        if self.updater.is_none() {
            return self.state(UpdateState::Unavailable, None);
        }
        self.state_of(self.offer.lock().expect("update offer lock").as_ref())
    }

    /// _Check now_: always one request. It counts as an attempt and, if it
    /// works, as a success.
    pub fn check_now(&self) -> Result<UpdateStatus> {
        let Some(updater) = self.updater.as_ref() else {
            // Quiet: a copy that cannot update itself is a state, not a failure.
            return Ok(self.status());
        };
        let _one_at_a_time = self.checking.lock().expect("update checking lock");
        self.request(updater.as_ref())
    }

    /// A check nobody pressed for. It makes a request only if the app turned
    /// automatic checks on, the person has them on, and one is due. Otherwise
    /// it answers with what is already known, and no request is made.
    pub fn check_scheduled(&self, schedule: &Schedule) -> Result<UpdateStatus> {
        let Some(updater) = self.updater.as_ref() else {
            return Ok(self.status());
        };
        let _one_at_a_time = self.checking.lock().expect("update checking lock");
        // Decided here, with the request, so two callers at once are one
        // request: the second finds the first's attempt and is not due.
        let now = self.clock.now_ms();
        match self.due_at(schedule, now) {
            Some(due) if due <= now => self.request(updater.as_ref()),
            _ => Ok(self.status()),
        }
    }

    /// How long until the next automatic check is due, in milliseconds: zero
    /// if one is due now, and nothing if none will be made.
    pub fn next_check_in(&self, schedule: &Schedule) -> Option<u64> {
        let now = self.clock.now_ms();
        self.due_at(schedule, now)
            .map(|due| due.saturating_sub(now))
    }

    /// When the next automatic check is due: one day after the last success
    /// or the last attempt in this run, whichever is later. With neither, it
    /// is due at once. Nothing if no automatic check will be made.
    fn due_at(&self, schedule: &Schedule, now: u64) -> Option<u64> {
        if self.updater.is_none() || !self.automatic || !schedule.automatic {
            return None;
        }
        if self.installed.load(Ordering::SeqCst) {
            return None;
        }
        let attempted = *self.last_attempt.lock().expect("update attempt lock");
        let succeeded = *self.last_success.lock().expect("update success lock");
        // A stored time later than now is a clock that was changed. Taken as
        // it stands it would put the next check off without end.
        let stored = schedule.last_success_at.map(|at| at.min(now));
        match attempted.max(succeeded).max(stored) {
            Some(last) => Some(last.saturating_add(CHECK_INTERVAL_MS)),
            None => Some(now),
        }
    }

    fn request(&self, updater: &dyn Updater) -> Result<UpdateStatus> {
        // The new version is in place and waiting for a restart. Nothing a
        // check could find would change what the next press does.
        if self.installed.load(Ordering::SeqCst) {
            return Ok(self.status());
        }
        let now = self.clock.now_ms();
        // Recorded before the request, so a question asked while it is
        // running already sees it.
        *self.last_attempt.lock().expect("update attempt lock") = Some(now);
        let found = updater.check().map_err(|fault| fault.error(&self.app))?;
        *self.last_success.lock().expect("update success lock") = Some(now);

        let mut offer = self.offer.lock().expect("update offer lock");
        // A version that is no longer on offer takes its download with it:
        // what was verified was the old file.
        if offer.as_ref().map(|offer| &offer.release) != found.as_ref() {
            *offer = found.map(|release| Offer {
                release,
                downloaded: false,
            });
        }
        Ok(self.state_of(offer.as_ref()))
    }

    /// Fetches the version on offer, once someone has pressed for it.
    ///
    /// Any failure leaves `downloaded` false and the installed app untouched,
    /// so losing the network halfway costs the partial file and nothing else.
    pub fn download(&self, progress: &mut dyn FnMut(u64, Option<u64>)) -> Result<UpdateStatus> {
        let updater = self.installer("download")?;
        // The update is already in place: there is nothing left to fetch.
        if self.installed.load(Ordering::SeqCst) {
            return Ok(self.status());
        }
        let release = {
            let mut offer = self.offer.lock().expect("update offer lock");
            let Some(offer) = offer.as_mut() else {
                // Nothing to fetch is not a network failure.
                return Ok(self.state(UpdateState::UpToDate, None));
            };
            offer.downloaded = false;
            offer.release.clone()
        };

        updater
            .download(&release, progress)
            .map_err(|fault| fault.error(&self.app))?;
        // A check may have found another version meanwhile. What is kept is
        // the one that was pressed for, so that is the one on offer. The next
        // check finds the other again, and retires this download.
        let kept = Offer {
            release,
            downloaded: true,
        };
        let status = self.state_of(Some(&kept));
        *self.offer.lock().expect("update offer lock") = Some(kept);
        Ok(status)
    }

    /// The second press: install, then restart. A restart never interrupts a
    /// save.
    ///
    /// 1. **Before anything is installed** it refuses while a save is running
    ///    or the app says no, and refuses anything that was not downloaded and
    ///    verified first. Nothing is installed.
    /// 2. **The install.** Saves carry on as normal while it runs, even while
    ///    a password prompt waits for a person. If it fails, new saves were
    ///    never held off and the app carries on.
    /// 3. **The hold.** It waits for every save that is still running, one
    ///    that began during the install included, then holds new saves off: a
    ///    save from here on is refused before it writes anything, and is told
    ///    why.
    /// 4. **The app is asked again.** If it now says no, the hold is released
    ///    and saves succeed. The update is already in place, so the next press
    ///    starts here at 3 and never installs or reports a download again.
    /// 5. **The restart.** The app's last writes are made as it exits.
    ///
    /// **On Windows the install ends the app,** so 3 and 4 come before 2. The
    /// hold is taken only if no save is running, and the restart is refused
    /// if one is. The app is asked again under the hold, and a no releases it
    /// with no installer written or started. If the installer does not start,
    /// the hold is released and the app carries on.
    pub fn install_and_restart(&self) -> Result<()> {
        let updater = self.installer("install")?;
        if !self.installed.load(Ordering::SeqCst) {
            restart_guard(&self.app, writes_in_flight())?;
            self.ask_the_app()?;
            let Some(release) = self.downloaded_release() else {
                return Err(UpdateFault::CorruptDownload.error(&self.app));
            };
            if updater.install_ends_the_app() {
                return self.install_and_end(updater.as_ref(), &release);
            }
            updater
                .install(&release)
                .map_err(|fault| fault.error(&self.app))?;
            self.installed.store(true, Ordering::SeqCst);
        }

        let hold = RestartHold::take_after_saves();
        // Dropping the hold on the way out is what lets saves begin again.
        self.ask_the_app()?;
        let restarted = updater.restart().map_err(|fault| fault.error(&self.app));
        // Reached only where the restart did not end the process.
        drop(hold);
        restarted
    }

    /// The rest of the second press where the install ends the app.
    fn install_and_end(&self, updater: &dyn Updater, release: &Release) -> Result<()> {
        let Some(hold) = RestartHold::try_take() else {
            // A save began after the first question. It is not waited for:
            // the person presses again.
            restart_guard(&self.app, writes_in_flight())?;
            // It ended in the meantime, or another press holds saves off.
            return Err(UpdateFault::WriteInFlight.error(&self.app));
        };
        // No later than this. Once the install is called there is nowhere
        // left to put a no.
        self.ask_the_app()?;
        let started = updater
            .install(release)
            .map_err(|fault| fault.error(&self.app));
        // Reached only where the installer did not start.
        drop(hold);
        started
    }

    /// The updater, for a copy that can install. Any other copy is refused
    /// here, before anything is fetched or changed.
    fn installer(&self, operation: &str) -> Result<&Arc<dyn Updater>> {
        match self.updater.as_ref() {
            Some(updater) if self.installs => Ok(updater),
            _ => Err(cannot_update_itself(&self.app, operation)),
        }
    }

    fn ask_the_app(&self) -> Result<()> {
        match &self.restart_check {
            Some(check) => check().map_err(|no| no.with_context(REFUSED_BY.0, REFUSED_BY.1)),
            None => Ok(()),
        }
    }

    /// The version on offer, if a check found one. The app uses it to choose
    /// where its release notes open.
    pub fn pending_version(&self) -> Option<String> {
        let offer = self.offer.lock().expect("update offer lock");
        offer.as_ref().map(|offer| offer.release.version.clone())
    }

    /// The version on offer, if its file is downloaded and verified.
    fn downloaded_release(&self) -> Option<Release> {
        let offer = self.offer.lock().expect("update offer lock");
        offer
            .as_ref()
            .filter(|offer| offer.downloaded)
            .map(|offer| offer.release.clone())
    }

    /// What the pane draws for this offer. Nothing newer and nothing checked
    /// read the same from here. The pane tells them apart by when a check
    /// last succeeded.
    fn state_of(&self, offer: Option<&Offer>) -> UpdateStatus {
        match offer {
            Some(_) => self.state(UpdateState::Available, offer),
            None => self.state(UpdateState::UpToDate, None),
        }
    }

    fn state(&self, state: UpdateState, offer: Option<&Offer>) -> UpdateStatus {
        UpdateStatus {
            state,
            current_version: self.current_version.clone(),
            available: offer.map(|offer| offer.release.clone()),
            downloaded: offer.is_some_and(|offer| offer.downloaded),
            automatic: self.automatic,
            last_success_at: *self.last_success.lock().expect("update success lock"),
            download_page: self
                .updater
                .as_ref()
                .filter(|updater| self.installs && updater.install_ends_the_app())
                .and_then(|_| self.download_page.clone()),
        }
    }
}

/// Refuses a restart while a save is running.
///
/// The pane holds its button and says why, and that is the experience. This
/// is the guarantee: the count it is given is kept around the writes
/// themselves, so a save the window never started still holds the restart.
///
/// This is the answer before anything is installed. A save that begins after
/// it, while the update installs, is not refused and not cut off: the restart
/// waits for it, and takes the hold only then.
///
/// `saves_running` is what `writes_in_flight` returns: every write that has
/// begun and not ended, and every save of several writes around them. A save
/// of several writes counts once for itself and once for each write running
/// inside it. So the number goes into the refusal's context as `savesRunning`
/// and not as a number of writes, and only whether it is zero decides
/// anything.
pub fn restart_guard(app: &AppNames, saves_running: usize) -> Result<()> {
    if saves_running > 0 {
        return Err(UpdateFault::WriteInFlight
            .error(app)
            .with_context("savesRunning", saves_running.to_string()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kept_file::KeptFile;
    use std::sync::atomic::AtomicUsize;

    const NAMES: AppNames = AppNames {
        display: "Notes",
        file_tag: "notes",
    };

    /// A person with automatic checks on, and no check that ever succeeded.
    const ON: Schedule = Schedule {
        automatic: true,
        last_success_at: None,
    };

    /// An updater that never touches a network, and counts what it was asked.
    struct FakeUpdater {
        check_result: Mutex<std::result::Result<Option<Release>, UpdateFault>>,
        download_result: Mutex<std::result::Result<(), UpdateFault>>,
        checks: AtomicUsize,
        downloads: AtomicUsize,
        /// The record the real updater keeps, with a version's own number as
        /// its file.
        files: KeptFile<()>,
        /// Run once a download or a check is recorded in `files`, and before
        /// the path has recorded it: the moment the other one can end in.
        after_download: Mutex<Option<Box<dyn FnOnce() + Send>>>,
        after_check: Mutex<Option<Box<dyn FnOnce() + Send>>>,
    }

    impl FakeUpdater {
        fn new(check_result: std::result::Result<Option<Release>, UpdateFault>) -> Arc<Self> {
            Arc::new(Self {
                check_result: Mutex::new(check_result),
                download_result: Mutex::new(Ok(())),
                checks: AtomicUsize::new(0),
                downloads: AtomicUsize::new(0),
                files: KeptFile::new(),
                after_download: Mutex::new(None),
                after_check: Mutex::new(None),
            })
        }

        fn failing_download(self: &Arc<Self>, fault: UpdateFault) {
            *self.download_result.lock().unwrap() = Err(fault);
        }

        fn checks(&self) -> usize {
            self.checks.load(Ordering::SeqCst)
        }
    }

    /// Runs a hook once. It is taken out first, since it calls back in here.
    fn run(hook: &Mutex<Option<Box<dyn FnOnce() + Send>>>) {
        let hook = hook.lock().unwrap().take();
        if let Some(hook) = hook {
            hook();
        }
    }

    impl Updater for FakeUpdater {
        fn check(&self) -> std::result::Result<Option<Release>, UpdateFault> {
            self.checks.fetch_add(1, Ordering::SeqCst);
            let found = self.check_result.lock().unwrap().clone()?;
            self.files.found(found.clone().map(|release| (release, ())));
            run(&self.after_check);
            Ok(found)
        }

        fn download(
            &self,
            release: &Release,
            progress: &mut dyn FnMut(u64, Option<u64>),
        ) -> std::result::Result<(), UpdateFault> {
            self.downloads.fetch_add(1, Ordering::SeqCst);
            progress(512, Some(1024));
            (*self.download_result.lock().unwrap())?;
            self.files
                .update_for(release)
                .ok_or(UpdateFault::CorruptDownload)?;
            let file = release.version.clone().into_bytes();
            self.files.keep(release.clone(), (), file);
            run(&self.after_download);
            Ok(())
        }

        fn install(&self, release: &Release) -> std::result::Result<(), UpdateFault> {
            self.files.install(release, |(), file| {
                assert_eq!(file, release.version.as_bytes(), "another version's file");
                Ok(())
            })
        }

        fn restart(&self) -> std::result::Result<(), UpdateFault> {
            Ok(())
        }
    }

    /// A clock a test moves by hand, so a day passing is an assignment.
    struct TestClock(Mutex<u64>);

    impl TestClock {
        fn new() -> Arc<Self> {
            Arc::new(Self(Mutex::new(1_000)))
        }

        fn advance(&self, ms: u64) {
            *self.0.lock().unwrap() += ms;
        }
    }

    impl Clock for TestClock {
        fn now_ms(&self) -> u64 {
            *self.0.lock().unwrap()
        }
    }

    fn release(version: &str) -> Release {
        Release {
            version: version.to_owned(),
            date: Some("2026-09-19".to_owned()),
            notes: Some("- A fix".to_owned()),
        }
    }

    fn path_with(updater: Option<Arc<dyn Updater>>, clock: Arc<dyn Clock>) -> UpdatePath {
        UpdatePath::new(NAMES, updater, clock, "0.1.0").automatic_checks(true)
    }

    #[test]
    fn a_build_with_no_updater_is_unavailable_and_never_an_error() {
        let path = path_with(None, Arc::new(SystemClock));

        assert_eq!(path.status().state, UpdateState::Unavailable);
        let checked = path
            .check_now()
            .expect("an absent updater is not a failure");
        assert_eq!(checked.state, UpdateState::Unavailable);
        assert_eq!(checked.current_version, "0.1.0");
        assert!(checked.available.is_none());
    }

    #[test]
    fn nothing_newer_reads_as_up_to_date() {
        let updater = FakeUpdater::new(Ok(None));
        let path = path_with(Some(updater.clone()), TestClock::new());

        let checked = path
            .check_scheduled(&ON)
            .expect("a check that found nothing");

        assert_eq!(checked.state, UpdateState::UpToDate);
        assert!(checked.available.is_none());
        assert!(!checked.downloaded);
        assert_eq!(updater.checks(), 1);
    }

    #[test]
    fn a_newer_version_is_named_with_its_date_and_notes() {
        let updater = FakeUpdater::new(Ok(Some(release("0.2.0"))));
        let path = path_with(Some(updater), TestClock::new());

        let checked = path
            .check_scheduled(&ON)
            .expect("a check that found a version");

        assert_eq!(checked.state, UpdateState::Available);
        assert_eq!(
            checked.available,
            Some(release("0.2.0")),
            "the pane shows the version, the date and the notes from the manifest"
        );
        assert!(
            !checked.downloaded,
            "finding a version downloads nothing — consent is the first press"
        );
        // And it survives to the next render without a second request.
        assert_eq!(path.status().state, UpdateState::Available);
    }

    #[test]
    fn every_failure_reason_crosses_as_itself() {
        for fault in [
            UpdateFault::Offline,
            UpdateFault::Blocked,
            UpdateFault::BadManifest,
        ] {
            let updater = FakeUpdater::new(Err(fault));
            let path = path_with(Some(updater), TestClock::new());

            let error = path.check_now().expect_err("the check failed");

            assert_eq!(
                error.context.get("reason").map(String::as_str),
                Some(fault.as_str()),
                "the pane switches on the reason, not on the prose"
            );
            assert!(error.recoverable, "a second press is worth offering");
            assert!(
                !error.message.is_empty(),
                "a surface with no sentence of its own still needs one"
            );
        }
    }

    #[test]
    fn a_failed_check_makes_one_request_a_day_and_none_in_between() {
        let updater = FakeUpdater::new(Err(UpdateFault::Offline));
        let clock = TestClock::new();
        let path = path_with(Some(updater.clone()), clock.clone());

        path.check_scheduled(&ON).expect_err("offline");
        for _ in 0..5 {
            // Not due again, so nothing is asked and nothing has failed.
            path.check_scheduled(&ON).expect("no request is made");
        }

        assert_eq!(
            updater.checks(),
            1,
            "a failed attempt ends; there is no retry loop and no backoff"
        );

        clock.advance(CHECK_INTERVAL_MS);
        path.check_scheduled(&ON)
            .expect_err("the next day tries once");
        assert_eq!(updater.checks(), 2);
    }

    #[test]
    fn check_now_asks_again_inside_the_same_day() {
        let updater = FakeUpdater::new(Ok(None));
        let path = path_with(Some(updater.clone()), TestClock::new());

        path.check_scheduled(&ON).expect("the scheduled check");
        path.check_now().expect("Check now");

        assert_eq!(
            updater.checks(),
            2,
            "turning the automatic check off must never mean stranded"
        );
    }

    #[test]
    fn nothing_downloads_until_a_version_is_pending() {
        let updater = FakeUpdater::new(Ok(None));
        let path = path_with(Some(updater.clone()), TestClock::new());
        path.check_scheduled(&ON).expect("up to date");

        let after = path
            .download(&mut |_, _| {})
            .expect("nothing to fetch is not a network failure");

        assert_eq!(after.state, UpdateState::UpToDate);
        assert!(!after.downloaded);
    }

    #[test]
    fn a_download_reports_progress_and_ends_verified() {
        let updater = FakeUpdater::new(Ok(Some(release("0.2.0"))));
        let path = path_with(Some(updater), TestClock::new());
        path.check_scheduled(&ON).expect("a version is available");

        let mut frames = Vec::new();
        let after = path
            .download(&mut |received, total| frames.push((received, total)))
            .expect("the download finished");

        assert_eq!(frames, vec![(512, Some(1024))]);
        assert!(after.downloaded, "the pane's second press is now offered");
        assert_eq!(after.state, UpdateState::Available);
    }

    #[test]
    fn a_download_that_fails_leaves_the_installed_bundle_untouched() {
        let updater = FakeUpdater::new(Ok(Some(release("0.2.0"))));
        updater.failing_download(UpdateFault::BadSignature);
        let path = path_with(Some(updater.clone()), TestClock::new());
        path.check_scheduled(&ON).expect("a version is available");

        let error = path
            .download(&mut |_, _| {})
            .expect_err("the download did not verify");

        assert_eq!(
            error.context.get("reason").map(String::as_str),
            Some("badSignature")
        );
        // That a restart asked for now installs nothing is shown in
        // `tests/restart.rs`, with the rest of what a restart does: it
        // reads the count of saves and takes the hold, which belong to the
        // process, and the tests beside this one write files.
        assert!(!path.status().downloaded);
    }

    #[test]
    fn a_version_that_is_withdrawn_takes_its_download_with_it() {
        let updater = FakeUpdater::new(Ok(Some(release("0.2.0"))));
        let path = path_with(Some(updater.clone()), TestClock::new());
        path.check_scheduled(&ON).expect("a version is available");
        path.download(&mut |_, _| {}).expect("downloaded");
        assert!(path.status().downloaded);

        *updater.check_result.lock().unwrap() = Ok(None);
        let after = path.check_now().expect("Check now");

        assert_eq!(after.state, UpdateState::UpToDate);
        assert!(
            !after.downloaded,
            "what was verified was the old file, so the press it earned goes too"
        );
    }

    /// 0.2.0 on offer, and a server that has 0.3.0 from now on.
    fn overtaken() -> (Arc<FakeUpdater>, Arc<UpdatePath>) {
        let updater = FakeUpdater::new(Ok(Some(release("0.2.0"))));
        let path = Arc::new(path_with(Some(updater.clone()), TestClock::new()));
        path.check_now().expect("a version is available");
        *updater.check_result.lock().unwrap() = Ok(Some(release("0.3.0")));
        (updater, path)
    }

    /// A check finds 0.3.0 when the file of 0.2.0 is kept and the path has
    /// not said so yet. What is kept is 0.2.0: it is offered under its own
    /// name, and it is there to install.
    #[test]
    fn a_check_that_ends_as_a_download_does_leaves_the_file_and_its_name_together() {
        let (updater, path) = overtaken();
        let checking = path.clone();
        *updater.after_download.lock().unwrap() = Some(Box::new(move || {
            checking.check_now().expect("a newer version is found");
        }));

        let after = path.download(&mut |_, _| {}).expect("downloaded");

        assert_eq!(after.available, Some(release("0.2.0")));
        assert!(after.downloaded);
        assert_eq!(path.status(), after, "and it reads the same when asked");
        assert_eq!(updater.install(&release("0.2.0")), Ok(()));

        // The next check offers the newer one, with nothing downloaded for it.
        let next = path.check_now().expect("Check now");
        assert_eq!(next.available, Some(release("0.3.0")));
        assert!(!next.downloaded, "0.2.0 is not 0.3.0 downloaded");
    }

    /// The other way round: the download ends when the check has its answer
    /// and the path has not recorded it. The newer version is then on offer,
    /// and a press fetches that one and not the file that is already there.
    #[test]
    fn a_download_that_ends_as_a_check_does_is_not_taken_for_the_newer_version() {
        let (updater, path) = overtaken();
        let (downloading, downloader) = (path.clone(), updater.clone());
        // What a download of 0.2.0, started before the check, does as it ends.
        *updater.after_check.lock().unwrap() = Some(Box::new(move || {
            let file = b"0.2.0".to_vec();
            downloader.files.keep(release("0.2.0"), (), file);
            *downloading.offer.lock().unwrap() = Some(Offer {
                release: release("0.2.0"),
                downloaded: true,
            });
        }));

        let after = path.check_now().expect("Check now");
        assert_eq!(after.available, Some(release("0.3.0")));
        assert!(!after.downloaded);

        let after = path.download(&mut |_, _| {}).expect("downloaded");
        assert_eq!(after.available, Some(release("0.3.0")));
        assert_eq!(updater.install(&release("0.3.0")), Ok(()));
    }

    #[test]
    fn the_restart_guard_is_the_guarantee_the_button_only_describes() {
        assert!(restart_guard(&NAMES, 0).is_ok());
        let error = restart_guard(&NAMES, 3).expect_err("three saves running");
        assert_eq!(
            error.context.get("savesRunning").map(String::as_str),
            Some("3")
        );
    }

    #[test]
    fn a_copy_that_cannot_update_itself_refuses_a_download_and_an_install() {
        let path = path_with(None, Arc::new(SystemClock));

        for (operation, error) in [
            ("download", path.download(&mut |_, _| {}).unwrap_err()),
            ("install", path.install_and_restart().unwrap_err()),
        ] {
            assert_eq!(error.code, ErrorCode::Unsupported);
            assert_eq!(error.unsupported_reason(), Some(UnsupportedReason::Install));
            assert_eq!(
                error.context.get("operation").map(String::as_str),
                Some(operation)
            );
        }
    }

    #[test]
    fn a_copy_that_can_only_check_downloads_and_installs_nothing() {
        let updater = FakeUpdater::new(Ok(Some(release("0.2.0"))));
        let path = path_with(Some(updater.clone()), TestClock::new()).without_install();

        let checked = path.check_now().expect("checks work");
        assert_eq!(checked.state, UpdateState::Available);

        let error = path.download(&mut |_, _| {}).unwrap_err();
        assert_eq!(error.unsupported_reason(), Some(UnsupportedReason::Install));
        let error = path.install_and_restart().unwrap_err();
        assert_eq!(error.unsupported_reason(), Some(UnsupportedReason::Install));
        assert_eq!(updater.downloads.load(Ordering::SeqCst), 0);
        assert!(!path.status().downloaded);
    }

    #[test]
    fn the_next_check_is_a_day_after_the_later_of_a_success_and_an_attempt() {
        let updater = FakeUpdater::new(Ok(None));
        let clock = TestClock::new();
        let path = path_with(Some(updater.clone()), clock.clone());

        // Neither: due at once.
        assert_eq!(path.next_check_in(&ON), Some(0));

        // A success the app stored half a day ago: due in half a day.
        let half = CHECK_INTERVAL_MS / 2;
        clock.advance(CHECK_INTERVAL_MS);
        let stored = Schedule {
            automatic: true,
            last_success_at: Some(clock.now_ms() - half),
        };
        assert_eq!(path.next_check_in(&stored), Some(half));

        // An attempt in this run is later, so the day is counted from it.
        *updater.check_result.lock().unwrap() = Err(UpdateFault::Offline);
        path.check_now().expect_err("offline");
        assert_eq!(path.next_check_in(&stored), Some(CHECK_INTERVAL_MS));
        assert_eq!(path.status().last_success_at, None);
    }

    #[test]
    fn no_check_is_scheduled_while_either_setting_is_off() {
        let updater = FakeUpdater::new(Ok(None));
        let off = Schedule {
            automatic: false,
            last_success_at: None,
        };

        let by_the_person = path_with(Some(updater.clone()), TestClock::new());
        assert_eq!(by_the_person.next_check_in(&off), None);
        by_the_person.check_scheduled(&off).expect("no request");

        let by_the_app = path_with(Some(updater.clone()), TestClock::new()).automatic_checks(false);
        assert_eq!(by_the_app.next_check_in(&ON), None);
        by_the_app.check_scheduled(&ON).expect("no request");
        assert!(!by_the_app.status().automatic);

        assert_eq!(updater.checks(), 0);
    }

    #[test]
    fn a_stored_time_in_the_future_does_not_put_the_check_off_without_end() {
        let updater = FakeUpdater::new(Ok(None));
        let clock = TestClock::new();
        let path = path_with(Some(updater), clock.clone());
        let ahead = Schedule {
            automatic: true,
            last_success_at: Some(clock.now_ms() + 400 * CHECK_INTERVAL_MS),
        };

        assert_eq!(path.next_check_in(&ahead), Some(CHECK_INTERVAL_MS));
    }

    #[test]
    fn the_reasons_are_the_ones_the_window_knows() {
        let reasons: Vec<&str> = UpdateFault::ALL
            .iter()
            .map(|fault| fault.as_str())
            .collect();

        assert_eq!(
            reasons,
            [
                "offline",
                "blocked",
                "badManifest",
                "badSignature",
                "corruptDownload",
                "installFailed",
                "unavailable",
                "writeInFlight"
            ]
        );
    }

    #[test]
    fn the_status_and_the_progress_cross_in_the_shape_the_window_reads() {
        let updater = FakeUpdater::new(Ok(Some(release("0.2.0"))));
        let path = path_with(Some(updater), TestClock::new());
        let status = path.check_now().expect("a version is available");

        assert_eq!(
            serde_json::to_value(&status).unwrap(),
            serde_json::json!({
                "state": "available",
                "currentVersion": "0.1.0",
                "available": {
                    "version": "0.2.0",
                    "date": "2026-09-19",
                    "notes": "- A fix"
                },
                "downloaded": false,
                "automatic": true,
                "lastSuccessAt": 1000
            })
        );
        assert_eq!(
            serde_json::to_value(UpdateProgress::Progress {
                received: 512,
                total: Some(1024)
            })
            .unwrap(),
            serde_json::json!({ "event": "progress", "data": { "received": 512, "total": 1024 } })
        );
        assert_eq!(
            serde_json::to_value(UpdateProgress::Started {
                version: "0.2.0".to_owned(),
                total: None
            })
            .unwrap(),
            serde_json::json!({ "event": "started", "data": { "version": "0.2.0", "total": null } })
        );
        assert_eq!(
            serde_json::to_value(UpdateProgress::Finished {
                version: "0.2.0".to_owned()
            })
            .unwrap(),
            serde_json::json!({ "event": "finished", "data": { "version": "0.2.0" } })
        );
    }
}
