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

fn copy_theme() {
    let package = Path::new("../longshell-theme");
    let page = Path::new("ui/theme");
    fs::create_dir_all(page).expect("make ui/theme");
    for name in THEME_FILES {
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
    copy_theme();
    tauri_build::build()
}
