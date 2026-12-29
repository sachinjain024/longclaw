//! How large the window's page is drawn.
//!
//! The window names an **intent**: in, out, or back to actual size. This
//! decides what level that is, from a fixed ladder, and applies it to the
//! webview as page zoom. The window never computes a scale, so it cannot ask
//! for one the app's layout was never looked at.
//!
//! **The app stores the level.** [`Zoom::step`] answers with the level now in
//! force, and the app keeps it wherever it keeps what it remembers. What it
//! kept is handed back through [`Zoom::restore`] at the next launch, which
//! takes it only if it is a level on this build's ladder.
//!
//! **The menu items are the app's to place.** [`zoom_menu_items`] makes them
//! and sets no menu. A press of one is passed to the window as an event,
//! [`ZOOM_EVENT`], that carries the intent, so a menu item and a key pressed
//! in the page are one path from a request to a stored level.
//!
//! **Zoom is for one window in an app**, as the restore is. One level is
//! held for the app, and a step is applied to the webview that asked. In an
//! app where two windows zoom, each step moves the one level on, and the two
//! pages are drawn at different levels. A pressed menu item is sent to every
//! window, so there only one window should answer it.

use std::sync::Mutex;

use longshell_core::{Error, ErrorCode};
use serde::{Deserialize, Serialize};
use tauri::menu::{MenuEvent, MenuItem};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, Webview};

/// Every level a page can be drawn at, as a percentage, smallest first.
///
/// A fixed ladder and not a free multiplier, so every level is one a layout
/// can be checked at. 200% is the most because it is what WCAG asks a page to
/// stay usable at. Under 50% text stops being readable. The levels between
/// are the ones Safari steps through.
pub const ZOOM_LADDER: [u16; 11] = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];

/// Actual size, and the level a window opens at when nothing was stored.
pub const ZOOM_ACTUAL_SIZE: u16 = 100;

/// What the window asks for. It never names a level.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ZoomIntent {
    In,
    Out,
    Reset,
}

/// The level `intent` leads to from `level`.
///
/// At either end of the ladder a step does nothing. It does not wrap round:
/// zooming out at 50% must not jump to 200%. A `level` that is not on the
/// ladder, which [`Zoom`] never holds, steps to the nearest level in the
/// direction asked, so every input has an answer.
pub fn next_level(level: u16, intent: ZoomIntent) -> u16 {
    match intent {
        ZoomIntent::Reset => ZOOM_ACTUAL_SIZE,
        ZoomIntent::In => ZOOM_LADDER
            .iter()
            .copied()
            .find(|&rung| rung > level)
            .unwrap_or_else(|| on_the_ladder(level)),
        ZoomIntent::Out => ZOOM_LADDER
            .iter()
            .rev()
            .copied()
            .find(|&rung| rung < level)
            .unwrap_or_else(|| on_the_ladder(level)),
    }
}

/// `level` held inside the ladder's ends: the answer at either end.
fn on_the_ladder(level: u16) -> u16 {
    level.clamp(ZOOM_LADDER[0], ZOOM_LADDER[ZOOM_LADDER.len() - 1])
}

/// Whether `level` is on the ladder.
pub fn is_zoom_level(level: u16) -> bool {
    ZOOM_LADDER.contains(&level)
}

/// The scale factor a webview is given for `level`.
pub fn scale_factor(level: u16) -> f64 {
    f64::from(level) / 100.0
}

/// The level in force, for the one window the plugin looks after. There is
/// one for the app, not one for each window.
pub struct Zoom {
    level: Mutex<u16>,
}

impl Default for Zoom {
    fn default() -> Self {
        Self {
            level: Mutex::new(ZOOM_ACTUAL_SIZE),
        }
    }
}

impl Zoom {
    /// Moves one step and applies it, answering with the level now in force.
    ///
    /// The lock is held across `apply`, and the level is recorded only once
    /// `apply` has succeeded. Commands are served from a pool, so two steps
    /// can be in flight at once, and a level recorded before the webview took
    /// it would leave this answering with a size the page is not drawn at.
    pub fn step<E>(
        &self,
        intent: ZoomIntent,
        apply: impl FnOnce(f64) -> Result<(), E>,
    ) -> Result<u16, E> {
        let mut held = self.held();
        let next = next_level(*held, intent);
        if next != *held {
            apply(scale_factor(next))?;
            *held = next;
        }
        Ok(next)
    }

    /// Puts back a level the app stored, if it is on the ladder.
    ///
    /// `None` is the answer for a level that is not: a file edited by hand,
    /// or one written by a build with another ladder. Nothing is applied for
    /// it, and the app should drop the value.
    pub fn restore<E>(
        &self,
        level: u16,
        apply: impl FnOnce(f64) -> Result<(), E>,
    ) -> Result<Option<u16>, E> {
        if !is_zoom_level(level) {
            return Ok(None);
        }
        let mut held = self.held();
        apply(scale_factor(level))?;
        *held = level;
        Ok(Some(level))
    }

    /// The level the page is drawn at.
    pub fn level(&self) -> u16 {
        *self.held()
    }

    /// The level is a plain number, so one left by a thread that panicked is
    /// still a level.
    fn held(&self) -> std::sync::MutexGuard<'_, u16> {
        self.level
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// One step of zoom for the webview that asked: in, out, or back to actual
/// size. Answers with the level now in force, for the app to store.
#[tauri::command]
pub(crate) fn zoom<R: Runtime>(
    intent: ZoomIntent,
    webview: Webview<R>,
    zoom: State<'_, Zoom>,
) -> longshell_core::Result<u16> {
    zoom.step(intent, |scale| webview.set_zoom(scale))
        .map_err(zoom_failed)
}

/// Puts back the level the app stored, for the webview that asked.
///
/// `None` is a level that is not on the ladder: nothing is applied.
#[tauri::command]
pub(crate) fn restore_zoom<R: Runtime>(
    level: u16,
    webview: Webview<R>,
    zoom: State<'_, Zoom>,
) -> longshell_core::Result<Option<u16>> {
    zoom.restore(level, |scale| webview.set_zoom(scale))
        .map_err(zoom_failed)
}

fn zoom_failed(error: tauri::Error) -> Error {
    Error::new(
        ErrorCode::Io,
        format!("The window could not be zoomed: {error}"),
        true,
    )
}

/// The event a pressed zoom menu item sends every window. Its payload is the
/// [`ZoomIntent`], as `"in"`, `"out"` or `"reset"`.
///
/// The menu zooms nothing itself. The window answers the event by calling the
/// `zoom` command, as it does for a key, and stores the level that comes back.
pub const ZOOM_EVENT: &str = "longshell-window://zoom";

/// The id of the menu item that zooms in.
pub const ZOOM_IN_ID: &str = "longshell-window-zoom-in";
/// The id of the menu item that zooms out.
pub const ZOOM_OUT_ID: &str = "longshell-window-zoom-out";
/// The id of the menu item that goes back to actual size.
pub const ACTUAL_SIZE_ID: &str = "longshell-window-actual-size";

/// The three zoom menu items, for the app to put in its own menu.
pub struct ZoomMenuItems<R: Runtime> {
    pub actual_size: MenuItem<R>,
    pub zoom_in: MenuItem<R>,
    pub zoom_out: MenuItem<R>,
}

/// Makes the zoom menu items: `Actual Size`, `Zoom In` and `Zoom Out`, in
/// English. It sets no menu. The app puts the items where it wants them, and
/// passes its menu events to [`on_menu_event`].
///
/// Each item shows a key: `0`, `=` and `-`, with Command on macOS and Control
/// elsewhere. `=` and not `+`, because `+` needs Shift on a US keyboard. The
/// keys are shown and not relied on. A webview can take a key before the menu
/// sees it, so an app that wants the keys to work in every case also handles
/// them in its page, and calls the `zoom` command from there.
pub fn zoom_menu_items<R: Runtime, M: Manager<R>>(app: &M) -> tauri::Result<ZoomMenuItems<R>> {
    Ok(ZoomMenuItems {
        actual_size: MenuItem::with_id(
            app,
            ACTUAL_SIZE_ID,
            "Actual Size",
            true,
            Some("CmdOrCtrl+0"),
        )?,
        zoom_in: MenuItem::with_id(app, ZOOM_IN_ID, "Zoom In", true, Some("CmdOrCtrl+="))?,
        zoom_out: MenuItem::with_id(app, ZOOM_OUT_ID, "Zoom Out", true, Some("CmdOrCtrl+-"))?,
    })
}

/// The intent a menu item stands for, or `None` for an item that is not one
/// of the three.
pub fn menu_intent(id: &str) -> Option<ZoomIntent> {
    match id {
        ZOOM_IN_ID => Some(ZoomIntent::In),
        ZOOM_OUT_ID => Some(ZoomIntent::Out),
        ACTUAL_SIZE_ID => Some(ZoomIntent::Reset),
        _ => None,
    }
}

/// Passes a pressed zoom menu item on to the window as [`ZOOM_EVENT`]. Call
/// it from the app's own menu event handler. It answers whether the item was
/// one of the three, and does nothing for any other.
///
/// The event goes to every window the app has. Zoom is for one window, so
/// one window should listen for it.
pub fn on_menu_event<R: Runtime>(app: &AppHandle<R>, event: &MenuEvent) -> bool {
    match menu_intent(event.id().as_ref()) {
        Some(intent) => {
            // A window that is not listening has nothing to zoom.
            let _ = app.emit(ZOOM_EVENT, intent);
            true
        }
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::convert::Infallible;

    use super::*;

    /// A stand-in for the webview: records every scale it is handed.
    fn recording(log: &RefCell<Vec<f64>>) -> impl FnOnce(f64) -> Result<(), Infallible> + '_ {
        move |scale| {
            log.borrow_mut().push(scale);
            Ok(())
        }
    }

    #[test]
    fn the_ladder_runs_from_half_to_double_through_actual_size() {
        assert_eq!(ZOOM_LADDER.first(), Some(&50));
        assert_eq!(ZOOM_LADDER.last(), Some(&200));
        assert!(ZOOM_LADDER.contains(&ZOOM_ACTUAL_SIZE));
        assert!(ZOOM_LADDER.windows(2).all(|pair| pair[0] < pair[1]));
    }

    #[test]
    fn in_and_out_move_one_rung() {
        assert_eq!(next_level(100, ZoomIntent::In), 110);
        assert_eq!(next_level(100, ZoomIntent::Out), 90);
        assert_eq!(next_level(150, ZoomIntent::In), 175);
        assert_eq!(next_level(67, ZoomIntent::Out), 50);
    }

    /// The ends are walls, not a loop.
    #[test]
    fn a_step_past_either_end_does_nothing() {
        assert_eq!(next_level(200, ZoomIntent::In), 200);
        assert_eq!(next_level(50, ZoomIntent::Out), 50);
    }

    #[test]
    fn reset_is_actual_size_from_anywhere() {
        for rung in ZOOM_LADDER {
            assert_eq!(next_level(rung, ZoomIntent::Reset), 100);
        }
    }

    #[test]
    fn a_level_between_rungs_steps_to_the_next_rung_in_that_direction() {
        assert_eq!(next_level(105, ZoomIntent::In), 110);
        assert_eq!(next_level(105, ZoomIntent::Out), 100);
        assert_eq!(next_level(900, ZoomIntent::In), 200);
        assert_eq!(next_level(10, ZoomIntent::Out), 50);
    }

    #[test]
    fn the_intent_is_read_as_the_window_spells_it() {
        let intent: ZoomIntent = serde_json::from_str("\"in\"").unwrap();
        assert_eq!(intent, ZoomIntent::In);
        let intent: ZoomIntent = serde_json::from_str("\"reset\"").unwrap();
        assert_eq!(intent, ZoomIntent::Reset);
        assert!(serde_json::from_str::<ZoomIntent>("\"1.5\"").is_err());
    }

    /// The event carries what the window sends the `zoom` command for a key,
    /// so a menu item and a key are one request.
    #[test]
    fn a_menu_item_names_the_intent_its_key_would() {
        assert_eq!(menu_intent(ZOOM_IN_ID), Some(ZoomIntent::In));
        assert_eq!(menu_intent(ZOOM_OUT_ID), Some(ZoomIntent::Out));
        assert_eq!(menu_intent(ACTUAL_SIZE_ID), Some(ZoomIntent::Reset));
        assert_eq!(menu_intent("fullscreen"), None);
        assert_eq!(serde_json::to_string(&ZoomIntent::In).unwrap(), "\"in\"");
    }

    /// An app's menu holds items of its own, and an id shared with one of
    /// them would zoom when that item is pressed.
    #[test]
    fn the_menu_items_ids_carry_the_plugins_name() {
        for id in [ZOOM_IN_ID, ZOOM_OUT_ID, ACTUAL_SIZE_ID] {
            assert!(id.starts_with("longshell-window-"), "{id}");
        }
    }

    #[test]
    fn a_step_applies_the_scale_and_records_the_level() {
        let zoom = Zoom::default();
        let log = RefCell::new(Vec::new());

        let level = zoom.step(ZoomIntent::In, recording(&log)).unwrap();

        assert_eq!(level, 110);
        assert_eq!(zoom.level(), 110);
        assert_eq!(*log.borrow(), vec![1.1]);
    }

    /// A step at the end of the ladder answers with the level and touches
    /// nothing.
    #[test]
    fn a_step_that_goes_nowhere_applies_nothing() {
        let zoom = Zoom::default();
        let log = RefCell::new(Vec::new());

        let level = zoom.step(ZoomIntent::Reset, recording(&log)).unwrap();

        assert_eq!(level, 100);
        assert!(log.borrow().is_empty());
    }

    /// The level held is the level the page is drawn at, so a refused apply
    /// leaves it where it was.
    #[test]
    fn a_step_the_webview_refuses_is_not_recorded() {
        let zoom = Zoom::default();

        let result = zoom.step(ZoomIntent::In, |_| Err("no webview"));

        assert_eq!(result, Err("no webview"));
        assert_eq!(zoom.level(), 100);
    }

    #[test]
    fn a_stored_rung_is_restored_and_applied() {
        let zoom = Zoom::default();
        let log = RefCell::new(Vec::new());

        let restored = zoom.restore(150, recording(&log)).unwrap();

        assert_eq!(restored, Some(150));
        assert_eq!(zoom.level(), 150);
        assert_eq!(*log.borrow(), vec![1.5]);
        assert_eq!(
            zoom.step(ZoomIntent::In, |_| Ok::<_, Infallible>(())),
            Ok(175)
        );
    }

    /// A level that is not on the ladder is refused whole: not rounded to a
    /// rung, and not applied.
    #[test]
    fn a_stored_level_that_is_not_a_rung_is_refused() {
        let zoom = Zoom::default();
        let log = RefCell::new(Vec::new());

        for level in [0, 33, 105, 300] {
            let restored = zoom.restore(level, recording(&log)).unwrap();
            assert_eq!(restored, None);
        }

        assert_eq!(zoom.level(), 100);
        assert!(log.borrow().is_empty());
    }

    /// What the window is sent when the webview will not zoom: the
    /// foundation's error, which says it may be tried again.
    #[test]
    fn a_webview_that_will_not_zoom_is_reported_in_words() {
        let error = zoom_failed(tauri::Error::WebviewNotFound);

        assert_eq!(error.code, ErrorCode::Io);
        assert!(error.recoverable);
        assert!(
            error.message.starts_with("The window could not be zoomed"),
            "{}",
            error.message
        );
    }
}
