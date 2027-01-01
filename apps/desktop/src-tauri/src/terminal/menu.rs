//! The native menu with terminals on (LC-291a 3.6; ticket § Keyboard, Window
//! and quit; copy deck `menu.app.quitstop`, `menu.file.closewindow`).
//!
//! - **_Close Window_ loses ⌘W and gets no shortcut.** ⌘W is the terminal's
//!   close, and a reflex on Board must not take the window with it: with no
//!   item holding the key equivalent, an unanswered ⌘W beeps. The item stays,
//!   in File and in Window, and, like the red button, closing the window quits
//!   the app.
//! - **_Quit and Stop All Terminals_ (⌥⌘Q)** sits under _Quit LongClaw_. It
//!   hands the webview the request, as the window plugin's zoom items do: the
//!   webview asks first when anything is running, and the page's own ⌥⌘Q
//!   takes the press before the menu does, so the two cannot both run.
//!
//! Release builds compile this out, and their menu keeps the platform's
//! _Close Window_ ⌘W.

use tauri::menu::{IsMenuItem, Menu, MenuEvent, MenuItem, MenuItemKind};
use tauri::{AppHandle, Emitter, Manager, Runtime};

/// What the menu's _Quit and Stop All Terminals_ sends the webview.
pub const QUIT_AND_STOP_EVENT: &str = "longclaw://quit-and-stop";

const CLOSE_WINDOW_ID: &str = "close-window";
const QUIT_AND_STOP_ID: &str = "quit-and-stop";

/// The platform's _Close Window_ item, by its title.
fn is_close_window(text: &str) -> bool {
    text == "Close Window"
}

/// The app menu's _Quit_, by its title. Only the platform's items are
/// asked, so the item added under it is never taken for it.
fn is_quit(text: &str) -> bool {
    text.starts_with("Quit ")
}

fn predefined_text<R: Runtime>(item: &MenuItemKind<R>) -> Option<String> {
    item.as_predefined_menuitem()?.text().ok()
}

/// `menu` with every _Close Window_ swapped for one without a shortcut, and
/// _Quit and Stop All Terminals_ added under _Quit_.
pub fn with_terminals<R: Runtime>(app: &AppHandle<R>, menu: Menu<R>) -> tauri::Result<Menu<R>> {
    let submenus: Vec<_> = menu
        .items()?
        .into_iter()
        .filter_map(|item| item.as_submenu().cloned())
        .collect();
    for submenu in submenus {
        let items = submenu.items()?;
        for (position, item) in items.iter().enumerate() {
            let Some(text) = predefined_text(item) else {
                continue;
            };
            if is_close_window(&text) {
                let close =
                    MenuItem::with_id(app, CLOSE_WINDOW_ID, "Close Window", true, None::<&str>)?;
                submenu.remove(item_ref(item))?;
                submenu.insert(&close, position)?;
            } else if is_quit(&text) {
                let quit_and_stop = MenuItem::with_id(
                    app,
                    QUIT_AND_STOP_ID,
                    "Quit and Stop All Terminals",
                    true,
                    Some("Alt+CmdOrCtrl+Q"),
                )?;
                submenu.insert(&quit_and_stop, position + 1)?;
            }
        }
    }
    Ok(menu)
}

fn item_ref<R: Runtime>(item: &MenuItemKind<R>) -> &dyn IsMenuItem<R> {
    match item {
        MenuItemKind::MenuItem(item) => item,
        MenuItemKind::Submenu(item) => item,
        MenuItemKind::Predefined(item) => item,
        MenuItemKind::Check(item) => item,
        MenuItemKind::Icon(item) => item,
    }
}

/// Answers this module's items; other items are left to their own handlers.
pub fn on_menu_event<R: Runtime>(app: &AppHandle<R>, event: &MenuEvent) {
    match event.id().as_ref() {
        CLOSE_WINDOW_ID => {
            // The key window, as the platform's item closes, and as the red
            // button does: the last window closing quits the app. None is
            // key while the app is in the background, and nothing closes.
            // (`get_focused_window` is behind Tauri's `unstable` feature.)
            let key = app
                .webview_windows()
                .into_values()
                .find(|window| window.is_focused().unwrap_or(false));
            if let Some(window) = key {
                let _ = window.close();
            }
        }
        QUIT_AND_STOP_ID => {
            let _ = app.emit(QUIT_AND_STOP_EVENT, ());
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_platforms_close_window_and_quit_are_found_by_title() {
        assert!(is_close_window("Close Window"));
        assert!(!is_close_window("Close Terminal"));
        assert!(is_quit("Quit LongClaw"));
        assert!(!is_quit("Quitting"));
    }
}
