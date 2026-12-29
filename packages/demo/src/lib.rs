//! The demo app: one window with a note in it.
//!
//! The note is saved through `longshell-core`, so the file on disk is always
//! the old note or the new one. Each Longshell plugin adds its part here as it
//! arrives.

mod note;

// The WebDriver server lets any program on the machine drive the window, so
// it may not be in a build that is given to people.
#[cfg(all(feature = "webdriver", not(debug_assertions)))]
compile_error!(
    "the `webdriver` feature is for test builds: build without `--release`, or without the feature"
);

use std::path::PathBuf;

use longshell_core::{Error, ErrorCode, Result};
use tauri::Manager;

pub use note::{Note, APP};

/// Where the app keeps its data.
struct DataFolder(PathBuf);

/// The saved note. Empty if none has been saved.
#[tauri::command]
fn read_note(folder: tauri::State<DataFolder>) -> Result<String> {
    Note::in_folder(&folder.0).read()
}

/// Saves the note.
#[tauri::command]
fn save_note(folder: tauri::State<DataFolder>, text: String) -> Result<()> {
    Note::in_folder(&folder.0).save(&text)
}

/// The folder the tests asked for, in a test build that was given one.
#[cfg(feature = "webdriver")]
fn data_folder_for_tests() -> Option<PathBuf> {
    std::env::var_os("LONGSHELL_DEMO_DATA").map(PathBuf::from)
}

#[cfg(not(feature = "webdriver"))]
fn data_folder_for_tests() -> Option<PathBuf> {
    None
}

fn data_folder(app: &tauri::App) -> Result<PathBuf> {
    if let Some(folder) = data_folder_for_tests() {
        return Ok(folder);
    }
    app.path().app_data_dir().map_err(|error| {
        Error::new(
            ErrorCode::Io,
            format!(
                "{} could not find the folder for its data: {error}",
                APP.display
            ),
            false,
        )
    })
}

/// Opens the window and runs until it is closed.
pub fn run() {
    let builder = tauri::Builder::default();

    // The WebDriver server the tests drive. Only a test build has it.
    #[cfg(feature = "webdriver")]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());

    builder
        .setup(|app| {
            #[cfg(feature = "webdriver")]
            app.add_capability(include_str!("../webdriver-capability.json"))?;

            app.manage(DataFolder(data_folder(app)?));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![read_note, save_note])
        .run(tauri::generate_context!())
        .expect("the demo app could not start");
}
