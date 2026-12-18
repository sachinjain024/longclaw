//! Where the window comes back after a relaunch (LC-279b).
//!
//! None of it touches Tauri. [`launch_frame`] decides the frame and whether to
//! zoom from what was saved and the displays connected now (the spec's D4),
//! and [`record_for`] turns the frame a window reports into the record that is
//! saved (D3). [`Recorder`] decides when that record is written (D5), over a
//! clock its caller passes in. [`WindowStateStore`] keeps the record in
//! `window-state.json`. Building the window at the frame is the wiring in
//! `window_launch` (LC-279b 1.2), and feeding the recorder its events and
//! writing what it hands back is `window_record`'s (1.3).
//!
//! **Why a second file, and why Rust reads it.** ADR 0012 says Rust keeps the
//! preferences document and does not read it. The window frame cannot follow
//! that rule: it must be applied in `setup`, before the window is shown and
//! before the webview has loaded, so the webview never sees it. Putting a
//! Rust-read field in the webview's document would break ADR 0012's "Rust does
//! not read the document". So it gets its own file, which Rust owns and reads.
//! ADR 0012's reason for a file (durable and testable) applies unchanged.
//!
//! Every number here is in **logical points**, so a display whose scale
//! changes does not double or halve the window. `frame` is always the window's
//! **outer** frame, title bar included, which is what tao's `Moved` event and
//! `outer_size` report; the builder is given the content size, which is the
//! frame's height less the title bar. Keeping the two apart is what stops a
//! relaunch from growing or shrinking the window by a title bar each time.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

use crate::core::storage::atomic_write;
use crate::core::{AppError, AppResult, ErrorCode};

/// What a failed write says the human was doing (V0-29). Nothing shows it
/// today, since D5's writes are silent, but `atomic_write` takes the sentence
/// from its caller and a ticket's would be wrong.
const WINDOW_STATE_ACTION: &str = "Saving where the window is";

/// The only shape of record this build reads. Any other is a first launch.
pub const RECORD_VERSION: u32 = 1;

/// The `main` window's content size in `tauri.conf.json`, which a first launch
/// centres before zooming (D4.1).
pub const CONFIGURED_CONTENT: Size = Size {
    width: 1180.0,
    height: 780.0,
};

/// The `main` window's content minimum in `tauri.conf.json`
/// (`minWidth`/`minHeight`). The caller passes it to [`launch_frame`].
pub const MINIMUM_CONTENT: Size = Size {
    width: 760.0,
    height: 620.0,
};

/// Outer height minus content height, used only when nothing has been
/// measured yet (D3). It is 0, not a title bar's 28 points: Tauri builds every
/// `Visible` title bar with a full-size content view (`tauri-runtime-wry`'s
/// `title_bar_style`, `with_fullsize_content_view(true)`), so the content is
/// the whole frame and the builder's `inner_size` is the frame's size. The
/// packaged matrix's `window_shown` line measured 0 (LC-279b 1.2).
pub const FIRST_LAUNCH_TITLE_BAR: f64 = 0.0;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Size {
    pub width: f64,
    pub height: f64,
}

/// A rectangle in logical points, `x, y` its top-left.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Frame {
    fn right(&self) -> f64 {
        self.x + self.width
    }

    fn bottom(&self) -> f64 {
        self.y + self.height
    }

    fn overlap_area(&self, other: &Frame) -> f64 {
        let width = (self.right().min(other.right()) - self.x.max(other.x)).max(0.0);
        let height = (self.bottom().min(other.bottom()) - self.y.max(other.y)).max(0.0);
        width * height
    }

    /// Half-open, so a point on the edge two displays share belongs to one.
    fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.right() && y >= self.y && y < self.bottom()
    }
}

/// A connected display, as the wiring reads it from Tauri's monitors.
#[derive(Clone, Debug, PartialEq)]
pub struct Display {
    pub name: String,
    /// The whole display, in the arrangement's coordinates.
    pub frame: Frame,
    /// The usable part: inside the menu bar and the Dock (`Monitor::work_area`).
    pub work_area: Frame,
    /// The one with the menu bar (`primary_monitor`).
    pub main: bool,
}

/// The display a record was saved against: its name, and its whole frame then.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SavedDisplay {
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// `window-state.json` (D3).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WindowRecord {
    pub version: u32,
    /// The un-zoomed outer frame.
    pub frame: Frame,
    /// Outer height minus content height, measured when the record was taken.
    pub title_bar: f64,
    /// Zoomed, or in full screen, which comes back zoomed (story 4).
    pub zoomed: bool,
    pub display: SavedDisplay,
}

/// What the window is built at.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Launch {
    /// The outer frame, title bar included, before any zoom.
    pub frame: Frame,
    pub title_bar: f64,
    pub zoomed: bool,
    /// The usable area of the display it opens on: the frame a zoom fills,
    /// which is what a zoomed launch must be showing (D6).
    pub area: Frame,
}

impl Launch {
    /// The builder's `position`: the frame's top-left, since Tauri moves the
    /// built window there with `set_outer_position` (D3).
    pub fn position(&self) -> (f64, f64) {
        (self.frame.x, self.frame.y)
    }

    /// The builder's `inner_size`: the content, which is the frame less the
    /// title bar (D3).
    pub fn inner_size(&self) -> Size {
        Size {
            width: self.frame.width,
            height: self.frame.height - self.title_bar,
        }
    }
}

/// Where the window opens (D4), from the saved record, the displays connected
/// now, and the content minimum.
///
/// A matched display always gets the window back wholly inside its usable
/// area, so the only fallback to the main display is no record or a display
/// that is gone. With no display at all, which Tauri should never report,
/// nothing is decided: `None` sends the wiring down D6's default path, the
/// configured size with no position (9.24).
pub fn launch_frame(
    saved: Option<&WindowRecord>,
    displays: &[Display],
    minimum: Size,
) -> Option<Launch> {
    let title_bar = saved
        .map(|record| record.title_bar.max(0.0))
        .unwrap_or(FIRST_LAUNCH_TITLE_BAR);
    let minimum_frame = Size {
        width: minimum.width,
        height: minimum.height + title_bar,
    };

    let restored = saved.and_then(|record| {
        let display = saved_display(&record.display, displays)?;
        // D4.3.1: a display moved in the arrangement carries the window.
        let frame = Frame {
            x: record.frame.x + (display.frame.x - record.display.x),
            y: record.frame.y + (display.frame.y - record.display.y),
            ..record.frame
        };
        Some(Launch {
            frame: fit(frame, &display.work_area, minimum_frame),
            title_bar,
            zoomed: record.zoomed,
            area: display.work_area,
        })
    });
    if restored.is_some() {
        return restored;
    }

    // D4.1 and D4.2: the main display, the configured size centred, then zoomed.
    let configured = Size {
        width: CONFIGURED_CONTENT.width,
        height: CONFIGURED_CONTENT.height + title_bar,
    };
    let main = displays.iter().find(|d| d.main).or(displays.first())?;
    let area = &main.work_area;
    let centred = Frame {
        x: area.x + (area.width - configured.width) / 2.0,
        y: area.y + (area.height - configured.height) / 2.0,
        width: configured.width,
        height: configured.height,
    };
    Some(Launch {
        frame: fit(centred, area, minimum_frame),
        title_bar,
        zoomed: true,
        area: *area,
    })
}

/// A display as Tauri reports a monitor: its whole frame and its usable area as
/// `(x, y, width, height)` in physical pixels at the monitor's own scale. Tao
/// makes both by scaling AppKit's points by that factor, so dividing by it
/// gives back the points the arrangement is laid out in.
pub fn display_from_physical(
    name: String,
    scale: f64,
    frame: (i32, i32, u32, u32),
    work_area: (i32, i32, u32, u32),
    main: bool,
) -> Display {
    let scale = if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    };
    let logical = |(x, y, width, height): (i32, i32, u32, u32)| Frame {
        x: f64::from(x) / scale,
        y: f64::from(y) / scale,
        width: f64::from(width) / scale,
        height: f64::from(height) / scale,
    };
    Display {
        name,
        frame: logical(frame),
        work_area: logical(work_area),
        main,
    }
}

/// The record for a window whose outer frame is `outer` (D3), saved against
/// the display that holds most of it. `None` only with no display at all.
pub fn record_for(
    outer: Frame,
    title_bar: f64,
    zoomed: bool,
    displays: &[Display],
) -> Option<WindowRecord> {
    let display = holding_display(&outer, displays)?;
    Some(WindowRecord {
        version: RECORD_VERSION,
        frame: outer,
        title_bar,
        zoomed,
        display: SavedDisplay {
            name: display.name.clone(),
            x: display.frame.x,
            y: display.frame.y,
            width: display.frame.width,
            height: display.frame.height,
        },
    })
}

/// The saved display among those connected: by name, and between same-named
/// ones the one whose origin is nearest the saved origin (D3). The first wins
/// a tie.
fn saved_display<'a>(saved: &SavedDisplay, displays: &'a [Display]) -> Option<&'a Display> {
    let distance = |display: &Display| {
        let dx = display.frame.x - saved.x;
        let dy = display.frame.y - saved.y;
        dx * dx + dy * dy
    };
    displays
        .iter()
        .filter(|display| display.name == saved.name)
        .fold(None, |nearest: Option<&Display>, display| match nearest {
            Some(best) if distance(best) <= distance(display) => Some(best),
            _ => Some(display),
        })
}

/// The display whose frame overlaps `frame` by the most area (D3). A tie goes
/// to the display holding the frame's top-left corner, and failing that to the
/// first in the set.
fn holding_display<'a>(frame: &Frame, displays: &'a [Display]) -> Option<&'a Display> {
    let largest = displays
        .iter()
        .map(|display| display.frame.overlap_area(frame))
        .fold(0.0_f64, f64::max);
    let tied: Vec<&Display> = displays
        .iter()
        .filter(|display| display.frame.overlap_area(frame) == largest)
        .collect();
    tied.iter()
        .find(|display| display.frame.contains(frame.x, frame.y))
        .or(tied.first())
        .copied()
}

/// D4.3.2 and D4.3.3: no larger than the usable area and no smaller than the
/// minimum frame, then moved so every edge, the title bar included, is inside
/// it. Where the area is smaller than the minimum, the minimum wins and the
/// frame sits at the area's top-left.
fn fit(frame: Frame, area: &Frame, minimum: Size) -> Frame {
    let width = frame.width.min(area.width).max(minimum.width);
    let height = frame.height.min(area.height).max(minimum.height);
    Frame {
        x: frame.x.min(area.right() - width).max(area.x),
        y: frame.y.min(area.bottom() - height).max(area.y),
        width,
        height,
    }
}

/// D5: a move or resize is written this long after the last one, so a drag
/// writes once and a crash loses at most this much.
pub const DEBOUNCE: Duration = Duration::from_millis(500);

/// What the window reports at a move or a resize, in logical points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Observed {
    /// The outer frame, title bar included (D3).
    pub outer: Frame,
    /// Outer height minus content height, as measured at this event.
    pub title_bar: f64,
    /// AppKit's `isZoomed`.
    pub zoomed: bool,
    pub full_screen: bool,
}

/// When the record is written (D5). It holds the record in memory, updated by
/// every event it records, and hands back the record to write when one is
/// due; its caller writes it and says so with [`Recorder::written`]. The clock
/// is the caller's, so the debounce is tested without sleeping.
///
/// - **A move or a resize** of a plain window is due [`DEBOUNCE`] after the
///   last one.
/// - **Zoom, un-zoom and entering full screen** are due at once. Full screen
///   is saved as zoomed (story 4), and both keep the un-zoomed frame.
/// - **While zoomed or in full screen nothing is recorded**, so neither the
///   frame the green button returns to nor the title bar (9.22: a full-screen
///   window has none) is ever taken from a zoomed window.
/// - **A zoom keeps the frame the window had settled at**, the one a debounce
///   last went quiet on. AppKit animates a zoom through frames it does not yet
///   call zoomed; taken as moves, the last of them would be saved as the frame
///   to return to. A real move less than [`DEBOUNCE`] before a zoom is lost
///   with them, and the next un-zoom records the frame AppKit returns to.
/// - **At exit** the record is written if the file is behind it
///   ([`Recorder::unwritten`]), never read from the window, which may be gone.
pub struct Recorder {
    /// The record as of the last event recorded.
    latest: Option<WindowRecord>,
    /// The record as of the last time it went quiet: what a zoom keeps.
    settled: Option<WindowRecord>,
    /// What the file holds, as far as this process knows.
    written: Option<WindowRecord>,
    /// Zoomed or in full screen at the last event.
    zoomed: bool,
    /// When the next write is due.
    due: Option<Instant>,
    /// The due write is a zoom's or an un-zoom's, which later frames do not
    /// push back.
    at_once: bool,
}

impl Recorder {
    /// `launched` is the record of the frame the window was built at, zoomed
    /// if the launch zooms it, and `on_disk` the one the launch read.
    pub fn new(launched: Option<WindowRecord>, on_disk: Option<WindowRecord>) -> Self {
        Self {
            // The window is built un-zoomed and zoomed after (D6), so a zoomed
            // launch's zoom arrives as a zoom, keeping the launched frame.
            zoomed: false,
            settled: launched.clone(),
            latest: launched,
            written: on_disk,
            due: None,
            at_once: false,
        }
    }

    /// A move or a resize, at `now`.
    pub fn observe(&mut self, seen: Observed, displays: &[Display], now: Instant) {
        let zoomed = seen.zoomed || seen.full_screen;
        match (self.zoomed, zoomed) {
            (false, true) => {
                if let Some(settled) = &self.settled {
                    let record = WindowRecord {
                        zoomed: true,
                        ..settled.clone()
                    };
                    self.settled = Some(record.clone());
                    self.latest = Some(record);
                    self.schedule(now, true);
                }
            }
            (true, true) => {}
            (was_zoomed, false) => {
                let Some(record) = record_for(seen.outer, seen.title_bar, false, displays) else {
                    return;
                };
                self.latest = Some(record);
                if was_zoomed {
                    self.schedule(now, true);
                } else {
                    self.schedule(now + DEBOUNCE, false);
                }
            }
        }
        self.zoomed = zoomed;
    }

    /// When the next write is due, if one is.
    pub fn due(&self) -> Option<Instant> {
        self.due
    }

    /// The record to write, if one is due by `now` and the file is behind it.
    /// Taking it clears the due write whether or not the write then succeeds:
    /// a failed write is dropped, and the exit write tries again.
    pub fn take_due(&mut self, now: Instant) -> Option<WindowRecord> {
        if self.due.is_none_or(|due| due > now) {
            return None;
        }
        self.due = None;
        self.at_once = false;
        self.settled = self.latest.clone();
        self.unwritten()
    }

    /// The record in memory, if the file is behind it: the exit write.
    pub fn unwritten(&self) -> Option<WindowRecord> {
        self.latest
            .as_ref()
            .filter(|latest| self.written.as_ref() != Some(*latest))
            .cloned()
    }

    /// The file now holds `record`.
    pub fn written(&mut self, record: WindowRecord) {
        self.written = Some(record);
    }

    fn schedule(&mut self, at: Instant, at_once: bool) {
        // A zoom's write still waiting runs first and takes the latest record.
        if self.at_once && self.due.is_some() {
            return;
        }
        self.due = Some(at);
        self.at_once = at_once;
    }
}

/// The one record, kept in `window-state.json` in the app data folder.
pub struct WindowStateStore {
    path: PathBuf,
    record: Mutex<Option<WindowRecord>>,
}

impl WindowStateStore {
    /// Reads the file, and **never fails**, as `PreferencesStore::load` does:
    /// the worst a lost record costs is a first launch's frame. A file that
    /// does not parse, or is a version this build does not read, is moved
    /// aside rather than read or overwritten.
    pub fn load(app_data_dir: &Path) -> Self {
        let path = app_data_dir.join("window-state.json");
        let _ = fs::create_dir_all(app_data_dir);
        let record = match fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice::<WindowRecord>(&bytes) {
                Ok(record) if record.version == RECORD_VERSION => Some(record),
                _ => {
                    let _ = fs::rename(&path, path.with_extension("invalid.json"));
                    None
                }
            },
            // Absent is the ordinary first launch, and unreadable degrades the
            // same way.
            Err(_) => None,
        };
        Self {
            path,
            record: Mutex::new(record),
        }
    }

    /// The record as last loaded or written: what the exit write saves (D5).
    pub fn record(&self) -> Option<WindowRecord> {
        self.record.lock().clone()
    }

    /// Writes the record. The lock is held across the file write, as
    /// `PreferencesStore::write` holds it, so memory and the file never hold
    /// two different records. A failure is returned, never a panic; D5's
    /// callers drop it.
    pub fn write(&self, record: WindowRecord) -> AppResult<()> {
        let mut held = self.record.lock();
        let bytes = serde_json::to_vec_pretty(&record).map_err(|error| {
            AppError::new(
                ErrorCode::Internal,
                format!("The window's place could not be serialized: {error}"),
                false,
            )
        })?;
        atomic_write(WINDOW_STATE_ACTION, &self.path, &bytes)?;
        *held = Some(record);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    const TB: f64 = 28.0;

    fn frame(x: f64, y: f64, width: f64, height: f64) -> Frame {
        Frame {
            x,
            y,
            width,
            height,
        }
    }

    /// A display with a 25-point menu bar on top and nothing else taken.
    fn display(name: &str, x: f64, y: f64, width: f64, height: f64, main: bool) -> Display {
        Display {
            name: name.to_owned(),
            frame: frame(x, y, width, height),
            work_area: frame(x, y + 25.0, width, height - 25.0),
            main,
        }
    }

    /// The built-in display of a 14" MacBook Pro.
    fn laptop() -> Display {
        display("Built-in Retina Display", 0.0, 0.0, 1512.0, 982.0, true)
    }

    fn record(outer: Frame, zoomed: bool, on: &Display) -> WindowRecord {
        WindowRecord {
            version: RECORD_VERSION,
            frame: outer,
            title_bar: TB,
            zoomed,
            display: SavedDisplay {
                name: on.name.clone(),
                x: on.frame.x,
                y: on.frame.y,
                width: on.frame.width,
                height: on.frame.height,
            },
        }
    }

    fn launch(saved: Option<&WindowRecord>, displays: &[Display]) -> Launch {
        launch_frame(saved, displays, MINIMUM_CONTENT).expect("a display is connected")
    }

    fn inside(outer: &Frame, area: &Frame) -> bool {
        outer.x >= area.x
            && outer.y >= area.y
            && outer.right() <= area.right()
            && outer.bottom() <= area.bottom()
    }

    // The constants are copies of `tauri.conf.json`'s `main` window; this
    // fails if the two part.
    #[test]
    fn the_configured_and_minimum_sizes_are_the_main_windows_in_tauri_conf() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let main = conf["app"]["windows"]
            .as_array()
            .unwrap()
            .iter()
            .find(|window| window["label"] == "main")
            .unwrap();
        assert_eq!(main["width"].as_f64(), Some(CONFIGURED_CONTENT.width));
        assert_eq!(main["height"].as_f64(), Some(CONFIGURED_CONTENT.height));
        assert_eq!(main["minWidth"].as_f64(), Some(MINIMUM_CONTENT.width));
        assert_eq!(main["minHeight"].as_f64(), Some(MINIMUM_CONTENT.height));
    }

    // --- launch_frame, the spec's table ---

    #[test]
    fn no_record_fills_the_main_display_from_the_configured_size_centred() {
        let external = display("DELL U2723QE", 1512.0, -400.0, 2560.0, 1440.0, false);
        let displays = [external, laptop()];

        let launch = launch(None, &displays);

        assert!(launch.zoomed);
        assert_eq!(launch.title_bar, FIRST_LAUNCH_TITLE_BAR);
        // 1180 × (780 + 0), centred in the laptop's 1512 × 957 usable area.
        assert_eq!(launch.frame, frame(166.0, 25.0 + 88.5, 1180.0, 780.0));
        assert_eq!(launch.inner_size(), CONFIGURED_CONTENT);
    }

    #[test]
    fn no_record_on_a_small_main_display_is_clamped_and_moved_inside_then_zoomed() {
        // 1280×800 with a 25-point menu bar and a 70-point Dock: 705 usable.
        let small = Display {
            name: "Built-in Display".to_owned(),
            frame: frame(0.0, 0.0, 1280.0, 800.0),
            work_area: frame(0.0, 25.0, 1280.0, 705.0),
            main: true,
        };

        let launch = launch(None, std::slice::from_ref(&small));

        assert!(launch.zoomed);
        assert_eq!(launch.frame, frame(50.0, 25.0, 1180.0, 705.0));
        assert!(inside(&launch.frame, &small.work_area));
    }

    #[test]
    fn a_saved_display_that_is_gone_falls_back_to_the_main_display_zoomed() {
        let gone = display("LG UltraFine", 1512.0, 0.0, 2560.0, 1440.0, false);
        let saved = record(frame(1700.0, 200.0, 1400.0, 900.0), false, &gone);

        let launch = launch(Some(&saved), &[laptop()]);

        assert!(launch.zoomed);
        assert!(inside(&launch.frame, &laptop().work_area));
        assert_eq!(launch.inner_size(), CONFIGURED_CONTENT);
    }

    #[test]
    fn a_saved_frame_comes_back_where_it_was() {
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), false, &laptop());

        let launch = launch(Some(&saved), &[laptop()]);

        assert_eq!(
            launch,
            Launch {
                frame: frame(120.0, 80.0, 1100.0, 760.0),
                title_bar: TB,
                zoomed: false,
                area: laptop().work_area,
            }
        );
    }

    #[test]
    fn two_same_named_displays_resolve_to_the_one_nearest_the_saved_origin() {
        let left = display("DELL U2723QE", 1512.0, 0.0, 2560.0, 1440.0, false);
        let right = display("DELL U2723QE", 4072.0, 0.0, 2560.0, 1440.0, false);
        let saved = record(frame(4200.0, 100.0, 1400.0, 900.0), false, &right);

        let launch = launch(Some(&saved), &[laptop(), left, right.clone()]);

        assert_eq!(launch.frame, frame(4200.0, 100.0, 1400.0, 900.0));
    }

    #[test]
    fn a_frame_spanning_two_displays_is_saved_against_the_one_holding_most_of_it() {
        let external = display("DELL U2723QE", 1512.0, 0.0, 2560.0, 1440.0, false);
        let displays = [laptop(), external.clone()];
        // 300 points on the laptop, 900 on the external.
        let spanning = frame(1212.0, 100.0, 1200.0, 800.0);

        let saved = record_for(spanning, TB, false, &displays).unwrap();
        assert_eq!(saved.display.name, external.name);

        let launch = launch(Some(&saved), &displays);
        assert_eq!(launch.frame, frame(1512.0, 100.0, 1200.0, 800.0));
        assert!(inside(&launch.frame, &external.work_area));
    }

    #[test]
    fn a_spanning_frame_split_evenly_goes_to_the_display_holding_its_top_left() {
        let external = display("DELL U2723QE", 1512.0, 0.0, 2560.0, 1440.0, false);
        let displays = [external, laptop()];
        let even = frame(912.0, 100.0, 1200.0, 800.0);

        let saved = record_for(even, TB, false, &displays).unwrap();

        assert_eq!(saved.display.name, laptop().name);
    }

    #[test]
    fn a_display_moved_in_the_arrangement_carries_the_window_with_it() {
        let before = display("DELL U2723QE", 1512.0, 0.0, 2560.0, 1440.0, false);
        let after = display("DELL U2723QE", -2560.0, 0.0, 2560.0, 1440.0, false);
        let saved = record(frame(1712.0, 200.0, 1400.0, 900.0), false, &before);

        let launch = launch(Some(&saved), &[laptop(), after]);

        assert_eq!(launch.frame, frame(-2360.0, 200.0, 1400.0, 900.0));
    }

    #[test]
    fn a_display_at_a_new_resolution_is_the_same_display_and_the_frame_is_clamped() {
        let before = display("DELL U2723QE", 1512.0, 0.0, 2560.0, 1440.0, false);
        let after = display("DELL U2723QE", 1512.0, 0.0, 1920.0, 1080.0, false);
        let saved = record(frame(1612.0, 100.0, 2400.0, 1300.0), false, &before);

        let launch = launch(Some(&saved), &[laptop(), after.clone()]);

        assert_eq!(launch.frame, after.work_area);
        assert!(!launch.zoomed);
    }

    #[test]
    fn a_frame_on_the_part_of_a_display_that_disappeared_is_pulled_back_inside() {
        let before = display("DELL U2723QE", 1512.0, 0.0, 2560.0, 1440.0, false);
        // Now ends at x = 3432.
        let after = display("DELL U2723QE", 1512.0, 0.0, 1920.0, 1080.0, false);
        let saved = record(frame(3500.0, 200.0, 800.0, 700.0), false, &before);

        let launch = launch(Some(&saved), &[laptop(), after.clone()]);

        assert_eq!(launch.frame, frame(3432.0 - 800.0, 200.0, 800.0, 700.0));
        assert!(inside(&launch.frame, &after.work_area));
    }

    #[test]
    fn a_title_bar_saved_off_the_top_or_either_side_is_moved_inside() {
        let area = laptop().work_area;
        for (off, expected) in [
            (
                frame(200.0, -40.0, 1000.0, 700.0),
                frame(200.0, 25.0, 1000.0, 700.0),
            ),
            (
                frame(-300.0, 100.0, 1000.0, 700.0),
                frame(0.0, 100.0, 1000.0, 700.0),
            ),
            (
                frame(900.0, 100.0, 1000.0, 700.0),
                frame(512.0, 100.0, 1000.0, 700.0),
            ),
        ] {
            let saved = record(off, false, &laptop());

            let launch = launch(Some(&saved), &[laptop()]);

            assert_eq!(launch.frame, expected, "saved at {off:?}");
            assert!(inside(&launch.frame, &area));
        }
    }

    #[test]
    fn a_frame_larger_than_the_display_is_clamped_to_its_usable_area() {
        let saved = record(frame(-50.0, -50.0, 3000.0, 2000.0), false, &laptop());

        let launch = launch(Some(&saved), &[laptop()]);

        assert_eq!(launch.frame, laptop().work_area);
    }

    #[test]
    fn a_frame_smaller_than_the_minimum_is_grown_to_the_minimum_frame() {
        let saved = record(frame(100.0, 100.0, 400.0, 300.0), false, &laptop());

        let launch = launch(Some(&saved), &[laptop()]);

        assert_eq!(launch.frame, frame(100.0, 100.0, 760.0, 620.0 + TB));
        assert_eq!(launch.inner_size(), MINIMUM_CONTENT);
    }

    #[test]
    fn on_a_display_smaller_than_the_minimum_the_minimum_wins_at_the_top_left() {
        let tiny = display("Sidecar Display", 0.0, 0.0, 700.0, 500.0, true);
        let saved = record(frame(50.0, 60.0, 900.0, 800.0), false, &tiny);

        let launch = launch(Some(&saved), std::slice::from_ref(&tiny));

        assert_eq!(launch.frame, frame(0.0, 25.0, 760.0, 620.0 + TB));
    }

    #[test]
    fn a_zoomed_record_restores_its_un_zoomed_frame_and_zooms() {
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), true, &laptop());

        let launch = launch(Some(&saved), &[laptop()]);

        assert!(launch.zoomed);
        assert_eq!(launch.frame, frame(120.0, 80.0, 1100.0, 760.0));
    }

    /// Full screen is recorded as `zoomed: true` (story 4), so there is no
    /// full-screen flag to restore: it comes back zoomed, not in a Space.
    #[test]
    fn a_record_saved_from_full_screen_comes_back_zoomed() {
        let full_screen = laptop().frame;
        let un_zoomed = frame(120.0, 80.0, 1100.0, 760.0);
        let saved = record_for(un_zoomed, TB, true, &[laptop()]).unwrap();
        assert_eq!(saved.frame, un_zoomed);
        assert_ne!(saved.frame, full_screen);

        let launch = launch(Some(&saved), &[laptop()]);

        assert!(launch.zoomed);
        assert_eq!(launch.frame, un_zoomed);
    }

    /// Everything is logical points, so a scale change alone (the same panel
    /// switched from 2x to 1x reports twice the points) neither doubles nor
    /// halves the window.
    #[test]
    fn a_scale_factor_change_neither_doubles_nor_halves_the_window() {
        let at_2x = display("Built-in Retina Display", 0.0, 0.0, 1512.0, 982.0, true);
        let at_1x = display("Built-in Retina Display", 0.0, 0.0, 3024.0, 1964.0, true);
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), false, &at_2x);

        let launch = launch(Some(&saved), &[at_1x]);

        assert_eq!(launch.frame, frame(120.0, 80.0, 1100.0, 760.0));
    }

    /// D3's round trip: record → `launch_frame` → the builder's `position` and
    /// `inner_size` → the outer frame a window built so reports (content plus
    /// `title_bar`) → a record → the store → a load. Done twice, nothing drifts
    /// by a title bar.
    #[test]
    fn two_round_trips_through_the_builder_and_the_store_do_not_drift() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let displays = [laptop()];
        let first = record(frame(120.0, 80.0, 1100.0, 760.0), false, &laptop());
        WindowStateStore::load(&app_data)
            .write(first.clone())
            .unwrap();

        let mut launches = Vec::new();
        for _ in 0..2 {
            let store = WindowStateStore::load(&app_data);
            let saved = store.record().unwrap();
            assert_eq!(saved, first);

            let launch = launch(Some(&saved), &displays);
            let (x, y) = launch.position();
            let content = launch.inner_size();
            let reported = frame(x, y, content.width, content.height + TB);

            store
                .write(record_for(reported, TB, false, &displays).unwrap())
                .unwrap();
            launches.push(launch);
        }

        assert_eq!(launches[0], launches[1]);
        assert_eq!(
            WindowStateStore::load(&app_data).record(),
            Some(first.clone())
        );
    }

    /// 9.24: with no display there is no frame to decide, so the wiring takes
    /// D6's default path (no position) rather than a frame at the origin.
    #[test]
    fn with_no_display_connected_nothing_is_decided() {
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), true, &laptop());

        assert_eq!(launch_frame(None, &[], MINIMUM_CONTENT), None);
        assert_eq!(launch_frame(Some(&saved), &[], MINIMUM_CONTENT), None);
    }

    #[test]
    fn the_launch_carries_the_usable_area_a_zoom_fills() {
        let external = display("DELL U2723QE", 1512.0, -400.0, 2560.0, 1440.0, false);
        let saved = record(frame(1700.0, 200.0, 1400.0, 900.0), true, &external);

        let restored = launch(Some(&saved), &[laptop(), external.clone()]);
        let first = launch(None, &[external.clone(), laptop()]);

        assert_eq!(restored.area, external.work_area);
        assert_eq!(first.area, laptop().work_area);
    }

    #[test]
    fn a_monitor_in_physical_pixels_is_read_back_in_logical_points() {
        // An external display at 2x, right of a 1512-point laptop.
        let read = display_from_physical(
            "Monitor #1".to_owned(),
            2.0,
            (3024, -800, 5120, 2880),
            (3024, -750, 5120, 2830),
            false,
        );

        assert_eq!(read.frame, frame(1512.0, -400.0, 2560.0, 1440.0));
        assert_eq!(read.work_area, frame(1512.0, -375.0, 2560.0, 1415.0));
    }

    // --- the store, as `preferences.rs` is tested ---

    #[test]
    fn a_record_written_by_one_process_is_read_by_the_next() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), true, &laptop());

        WindowStateStore::load(&app_data)
            .write(saved.clone())
            .unwrap();

        assert_eq!(WindowStateStore::load(&app_data).record(), Some(saved));
    }

    #[test]
    fn a_first_launch_reads_no_record_rather_than_failing() {
        let temp = tempfile::tempdir().unwrap();

        let store = WindowStateStore::load(&temp.path().join("app-support"));

        assert_eq!(store.record(), None);
    }

    #[test]
    fn a_record_that_does_not_parse_is_moved_aside_rather_than_overwritten() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        fs::create_dir_all(&app_data).unwrap();
        fs::write(app_data.join("window-state.json"), b"{ frame: wide, ").unwrap();

        let store = WindowStateStore::load(&app_data);
        assert_eq!(store.record(), None);
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), false, &laptop());
        store.write(saved.clone()).unwrap();

        let kept = fs::read_to_string(app_data.join("window-state.invalid.json")).unwrap();
        assert_eq!(kept, "{ frame: wide, ");
        assert_eq!(WindowStateStore::load(&app_data).record(), Some(saved));
    }

    #[test]
    fn a_record_of_another_version_is_treated_as_unreadable() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        fs::create_dir_all(&app_data).unwrap();
        let mut other = record(frame(120.0, 80.0, 1100.0, 760.0), false, &laptop());
        other.version = 2;
        fs::write(
            app_data.join("window-state.json"),
            serde_json::to_vec(&other).unwrap(),
        )
        .unwrap();

        let store = WindowStateStore::load(&app_data);

        assert_eq!(store.record(), None);
        assert!(app_data.join("window-state.invalid.json").exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_write_returns_an_error_rather_than_panicking() {
        use std::os::unix::fs::PermissionsExt;

        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let store = WindowStateStore::load(&app_data);
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), false, &laptop());

        fs::set_permissions(&app_data, fs::Permissions::from_mode(0o555)).unwrap();
        let result = store.write(saved);
        fs::set_permissions(&app_data, fs::Permissions::from_mode(0o755)).unwrap();

        let error = result.unwrap_err();
        assert!(!error.message.contains("ticket"));
        assert_eq!(store.record(), None);
    }

    // --- D5: when the record is written, over a fake clock ---

    const MS: Duration = Duration::from_millis(1);

    /// A plain window at `outer` on the laptop, title bar measured as `TB`.
    fn plain(outer: Frame) -> Observed {
        Observed {
            outer,
            title_bar: TB,
            zoomed: false,
            full_screen: false,
        }
    }

    fn zoomed(outer: Frame) -> Observed {
        Observed {
            zoomed: true,
            ..plain(outer)
        }
    }

    fn full_screen(outer: Frame) -> Observed {
        Observed {
            full_screen: true,
            title_bar: 0.0,
            ..plain(outer)
        }
    }

    /// The recorder a launch at `launched` leaves, with `launched` on disk.
    fn launched_at(launched: Frame, zoomed: bool) -> Recorder {
        let saved = record(launched, zoomed, &laptop());
        let mut recorder = Recorder::new(Some(saved.clone()), Some(saved));
        if zoomed {
            // The launch's own zoom (D6), which the file already holds.
            let now = Instant::now();
            recorder.observe(self::zoomed(laptop().work_area), &[laptop()], now);
            assert_eq!(recorder.take_due(now), None);
        }
        recorder
    }

    /// What the worker would write at `now`, marked written as a good write
    /// marks it.
    fn write_due(recorder: &mut Recorder, now: Instant) -> Option<WindowRecord> {
        let record = recorder.take_due(now)?;
        recorder.written(record.clone());
        Some(record)
    }

    #[test]
    fn a_drag_is_written_once_500ms_after_its_last_move() {
        let t0 = Instant::now();
        let mut recorder = launched_at(frame(120.0, 80.0, 1100.0, 760.0), false);

        for step in 0..10u32 {
            let x = 120.0 + f64::from(step) * 10.0;
            recorder.observe(
                plain(frame(x, 80.0, 1100.0, 760.0)),
                &[laptop()],
                t0 + MS * (step * 50),
            );
        }
        let last = t0 + MS * 450;

        assert_eq!(recorder.due(), Some(last + DEBOUNCE));
        assert_eq!(write_due(&mut recorder, last + MS * 499), None);
        let written = write_due(&mut recorder, last + DEBOUNCE).unwrap();
        assert_eq!(written.frame, frame(210.0, 80.0, 1100.0, 760.0));
        assert!(!written.zoomed);
        assert_eq!(recorder.due(), None);
        assert_eq!(write_due(&mut recorder, last + DEBOUNCE * 4), None);
    }

    #[test]
    fn a_resize_reads_the_outer_frame_and_the_measured_title_bar() {
        let t0 = Instant::now();
        let mut recorder = launched_at(frame(120.0, 80.0, 1100.0, 760.0), false);

        recorder.observe(plain(frame(120.0, 80.0, 1300.0, 860.0)), &[laptop()], t0);

        let written = write_due(&mut recorder, t0 + DEBOUNCE).unwrap();
        assert_eq!(written.frame, frame(120.0, 80.0, 1300.0, 860.0));
        assert_eq!(written.title_bar, TB);
        assert_eq!(written.display.name, laptop().name);
    }

    /// A move that ends where the window already was writes nothing.
    #[test]
    fn a_frame_the_file_already_holds_is_not_written_again() {
        let t0 = Instant::now();
        let at = frame(120.0, 80.0, 1100.0, 760.0);
        let mut recorder = launched_at(at, false);

        recorder.observe(plain(at), &[laptop()], t0);

        assert_eq!(write_due(&mut recorder, t0 + DEBOUNCE), None);
        assert_eq!(recorder.unwritten(), None);
    }

    /// The zoomed skip: a zoom is written at once, with the un-zoomed frame
    /// the green button returns to, and nothing while zoomed moves that frame.
    #[test]
    fn a_zoom_is_written_at_once_and_keeps_the_frame_the_green_button_returns_to() {
        let t0 = Instant::now();
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let mut recorder = launched_at(before, false);

        recorder.observe(zoomed(laptop().work_area), &[laptop()], t0);

        assert_eq!(recorder.due(), Some(t0));
        let written = write_due(&mut recorder, t0).unwrap();
        assert!(written.zoomed);
        assert_eq!(written.frame, before);

        // Moves and resizes while zoomed are not recorded at all.
        recorder.observe(zoomed(laptop().work_area), &[laptop()], t0 + MS * 100);
        recorder.observe(
            zoomed(frame(0.0, 25.0, 1400.0, 900.0)),
            &[laptop()],
            t0 + MS * 200,
        );
        assert_eq!(recorder.due(), None);
        assert_eq!(recorder.unwritten(), None);
    }

    /// The zoom animates through frames AppKit does not call zoomed; the frame
    /// kept is the one the window had settled at before them.
    #[test]
    fn the_zoom_animation_s_frames_are_not_kept_as_the_un_zoomed_frame() {
        let t0 = Instant::now();
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let mut recorder = launched_at(before, false);

        recorder.observe(plain(frame(80.0, 60.0, 1250.0, 840.0)), &[laptop()], t0);
        recorder.observe(
            plain(frame(40.0, 40.0, 1380.0, 900.0)),
            &[laptop()],
            t0 + MS * 16,
        );
        recorder.observe(zoomed(laptop().work_area), &[laptop()], t0 + MS * 32);

        let written = write_due(&mut recorder, t0 + MS * 32).unwrap();
        assert!(written.zoomed);
        assert_eq!(written.frame, before);
    }

    #[test]
    fn an_un_zoom_is_written_at_once_with_the_frame_it_returns_to() {
        let t0 = Instant::now();
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let mut recorder = launched_at(before, true);

        recorder.observe(plain(before), &[laptop()], t0);

        assert_eq!(recorder.due(), Some(t0));
        let written = write_due(&mut recorder, t0).unwrap();
        assert!(!written.zoomed);
        assert_eq!(written.frame, before);
    }

    /// An un-zoom's at-once write is not pushed back by the animation frames
    /// that follow it; it takes the latest of them when it runs.
    #[test]
    fn frames_after_an_un_zoom_do_not_delay_its_write() {
        let t0 = Instant::now();
        let mut recorder = launched_at(frame(120.0, 80.0, 1100.0, 760.0), true);

        recorder.observe(plain(frame(60.0, 50.0, 1300.0, 850.0)), &[laptop()], t0);
        recorder.observe(
            plain(frame(120.0, 80.0, 1100.0, 760.0)),
            &[laptop()],
            t0 + MS * 16,
        );

        assert_eq!(recorder.due(), Some(t0));
        let written = write_due(&mut recorder, t0 + MS * 16).unwrap();
        assert_eq!(written.frame, frame(120.0, 80.0, 1100.0, 760.0));
        assert!(!written.zoomed);
    }

    /// Full screen is saved as zoomed (story 4), at once, and its frame and
    /// title bar, which is the whole display with no title bar (9.22), are
    /// never recorded.
    #[test]
    fn full_screen_is_written_at_once_as_zoomed_and_never_measured() {
        let t0 = Instant::now();
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let mut recorder = launched_at(before, false);

        recorder.observe(full_screen(laptop().frame), &[laptop()], t0);
        recorder.observe(full_screen(laptop().frame), &[laptop()], t0 + MS * 700);

        let written = write_due(&mut recorder, t0 + MS * 700).unwrap();
        assert!(written.zoomed);
        assert_eq!(written.frame, before);
        assert_eq!(written.title_bar, TB);
        assert_eq!(recorder.due(), None);
    }

    /// Leaving full screen back to a plain window is an un-zoom.
    #[test]
    fn leaving_full_screen_is_written_at_once() {
        let t0 = Instant::now();
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let mut recorder = launched_at(before, false);
        recorder.observe(full_screen(laptop().frame), &[laptop()], t0);
        write_due(&mut recorder, t0).unwrap();

        recorder.observe(plain(before), &[laptop()], t0 + MS * 900);

        let written = write_due(&mut recorder, t0 + MS * 900).unwrap();
        assert!(!written.zoomed);
        assert_eq!(written.frame, before);
    }

    /// The exit write (D5): from the record in memory, only if the file is
    /// behind it, so a quit inside the debounce still saves the last move.
    #[test]
    fn a_quit_inside_the_debounce_writes_the_last_move() {
        let t0 = Instant::now();
        let mut recorder = launched_at(frame(120.0, 80.0, 1100.0, 760.0), false);
        recorder.observe(plain(frame(300.0, 90.0, 1100.0, 760.0)), &[laptop()], t0);

        let at_exit = recorder.unwritten().unwrap();

        assert_eq!(at_exit.frame, frame(300.0, 90.0, 1100.0, 760.0));
        recorder.written(at_exit);
        assert_eq!(recorder.unwritten(), None);
    }

    /// A zoomed launch's own events, the queued move to the decided frame and
    /// then the zoom, write nothing when the file already holds that launch.
    #[test]
    fn a_zoomed_launch_s_own_move_and_zoom_write_nothing() {
        let t0 = Instant::now();
        let at = frame(120.0, 80.0, 1100.0, 760.0);
        let saved = record(at, true, &laptop());
        let mut recorder = Recorder::new(Some(saved.clone()), Some(saved));

        recorder.observe(plain(at), &[laptop()], t0);
        recorder.observe(zoomed(laptop().work_area), &[laptop()], t0 + MS * 20);

        assert_eq!(write_due(&mut recorder, t0 + MS * 20), None);
        assert_eq!(write_due(&mut recorder, t0 + DEBOUNCE * 2), None);
        assert_eq!(recorder.unwritten(), None);
    }

    /// A first launch has nothing on disk; quitting it untouched writes the
    /// frame it was launched at, zoomed.
    #[test]
    fn a_first_launch_quit_untouched_writes_its_launch_frame() {
        let launch = launch(None, &[laptop()]);
        let launched = record_for(launch.frame, launch.title_bar, launch.zoomed, &[laptop()]);
        let recorder = Recorder::new(launched.clone(), None);

        assert_eq!(recorder.unwritten(), launched);
        assert!(recorder.unwritten().unwrap().zoomed);
    }

    /// A failed write is dropped, not retried in a loop, and the exit write
    /// still sees the file behind.
    #[test]
    fn a_failed_write_leaves_the_record_unwritten_for_the_exit() {
        let t0 = Instant::now();
        let mut recorder = launched_at(frame(120.0, 80.0, 1100.0, 760.0), false);
        recorder.observe(plain(frame(300.0, 90.0, 1100.0, 760.0)), &[laptop()], t0);

        // The worker takes it and the write fails: `written` is not called.
        assert!(recorder.take_due(t0 + DEBOUNCE).is_some());

        assert_eq!(recorder.due(), None);
        assert_eq!(
            recorder.unwritten().map(|record| record.frame),
            Some(frame(300.0, 90.0, 1100.0, 760.0))
        );
    }

    /// With no display reported there is no record to take; the event is
    /// dropped rather than saved against nothing.
    #[test]
    fn a_move_with_no_display_reported_records_nothing() {
        let t0 = Instant::now();
        let mut recorder = launched_at(frame(120.0, 80.0, 1100.0, 760.0), false);

        recorder.observe(plain(frame(300.0, 90.0, 1100.0, 760.0)), &[], t0);

        assert_eq!(recorder.due(), None);
        assert_eq!(recorder.unwritten(), None);
    }
}
