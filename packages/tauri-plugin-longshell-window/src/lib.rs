//! Brings a window back where it was left: its size, its place, the display
//! it was on, and whether it was maximized.
//!
//! The window is built at its saved frame before it is shown, so nothing
//! jumps. Where it is goes into `window-state.json`, in the folder the app
//! names, as it moves.
//!
//! # Use
//!
//! Mark the window `"create": false` in `tauri.conf.json`, register the
//! plugin, and open the window from `setup`:
//!
//! ```ignore
//! tauri::Builder::default()
//!     .plugin(tauri_plugin_longshell_window::Builder::new(APP).build())
//!     .setup(|app| {
//!         let folder = app.path().app_data_dir()?;
//!         tauri_plugin_longshell_window::open(app, "main", &folder)?;
//!         Ok(())
//!     })
//! ```
//!
//! # What comes back
//!
//! - **A saved frame** comes back on the display it was saved on, moved and
//!   shrunk if need be so that all of it is inside that display's usable area.
//! - **A display that is gone:** the window opens on the main display as a
//!   first launch does, at the size in `tauri.conf.json`, centred.
//! - **A maximized window** comes back maximized, and returns to the frame it
//!   had before when it is un-maximized. A window left in full screen comes
//!   back maximized.
//! - **A system that does not let an app place its window**, as Wayland does
//!   not: the size is restored and the system chooses the place. This is not
//!   an error. [`Restored::position`] is `false`.
//!
//! [`open`] returns a [`Restored`], which says what was given back, and the
//! window can read the same thing with the `restored` command.
//!
//! # Permissions
//!
//! `longshell-window:allow-restored` lets a window call `restored`. The
//! default set holds it and nothing else.

mod launch;
mod record;
mod state;

use std::sync::Arc;

use longshell_core::AppNames;
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, RunEvent, Runtime, WindowEvent};

pub use launch::{open, Placing, Shown};
pub use state::{
    display_from_physical, launch_frame, record_for, Display, Frame, Launch, Observed, Recorder,
    Restored, Rules, Saved, SavedDisplay, Size, WindowRecord, WindowStateStore, DEBOUNCE,
    FIRST_LAUNCH_TITLE_BAR, MOST_BORDER_OUTSIDE, RECORD_VERSION,
};

/// What the launch restored, or nothing if no window has been opened yet.
#[tauri::command]
fn restored<R: Runtime>(app: AppHandle<R>) -> Option<Restored> {
    app.try_state::<Restored>()
        .map(|restored| restored.inner().clone())
}

/// Builds the plugin.
pub struct Builder {
    settings: launch::Settings,
}

impl Builder {
    /// `names` is what the app calls itself, in a message and in the name of
    /// a temporary file.
    pub fn new(names: AppNames) -> Self {
        Self {
            settings: launch::Settings {
                names,
                first_launch_maximized: false,
                placing: Placing::default(),
                on_shown: None,
            },
        }
    }

    /// Whether the window opens maximized when nothing was saved, or when the
    /// display it was saved on is gone. It does not unless the app says so.
    pub fn first_launch_maximized(mut self, maximized: bool) -> Self {
        self.settings.first_launch_maximized = maximized;
        self
    }

    /// Whether the system lets an app place its window. Leave it alone
    /// outside a test.
    pub fn placing(mut self, placing: Placing) -> Self {
        self.settings.placing = placing;
        self
    }

    /// Called once, when the window is shown, with where it was at that
    /// moment beside where it was meant to be.
    pub fn on_shown(mut self, on_shown: impl Fn(&Shown) + Send + Sync + 'static) -> Self {
        self.settings.on_shown = Some(Box::new(on_shown));
        self
    }

    pub fn build<R: Runtime>(self) -> TauriPlugin<R> {
        let settings = Arc::new(self.settings);
        tauri::plugin::Builder::new("longshell-window")
            .invoke_handler(tauri::generate_handler![restored])
            .setup(move |app, _api| {
                app.manage(settings);
                Ok(())
            })
            .on_event(|app, event| match event {
                RunEvent::WindowEvent {
                    label,
                    event: WindowEvent::Moved(_) | WindowEvent::Resized(_),
                    ..
                } => record::on_moved_or_resized(app, label),
                // The one event every way of quitting passes through.
                RunEvent::Exit => record::on_exit(app),
                _ => {}
            })
            .build()
    }
}
