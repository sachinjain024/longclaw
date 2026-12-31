//! A save and a restart that overlap: the save wins, and a save that cannot
//! is refused whole.
//!
//! The hold and the count of saves belong to the process, so these tests have
//! a test binary to themselves and take turns in it. A hold taken beside the
//! other tests' writes would refuse them.

use std::fs;
use std::path::Path;
use std::sync::mpsc;
use std::sync::{Arc, Barrier, Mutex, MutexGuard};
use std::thread;

use longshell_core::{
    atomic_replace, atomic_write, atomic_write_at_exit, begin_save, clear_hold_seams,
    clear_inside_write, clear_replace_seams, content_hash, install_hold_seams,
    install_inside_write, install_replace_seams, make_last_writes, on_last_writes,
    writes_in_flight, AppNames, ErrorCode, HoldSeams, ReplaceSeams, RestartHold,
};

const APP: AppNames = AppNames {
    display: "Notes",
    file_tag: "notes",
};

const SAVING: &str = "Saving the list";

fn serially() -> MutexGuard<'static, ()> {
    static TURN: Mutex<()> = Mutex::new(());
    TURN.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn names_in(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

/// The hold is taken, then a save starts: it returns `restarting`, its file
/// is unchanged and no temporary file is left. Each kind of save is asked.
#[test]
fn a_save_that_starts_after_the_hold_is_refused_and_writes_nothing() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");
    fs::write(&path, b"first").unwrap();

    let hold = RestartHold::try_take().expect("nothing is being saved");

    let written = atomic_write(&APP, SAVING, &path, b"second").unwrap_err();
    let replaced =
        atomic_replace(&APP, SAVING, &path, b"second", &content_hash(b"first")).unwrap_err();
    let created = atomic_write(&APP, SAVING, &temp.path().join("new.txt"), b"second").unwrap_err();
    let marked = begin_save(&APP, "Importing a list").unwrap_err();

    for error in [&written, &replaced, &created] {
        assert_eq!(error.code, ErrorCode::Restarting, "{error:?}");
        assert!(error.recoverable, "the same save works after the restart");
        assert_eq!(
            error.message,
            "Saving the list was stopped before anything was written, because Notes is restarting."
        );
    }
    assert_eq!(written.context["path"], path.display().to_string());
    assert_eq!(marked.code, ErrorCode::Restarting);
    assert!(marked.recoverable);
    assert!(
        !marked.context.contains_key("path"),
        "a save of several writes is not one file's"
    );
    assert_eq!(
        serde_json::to_value(&written).unwrap()["code"],
        "restarting",
        "its own code, which an app converts to its own"
    );
    assert_eq!(fs::read(&path).unwrap(), b"first");
    assert_eq!(names_in(temp.path()), ["list.txt"]);
    assert_eq!(writes_in_flight(), 0, "a refused save was never running");

    // A second hold is not granted over the first.
    assert!(RestartHold::try_take().is_none());

    // The restart did not happen after all, and saves begin again.
    drop(hold);
    atomic_write(&APP, SAVING, &path, b"second").unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"second");
    assert_eq!(names_in(temp.path()), ["list.txt"]);
}

/// The app's last writes are not refused by the hold: they are what it is
/// held for.
#[test]
fn the_last_writes_land_while_the_hold_is_held() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("window.json");
    fs::write(&path, b"where it was").unwrap();

    let _hold = RestartHold::try_take().expect("nothing is being saved");

    atomic_write(&APP, "Saving the window", &path, b"where it is").unwrap_err();
    atomic_write_at_exit(&APP, "Saving the window", &path, b"where it is").unwrap();

    assert_eq!(fs::read(&path).unwrap(), b"where it is");
    assert_eq!(names_in(temp.path()), ["window.json"]);
}

/// Where the process is ended with no exit event, the registered last writes
/// are made in order, under the hold, and again if the app carried on.
#[test]
fn registered_last_writes_are_made_in_order_under_the_hold_each_time_they_are_asked_for() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("place.txt");
    let made = Arc::new(Mutex::new(Vec::new()));
    for name in ["first", "second"] {
        let (made, path) = (made.clone(), path.clone());
        on_last_writes(move || {
            atomic_write_at_exit(&APP, SAVING, &path, name.as_bytes()).expect("the write lands");
            made.lock().unwrap().push(name);
        });
    }
    assert!(!path.exists(), "nothing is written until it is asked for");

    for _ in 0..2 {
        let _hold = RestartHold::try_take().expect("nothing is being saved");
        make_last_writes();
    }

    assert_eq!(
        *made.lock().unwrap(),
        ["first", "second", "first", "second"]
    );
    assert_eq!(fs::read(&path).unwrap(), b"second");
}

/// A save is running when the hold is wanted. Asked once, the answer is no.
/// Asked to wait, the hold comes only after the save has finished, with its
/// bytes on disk.
#[test]
fn the_hold_is_not_granted_while_a_save_runs_and_waits_for_it_to_finish() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");
    fs::write(&path, b"first").unwrap();

    let (inside, is_inside) = mpsc::channel::<()>();
    let (go_on, may_go_on) = mpsc::channel::<()>();
    let may_go_on = Mutex::new(may_go_on);
    let saved_path = path.clone();
    let save = thread::spawn(move || {
        // Parks the save inside its own window: the new bytes are beside the
        // file and the file is still the old one.
        install_replace_seams(ReplaceSeams {
            before_swap: Some(Arc::new(move |_| {
                inside.send(()).unwrap();
                may_go_on.lock().unwrap().recv().unwrap();
            })),
            ..ReplaceSeams::default()
        });
        let result = atomic_replace(
            &APP,
            SAVING,
            &saved_path,
            b"second",
            &content_hash(b"first"),
        );
        clear_replace_seams();
        result
    });
    is_inside.recv().unwrap();

    assert_eq!(writes_in_flight(), 1);
    assert!(
        RestartHold::try_take().is_none(),
        "a restart now would cut the save off"
    );
    assert_eq!(fs::read(&path).unwrap(), b"first");

    // The hold is asked to wait. The hook runs once it has found the save
    // running, and only then is the save let go: so the hold was wanted while
    // the save ran, and what it finds when granted is what it waited for.
    let waited_for = Arc::new(Mutex::new(None));
    let saw = waited_for.clone();
    install_hold_seams(HoldSeams {
        waiting: Some(Arc::new(move |running| {
            *saw.lock().unwrap() = Some(running);
            go_on.send(()).unwrap();
        })),
    });
    let hold = RestartHold::take_after_saves();
    clear_hold_seams();

    assert_eq!(*waited_for.lock().unwrap(), Some(1));
    assert_eq!(
        fs::read(&path).unwrap(),
        b"second",
        "the save finished before the hold was granted"
    );
    assert_eq!(names_in(temp.path()), ["list.txt"]);
    assert_eq!(writes_in_flight(), 0);
    save.join().unwrap().expect("the save was not cut off");
    drop(hold);
}

/// One marked save of two writes, and the hold wanted between them: it is not
/// granted until both are done, and the second write is not refused.
#[test]
fn the_hold_wanted_between_the_two_writes_of_one_save_waits_for_both() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let picture = temp.path().join("picture.png");
    let list = temp.path().join("list.txt");
    fs::write(&list, b"no picture").unwrap();

    let save = begin_save(&APP, "Adding a picture").unwrap();
    atomic_write(&APP, "Adding a picture", &picture, b"the picture").unwrap();

    // Between the two writes nothing is being written, and the save is still
    // running.
    assert!(
        RestartHold::try_take().is_none(),
        "half the save is on disk"
    );

    let (waiting, is_waiting) = mpsc::channel::<usize>();
    let (granted, was_granted) = mpsc::channel::<(Vec<u8>, Vec<u8>, Vec<String>)>();
    let (release, may_release) = mpsc::channel::<()>();
    let (picture_then, list_then, folder) =
        (picture.clone(), list.clone(), temp.path().to_path_buf());
    let restart = thread::spawn(move || {
        install_hold_seams(HoldSeams {
            waiting: Some(Arc::new(move |running| waiting.send(running).unwrap())),
        });
        let hold = RestartHold::take_after_saves();
        clear_hold_seams();
        // What a restart at this moment would leave on disk.
        granted
            .send((
                fs::read(&picture_then).unwrap(),
                fs::read(&list_then).unwrap(),
                names_in(&folder),
            ))
            .unwrap();
        may_release.recv().unwrap();
        drop(hold);
    });

    // The restart is now known to want the hold, and to have found the save.
    assert_eq!(is_waiting.recv().unwrap(), 1);

    atomic_replace(
        &APP,
        "Adding a picture",
        &list,
        b"one picture",
        &content_hash(b"no picture"),
    )
    .expect("the second write of a save that has begun is not refused");
    assert!(
        was_granted.try_recv().is_err(),
        "both writes are done and the save has not ended, so nor has the wait"
    );

    drop(save);
    let (picture_at_grant, list_at_grant, names_at_grant) = was_granted.recv().unwrap();
    assert_eq!(picture_at_grant, b"the picture");
    assert_eq!(list_at_grant, b"one picture");
    assert_eq!(names_at_grant, ["list.txt", "picture.png"]);

    release.send(()).unwrap();
    restart.join().unwrap();
    assert_eq!(writes_in_flight(), 0);
}

/// The hook inside a write, which an app's tests read its marks through: it
/// runs once the write is counted and before it has written, and it sees the
/// marked save around the write as one more.
#[test]
fn the_hook_inside_a_write_sees_the_write_and_the_save_around_it() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");
    let seen = Arc::new(Mutex::new(Vec::new()));
    let record = seen.clone();
    install_inside_write(Arc::new(move |path| {
        record.lock().unwrap().push((
            path.to_path_buf(),
            path.exists(),
            writes_in_flight(),
            RestartHold::try_take().is_some(),
        ));
    }));

    atomic_write(&APP, SAVING, &path, b"first").unwrap();
    let save = begin_save(&APP, SAVING).unwrap();
    atomic_write(&APP, SAVING, &path, b"second").unwrap();
    drop(save);
    clear_inside_write();
    atomic_write(&APP, SAVING, &path, b"third").unwrap();

    assert_eq!(
        *seen.lock().unwrap(),
        [
            (path.clone(), false, 1, false),
            (path.clone(), true, 2, false)
        ],
        "once for each write while it was installed, and no hold was to be had inside one"
    );
    assert_eq!(fs::read(&path).unwrap(), b"third");
}

/// A save that begins while the hold waits for another is not refused, and is
/// waited for too: the hold comes at the first moment nothing is running.
#[test]
fn a_save_that_begins_while_the_hold_waits_is_waited_for_as_well() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");

    let first = begin_save(&APP, SAVING).unwrap();

    let (waiting, is_waiting) = mpsc::channel::<()>();
    let (granted, was_granted) = mpsc::channel::<Vec<u8>>();
    let path_then = path.clone();
    let restart = thread::spawn(move || {
        install_hold_seams(HoldSeams {
            waiting: Some(Arc::new(move |_| waiting.send(()).unwrap())),
        });
        let hold = RestartHold::take_after_saves();
        clear_hold_seams();
        granted.send(fs::read(&path_then).unwrap()).unwrap();
        drop(hold);
    });
    is_waiting.recv().unwrap();

    let second = begin_save(&APP, SAVING).expect("the hold is not held yet");
    drop(first);
    assert!(
        was_granted.try_recv().is_err(),
        "the second save is running"
    );
    atomic_write(&APP, SAVING, &path, b"second").unwrap();
    drop(second);

    assert_eq!(was_granted.recv().unwrap(), b"second");
    restart.join().unwrap();
}

/// How many times the race below is run. Each round is two threads let go at
/// the same moment by a barrier: one saves, one asks for the hold.
const ROUNDS: usize = 256;

/// How far one of the two is set back in a round, in turns of a loop that
/// does nothing. With none, the two meet as closely as the system lets them,
/// and the longer ones move the meeting point through the save.
const HEAD_STARTS: [u32; 8] = [0, 10, 100, 1_000, 10_000, 100_000, 1_000_000, 5_000_000];

/// Uses the processor for a while without asking the system for anything.
/// It orders nothing: it only moves where the two threads meet.
fn set_back(turns: u32) {
    for turn in 0..turns {
        std::hint::black_box(turn);
    }
}

/// A save and the hold, attempted at the same moment, many times over. Either
/// the save completes before the hold is granted, or it is refused. Never
/// both, and never half a save.
///
/// Nothing here waits on a clock, and no round's result depends on who won
/// it: every outcome the system can choose is checked for what it left on
/// disk. A round takes one of four shapes in turn (the save is a write or a
/// replace, the hold is asked for once or asked to wait), and in each shape
/// each side is set back by each of eight amounts, so the rounds do not all
/// fall the same way. The test fails if they did, since it would then have
/// shown one side only.
#[test]
fn a_save_and_the_hold_at_the_same_moment_never_both_win_and_never_leave_half_a_save() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");
    let (mut saved_first, mut refused, mut hold_refused) = (0, 0, 0);

    for round in 0..ROUNDS {
        // Long enough that half of it would not pass for either version.
        let old = format!("old {round} ").repeat(512).into_bytes();
        let new = format!("new {round} ").repeat(512).into_bytes();
        fs::write(&path, &old).unwrap();
        let replaces = round % 2 == 1;
        let waits = (round / 2) % 2 == 1;
        let save_is_set_back = (round / 4) % 2 == 1;
        let head_start = HEAD_STARTS[(round / 8) % HEAD_STARTS.len()];

        let together = Barrier::new(2);
        let (at_grant, seen_at_grant) = mpsc::channel::<Option<(Vec<u8>, Vec<String>)>>();
        let (release, may_release) = mpsc::channel::<()>();

        let saved = thread::scope(|scope| {
            let save = scope.spawn(|| {
                together.wait();
                if save_is_set_back {
                    set_back(head_start);
                }
                if replaces {
                    atomic_replace(&APP, SAVING, &path, &new, &content_hash(&old))
                } else {
                    atomic_write(&APP, SAVING, &path, &new)
                }
            });
            let (together, path, folder) = (&together, &path, temp.path());
            scope.spawn(move || {
                together.wait();
                if !save_is_set_back {
                    set_back(head_start);
                }
                let hold = if waits {
                    Some(RestartHold::take_after_saves())
                } else {
                    RestartHold::try_take()
                };
                // What a restart would leave, read while the hold is held.
                at_grant
                    .send(
                        hold.as_ref()
                            .map(|_| (fs::read(path).unwrap(), names_in(folder))),
                    )
                    .unwrap();
                // Held until the save has answered, so a save that is refused
                // was refused by this hold and not let through after it.
                may_release.recv().unwrap();
                drop(hold);
            });
            let saved = save.join().unwrap();
            release.send(()).unwrap();
            saved
        });

        let on_disk = fs::read(&path).unwrap();
        match (seen_at_grant.recv().unwrap(), saved) {
            // The save completed, then the hold was granted.
            (Some((bytes, names)), Ok(())) => {
                assert_eq!(bytes, new, "round {round}: granted over a running save");
                assert_eq!(names, ["list.txt"], "round {round}");
                assert_eq!(on_disk, new, "round {round}");
                saved_first += 1;
            }
            // The hold was granted, then the save was refused whole.
            (Some((bytes, names)), Err(error)) => {
                assert_eq!(
                    error.code,
                    ErrorCode::Restarting,
                    "round {round}: {error:?}"
                );
                assert_eq!(bytes, old, "round {round}: refused, and it wrote");
                assert_eq!(names, ["list.txt"], "round {round}");
                assert_eq!(on_disk, old, "round {round}: refused, and it wrote");
                refused += 1;
            }
            // The save was running, so the hold was not granted.
            (None, Ok(())) => {
                assert!(!waits, "round {round}: a hold that waits is always granted");
                assert_eq!(on_disk, new, "round {round}");
                hold_refused += 1;
            }
            (None, Err(error)) => {
                panic!("round {round}: no hold was granted, and the save failed: {error:?}")
            }
        }
        assert_eq!(names_in(temp.path()), ["list.txt"], "round {round}");
        assert_eq!(writes_in_flight(), 0, "round {round}");
        assert!(
            RestartHold::try_take().is_some(),
            "round {round}: the hold was released"
        );
    }

    assert_eq!(saved_first + refused + hold_refused, ROUNDS);
    assert!(
        refused > 0 && saved_first + hold_refused > 0,
        "every round fell the same way, so one side was never shown: the save finished first in \
         {saved_first}, the save was refused in {refused}, the hold was refused in {hold_refused}"
    );
    println!(
        "{ROUNDS} rounds: the save finished first in {saved_first}, the save was refused in \
         {refused}, the hold was refused in {hold_refused}"
    );
}
