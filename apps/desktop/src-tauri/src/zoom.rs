//! Where zoom sits in LongClaw (LC-258c).
//!
//! The ladder of levels, the step and the three menu items are the window
//! plugin's (`tauri-plugin-longshell-window`, LC-319p 1.2c): the webview
//! names an intent, the plugin decides the level and applies it to the
//! webview as page zoom, and answers with the level. The webview calls it
//! through `@longshell/window`, whose tests and the plugin's hold the two
//! halves to one contract. What is left here is LongClaw's own: where the
//! items go in its menu.
//!
//! **The level is remembered by the frontend, not here and not by the
//! plugin.** It is a device preference, and that document is the webview's
//! (`preferences.rs`, ADR 0012). What comes back across a relaunch is handed
//! to the plugin's `restore_zoom`, which accepts it only if it is a rung of
//! this build's ladder.

use tauri::menu::{Menu, PredefinedMenuItem};
use tauri::{AppHandle, Runtime};
use tauri_plugin_longshell_window::zoom_menu_items;

/// The platform's default menu, with `Actual Size`, `Zoom In` and `Zoom Out`
/// at the top of its View menu — where a Mac user looks first, and how someone
/// finds out the chords exist.
///
/// The items are the plugin's, and so are their accelerators, which are shown,
/// not relied on. WebKit offers a key equivalent to the page before the menu,
/// and the page's handler takes the press (`zoom.ts`), so a chord reaches the
/// menu only when nothing in the page answered it — and then the menu sends
/// the same intent the page would have, as the plugin's event.
///
/// Tauri's default menu has a View submenu only on macOS, and this is only
/// installed there; elsewhere the menu comes back unchanged.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn menu_with_zoom<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    let view = menu.items()?.into_iter().find_map(|item| {
        let submenu = item.as_submenu()?;
        (submenu.text().ok()? == "View").then(|| submenu.clone())
    });
    if let Some(view) = view {
        let zoom = zoom_menu_items(app)?;
        view.prepend_items(&[
            &zoom.actual_size,
            &zoom.zoom_in,
            &zoom.zoom_out,
            &PredefinedMenuItem::separator(app)?,
        ])?;
    }
    Ok(menu)
}
