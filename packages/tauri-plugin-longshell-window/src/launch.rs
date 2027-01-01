//! Building the window where `state` decides, without a flash.
//!
//! The app marks the window `"create": false` in `tauri.conf.json`, so Tauri's
//! own setup does not build it, and [`open`] does instead, from the same
//! config entry with three things overridden: the position and content size
//! (the decided frame) and `visible(false)`. Everything else in the entry is
//! used as it is.
//!
//! **The order is the point.** On macOS, from `setup` on the main thread, the
//! move Tauri makes after building and a maximize are queued on the main
//! dispatch queue, while a show is synchronous. So the show is queued too, as
//! one block behind both, and the window is ordered front only once it is at
//! its frame. A show called straight after the build would order it front a
//! title bar too high, or at its plain size before it is maximized.
//!
//! **Failure still shows a window.** No display reported, a frame that is not
//! a frame, or a build that fails at the decided frame: the window is built
//! from the entry with nothing overridden, visible, with no position. And a
//! queued show that has not run a second after `setup` is run from a timer,
//! since a launch with no window is worse than one at the wrong frame.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use longshell_core::AppNames;
use serde::Serialize;
use tauri::{App, Manager, Runtime, WebviewWindow, WebviewWindowBuilder};

use crate::record::{self, Reader, Recording};
#[cfg(windows)]
use crate::state::{content_as_asked, content_to_fit, Saved};
use crate::state::{
    launch_frame, record_for, Display, Frame, Launch, Restored, Rules, Size, WindowStateStore,
};

/// How long the queued show has before the timer shows the window anyway.
const SHOW_DEADLINE: Duration = Duration::from_secs(1);

/// How far, in points, the frame at the show may be from the decided one and
/// still be the same frame: points are whole pixels at 2x, so half a point.
const SAME_FRAME: f64 = 0.5;

/// Whether the system lets an app place its own window.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Placing {
    /// Ask the system. Wayland does not let an app place its window; macOS,
    /// Windows and X11 do.
    #[default]
    AsTheSystemAnswers,
    /// The system's answer is taken to be no, whatever it is. This is for
    /// tests, which have to show what an app gets on a system that refuses
    /// without owning one.
    Refused,
}

/// The window as it was when it was shown, for an app that logs it.
#[derive(Clone, Debug, Serialize)]
pub struct Shown {
    /// `queue` when the show ran behind the move and the maximize, as it
    /// should, and `timer` when it had to be run from the deadline.
    pub via: &'static str,
    /// The frame that was decided, before it is maximized.
    pub decided: Frame,
    /// Whether the launch maximized the window.
    pub maximized: bool,
    /// Whether the window was built at a position.
    pub placed: bool,
    /// The frame the window should be showing: the display's usable area if
    /// it is maximized, and the decided frame if not.
    pub expected: Frame,
    /// The outer frame read at the moment of the show.
    pub shown: Option<Frame>,
    /// Outer height minus content height, measured at the same moment.
    pub title_bar: Option<f64>,
    /// What the system said about the window being maximized.
    pub is_maximized: Option<bool>,
    /// Whether `shown` is `expected`. Where the window was not placed, only
    /// the size is compared.
    ///
    /// This is exact on macOS, where the show waits behind the move and the
    /// maximize. Elsewhere it can be `false` for a window that is where it
    /// should be: Linux may still be moving or maximizing the window when it
    /// is shown, and on Windows a maximized window's outer frame is larger
    /// than the usable area by its invisible borders. Read `is_maximized`
    /// for a maximized launch there.
    pub matches: bool,
}

/// What an app has called when its window is shown.
pub type OnShown = Box<dyn Fn(&Shown) + Send + Sync>;

/// What the app chose when it built the plugin.
pub struct Settings {
    pub names: AppNames,
    pub first_launch_maximized: bool,
    pub placing: Placing,
    pub on_shown: Option<OnShown>,
    pub saves_only_at_exit: bool,
}

/// Loads the record kept in `folder`, decides the frame and builds the window
/// labelled `label` at it. Returns an error when the window cannot be built
/// even at its configured size.
///
/// **One window in an app is restored.** There is one record, and the
/// `restored` command answers for one window. A second call is an error and
/// builds nothing, whatever its label: the app builds its other windows
/// itself.
pub fn open<R: Runtime>(app: &App<R>, label: &str, folder: &Path) -> tauri::Result<Restored> {
    if app.try_state::<Arc<Recording>>().is_some() {
        return Err(tauri::Error::Io(std::io::Error::other(
            "the window plugin restores one window, and it has already opened one",
        )));
    }
    let settings = app
        .try_state::<Arc<Settings>>()
        .map(|settings| settings.inner().clone())
        .ok_or_else(|| {
            tauri::Error::Io(std::io::Error::other(
                "the window plugin is not registered with the app",
            ))
        })?;
    let record = if settings.saves_only_at_exit {
        Recording::at_exit_only
    } else {
        Recording::start
    };
    let tag = settings.names.file_tag;

    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == label)
        .cloned()
        .ok_or(tauri::Error::WindowNotFound)?;
    let rules = Rules {
        configured: Size {
            width: config.width,
            height: config.height,
        },
        minimum: Size {
            width: config.min_width.unwrap_or(0.0),
            height: config.min_height.unwrap_or(0.0),
        },
        first_launch_maximized: settings.first_launch_maximized,
    };

    let store = WindowStateStore::load(settings.names, folder);
    let displays = displays(app);
    let launch = launch_frame(store.record().as_ref(), &displays, &rules).filter(is_a_frame);
    let placed = system_places_windows(settings.placing);

    let reader: Reader = {
        let handle = app.handle().clone();
        let label = label.to_owned();
        Box::new(move || {
            handle
                .get_webview_window(&label)
                .and_then(|window| record::read(&window))
        })
    };

    if let Some(launch) = launch {
        let content = launch.inner_size();
        let built = WebviewWindowBuilder::from_config(app, &config).and_then(|builder| {
            let builder = builder
                .inner_size(content.width, content.height)
                .visible(false);
            let builder = if placed {
                let (x, y) = launch.position();
                builder.position(x, y)
            } else {
                builder
            };
            builder.build()
        });
        match built {
            Ok(window) => {
                fit_to_decided(&window, &launch, tag);
                // What the window was built at is what the exit write saves
                // until it moves, so even a first launch quit untouched leaves
                // a record.
                let launched = record_as_built(&window, &launch, &displays);
                app.manage(record(label, store, launched, Some(reader)));
                let restored = Restored::from_launch(&launch, placed);
                app.manage(restored.clone());
                show_when_placed(window, launch, placed, settings);
                return Ok(restored);
            }
            Err(error) => {
                eprintln!("{tag}: the window could not be built at its saved frame: {error}");
            }
        }
    }

    // The entry as it is, visible, with no position, so Tauri queues no move.
    // Its frame is not one this module decided, so nothing is kept until it
    // moves.
    // Built first: if it cannot be, nothing is kept that would tell a later
    // call a window had been opened.
    WebviewWindowBuilder::from_config(app, &config)?.build()?;
    app.manage(record(label, store, None, Some(reader)));
    let restored = Restored::nothing();
    app.manage(restored.clone());
    Ok(restored)
}

/// Brings a window that was not built at the size decided for it to that
/// size, while it is still hidden.
///
/// Windows sizes a window without counting the app's menu bar, and then
/// takes the menu bar out of the content. Two rules put that right:
///
/// - **With a record**, on a display that is there or one that is gone, the
///   frame was decided from a title bar that was measured, menu bar
///   included. The window comes out short by the menu bar's depth, and would
///   lose that much at every launch. Its outer size is brought to the frame's.
/// - **With no record**, the title bar is a guess, so the outer size is no
///   test. What the app configured is the content, and the content is
///   brought to that.
///
/// This is for Windows alone, where a hidden window can be read. macOS and
/// Linux are not fitted. Both build the outer size they are asked for from
/// one launch to the next, so nothing drifts there. But a first launch has
/// less content than the app configured on both: on Linux a menu bar comes
/// out of it, and on macOS the configured size is the window's outer size,
/// title bar included.
#[cfg(windows)]
fn fit_to_decided<R: Runtime>(window: &WebviewWindow<R>, launch: &Launch, tag: &str) {
    let read = || {
        let scale = window.scale_factor().ok()?;
        let outer = window.outer_size().ok()?.to_logical::<f64>(scale);
        let content = window.inner_size().ok()?.to_logical::<f64>(scale);
        Some((
            Size {
                width: outer.width,
                height: outer.height,
            },
            Size {
                width: content.width,
                height: content.height,
            },
        ))
    };
    let Some((outer, content)) = read() else {
        return;
    };
    let wanted = if launch.saved == Saved::None {
        content_as_asked(launch.inner_size(), content)
    } else {
        let decided = Size {
            width: launch.frame.width,
            height: launch.frame.height,
        };
        content_to_fit(decided, outer, content)
    };
    if let Some(content) = wanted {
        let size = tauri::LogicalSize::new(content.width, content.height);
        if let Err(error) = window.set_size(size) {
            eprintln!("{tag}: the window could not be given the size decided for it: {error}");
        }
    }
}

/// The record of the window as it was built, for the exit write to save if
/// the window never moves.
///
/// On Windows it is the window as read, still hidden and not yet maximized.
/// A first launch has a guessed title bar and no borders, and a record of
/// that guess would be fitted at the next launch as if it had been measured,
/// which would shrink the window. Elsewhere, and where the window cannot be
/// read, it is the frame that was decided.
#[cfg(windows)]
fn record_as_built<R: Runtime>(
    window: &WebviewWindow<R>,
    launch: &Launch,
    displays: &[Display],
) -> Option<crate::state::WindowRecord> {
    match record::read(window) {
        Some((seen, _)) => record_for(
            seen.outer,
            seen.title_bar,
            seen.side_borders,
            launch.maximized,
            displays,
        ),
        None => record_as_decided(launch, displays),
    }
}

#[cfg(not(windows))]
fn record_as_built<R: Runtime>(
    _window: &WebviewWindow<R>,
    launch: &Launch,
    displays: &[Display],
) -> Option<crate::state::WindowRecord> {
    record_as_decided(launch, displays)
}

/// The record of the frame that was decided.
fn record_as_decided(launch: &Launch, displays: &[Display]) -> Option<crate::state::WindowRecord> {
    record_for(
        launch.frame,
        launch.title_bar,
        launch.side_borders,
        launch.maximized,
        displays,
    )
}

#[cfg(not(windows))]
fn fit_to_decided<R: Runtime>(_window: &WebviewWindow<R>, _launch: &Launch, _tag: &str) {}

/// Whether a window built at a position is put there.
fn system_places_windows(placing: Placing) -> bool {
    match placing {
        Placing::Refused => false,
        Placing::AsTheSystemAnswers => {
            !cfg!(target_os = "linux") || !is_wayland(|name| std::env::var(name).ok())
        }
    }
}

/// Whether a Linux session is a Wayland one, where an app's request for a
/// position is ignored, from the variables the session sets. `GDK_BACKEND`
/// comes first because it is what makes GTK, which draws the window, use X11
/// inside a Wayland session.
fn is_wayland(variable: impl Fn(&str) -> Option<String>) -> bool {
    let set = |name: &str| variable(name).filter(|value| !value.is_empty());
    if let Some(backend) = set("GDK_BACKEND") {
        return backend.split(',').next() == Some("wayland");
    }
    set("XDG_SESSION_TYPE").is_some_and(|kind| kind == "wayland")
        || set("WAYLAND_DISPLAY").is_some()
}

/// The connected displays in points, the main one marked.
fn displays<R: Runtime>(app: &App<R>) -> Vec<Display> {
    let Ok(monitors) = app.available_monitors() else {
        return Vec::new();
    };
    record::displays(monitors, app.primary_monitor().ok().flatten())
}

/// A decided frame a window can be built at: finite, with a positive size.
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

/// Maximize if the launch says so, then show and focus from one block queued
/// behind the move and the maximize, with the timer behind that.
fn show_when_placed<R: Runtime>(
    window: WebviewWindow<R>,
    launch: Launch,
    placed: bool,
    settings: Arc<Settings>,
) {
    if launch.maximized {
        if let Err(error) = window.maximize() {
            eprintln!(
                "{}: the window could not be maximized at launch: {error}",
                settings.names.file_tag
            );
        }
    }
    let showing = Arc::new(Showing {
        window,
        launch,
        placed,
        settings,
        shown: AtomicBool::new(false),
    });

    let queued = showing.clone();
    #[cfg(target_os = "macos")]
    dispatch2::DispatchQueue::main().exec_async(move || queued.show("queue"));
    #[cfg(not(target_os = "macos"))]
    queued.show("queue");

    std::thread::spawn(move || {
        std::thread::sleep(SHOW_DEADLINE);
        showing.show("timer");
    });
}

/// A window that is to be shown once, by the queue or by the timer.
struct Showing<R: Runtime> {
    window: WebviewWindow<R>,
    launch: Launch,
    placed: bool,
    settings: Arc<Settings>,
    shown: AtomicBool,
}

impl<R: Runtime> Showing<R> {
    /// Shows and focuses the window, once, whichever of the queue and the
    /// timer gets here first, and tells the app where it was at that moment.
    fn show(&self, via: &'static str) {
        if self.shown.swap(true, Ordering::SeqCst) {
            return;
        }
        if let Err(error) = self.window.show() {
            eprintln!(
                "{}: the window could not be shown: {error}",
                self.settings.names.file_tag
            );
        }
        let _ = self.window.set_focus();
        if let Some(on_shown) = &self.settings.on_shown {
            on_shown(&self.read(via));
        }
    }

    /// The outer frame read at the moment of the show beside the frame that
    /// was decided, and the measured title bar. A maximized launch is expected
    /// to be showing the usable area it fills.
    fn read(&self, via: &'static str) -> Shown {
        let window = &self.window;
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
        let expected = if self.launch.maximized {
            self.launch.area
        } else {
            self.launch.frame
        };
        Shown {
            via,
            decided: self.launch.frame,
            maximized: self.launch.maximized,
            placed: self.placed,
            expected,
            shown: shown.map(|(frame, _)| frame),
            title_bar: shown.map(|(_, title_bar)| title_bar),
            is_maximized: window.is_maximized().ok(),
            matches: shown.is_some_and(|(frame, _)| same_frame(&frame, &expected, self.placed)),
        }
    }
}

fn same_frame(a: &Frame, b: &Frame, placed: bool) -> bool {
    let size = [a.width - b.width, a.height - b.height];
    let position = [a.x - b.x, a.y - b.y];
    size.iter()
        .chain(position.iter().filter(|_| placed))
        .all(|delta| delta.abs() <= SAME_FRAME)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{Saved, SavedDisplay, WindowRecord, RECORD_VERSION};

    fn frame(x: f64, y: f64, width: f64, height: f64) -> Frame {
        Frame {
            x,
            y,
            width,
            height,
        }
    }

    fn display(name: &str) -> Display {
        Display {
            name: name.to_owned(),
            frame: frame(0.0, 0.0, 1512.0, 982.0),
            work_area: frame(0.0, 25.0, 1512.0, 957.0),
            main: true,
        }
    }

    const RULES: Rules = Rules {
        configured: Size {
            width: 800.0,
            height: 600.0,
        },
        minimum: Size {
            width: 0.0,
            height: 0.0,
        },
        first_launch_maximized: false,
    };

    fn saved_on(name: &str, maximized: bool) -> WindowRecord {
        WindowRecord {
            version: RECORD_VERSION,
            frame: frame(120.0, 80.0, 900.0, 640.0),
            title_bar: 28.0,
            side_borders: 0.0,
            maximized,
            display: SavedDisplay {
                name: name.to_owned(),
                x: 0.0,
                y: 0.0,
                width: 1512.0,
                height: 982.0,
            },
        }
    }

    fn variables<'a>(set: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |name| {
            set.iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| (*value).to_owned())
        }
    }

    // What the app is told a launch restored.

    #[test]
    fn a_saved_frame_on_a_system_that_places_windows_restores_everything() {
        let saved = saved_on("Built-in", true);
        let launch = launch_frame(Some(&saved), &[display("Built-in")], &RULES).unwrap();

        assert_eq!(
            Restored::from_launch(&launch, true),
            Restored {
                saved: Saved::Restored,
                size: true,
                position: true,
                maximized: true,
                display: Some("Built-in".to_owned()),
            }
        );
    }

    #[test]
    fn a_system_that_refuses_to_place_a_window_still_gets_the_size_and_says_so() {
        let saved = saved_on("Built-in", false);
        let launch = launch_frame(Some(&saved), &[display("Built-in")], &RULES).unwrap();

        // The size the window is built at is the saved one.
        assert_eq!(
            launch.inner_size(),
            Size {
                width: 900.0,
                height: 612.0
            }
        );
        assert_eq!(
            Restored::from_launch(&launch, false),
            Restored {
                saved: Saved::Restored,
                size: true,
                position: false,
                maximized: false,
                display: None,
            }
        );
    }

    #[test]
    fn a_saved_frame_whose_display_is_gone_is_moved_onto_one_that_is_there() {
        let saved = saved_on("Unplugged", false);
        let there = display("Built-in");
        let launch = launch_frame(Some(&saved), std::slice::from_ref(&there), &RULES).unwrap();

        assert_eq!(launch.saved, Saved::DisplayGone);
        assert_eq!(launch.display, "Built-in");
        // The configured size, centred in the usable area of the display that
        // is there.
        assert_eq!(launch.frame, frame(356.0, 25.0 + 164.5, 800.0, 628.0));
        assert!(!launch.maximized);
        let restored = Restored::from_launch(&launch, true);
        assert!(!restored.size && !restored.position);
        assert_eq!(restored.display.as_deref(), Some("Built-in"));
    }

    #[test]
    fn a_first_launch_restores_nothing_and_opens_plain_unless_the_app_says_maximized() {
        let plain = launch_frame(None, &[display("Built-in")], &RULES).unwrap();
        let maximized = launch_frame(
            None,
            &[display("Built-in")],
            &Rules {
                first_launch_maximized: true,
                ..RULES
            },
        )
        .unwrap();

        assert_eq!(plain.saved, Saved::None);
        assert!(!plain.maximized);
        assert!(maximized.maximized);
        assert_eq!(plain.frame, maximized.frame);
    }

    // What the system answers.

    #[test]
    fn the_answer_faked_as_refusing_is_a_refusal_on_every_system() {
        assert!(!system_places_windows(Placing::Refused));
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn a_system_other_than_linux_places_windows() {
        assert!(system_places_windows(Placing::AsTheSystemAnswers));
    }

    #[test]
    fn a_wayland_session_is_told_from_an_x11_one() {
        assert!(is_wayland(variables(&[("XDG_SESSION_TYPE", "wayland")])));
        assert!(is_wayland(variables(&[("WAYLAND_DISPLAY", "wayland-0")])));
        assert!(!is_wayland(variables(&[("XDG_SESSION_TYPE", "x11")])));
        assert!(!is_wayland(variables(&[("DISPLAY", ":99")])));
        // GTK is told to use X11 inside a Wayland session, and then an app's
        // window is placed where it asks.
        assert!(!is_wayland(variables(&[
            ("XDG_SESSION_TYPE", "wayland"),
            ("WAYLAND_DISPLAY", "wayland-0"),
            ("GDK_BACKEND", "x11"),
        ])));
        assert!(is_wayland(variables(&[
            ("XDG_SESSION_TYPE", "x11"),
            ("GDK_BACKEND", "wayland,x11"),
        ])));
    }

    // Whether the frame at the show is the one that was decided.

    #[test]
    fn a_window_that_was_not_placed_is_compared_by_its_size_alone() {
        let decided = frame(120.0, 80.0, 900.0, 640.0);
        let elsewhere = frame(40.0, 60.0, 900.0, 640.0);

        assert!(same_frame(&decided, &decided, true));
        assert!(!same_frame(&elsewhere, &decided, true));
        assert!(same_frame(&elsewhere, &decided, false));
        assert!(!same_frame(
            &frame(40.0, 60.0, 901.0, 640.0),
            &decided,
            false
        ));
    }
}
