# Longshell Demo

A small desktop app built on the Longshell packages. It is three things:

- a place to see each package at work,
- a starting point to copy,
- the app the automated tests open on macOS, Windows and Linux.

Today it has one window with a note in it. The note is saved through
`longshell-core`, so the file on disk is always the old note or the new one,
and never half of either. Each plugin adds its part here as it arrives.

The window comes back where you left it: its size, its place, its display, and
whether it was maximized. That is `tauri-plugin-longshell-window`, with
`@longshell/window` for the calls to it. The window says under _This window_
what the launch gave back. On a system that does not let an app place its
window, such as Wayland, the size comes back and the system chooses the place.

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
the page loads them from there. It does the same for the other two packages.
The picker's markup is written by hand in `ui/theme.js`, with the package's
class names. An app with a bundler imports `@longshell/theme` and its React
picker instead, and needs neither.

The app updates itself, under _Updates_: it says which version is running,
_Check now_ asks whether a newer one exists, _Update_ downloads and verifies
it, and _Restart to update_ installs it and starts the new version. That is
`tauri-plugin-longshell-updater`, with `@longshell/updater` for the calls and
the words; `src/update.rs` is all the Rust an app writes. The demo has no
update server, so a build of it says its updates are unavailable. So does any
development build, which also asks the server nothing. Installing works on
macOS, for an app that runs out of a `.app`, and on Linux, for one that runs
out of an AppImage. On Windows it works for an app that was installed by its
NSIS or its MSI installer. The app closes there while the installer runs, so
the page shows where to download the app from before the restart is pressed.
Any other copy says its updates are unavailable, such as one on Linux
installed from a `.deb`.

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
node --test tests/webdriver/update.test.mjs   # the updates, against a server of its own
```

The update test puts two builds of the demo in a temporary folder on macOS
and Linux, an older one and a newer one, and has the older update itself from
a server the test runs on the same machine, signed with a key it makes for the
run. It builds the newer one itself, with `cargo build`, and then puts the
test build back where it was. Nothing is installed outside the temporary
folder.

On Windows an update is an installer, and it replaces the copy that is
installed on the machine. Those tests are apart, in
`tests/webdriver/windows-update.test.mjs`. **They change the machine:** they
install and break the demo, set a Windows policy and turn on Windows' record of
started programs, and put it all back at the end. So they are skipped unless
`LONGSHELL_DEMO_INSTALLER_TESTS` is set, and with it set they still refuse to
run anywhere but on one of GitHub's own Windows machines
(`tests/webdriver/runner-only.mjs`). CI runs them on every pull request that
can affect an app, and on `main`.

On Linux the two builds are AppImage files, which the test makes itself from
the test build. It needs `mksquashfs` (the `squashfs-tools` package), a way to
mount an AppImage (`fuse3`), and a copy of AppImage's own runtime, which is
not kept here. Download the one the tests are run with into a folder of your
own, since the tests run what is at that path, check it, and say where it is:

```sh
runtime="$(mktemp -d)/appimage-runtime"
curl --fail --location --retry 3 --output "$runtime" \
  https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64
echo "2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d  $runtime" | sha256sum --check
export LONGSHELL_DEMO_APPIMAGE_RUNTIME="$runtime"
```

These AppImage files hold the program and none of its libraries, so they run
only on the machine that built them. An AppImage made by Tauri's bundler
carries its libraries with it, and no test here makes one.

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
tell the app that the system refuses to place a window, choose an item in
the menu bar, which WebDriver cannot reach, and name the update server and its
public key, which can only be on this machine.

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
