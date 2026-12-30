# Longshell Demo

A small desktop app built on the Longshell packages. It is three things:

- a place to see each package at work,
- a starting point to copy,
- the app the automated tests open on macOS, Windows and Linux.

Today it has one window with a note in it. The note is saved through
`longshell-core`, so the file on disk is always the old note or the new one,
and never half of either. Each plugin adds its part here as it arrives.

The window comes back where you left it: its size, its place, its display, and
whether it was maximized. That is `tauri-plugin-longshell-window`, and the
window says under _This window_ what the launch gave back. On a system that
does not let an app place its window, such as Wayland, the size comes back and
the system chooses the place.

The page zooms, from 50% to 200%, by the buttons under _Zoom_ and by _Actual
Size_, _Zoom In_ and _Zoom Out_ in the View menu. The plugin decides the
levels, draws the page at them and makes the menu items. The demo puts the
items in its menu, and stores the level in `zoom.txt` beside the note, so the
page comes back at the size you left it.

The page switches theme, under _Theme_: between five presets, and between
light, dark and the system's appearance. That is `@longshell/theme`. Its
tokens colour the whole page, so the demo's own stylesheet names no colour. The
picker can be used with the arrow keys. The demo stores the choice in
`theme.txt` beside the note, so the page comes back as you left it.

The theme package has no Rust half, and this page has no build step and takes
nothing from npm. So `build.rs` copies the package's files into `ui/theme`, and
the page loads them from there. The picker's markup is written by hand in
`ui/theme.js`, with the package's class names. An app with a bundler imports
`@longshell/theme` and its React picker instead, and needs neither.

## Run it

You need Rust, and what Tauri needs on your system:
<https://v2.tauri.app/start/prerequisites/>.

```sh
cargo run
```

## Test it

```sh
cargo test                               # the note, the zoom level, the theme, what the build holds, and the window plugin
cargo build --features webdriver         # the test build
node --test tests/webdriver/window.test.mjs   # opens the window and drives it
```

The last one needs Node 22 or newer and nothing from npm. On Linux without a
screen, run it on a virtual one that has a window manager. Without one the
window's frame reads as 0 by 0:

```sh
xvfb-run -a sh -c 'openbox & node --test tests/webdriver/window.test.mjs'
```

## The test build

`--features webdriver` adds a WebDriver server inside the app. The tests talk
to it, so there is no driver to install, and the same tests run on all three
systems. It also lets the tests choose the folder the app keeps its data in,
tell the app that the system refuses to place a window, and choose an item in
the menu bar, which WebDriver cannot reach.

The server lets any program on the machine drive the window. Build with this
feature for tests only. A build without it has no server, and
`tests/dependencies.rs` checks that. A release build with it does not compile.

## Keep the lockfile

If you copy this app, copy `Cargo.lock` with it and build with `--locked`. On
2026-12-29 a build without the lockfile took `tauri-macros` 2.8.1, and `tauri`
2.11 did not compile with it.

## One copy of the foundation

An app must hold one copy of `longshell-core`. Two copies would each count
their own writes, and the app could quit in the middle of one. Cargo stops such
a build before it compiles anything, and `tests/dependencies.rs` shows it.

If you see this error:

```text
package `longshell-core` links to the native library `longshell-core`, but it
conflicts with a previous package which links to `longshell-core` as well
```

two of your dependencies ask for different versions of Longshell. All Longshell
packages share one version, so use the same version of each.
