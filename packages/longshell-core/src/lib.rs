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
//! The replace works on macOS only so far. Elsewhere it refuses, before it
//! writes anything.

mod error;
mod exchange;
mod files;

pub use error::{Error, ErrorCode, IoCause, Result};
pub use exchange::{is_unsupported, swap_paths, volume_declares_swap};
pub use files::{
    atomic_replace, atomic_replace_with_seams, atomic_write, clear_replace_seams, content_hash,
    install_replace_seams, replace_seams_for_worker, writes_in_flight, BeforeSwap, ReplaceSeams,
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
