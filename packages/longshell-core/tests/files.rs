//! What an app sees when it writes files through this crate: the bytes on disk,
//! what is left beside them, and the error it gets.

use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use longshell_core::{
    atomic_replace, atomic_replace_with_seams, atomic_write, content_hash, replace_is_refused_on,
    writes_in_flight, AppNames, Error, ErrorCode, PutBack, RefusalStanding, ReplaceSeams,
    UnsupportedReason, CONDITIONAL_REPLACE, REPLACE_REFUSED_ON,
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

/// Linux and Windows are on the list only because nobody has built their
/// replace yet. macOS has a working exchange, so it may never be on it: a
/// failing recovery test there cannot be cleared by refusing.
#[test]
fn the_list_of_refusing_systems_names_linux_and_windows_only_as_not_built_yet() {
    let listed: Vec<(&str, RefusalStanding)> = REPLACE_REFUSED_ON
        .iter()
        .map(|system| (system.os, system.standing))
        .collect();

    assert_eq!(
        listed,
        [
            ("linux", RefusalStanding::NotBuiltYet),
            ("windows", RefusalStanding::NotBuiltYet)
        ]
    );
    assert!(!replace_is_refused_on("macos"));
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
            force_swap_unsupported: true,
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
        /// On macOS that is a failure and not a skip: every row has to pass
        /// there, and a row that returned early would pass without running.
        fn permissions_bind_here() -> bool {
            let temp = tempfile::tempdir().unwrap();
            let locked = temp.path().join("locked");
            fs::write(&locked, b"locked").unwrap();
            set_mode(&locked, 0o000);
            let bind = fs::read(&locked).is_err();
            assert!(
                bind || !cfg!(target_os = "macos"),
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
