//! Where zoom sits in LongClaw (LC-258c).
//!
//! The ladder of levels, the step and the three menu items are the window
//! plugin's (`tauri-plugin-longshell-window`, LC-319p 1.2c): the webview
//! names an intent, the plugin decides the level and applies it to the
//! webview as page zoom, and answers with the level. What is left here is
//! LongClaw's own: where the items go in its menu.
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

/// The two halves of zoom are in two languages, and nothing compiles them
/// together: the webview spells the plugin's commands, its event and actual
/// size by hand. These read the webview's source for the plugin's own values.
#[cfg(test)]
mod tests {
    use tauri_plugin_longshell_window::{ZOOM_ACTUAL_SIZE, ZOOM_EVENT, ZOOM_LADDER};

    const API: &str = include_str!("../../src/api.ts");
    const DEVICE_PREFERENCES: &str = include_str!("../../src/devicePreferences.ts");
    const ZOOM_TESTS: &str = include_str!("../../src/zoom.test.ts");
    const CAPABILITY: &str = include_str!("../capabilities/main.json");

    #[test]
    fn the_webview_calls_the_plugins_two_commands_by_name() {
        assert!(API.contains(r#"invoke("plugin:longshell-window|zoom", { intent })"#));
        assert!(API.contains(r#"invoke("plugin:longshell-window|restore_zoom", { level })"#));
        // The commands LongClaw had of its own are gone from both halves.
        assert!(!API.contains(r#""zoom_app""#));
        assert!(!API.contains(r#""restore_zoom""#));
    }

    /// Each by name, never the plugin's default set, which could grow.
    #[test]
    fn the_webview_is_granted_those_two_commands_and_no_other_of_the_plugin() {
        let capability: serde_json::Value = serde_json::from_str(CAPABILITY).unwrap();
        let mut of_the_plugin: Vec<&str> = capability["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|permission| permission.as_str())
            .filter(|permission| permission.starts_with("longshell-window:"))
            .collect();
        of_the_plugin.sort_unstable();

        assert_eq!(
            of_the_plugin,
            [
                "longshell-window:allow-restore-zoom",
                "longshell-window:allow-zoom"
            ]
        );
    }

    #[test]
    fn the_webview_listens_for_the_event_the_menu_items_send() {
        assert!(
            API.contains(&format!(r#"const ZOOM_EVENT_NAME = "{ZOOM_EVENT}";"#)),
            "api.ts does not name {ZOOM_EVENT}"
        );
    }

    /// A level of actual size is not written to the device preferences, so
    /// the webview's idea of it has to be the plugin's.
    #[test]
    fn actual_size_is_the_same_level_in_the_device_preferences() {
        assert!(
            DEVICE_PREFERENCES.contains(&format!("const ZOOM_ACTUAL_SIZE = {ZOOM_ACTUAL_SIZE};"))
        );
    }

    /// The frontend's zoom tests walk a ladder of their own, and it is this
    /// build's.
    #[test]
    fn the_frontend_tests_walk_the_plugins_ladder() {
        let ladder = ZOOM_LADDER.map(|rung| rung.to_string()).join(", ");

        assert!(
            ZOOM_TESTS.contains(&format!("const LADDER = [{ladder}];")),
            "zoom.test.ts does not walk [{ladder}]"
        );
    }
}
