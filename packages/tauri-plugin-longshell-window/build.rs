/// The commands a window may be allowed to call, one permission each.
const COMMANDS: &[&str] = &["restored", "zoom", "restore_zoom"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
