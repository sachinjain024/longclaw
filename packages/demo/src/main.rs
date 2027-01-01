// No console window beside the app on Windows, outside a debug build.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    longshell_demo::run();
}
