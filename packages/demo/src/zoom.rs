//! The zoom level the demo stores, and its place in the menu.
//!
//! The window plugin decides the level and draws the page at it. Storing the
//! level is the app's job, and the demo keeps it in a file beside the note.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use longshell_core::{atomic_write, Error, Result};
use tauri::menu::{Menu, MenuItemKind, Submenu};
use tauri::{AppHandle, Runtime};
use tauri_plugin_longshell_window::zoom_menu_items;

use crate::note::APP;

const READING: &str = "Reading the zoom level";
const SAVING: &str = "Saving the zoom level";

/// The stored level, and the file that holds it.
pub struct StoredZoom {
    path: PathBuf,
}

impl StoredZoom {
    /// The level kept in `folder`. Nothing is read or written yet.
    pub fn in_folder(folder: &Path) -> Self {
        Self {
            path: folder.join("zoom.txt"),
        }
    }

    /// The stored level, as a percentage, or nothing if none was stored or
    /// the file does not hold a number. The plugin decides whether a number
    /// is a level.
    pub fn read(&self) -> Result<Option<u16>> {
        match fs::read_to_string(&self.path) {
            Ok(text) => Ok(text.trim().parse().ok()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(Error::io(&APP, READING, &self.path, error)),
        }
    }

    /// Stores `level`, the answer of the plugin's `zoom` command.
    pub fn save(&self, level: u16) -> Result<()> {
        if let Some(folder) = self.path.parent() {
            fs::create_dir_all(folder).map_err(|error| Error::io(&APP, SAVING, folder, error))?;
        }
        atomic_write(&APP, SAVING, &self.path, level.to_string().as_bytes())
    }
}

/// The name of the menu the zoom items go in.
const VIEW: &str = "View";

/// The system's usual menu, with the plugin's three zoom items in its View
/// menu. Where the usual menu has no View menu, one is added for them.
///
/// The plugin makes the items and sets no menu. Where they go is the app's
/// choice, and this is the demo's.
pub fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    let zoom = zoom_menu_items(app)?;
    let view = menu.items()?.into_iter().find_map(|item| match item {
        MenuItemKind::Submenu(submenu) if submenu.text().ok()? == VIEW => Some(submenu),
        _ => None,
    });
    match view {
        Some(view) => {
            view.prepend_items(&[&zoom.actual_size, &zoom.zoom_in, &zoom.zoom_out])?;
        }
        None => {
            let view = Submenu::with_items(
                app,
                VIEW,
                true,
                &[&zoom.actual_size, &zoom.zoom_in, &zoom.zoom_out],
            )?;
            menu.append(&view)?;
        }
    }
    Ok(menu)
}

/// The words of the item with this id in the app's menu, looking one menu
/// deep, or nothing if the menu has no such item.
#[cfg(feature = "webdriver")]
pub fn menu_item_words<R: Runtime>(app: &AppHandle<R>, id: &str) -> Option<String> {
    let menu = app.menu()?;
    menu.items().ok()?.into_iter().find_map(|top| {
        let submenu = top.as_submenu()?;
        match submenu.get(id)? {
            MenuItemKind::MenuItem(item) => item.text().ok(),
            _ => None,
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_that_was_never_stored_reads_as_nothing() {
        let folder = tempfile::tempdir().unwrap();

        assert_eq!(StoredZoom::in_folder(folder.path()).read().unwrap(), None);
    }

    #[test]
    fn a_stored_level_is_read_back_and_leaves_no_temporary_file() {
        let folder = tempfile::tempdir().unwrap();
        let stored = StoredZoom::in_folder(folder.path());

        stored.save(110).unwrap();
        stored.save(125).unwrap();

        assert_eq!(stored.read().unwrap(), Some(125));
        let names: Vec<_> = fs::read_dir(folder.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, ["zoom.txt"]);
    }

    /// The plugin decides what a level is. The file only has to hold a
    /// number, and one that does not is as good as no file.
    #[test]
    fn a_file_that_holds_no_number_reads_as_nothing() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join("zoom.txt"), "large").unwrap();

        assert_eq!(StoredZoom::in_folder(folder.path()).read().unwrap(), None);
    }
}
