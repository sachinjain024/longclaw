//! The way from LongClaw to the administrator prompt (ADR 0018, as amended for
//! LC-319p).
//!
//! The prompt itself is Longshell's: `longshell_core::privileged` owns the
//! scripts, their quoting and the AppleScript that raises macOS's password
//! sheet, and the release audit holds the AppleScript crate to that one file.
//! What the foundation cannot know is how to reach this app's main thread,
//! which the sheet insists on, because it does not depend on Tauri. That hop
//! is here, once, so the bundle replacement and the command install are handed
//! the same prompt and neither builds its own.

use longshell_core::privileged::MainThreadPrompt;
use tauri::AppHandle;

/// The real prompt: macOS's password sheet, raised on `app`'s main thread.
///
/// Running a script through it blocks the calling thread until a person
/// answers, so it must not be used *from* the main thread — that is the thread
/// the sheet needs.
pub fn prompt(app: AppHandle) -> MainThreadPrompt {
    MainThreadPrompt::new(move |job| {
        app.run_on_main_thread(job)
            .map_err(|error| error.to_string())
    })
}
