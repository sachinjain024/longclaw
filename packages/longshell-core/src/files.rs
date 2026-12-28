//! Writing a file whole, and replacing one only if it is still the version the
//! caller read.

use std::cell::RefCell;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::{Error, ErrorCode, Result};
use crate::exchange::{is_unsupported, swap_paths, SWAP_SUPPORTED};
use crate::AppNames;

/// The hash [`atomic_replace`] compares versions by: SHA-256, in lowercase hex.
pub fn content_hash(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// How many writes are running right now, across the whole process.
///
/// The count lives with the write rather than beside the button that reads it.
/// A webview knows what it asked for; this knows what is actually outstanding on
/// disk, including a write the webview did not start.
static WRITES_IN_FLIGHT: AtomicUsize = AtomicUsize::new(0);

/// The number of writes outstanding. Zero means the disk has settled.
pub fn writes_in_flight() -> usize {
    WRITES_IN_FLIGHT.load(Ordering::SeqCst)
}

/// Holds the count up for as long as it is alive.
///
/// A guard rather than a pair of calls: every write path below has early
/// returns and one has a restoring swap in its failure arm, so a decrement
/// written at the end of the function is a decrement some arm skips, and a
/// count that only ever goes up refuses every restart forever.
struct WriteInFlight;

impl WriteInFlight {
    fn begin() -> Self {
        WRITES_IN_FLIGHT.fetch_add(1, Ordering::SeqCst);
        Self
    }
}

impl Drop for WriteInFlight {
    fn drop(&mut self) {
        WRITES_IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Writes `bytes` to `path` by writing a sibling temporary file and renaming it,
/// so a reader sees either the old file or the new one and never a partial write.
///
/// The rename replaces the destination unconditionally, which is right for a file
/// only this app writes. It is *not* right for one another program may also
/// write: use [`atomic_replace`] there.
///
/// `action` is what the person was doing, such as `Saving notes`, and every
/// failure inside carries it. This function cannot name the operation itself,
/// because it does not know what the file is for.
pub fn atomic_write(app: &AppNames, action: &str, path: &Path, bytes: &[u8]) -> Result<()> {
    let _in_flight = WriteInFlight::begin();
    let (parent, name) = sibling_parts(path)?;
    let temporary = temporary_beside(app, parent, &name);
    let result = (|| -> Result<()> {
        write_durable_sibling(app, action, &temporary, path, bytes)?;
        fs::rename(&temporary, path).map_err(|error| Error::io(app, action, path, error))?;
        sync_directory(app, action, parent, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

/// What runs inside the replace window, given the path being replaced.
pub type BeforeSwap = Arc<dyn Fn(&Path) + Send + Sync>;

/// Hooks that let a test drive the replace window. Production never installs any.
///
/// They are public because the behaviour under test is an interleaving, and a
/// test that waits for it to happen by luck is not evidence that it was handled.
///
/// They are installed on the calling thread. An app that hands a write to a
/// worker captures them first with [`replace_seams_for_worker`], which keeps
/// tests isolated from each other while the worker still drives the intended
/// interleaving.
#[derive(Clone, Default)]
pub struct ReplaceSeams {
    /// Runs after the temporary file is durable and immediately before the swap,
    /// so a write it performs provably lands inside the validate-to-replace window.
    pub before_swap: Option<BeforeSwap>,
    /// Forces the no-swap path, as on a volume that cannot exchange two files.
    pub force_swap_unsupported: bool,
}

thread_local! {
    static REPLACE_SEAMS: RefCell<Option<ReplaceSeams>> = const { RefCell::new(None) };
}

pub fn install_replace_seams(seams: ReplaceSeams) {
    REPLACE_SEAMS.with(|cell| *cell.borrow_mut() = Some(seams));
}

pub fn clear_replace_seams() {
    REPLACE_SEAMS.with(|cell| *cell.borrow_mut() = None);
}

pub fn replace_seams_for_worker() -> ReplaceSeams {
    REPLACE_SEAMS.with(|cell| cell.borrow().clone().unwrap_or_default())
}

/// Replaces `path` with `bytes`, but only if the bytes it displaces hash to
/// `expected_hash`, the [`content_hash`] of the version the caller read.
///
/// [`atomic_write`] cannot express that: `fs::rename` replaces the destination
/// unconditionally, so another program's write landing between the caller's own
/// check and the rename is destroyed with nothing left to report. Re-reading just
/// before the rename narrows that window rather than closing it.
///
/// So this does not check and then replace. It swaps, which puts the displaced
/// bytes in our hands at the temporary path, and *then* asks what they were:
///
/// - The expected version: nothing else happened inside the window. Done.
/// - Anything else: another write landed inside the window. Swap back, so those
///   bytes are the file again, and return [`ErrorCode::Conflict`].
///
/// A conflict's context has the `path`, the `expectedHash`, and the `foundHash`
/// of the version that was there. With no `foundHash`, the file was gone.
///
/// If the restoring swap itself fails, the displaced bytes are kept beside the
/// file and the error's `preservedPath` says where.
///
/// Where the system or the volume says two files cannot be exchanged, the call is
/// refused and the file is left as it was ([`Error::is_exchange_refusal`]).
///
/// **A FAT32 volume on macOS is not refused yet.** It reports the exchange as done
/// and renames instead, so the new bytes replace whatever was there, another
/// program's change included, and the call then fails with [`ErrorCode::Io`]. Ask
/// [`volume_declares_swap`](crate::volume_declares_swap) first where that matters.
pub fn atomic_replace(
    app: &AppNames,
    action: &str,
    path: &Path,
    bytes: &[u8],
    expected_hash: &str,
) -> Result<()> {
    atomic_replace_with_seams(
        app,
        action,
        path,
        bytes,
        expected_hash,
        replace_seams_for_worker(),
    )
}

/// [`atomic_replace`] with hooks captured from another thread.
pub fn atomic_replace_with_seams(
    app: &AppNames,
    action: &str,
    path: &Path,
    bytes: &[u8],
    expected_hash: &str,
    seams: ReplaceSeams,
) -> Result<()> {
    let _in_flight = WriteInFlight::begin();
    if !SWAP_SUPPORTED || seams.force_swap_unsupported {
        return Err(Error::exchange_refused(app, path));
    }
    let (parent, name) = sibling_parts(path)?;
    let temporary = temporary_beside(app, parent, &name);

    if let Err(error) = write_durable_sibling(app, action, &temporary, path, bytes) {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }

    if let Some(before_swap) = &seams.before_swap {
        before_swap(path);
    }

    if let Err(error) = swap_paths(&temporary, path) {
        let _ = fs::remove_file(&temporary);
        // The volume cannot do it, or the destination went away meanwhile.
        // Everything else is an ordinary failure, and in every case the file is
        // left holding whatever it held.
        return Err(if is_unsupported(&error) {
            Error::exchange_refused(app, path)
        } else if error.kind() == io::ErrorKind::NotFound {
            Error::conflict(path, expected_hash, None)
        } else {
            Error::io(app, action, path, error)
        });
    }

    // The swap succeeded, so `path` holds the new bytes and `temporary` holds
    // whatever `path` held a moment ago.
    let displaced = fs::read(&temporary).map_err(|error| {
        Error::io(app, action, path, error)
            .with_context("temporaryPath", temporary.display().to_string())
    })?;
    let found_hash = content_hash(&displaced);
    if found_hash == expected_hash {
        let _ = fs::remove_file(&temporary);
        return sync_directory(app, action, parent, path);
    }

    // Someone else wrote inside the window. Their bytes win: this write was built
    // on a version that no longer exists.
    if let Err(error) = swap_paths(&temporary, path) {
        let preserved = parent.join(format!(
            ".{name}.{}-conflict-{}.bak",
            app.file_tag,
            Uuid::new_v4()
        ));
        let _ = fs::rename(&temporary, &preserved);
        let _ = sync_directory(app, action, parent, path);
        return Err(Error::io(app, "Restoring the displaced file", path, error)
            .with_context("preservedPath", preserved.display().to_string()));
    }
    let _ = fs::remove_file(&temporary);
    sync_directory(app, action, parent, path)?;
    Err(Error::conflict(path, expected_hash, Some(&found_hash)))
}

/// The folder a temporary file goes in, and the name it is built from.
fn sibling_parts(path: &Path) -> Result<(&Path, String)> {
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => Ok((parent, name.to_string_lossy().into_owned())),
        _ => Err(Error::new(
            ErrorCode::PermissionDenied,
            "Atomic writes need a sibling temporary file",
            false,
        )),
    }
}

fn temporary_beside(app: &AppNames, parent: &Path, name: &str) -> PathBuf {
    parent.join(format!(".{name}.{}-{}.tmp", app.file_tag, Uuid::new_v4()))
}

/// Writes `bytes` to `temporary` and makes them durable, carrying over `model`'s
/// permissions so a replace does not silently widen them.
fn write_durable_sibling(
    app: &AppNames,
    action: &str,
    temporary: &Path,
    model: &Path,
    bytes: &[u8],
) -> Result<()> {
    // Every failure here reports `model`, not `temporary`. The temporary file is
    // this function's business, and "that file is read-only" is not a sentence
    // anyone can act on when the file it names did not exist a moment ago and
    // will not exist a moment later. Its path is kept in context for a bug report.
    let failed = |error: io::Error| {
        Error::io(app, action, model, error)
            .with_context("temporaryPath", temporary.display().to_string())
    };
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(temporary)
        .map_err(failed)?;
    file.write_all(bytes).map_err(failed)?;
    file.sync_all().map_err(failed)?;
    if let Ok(metadata) = fs::metadata(model) {
        fs::set_permissions(temporary, metadata.permissions()).map_err(failed)?;
    }
    Ok(())
}

/// Makes the directory entry durable, and reports a failure against `subject`
/// rather than the folder it lives in.
///
/// Every step of a write names the file the person was working on. This one is
/// the only one whose system call takes the *directory*, and reporting that
/// would have one failure describe itself two ways depending on how far it got.
/// The folder is kept in context.
#[cfg(unix)]
fn sync_directory(app: &AppNames, action: &str, parent: &Path, subject: &Path) -> Result<()> {
    fs::File::open(parent)
        .and_then(|directory| directory.sync_all())
        .map_err(|error| {
            Error::io(app, action, subject, error)
                .with_context("directory", parent.display().to_string())
        })
}

/// Windows has no call that makes a directory entry durable, and refuses to open
/// a directory as a file at all. The bytes themselves were synced already.
#[cfg(not(unix))]
fn sync_directory(_app: &AppNames, _action: &str, _parent: &Path, _subject: &Path) -> Result<()> {
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn a_directory_sync_failure_still_names_the_file_being_written() {
        let app = AppNames {
            display: "Notes",
            file_tag: "notes",
        };
        let temp = tempfile::tempdir().unwrap();
        let gone = temp.path().join("a-folder-that-is-not-there");

        let error = sync_directory(
            &app,
            "Saving the list",
            &gone,
            &temp.path().join("list.txt"),
        )
        .unwrap_err();

        assert!(error.message.contains("list.txt"));
        assert_eq!(error.context["fileName"], "list.txt");
        assert_eq!(error.context["directory"], gone.display().to_string());
    }
}
