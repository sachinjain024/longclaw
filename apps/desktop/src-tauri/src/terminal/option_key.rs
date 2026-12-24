//! What Settings → Terminal → _Option as Alt_ does on _Auto_ (LC-309v 6).
//!
//! ⌥ types characters on a Mac: `é`, `©`, and on many layouts `[`, `@` and
//! `|`, which have no other key. A US layout needs none of those to type
//! code, so there _Auto_ hands ⌥ to the shell as Alt. WebKit cannot name the
//! keyboard layout, so it is read here, and macOS says when it changes.
//! The webview is told only the answer, never the layout.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Emitter, Manager, State};

use crate::platform::macos;

/// Sent with the new answer when a layout change changes it.
pub const EVENT_NAME: &str = "longclaw://option-is-alt";

/// The input sources that type everything a shell needs without ⌥.
const ALT_INPUT_SOURCES: [&str; 2] = ["com.apple.keylayout.US", "com.apple.keylayout.ABC"];

/// Whether ⌥ is Alt under this input source. One that is not listed, or that
/// macOS would not name, keeps its characters: losing those is worse than
/// losing ⌥B, and _On_ is one press away.
fn option_is_alt(input_source: Option<&str>) -> bool {
    input_source.is_some_and(|id| ALT_INPUT_SOURCES.contains(&id))
}

/// The answer for the input source in force.
#[derive(Default)]
pub struct OptionIsAlt(AtomicBool);

impl OptionIsAlt {
    /// Adopts an input source. The new answer, when it is a different one.
    fn adopt(&self, input_source: Option<&str>) -> Option<bool> {
        let next = option_is_alt(input_source);
        (self.0.swap(next, Ordering::Relaxed) != next).then_some(next)
    }
}

/// Reads the input source now and again whenever macOS says it changed. Call
/// it on the main thread, the only one macOS answers on.
pub fn follow(app: &AppHandle) {
    let state = OptionIsAlt::default();
    state.adopt(macos::input_source().as_deref());
    app.manage(state);
    let handle = app.clone();
    macos::observe_input_source(move || {
        let state = handle.state::<OptionIsAlt>();
        if let Some(is_alt) = state.adopt(macos::input_source().as_deref()) {
            let _ = handle.emit(EVENT_NAME, is_alt);
        }
    });
}

#[tauri::command]
pub fn terminal_option_is_alt(state: State<'_, OptionIsAlt>) -> bool {
    state.0.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_us_layout_makes_option_alt() {
        assert!(option_is_alt(Some("com.apple.keylayout.US")));
        assert!(option_is_alt(Some("com.apple.keylayout.ABC")));
        for other in [
            // Close to US, but typed with ⌥ on purpose.
            "com.apple.keylayout.USExtended",
            "com.apple.keylayout.USInternational-PC",
            "com.apple.keylayout.British",
            "com.apple.keylayout.German",
            "com.apple.keylayout.French",
            "com.apple.keylayout.Dvorak",
            "com.apple.inputmethod.Kotoeri.RomajiTyping.Japanese",
            "org.example.keylayout.US",
            "",
        ] {
            assert!(!option_is_alt(Some(other)), "{other}");
        }
    }

    #[test]
    fn an_input_source_macos_will_not_name_types_characters() {
        assert!(!option_is_alt(None));
        // macOS answers on the main thread only, and a test is not on it.
        assert_eq!(macos::input_source(), None);
    }

    #[test]
    fn a_layout_change_is_reported_once_and_only_when_the_answer_changes() {
        let state = OptionIsAlt::default();
        assert_eq!(state.adopt(Some("com.apple.keylayout.German")), None);
        assert_eq!(state.adopt(Some("com.apple.keylayout.ABC")), Some(true));
        assert_eq!(state.adopt(Some("com.apple.keylayout.US")), None);
        assert_eq!(state.adopt(None), Some(false));
        assert_eq!(state.adopt(Some("com.apple.keylayout.French")), None);
    }
}
