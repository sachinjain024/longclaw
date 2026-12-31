//! Brings a window back where it was left: its size, its place, the display
//! it was on, and whether it was maximized. It also zooms the window's page.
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
//! # Zoom
//!
//! The window asks to zoom in, out or back to actual size with the `zoom`
//! command, and the plugin moves one level along a fixed ladder,
//! [`ZOOM_LADDER`], from 50% to 200%. The command answers with the level now
//! in force.
//!
//! **Zoom is for one window in an app**, as the restore is. One level is
//! held for the app, and a pressed menu item is sent to every window, so two
//! windows that both zoom would not stay at one level.
//!
//! **The app stores the level**, wherever it keeps what it remembers, and
//! hands it back at the next launch with the `restore_zoom` command. A level
//! that is not on the ladder is not applied, and the answer is `null`.
//!
//! [`zoom_menu_items`] makes `Actual Size`, `Zoom In` and `Zoom Out` for the
//! app to put in its own menu. The plugin never sets a menu. The app passes
//! its menu events to [`on_menu_event`], which sends the window
//! [`ZOOM_EVENT`] with `"in"`, `"out"` or `"reset"`, and the window calls
//! `zoom` with it:
//!
//! ```ignore
//! let zoom = tauri_plugin_longshell_window::zoom_menu_items(app.handle())?;
//! let view = Submenu::with_items(
//!     app.handle(),
//!     "View",
//!     true,
//!     &[&zoom.actual_size, &zoom.zoom_in, &zoom.zoom_out],
//! )?;
//! // ... add `view` to the app's menu, and in the builder:
//! // .on_menu_event(|app, event| {
//! //     tauri_plugin_longshell_window::on_menu_event(app, &event);
//! // })
//! ```
//!
//! # Permissions
//!
//! One for each command, and a window can call only the ones it is granted:
//!
//! - `longshell-window:allow-restored` for `restored`,
//! - `longshell-window:allow-zoom` for `zoom`,
//! - `longshell-window:allow-restore-zoom` for `restore_zoom`.
//!
//! The default set holds all three. To hear [`ZOOM_EVENT`] a window also
//! needs Tauri's own `core:event:allow-listen`.

mod launch;
mod record;
mod state;
mod zoom;

use std::sync::Arc;

use longshell_core::AppNames;
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, RunEvent, Runtime, WindowEvent};

pub use launch::{open, Placing, Shown};
pub use state::{
    content_as_asked, content_to_fit, display_from_physical, launch_frame, record_for, Display,
    Frame, Launch, Observed, Recorder, Restored, Rules, Saved, SavedDisplay, Size, WindowRecord,
    WindowStateStore, DEBOUNCE, FIRST_LAUNCH_TITLE_BAR, MOST_BORDER_OUTSIDE, RECORD_VERSION,
};
pub use zoom::{
    is_zoom_level, menu_intent, next_level, on_menu_event, scale_factor, zoom_menu_items, Zoom,
    ZoomIntent, ZoomMenuItems, ACTUAL_SIZE_ID, ZOOM_ACTUAL_SIZE, ZOOM_EVENT, ZOOM_IN_ID,
    ZOOM_LADDER, ZOOM_OUT_ID,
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
                saves_only_at_exit: false,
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

    /// Whether the window's place is saved only as the app exits, and not
    /// also as it moves. A test uses it to know which of the two saved it.
    /// Leave it alone outside a test: an app that is killed would forget.
    pub fn saves_only_at_exit(mut self, only_at_exit: bool) -> Self {
        self.settings.saves_only_at_exit = only_at_exit;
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
            .invoke_handler(tauri::generate_handler![
                restored,
                zoom::zoom,
                zoom::restore_zoom
            ])
            .setup(move |app, _api| {
                app.manage(settings);
                app.manage(Zoom::default());
                // An update on Windows ends the app with no exit event.
                let exiting = app.clone();
                longshell_core::on_last_writes(move || record::on_exit(&exiting));
                Ok(())
            })
            .on_event(|app, event| match event {
                RunEvent::WindowEvent {
                    label,
                    event: WindowEvent::Moved(_) | WindowEvent::Resized(_),
                    ..
                } => record::on_moved_or_resized(app, label),
                // Every way of quitting passes through this event, except an
                // update on Windows, which makes the last writes instead.
                RunEvent::Exit => record::on_exit(app),
                _ => {}
            })
            .build()
    }
}
