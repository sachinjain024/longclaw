//! What an app sees when it writes files through this crate: the bytes on disk,
//! what is left beside them, and the error it gets.

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};

use longshell_core::{
    atomic_replace, atomic_replace_with_seams, atomic_write, content_hash, writes_in_flight,
    AppNames, ErrorCode, ReplaceSeams,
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

/// What a replace does where two files cannot be exchanged: nothing at all.
fn assert_refused_untouched(seams: ReplaceSeams) {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");
    fs::write(&path, b"first").unwrap();

    let error = atomic_replace_with_seams(
        &APP,
        "Saving the list",
        &path,
        b"second",
        &content_hash(b"first"),
        seams,
    )
    .unwrap_err();

    assert!(error.is_exchange_refusal());
    assert_eq!(error.code, ErrorCode::Io);
    assert!(error.recoverable);
    assert!(error.message.contains("Notes"), "{}", error.message);
    assert!(error.message.contains("list.txt was left as it was"));
    assert_eq!(fs::read(&path).unwrap(), b"first");
    assert_eq!(names_in(temp.path()), ["list.txt"]);
    assert_eq!(writes_in_flight(), 0);
}

#[test]
fn a_replace_that_cannot_exchange_two_files_is_refused_and_changes_nothing() {
    let _turn = serially();
    assert_refused_untouched(ReplaceSeams {
        before_swap: Some(Arc::new(|_| panic!("a refused replace opens no window"))),
        force_swap_unsupported: true,
    });
}

/// These systems have no exchange yet, so every replace is refused, with nothing
/// forced.
#[cfg(not(target_os = "macos"))]
#[test]
fn a_replace_on_a_system_with_no_exchange_is_refused_and_changes_nothing() {
    let _turn = serially();
    assert_refused_untouched(ReplaceSeams::default());

    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("list.txt");
    fs::write(&path, b"first").unwrap();
    let error = atomic_replace(
        &APP,
        "Saving the list",
        &path,
        b"second",
        &content_hash(b"first"),
    )
    .unwrap_err();
    assert!(error.is_exchange_refusal());
    assert_eq!(fs::read(&path).unwrap(), b"first");
}

/// The replace itself, on the systems that have an exchange.
#[cfg(target_os = "macos")]
mod with_an_exchange {
    use super::*;
    use longshell_core::{clear_replace_seams, install_replace_seams, volume_declares_swap};

    #[test]
    fn a_replace_of_the_version_the_caller_read_succeeds_and_leaves_nothing_beside_it() {
        let _turn = serially();
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("list.txt");
        fs::write(&path, b"first").unwrap();

        atomic_replace(
            &APP,
            "Saving the list",
            &path,
            b"second",
            &content_hash(b"first"),
        )
        .unwrap();

        assert_eq!(fs::read(&path).unwrap(), b"second");
        assert_eq!(names_in(temp.path()), ["list.txt"]);
    }

    /// The interleaving is driven, not waited for: the hook runs once the new
    /// bytes are durable and immediately before the exchange, so the other
    /// program's write provably lands inside the window.
    #[test]
    fn a_write_inside_the_window_is_kept_and_reported_as_a_conflict() {
        let _turn = serially();
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("list.txt");
        fs::write(&path, b"first").unwrap();
        let expected = content_hash(b"first");

        install_replace_seams(ReplaceSeams {
            before_swap: Some(Arc::new(|target| fs::write(target, b"theirs").unwrap())),
            ..ReplaceSeams::default()
        });
        let outcome = atomic_replace(&APP, "Saving the list", &path, b"mine", &expected);
        clear_replace_seams();

        let error = outcome.unwrap_err();
        assert_eq!(error.code, ErrorCode::Conflict);
        assert!(error.recoverable);
        assert_eq!(error.context["path"], path.display().to_string());
        assert_eq!(error.context["expectedHash"], expected);
        assert_eq!(error.context["foundHash"], content_hash(b"theirs"));
        assert_eq!(fs::read(&path).unwrap(), b"theirs");
        assert_eq!(names_in(temp.path()), ["list.txt"]);
    }

    #[test]
    fn a_file_removed_before_the_exchange_is_a_conflict_with_no_found_hash() {
        let _turn = serially();
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("list.txt");
        fs::write(&path, b"first").unwrap();

        let error = atomic_replace_with_seams(
            &APP,
            "Saving the list",
            &path,
            b"mine",
            &content_hash(b"first"),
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
    fn a_replace_in_a_read_only_folder_names_the_file_and_leaves_it_as_it_was() {
        use std::os::unix::fs::PermissionsExt;

        let _turn = serially();
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("list.txt");
        fs::write(&path, b"first").unwrap();

        fs::set_permissions(temp.path(), fs::Permissions::from_mode(0o555)).unwrap();
        let outcome = atomic_replace(
            &APP,
            "Saving the list",
            &path,
            b"mine",
            &content_hash(b"first"),
        );
        // Restored before asserting, so a failure still leaves a folder the
        // harness can remove.
        fs::set_permissions(temp.path(), fs::Permissions::from_mode(0o755)).unwrap();

        let error = outcome.unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(error.recoverable);
        assert_eq!(
            error.message,
            "Saving the list failed for list.txt. The file or the folder it is in is read-only."
        );
        assert_eq!(error.context["fileName"], "list.txt");
        assert_eq!(error.context["path"], path.display().to_string());
        assert_eq!(fs::read(&path).unwrap(), b"first");
    }

    #[test]
    fn a_replace_is_counted_while_it_is_outstanding_and_not_after() {
        let _turn = serially();
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("list.txt");
        fs::write(&path, b"first").unwrap();
        assert_eq!(writes_in_flight(), 0);

        let seen = Arc::new(Mutex::new(None));
        let recorded = seen.clone();
        atomic_replace_with_seams(
            &APP,
            "Saving the list",
            &path,
            b"second",
            &content_hash(b"first"),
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

    /// The capability read is real, or a caller that asks it first is asking
    /// nothing: the temporary folder is on the boot volume, and APFS declares
    /// the exchange.
    #[test]
    fn the_boot_volume_declares_the_exchange() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(volume_declares_swap(temp.path()), Some(true));
    }
}
