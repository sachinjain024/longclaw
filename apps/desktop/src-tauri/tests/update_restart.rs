//! A save and a restart to update that overlap: the save wins (LC-319p, the
//! spec's correction 4 and its save and restart table).
//!
//! Each test drives the real update path over a real project on disk, with an
//! updater that installs and restarts only when the test says so. The hooks
//! put a save exactly where the row under test needs it: inside its own
//! replace window when restart is pressed, started while the update installs,
//! or begun once new saves are held off.
//!
//! The count of saves and the hold belong to the process, which is why these
//! are here and not beside `update.rs`: that file's own tests share a process
//! with hundreds that write files, and a hold taken there would refuse them.
//! Here every test takes `serially()`.

mod common;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

use common::{copy_representative_project, serially, start_engine, ticket_path};
use longclaw_desktop_lib::core::error::{LONGCLAW, RESTARTING_TO_UPDATE};
use longclaw_desktop_lib::core::storage::{
    self, writes_in_flight, HoldSeams, NewTicket, RestartHold,
};
use longclaw_desktop_lib::core::ticket::TicketEdit;
use longclaw_desktop_lib::core::{AppError, AppResult, ErrorCode, TicketRow};
use longclaw_desktop_lib::engine::ProjectEngine;
use longclaw_desktop_lib::registry::RegistryStore;
use longclaw_desktop_lib::update::{
    self, Clock, Release, RestartCheck, UpdateFault, UpdatePath, Updater,
};
use tauri_plugin_longshell_window::{
    Frame, SavedDisplay, WindowRecord, WindowStateStore, RECORD_VERSION,
};

type Hook = Box<dyn Fn() + Send + Sync>;

/// An updater that touches no network, no bundle and no process. It counts
/// what it was asked, and runs the test's hook at the two moments the update
/// path hands over to it: while the update installs, and at the restart, when
/// new saves are held off.
struct ScriptedUpdater {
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
            download: Mutex::new(Ok(())),
            install: Mutex::new(Ok(())),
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

    fn installs(&self) -> usize {
        self.installs.load(Ordering::SeqCst)
    }

    fn restarts(&self) -> usize {
        self.restarts.load(Ordering::SeqCst)
    }
}

impl Updater for ScriptedUpdater {
    fn check(&self) -> Result<Option<Release>, UpdateFault> {
        Ok(Some(Release {
            version: "0.2.0".to_owned(),
            date: Some("2026-09-19".to_owned()),
            notes: Some("- A fix".to_owned()),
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

    /// The app's restart never returns. This one does, so the test can read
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

/// The update path with a version found, downloaded and verified: where the
/// pane's second press, restart, is offered.
fn ready_to_restart(updater: &Arc<ScriptedUpdater>) -> UpdatePath {
    let path = update::path_over(Some(updater.clone()), Arc::new(FrozenClock), "0.1.0");
    path.check_scheduled(&update::FIRST_SCHEDULED)
        .expect("a version is available");
    path.download(&mut |_, _| {}).expect("downloaded");
    path
}

fn hash_of(engine: &ProjectEngine, key: &str) -> String {
    engine
        .snapshot()
        .tickets
        .iter()
        .find_map(|row| match row {
            TicketRow::Indexed(indexed) if indexed.key == key => Some(indexed.content_hash.clone()),
            _ => None,
        })
        .unwrap_or_else(|| panic!("{key} should be indexed"))
}

fn retitle(title: &str) -> TicketEdit {
    TicketEdit {
        title: Some(title.to_owned()),
        ..TicketEdit::default()
    }
}

fn reason(error: &AppError) -> Option<&str> {
    error.context.get("reason").map(String::as_str)
}

/// The same, for an error the updater plugin answered with.
fn update_reason(error: &longshell_core::Error) -> Option<&str> {
    error.context.get("reason").map(String::as_str)
}

/// Every file under `folder`, as paths from it, so a temporary file or a
/// half-made ticket folder anywhere below shows.
fn files_under(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = walkdir::WalkDir::new(folder)
        .into_iter()
        .map(Result::unwrap)
        .filter(|entry| entry.file_type().is_file())
        .map(|entry| {
            entry
                .path()
                .strip_prefix(folder)
                .unwrap()
                .display()
                .to_string()
        })
        .collect();
    names.sort();
    names
}

/// A ticket save on its own thread, parked inside its replace window: the new
/// bytes are beside the ticket, and the ticket is still the old one. This is
/// the moment a restart would lose the save.
struct ParkedSave {
    /// Receives once, when the save is inside its window.
    inside: Receiver<usize>,
    go_on: Sender<()>,
    done: JoinHandle<AppResult<()>>,
}

impl ParkedSave {
    fn start(save: impl FnOnce() -> AppResult<()> + Send + 'static) -> Self {
        let (is_inside, inside) = mpsc::channel();
        let (go_on, may_go_on) = mpsc::channel::<()>();
        let may_go_on = Mutex::new(may_go_on);
        let done = thread::spawn(move || {
            // Installed on this thread, which is the one that asks for the
            // save: the engine carries them to its worker.
            storage::install_replace_seams(storage::ReplaceSeams {
                before_swap: Some(Arc::new(move |_| {
                    is_inside.send(writes_in_flight()).unwrap();
                    may_go_on.lock().unwrap().recv().unwrap();
                })),
                ..storage::ReplaceSeams::default()
            });
            let saved = save();
            storage::clear_replace_seams();
            saved
        });
        Self {
            inside,
            go_on,
            done,
        }
    }

    /// Lets the save go on, and gives back what it returned.
    fn finish(self) -> AppResult<()> {
        self.go_on.send(()).unwrap();
        self.done.join().unwrap()
    }
}

/// A save is running when restart is pressed: refused, and nothing is
/// installed.
///
/// The ticket save is real and is inside its replace window when the button
/// is pressed. Once it has finished, the same press installs and restarts.
#[test]
fn a_ticket_being_saved_refuses_the_restart_and_nothing_is_installed() {
    let _serial = serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let hash = hash_of(&engine, "LC-2");
    let updater = ScriptedUpdater::new();
    let path = ready_to_restart(&updater);

    let saving = engine.clone();
    let save = ParkedSave::start(move || {
        saving
            .edit_ticket("LC-2", &retitle("A sentence somebody just typed"), &hash)
            .map(|_| ())
    });
    assert_eq!(save.inside.recv().unwrap(), 1, "one save is running");

    let refused = path
        .install_and_restart()
        .expect_err("the ticket is being saved");

    assert_eq!(refused.code, longshell_core::ErrorCode::Conflict);
    assert_eq!(update_reason(&refused), Some("writeInFlight"));
    assert_eq!(
        refused.context.get("savesRunning").map(String::as_str),
        Some("1")
    );
    assert_eq!(
        refused.message,
        "LongClaw is still saving. The restart will wait for it."
    );
    assert_eq!(updater.installs(), 0, "nothing is installed");
    assert_eq!(updater.restarts(), 0);

    save.finish().expect("the save was not disturbed");
    assert!(fs::read_to_string(ticket_path(&root, "LC-2"))
        .unwrap()
        .contains("A sentence somebody just typed"));

    path.install_and_restart().expect("the disk settled");
    assert_eq!((updater.installs(), updater.restarts()), (1, 1));
}

/// A save starts while the update installs, and is still running afterwards:
/// the save finishes, its bytes are on disk, then the app restarts once.
///
/// This is the spec's correction 4. The update path used to ask about saves
/// once, before it installed, so a ticket saved while the password prompt was
/// open could be cut off by the restart.
#[test]
fn a_ticket_saved_during_the_install_is_on_disk_before_the_one_restart() {
    let _serial = serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let hash = hash_of(&engine, "LC-2");
    let updater = ScriptedUpdater::new();
    let path = ready_to_restart(&updater);
    let events: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let save: Arc<Mutex<Option<ParkedSave>>> = Arc::new(Mutex::new(None));

    // While the update installs, a ticket save begins, and the install ends
    // with that save inside its replace window.
    {
        let (engine, events, save) = (engine.clone(), events.clone(), save.clone());
        updater.while_installing(move || {
            let (saving, hash) = (engine.clone(), hash.clone());
            let parked = ParkedSave::start(move || {
                saving
                    .edit_ticket("LC-2", &retitle("Saved while the update installed"), &hash)
                    .map(|_| ())
            });
            parked.inside.recv().unwrap();
            events
                .lock()
                .unwrap()
                .push("installed, with the save still running".to_owned());
            *save.lock().unwrap() = Some(parked);
        });
    }
    // The restart wants the hold and finds the save. Only now is the save let
    // go, so the restart was waiting on it and on nothing else.
    {
        let (events, save) = (events.clone(), save.clone());
        storage::install_hold_seams(HoldSeams {
            waiting: Some(Arc::new(move |running| {
                events
                    .lock()
                    .unwrap()
                    .push(format!("the restart waits for {running} save"));
                let saved = save.lock().unwrap().take().expect("the save").finish();
                saved.expect("a save that began during the install is not refused");
            })),
        });
    }
    // What is on disk at the moment the process would end.
    {
        let (events, ticket) = (events.clone(), ticket_path(&root, "LC-2"));
        updater.at_the_restart(move || {
            let on_disk = fs::read_to_string(&ticket).unwrap();
            events.lock().unwrap().push(format!(
                "restart, with the save {}",
                if on_disk.contains("Saved while the update installed") {
                    "on disk"
                } else {
                    "lost"
                }
            ));
        });
    }

    let restarted = path.install_and_restart();
    storage::clear_hold_seams();
    restarted.expect("the restart waited, then happened");

    assert_eq!(
        *events.lock().unwrap(),
        [
            "installed, with the save still running",
            "the restart waits for 1 save",
            "restart, with the save on disk",
        ]
    );
    assert_eq!((updater.installs(), updater.restarts()), (1, 1));
    assert_eq!(
        files_under(&root.join(".longclaw/tickets/LC-2")),
        files_under(
            &Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../../fixtures/representative-project/.longclaw/tickets/LC-2")
        ),
        "no temporary file is left beside the ticket"
    );
}

/// The same, for a save of two files: an attachment's bytes, then the ticket
/// that registers it. The restart waits for both.
///
/// The save is parked in its second write, with the attachment already on
/// disk and the ticket not yet naming it. Two saves are counted there, the
/// whole operation and the write inside it, which is how the restart is held
/// off between the two files as well as inside either.
#[test]
fn an_attachment_made_during_the_install_is_whole_before_the_restart() {
    let _serial = serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let hash = hash_of(&engine, "LC-2");
    let updater = ScriptedUpdater::new();
    let path = ready_to_restart(&updater);
    let save: Arc<Mutex<Option<ParkedSave>>> = Arc::new(Mutex::new(None));
    let counted = Arc::new(AtomicUsize::new(0));
    let attachments = root.join(".longclaw/tickets/LC-2/attachments");

    {
        let (engine, save, counted, attachments) = (
            engine.clone(),
            save.clone(),
            counted.clone(),
            attachments.clone(),
        );
        updater.while_installing(move || {
            let (saving, hash) = (engine.clone(), hash.clone());
            let parked = ParkedSave::start(move || {
                saving
                    .attach_bytes("LC-2", b"what was seen", "notes.txt", &hash)
                    .map(|_| ())
            });
            counted.store(parked.inside.recv().unwrap(), Ordering::SeqCst);
            assert_eq!(
                files_under(&attachments).len(),
                1,
                "the first of the two files is written"
            );
            *save.lock().unwrap() = Some(parked);
        });
    }
    {
        let save = save.clone();
        storage::install_hold_seams(HoldSeams {
            waiting: Some(Arc::new(move |_| {
                let saved = save.lock().unwrap().take().expect("the save").finish();
                saved.expect("the second file of a save that has begun is not refused");
            })),
        });
    }
    /// The ticket's text and the attachment files, as the process would end.
    type OnDisk = (String, Vec<String>);
    let at_the_restart: Arc<Mutex<Option<OnDisk>>> = Arc::new(Mutex::new(None));
    {
        let (seen, ticket, attachments) = (
            at_the_restart.clone(),
            ticket_path(&root, "LC-2"),
            attachments.clone(),
        );
        updater.at_the_restart(move || {
            *seen.lock().unwrap() = Some((
                fs::read_to_string(&ticket).unwrap(),
                files_under(&attachments),
            ));
        });
    }

    let restarted = path.install_and_restart();
    storage::clear_hold_seams();
    restarted.expect("the restart waited, then happened");

    assert_eq!(
        counted.load(Ordering::SeqCst),
        2,
        "the whole attach is one save, around the write inside it"
    );
    let (ticket, files) = at_the_restart.lock().unwrap().take().expect("it restarted");
    assert_eq!(files.len(), 1, "{files:?}");
    assert!(files[0].ends_with("-notes.txt"), "{files:?}");
    assert!(
        ticket.contains(&format!("attachments/{}", files[0])),
        "the ticket registers the file that is on disk"
    );
    assert_eq!(updater.restarts(), 1);
}

/// Every file LongClaw writes with `atomic_write` during `operation`, by name
/// and in order, with how many saves were counted as running inside that
/// write: the write itself, and one for each mark around it.
fn saves_counted_in(operation: impl FnOnce()) -> Vec<(String, usize)> {
    let seen: Arc<Mutex<Vec<(String, usize)>>> = Arc::new(Mutex::new(Vec::new()));
    let record = seen.clone();
    storage::install_inside_write(Arc::new(move |path| {
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        // An attachment's name begins with an id minted for it.
        let name = match name.split_once("-notes.txt") {
            Some(_) => "notes.txt".to_owned(),
            None => name,
        };
        record.lock().unwrap().push((name, writes_in_flight()));
    }));
    // The hook is the process's, so it is taken away however this ends: a
    // failed `expect` inside the operation would otherwise leave it for every
    // later test in the binary.
    struct Cleared;
    impl Drop for Cleared {
        fn drop(&mut self) {
            storage::clear_inside_write();
        }
    }
    let cleared = Cleared;
    operation();
    drop(cleared);
    let seen = seen.lock().unwrap().clone();
    seen
}

fn counted(files: &[(&str, usize)]) -> Vec<(String, usize)> {
    files
        .iter()
        .map(|(name, count)| ((*name).to_owned(), *count))
        .collect()
}

/// Every operation that writes more than one file is one save, so a restart
/// to update cannot fall between two of its files.
///
/// Each mark is read from inside the writes it is around: a file written
/// under one mark counts two saves there, itself and the mark, and a file
/// under two marks counts three. Each number below falls by one if a mark
/// around that file is taken away, and for each mark there is a row that only
/// it accounts for:
///
/// - attaching bytes, and attaching a file from disk: the attachment;
/// - creating a ticket: `ticket.md`;
/// - saving the registry: starring a project, where it is the only mark;
/// - saving project settings: `longclaw.yaml` on a rename;
/// - the agent instructions: `AGENTS.md`, one deeper than `longclaw.yaml`
///   beside it, on a rename and on a create;
/// - creating a project's files: `longclaw.yaml` on a create, against the
///   registry's files in the same create, which are outside that mark;
/// - creating a project, files and registry together: every file of a
///   create, each one deeper than the same file on a rename.
///
/// The ticket that registers an attachment is replaced and not written, so
/// this hook does not see it: the attachment test above reads the mark there.
#[test]
fn every_operation_of_several_files_is_counted_as_one_save_around_its_writes() {
    let _serial = serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let hash = hash_of(&engine, "LC-2");

    assert_eq!(
        saves_counted_in(|| {
            engine
                .attach_bytes("LC-2", b"what was seen", "notes.txt", &hash)
                .expect("attached");
        }),
        counted(&[("notes.txt", 2)]),
        "attaching bytes"
    );

    let source = _temp.path().join("notes.txt");
    fs::write(&source, "what was seen, from a file").unwrap();
    let hash = hash_of(&engine, "LC-2");
    assert_eq!(
        saves_counted_in(|| {
            engine
                .attach_path("LC-2", &source, &hash)
                .expect("attached");
        }),
        counted(&[("notes.txt", 2)]),
        "attaching a file from disk"
    );

    assert_eq!(
        saves_counted_in(|| {
            engine
                .create_ticket(&NewTicket {
                    title: "One save of a folder and a file".to_owned(),
                    ..NewTicket::default()
                })
                .expect("created");
        }),
        counted(&[("ticket.md", 2)]),
        "creating a ticket"
    );

    let app_data = tempfile::tempdir().unwrap();
    let registry = RegistryStore::load(app_data.path()).expect("an empty registry");
    let folder = tempfile::tempdir().unwrap();
    let mut created = None;
    assert_eq!(
        saves_counted_in(|| {
            created = Some(
                registry
                    .create(folder.path(), "Field notes", "FN", "indigo")
                    .expect("created"),
            );
        }),
        counted(&[
            ("longclaw.yaml", 3),
            ("AGENTS.md", 4),
            ("CLAUDE.md", 4),
            ("project-registry.json", 3),
            ("project-registry.backup.json", 3),
        ]),
        "creating a project: its files, then a first registry and its backup"
    );
    let project = created.expect("the project");

    assert_eq!(
        saves_counted_in(|| {
            registry
                .update_name(&project.id, "Field notes, renamed")
                .expect("renamed");
        }),
        counted(&[
            ("longclaw.yaml", 2),
            ("AGENTS.md", 3),
            ("CLAUDE.md", 3),
            ("project-registry.backup.json", 3),
            ("project-registry.json", 3),
        ]),
        "saving project settings: the settings, the instructions made from them, the registry"
    );

    assert_eq!(
        saves_counted_in(|| {
            registry.set_starred(&project.id, true).expect("starred");
        }),
        counted(&[
            ("project-registry.backup.json", 2),
            ("project-registry.json", 2),
        ]),
        "saving the registry: the backup, then the file"
    );
    assert_eq!(writes_in_flight(), 0);
}

/// The hold is taken, then a save starts: it is refused, its file is
/// unchanged and no temporary file is left.
///
/// The restart hook runs where the app's process would be ending. Each kind
/// of save a person can make there is tried, and each gets LongClaw's own
/// sentence: recoverable, and never a ticket conflict.
#[test]
fn a_save_in_the_instant_of_the_restart_is_refused_with_a_message_and_writes_nothing() {
    let _serial = serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let hash = hash_of(&engine, "LC-2");
    let updater = ScriptedUpdater::new();
    let path = ready_to_restart(&updater);
    let tickets = root.join(".longclaw/tickets");
    let before = (
        fs::read(ticket_path(&root, "LC-2")).unwrap(),
        files_under(&tickets),
    );
    let folders_before = fs::read_dir(&tickets).unwrap().count();

    let refusals: Arc<Mutex<Vec<AppError>>> = Arc::new(Mutex::new(Vec::new()));
    {
        let (engine, hash, refusals) = (engine.clone(), hash.clone(), refusals.clone());
        updater.at_the_restart(move || {
            let mut refusals = refusals.lock().unwrap();
            refusals.push(
                engine
                    .edit_ticket("LC-2", &retitle("Typed as the app went away"), &hash)
                    .expect_err("an edit"),
            );
            refusals.push(
                engine
                    .attach_bytes("LC-2", b"what was seen", "notes.txt", &hash)
                    .expect_err("an attachment"),
            );
            refusals.push(
                engine
                    .create_ticket(&NewTicket {
                        title: "Filed as the app went away".to_owned(),
                        ..NewTicket::default()
                    })
                    .expect_err("a new ticket"),
            );
        });
    }

    path.install_and_restart().expect("it restarted");

    let refusals = refusals.lock().unwrap();
    assert_eq!(refusals.len(), 3);
    for refused in refusals.iter() {
        assert_eq!(refused.message, RESTARTING_TO_UPDATE);
        assert_eq!(
            refused.message,
            "Your change was not saved because LongClaw is restarting to update."
        );
        assert_eq!(reason(refused), Some("restarting"));
        assert!(refused.recoverable, "the same save works after the restart");
        assert_ne!(
            refused.code,
            ErrorCode::Conflict,
            "nothing changed on disk under anybody"
        );
        assert_eq!(refused.code, ErrorCode::Io);
    }
    assert_eq!(
        (
            fs::read(ticket_path(&root, "LC-2")).unwrap(),
            files_under(&tickets)
        ),
        before,
        "the ticket is byte for byte what it was, with no temporary file, no attachment and no \
         new ticket beside it"
    );
    assert_eq!(
        fs::read_dir(&tickets).unwrap().count(),
        folders_before,
        "no folder was claimed for the ticket that was not created"
    );

    // This restart returned, as the app's never does, and the hold went with
    // it: the save that was refused is made.
    engine
        .edit_ticket("LC-2", &retitle("Typed as the app went away"), &hash)
        .expect("saves begin again");
}

/// The install fails, or the password prompt is declined: the old version
/// keeps running, and the next save succeeds.
///
/// Both reach the update path as the same refusal (the plugin's adapter turns
/// every step of the bundle replacement into it, the declined prompt
/// included). The app's window is the running process's own: nothing here
/// closes or hides one, and the one call that ends the process is never made.
#[test]
fn a_failed_install_leaves_the_app_running_and_the_next_save_succeeds() {
    let _serial = serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let hash = hash_of(&engine, "LC-2");
    let updater = ScriptedUpdater::new();
    *updater.install.lock().unwrap() = Err(UpdateFault::InstallFailed);
    let path = ready_to_restart(&updater);

    let failed = path.install_and_restart().expect_err("the install failed");

    assert_eq!(update_reason(&failed), Some("installFailed"));
    assert_eq!(updater.installs(), 1);
    assert_eq!(updater.restarts(), 0, "the app is never asked to end");
    assert!(
        RestartHold::try_take().is_some(),
        "new saves are not held off"
    );
    engine
        .edit_ticket("LC-2", &retitle("Saved after the update failed"), &hash)
        .expect("the next save succeeds");
    assert!(fs::read_to_string(ticket_path(&root, "LC-2"))
        .unwrap()
        .contains("Saved after the update failed"));

    // Try again is a second attempt at the install, as it was (LC-265y).
    *updater.install.lock().unwrap() = Ok(());
    path.install_and_restart().expect("the second try");
    assert_eq!((updater.installs(), updater.restarts()), (2, 1));
}

/// The app says no when asked again, once the update is in place: saves
/// succeed, a second press does not fail, and the restart happens after the
/// app says yes.
///
/// LongClaw registers no answer of its own today, so this drives the seam the
/// answer comes through. The first ask, before anything is installed, is
/// shown as well: a no there installs nothing.
#[test]
fn the_app_saying_no_after_the_install_holds_the_restart_until_it_says_yes() {
    let _serial = serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let hash = hash_of(&engine, "LC-2");
    let updater = ScriptedUpdater::new();
    let asked = Arc::new(AtomicUsize::new(0));
    let says_no = Arc::new(AtomicBool::new(true));
    // Whether each ask after the install was made under the hold (LC-319p
    // 9.7): asked ahead of it, the app could say yes, a save could begin, and
    // the answer would be stale by the time the hold was taken.
    let under_the_hold = Arc::new(Mutex::new(Vec::new()));
    let check: RestartCheck = {
        let (asked, says_no) = (asked.clone(), says_no.clone());
        let under_the_hold = under_the_hold.clone();
        Arc::new(move || {
            // Yes to the first ask, which lets the install go ahead. After
            // that, whatever the test has set.
            let ask = asked.fetch_add(1, Ordering::SeqCst);
            if ask > 0 {
                under_the_hold
                    .lock()
                    .unwrap()
                    .push(RestartHold::try_take().is_none());
            }
            if ask > 0 && says_no.load(Ordering::SeqCst) {
                return Err(longshell_core::Error::new(
                    longshell_core::ErrorCode::Conflict,
                    "An import is still running.",
                    true,
                ));
            }
            Ok(())
        })
    };
    let path = update::path_over(Some(updater.clone()), Arc::new(FrozenClock), "0.1.0")
        .with_restart_check(check);
    path.check_scheduled(&update::FIRST_SCHEDULED)
        .expect("a version is available");
    path.download(&mut |_, _| {}).expect("downloaded");

    let first = path.install_and_restart().expect_err("the app said no");

    assert_eq!(first.message, "An import is still running.");
    assert_eq!(asked.load(Ordering::SeqCst), 2, "asked before and after");
    assert_eq!((updater.installs(), updater.restarts()), (1, 0));
    let saved = engine
        .edit_ticket("LC-2", &retitle("Saved while the restart waits"), &hash)
        .expect("the hold was released, and saves succeed");

    // A second press while the answer is still no is the same answer. It is
    // never a failed download, though the download is spent, and it installs
    // nothing again.
    let second = path.install_and_restart().expect_err("still no");
    assert_eq!(second.message, "An import is still running.");
    assert_eq!(update_reason(&second), None, "not a failure of the update");
    assert_eq!((updater.installs(), updater.restarts()), (1, 0));
    engine
        .edit_ticket("LC-2", &retitle("Saved again"), saved.ticket.content_hash())
        .expect("saves still succeed");

    says_no.store(false, Ordering::SeqCst);
    path.install_and_restart()
        .expect("the app said yes, and the restart happened");
    assert_eq!((updater.installs(), updater.restarts()), (1, 1));
    assert_eq!(
        *under_the_hold.lock().unwrap(),
        [true, true, true],
        "every ask after the install comes with new saves held off"
    );
}

/// A no from the app before anything is installed refuses the press, as a
/// save in flight does.
#[test]
fn the_app_saying_no_when_restart_is_pressed_installs_nothing() {
    let _serial = serially();
    let updater = ScriptedUpdater::new();
    let check: RestartCheck = Arc::new(|| {
        Err(longshell_core::Error::new(
            longshell_core::ErrorCode::Conflict,
            "Not now.",
            true,
        ))
    });
    let path = update::path_over(Some(updater.clone()), Arc::new(FrozenClock), "0.1.0")
        .with_restart_check(check);
    path.check_scheduled(&update::FIRST_SCHEDULED)
        .expect("a version is available");
    path.download(&mut |_, _| {}).expect("downloaded");

    let refused = path.install_and_restart().expect_err("the app said no");

    assert_eq!(refused.message, "Not now.");
    assert_eq!((updater.installs(), updater.restarts()), (0, 0));
    assert!(RestartHold::try_take().is_some(), "saves are not held off");
}

/// A restart asked for with nothing verified to install is refused before
/// anything is installed. Moved here from `update.rs`'s own tests, with the
/// rest of what a restart does.
#[test]
fn a_restart_with_no_verified_download_installs_nothing() {
    let _serial = serially();
    let updater = ScriptedUpdater::new();
    *updater.download.lock().unwrap() = Err(UpdateFault::BadSignature);
    let path = update::path_over(Some(updater.clone()), Arc::new(FrozenClock), "0.1.0");
    path.check_scheduled(&update::FIRST_SCHEDULED)
        .expect("a version is available");
    path.download(&mut |_, _| {})
        .expect_err("the download did not verify");

    let refused = path
        .install_and_restart()
        .expect_err("nothing verified to install");

    assert_eq!(update_reason(&refused), Some("corruptDownload"));
    assert_eq!(updater.installs(), 0, "no half-applied update exists");
    assert_eq!(updater.restarts(), 0);
}

/// The window is moved before the last writes, then the app restarts to
/// update: its place is on disk for the new version to open at.
///
/// LongClaw's last write is the window's place, which the window plugin makes
/// as the app exits. At the restart new saves are held off, and that write is
/// the one that is not: an ordinary write of the same record is refused. That
/// the record brings the window back at exactly those coordinates is the
/// plugin's own test, and `window.rs`'s.
#[test]
fn the_windows_place_is_written_as_longclaw_exits_to_restart() {
    let _serial = serially();
    let temp = tempfile::tempdir().unwrap();
    let folder: PathBuf = temp.path().join("app-support");
    let left_at = Frame {
        x: 300.0,
        y: 90.0,
        width: 1000.0,
        height: 700.0,
    };
    let record = WindowRecord {
        version: RECORD_VERSION,
        frame: left_at,
        title_bar: 28.0,
        side_borders: 0.0,
        maximized: false,
        display: SavedDisplay {
            name: "Built-in Retina Display".to_owned(),
            x: 0.0,
            y: 0.0,
            width: 1512.0,
            height: 982.0,
        },
    };
    let updater = ScriptedUpdater::new();
    let path = ready_to_restart(&updater);
    let refused_code = Arc::new(Mutex::new(None));
    {
        let (folder, record, refused_code) = (folder.clone(), record.clone(), refused_code.clone());
        updater.at_the_restart(move || {
            let store = WindowStateStore::load(LONGCLAW, &folder);
            *refused_code.lock().unwrap() =
                Some(store.write(record.clone()).map_err(|error| error.code));
            store
                .write_at_exit(record.clone())
                .expect("the last write is not refused");
        });
    }

    path.install_and_restart().expect("it restarted");

    assert_eq!(
        *refused_code.lock().unwrap(),
        Some(Err(longshell_core::ErrorCode::Restarting)),
        "a write that is not one of the last is refused like any save"
    );
    assert_eq!(
        WindowStateStore::load(LONGCLAW, &folder)
            .record()
            .map(|saved| saved.frame),
        Some(left_at)
    );
    assert_eq!(files_under(&folder), ["window-state.json"]);
}
