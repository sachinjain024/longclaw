use std::fs;
use std::path::Path;

/// The files of the theme package that the page loads.
///
/// The page has no build step and nothing from npm, so it cannot import the
/// package by name. These are copied into `ui/theme` before the page is put
/// into the app, and the page loads them from there. An app with a bundler
/// imports `@longshell/theme` instead and needs none of this.
const THEME_FILES: [&str; 5] = [
    "index.js",
    "appearance.js",
    "presets.js",
    "styles.css",
    "tokens.css",
];

/// The files of the updater package that the page loads, copied into
/// `ui/updater` for the same reason.
const UPDATER_FILES: [&str; 2] = ["index.js", "styles.css"];

/// The file of the window package that the page loads, copied into
/// `ui/window` in the same way.
const WINDOW_FILES: [&str; 1] = ["index.js"];

fn copy(package: &str, page: &str, files: &[&str]) {
    let package = Path::new(package);
    let page = Path::new(page);
    fs::create_dir_all(page).unwrap_or_else(|error| panic!("make {}: {error}", page.display()));
    for name in files {
        let from = package.join(name);
        println!("cargo:rerun-if-changed={}", from.display());
        let wanted =
            fs::read(&from).unwrap_or_else(|error| panic!("read {}: {error}", from.display()));
        let to = page.join(name);
        // Written only when it differs, so a build that changes nothing
        // leaves the page as it was and does not put it into the app again.
        if fs::read(&to).ok().as_deref() != Some(wanted.as_slice()) {
            fs::write(&to, wanted)
                .unwrap_or_else(|error| panic!("write {}: {error}", to.display()));
        }
    }
}

fn main() {
    copy("../longshell-theme", "ui/theme", &THEME_FILES);
    copy("../longshell-updater", "ui/updater", &UPDATER_FILES);
    copy("../longshell-window", "ui/window", &WINDOW_FILES);
    tauri_build::build()
}
