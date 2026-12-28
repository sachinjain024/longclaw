//! The foundation of Longshell: writing files without losing anybody's work,
//! and the error every package reports.
//!
//! It is a plain Rust crate with no Tauri dependency. It holds:
//!
//! - [`atomic_write`], for a file only the app writes.
//! - [`atomic_replace`], for a file another program may also write. It replaces
//!   the version the caller read, and no other.
//! - [`writes_in_flight`], so an app does not quit in the middle of a write.
//! - [`Error`], with generic codes an app converts to its own.
//!
//! The replace works on macOS and Linux so far. [`REPLACE_REFUSED_ON`] is the
//! one list of the systems where it refuses, before it writes anything.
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

pub use error::{
    Error, ErrorCode, IoCause, PathHolds, Result, UnsupportedReason, CONDITIONAL_REPLACE,
};
pub use exchange::{
    is_unsupported, replace_is_refused_on, swap_paths, volume_declares_swap, RefusalStanding,
    RefusingSystem, REPLACE_REFUSED_ON,
};
pub use files::{
    atomic_replace, atomic_replace_with_seams, atomic_write, clear_replace_seams, content_hash,
    install_replace_seams, replace_seams_for_worker, writes_in_flight, BeforePutBack, BeforeSwap,
    ForcedRefusal, PutBack, ReplaceSeams,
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
