//! Building `main` where `window_state` decides, without a flash (LC-279b 1.2,
//! the spec's D4 and D6).
//!
//! `tauri.conf.json` marks `main` `"create": false`, so Tauri's own setup no
//! longer builds it, and [`build_main`] does instead, from the same config
//! entry (`WebviewWindowBuilder::from_config`) with three things overridden:
//! `position` and `inner_size` (the decided frame, as D3 says to give it) and
//! `visible(false)`. Everything else, the title, the content minimum and the
//! webview's `dragDropEnabled: false` (LC-60), comes from the entry as before.
//!
//! **The order is the point.** On macOS, from `setup` on the main thread, tao
//! queues the move Tauri makes after building (`set_outer_position`) and a
//! `maximize()` on the main dispatch queue, while a show is synchronous. So the
//! show is queued too, as one block behind both, and the window is ordered
//! front only once it is at its frame. A show called straight after the build
//! would order it front a title bar too high, or at 1180×780 before the zoom.
//!
//! **Failure still shows a window.** No display reported, a frame that is not
//! a frame, or a build that fails at the decided frame: `main` is built from
//! the entry with nothing overridden, visible, with no position. And a queued
//! show that has not run a second after `setup` is run from a timer, since a
//! launch with no window is worse than one at the wrong frame.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde_json::json;
use tauri::{App, Manager, WebviewWindow, WebviewWindowBuilder};

use crate::window_state::{
    display_from_physical, launch_frame, Display, Frame, Launch, WindowStateStore, MINIMUM_CONTENT,
};

/// The window's label in `tauri.conf.json`.
const MAIN: &str = "main";

/// How long the queued show has before the timer shows the window anyway.
const SHOW_DEADLINE: Duration = Duration::from_secs(1);

/// How far, in points, the frame at the show may be from the decided one and
/// still be the same frame: points are whole pixels at 2x, so half a point.
const SAME_FRAME: f64 = 0.5;

/// Loads the record, decides the frame and builds `main` at it (D6). Returns
/// an error only when the window cannot be built even from the defaults.
pub fn build_main(app: &mut App, app_data_dir: &Path) -> tauri::Result<()> {
    let store = WindowStateStore::load(app_data_dir);
    let displays = displays(app);
    let launch =
        launch_frame(store.record().as_ref(), &displays, MINIMUM_CONTENT).filter(is_a_frame);
    // The one store 1.3's writes go through.
    app.manage(store);

    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN)
        .cloned()
        .ok_or_else(|| tauri::Error::WindowNotFound)?;

    if let Some(launch) = launch {
        let (x, y) = launch.position();
        let content = launch.inner_size();
        let built = WebviewWindowBuilder::from_config(app, &config).and_then(|builder| {
            builder
                .position(x, y)
                .inner_size(content.width, content.height)
                .visible(false)
                .build()
        });
        match built {
            Ok(window) => {
                show_when_placed(window, launch);
                return Ok(());
            }
            Err(error) => {
                eprintln!("longclaw: the window could not be built at its saved frame: {error}");
            }
        }
    }

    // D6's default path: the entry as it is, visible, with no position, so
    // Tauri queues no move.
    WebviewWindowBuilder::from_config(app, &config)?.build()?;
    Ok(())
}

/// The connected displays in points, the main one marked.
fn displays(app: &App) -> Vec<Display> {
    let Ok(monitors) = app.available_monitors() else {
        return Vec::new();
    };
    let primary = app.primary_monitor().ok().flatten();
    monitors
        .iter()
        .map(|monitor| {
            let main = primary.as_ref().is_some_and(|primary| {
                primary.name() == monitor.name() && primary.position() == monitor.position()
            });
            let position = monitor.position();
            let size = monitor.size();
            let area = monitor.work_area();
            display_from_physical(
                monitor.name().cloned().unwrap_or_default(),
                monitor.scale_factor(),
                (position.x, position.y, size.width, size.height),
                (
                    area.position.x,
                    area.position.y,
                    area.size.width,
                    area.size.height,
                ),
                main,
            )
        })
        .collect()
}

/// A decided frame the builder can be given: finite, with a positive size.
fn is_a_frame(launch: &Launch) -> bool {
    let content = launch.inner_size();
    [
        launch.frame.x,
        launch.frame.y,
        content.width,
        content.height,
    ]
    .iter()
    .all(|value| value.is_finite())
        && content.width > 0.0
        && content.height > 0.0
}

/// D6 steps 2 and 3: zoom if zoomed, then show and focus from one block queued
/// behind the move and the zoom, with the timer behind that.
fn show_when_placed(window: WebviewWindow, launch: Launch) {
    if launch.zoomed {
        if let Err(error) = window.maximize() {
            eprintln!("longclaw: the window could not be zoomed at launch: {error}");
        }
    }
    let shown = Arc::new(AtomicBool::new(false));

    let queued = (window.clone(), shown.clone());
    #[cfg(target_os = "macos")]
    dispatch2::DispatchQueue::main().exec_async(move || {
        show(&queued.0, &queued.1, &launch, "queue");
    });
    #[cfg(not(target_os = "macos"))]
    show(&queued.0, &queued.1, &launch, "queue");

    std::thread::spawn(move || {
        std::thread::sleep(SHOW_DEADLINE);
        show(&window, &shown, &launch, "timer");
    });
}

/// Shows and focuses the window, once, whichever of the queue and the timer
/// gets here first, and prints where it was at that moment.
fn show(window: &WebviewWindow, shown: &AtomicBool, launch: &Launch, via: &str) {
    if shown.swap(true, Ordering::SeqCst) {
        return;
    }
    if let Err(error) = window.show() {
        eprintln!("longclaw: the window could not be shown: {error}");
    }
    let _ = window.set_focus();
    report_shown(window, launch, via);
}

/// `LONGCLAW_LOCAL_DIAGNOSTIC window_shown`, as `report_visible_ui` prints its
/// own: the outer frame read at the moment of the show beside the frame that
/// was decided, and the measured title bar (D3). A zoomed launch is expected
/// to be showing the usable area its zoom fills.
fn report_shown(window: &WebviewWindow, launch: &Launch, via: &str) {
    let shown = (|| {
        let scale = window.scale_factor().ok()?;
        let position = window.outer_position().ok()?.to_logical::<f64>(scale);
        let outer = window.outer_size().ok()?.to_logical::<f64>(scale);
        let inner = window.inner_size().ok()?.to_logical::<f64>(scale);
        Some((
            Frame {
                x: position.x,
                y: position.y,
                width: outer.width,
                height: outer.height,
            },
            outer.height - inner.height,
        ))
    })();
    let expected = if launch.zoomed {
        launch.area
    } else {
        launch.frame
    };
    let line = json!({
        "via": via,
        "decided": launch.frame,
        "zoomed": launch.zoomed,
        "expected": expected,
        "shown": shown.map(|(frame, _)| frame),
        "title_bar": shown.map(|(_, title_bar)| title_bar),
        "is_zoomed": window.is_maximized().ok(),
        "matches": shown.is_some_and(|(frame, _)| same_frame(&frame, &expected)),
    });
    println!("LONGCLAW_LOCAL_DIAGNOSTIC window_shown={line}");
}

fn same_frame(a: &Frame, b: &Frame) -> bool {
    [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height]
        .iter()
        .all(|delta| delta.abs() <= SAME_FRAME)
}
