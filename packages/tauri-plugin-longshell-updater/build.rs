/// The commands a window may be allowed to call, one permission each.
const COMMANDS: &[&str] = &[
    "status",
    "check",
    "next_check",
    "download",
    "install",
    "open_download_page",
    "open_release_notes",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
