/// The commands a window may be allowed to call, one permission each.
const COMMANDS: &[&str] = &["restored"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
