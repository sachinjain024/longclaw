pub mod command_line;

use std::path::PathBuf;

/// The most files one drop or paste may name.
pub const MAX_PATHS: usize = 100;
/// The largest image taken off the clipboard: an uncompressed 5K screenshot
/// is about 60 MB.
pub const MAX_IMAGE_SOURCE_BYTES: usize = 200_000_000;

/// A file whose path macOS would not give: its name is not UTF-8, or it was
/// deleted since it was copied.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct UnreadablePath;

/// The files of a drop or a copy, one past [`MAX_PATHS`] at most.
pub type FilePaths = Result<Vec<PathBuf>, UnreadablePath>;

/// The clipboard, as a paste that carries no text of its own sees it (LC-309v 8).
#[derive(Debug, PartialEq)]
pub enum Clipboard {
    Files(FilePaths),
    Image(ClipboardImage),
    /// An image past [`MAX_IMAGE_SOURCE_BYTES`].
    TooLarge,
    /// Text, or nothing a pane can use.
    Nothing,
}

/// An image's bytes as they were on the clipboard.
#[derive(Debug, PartialEq)]
pub struct ClipboardImage(pub Vec<u8>);

#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(target_os = "macos")]
pub mod pasteboard;

/// v0 ships macOS only: elsewhere a pane is told nothing.
#[cfg(not(target_os = "macos"))]
pub mod pasteboard {
    use super::{Clipboard, ClipboardImage};

    pub fn read_clipboard() -> Clipboard {
        Clipboard::Nothing
    }

    pub fn write_text(_text: &str) -> bool {
        false
    }

    pub fn png(_image: ClipboardImage) -> Option<Vec<u8>> {
        None
    }
}

#[cfg(not(target_os = "macos"))]
pub mod macos {
    use std::path::Path;
    use std::sync::Arc;

    pub struct WakeObserver;

    pub fn observe_wake(_callback: Arc<dyn Fn() + Send + Sync + 'static>) -> WakeObserver {
        WakeObserver
    }

    pub fn input_source() -> Option<String> {
        None
    }

    pub fn observe_input_source(_callback: impl Fn() + 'static) {}

    /// v0 ships macOS only, so there is no second implementation to keep honest:
    /// off the shipped platform this reports that nothing was opened rather than
    /// claiming a window the human will never see.
    pub fn open_in_default_app(_path: &Path) -> bool {
        false
    }

    /// The same, for showing an attachment in Finder.
    pub fn reveal_in_finder(_path: &Path) -> bool {
        false
    }

    /// The same, for the one URL the update path can offer.
    pub fn open_web_url(_url: &str) -> bool {
        false
    }

    pub struct Editor {
        pub scheme: &'static str,
    }

    pub fn editor_for(_file: &Path) -> Option<Editor> {
        None
    }

    pub fn open_in_editor(_editor: &Editor, _file: &Path, _url: Option<&str>) -> bool {
        false
    }

    pub fn volumes_elsewhere() -> Option<Vec<std::path::PathBuf>> {
        None
    }

    pub fn is_not_downloaded(_metadata: &std::fs::Metadata) -> bool {
        false
    }

    /// Off macOS there is no bundle this build knows how to replace, so the
    /// update path reports itself unavailable rather than claiming one.
    pub fn running_from_bundle() -> bool {
        false
    }
}
