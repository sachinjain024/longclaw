//! Text a program in a terminal copies (LC-309v 9).
//!
//! `terminalClipboard.ts` decides what counts as a copy, and when. This only
//! writes it, since WebKit lets the page do so only during a click or a key
//! press.

use crate::platform::pasteboard;

/// The most text one copy may be: what the pane's limit of 1.4 million base64
/// characters decodes to.
const MAX_BYTES: usize = 1_050_000;

/// Puts `text` on the clipboard. A plain command, so on the main thread. The
/// program that copied it is told nothing, so a failure is only logged.
#[tauri::command]
pub fn terminal_copy(text: String) {
    copy(&text, pasteboard::write_text);
}

fn copy(text: &str, write: impl FnOnce(&str) -> bool) {
    if text.is_empty() || text.len() > MAX_BYTES {
        return;
    }
    if !write(text) {
        eprintln!("longclaw: macOS did not take the text a terminal copied");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_copy_is_written_up_to_the_limit_and_nothing_clears_the_clipboard() {
        for (text, written) in [
            ("a".to_owned(), true),
            ("a".repeat(MAX_BYTES), true),
            ("a".repeat(MAX_BYTES + 1), false),
            (String::new(), false),
        ] {
            let mut wrote = false;
            copy(&text, |sent| {
                wrote = sent == text;
                true
            });
            assert_eq!(wrote, written, "{} bytes", text.len());
        }
    }
}
