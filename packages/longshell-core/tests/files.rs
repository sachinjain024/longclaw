//! What an app sees when it writes files through this crate: the bytes on disk,
//! what is left beside them, and the error it gets.

use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use longshell_core::{
    atomic_replace, atomic_replace_with_seams, atomic_write, content_hash, replace_is_refused_on,
    writes_in_flight, AppNames, BeforeSwap, Error, ErrorCode, ForcedRefusal, PutBack, ReplaceSeams,
    UnsupportedReason, WhichExchange, CONDITIONAL_REPLACE, REPLACE_REFUSED_ON,
};

const APP: AppNames = AppNames {
    display: "Notes",
    file_tag: "notes",
};

/// The count of writes in flight belongs to the process, so tests that write
/// take turns.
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

#[test]
fn a_write_creates_a_file_and_replaces_one_and_leaves_nothing_beside_it() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");

    atomic_write(&APP, "Saving the list", &path, b"first").unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"first");

    atomic_write(&APP, "Saving the list", &path, b"second").unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"second");
    assert_eq!(names_in(temp.path()), ["list.txt"]);
    assert_eq!(writes_in_flight(), 0);
}

#[test]
fn a_write_into_a_folder_that_is_gone_names_the_file_and_the_app() {
    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("gone").join("list.txt");

    let error = atomic_write(&APP, "Saving the list", &path, b"first").unwrap_err();

    assert_eq!(error.code, ErrorCode::Io);
    assert_eq!(
        error.message,
        "Saving the list failed for list.txt. It is no longer where Notes expected to find it."
    );
    assert_eq!(error.context["cause"], "missing");
    // The temporary file is the only place its name can be read after the call.
    let temporary = Path::new(&error.context["temporaryPath"]);
    let name = temporary.file_name().unwrap().to_str().unwrap();
    assert!(name.starts_with(".list.txt.notes-"), "{name}");
    assert!(name.ends_with(".tmp"), "{name}");
    assert_eq!(writes_in_flight(), 0, "a failed write is not outstanding");
}

#[cfg(unix)]
#[test]
fn a_write_keeps_the_permissions_of_the_file_it_replaces() {
    use std::os::unix::fs::PermissionsExt;

    let _turn = serially();
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");
    fs::write(&path, b"first").unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();

    atomic_write(&APP, "Saving the list", &path, b"second").unwrap();

    assert_eq!(
        fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o600
    );
}

/// Whether this system is one with a working exchange, read from the package's
/// one list. Where it is not, the recovery rows cannot happen, and the tests
/// for them have nothing to drive.
fn exchange_works_here() -> bool {
    !replace_is_refused_on(std::env::consts::OS)
}

/// A folder holding `list.txt`, which reads `read`.
fn folder_with_a_list() -> (tempfile::TempDir, PathBuf) {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");
    fs::write(&path, b"read").unwrap();
    (temp, path)
}

/// Replaces the version that reads `read` with `mine`, through `seams`.
fn replace_with(path: &Path, seams: ReplaceSeams) -> Result<(), Error> {
    atomic_replace_with_seams(
        &APP,
        "Saving the list",
        path,
        b"mine",
        &content_hash(b"read"),
        seams,
    )
}

/// A hook for the moment before the first exchange, which checks that the new
/// bytes are beside the file by then and notes that it ran. A refusal that
/// comes before anything is written never reaches it.
fn noting_the_new_bytes_beside() -> (Arc<AtomicBool>, BeforeSwap) {
    let reached = Arc::new(AtomicBool::new(false));
    let seen = Arc::clone(&reached);
    let before_swap: BeforeSwap = Arc::new(move |target| {
        let beside = names_in(target.parent().unwrap());
        assert_eq!(beside.len(), 2, "{beside:?}");
        seen.store(true, Ordering::SeqCst);
    });
    (reached, before_swap)
}

/// The refusal, whatever the reason: its own code, the three context entries,
/// the file byte for byte what it was, and no temporary file. `beside` is what
/// the folder held before the call, which is all it may hold after it.
fn assert_unsupported_and_untouched(
    error: &Error,
    reason: UnsupportedReason,
    path: &Path,
    before: &[u8],
    beside: &[String],
) {
    assert_eq!(error.code, ErrorCode::Unsupported);
    assert_eq!(error.unsupported_reason(), Some(reason));
    assert_eq!(error.context["reason"], reason.as_str());
    assert_eq!(error.context["operation"], CONDITIONAL_REPLACE);
    assert_eq!(error.context["path"], path.display().to_string());
    assert!(error.recoverable);
    assert!(error.message.contains("Notes"), "{}", error.message);
    assert!(
        error.message.contains("list.txt was left as it was"),
        "{}",
        error.message
    );
    assert_eq!(fs::read(path).unwrap(), before);
    assert_eq!(names_in(path.parent().unwrap()), beside);
    assert_eq!(writes_in_flight(), 0);
}

/// macOS, Linux and Windows each have a working replace, so none of them may
/// be on the list: a failing recovery test there cannot be cleared by
/// refusing.
#[test]
fn the_list_of_refusing_systems_names_none_of_the_three() {
    let listed: Vec<&str> = REPLACE_REFUSED_ON.iter().map(|system| system.os).collect();

    assert_eq!(listed, Vec::<&str>::new());
    assert!(!replace_is_refused_on("macos"));
    assert!(!replace_is_refused_on("linux"));
    assert!(!replace_is_refused_on("windows"));
}

/// The refusal of a system with no exchange, forced through the hook so that it
/// is the same test on every system.
#[test]
fn a_forced_platform_refusal_is_unsupported_and_changes_nothing() {
    let _turn = serially();
    let (_temp, path) = folder_with_a_list();

    let error = replace_with(
        &path,
        ReplaceSeams {
            before_swap: Some(Arc::new(|_| panic!("a refused replace opens no window"))),
            forced_refusal: Some(ForcedRefusal::PlatformBeforeWriting),
            ..ReplaceSeams::default()
        },
    )
    .unwrap_err();

    assert_unsupported_and_untouched(
        &error,
        UnsupportedReason::Platform,
        &path,
        b"read",
        &["list.txt".to_owned()],
    );
}

/// The refusal of a volume with no exchange, forced through the hook so that it
/// runs wherever no such volume can be mounted. The hook answers for the first
/// exchange, so the new bytes were already beside the file, and the test shows
/// that they are gone. A system on the list refuses with `platform` first.
#[test]
fn a_forced_volume_refusal_is_unsupported_and_changes_nothing() {
    let _turn = serially();
    let (_temp, path) = folder_with_a_list();
    let (written_first, before_swap) = noting_the_new_bytes_beside();

    let error = replace_with(
        &path,
        ReplaceSeams {
            before_swap: Some(before_swap),
            before_put_back: Some(Arc::new(|_, _| {
                panic!("a refused replace puts nothing back")
            })),
            forced_refusal: Some(ForcedRefusal::VolumeAtTheExchange),
            ..ReplaceSeams::default()
        },
    )
    .unwrap_err();

    assert_eq!(written_first.load(Ordering::SeqCst), exchange_works_here());
    let reason = if exchange_works_here() {
        UnsupportedReason::Volume
    } else {
        UnsupportedReason::Platform
    };
    assert_unsupported_and_untouched(&error, reason, &path, b"read", &["list.txt".to_owned()]);
}

/// The refusal of a system whose build has an exchange and whose kernel or
/// sandbox has no such call, forced through the hook. It is the first exchange
/// that answers, so the new bytes were already beside the file, and the test
/// shows that they are gone. A system on the list refuses before that.
#[test]
fn a_forced_missing_exchange_call_is_unsupported_and_changes_nothing() {
    let _turn = serially();
    let (_temp, path) = folder_with_a_list();
    let (written_first, before_swap) = noting_the_new_bytes_beside();

    let error = replace_with(
        &path,
        ReplaceSeams {
            before_swap: Some(before_swap),
            before_put_back: Some(Arc::new(|_, _| {
                panic!("a refused replace puts nothing back")
            })),
            forced_refusal: Some(ForcedRefusal::PlatformAtTheExchange),
            ..ReplaceSeams::default()
        },
    )
    .unwrap_err();

    assert_eq!(written_first.load(Ordering::SeqCst), exchange_works_here());
    assert_unsupported_and_untouched(
        &error,
        UnsupportedReason::Platform,
        &path,
        b"read",
        &["list.txt".to_owned()],
    );
}

/// With nothing forced, a system does what the list says it does: it refuses
/// with `platform`, or it replaces.
#[test]
fn a_replace_is_refused_exactly_where_the_list_says() {
    let _turn = serially();
    let (temp, path) = folder_with_a_list();

    let outcome = atomic_replace(
        &APP,
        "Saving the list",
        &path,
        b"mine",
        &content_hash(b"read"),
    );

    if exchange_works_here() {
        outcome.unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"mine");
        assert_eq!(names_in(temp.path()), ["list.txt"]);
    } else {
        let error = outcome.unwrap_err();
        assert_unsupported_and_untouched(
            &error,
            UnsupportedReason::Platform,
            &path,
            b"read",
            &["list.txt".to_owned()],
        );
    }
}

#[test]
fn a_file_removed_before_the_exchange_is_a_conflict_with_no_found_hash() {
    let _turn = serially();
    if !exchange_works_here() {
        return;
    }
    let (temp, path) = folder_with_a_list();

    let error = replace_with(
        &path,
        ReplaceSeams {
            before_swap: Some(Arc::new(|target| fs::remove_file(target).unwrap())),
            ..ReplaceSeams::default()
        },
    )
    .unwrap_err();

    // Not an I/O failure: the version this was built on is gone.
    assert_eq!(error.code, ErrorCode::Conflict);
    assert!(error.recoverable);
    assert_eq!(error.context["path"], path.display().to_string());
    assert!(!error.context.contains_key("foundHash"));
    assert_eq!(names_in(temp.path()), Vec::<String>::new());
}

#[test]
fn a_replace_is_counted_while_it_is_outstanding_and_not_after() {
    let _turn = serially();
    if !exchange_works_here() {
        return;
    }
    let (_temp, path) = folder_with_a_list();
    assert_eq!(writes_in_flight(), 0);

    let seen = Arc::new(Mutex::new(None));
    let recorded = seen.clone();
    replace_with(
        &path,
        ReplaceSeams {
            before_swap: Some(Arc::new(move |_| {
                *recorded.lock().unwrap() = Some(writes_in_flight());
            })),
            ..ReplaceSeams::default()
        },
    )
    .unwrap();

    assert_eq!(*seen.lock().unwrap(), Some(1));
    assert_eq!(writes_in_flight(), 0);
}

/// The recovery table: what is at the original path, what is at the path the
/// error reports, and what the caller gets, when other programs save inside the
/// replace.
///
/// Every interleaving is driven, not waited for. `before_swap` runs once the new
/// bytes are durable and immediately before the first exchange, and
/// `before_put_back` runs immediately before each exchange that puts a file
/// back, so each save provably lands where the row says it does.
mod recovery {
    use super::*;

    /// Another program saving `bytes` the way most do: a new file, renamed over
    /// the old one.
    fn save(target: &Path, bytes: &[u8]) {
        let beside = target.with_file_name("list.txt.editor");
        fs::write(&beside, bytes).unwrap();
        fs::rename(&beside, target).unwrap();
    }

    /// Hooks that land `first` inside the window, then `second` while the first
    /// is put back, then `third` during the last exchange.
    fn saves(
        first: &'static [u8],
        second: Option<&'static [u8]>,
        third: Option<&'static [u8]>,
    ) -> ReplaceSeams {
        ReplaceSeams {
            before_swap: Some(Arc::new(move |target| save(target, first))),
            before_put_back: Some(Arc::new(move |which, target| {
                let landing = match which {
                    PutBack::First => second,
                    PutBack::Second => third,
                };
                if let Some(bytes) = landing {
                    save(target, bytes);
                }
            })),
            ..ReplaceSeams::default()
        }
    }

    /// The recovered file the error reports, which has to be the only thing
    /// beside the original, under a name that says what it is.
    fn recovered_beside(error: &Error, path: &Path) -> PathBuf {
        let recovered = PathBuf::from(&error.context["recoveredPath"]);
        let name = recovered.file_name().unwrap().to_str().unwrap().to_owned();
        assert!(name.starts_with(".list.txt.notes-recovered-"), "{name}");
        assert!(name.ends_with(".bak"), "{name}");
        assert_eq!(recovered.parent(), path.parent());
        let mut expected = vec![name, "list.txt".to_owned()];
        expected.sort();
        assert_eq!(names_in(path.parent().unwrap()), expected);
        recovered
    }

    #[test]
    fn one_other_save_stays_at_the_path_with_no_recovered_file() {
        let _turn = serially();
        if !exchange_works_here() {
            return;
        }
        let (temp, path) = folder_with_a_list();

        let error = replace_with(&path, saves(b"first save", None, None)).unwrap_err();

        assert_eq!(error.code, ErrorCode::Conflict);
        assert!(error.recoverable);
        assert_eq!(error.context["path"], path.display().to_string());
        assert_eq!(error.context["expectedHash"], content_hash(b"read"));
        assert_eq!(error.context["foundHash"], content_hash(b"first save"));
        assert!(!error.context.contains_key("recoveredPath"));
        assert_eq!(fs::read(&path).unwrap(), b"first save");
        assert_eq!(names_in(temp.path()), ["list.txt"]);
        assert_eq!(writes_in_flight(), 0);
    }

    #[test]
    fn a_second_save_while_the_first_is_put_back_keeps_both() {
        let _turn = serially();
        if !exchange_works_here() {
            return;
        }
        let (_temp, path) = folder_with_a_list();

        let error =
            replace_with(&path, saves(b"first save", Some(b"second save"), None)).unwrap_err();

        assert_eq!(error.code, ErrorCode::Conflict);
        assert_eq!(error.context["expectedHash"], content_hash(b"read"));
        assert_eq!(error.context["foundHash"], content_hash(b"second save"));
        assert_eq!(error.context["recoveredHash"], content_hash(b"first save"));
        assert_eq!(fs::read(&path).unwrap(), b"second save");
        let recovered = recovered_beside(&error, &path);
        assert_eq!(fs::read(recovered).unwrap(), b"first save");
        assert_eq!(writes_in_flight(), 0);
    }

    /// The replace stops at the third exchange however many saves arrive, so it
    /// always ends, with one recovered file.
    #[test]
    fn a_third_save_during_the_last_exchange_is_the_recovered_file() {
        let _turn = serially();
        if !exchange_works_here() {
            return;
        }
        let (_temp, path) = folder_with_a_list();

        let error = replace_with(
            &path,
            saves(b"first save", Some(b"second save"), Some(b"third save")),
        )
        .unwrap_err();

        assert_eq!(error.code, ErrorCode::Conflict);
        assert_eq!(error.context["foundHash"], content_hash(b"second save"));
        assert_eq!(error.context["recoveredHash"], content_hash(b"third save"));
        assert_eq!(fs::read(&path).unwrap(), b"second save");
        let recovered = recovered_beside(&error, &path);
        assert_eq!(fs::read(recovered).unwrap(), b"third save");
    }

    /// The `missing` case: the file was deleted before the first save could be
    /// put back, which is why the exchange failed. The path is read again, not
    /// assumed, and says so.
    #[test]
    fn a_first_save_that_cannot_be_put_back_because_the_file_is_gone_is_kept() {
        let _turn = serially();
        if !exchange_works_here() {
            return;
        }
        let (_temp, path) = folder_with_a_list();
        let mut seams = saves(b"first save", None, None);
        seams.before_put_back = Some(Arc::new(|_, target| fs::remove_file(target).unwrap()));

        let error = replace_with(&path, seams).unwrap_err();

        assert_eq!(error.code, ErrorCode::Io);
        assert_eq!(error.context["cause"], "missing");
        assert_eq!(error.context["pathHolds"], "missing");
        assert!(!path.exists());
        assert_eq!(error.context["recoveredHash"], content_hash(b"first save"));
        let recovered = PathBuf::from(&error.context["recoveredPath"]);
        assert_eq!(fs::read(&recovered).unwrap(), b"first save");
        let name = recovered.file_name().unwrap().to_str().unwrap().to_owned();
        assert!(name.starts_with(".list.txt.notes-recovered-"), "{name}");
        assert_eq!(names_in(path.parent().unwrap()), [name]);
        assert_eq!(writes_in_flight(), 0);
    }

    /// The same, one exchange later: the second save could not be put back
    /// because the file was deleted. It is a conflict all the same, and the
    /// second save is the recovered file.
    #[test]
    fn a_second_save_that_cannot_be_put_back_because_the_file_is_gone_is_kept() {
        let _turn = serially();
        if !exchange_works_here() {
            return;
        }
        let (_temp, path) = folder_with_a_list();
        let mut seams = saves(b"first save", None, None);
        seams.before_put_back = Some(Arc::new(|which, target| match which {
            PutBack::First => save(target, b"second save"),
            PutBack::Second => fs::remove_file(target).unwrap(),
        }));

        let error = replace_with(&path, seams).unwrap_err();

        assert_eq!(error.code, ErrorCode::Conflict);
        assert_eq!(error.context["pathHolds"], "missing");
        assert!(!error.context.contains_key("foundHash"));
        assert!(!path.exists());
        assert_eq!(error.context["recoveredHash"], content_hash(b"second save"));
        let recovered = PathBuf::from(&error.context["recoveredPath"]);
        assert_eq!(fs::read(&recovered).unwrap(), b"second save");
        let name = recovered.file_name().unwrap().to_str().unwrap().to_owned();
        assert_eq!(names_in(path.parent().unwrap()), [name]);
    }

    /// What only an exchange of two steps can meet: a save that lands after
    /// one file came off the path and before the next went on. Windows's
    /// replace is such an exchange. The hook makes every system's one, so the
    /// same rows are shown on all three.
    mod inside_an_exchange {
        use super::*;

        /// Lands `landing` inside the one exchange named, and nothing inside
        /// the others.
        fn landing_inside(mut seams: ReplaceSeams, inside: WhichExchange) -> ReplaceSeams {
            seams.inside_exchange = Some(Arc::new(move |which, target| {
                assert!(!target.exists(), "the path holds no file between the steps");
                if which == inside {
                    save(target, b"landed inside");
                }
            }));
            seams
        }

        /// The files beside the original, which are the recovered ones.
        fn recovered_files(path: &Path) -> Vec<String> {
            let beside: Vec<String> = names_in(path.parent().unwrap())
                .into_iter()
                .filter(|name| name != "list.txt")
                .collect();
            for name in &beside {
                assert!(name.starts_with(".list.txt.notes-recovered-"), "{name}");
                assert!(name.ends_with(".bak"), "{name}");
            }
            beside
        }

        fn assert_the_landed_save_is_the_conflict(error: &Error, path: &Path) {
            assert_eq!(error.code, ErrorCode::Conflict);
            assert_eq!(error.context["expectedHash"], content_hash(b"read"));
            assert_eq!(error.context["foundHash"], content_hash(b"landed inside"));
            assert_eq!(error.context["pathHolds"], "other");
            assert_eq!(fs::read(path).unwrap(), b"landed inside");
            assert_eq!(writes_in_flight(), 0);
        }

        /// With nothing landing, two steps end as one exchange does.
        #[test]
        fn two_steps_with_nothing_between_them_replace_the_file() {
            let _turn = serially();
            let (temp, path) = folder_with_a_list();

            replace_with(
                &path,
                ReplaceSeams {
                    inside_exchange: Some(Arc::new(|_, _| {})),
                    ..ReplaceSeams::default()
                },
            )
            .unwrap();

            assert_eq!(fs::read(&path).unwrap(), b"mine");
            assert_eq!(names_in(temp.path()), ["list.txt"]);
        }

        /// The ordinary conflict, made in two steps, still leaves no extra file.
        #[test]
        fn two_steps_put_one_other_save_back_with_no_recovered_file() {
            let _turn = serially();
            let (temp, path) = folder_with_a_list();
            let mut seams = saves(b"first save", None, None);
            seams.inside_exchange = Some(Arc::new(|_, _| {}));

            let error = replace_with(&path, seams).unwrap_err();

            assert_eq!(error.code, ErrorCode::Conflict);
            assert_eq!(error.context["foundHash"], content_hash(b"first save"));
            assert!(!error.context.contains_key("recoveredPath"));
            assert_eq!(fs::read(&path).unwrap(), b"first save");
            assert_eq!(names_in(temp.path()), ["list.txt"]);
        }

        /// The version the caller read came off, and a save landed before the
        /// new file went on. The save stays, the new file is not written, and
        /// nothing is left beside it.
        #[test]
        fn a_save_inside_the_first_exchange_stays_at_the_path() {
            let _turn = serially();
            let (temp, path) = folder_with_a_list();

            let error = replace_with(
                &path,
                landing_inside(ReplaceSeams::default(), WhichExchange::NewFileIn),
            )
            .unwrap_err();

            assert_the_landed_save_is_the_conflict(&error, &path);
            assert!(!error.context.contains_key("recoveredPath"));
            assert_eq!(names_in(temp.path()), ["list.txt"]);
        }

        /// The same, when what came off was itself another program's save: it
        /// is kept, as the older of the two.
        #[test]
        fn a_save_inside_the_first_exchange_keeps_the_save_that_came_off() {
            let _turn = serially();
            let (_temp, path) = folder_with_a_list();

            let error = replace_with(
                &path,
                landing_inside(saves(b"first save", None, None), WhichExchange::NewFileIn),
            )
            .unwrap_err();

            assert_the_landed_save_is_the_conflict(&error, &path);
            assert_eq!(error.context["recoveredHash"], content_hash(b"first save"));
            let recovered = recovered_beside(&error, &path);
            assert_eq!(fs::read(recovered).unwrap(), b"first save");
        }

        /// The first save was on its way back when a second landed in its
        /// place. What came off was the caller's own bytes, which go, and the
        /// first save is kept.
        #[test]
        fn a_save_inside_the_first_put_back_keeps_the_save_that_was_going_back() {
            let _turn = serially();
            let (_temp, path) = folder_with_a_list();

            let error = replace_with(
                &path,
                landing_inside(
                    saves(b"first save", None, None),
                    WhichExchange::PutBack(PutBack::First),
                ),
            )
            .unwrap_err();

            assert_the_landed_save_is_the_conflict(&error, &path);
            assert_eq!(error.context["recoveredHash"], content_hash(b"first save"));
            assert!(!error.context.contains_key("alsoRecoveredPath"));
            let recovered = recovered_beside(&error, &path);
            assert_eq!(fs::read(recovered).unwrap(), b"first save");
        }

        /// Three saves by other programs, the last of them inside an exchange:
        /// two are off the path and neither is this replace's to delete. Both
        /// are kept, and the error names both.
        #[test]
        fn a_third_save_inside_a_put_back_keeps_both_of_the_others() {
            let _turn = serially();
            let rows = [
                // (inside which exchange, what came off the path, what was going back)
                (PutBack::First, "second save", "first save"),
                (PutBack::Second, "first save", "second save"),
            ];
            for (put_back, came_off, going_back) in rows {
                let (_temp, path) = folder_with_a_list();

                let error = replace_with(
                    &path,
                    landing_inside(
                        saves(b"first save", Some(b"second save"), None),
                        WhichExchange::PutBack(put_back),
                    ),
                )
                .unwrap_err();

                assert_the_landed_save_is_the_conflict(&error, &path);
                assert_eq!(
                    error.context["recoveredHash"],
                    content_hash(came_off.as_bytes()),
                    "{put_back:?}"
                );
                assert_eq!(
                    error.context["alsoRecoveredHash"],
                    content_hash(going_back.as_bytes()),
                    "{put_back:?}"
                );
                let recovered = PathBuf::from(&error.context["recoveredPath"]);
                let also = PathBuf::from(&error.context["alsoRecoveredPath"]);
                assert_eq!(fs::read(&recovered).unwrap(), came_off.as_bytes());
                assert_eq!(fs::read(&also).unwrap(), going_back.as_bytes());
                let mut reported = vec![
                    recovered.file_name().unwrap().to_str().unwrap().to_owned(),
                    also.file_name().unwrap().to_str().unwrap().to_owned(),
                ];
                reported.sort();
                assert_eq!(recovered_files(&path), reported, "{put_back:?}");
            }
        }

        /// A file that left the path is deleted only when a file was read
        /// there afterwards. Here what landed is nothing a read can open, so
        /// the version the caller read is the only copy of anything that can
        /// be shown to exist, and it is kept.
        #[test]
        fn the_file_that_came_off_is_kept_when_nothing_is_left_at_the_path() {
            let _turn = serially();
            let (_temp, path) = folder_with_a_list();
            // A folder at the path is something no file can be moved over, and
            // nothing a read can open.
            let seams = ReplaceSeams {
                inside_exchange: Some(Arc::new(|_, target| fs::create_dir(target).unwrap())),
                ..ReplaceSeams::default()
            };

            let error = replace_with(&path, seams).unwrap_err();

            assert_eq!(error.code, ErrorCode::Conflict);
            assert!(!error.context.contains_key("foundHash"));
            assert_eq!(error.context["recoveredHash"], content_hash(b"read"));
            let recovered = PathBuf::from(&error.context["recoveredPath"]);
            assert_eq!(fs::read(recovered).unwrap(), b"read");
            assert!(path.is_dir());
        }
    }

    /// The rows that need an exchange or a read to fail while the file is still
    /// there, which permissions can arrange.
    #[cfg(unix)]
    mod refused_by_permissions {
        use super::*;
        use std::os::unix::fs::PermissionsExt;

        fn set_mode(path: &Path, mode: u32) {
            fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
        }

        /// Whether a file nobody may read is in fact unreadable. It is not for
        /// the superuser, who these rows cannot be shown to.
        ///
        /// That is a failure and not a skip. This is asked only on a system
        /// with a working exchange, where every row has to pass, and a row
        /// that returned early would pass without running.
        fn permissions_bind_here() -> bool {
            let temp = tempfile::tempdir().unwrap();
            let locked = temp.path().join("locked");
            fs::write(&locked, b"locked").unwrap();
            set_mode(&locked, 0o000);
            let bind = fs::read(&locked).is_err();
            assert!(
                bind,
                "permissions do not bind this user, so the rows that need a refused read or \
                 exchange cannot be driven. Run the tests as an ordinary user."
            );
            bind
        }

        /// Runs the replace, then gives the folder back its permissions before
        /// anything is asserted, so a failure still leaves a folder the harness
        /// can remove.
        fn replace_then_unlock(path: &Path, seams: ReplaceSeams) -> Error {
            let outcome = replace_with(path, seams);
            set_mode(path.parent().unwrap(), 0o755);
            outcome.unwrap_err()
        }

        /// The one file beside the original, which is the recovered file under
        /// the temporary name it could not be renamed from.
        fn recovered_at_its_temporary_name(error: &Error, path: &Path) -> PathBuf {
            let recovered = PathBuf::from(&error.context["recoveredPath"]);
            let name = recovered.file_name().unwrap().to_str().unwrap().to_owned();
            assert!(name.starts_with(".list.txt.notes-"), "{name}");
            assert!(name.ends_with(".tmp"), "{name}");
            let mut expected = vec![name, "list.txt".to_owned()];
            expected.sort();
            assert_eq!(names_in(path.parent().unwrap()), expected);
            recovered
        }

        #[test]
        fn a_displaced_file_that_cannot_be_read_is_kept_unidentified() {
            let _turn = serially();
            if !exchange_works_here() || !permissions_bind_here() {
                return;
            }
            let (_temp, path) = folder_with_a_list();

            let error = replace_with(
                &path,
                ReplaceSeams {
                    before_swap: Some(Arc::new(|target| {
                        save(target, b"first save");
                        set_mode(target, 0o000);
                    })),
                    ..ReplaceSeams::default()
                },
            )
            .unwrap_err();

            // An I/O failure, of the kind the system gave: not a conflict,
            // because nobody can say whose file it is.
            assert_eq!(error.code, ErrorCode::PermissionDenied);
            assert_eq!(error.context["cause"], "readOnly");
            assert_eq!(error.context["pathHolds"], "caller");
            assert_eq!(fs::read(&path).unwrap(), b"mine");
            assert!(!error.context.contains_key("recoveredHash"));
            let recovered = recovered_beside(&error, &path);
            set_mode(&recovered, 0o644);
            assert_eq!(fs::read(recovered).unwrap(), b"first save");
            assert_eq!(writes_in_flight(), 0);
        }

        /// The same row, one exchange later: a second save landed while the
        /// first was put back, and it is the second that cannot be read. The
        /// first is back at the path, and the second is kept, unidentified.
        #[test]
        fn a_second_displaced_file_that_cannot_be_read_is_kept_unidentified() {
            let _turn = serially();
            if !exchange_works_here() || !permissions_bind_here() {
                return;
            }
            let (_temp, path) = folder_with_a_list();
            let mut seams = saves(b"first save", None, None);
            seams.before_put_back = Some(Arc::new(|which, target| {
                assert_eq!(which, PutBack::First, "an unread file is never put back");
                save(target, b"second save");
                set_mode(target, 0o000);
            }));

            let error = replace_with(&path, seams).unwrap_err();

            assert_eq!(error.code, ErrorCode::PermissionDenied);
            assert_eq!(error.context["pathHolds"], "other");
            assert_eq!(fs::read(&path).unwrap(), b"first save");
            assert!(!error.context.contains_key("recoveredHash"));
            let recovered = recovered_beside(&error, &path);
            set_mode(&recovered, 0o644);
            assert_eq!(fs::read(recovered).unwrap(), b"second save");
            assert_eq!(writes_in_flight(), 0);
        }

        /// The last exchange keeps whatever comes off, so reading it decides
        /// nothing. A third save nobody may read is the recovered file all the
        /// same, and the call is the conflict it would have been, without the
        /// hash it could not take.
        #[test]
        fn a_third_save_that_cannot_be_read_is_still_the_recovered_file_of_a_conflict() {
            let _turn = serially();
            if !exchange_works_here() || !permissions_bind_here() {
                return;
            }
            let (_temp, path) = folder_with_a_list();
            let mut seams = saves(b"first save", None, None);
            seams.before_put_back = Some(Arc::new(|which, target| match which {
                PutBack::First => save(target, b"second save"),
                PutBack::Second => {
                    save(target, b"third save");
                    set_mode(target, 0o000);
                }
            }));

            let error = replace_with(&path, seams).unwrap_err();

            assert_eq!(error.code, ErrorCode::Conflict);
            assert_eq!(error.context["expectedHash"], content_hash(b"read"));
            assert_eq!(error.context["foundHash"], content_hash(b"second save"));
            assert_eq!(fs::read(&path).unwrap(), b"second save");
            assert!(!error.context.contains_key("recoveredHash"));
            assert!(!error.context.contains_key("pathHolds"));
            let recovered = recovered_beside(&error, &path);
            set_mode(&recovered, 0o644);
            assert_eq!(fs::read(recovered).unwrap(), b"third save");
            assert_eq!(writes_in_flight(), 0);
        }

        /// The folder turns read-only before the first save is put back, so the
        /// exchange fails and so does renaming the recovered file: the path the
        /// error gives is where the bytes actually are. What is at the original
        /// path is read again, and is whatever the other program left there.
        #[test]
        fn a_first_save_that_cannot_be_put_back_is_kept_and_the_path_is_read_again() {
            let _turn = serially();
            if !exchange_works_here() || !permissions_bind_here() {
                return;
            }
            type Arrange = fn(&Path);
            let rows: [(&str, Arrange, Option<&[u8]>); 3] = [
                ("caller", |_| {}, Some(b"mine")),
                (
                    "other",
                    |target| save(target, b"second save"),
                    Some(b"second save"),
                ),
                ("unknown", |target| set_mode(target, 0o000), None),
            ];
            for (holds, arrange, at_the_path) in rows {
                let (_temp, path) = folder_with_a_list();
                let mut seams = saves(b"first save", None, None);
                seams.before_put_back = Some(Arc::new(move |_, target| {
                    arrange(target);
                    set_mode(target.parent().unwrap(), 0o555);
                }));

                let error = replace_then_unlock(&path, seams);

                assert_eq!(error.code, ErrorCode::PermissionDenied, "{holds}");
                assert_eq!(error.context["pathHolds"], holds);
                match at_the_path {
                    Some(bytes) => assert_eq!(fs::read(&path).unwrap(), bytes, "{holds}"),
                    None => assert!(fs::read(&path).is_err(), "{holds}"),
                }
                assert_eq!(error.context["recoveredHash"], content_hash(b"first save"));
                let recovered = recovered_at_its_temporary_name(&error, &path);
                assert_eq!(fs::read(recovered).unwrap(), b"first save", "{holds}");
                assert_eq!(writes_in_flight(), 0);
            }
        }

        #[test]
        fn a_second_save_that_cannot_be_put_back_is_kept_and_reported_as_a_conflict() {
            let _turn = serially();
            if !exchange_works_here() || !permissions_bind_here() {
                return;
            }
            let (_temp, path) = folder_with_a_list();
            let mut seams = saves(b"first save", None, None);
            seams.before_put_back = Some(Arc::new(|which, target| match which {
                PutBack::First => save(target, b"second save"),
                PutBack::Second => set_mode(target.parent().unwrap(), 0o555),
            }));

            let error = replace_then_unlock(&path, seams);

            assert_eq!(error.code, ErrorCode::Conflict);
            assert_eq!(error.context["expectedHash"], content_hash(b"read"));
            // The first save went back at the path, and is still there.
            assert_eq!(error.context["pathHolds"], "other");
            assert_eq!(error.context["foundHash"], content_hash(b"first save"));
            assert_eq!(fs::read(&path).unwrap(), b"first save");
            assert_eq!(error.context["recoveredHash"], content_hash(b"second save"));
            let recovered = recovered_at_its_temporary_name(&error, &path);
            assert_eq!(fs::read(recovered).unwrap(), b"second save");
        }

        /// An exchange of two steps that fails after the first, and cannot
        /// undo it: the folder turns read-only once the file is off the path,
        /// so the new file does not go on and the old one does not go back.
        /// Nothing landed there, so this is the failure and not a conflict,
        /// and the version the caller read is where the error says it is.
        #[test]
        fn a_path_left_empty_by_an_exchange_that_could_not_finish_is_a_failure_and_not_a_conflict()
        {
            let _turn = serially();
            if !exchange_works_here() || !permissions_bind_here() {
                return;
            }
            let (_temp, path) = folder_with_a_list();

            let error = replace_then_unlock(
                &path,
                ReplaceSeams {
                    inside_exchange: Some(Arc::new(|_, target| {
                        set_mode(target.parent().unwrap(), 0o555);
                    })),
                    ..ReplaceSeams::default()
                },
            );

            assert_eq!(error.code, ErrorCode::PermissionDenied, "{error:?}");
            assert_eq!(error.context["cause"], "readOnly");
            assert!(error.context.contains_key("systemError"));
            assert_eq!(error.context["pathHolds"], "missing");
            assert!(!error.context.contains_key("foundHash"));
            assert!(!path.exists());
            assert_eq!(error.context["recoveredHash"], content_hash(b"read"));
            // It could not be renamed either, so it is at its temporary name.
            let recovered = PathBuf::from(&error.context["recoveredPath"]);
            let name = recovered.file_name().unwrap().to_str().unwrap().to_owned();
            assert!(name.starts_with(".list.txt.notes-"), "{name}");
            assert!(name.ends_with(".tmp"), "{name}");
            assert_eq!(fs::read(&recovered).unwrap(), b"read");
            // The folder holds that file and one more: the new bytes, which
            // the failure that stopped the renames also stopped the removal
            // of. The error does not name it, since it is nobody's lost work.
            assert_eq!(
                beside_the_empty_path(&path, &[&recovered]),
                [b"mine".to_vec()]
            );
            assert_eq!(writes_in_flight(), 0);
        }

        /// The same, one exchange later: one other save came off the path, and
        /// was on its way back when the folder turned read-only. Two files are
        /// off the path and the path is empty. The error names both, because
        /// the one that was going back is the only copy of the other program's
        /// save.
        #[test]
        fn a_path_left_empty_while_a_save_was_going_back_keeps_two_files_and_names_both() {
            let _turn = serially();
            if !exchange_works_here() || !permissions_bind_here() {
                return;
            }
            let (_temp, path) = folder_with_a_list();
            let mut seams = saves(b"first save", None, None);
            seams.inside_exchange = Some(Arc::new(|which, target| {
                if which == WhichExchange::PutBack(PutBack::First) {
                    set_mode(target.parent().unwrap(), 0o555);
                }
            }));

            let error = replace_then_unlock(&path, seams);

            assert_eq!(error.code, ErrorCode::PermissionDenied, "{error:?}");
            assert_eq!(error.context["pathHolds"], "missing");
            assert!(!path.exists());
            // What came off the path last is the caller's own bytes, kept
            // because nothing was read at the path.
            assert_eq!(error.context["recoveredHash"], content_hash(b"mine"));
            let recovered = PathBuf::from(&error.context["recoveredPath"]);
            assert_eq!(fs::read(&recovered).unwrap(), b"mine");
            assert_eq!(
                error.context["alsoRecoveredHash"],
                content_hash(b"first save")
            );
            let also = PathBuf::from(&error.context["alsoRecoveredPath"]);
            assert_eq!(fs::read(&also).unwrap(), b"first save");
            // Those two are all the folder holds.
            assert_eq!(
                beside_the_empty_path(&path, &[&recovered, &also]),
                Vec::<Vec<u8>>::new()
            );
            assert_eq!(writes_in_flight(), 0);
        }

        /// What the folder of an empty path holds besides the files the error
        /// named, as their bytes. Every file there has to be one of this
        /// replace's temporary files, and every named file has to be there.
        fn beside_the_empty_path(path: &Path, named: &[&Path]) -> Vec<Vec<u8>> {
            let folder = path.parent().unwrap();
            let names = names_in(folder);
            for name in &names {
                assert!(name.starts_with(".list.txt.notes-"), "{name}");
                assert!(name.ends_with(".tmp"), "{name}");
            }
            for file in named {
                let name = file.file_name().unwrap().to_str().unwrap().to_owned();
                assert!(names.contains(&name), "{name} is not in {names:?}");
            }
            names
                .iter()
                .map(|name| folder.join(name))
                .filter(|file| !named.contains(&file.as_path()))
                .map(|file| fs::read(file).unwrap())
                .collect()
        }

        #[test]
        fn a_replace_in_a_read_only_folder_names_the_file_and_leaves_it_as_it_was() {
            let _turn = serially();
            if !exchange_works_here() || !permissions_bind_here() {
                return;
            }
            let (temp, path) = folder_with_a_list();

            set_mode(temp.path(), 0o555);
            let error = replace_then_unlock(&path, ReplaceSeams::default());

            assert_eq!(error.code, ErrorCode::PermissionDenied);
            assert!(error.recoverable);
            assert_eq!(
                error.message,
                "Saving the list failed for list.txt. The file or the folder it is in is read-only."
            );
            assert_eq!(error.context["fileName"], "list.txt");
            assert_eq!(error.context["path"], path.display().to_string());
            assert_eq!(fs::read(&path).unwrap(), b"read");
        }
    }
}

/// What only macOS can show: its volumes say whether they can exchange two
/// files, and one that cannot is refused before anything is written.
#[cfg(target_os = "macos")]
mod on_macos {
    use super::*;
    use longshell_core::volume_declares_swap;
    use std::process::Command;

    /// The capability read is real, or a replace that asks it first is asking
    /// nothing: the temporary folder is on the boot volume, and APFS declares
    /// the exchange.
    #[test]
    fn the_boot_volume_declares_the_exchange() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(volume_declares_swap(temp.path()), Some(true));
    }

    fn hdiutil(arguments: &[&str], paths: &[&Path]) {
        let output = Command::new("/usr/bin/hdiutil")
            .args(arguments)
            .args(paths)
            .output()
            .expect("hdiutil runs");
        assert!(
            output.status.success(),
            "hdiutil {arguments:?} failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    /// A real FAT32 disk image, mounted for as long as this is alive.
    ///
    /// The app in this repository keeps a copy of this fixture for its own
    /// test, in `apps/desktop/src-tauri/tests/common/mod.rs`, because a
    /// package's tests are not something an app can import. Change both.
    struct Fat32 {
        _scratch: tempfile::TempDir,
        volume: PathBuf,
    }

    impl Fat32 {
        fn mount() -> Self {
            let scratch = tempfile::tempdir().unwrap();
            let image = scratch.path().join("fat.dmg");
            let mount = scratch.path().join("mnt");
            fs::create_dir(&mount).unwrap();
            // 64 MB, because FAT32 has a least size and a smaller image is
            // formatted as something else.
            hdiutil(
                &[
                    "create",
                    "-size",
                    "64m",
                    "-fs",
                    "MS-DOS FAT32",
                    "-volname",
                    "EXCHANGE",
                    "-quiet",
                ],
                &[&image],
            );
            hdiutil(
                &["attach", "-nobrowse", "-quiet", "-mountroot"],
                &[&mount, &image],
            );
            Self {
                volume: mount.join("EXCHANGE"),
                _scratch: scratch,
            }
        }
    }

    impl Drop for Fat32 {
        fn drop(&mut self) {
            let _ = Command::new("/usr/bin/hdiutil")
                .args(["detach", "-quiet", "-force"])
                .arg(&self.volume)
                .output();
        }
    }

    /// macOS's FAT32 driver accepts the exchange and renames instead, so the
    /// call's own answer cannot be what refuses this volume. The volume is
    /// asked first, and nothing is written at all.
    #[test]
    fn a_real_fat32_volume_is_refused_as_unsupported_and_changes_nothing() {
        let _turn = serially();
        let fat = Fat32::mount();
        assert_eq!(volume_declares_swap(&fat.volume), Some(false));
        // A folder of its own, because the volume's root holds the system's
        // own files.
        let folder = fat.volume.join("lists");
        fs::create_dir(&folder).unwrap();
        let path = folder.join("list.txt");
        fs::write(&path, b"read").unwrap();
        // Read, not assumed to be the one file: on FAT32 macOS keeps a file's
        // extended attributes in a second file beside it.
        let beside = names_in(&folder);
        assert!(beside.contains(&"list.txt".to_owned()), "{beside:?}");

        let error = replace_with(
            &path,
            ReplaceSeams {
                before_swap: Some(Arc::new(|_| panic!("a refused replace opens no window"))),
                ..ReplaceSeams::default()
            },
        )
        .unwrap_err();

        assert_unsupported_and_untouched(
            &error,
            UnsupportedReason::Volume,
            &path,
            b"read",
            &beside,
        );
        assert!(
            beside.iter().all(|name| !name.contains(".notes-")),
            "{beside:?}"
        );
    }
}

/// What only Linux can show: no volume there says beforehand whether it can
/// exchange two files, so the exchange's own answer has to be an honest one.
#[cfg(target_os = "linux")]
mod on_linux {
    use super::*;
    use longshell_core::{is_unsupported, swap_paths, volume_declares_swap};
    use std::io::Write;
    use std::os::unix::fs::MetadataExt;
    use std::process::Command;

    /// Says which route a test took, where a person reading the run can see
    /// it. Written to the stream itself, because the harness holds back what a
    /// passing test prints.
    fn report(line: &str) {
        let _ = writeln!(std::io::stderr().lock(), "volume route: {line}");
    }

    #[test]
    fn no_volume_says_beforehand_and_the_temporary_folder_exchanges_for_real() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(volume_declares_swap(temp.path()), None);

        assert_eq!(exchange_between_two_files(temp.path()), Answer::Exchanged);
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    enum Answer {
        Exchanged,
        Refused,
    }

    /// Exchanges two files in `folder` and reads both back. Either answer is an
    /// honest one: each file holds what the other held, or the call said it
    /// could not and each file holds what it did. Anything else fails here,
    /// and above all a success that left either file with the wrong bytes.
    fn exchange_between_two_files(folder: &Path) -> Answer {
        let left = folder.join("left.txt");
        let right = folder.join("right.txt");
        fs::write(&left, b"left").unwrap();
        fs::write(&right, b"right").unwrap();

        let answer = match swap_paths(&left, &right) {
            Ok(()) => {
                assert_eq!(fs::read(&left).unwrap(), b"right", "{folder:?}");
                assert_eq!(fs::read(&right).unwrap(), b"left", "{folder:?}");
                Answer::Exchanged
            }
            Err(error) => {
                assert!(is_unsupported(&error), "{folder:?}: {error}");
                assert_eq!(fs::read(&left).unwrap(), b"left", "{folder:?}");
                assert_eq!(fs::read(&right).unwrap(), b"right", "{folder:?}");
                Answer::Refused
            }
        };
        fs::remove_file(&left).unwrap();
        fs::remove_file(&right).unwrap();
        answer
    }

    /// A filesystem to try: what makes it in a plain file, and how it mounts.
    struct Kind {
        name: &'static str,
        make: &'static [&'static str],
        mounts_as: &'static str,
        /// Whether a mount option hands the files to one user. The others keep
        /// owners of their own, and the folder is handed over afterwards.
        owner_is_an_option: bool,
    }

    /// FAT with long names gained a real exchange in Linux 6.0 and refuses
    /// before it. The rest have none: exFAT and NTFS in the kernel, NTFS
    /// through FUSE, and minix.
    const KINDS: &[Kind] = &[
        Kind {
            name: "vfat",
            make: &["mkfs.fat"],
            mounts_as: "vfat",
            owner_is_an_option: true,
        },
        Kind {
            name: "exfat",
            make: &["mkfs.exfat"],
            mounts_as: "exfat",
            owner_is_an_option: true,
        },
        Kind {
            name: "ntfs3",
            make: &["mkfs.ntfs", "--force", "--quick"],
            mounts_as: "ntfs3",
            owner_is_an_option: true,
        },
        Kind {
            name: "ntfs-3g (FUSE)",
            make: &["mkfs.ntfs", "--force", "--quick"],
            mounts_as: "ntfs-3g",
            owner_is_an_option: true,
        },
        Kind {
            name: "minix",
            make: &["mkfs.minix", "-3"],
            mounts_as: "minix",
            owner_is_an_option: false,
        },
    ];

    /// Runs a command to its end and gives back why it failed, if it did.
    fn run(program: &str, arguments: &[&str], paths: &[&Path]) -> Result<(), String> {
        let output = Command::new(program)
            .args(arguments)
            .args(paths)
            .output()
            .map_err(|error| format!("{program} did not run ({error})"))?;
        if output.status.success() {
            Ok(())
        } else {
            let said = String::from_utf8_lossy(&output.stderr);
            let said = said.lines().last().unwrap_or("").trim().to_owned();
            Err(format!("{program} {arguments:?} failed ({said})"))
        }
    }

    /// A disk image of one kind, mounted for as long as this is alive.
    struct Mounted {
        _scratch: tempfile::TempDir,
        volume: PathBuf,
    }

    impl Mounted {
        /// Mounting needs the superuser, asked for without a prompt: where
        /// that is refused, or the tools or the driver are missing, this says
        /// why and the caller goes on to the next kind.
        fn mount(kind: &Kind) -> Result<Self, String> {
            let scratch = tempfile::tempdir().unwrap();
            let image = scratch.path().join("volume.img");
            let volume = scratch.path().join("mnt");
            fs::create_dir(&volume).unwrap();
            fs::File::create(&image)
                .unwrap()
                .set_len(64 * 1024 * 1024)
                .unwrap();
            let owner = fs::metadata(scratch.path()).unwrap();
            let (uid, gid) = (owner.uid(), owner.gid());

            run(kind.make[0], &kind.make[1..], &[&image])?;
            let options = if kind.owner_is_an_option {
                format!("loop,uid={uid},gid={gid}")
            } else {
                "loop".to_owned()
            };
            run(
                "sudo",
                &["-n", "mount", "-t", kind.mounts_as, "-o", &options],
                &[&image, &volume],
            )?;
            let mounted = Self {
                _scratch: scratch,
                volume,
            };
            if !kind.owner_is_an_option {
                run(
                    "sudo",
                    &["-n", "chown", &format!("{uid}:{gid}")],
                    &[&mounted.volume],
                )?;
            }
            Ok(mounted)
        }
    }

    impl Drop for Mounted {
        fn drop(&mut self) {
            if run("sudo", &["-n", "umount"], &[&self.volume]).is_err() {
                let _ = run("sudo", &["-n", "umount", "--lazy"], &[&self.volume]);
            }
        }
    }

    /// Every kind of volume this machine can mount is asked to exchange two
    /// files, and has to answer honestly. One that cannot exchange is then
    /// given a replace, which it has to refuse with `volume`, with the file
    /// byte for byte what it was and no temporary file.
    ///
    /// Where nothing can be mounted, or nothing mounted refuses, this proves
    /// nothing and says so: `a_forced_volume_refusal_is_unsupported_and_changes_nothing`
    /// is then what shows the refusal, through the hook.
    #[test]
    fn a_mounted_volume_answers_the_exchange_honestly_and_one_that_cannot_is_refused() {
        let _turn = serially();
        let mut refused = Vec::new();

        for kind in KINDS {
            let mounted = match Mounted::mount(kind) {
                Ok(mounted) => mounted,
                Err(why) => {
                    report(&format!("{} was not mounted: {why}", kind.name));
                    continue;
                }
            };
            let folder = mounted.volume.join("lists");
            fs::create_dir(&folder).unwrap();
            assert_eq!(volume_declares_swap(&folder), None);

            match exchange_between_two_files(&folder) {
                Answer::Exchanged => {
                    report(&format!(
                        "{} was mounted and exchanges two files for real",
                        kind.name
                    ));
                    continue;
                }
                Answer::Refused => {}
            }

            let path = folder.join("list.txt");
            fs::write(&path, b"read").unwrap();
            let error = replace_with(
                &path,
                ReplaceSeams {
                    before_put_back: Some(Arc::new(|_, _| {
                        panic!("a refused replace puts nothing back")
                    })),
                    ..ReplaceSeams::default()
                },
            )
            .unwrap_err();
            assert_unsupported_and_untouched(
                &error,
                UnsupportedReason::Volume,
                &path,
                b"read",
                &["list.txt".to_owned()],
            );
            report(&format!(
                "{} was mounted, refuses the exchange and leaves both files as they were, \
                 and a replace on it is unsupported with volume",
                kind.name
            ));
            refused.push(kind.name);
        }

        if refused.is_empty() {
            report("no mounted volume refused the exchange, so the hook is the proof here");
        } else {
            report(&format!(
                "the volume refusal was proven on a mounted volume: {}",
                refused.join(", ")
            ));
        }
    }
}

/// What only Windows can show. It has no call that exchanges two paths, so an
/// exchange there is two renames that each fail where the name is taken, with
/// a moment between them when the path holds no file.
#[cfg(target_os = "windows")]
mod on_windows {
    use super::*;
    use longshell_core::volume_declares_swap;
    use std::ffi::c_void;
    use std::fs::{File, OpenOptions};
    use std::io::{self, Write};
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::fs::OpenOptionsExt;
    use std::process::Command;
    use std::sync::atomic::AtomicUsize;

    /// Lets other programs read a file and nothing else: while a handle opened
    /// this way is held, the file cannot be renamed or deleted.
    const FILE_SHARE_READ: u32 = 0x0000_0001;

    /// Says what a test found, where a person reading the run can see it.
    /// Written to the stream itself, because the harness holds back what a
    /// passing test prints.
    fn report(line: &str) {
        let _ = writeln!(io::stderr().lock(), "windows replace: {line}");
    }

    /// Another program saving `bytes` the way most do: a new file, renamed over
    /// the old one.
    fn save(target: &Path, bytes: &[u8]) {
        let beside = target.with_file_name("list.txt.editor");
        fs::write(&beside, bytes).unwrap();
        fs::rename(&beside, target).unwrap();
    }

    /// Handles a hook opened and has to keep open until the replace returns.
    type Held = Arc<Mutex<Vec<File>>>;

    /// The one temporary file beside the original, which is the file a replace
    /// has off the path.
    fn the_file_off_the_path(folder: &Path) -> PathBuf {
        let off: Vec<String> = names_in(folder)
            .into_iter()
            .filter(|name| name.ends_with(".tmp"))
            .collect();
        assert_eq!(off.len(), 1, "{off:?}");
        folder.join(&off[0])
    }

    /// Opens the file a replace has off the path so that it can be read and
    /// cannot be renamed, which fails both the exchange that would put it back
    /// and the rename that would give it a recovered file's name.
    fn pin_the_file_off_the_path(target: &Path, held: &Held) {
        let off = the_file_off_the_path(target.parent().unwrap());
        let pinned = OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(off)
            .unwrap();
        held.lock().unwrap().push(pinned);
    }

    /// The one file beside the original, which is the recovered file under the
    /// temporary name it could not be renamed from.
    fn recovered_at_its_temporary_name(error: &Error, path: &Path) -> PathBuf {
        let recovered = PathBuf::from(&error.context["recoveredPath"]);
        let name = recovered.file_name().unwrap().to_str().unwrap().to_owned();
        assert!(name.starts_with(".list.txt.notes-"), "{name}");
        assert!(name.ends_with(".tmp"), "{name}");
        let mut expected = vec![name, "list.txt".to_owned()];
        expected.sort();
        assert_eq!(names_in(path.parent().unwrap()), expected);
        recovered
    }

    #[test]
    fn no_volume_says_beforehand_whether_it_can_do_the_replace() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(volume_declares_swap(temp.path()), None);
    }

    /// The rows that need an exchange or a read to fail while the file is still
    /// there. Windows has no permission bits to arrange that with. It has
    /// handles: a program that holds a file open decides what others may do
    /// with it meanwhile.
    mod refused_by_an_open_handle {
        use super::*;

        /// The displaced file is one another program holds a lock on, as a
        /// database or an editor does: it can be renamed, and no byte of it
        /// can be read.
        #[test]
        fn a_displaced_file_that_cannot_be_read_is_kept_unidentified() {
            let _turn = serially();
            let (_temp, path) = folder_with_a_list();
            let held = Held::default();
            let holding = Arc::clone(&held);

            let error = replace_with(
                &path,
                ReplaceSeams {
                    before_swap: Some(Arc::new(move |target| {
                        save(target, b"first save");
                        let locked = OpenOptions::new()
                            .read(true)
                            .write(true)
                            .open(target)
                            .unwrap();
                        locked.lock().unwrap();
                        holding.lock().unwrap().push(locked);
                    })),
                    ..ReplaceSeams::default()
                },
            )
            .unwrap_err();

            // An I/O failure, of the kind the system gave: not a conflict,
            // because nobody can say whose file it is.
            assert_ne!(error.code, ErrorCode::Conflict, "{error:?}");
            assert_ne!(error.code, ErrorCode::Unsupported, "{error:?}");
            assert!(error.context.contains_key("systemError"), "{error:?}");
            assert_eq!(error.context["pathHolds"], "caller");
            assert_eq!(fs::read(&path).unwrap(), b"mine");
            assert!(!error.context.contains_key("recoveredHash"));
            let recovered = PathBuf::from(&error.context["recoveredPath"]);
            let name = recovered.file_name().unwrap().to_str().unwrap().to_owned();
            assert!(name.starts_with(".list.txt.notes-recovered-"), "{name}");
            let mut expected = vec![name, "list.txt".to_owned()];
            expected.sort();
            assert_eq!(names_in(path.parent().unwrap()), expected);
            held.lock().unwrap().clear();
            assert_eq!(fs::read(recovered).unwrap(), b"first save");
            assert_eq!(writes_in_flight(), 0);
        }

        /// The first save cannot be put back, because another program holds it
        /// so that it cannot be renamed, and for the same reason it stays at
        /// its temporary name: the path the error gives is where the bytes
        /// actually are. What is at the original path is read again, and is
        /// whatever the other program left there.
        #[test]
        fn a_first_save_that_cannot_be_put_back_is_kept_and_the_path_is_read_again() {
            let _turn = serially();
            type Arrange = fn(&Path, &Held);
            let rows: [(&str, Arrange, Option<&[u8]>); 3] = [
                ("caller", |_, _| {}, Some(b"mine")),
                (
                    "other",
                    |target, _| save(target, b"second save"),
                    Some(b"second save"),
                ),
                (
                    "unknown",
                    // Held so that nobody else may open it at all.
                    |target, held| {
                        let alone = OpenOptions::new()
                            .read(true)
                            .share_mode(0)
                            .open(target)
                            .unwrap();
                        held.lock().unwrap().push(alone);
                    },
                    None,
                ),
            ];
            for (holds, arrange, at_the_path) in rows {
                let (_temp, path) = folder_with_a_list();
                let held = Held::default();
                let holding = Arc::clone(&held);
                let mut seams = recovery_saves(b"first save");
                seams.before_put_back = Some(Arc::new(move |_, target| {
                    arrange(target, &holding);
                    pin_the_file_off_the_path(target, &holding);
                }));

                let error = replace_with(&path, seams).unwrap_err();

                assert_ne!(error.code, ErrorCode::Conflict, "{holds}: {error:?}");
                assert_ne!(error.code, ErrorCode::Unsupported, "{holds}: {error:?}");
                assert_eq!(error.context["pathHolds"], holds, "{error:?}");
                assert_eq!(error.context["recoveredHash"], content_hash(b"first save"));
                let recovered = recovered_at_its_temporary_name(&error, &path);
                assert_eq!(fs::read(recovered).unwrap(), b"first save", "{holds}");
                held.lock().unwrap().clear();
                match at_the_path {
                    Some(bytes) => assert_eq!(fs::read(&path).unwrap(), bytes, "{holds}"),
                    None => assert_eq!(fs::read(&path).unwrap(), b"mine", "{holds}"),
                }
                assert_eq!(writes_in_flight(), 0);
            }
        }

        #[test]
        fn a_second_save_that_cannot_be_put_back_is_kept_and_reported_as_a_conflict() {
            let _turn = serially();
            let (_temp, path) = folder_with_a_list();
            let held = Held::default();
            let holding = Arc::clone(&held);
            let mut seams = recovery_saves(b"first save");
            seams.before_put_back = Some(Arc::new(move |which, target| match which {
                PutBack::First => save(target, b"second save"),
                PutBack::Second => pin_the_file_off_the_path(target, &holding),
            }));

            let error = replace_with(&path, seams).unwrap_err();

            assert_eq!(error.code, ErrorCode::Conflict);
            assert_eq!(error.context["expectedHash"], content_hash(b"read"));
            // The first save went back at the path, and is still there.
            assert_eq!(error.context["pathHolds"], "other");
            assert_eq!(error.context["foundHash"], content_hash(b"first save"));
            assert_eq!(fs::read(&path).unwrap(), b"first save");
            assert_eq!(error.context["recoveredHash"], content_hash(b"second save"));
            let recovered = recovered_at_its_temporary_name(&error, &path);
            assert_eq!(fs::read(recovered).unwrap(), b"second save");
            held.lock().unwrap().clear();
        }

        /// An exchange that fails after its first rename, and cannot undo it:
        /// once the file is off the path, another program holds both files
        /// beside it so that neither can be renamed. The new file does not go
        /// on and the old one does not go back. Nothing landed there, so this
        /// is the failure and not a conflict, and the version the caller read
        /// is where the error says it is.
        #[test]
        fn a_path_left_empty_by_an_exchange_that_could_not_finish_is_a_failure_and_not_a_conflict()
        {
            let _turn = serially();
            let (_temp, path) = folder_with_a_list();
            let held = Held::default();
            let holding = Arc::clone(&held);

            let error = replace_with(
                &path,
                ReplaceSeams {
                    inside_exchange: Some(Arc::new(move |_, target| {
                        let folder = target.parent().unwrap();
                        for name in names_in(folder) {
                            let pinned = OpenOptions::new()
                                .read(true)
                                .share_mode(FILE_SHARE_READ)
                                .open(folder.join(name))
                                .unwrap();
                            holding.lock().unwrap().push(pinned);
                        }
                    })),
                    ..ReplaceSeams::default()
                },
            )
            .unwrap_err();

            assert_ne!(error.code, ErrorCode::Conflict, "{error:?}");
            assert_ne!(error.code, ErrorCode::Unsupported, "{error:?}");
            assert!(error.context.contains_key("systemError"), "{error:?}");
            assert_eq!(error.context["pathHolds"], "missing");
            assert!(!error.context.contains_key("foundHash"));
            assert!(!path.exists());
            assert_eq!(error.context["recoveredHash"], content_hash(b"read"));
            // It could not be renamed either, so it is at its temporary name.
            let recovered = PathBuf::from(&error.context["recoveredPath"]);
            let name = recovered.file_name().unwrap().to_str().unwrap().to_owned();
            assert!(name.starts_with(".list.txt.notes-"), "{name}");
            assert!(name.ends_with(".tmp"), "{name}");
            assert_eq!(fs::read(&recovered).unwrap(), b"read");
            report(&format!(
                "an exchange that could not finish or be undone said: {}",
                error.context["systemError"]
            ));
            held.lock().unwrap().clear();
            // The folder holds that file and one more: the new bytes, which
            // the handle that stopped the renames also stopped the removal of.
            // The error does not name it, since it is nobody's lost work.
            let folder = path.parent().unwrap();
            let names = names_in(folder);
            assert_eq!(names.len(), 2, "{names:?}");
            for name in &names {
                assert!(name.starts_with(".list.txt.notes-"), "{name}");
                assert!(name.ends_with(".tmp"), "{name}");
                let file = folder.join(name);
                let holds: &[u8] = if file == recovered { b"read" } else { b"mine" };
                assert_eq!(fs::read(&file).unwrap(), holds, "{name}");
            }
            assert_eq!(writes_in_flight(), 0);
        }

        /// A file another program holds so that it cannot be renamed is not
        /// replaced: the failure names the file, which is left as it was with
        /// nothing beside it.
        #[test]
        fn a_replace_of_a_file_held_open_names_the_file_and_leaves_it_as_it_was() {
            let _turn = serially();
            let (temp, path) = folder_with_a_list();
            let pinned = OpenOptions::new()
                .read(true)
                .share_mode(FILE_SHARE_READ)
                .open(&path)
                .unwrap();

            let error = replace_with(&path, ReplaceSeams::default()).unwrap_err();

            assert_ne!(error.code, ErrorCode::Conflict, "{error:?}");
            assert_ne!(error.code, ErrorCode::Unsupported, "{error:?}");
            assert!(error.recoverable);
            assert!(
                error
                    .message
                    .starts_with("Saving the list failed for list.txt."),
                "{}",
                error.message
            );
            assert_eq!(error.context["fileName"], "list.txt");
            assert_eq!(error.context["path"], path.display().to_string());
            assert_eq!(fs::read(&path).unwrap(), b"read");
            assert_eq!(names_in(temp.path()), ["list.txt"]);
            drop(pinned);
        }

        /// A hook that lands `first` inside the window.
        fn recovery_saves(first: &'static [u8]) -> ReplaceSeams {
            ReplaceSeams {
                before_swap: Some(Arc::new(move |target| save(target, first))),
                ..ReplaceSeams::default()
            }
        }
    }

    /// A file whose path is past the system's short limit of 260 characters is
    /// replaced like any other, and so is the conflict on it: the renames take
    /// the path the way the rest of the replace does.
    #[test]
    fn a_file_at_a_path_past_the_systems_short_limit_is_replaced() {
        let _turn = serially();
        let temp = tempfile::tempdir().unwrap();
        let mut folder = temp.path().to_owned();
        for depth in 0..3 {
            folder.push(format!("lists-{depth}-{}", "a".repeat(90)));
        }
        fs::create_dir_all(&folder).unwrap();
        let path = folder.join("list.txt");
        assert!(path.as_os_str().len() > 260, "{}", path.display());
        fs::write(&path, b"read").unwrap();

        replace_with(&path, ReplaceSeams::default()).unwrap();

        assert_eq!(fs::read(&path).unwrap(), b"mine");
        assert_eq!(names_in(&folder), ["list.txt"]);

        fs::write(&path, b"read").unwrap();
        let error = replace_with(
            &path,
            ReplaceSeams {
                before_swap: Some(Arc::new(|target| save(target, b"first save"))),
                ..ReplaceSeams::default()
            },
        )
        .unwrap_err();

        assert_eq!(error.code, ErrorCode::Conflict, "{error:?}");
        assert_eq!(error.context["foundHash"], content_hash(b"first save"));
        assert_eq!(fs::read(&path).unwrap(), b"first save");
        assert_eq!(names_in(&folder), ["list.txt"]);
        assert_eq!(writes_in_flight(), 0);
    }

    /// A read-only file is replaced or it is refused, as the system decides.
    /// Either way the path holds one whole version and nothing is left beside
    /// it, and the run says which.
    #[test]
    fn a_read_only_file_is_replaced_or_left_whole_with_nothing_beside_it() {
        let _turn = serially();
        let (temp, path) = folder_with_a_list();
        let mut permissions = fs::metadata(&path).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&path, permissions).unwrap();

        let outcome = replace_with(&path, ReplaceSeams::default());

        let beside = names_in(temp.path());
        let still_read_only = fs::metadata(&path).unwrap().permissions().readonly();
        let mut permissions = fs::metadata(&path).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        permissions.set_readonly(false);
        fs::set_permissions(&path, permissions).unwrap();
        assert_eq!(beside, ["list.txt"]);
        match outcome {
            Ok(()) => {
                assert_eq!(fs::read(&path).unwrap(), b"mine");
                report(&format!(
                    "a read-only file was replaced, and is read-only afterwards: {still_read_only}"
                ));
            }
            Err(error) => {
                assert_eq!(fs::read(&path).unwrap(), b"read");
                assert_ne!(error.code, ErrorCode::Conflict, "{error:?}");
                report(&format!(
                    "a read-only file was not replaced ({})",
                    error.context["systemError"]
                ));
            }
        }
        assert_eq!(writes_in_flight(), 0);
    }

    // The system's own call for replacing a file and keeping the one
    // displaced. The package does not call it, and the race below is why. It is
    // declared here because this is the only place that tries it.
    #[link(name = "kernel32")]
    extern "system" {
        fn ReplaceFileW(
            replaced: *const u16,
            replacement: *const u16,
            backup: *const u16,
            flags: u32,
            exclude: *mut c_void,
            reserved: *mut c_void,
        ) -> i32;
    }

    /// A path as the system takes it: UTF-16, ended by a NUL.
    fn wide(path: &Path) -> Vec<u16> {
        path.as_os_str().encode_wide().chain([0]).collect()
    }

    /// The system's replace that keeps a backup: `replaced` comes to hold what
    /// `replacement` held, and `backup` what `replaced` held.
    fn the_systems_replace(replaced: &Path, replacement: &Path, backup: &Path) -> io::Result<()> {
        let (replaced, replacement, backup) = (wide(replaced), wide(replacement), wide(backup));
        // SAFETY: the three pointers are valid, NUL-terminated, and live for
        // the call, and the two reserved arguments are null as they must be.
        let outcome = unsafe {
            ReplaceFileW(
                replaced.as_ptr(),
                replacement.as_ptr(),
                backup.as_ptr(),
                0,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        if outcome != 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }

    /// The call does what it says when nothing else touches the path, which is
    /// what makes the race below a finding about the call and not about how it
    /// was called.
    #[test]
    fn the_systems_replace_keeps_the_displaced_file_when_nothing_else_writes() {
        let temp = tempfile::tempdir().unwrap();
        let old = temp.path().join("list.txt");
        let new = temp.path().join("new.txt");
        let backup = temp.path().join("backup.txt");
        fs::write(&old, b"old").unwrap();
        fs::write(&new, b"new").unwrap();

        the_systems_replace(&old, &new, &backup).unwrap();

        assert_eq!(fs::read(&old).unwrap(), b"new");
        assert_eq!(fs::read(&backup).unwrap(), b"old");
        assert_eq!(names_in(temp.path()), ["backup.txt", "list.txt"]);
    }

    /// What became of the saves that landed while the path held no file.
    #[derive(Debug, Default, PartialEq, Eq)]
    struct Tally {
        /// Rounds in which another program's file landed while the path held
        /// none.
        landed: usize,
        /// Of those, the ones still at the path when the replace returned.
        kept: usize,
        /// Of those, the ones gone from the path after a replace that reported
        /// success.
        replaced_and_called_success: usize,
        /// Of those, the ones gone from the path after a replace that reported
        /// a failure.
        replaced_and_called_failure: usize,
        /// Rounds in which nothing landed and the replace failed all the same,
        /// as it can when another program on the machine has a file open.
        failed_with_nothing_landed: usize,
    }

    /// Races `replace` against another thread, `rounds` times.
    ///
    /// Each round the path holds a file that reads `read`, and `replace` is
    /// asked to put one that reads `mine` there. Meanwhile the other thread
    /// tries over and over to put its own file at the path, by a link, which
    /// fails wherever the name is taken. So it succeeds only in a moment when
    /// the path holds no file, and the only such moment is between the
    /// replace's two steps: the path holds a file before the call and after
    /// it.
    ///
    /// Every interleaving the recovery table needs is driven by a hook, and so
    /// is this one, in `recovery::inside_an_exchange`. This asks what no hook
    /// can: what the real calls do when another program is really there.
    ///
    /// `beside_a_failure` is what the folder holds after a replace that failed
    /// with nothing landed. `replace` is given the folder and the path, and
    /// `landed_and_kept` is asked about the outcome of a round in which a save
    /// landed and is still at the path, so that each way of replacing can
    /// check what it reported.
    fn race<Outcome>(
        rounds: usize,
        beside_a_failure: &[&str],
        replace: impl Fn(&Path, &Path) -> Result<(), Outcome>,
        landed_and_kept: impl Fn(usize, &[u8], Result<(), Outcome>, &Path),
    ) -> Tally {
        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().join("lists");
        let theirs_at = temp.path().join("theirs.txt");
        let mut tally = Tally::default();

        for round in 0..rounds {
            // A folder of its own each round, so that whatever a round leaves
            // beside the file is that round's.
            fs::create_dir(&folder).unwrap();
            let path = folder.join("list.txt");
            fs::write(&path, b"read").unwrap();
            let theirs = format!("their save in round {round}").into_bytes();
            fs::write(&theirs_at, &theirs).unwrap();
            let stop = AtomicBool::new(false);
            let tries = AtomicUsize::new(0);

            let (outcome, landed) = std::thread::scope(|scope| {
                let racer = scope.spawn(|| loop {
                    if fs::hard_link(&theirs_at, &path).is_ok() {
                        return true;
                    }
                    tries.fetch_add(1, Ordering::SeqCst);
                    if stop.load(Ordering::SeqCst) {
                        return false;
                    }
                });
                // The path is taken, so the first try fails, and the replace
                // starts with the other thread already trying.
                while tries.load(Ordering::SeqCst) == 0 {
                    std::hint::spin_loop();
                }
                let outcome = replace(&folder, &path);
                stop.store(true, Ordering::SeqCst);
                (outcome, racer.join().unwrap())
            });

            if landed {
                tally.landed += 1;
                let still_there = fs::read(&path).is_ok_and(|bytes| bytes == theirs);
                match (still_there, outcome.is_ok()) {
                    (true, _) => {
                        tally.kept += 1;
                        landed_and_kept(round, &theirs, outcome, &path);
                    }
                    (false, true) => tally.replaced_and_called_success += 1,
                    (false, false) => tally.replaced_and_called_failure += 1,
                }
            } else if outcome.is_ok() {
                // Nothing landed, so this was a replace with nobody else
                // writing.
                assert_eq!(fs::read(&path).unwrap(), b"mine", "round {round}");
            } else {
                // A failure with nobody else writing has to have changed
                // nothing: the file is as it was, and the folder holds what a
                // failure leaves and no more.
                tally.failed_with_nothing_landed += 1;
                assert_eq!(fs::read(&path).unwrap(), b"read", "round {round}");
                assert_eq!(names_in(&folder), beside_a_failure, "round {round}");
            }
            fs::remove_dir_all(&folder).unwrap();
        }
        tally
    }

    /// **Why the replace on Windows is two renames and not the system's own
    /// call**, and the evidence that the two renames keep what that call
    /// loses.
    ///
    /// The first half races the system's replace. It takes two steps, and a
    /// file another program puts at the path between them is replaced by the
    /// second, with success reported. A conditional replace built on it would
    /// delete that program's save and tell the caller the write went through.
    ///
    /// The second half races this package's replace the same way. A save that
    /// lands between its two renames has to be at the path afterwards, with
    /// the conflict returned and nothing left beside the file: what came off
    /// was the version the caller read.
    ///
    /// A run that never won a race has shown nothing, so each half fails when
    /// no save landed. One landing in 2000 rounds is all that asks, where the
    /// runner lands about three in every four. The first half also fails when
    /// saves landed and the system's call replaced none of them with success
    /// reported: the reason given for not using it would then be out of date.
    /// A round that failed with nothing landed counts for neither, since
    /// another program on the machine can hold a file open for a moment. It
    /// has to have left the file as it was.
    #[test]
    fn a_save_that_lands_between_the_two_steps_is_lost_by_the_systems_replace_and_kept_by_ours() {
        const ROUNDS: usize = 2000;
        let _turn = serially();

        let found = race(
            ROUNDS,
            // The new file is one this test made, and the system's replace
            // leaves it where it was.
            &["list.txt", "new.txt"],
            |folder, path| {
                let new = folder.join("new.txt");
                fs::write(&new, b"mine").unwrap();
                the_systems_replace(path, &new, &folder.join("backup.txt"))
            },
            |_, _, _, _| {},
        );
        report(&format!(
            "raced the system's replace {ROUNDS} times. {} saves landed between its two steps. \
             {} of them were replaced by a call that reported success, {} by a call that \
             reported a failure, and {} were still at the path. {} rounds failed with nothing \
             landed",
            found.landed,
            found.replaced_and_called_success,
            found.replaced_and_called_failure,
            found.kept,
            found.failed_with_nothing_landed
        ));
        assert!(
            found.landed > 0,
            "no save landed between the two steps of the system's replace in {ROUNDS} rounds, \
             so this run holds no evidence either way: {found:?}"
        );
        assert!(
            found.replaced_and_called_success > 0,
            "saves landed between the two steps of the system's replace and it replaced none \
             of them with success reported. The reason this package gives for not using \
             ReplaceFileW is out of date: find out what changed. {found:?}"
        );

        let found = race(
            ROUNDS,
            &["list.txt"],
            |_, path| replace_with(path, ReplaceSeams::default()),
            |round, theirs, outcome, path| {
                let error = outcome.expect_err("a replace that met another save is a conflict");
                assert_eq!(error.code, ErrorCode::Conflict, "round {round}: {error:?}");
                assert_eq!(error.context["foundHash"], content_hash(theirs));
                assert_eq!(error.context["pathHolds"], "other", "round {round}");
                assert!(!error.context.contains_key("recoveredPath"), "{error:?}");
                assert_eq!(
                    names_in(path.parent().unwrap()),
                    ["list.txt"],
                    "round {round}"
                );
            },
        );
        report(&format!(
            "raced this package's replace {ROUNDS} times. {} saves landed between its two \
             renames, {} were replaced, and {} were still at the path, each reported as a \
             conflict with nothing left beside it. {} rounds failed with nothing landed",
            found.landed,
            found.replaced_and_called_success + found.replaced_and_called_failure,
            found.kept,
            found.failed_with_nothing_landed
        ));
        assert!(
            found.landed > 0,
            "no save landed between this package's two renames in {ROUNDS} rounds, so this \
             run has not shown that they keep one: {found:?}"
        );
        assert_eq!(found.kept, found.landed, "{found:?}");
        assert_eq!(writes_in_flight(), 0);
    }

    /// A volume to try: how it is made, or where it already is.
    enum Kind {
        /// A virtual disk formatted as this filesystem and attached at a folder.
        Disk(&'static str),
        /// The temporary folder's own drive, reached as a network share of
        /// this machine.
        Share,
    }

    impl Kind {
        fn name(&self) -> &'static str {
            match self {
                Kind::Disk(filesystem) => filesystem,
                Kind::Share => "a network share of this machine",
            }
        }
    }

    const KINDS: &[Kind] = &[Kind::Disk("fat32"), Kind::Disk("exfat"), Kind::Share];

    /// Runs a script through the system's disk tool and gives back why it
    /// failed, if it did.
    fn diskpart(scratch: &Path, script: &str) -> Result<(), String> {
        let file = scratch.join("script.txt");
        fs::write(&file, script).unwrap();
        let output = Command::new("diskpart")
            .arg("/s")
            .arg(&file)
            .output()
            .map_err(|error| format!("diskpart did not run ({error})"))?;
        if output.status.success() {
            Ok(())
        } else {
            let said = String::from_utf8_lossy(&output.stdout);
            let lines: Vec<&str> = said
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .collect();
            let said = lines[lines.len().saturating_sub(3)..].join(" / ");
            Err(format!("diskpart failed ({said})"))
        }
    }

    /// A volume of one kind, there for as long as this is alive.
    struct Mounted {
        scratch: tempfile::TempDir,
        volume: PathBuf,
        disk: Option<PathBuf>,
    }

    impl Mounted {
        /// Attaching a disk needs an administrator, and a share needs the
        /// machine to be serving its drives: where either is missing this says
        /// why and the caller goes on to the next kind.
        fn mount(kind: &Kind) -> Result<Self, String> {
            let scratch = tempfile::tempdir().unwrap();
            match kind {
                Kind::Disk(filesystem) => {
                    let disk = scratch.path().join("volume.vhd");
                    let volume = scratch.path().join("mnt");
                    fs::create_dir(&volume).unwrap();
                    let script = format!(
                        "create vdisk file=\"{}\" maximum=256 type=expandable\r\n\
                         attach vdisk\r\n\
                         convert mbr\r\n\
                         create partition primary\r\n\
                         format fs={filesystem} quick\r\n\
                         assign mount=\"{}\"\r\n",
                        disk.display(),
                        volume.display()
                    );
                    // Made first, so that a disk attached by a script that
                    // then failed is detached all the same.
                    let mounted = Self {
                        scratch,
                        volume,
                        disk: Some(disk),
                    };
                    diskpart(mounted.scratch.path(), &script)?;
                    Ok(mounted)
                }
                Kind::Share => {
                    // `C:\folder` is `\\localhost\C$\folder` to an administrator.
                    let local = scratch.path().to_str().ok_or("the folder has no name")?;
                    let (drive, rest) = local
                        .split_once(":\\")
                        .ok_or_else(|| format!("{local} is not on a lettered drive"))?;
                    let volume = PathBuf::from(format!("\\\\localhost\\{drive}$\\{rest}"));
                    fs::read_dir(&volume).map_err(|error| {
                        format!("{} was not reached ({error})", volume.display())
                    })?;
                    Ok(Self {
                        scratch,
                        volume,
                        disk: None,
                    })
                }
            }
        }
    }

    impl Drop for Mounted {
        fn drop(&mut self) {
            if let Some(disk) = &self.disk {
                let _ = diskpart(
                    self.scratch.path(),
                    &format!(
                        "select vdisk file=\"{}\"\r\ndetach vdisk\r\n",
                        disk.display()
                    ),
                );
            }
        }
    }

    /// Every kind of volume this machine can attach is given a replace, and
    /// has to answer honestly: the file is replaced, or the call says the
    /// volume cannot and the file is byte for byte what it was with no
    /// temporary file. One that replaces is then given the conflict another
    /// program's save makes, which shows the displaced file was really held:
    /// it is that file which goes back.
    ///
    /// Where nothing can be attached, or nothing attached refuses, this proves
    /// nothing about the refusal and says so:
    /// `a_forced_volume_refusal_is_unsupported_and_changes_nothing` is then
    /// what shows it, through the hook.
    #[test]
    fn an_attached_volume_answers_the_replace_honestly_and_one_that_cannot_is_refused() {
        let _turn = serially();
        let mut refused = Vec::new();

        for kind in KINDS {
            let mounted = match Mounted::mount(kind) {
                Ok(mounted) => mounted,
                Err(why) => {
                    report(&format!("{} was not attached: {why}", kind.name()));
                    continue;
                }
            };
            let folder = mounted.volume.join("lists");
            fs::create_dir(&folder).unwrap();
            assert_eq!(volume_declares_swap(&folder), None);
            let path = folder.join("list.txt");
            fs::write(&path, b"read").unwrap();

            match replace_with(&path, ReplaceSeams::default()) {
                Ok(()) => {
                    assert_eq!(fs::read(&path).unwrap(), b"mine", "{}", kind.name());
                    assert_eq!(names_in(&folder), ["list.txt"], "{}", kind.name());

                    fs::write(&path, b"read").unwrap();
                    let error = replace_with(
                        &path,
                        ReplaceSeams {
                            before_swap: Some(Arc::new(|target| save(target, b"first save"))),
                            ..ReplaceSeams::default()
                        },
                    )
                    .unwrap_err();
                    assert_eq!(error.code, ErrorCode::Conflict, "{}", kind.name());
                    assert_eq!(fs::read(&path).unwrap(), b"first save", "{}", kind.name());
                    assert_eq!(names_in(&folder), ["list.txt"], "{}", kind.name());
                    report(&format!(
                        "{} was attached, and a replace and a conflict on it leave what they \
                         do elsewhere",
                        kind.name()
                    ));
                }
                Err(error) => {
                    assert_unsupported_and_untouched(
                        &error,
                        UnsupportedReason::Volume,
                        &path,
                        b"read",
                        &["list.txt".to_owned()],
                    );
                    report(&format!(
                        "{} was attached, and a replace on it is unsupported with volume, \
                         with the file as it was",
                        kind.name()
                    ));
                    refused.push(kind.name());
                }
            }
        }

        if refused.is_empty() {
            report("no attached volume refused the replace, so the hook is the proof here");
        } else {
            report(&format!(
                "the volume refusal was proven on an attached volume: {}",
                refused.join(", ")
            ));
        }
    }
}
