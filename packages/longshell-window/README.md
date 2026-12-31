# @longshell/window

The window's half of the window plugin for a desktop app. The other half is the
Tauri plugin `tauri-plugin-longshell-window`, which brings the window back where
it was left and zooms its page. This package holds:

- **Typed calls** to the plugin's three commands.
- **The zoom menu items' event**, as a call that listens for it.
- **The levels** a page can be drawn at.

It is plain JavaScript with no imports, so a page with no build step can load it
as it is.

## Set up the plugin

Mark the window `"create": false` in `tauri.conf.json`, register the plugin, and
open the window from `setup`:

```rust
tauri::Builder::default()
    .plugin(tauri_plugin_longshell_window::Builder::new(APP).build())
    .setup(|app| {
        let folder = app.path().app_data_dir()?;
        tauri_plugin_longshell_window::open(app, "main", &folder)?;
        Ok(())
    })
```

Then grant the commands the page calls, each by name, in the app's capability:
`longshell-window:allow-restored`, `allow-zoom` and `allow-restore-zoom`. To hear
the menu items, the page also needs Tauri's own `core:event:allow-listen`, and
`core:event:allow-unlisten` to stop.

## Call it

```js
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createWindowCalls } from "@longshell/window";

const calls = createWindowCalls({ invoke, listen });

const restored = await calls.restored(); // what the launch gave back
const level = await calls.zoom("in"); // or "out", or "reset"
```

`restored()` says what the launch found and what the window got of it: its size,
its position and the display. A system that does not let an app place its window
gives back the size and not the position, which is not an error.

A call that fails rejects with the plugin's error.

## Zoom

The page asks for a step and never for a level. The plugin moves along
`ZOOM_LADDER`, from 50% to 200%, draws the page and answers with the level now in
force. **The app stores that level**, and hands it back at the next launch:

```js
const level = await calls.restoreZoom(stored);
if (level === null) forget(); // not a level on the ladder, so nothing was applied
```

`ZOOM_ACTUAL_SIZE` is the level of a page nothing has zoomed.

The plugin also makes zoom items for the app's menu: _Actual Size_, _Zoom In_
and _Zoom Out_. It sets no menu. The app puts the items in its own with
`zoom_menu_items`, and passes its menu events to `on_menu_event`. Without both,
the page is never asked:

```rust
let zoom = tauri_plugin_longshell_window::zoom_menu_items(app.handle())?;
let view = Submenu::with_items(
    app.handle(),
    "View",
    true,
    &[&zoom.actual_size, &zoom.zoom_in, &zoom.zoom_out],
)?;
// ... add `view` to the app's menu, and on the builder:
// .on_menu_event(|app, event| {
//     tauri_plugin_longshell_window::on_menu_event(app, &event);
// })
```

A pressed item zooms nothing itself. It asks the page, which takes the same step
it takes for a key:

```js
const stop = await calls.onZoomRequest(async (intent) => {
  store(await calls.zoom(intent));
});
```

Zoom is for one window in an app, so only one window should listen.

## Test it

```sh
npm test
```

The plugin's half is Rust, and nothing compiles the two together. The names,
arguments and answers they share are in `tests/contract.json`, so change that file
first. The plugin's `tests/contract.rs` holds the plugin to all of it. The tests
here hold `index.js` to the commands, the arguments, the event and the levels.
Neither reads the types in `index.d.ts`, which are written by hand.
