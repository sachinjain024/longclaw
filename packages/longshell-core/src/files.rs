//! Writing a file whole, and replacing one only if it is still the version the
//! caller read.

use std::cell::RefCell;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError, RwLock};

use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::{Error, ErrorCode, Found, PathHolds, Result, UnsupportedReason};
use crate::exchange::{
    exchange_for_replace, is_the_systems_refusal, is_unsupported, refused_by_the_system,
    refused_by_the_volume, replace_is_refused_here, volume_declares_swap, Landed,
};
use crate::saves::Save;
use crate::AppNames;

/// The hash [`atomic_replace`] compares versions by: SHA-256, in lowercase hex.
pub fn content_hash(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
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
///
/// What is on the disk once it returns differs by system, and the crate's
/// notes on durability say how.
///
/// While a [`RestartHold`](crate::RestartHold) is held it is refused with
/// [`ErrorCode::Restarting`], before it writes anything.
pub fn atomic_write(app: &AppNames, action: &str, path: &Path, bytes: &[u8]) -> Result<()> {
    let _save = Save::begin(app, action, Some(path))?;
    if let Some(inside) = inside_write_seam() {
        inside(path);
    }
    write_whole(app, action, path, bytes)
}

/// What runs inside [`atomic_write`], once the write is counted as running and
/// before it has written anything, given the path being written.
pub type InsideWrite = Arc<dyn Fn(&Path) + Send + Sync>;

/// The hook a test has installed for [`atomic_write`]. Production never
/// installs one.
static INSIDE_WRITE: RwLock<Option<InsideWrite>> = RwLock::new(None);

fn inside_write_seam() -> Option<InsideWrite> {
    INSIDE_WRITE
        .read()
        .unwrap_or_else(PoisonError::into_inner)
        .clone()
}

/// Installs a hook that runs inside every [`atomic_write`] in the process,
/// with no lock held. A test reads from it what is running at that moment:
/// [`writes_in_flight`](crate::writes_in_flight) there counts the write and
/// every marked save around it.
///
/// Unlike [`ReplaceSeams`] it is not the calling thread's alone, because a
/// write handed to a worker has nothing to carry it there. So the test that
/// installs it needs the process's writes to itself, as a test of the
/// [`RestartHold`](crate::RestartHold) does.
pub fn install_inside_write(inside: InsideWrite) {
    *INSIDE_WRITE.write().unwrap_or_else(PoisonError::into_inner) = Some(inside);
}

pub fn clear_inside_write() {
    *INSIDE_WRITE.write().unwrap_or_else(PoisonError::into_inner) = None;
}

/// [`atomic_write`] for the app's last writes, which a
/// [`RestartHold`](crate::RestartHold) does not refuse.
///
/// Only shutdown code calls it: what runs as the process ends, after the hold
/// is taken, to save what has to outlive it, such as where the window is. It
/// is not counted by [`writes_in_flight`](crate::writes_in_flight) and no hold
/// waits for it, so a write made through it anywhere else can be cut off by a
/// restart.
pub fn atomic_write_at_exit(app: &AppNames, action: &str, path: &Path, bytes: &[u8]) -> Result<()> {
    write_whole(app, action, path, bytes)
}

fn write_whole(app: &AppNames, action: &str, path: &Path, bytes: &[u8]) -> Result<()> {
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

/// Which exchange is about to put a displaced file back.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PutBack {
    /// Another program's save came off the path, and is going back.
    First,
    /// A second save landed while the first was put back, and is going back in
    /// turn.
    Second,
}

/// What runs immediately before a displaced file is put back, given which
/// exchange it is and the path being replaced.
pub type BeforePutBack = Arc<dyn Fn(PutBack, &Path) + Send + Sync>;

/// Which of a replace's exchanges is under way.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhichExchange {
    /// The first, which puts the new file at the path.
    NewFileIn,
    /// One that puts a displaced file back.
    PutBack(PutBack),
}

/// What runs inside an exchange, between the file coming off the path and the
/// next one going on, given which exchange it is and the path being replaced.
pub type InsideExchange = Arc<dyn Fn(WhichExchange, &Path) + Send + Sync>;

/// The refusal a test forces on a replace: one of these, or none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ForcedRefusal {
    /// The refusal of a system with no exchange built: `unsupported`, with the
    /// reason `platform`, before anything is written.
    PlatformBeforeWriting,
    /// The first exchange answers as a volume with no exchange does:
    /// `unsupported`, with the reason `volume`. The new bytes are already
    /// beside the file by then, as they are on a volume that will not say
    /// beforehand, so this also shows that they are removed.
    VolumeAtTheExchange,
    /// The first exchange answers as a system does whose build has an exchange
    /// and whose kernel or sandbox has no such call: `unsupported`, with the
    /// reason `platform`. The new bytes are already beside the file by then,
    /// so this shows that they are removed.
    PlatformAtTheExchange,
}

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
    /// Runs immediately before each exchange that puts a displaced file back, so
    /// a save it performs provably lands while that file is off the path.
    pub before_put_back: Option<BeforePutBack>,
    /// The refusal to force, if any. A system that refuses with `platform`
    /// before it writes still does that first, whichever is chosen.
    pub forced_refusal: Option<ForcedRefusal>,
    /// Runs inside each exchange, while the path holds no file, so a save it
    /// performs provably lands there. An exchange on Windows takes two steps
    /// and leaves that moment open, and no hook before it can reach it. With
    /// this installed every exchange is made in the same two steps, on every
    /// system, in place of the system's own single step.
    pub inside_exchange: Option<InsideExchange>,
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
/// So this does not check and then replace. It exchanges, which puts the
/// displaced bytes in our hands at a temporary path, and *then* asks what they
/// were. Every exchange is checked this way, the ones that put a file back
/// included, so **a save by another program that is there when a displaced file
/// is checked is never deleted**:
///
/// 1. The new file goes in. If the expected version came off, nothing else
///    happened inside the window. Done.
/// 2. Otherwise another program's save came off, and it is put back. If the
///    caller's own bytes come off, they are deleted and the call returns
///    [`ErrorCode::Conflict`]. This is the ordinary case, and it leaves no extra
///    file.
/// 3. If something else comes off, a second save landed in between. It is the
///    newer one, so it is put back in turn, and whatever comes off this time is
///    kept beside the original as a **recovered file**. The replace stops here
///    however many more saves arrive, so it always ends, with at most one
///    recovered file. On Windows that can be two, as below.
///
/// # What the error carries
///
/// A conflict's context has the `path`, the `expectedHash`, and the `foundHash`
/// of the version at the path. With no `foundHash`, the file was gone or could
/// not be read. Where a file was recovered it has the `recoveredPath` too, and
/// the `recoveredHash` where that file could be read.
///
/// What comes off in the last exchange is kept whatever it is, so reading it
/// decides nothing: if it cannot be read, the call is the same conflict, with
/// the `recoveredPath` and no `recoveredHash`.
///
/// When an exchange that puts a file back fails, or a file displaced by an
/// earlier exchange cannot be read, the displaced file is kept as the recovered file and the path is read
/// again rather than assumed. The error's `pathHolds` says what was found there
/// ([`PathHolds`]), and `recoveredPath` says where the bytes actually are: if
/// renaming the recovered file failed too, that is its temporary name. All of
/// this describes the moment the call returns, since another program may write
/// again after it.
///
/// # On Windows
///
/// Windows has no call that exchanges two paths. Each exchange there is two
/// renames: the file at the path is renamed to a temporary name beside it, and
/// the next file is renamed to the path. Each rename fails where the new name
/// is taken, so neither can replace a file. Everything above holds there, and
/// the tests that show it are the same ones.
///
/// Three things differ, and they are accepted costs of there being no
/// exchange:
///
/// - **For a moment inside every exchange the path holds no file.** A program
///   that opens it in that moment finds none, and one that tries again finds
///   the file. If the process is stopped in that moment, the file that was at
///   the path is beside it under its temporary name,
///   `.<name>.<file_tag>-<uuid>.tmp`, and so are the new bytes.
/// - **A replace can keep two recovered files, where everywhere else it keeps
///   at most one.** A save that lands in that moment is never replaced: the
///   second rename fails, and this function stops. That save is the newest
///   and stays at the path, the new bytes are not written, and the call
///   returns the conflict, with `pathHolds`. The file that had come off the
///   path is deleted if it was the version the caller read or the caller's
///   own bytes, and a file was read at the path afterwards. Otherwise it is
///   kept as the recovered file: it was somebody's save, or nothing could be
///   read at the path, and it may then be the only copy of anything. If a
///   save was on its way back to the path at the time, that one is kept as
///   well. So two files are kept when three programs' saves land inside one
///   replace, the last of them in that moment. The error then carries
///   `alsoRecoveredPath` and `alsoRecoveredHash` for the save that was going
///   back, beside `recoveredPath` for the one that came off last.
/// - **The new file does not take on the old one's access control list, its
///   alternate streams, or any attribute but read-only.** It is a new file
///   made in the same folder, so it has what that folder gives a new file.
///   The system's own call for replacing a file, `ReplaceFileW`, would carry
///   those over. It is not used because it replaces a save that lands in the
///   moment above and reports success.
///
/// A file another program holds open in a way that forbids renaming it is not
/// replaced. That is an ordinary failure, which leaves the file as it was.
///
/// One failure there leaves the path with no file: the new file did not go
/// on, for a reason other than a save having landed, and the file that had
/// come off could not be moved back either. The call is then that failure and
/// not a conflict, with `pathHolds` saying `missing` and `recoveredPath`
/// saying where the file that was at the path is. In the first exchange that
/// is the version the caller read. In one that puts a file back it is the
/// caller's own bytes or a save, and the save that was going back is kept as
/// well, at `alsoRecoveredPath`: two files, of which that one may be the only
/// copy of another program's change.
///
/// # One limit
///
/// A program that already had the file open can keep writing to it after it was
/// displaced and checked, and those bytes go when the file is deleted. No
/// exchange of paths can prevent that. Programs that save by replacing the file
/// are not affected.
///
/// # While the app restarts
///
/// While a [`RestartHold`](crate::RestartHold) is held the call is refused
/// with [`ErrorCode::Restarting`], before it writes anything: the file is
/// byte for byte what it was and no temporary file is left.
///
/// # Where it is refused
///
/// With [`ErrorCode::Unsupported`], and in every case the file is byte for byte
/// what it was and no temporary file is left:
///
/// - with the reason `platform`, on a system in
///   [`REPLACE_REFUSED_ON`](crate::REPLACE_REFUSED_ON), before anything is
///   written. The list names them, and none of macOS, Linux and Windows is
///   on it. Also on a system off that list whose kernel or sandbox turns out
///   to have no exchange call, as a Linux older than 3.15 does: that is only
///   known from the exchange's own answer, so the new bytes were written
///   beside the file first and are removed;
/// - with the reason `volume`, on a volume that says it cannot exchange two
///   files, before anything is written. The volume is asked first because the
///   exchange itself can lie: macOS's FAT32 driver reports success and renames
///   instead, which would lose the other program's change. A volume that will
///   not say is tried, and its answer of "not supported" is the same refusal:
///   the new bytes were written beside the file by then, and are removed. No
///   Linux or Windows volume says, and
///   [`volume_declares_swap`](crate::volume_declares_swap) gives the reason
///   their answer is one to go by.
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
    let _save = Save::begin(app, action, Some(path))?;
    if replace_is_refused_here()
        || seams.forced_refusal == Some(ForcedRefusal::PlatformBeforeWriting)
    {
        return Err(Error::replace_unsupported(
            app,
            path,
            UnsupportedReason::Platform,
        ));
    }
    let (parent, name) = sibling_parts(path)?;
    if volume_declares_swap(parent) == Some(false) {
        return Err(Error::replace_unsupported(
            app,
            path,
            UnsupportedReason::Volume,
        ));
    }
    let temporary = temporary_beside(app, parent, &name);
    // A second name beside the file, which nothing holds unless an exchange
    // takes two steps: the displaced file is then at one of the two names, and
    // the other is free for the next exchange.
    let spare = temporary_beside(app, parent, &name);
    let other_name = |held: &Path| -> &Path {
        if held == temporary {
            &spare
        } else {
            &temporary
        }
    };
    let exchange = |which: WhichExchange, incoming| match &seams.inside_exchange {
        Some(inside) => exchange_for_replace(
            incoming,
            path,
            other_name(incoming),
            Some(&|| inside(which, path)),
        ),
        None => exchange_for_replace(incoming, path, other_name(incoming), None),
    };

    if let Err(error) = write_durable_sibling(app, action, &temporary, path, bytes) {
        discard(&temporary);
        return Err(error);
    }

    if let Some(before_swap) = &seams.before_swap {
        before_swap(path);
    }

    let new_hash = content_hash(bytes);
    let displaced = Displaced {
        app,
        parent,
        name: &name,
        path,
        new_hash: &new_hash,
        expected_hash,
    };

    let first_exchange = match seams.forced_refusal {
        Some(ForcedRefusal::PlatformAtTheExchange) => Err(refused_by_the_system()),
        Some(ForcedRefusal::VolumeAtTheExchange) => Err(refused_by_the_volume()),
        Some(ForcedRefusal::PlatformBeforeWriting) | None => {
            exchange(WhichExchange::NewFileIn, &temporary)
        }
    };
    let first = match first_exchange {
        Ok(Landed::Whole { off }) => off,
        Ok(Landed::Interrupted {
            off,
            not_moved_back,
        }) => {
            // The new bytes did not go in, and are this replace's own.
            discard(&temporary);
            return Err(
                displaced.interrupted(None, off, not_moved_back, &|hash| hash == expected_hash)
            );
        }
        Err(error) => {
            discard(&temporary);
            // The volume cannot do it, the system cannot, or the destination went
            // away meanwhile. Everything else is an ordinary failure, and in every
            // case the file is left holding whatever it held.
            return Err(if is_the_systems_refusal(&error) {
                Error::replace_unsupported(app, path, UnsupportedReason::Platform)
            } else if is_unsupported(&error) {
                Error::replace_unsupported(app, path, UnsupportedReason::Volume)
            } else if error.kind() == io::ErrorKind::NotFound {
                Error::conflict(path, expected_hash, Found::Gone)
            } else {
                Error::io(app, action, path, error)
            });
        }
    };

    // From here `path` holds the new bytes, and `first` is the file that came
    // off the path. A displaced file is never deleted unless it is the version
    // the caller read or the caller's own bytes.
    let first_hash = match fs::read(first) {
        Ok(bytes) => content_hash(&bytes),
        Err(error) => return Err(displaced.unreadable(first, error)),
    };
    if first_hash == expected_hash {
        discard(first);
        return sync_directory(app, action, parent, path);
    }

    // Someone else wrote inside the window. Their bytes win: this write was built
    // on a version that no longer exists.
    if let Some(before_put_back) = &seams.before_put_back {
        before_put_back(PutBack::First, path);
    }
    let second = match exchange(WhichExchange::PutBack(PutBack::First), first) {
        Ok(Landed::Whole { off }) => off,
        Ok(Landed::Interrupted {
            off,
            not_moved_back,
        }) => {
            return Err(displaced.interrupted(
                Some((first, &first_hash)),
                off,
                not_moved_back,
                &|hash| hash == new_hash,
            ));
        }
        Err(error) => return Err(displaced.not_put_back(first, error, &first_hash)),
    };
    let second_hash = match fs::read(second) {
        Ok(bytes) => content_hash(&bytes),
        Err(error) => return Err(displaced.unreadable(second, error)),
    };
    if second_hash == new_hash {
        // The ordinary conflict: our own bytes came back off.
        discard(second);
        sync_directory(app, action, parent, path)?;
        return Err(Error::conflict(
            path,
            expected_hash,
            Found::Version(&first_hash),
        ));
    }

    // A second save landed while the first was put back. It is the newer one, so
    // it goes back at the path, and this is the last exchange whatever arrives.
    if let Some(before_put_back) = &seams.before_put_back {
        before_put_back(PutBack::Second, path);
    }
    let last = match exchange(WhichExchange::PutBack(PutBack::Second), second) {
        Ok(Landed::Whole { off }) => off,
        Ok(Landed::Interrupted {
            off,
            not_moved_back,
        }) => {
            // Whatever came off in the last exchange is kept, and so is the
            // second save, which did not go back.
            return Err(displaced.interrupted(
                Some((second, &second_hash)),
                off,
                not_moved_back,
                &|_| false,
            ));
        }
        Err(error) => {
            let recovered = displaced.keep(second);
            let (holds, found) = displaced.read_path_again();
            return Err(
                Error::conflict(path, expected_hash, found_there(holds, &found))
                    .with_recovered(&recovered, Some(&second_hash))
                    .with_path_holds(holds)
                    .with_context("systemError", error.to_string()),
            );
        }
    };
    // What came off this time is the first save, or a third one that landed
    // during this exchange. Either way it is somebody's save, and it is kept.
    // It is read only for its hash. Unread, it is kept all the same, and the
    // answer is still the conflict: the path is known to hold the second save.
    let last_hash = fs::read(last).ok().map(|last| content_hash(&last));
    let recovered = displaced.keep(last);
    Err(
        Error::conflict(path, expected_hash, Found::Version(&second_hash))
            .with_recovered(&recovered, last_hash.as_deref()),
    )
}

/// What a conflict says was found at the path, from reading it again.
fn found_there(holds: PathHolds, hash: &Option<String>) -> Found<'_> {
    match (hash, holds) {
        (Some(hash), _) => Found::Version(hash),
        (None, PathHolds::Missing) => Found::Gone,
        (None, _) => Found::Unreadable,
    }
}

/// Removes a file this replace wrote or has finished with. Best effort: the
/// outcome being reported is the one that matters.
#[cfg(not(windows))]
fn discard(file: &Path) {
    let _ = fs::remove_file(file);
}

/// On Windows a file that took on a read-only original's attribute is one the
/// system may refuse to delete until the attribute is cleared.
#[cfg(windows)]
fn discard(file: &Path) {
    if fs::remove_file(file).is_err() {
        // Asked of the name itself: for a link, clearing the attribute would
        // clear it on the file the link points at, and that file is not this
        // replace's.
        if let Ok(metadata) = fs::symlink_metadata(file) {
            if metadata.file_type().is_symlink() {
                return;
            }
            let mut permissions = metadata.permissions();
            #[allow(clippy::permissions_set_readonly_false)]
            permissions.set_readonly(false);
            let _ = fs::set_permissions(file, permissions);
            let _ = fs::remove_file(file);
        }
    }
}

/// What a replace needs to keep a file it has off the path, and to say so.
struct Displaced<'a> {
    app: &'a AppNames,
    parent: &'a Path,
    name: &'a str,
    path: &'a Path,
    new_hash: &'a str,
    expected_hash: &'a str,
}

impl Displaced<'_> {
    /// Keeps the file at `off` beside the original, under a name that says what
    /// it is, and returns where its bytes actually are: the name it had, when
    /// it could not be renamed.
    fn keep(&self, off: &Path) -> PathBuf {
        let recovered = self.parent.join(format!(
            ".{}.{}-recovered-{}.bak",
            self.name,
            self.app.file_tag,
            Uuid::new_v4()
        ));
        let kept = match fs::rename(off, &recovered) {
            Ok(()) => recovered,
            Err(_) => off.to_owned(),
        };
        // Best effort: the failure being reported is the one that matters.
        let _ = sync_directory(self.app, "Keeping a recovered file", self.parent, self.path);
        kept
    }

    /// What is at the path now, and its hash where it could be read.
    fn read_path_again(&self) -> (PathHolds, Option<String>) {
        match fs::read(self.path) {
            Ok(bytes) => {
                let hash = content_hash(&bytes);
                let holds = if hash == self.new_hash {
                    PathHolds::Caller
                } else {
                    PathHolds::Other
                };
                (holds, Some(hash))
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => (PathHolds::Missing, None),
            Err(_) => (PathHolds::Unknown, None),
        }
    }

    /// The displaced file could not be read, so nobody can say whose it is. It is
    /// kept, unidentified.
    fn unreadable(&self, off: &Path, error: io::Error) -> Error {
        let recovered = self.keep(off);
        Error::io(self.app, "Reading the displaced file", self.path, error)
            .with_recovered(&recovered, None)
            .with_path_holds(self.read_path_again().0)
    }

    /// The exchange that would have put the first save back failed. It is kept.
    fn not_put_back(&self, off: &Path, error: io::Error, hash: &str) -> Error {
        let recovered = self.keep(off);
        Error::io(self.app, "Restoring the displaced file", self.path, error)
            .with_recovered(&recovered, Some(hash))
            .with_path_holds(self.read_path_again().0)
    }

    /// An exchange of two steps was interrupted: `came_off` left the path, and
    /// before the next file went on another program put one there, which is
    /// the newest save and stays. The call is a conflict, and the path is read
    /// again for what it holds.
    ///
    /// `going_back` is a displaced save that was on its way back to the path,
    /// with its hash. It is somebody's, and is kept. `ours` says whether a
    /// hash is of a file this replace may delete, which is the version the
    /// caller read or the caller's own bytes. The file that came off is deleted
    /// only if it is one of those and a file was read at the path: with
    /// nothing there, it is the only copy of what the path held.
    ///
    /// So this is where a replace can keep two files. The error's
    /// `recoveredPath` is the one that came off the path last, and
    /// `alsoRecoveredPath` is the one that was going back.
    ///
    /// **With no file at the path, nothing landed there.** The next file did
    /// not go on and the one that came off could not be moved back, so it was
    /// this replace that left the path empty, and no other program's change.
    /// That is not a conflict. It is the failure `not_moved_back`, reported as
    /// the one to put a file back is, with the same files kept.
    fn interrupted(
        &self,
        going_back: Option<(&Path, &str)>,
        came_off: &Path,
        not_moved_back: io::Error,
        ours: &dyn Fn(&str) -> bool,
    ) -> Error {
        let (holds, found) = self.read_path_again();
        let came_off_hash = fs::read(came_off).ok().map(|bytes| content_hash(&bytes));
        let finished_with = found.is_some() && came_off_hash.as_deref().is_some_and(ours);
        let kept = if finished_with {
            discard(came_off);
            None
        } else {
            Some(self.keep(came_off))
        };
        let going_back = going_back.map(|(off, hash)| (self.keep(off), hash));
        let error = if holds == PathHolds::Missing {
            Error::io(
                self.app,
                "Restoring the displaced file",
                self.path,
                not_moved_back,
            )
        } else {
            Error::conflict(self.path, self.expected_hash, found_there(holds, &found))
        }
        .with_path_holds(holds);
        match (kept, going_back) {
            (Some(kept), Some((back, hash))) => error
                .with_recovered(&kept, came_off_hash.as_deref())
                .with_also_recovered(&back, hash),
            (Some(kept), None) => error.with_recovered(&kept, came_off_hash.as_deref()),
            (None, Some((back, hash))) => error.with_recovered(&back, Some(hash)),
            (None, None) => error,
        }
    }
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

/// No folder is flushed on Windows, which refuses to open a directory the way a
/// file is opened. The bytes themselves were synced already. The crate's notes
/// on durability say what that leaves an app with.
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
