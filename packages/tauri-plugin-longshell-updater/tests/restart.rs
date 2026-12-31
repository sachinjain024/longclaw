//! When a save and a restart overlap, the save wins.
//!
//! Each test drives the second press, install and restart, with an updater
//! that touches no network, no app and no process, and with saves made
//! through the foundation as an app makes them.
//!
//! The count of saves and the hold belong to the process, so the tests here
//! run one at a time.

use std::fs;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use longshell_core::{
    atomic_write, begin_save, clear_hold_seams, install_hold_seams, AppNames, Error, ErrorCode,
    HoldSeams, RestartHold, Save,
};
use tauri_plugin_longshell_updater::{
    Clock, Release, RestartCheck, Schedule, UpdateFault, UpdatePath, Updater,
};

const NAMES: AppNames = AppNames {
    display: "Notes",
    file_tag: "notes",
};

const ON: Schedule = Schedule {
    automatic: true,
    last_success_at: None,
};

fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

type Hook = Box<dyn Fn() + Send + Sync>;

/// An updater that counts what it was asked, and runs the test's hook at the
/// two moments it is handed to: while the update installs, and at the
/// restart, when new saves are held off.
struct ScriptedUpdater {
    ends_the_app: AtomicBool,
    download: Mutex<Result<(), UpdateFault>>,
    install: Mutex<Result<(), UpdateFault>>,
    installs: AtomicUsize,
    restarts: AtomicUsize,
    while_installing: Mutex<Option<Hook>>,
    at_the_restart: Mutex<Option<Hook>>,
}

impl ScriptedUpdater {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            ends_the_app: AtomicBool::new(false),
            download: Mutex::new(Ok(())),
            install: Mutex::new(Ok(())),
            installs: AtomicUsize::new(0),
            restarts: AtomicUsize::new(0),
            while_installing: Mutex::new(None),
            at_the_restart: Mutex::new(None),
        })
    }

    /// As on Windows, where an installer that starts ends the app. Here the
    /// install returns, so the test can read what the process would have left.
    fn that_ends_the_app() -> Arc<Self> {
        let updater = Self::new();
        updater.ends_the_app.store(true, Ordering::SeqCst);
        updater
    }

    fn while_installing(&self, hook: impl Fn() + Send + Sync + 'static) {
        *self.while_installing.lock().unwrap() = Some(Box::new(hook));
    }

    fn at_the_restart(&self, hook: impl Fn() + Send + Sync + 'static) {
        *self.at_the_restart.lock().unwrap() = Some(Box::new(hook));
    }

    fn counts(&self) -> (usize, usize) {
        (
            self.installs.load(Ordering::SeqCst),
            self.restarts.load(Ordering::SeqCst),
        )
    }
}

impl Updater for ScriptedUpdater {
    fn check(&self) -> Result<Option<Release>, UpdateFault> {
        Ok(Some(Release {
            version: "0.2.0".to_owned(),
            date: None,
            notes: None,
        }))
    }

    fn download(
        &self,
        _: &Release,
        _: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<(), UpdateFault> {
        *self.download.lock().unwrap()
    }

    fn install(&self, _: &Release) -> Result<(), UpdateFault> {
        self.installs.fetch_add(1, Ordering::SeqCst);
        if let Some(hook) = self.while_installing.lock().unwrap().as_ref() {
            hook();
        }
        *self.install.lock().unwrap()
    }

    fn install_ends_the_app(&self) -> bool {
        self.ends_the_app.load(Ordering::SeqCst)
    }

    /// An app's restart never returns. This one does, so the test can read
    /// what a restart at this moment would have left.
    fn restart(&self) -> Result<(), UpdateFault> {
        self.restarts.fetch_add(1, Ordering::SeqCst);
        if let Some(hook) = self.at_the_restart.lock().unwrap().as_ref() {
            hook();
        }
        Ok(())
    }
}

struct FrozenClock;

impl Clock for FrozenClock {
    fn now_ms(&self) -> u64 {
        1_000
    }
}

fn path_for(updater: &Arc<ScriptedUpdater>) -> UpdatePath {
    UpdatePath::new(NAMES, Some(updater.clone()), Arc::new(FrozenClock), "0.1.0")
        .automatic_checks(true)
}

/// A version found, downloaded and verified: where the second press is
/// offered.
fn ready_to_restart(path: &UpdatePath) {
    path.check_scheduled(&ON).expect("a version is available");
    path.download(&mut |_, _| {}).expect("downloaded");
}

fn reason(error: &Error) -> Option<&str> {
    error.context.get("reason").map(String::as_str)
}

#[test]
fn a_save_running_when_restart_is_pressed_refuses_it_and_nothing_is_installed() {
    let _serial = one_at_a_time();
    let updater = ScriptedUpdater::new();
    let path = path_for(&updater);
    ready_to_restart(&path);

    let save = begin_save(&NAMES, "Saving").expect("a save begins");
    let refused = path.install_and_restart().expect_err("a save is running");
    drop(save);

    assert_eq!(refused.code, ErrorCode::Conflict);
    assert_eq!(reason(&refused), Some("writeInFlight"));
    assert_eq!(
        refused.context.get("savesRunning").map(String::as_str),
        Some("1")
    );
    assert_eq!(updater.counts(), (0, 0));
    assert!(RestartHold::try_take().is_some(), "saves are not held off");
}

#[test]
fn a_save_begun_during_the_install_finishes_before_the_one_restart() {
    let _serial = one_at_a_time();
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("note.txt");
    let updater = ScriptedUpdater::new();
    let path = path_for(&updater);
    ready_to_restart(&path);
    let events: Arc<Mutex<Vec<&str>>> = Arc::new(Mutex::new(Vec::new()));
    let running: Arc<Mutex<Option<Save>>> = Arc::new(Mutex::new(None));

    {
        let (events, running) = (events.clone(), running.clone());
        updater.while_installing(move || {
            // Not refused: new saves are not held off while it installs.
            *running.lock().unwrap() = Some(begin_save(&NAMES, "Saving").expect("a save begins"));
            events
                .lock()
                .unwrap()
                .push("a save began during the install");
        });
    }
    {
        // The hold finds the save running and waits. The save ends from
        // here, with its file written, which is what lets the hold be taken.
        let (events, running, file) = (events.clone(), running.clone(), file.clone());
        install_hold_seams(HoldSeams {
            waiting: Some(Arc::new(move |saves| {
                assert_eq!(saves, 1);
                atomic_write(&NAMES, "Saving", &file, b"written before the restart")
                    .expect("a write inside a running save is made");
                running.lock().unwrap().take();
                events.lock().unwrap().push("the save ended");
            })),
        });
    }
    {
        let (events, file) = (events.clone(), file.clone());
        updater.at_the_restart(move || {
            assert_eq!(
                fs::read(&file).unwrap(),
                b"written before the restart",
                "the save is on disk when the restart happens"
            );
            events.lock().unwrap().push("the restart");
        });
    }

    let outcome = path.install_and_restart();
    clear_hold_seams();
    outcome.expect("the restart happened");

    assert_eq!(
        *events.lock().unwrap(),
        [
            "a save began during the install",
            "the save ended",
            "the restart"
        ]
    );
    assert_eq!(updater.counts(), (1, 1));
}

#[test]
fn a_save_begun_at_the_restart_is_refused_and_writes_nothing() {
    let _serial = one_at_a_time();
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("note.txt");
    fs::write(&file, b"as it was").unwrap();
    let updater = ScriptedUpdater::new();
    let path = path_for(&updater);
    ready_to_restart(&path);
    let refusal: Arc<Mutex<Option<Error>>> = Arc::new(Mutex::new(None));

    {
        let (refusal, file) = (refusal.clone(), file.clone());
        updater.at_the_restart(move || {
            *refusal.lock().unwrap() = atomic_write(&NAMES, "Saving", &file, b"too late").err();
        });
    }
    path.install_and_restart().expect("the restart happened");

    let refusal = refusal
        .lock()
        .unwrap()
        .take()
        .expect("the save was refused");
    assert_eq!(refusal.code, ErrorCode::Restarting);
    assert!(refusal.recoverable);
    assert_eq!(fs::read(&file).unwrap(), b"as it was");
    let left: Vec<_> = fs::read_dir(folder.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(left, ["note.txt"], "no temporary file is left");
}

#[test]
fn a_failed_install_leaves_the_app_running_and_the_next_save_succeeds() {
    let _serial = one_at_a_time();
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("note.txt");
    let updater = ScriptedUpdater::new();
    *updater.install.lock().unwrap() = Err(UpdateFault::InstallFailed);
    let path = path_for(&updater);
    ready_to_restart(&path);

    let failed = path.install_and_restart().expect_err("the install failed");

    assert_eq!(reason(&failed), Some("installFailed"));
    assert_eq!(updater.counts(), (1, 0), "nothing restarted");
    atomic_write(&NAMES, "Saving", &file, b"saved after").expect("saves were never held off");
    // The download is still verified, so the press can be made again.
    assert!(path.status().downloaded);
    *updater.install.lock().unwrap() = Ok(());
    path.install_and_restart().expect("the second try installs");
    assert_eq!(updater.counts(), (2, 1));
}

#[test]
fn the_app_saying_no_when_restart_is_pressed_installs_nothing() {
    let _serial = one_at_a_time();
    let updater = ScriptedUpdater::new();
    let check: RestartCheck = Arc::new(|| Err(Error::new(ErrorCode::Conflict, "Not now.", true)));
    let path = path_for(&updater).with_restart_check(check);
    ready_to_restart(&path);

    let refused = path.install_and_restart().expect_err("the app said no");

    assert_eq!(refused.message, "Not now.");
    assert_eq!(
        refused.context.get("refusedBy").map(String::as_str),
        Some("app"),
        "so that the pane shows the app's own words"
    );
    assert_eq!(updater.counts(), (0, 0));
    assert!(RestartHold::try_take().is_some(), "saves are not held off");
}

#[test]
fn the_app_saying_no_after_the_install_holds_the_restart_until_it_says_yes() {
    let _serial = one_at_a_time();
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("note.txt");
    let updater = ScriptedUpdater::new();
    let asked = Arc::new(AtomicUsize::new(0));
    let says_no = Arc::new(AtomicBool::new(true));
    let held_at_the_second_ask = Arc::new(Mutex::new(Vec::new()));
    let check: RestartCheck = {
        let (asked, says_no) = (asked.clone(), says_no.clone());
        let (held, file) = (held_at_the_second_ask.clone(), file.clone());
        Arc::new(move || {
            // Yes to the first ask, which lets the install go ahead. After
            // that, whatever the test has set.
            let ask = asked.fetch_add(1, Ordering::SeqCst);
            if ask == 0 {
                return Ok(());
            }
            // Every later ask comes with new saves held off, so the app's
            // answer cannot be made stale by a save that begins after it.
            let refused = atomic_write(&NAMES, "Saving", &file, b"during the ask").err();
            held.lock()
                .unwrap()
                .push(refused.map(|error| error.code) == Some(ErrorCode::Restarting));
            if says_no.load(Ordering::SeqCst) {
                return Err(Error::new(
                    ErrorCode::Conflict,
                    "An import is still running.",
                    true,
                ));
            }
            Ok(())
        })
    };
    let path = path_for(&updater).with_restart_check(check);
    ready_to_restart(&path);

    let first = path.install_and_restart().expect_err("the app said no");

    assert_eq!(first.message, "An import is still running.");
    assert_eq!(asked.load(Ordering::SeqCst), 2, "asked before and after");
    assert_eq!(updater.counts(), (1, 0));
    atomic_write(&NAMES, "Saving", &file, b"saved while the restart waits")
        .expect("the hold was released, and saves succeed");

    // The update is in place, so nothing is checked for or fetched again.
    assert!(path.status().downloaded);
    assert_eq!(path.next_check_in(&ON), None);

    // A second press while the answer is still no is the same answer. It is
    // never a failed download, though the download is spent, and it installs
    // nothing again.
    let second = path.install_and_restart().expect_err("still no");
    assert_eq!(second.message, "An import is still running.");
    assert_eq!(reason(&second), None, "not a failure of the update");
    assert_eq!(updater.counts(), (1, 0));

    says_no.store(false, Ordering::SeqCst);
    path.install_and_restart()
        .expect("the app said yes, and the restart happened");
    assert_eq!(updater.counts(), (1, 1));
    assert_eq!(
        *held_at_the_second_ask.lock().unwrap(),
        [true, true, true],
        "each ask after the install was made with new saves held off"
    );
    assert_eq!(
        fs::read(&file).unwrap(),
        b"saved while the restart waits",
        "and no save made during an ask was written"
    );
}

#[test]
fn a_restart_with_no_verified_download_installs_nothing() {
    let _serial = one_at_a_time();
    let updater = ScriptedUpdater::new();
    *updater.download.lock().unwrap() = Err(UpdateFault::BadSignature);
    let path = path_for(&updater);
    path.check_scheduled(&ON).expect("a version is available");
    path.download(&mut |_, _| {})
        .expect_err("the download did not verify");

    let refused = path
        .install_and_restart()
        .expect_err("nothing verified to install");

    assert_eq!(reason(&refused), Some("corruptDownload"));
    assert_eq!(updater.counts(), (0, 0));
}

// --- Where the install ends the app, as on Windows ---
//
// The order is decided in one place for every system, so these run on all
// three. The demo app's tests on Windows drive it with real installers.

/// Records whether a save is refused as one made under the hold is.
fn saves_are_held_off(file: &std::path::Path) -> bool {
    atomic_write(&NAMES, "Saving", file, b"under the hold")
        .err()
        .map(|error| error.code)
        == Some(ErrorCode::Restarting)
}

#[test]
fn an_install_that_ends_the_app_is_refused_while_a_save_runs() {
    let _serial = one_at_a_time();
    let updater = ScriptedUpdater::that_ends_the_app();
    let path = path_for(&updater);
    ready_to_restart(&path);

    let save = begin_save(&NAMES, "Saving").expect("a save begins");
    let refused = path.install_and_restart().expect_err("a save is running");
    drop(save);

    assert_eq!(reason(&refused), Some("writeInFlight"));
    assert_eq!(updater.counts(), (0, 0), "no installer was started");
}

/// The save is one of several writes, and begins after the first question.
/// Here it is not waited for: nothing is installed, and the person presses
/// again.
#[test]
fn a_save_of_several_writes_begun_before_the_hold_refuses_an_install_that_ends_the_app() {
    let _serial = one_at_a_time();
    let folder = tempfile::tempdir().unwrap();
    let updater = ScriptedUpdater::that_ends_the_app();
    let asked = Arc::new(AtomicUsize::new(0));
    let running: Arc<Mutex<Option<Save>>> = Arc::new(Mutex::new(None));
    let check: RestartCheck = {
        let (asked, running) = (asked.clone(), running.clone());
        let first = folder.path().join("first.txt");
        Arc::new(move || {
            if asked.fetch_add(1, Ordering::SeqCst) == 0 {
                *running.lock().unwrap() = Some(begin_save(&NAMES, "Saving").expect("it begins"));
                atomic_write(&NAMES, "Saving", &first, b"one").expect("the first write");
            }
            Ok(())
        })
    };
    let path = path_for(&updater).with_restart_check(check);
    ready_to_restart(&path);

    let refused = path.install_and_restart().expect_err("a save is running");

    assert_eq!(reason(&refused), Some("writeInFlight"));
    assert_eq!(asked.load(Ordering::SeqCst), 1, "not asked again");
    assert_eq!(updater.counts(), (0, 0), "no installer was started");
    // The save goes on to its second write as if nothing had been pressed.
    atomic_write(&NAMES, "Saving", &folder.path().join("second.txt"), b"two")
        .expect("the second write");
    running.lock().unwrap().take();

    path.install_and_restart().expect("the next press installs");
    assert_eq!(updater.counts().0, 1);
}

#[test]
fn an_install_that_ends_the_app_starts_with_saves_held_off_and_the_app_asked_twice() {
    let _serial = one_at_a_time();
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("note.txt");
    fs::write(&file, b"as it was").unwrap();
    let updater = ScriptedUpdater::that_ends_the_app();
    let events: Arc<Mutex<Vec<(&str, bool)>>> = Arc::new(Mutex::new(Vec::new()));
    let check: RestartCheck = {
        let (events, probe) = (events.clone(), folder.path().join("probe.txt"));
        Arc::new(move || {
            let held = saves_are_held_off(&probe);
            events.lock().unwrap().push(("asked", held));
            Ok(())
        })
    };
    {
        let (events, file) = (events.clone(), file.clone());
        updater.while_installing(move || {
            let held = saves_are_held_off(&file);
            events.lock().unwrap().push(("the installer", held));
        });
    }
    let path = path_for(&updater).with_restart_check(check);
    ready_to_restart(&path);

    path.install_and_restart().expect("the installer started");

    assert_eq!(
        *events.lock().unwrap(),
        [("asked", false), ("asked", true), ("the installer", true)]
    );
    assert_eq!(fs::read(&file).unwrap(), b"as it was");
    let mut left: Vec<_> = fs::read_dir(folder.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    left.sort();
    assert_eq!(left, ["note.txt", "probe.txt"], "no temporary file is left");
    assert_eq!(updater.counts(), (1, 0), "the installer restarts the app");
}

#[test]
fn a_no_to_the_second_question_starts_no_installer_and_the_next_yes_does() {
    let _serial = one_at_a_time();
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("note.txt");
    let updater = ScriptedUpdater::that_ends_the_app();
    let asked = Arc::new(AtomicUsize::new(0));
    let check: RestartCheck = {
        let asked = asked.clone();
        Arc::new(move || match asked.fetch_add(1, Ordering::SeqCst) {
            1 => Err(Error::new(
                ErrorCode::Conflict,
                "An import is running.",
                true,
            )),
            _ => Ok(()),
        })
    };
    let path = path_for(&updater).with_restart_check(check);
    ready_to_restart(&path);

    let refused = path.install_and_restart().expect_err("the app said no");

    assert_eq!(refused.message, "An import is running.");
    assert_eq!(
        refused.context.get("refusedBy").map(String::as_str),
        Some("app")
    );
    assert_eq!(updater.counts(), (0, 0), "no installer was started");
    atomic_write(&NAMES, "Saving", &file, b"saved after").expect("the hold was released");
    assert!(path.status().downloaded, "the download is kept");

    path.install_and_restart().expect("the app said yes");
    assert_eq!(asked.load(Ordering::SeqCst), 4, "asked both times again");
    assert_eq!(updater.counts(), (1, 0));
}

#[test]
fn an_installer_that_does_not_start_releases_the_hold_and_can_be_tried_again() {
    let _serial = one_at_a_time();
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("note.txt");
    let updater = ScriptedUpdater::that_ends_the_app();
    *updater.install.lock().unwrap() = Err(UpdateFault::InstallFailed);
    let path = path_for(&updater);
    ready_to_restart(&path);

    let failed = path.install_and_restart().expect_err("it did not start");

    assert_eq!(reason(&failed), Some("installFailed"));
    assert_eq!(updater.counts(), (1, 0));
    atomic_write(&NAMES, "Saving", &file, b"saved after").expect("the hold was released");
    assert!(path.status().downloaded);
    *updater.install.lock().unwrap() = Ok(());
    path.install_and_restart().expect("the second try starts");
    assert_eq!(updater.counts(), (2, 0));
}

#[test]
fn the_download_page_is_in_the_status_only_where_the_install_ends_the_app() {
    let _serial = one_at_a_time();
    const PAGE: &str = "https://example.com/download";
    let json = |updater: Arc<ScriptedUpdater>| {
        let path = path_for(&updater).with_download_page(PAGE);
        serde_json::to_value(path.status()).unwrap()
    };

    assert_eq!(
        json(ScriptedUpdater::that_ends_the_app())["downloadPage"],
        PAGE
    );
    assert_eq!(json(ScriptedUpdater::new()).get("downloadPage"), None);
    let updater = ScriptedUpdater::that_ends_the_app();
    let checks_only = path_for(&updater)
        .with_download_page(PAGE)
        .without_install();
    assert_eq!(checks_only.status().download_page, None);
}
