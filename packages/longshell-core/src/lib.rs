//! The foundation of Longshell: writing files without losing anybody's work,
//! and the error every package reports.
//!
//! It is a plain Rust crate with no Tauri dependency. It holds:
//!
//! - [`atomic_write`], for a file only the app writes.
//! - [`atomic_replace`], for a file another program may also write. It replaces
//!   the version the caller read, and no other.
//! - [`writes_in_flight`], so an app does not quit in the middle of a write,
//!   and [`RestartHold`], which an app takes before it ends its process to
//!   restart: it is granted only when no save is running, and while it is
//!   held a new save is refused before it writes anything. [`begin_save`]
//!   marks several writes as one save.
//! - [`Error`], with generic codes an app converts to its own.
//! - `privileged`, the one administrator prompt, on macOS and behind the
//!   `administrator-prompt` feature. Its scripts are a closed set, and no
//!   caller hands it shell text.
//!
//! The two writes work on macOS, Linux and Windows. [`REPLACE_REFUSED_ON`] is
//! the one list of the systems where the replace refuses, before it writes
//! anything, and none of the three is on it. Windows has no exchange of two
//! paths, so the replace costs three things there that it does not elsewhere,
//! and [`atomic_replace`] says what they are.
//!
//! # One copy in a build
//!
//! [`writes_in_flight`] counts the writes of this copy of the crate. A build
//! that held two copies, because two of its dependencies asked for different
//! versions, would have two counts, and an app that asked one whether it was
//! safe to quit would not hear of a write the other was doing. So the crate
//! claims a `links` name in its `Cargo.toml`, which Cargo lets one package in
//! a build hold, and Cargo refuses such a build before it compiles anything.
//!
//! # Durability
//!
//! What is on the disk once a write has returned, if the power then fails.
//! Every system gives the first of these, and they differ in the second.
//!
//! **The bytes, on every system.** A write puts the new bytes in a temporary
//! file beside the original and has the system flush that file before any name
//! changes. So the path never holds part of a file: it holds the old version
//! whole or the new one whole, whenever the power fails.
//!
//! **The name, which is where the systems differ.** The new bytes become the
//! file by a change in the folder, and that change has to reach the disk too.
//!
//! | System | The new bytes | The change of name | After a write returned |
//! | --- | --- | --- | --- |
//! | macOS | Flushed with `F_FULLFSYNC`, which also asks the drive to empty its own cache | The folder is flushed the same way | The new version is on the disk |
//! | Linux | Flushed with `fsync` | The folder is flushed with `fsync` | The new version is on the disk, where the filesystem passes the flush on to the drive, as ext4, XFS and Btrfs do unless mounted not to |
//! | Windows | Flushed with `FlushFileBuffers`, which also asks the drive to empty its own cache | Not flushed: the package flushes no folder on Windows, which refuses to open one the way a file is opened | The old version or the new one, whole. On NTFS the change of name is in the volume's log, which the system writes shortly afterwards and replays after a failure, so a write that returned is usually on the disk and is not promised to be |
//!
//! Three things follow, and an app that needs more has to know them:
//!
//! - **On Windows a write that returned can be undone by a power failure
//!   shortly after it.** The file is then the version before it, whole.
//! - **On Windows [`atomic_replace`] changes two names, one after the other.**
//!   For the moment between them the path holds no file, and a power failure
//!   or a stopped process in that moment can leave it so. Nothing is lost: the
//!   version that was there is beside it under the temporary name the replace
//!   gave it, `.<name>.<file_tag>-<uuid>.tmp`, and so are the new bytes.
//!   Nothing puts it back, and a person has to. [`atomic_write`] changes one
//!   name and cannot end this way, and nor can either call on macOS or Linux.
//! - **A volume with no log gives less, on every system.** FAT and exFAT keep
//!   no record of a change of name under way, so after a power failure the
//!   folder is whatever the system's repair makes of it. The flush of the
//!   bytes is the same there.
//!
//! No system here protects against a drive that reports a flush it did not
//! do.
//!
//! # Operations that are not supported
//!
//! An operation that cannot be done here returns [`ErrorCode::Unsupported`],
//! which is its own code and never an ordinary I/O failure. Nothing has changed
//! when it is returned. Its context names the `operation`, the `path` where
//! there is one, and a `reason`, which is one of three ([`UnsupportedReason`]):
//!
//! - `platform`: this system has no way to do it.
//! - `volume`: this disk cannot do it.
//! - `install`: this copy of the app cannot do it.

mod error;
mod exchange;
mod files;
/// The one administrator prompt. On macOS, and only with the
/// `administrator-prompt` feature.
#[cfg(all(target_os = "macos", feature = "administrator-prompt"))]
pub mod privileged;
mod saves;

pub use error::{
    Error, ErrorCode, IoCause, PathHolds, Result, UnsupportedReason, CONDITIONAL_REPLACE,
};
pub use exchange::{
    is_unsupported, replace_is_refused_on, swap_paths, volume_declares_swap, RefusingSystem,
    REPLACE_REFUSED_ON,
};
pub use files::{
    atomic_replace, atomic_replace_with_seams, atomic_write, atomic_write_at_exit,
    clear_inside_write, clear_replace_seams, content_hash, install_inside_write,
    install_replace_seams, replace_seams_for_worker, BeforePutBack, BeforeSwap, ForcedRefusal,
    InsideExchange, InsideWrite, PutBack, ReplaceSeams, WhichExchange,
};
pub use saves::{
    begin_save, clear_hold_seams, install_hold_seams, make_last_writes, on_last_writes,
    writes_in_flight, HoldSeams, RestartHold, Save, WaitingForSaves,
};

/// What the app calls itself, which only the app can say.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AppNames {
    /// The app's name in a sentence a person reads.
    pub display: &'static str,
    /// The word that marks the app's temporary files, as in
    /// `.notes.txt.<file_tag>-<uuid>.tmp`. Keep it to characters every
    /// filesystem allows in a name.
    pub file_tag: &'static str,
}
