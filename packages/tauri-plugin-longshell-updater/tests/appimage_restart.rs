//! When a save and a restart overlap on Linux, with the AppImage really
//! replaced.
//!
//! `restart.rs` drives the same second press on every system with an install
//! that does nothing. Here the install is the plugin's own replacement of an
//! AppImage file in a temporary folder, so each test also reads which version
//! is at the app's path when it ends. Nothing is restarted: the updater's
//! restart returns, so the test can read what a restart at that moment would
//! have left.
//!
//! The count of saves and the hold belong to the process, so the tests here
//! run one at a time.
#![cfg(target_os = "linux")]

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use longshell_core::{
    atomic_write, begin_save, clear_hold_seams, install_hold_seams, AppNames, Error, ErrorCode,
    HoldSeams, RestartHold, Save,
};
use tauri_plugin_longshell_updater::appimage_replace::replace;
use tauri_plugin_longshell_updater::{
    Clock, Leftovers, Release, RestartCheck, Schedule, UpdateFault, UpdatePath, Updater,
};

const NAMES: AppNames = AppNames {
    display: "Notes",
    file_tag: "notes",
};

const LEFTOVERS: Leftovers = Leftovers {
    beside: "nt",
    scratch: "notes",
};

const ON: Schedule = Schedule {
    automatic: true,
    last_success_at: None,
};

const APPIMAGE: &str = "Notes.AppImage";

fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Bytes that start as an AppImage does and then say which version they are.
fn appimage_of(version: &str) -> Vec<u8> {
    let mut bytes = b"\x7fELF\x02\x01\x01\x00AI\x02\x00\x00\x00\x00\x00".to_vec();
    bytes.extend_from_slice(format!("version {version}").as_bytes());
    bytes
}

/// A folder with 0.1.0 in it, as a person keeps an AppImage.
fn installed() -> (tempfile::TempDir, PathBuf) {
    let folder = tempfile::tempdir().unwrap();
    let appimage = folder.path().join(APPIMAGE);
    fs::write(&appimage, appimage_of("0.1.0")).unwrap();
    fs::set_permissions(&appimage, fs::Permissions::from_mode(0o755)).unwrap();
    (folder, appimage)
}

fn entries(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

type Hook = Box<dyn Fn() + Send + Sync>;

/// An updater whose install is the plugin's own replacement of the AppImage
/// at `appimage`, and which touches no network and no process.
struct AppImageUpdater {
    appimage: PathBuf,
    installs: AtomicUsize,
    restarts: AtomicUsize,
    while_installing: Mutex<Option<Hook>>,
    at_the_restart: Mutex<Option<Hook>>,
}

impl AppImageUpdater {
    fn at(appimage: &Path) -> Arc<Self> {
        Arc::new(Self {
            appimage: appimage.to_path_buf(),
            installs: AtomicUsize::new(0),
            restarts: AtomicUsize::new(0),
            while_installing: Mutex::new(None),
            at_the_restart: Mutex::new(None),
        })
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

impl Updater for AppImageUpdater {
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
        Ok(())
    }

    fn install(&self, _: &Release) -> Result<(), UpdateFault> {
        self.installs.fetch_add(1, Ordering::SeqCst);
        if let Some(hook) = self.while_installing.lock().unwrap().as_ref() {
            hook();
        }
        replace(&appimage_of("0.2.0"), &self.appimage, LEFTOVERS)
            .map_err(|_| UpdateFault::InstallFailed)
    }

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

fn path_for(updater: &Arc<AppImageUpdater>) -> UpdatePath {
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
fn a_save_running_when_restart_is_pressed_leaves_the_appimage_as_it_was() {
    let _serial = one_at_a_time();
    let (folder, appimage) = installed();
    let updater = AppImageUpdater::at(&appimage);
    let path = path_for(&updater);
    ready_to_restart(&path);

    let save = begin_save(&NAMES, "Saving").expect("a save begins");
    let refused = path.install_and_restart().expect_err("a save is running");
    drop(save);

    assert_eq!(reason(&refused), Some("writeInFlight"));
    assert_eq!(updater.counts(), (0, 0));
    assert_eq!(fs::read(&appimage).unwrap(), appimage_of("0.1.0"));
    assert_eq!(entries(folder.path()), [APPIMAGE]);
}

#[test]
fn a_save_begun_while_the_appimage_is_replaced_finishes_before_the_one_restart() {
    let _serial = one_at_a_time();
    let (_folder, appimage) = installed();
    let data = tempfile::tempdir().unwrap();
    let file = data.path().join("note.txt");
    let updater = AppImageUpdater::at(&appimage);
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
        let appimage = appimage.clone();
        install_hold_seams(HoldSeams {
            waiting: Some(Arc::new(move |saves| {
                assert_eq!(saves, 1);
                assert_eq!(
                    fs::read(&appimage).unwrap(),
                    appimage_of("0.2.0"),
                    "the new version is in place while the save still runs"
                );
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
    assert_eq!(fs::read(&appimage).unwrap(), appimage_of("0.2.0"));
}

#[test]
fn an_appimage_that_cannot_be_replaced_leaves_the_old_version_and_the_next_save_succeeds() {
    let _serial = one_at_a_time();
    let (folder, appimage) = installed();
    let data = tempfile::tempdir().unwrap();
    let file = data.path().join("note.txt");
    let updater = AppImageUpdater::at(&appimage);
    let path = path_for(&updater);
    ready_to_restart(&path);
    // The folder is not this person's to write to.
    fs::set_permissions(folder.path(), fs::Permissions::from_mode(0o555)).unwrap();

    let failed = path.install_and_restart();
    fs::set_permissions(folder.path(), fs::Permissions::from_mode(0o755)).unwrap();
    let failed = failed.expect_err("the install failed");

    assert_eq!(reason(&failed), Some("installFailed"));
    assert_eq!(updater.counts(), (1, 0), "nothing restarted");
    assert_eq!(fs::read(&appimage).unwrap(), appimage_of("0.1.0"));
    assert_eq!(entries(folder.path()), [APPIMAGE]);
    assert!(RestartHold::try_take().is_some(), "saves are not held off");
    atomic_write(&NAMES, "Saving", &file, b"saved after").expect("saves were never held off");

    // The download is still verified, so the press can be made again, and
    // with the folder writable it installs.
    assert!(path.status().downloaded);
    path.install_and_restart().expect("the second try installs");
    assert_eq!(updater.counts(), (2, 1));
    assert_eq!(fs::read(&appimage).unwrap(), appimage_of("0.2.0"));
    assert_eq!(entries(folder.path()), [APPIMAGE]);
}

#[test]
fn the_app_saying_no_after_the_appimage_is_replaced_holds_the_restart_until_it_says_yes() {
    let _serial = one_at_a_time();
    let (folder, appimage) = installed();
    let data = tempfile::tempdir().unwrap();
    let file = data.path().join("note.txt");
    let updater = AppImageUpdater::at(&appimage);
    let asked = Arc::new(AtomicUsize::new(0));
    let says_no = Arc::new(AtomicBool::new(true));
    let check: RestartCheck = {
        let (asked, says_no) = (asked.clone(), says_no.clone());
        Arc::new(move || {
            // Yes to the first ask, which lets the install go ahead. After
            // that, whatever the test has set.
            if asked.fetch_add(1, Ordering::SeqCst) > 0 && says_no.load(Ordering::SeqCst) {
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
    assert_eq!(updater.counts(), (1, 0));
    assert_eq!(fs::read(&appimage).unwrap(), appimage_of("0.2.0"));
    atomic_write(&NAMES, "Saving", &file, b"saved while the restart waits")
        .expect("the hold was released, and saves succeed");

    // A second press while the answer is still no does not fail as an
    // update, and replaces nothing again.
    let second = path.install_and_restart().expect_err("still no");
    assert_eq!(reason(&second), None, "not a failure of the update");
    assert_eq!(updater.counts(), (1, 0));

    says_no.store(false, Ordering::SeqCst);
    path.install_and_restart()
        .expect("the app said yes, and the restart happened");
    assert_eq!(updater.counts(), (1, 1));
    assert_eq!(fs::read(&appimage).unwrap(), appimage_of("0.2.0"));
    assert_eq!(entries(folder.path()), [APPIMAGE]);
    assert_eq!(fs::read(&file).unwrap(), b"saved while the restart waits");
}
