//! The demo app: one window with a note in it.
//!
//! The note is saved through `longshell-core`, so the file on disk is always
//! the old note or the new one. The window comes back where it was left,
//! through `tauri-plugin-longshell-window`, which also zooms its page. The
//! level is stored beside the note. The page switches theme with the theme
//! package, which has no Rust half: `build.rs` puts its files in the page, and
//! the choice is stored beside the note too. It updates itself through
//! `tauri-plugin-longshell-updater`, which `update.rs` sets up. Each Longshell
//! plugin adds its part here as it arrives.

mod note;
mod theme;
mod update;
mod zoom;

// The WebDriver server lets any program on the machine drive the window, so
// it may not be in a build that is given to people.
#[cfg(all(feature = "webdriver", not(debug_assertions)))]
compile_error!(
    "the `webdriver` feature is for test builds: build without `--release`, or without the feature"
);

use std::path::PathBuf;

use longshell_core::{Error, ErrorCode, Result};
use tauri::Manager;
use tauri_plugin_longshell_window::Placing;

pub use note::{Note, APP};
pub use theme::{StoredTheme, ThemeChoice};
pub use zoom::StoredZoom;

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

/// The zoom level stored at the last launch, or nothing if none was.
#[tauri::command]
fn read_zoom(folder: tauri::State<DataFolder>) -> Result<Option<u16>> {
    StoredZoom::in_folder(&folder.0).read()
}

/// Stores the zoom level the window plugin answered with.
#[tauri::command]
fn save_zoom(folder: tauri::State<DataFolder>, level: u16) -> Result<()> {
    StoredZoom::in_folder(&folder.0).save(level)
}

/// The theme stored at the last launch, or nothing if none was.
#[tauri::command]
fn read_theme(folder: tauri::State<DataFolder>) -> Result<Option<ThemeChoice>> {
    StoredTheme::in_folder(&folder.0).read()
}

/// Stores the appearance and the preset a person chose.
#[tauri::command]
fn save_theme(folder: tauri::State<DataFolder>, choice: ThemeChoice) -> Result<()> {
    StoredTheme::in_folder(&folder.0).save(&choice)
}

/// Stands in for a person choosing an item in the menu bar, which no test
/// can reach: finds the item in the app's menu, and hands the app's menu
/// event handler the event a press of it makes. Answers with the item's
/// words, or nothing if the menu holds no such item. Only a test build has
/// it.
#[cfg(feature = "webdriver")]
#[tauri::command]
fn choose_menu_item(app: tauri::AppHandle, id: String) -> Option<String> {
    let words = zoom::menu_item_words(&app, &id)?;
    on_menu_event(
        &app,
        tauri::menu::MenuEvent {
            id: tauri::menu::MenuId::new(id),
        },
    );
    Some(words)
}

/// What the app does with a menu event: a zoom item is the window plugin's,
/// and the demo has no items of its own.
fn on_menu_event(app: &tauri::AppHandle, event: tauri::menu::MenuEvent) {
    tauri_plugin_longshell_window::on_menu_event(app, &event);
}

/// Takes the tests' settings that came as arguments, and puts them where the
/// ones in the environment are. An installer on Windows starts the updated
/// app with the arguments the old one had and not with its environment, so
/// this is how the updated app finds its data and its WebDriver port.
#[cfg(feature = "webdriver")]
fn take_settings_from_arguments() {
    const SETTINGS: [&str; 2] = ["LONGSHELL_DEMO_DATA", "TAURI_WEBDRIVER_PORT"];
    for argument in std::env::args() {
        let setting = argument
            .strip_prefix("--test-setting=")
            .and_then(|setting| setting.split_once('='));
        if let Some((name, value)) = setting.filter(|(name, _)| SETTINGS.contains(name)) {
            std::env::set_var(name, value);
        }
    }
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

/// A test build can be told that the system refuses to place a window, so the
/// tests can show what the app gets on a system that does.
#[cfg(feature = "webdriver")]
fn placing() -> Placing {
    match std::env::var("LONGSHELL_DEMO_PLACING").as_deref() {
        Ok("refused") => Placing::Refused,
        _ => Placing::AsTheSystemAnswers,
    }
}

#[cfg(not(feature = "webdriver"))]
fn placing() -> Placing {
    Placing::AsTheSystemAnswers
}

/// A test build can be told to save the window's place only as it ends, so a
/// test can tell that write from the one a moved window makes by itself.
#[cfg(feature = "webdriver")]
fn saves_only_at_exit() -> bool {
    std::env::var_os("LONGSHELL_DEMO_SAVES_ONLY_AT_EXIT").is_some()
}

#[cfg(not(feature = "webdriver"))]
fn saves_only_at_exit() -> bool {
    false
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

#[cfg(not(feature = "webdriver"))]
fn handler() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![read_note, save_note, read_zoom, save_zoom, read_theme, save_theme]
}

#[cfg(feature = "webdriver")]
fn handler() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        read_note,
        save_note,
        read_zoom,
        save_zoom,
        read_theme,
        save_theme,
        choose_menu_item
    ]
}

/// Opens the window and runs until it is closed.
pub fn run() {
    // First, before anything reads a setting or starts a thread.
    #[cfg(feature = "webdriver")]
    take_settings_from_arguments();

    // The updater plugin adds itself, and Tauri's own updater with it.
    let builder = update::plugin().add_to(tauri::Builder::default()).plugin(
        tauri_plugin_longshell_window::Builder::new(APP)
            .placing(placing())
            .saves_only_at_exit(saves_only_at_exit())
            .build(),
    );

    // The WebDriver server the tests drive. Only a test build has it.
    #[cfg(feature = "webdriver")]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());

    builder
        .setup(|app| {
            #[cfg(feature = "webdriver")]
            app.add_capability(include_str!("../webdriver-capability.json"))?;

            let folder = data_folder(app)?;
            app.manage(DataFolder(folder.clone()));
            // The plugin makes the zoom items and the app places them.
            app.set_menu(zoom::menu(app.handle())?)?;
            // The window is `"create": false` in `tauri.conf.json`: the plugin
            // builds it, last, at the frame it was left at.
            tauri_plugin_longshell_window::open(app, "main", &folder)?;
            Ok(())
        })
        .on_menu_event(on_menu_event)
        .invoke_handler(handler())
        .run(tauri::generate_context!())
        .expect("the demo app could not start");
}
