//! Where a window comes back after a relaunch.
//!
//! None of it touches Tauri. [`launch_frame`] decides the frame, and whether
//! to maximize, from what was saved and the displays connected now.
//! [`record_for`] turns the frame a window reports into the record that is
//! saved. [`Recorder`] decides when that record is written, over a clock its
//! caller passes in. [`WindowStateStore`] keeps the record in
//! `window-state.json`. Building the window at the frame is `launch`'s work,
//! and feeding the recorder its events and writing what it hands back is
//! `record`'s.
//!
//! **Why a file, and why Rust reads it.** The frame must be applied before the
//! window is shown and before its webview has loaded, so the webview never
//! sees it and cannot be the one to keep it.
//!
//! Every number here is in **logical points**, so a display whose scale
//! changes does not double or halve the window. `frame` is always the window's
//! **outer** frame, title bar and borders included, which is what a move
//! reports. A window is built from its content size, which is the frame less
//! the title bar and the borders. Keeping the two apart is what stops a
//! relaunch from growing or shrinking the window by a title bar each time.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use longshell_core::{atomic_write, atomic_write_at_exit, AppNames, Error, ErrorCode, Result};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

/// What a failed write says the person was doing.
const WINDOW_STATE_ACTION: &str = "Saving where the window is";

/// The only shape of record this build reads. Any other is a first launch.
pub const RECORD_VERSION: u32 = 1;

/// Outer height minus content height, used only when nothing has been
/// measured yet. It is 0 because that is what macOS measures: Tauri builds a
/// visible title bar there with a full-size content view, so the content is
/// the whole frame. On a system whose title bar is outside the content, a
/// first launch is the configured content size and the first move measures
/// the rest.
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
    /// The usable part: inside a menu bar, a dock or a taskbar.
    pub work_area: Frame,
    /// The system's primary display.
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

/// `window-state.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WindowRecord {
    pub version: u32,
    /// The outer frame the window has when it is not maximized.
    pub frame: Frame,
    /// Outer height minus content height, measured when the record was taken.
    pub title_bar: f64,
    /// Outer width minus content width, measured the same way. It is 0 on
    /// macOS, and a record that holds 0 is written without it, so the file a
    /// Mac writes is the file it always wrote.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub side_borders: f64,
    /// Maximized, or in full screen, which comes back maximized. The file has
    /// always called this `zoomed`, which is the macOS word for it.
    #[serde(rename = "zoomed")]
    pub maximized: bool,
    pub display: SavedDisplay,
}

fn is_zero(value: &f64) -> bool {
    *value == 0.0
}

/// What the app decides about its own window.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rules {
    /// The content size a first launch opens at.
    pub configured: Size,
    /// The smallest content size the window may have.
    pub minimum: Size,
    /// Whether a first launch opens maximized. A window whose saved display
    /// is gone opens as a first launch does.
    pub first_launch_maximized: bool,
}

/// What a launch found of the saved record.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Saved {
    /// Nothing was saved, or what was saved could not be read.
    None,
    /// The record was saved on a display that is connected now.
    Restored,
    /// The record was saved on a display that is gone, so the window opens on
    /// one that is there.
    DisplayGone,
}

/// What the window is built at.
#[derive(Clone, Debug, PartialEq)]
pub struct Launch {
    /// The outer frame, title bar included, before it is maximized.
    pub frame: Frame,
    pub title_bar: f64,
    pub side_borders: f64,
    pub maximized: bool,
    /// The usable area of the display it opens on: the frame a maximized
    /// window fills.
    pub area: Frame,
    /// The name of the display it opens on.
    pub display: String,
    pub saved: Saved,
}

impl Launch {
    /// The position to build at: the frame's top-left.
    pub fn position(&self) -> (f64, f64) {
        (self.frame.x, self.frame.y)
    }

    /// The content size to build at: the frame less the title bar and the
    /// borders.
    pub fn inner_size(&self) -> Size {
        Size {
            width: self.frame.width - self.side_borders,
            height: self.frame.height - self.title_bar,
        }
    }
}

/// What a launch restored, for the app to read.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Restored {
    /// What the launch found of the saved record.
    pub saved: Saved,
    /// The saved size was given back to the window.
    pub size: bool,
    /// The saved position was given back to the window. It is `false` with a
    /// size that was restored when the system does not let an app place its
    /// own window: the size is restored and the system chooses the place.
    pub position: bool,
    /// The window opened maximized.
    pub maximized: bool,
    /// The display the window was opened on, where one was chosen.
    pub display: Option<String>,
}

impl Restored {
    /// What building a window at `launch` restores. `placed` is whether the
    /// system lets an app place its window.
    pub fn from_launch(launch: &Launch, placed: bool) -> Self {
        let restored = launch.saved == Saved::Restored;
        Self {
            saved: launch.saved,
            size: restored,
            position: restored && placed,
            maximized: launch.maximized,
            display: placed.then(|| launch.display.clone()),
        }
    }

    /// A window opened at the app's configured size, where the system put it.
    pub fn nothing() -> Self {
        Self {
            saved: Saved::None,
            size: false,
            position: false,
            maximized: false,
            display: None,
        }
    }
}

/// Where the window opens, from the saved record, the displays connected now,
/// and the app's rules.
///
/// A matched display always gets the window back inside its usable area, or
/// on Windows within a border of it, so the only fallback to the main display
/// is no record or a display that is gone. With no display at all, which
/// Tauri should never report, nothing is decided: `None` tells the caller to
/// open the window at its configured size with no position.
///
/// **On Windows a window's outer frame is wider than what is drawn.** The
/// borders a window is resized by are invisible there and are part of the
/// frame, so a window drawn flush against the left edge of a display has an
/// outer frame that starts a few points before it. A saved frame may reach
/// that far past the left, right and bottom edges of the usable area, or a
/// window left against an edge would come back a border's width inside it.
/// It is never further than [`MOST_BORDER_OUTSIDE`], whatever the record
/// says its borders are.
pub fn launch_frame(
    saved: Option<&WindowRecord>,
    displays: &[Display],
    rules: &Rules,
) -> Option<Launch> {
    launch_frame_where(saved, displays, rules, cfg!(target_os = "windows"))
}

/// The furthest, in points, a restored frame may reach past an edge of the
/// usable area for a border that is not drawn. A border on Windows is 8
/// points or less. The record is a file, and a damaged one must not open a
/// window mostly off its display.
pub const MOST_BORDER_OUTSIDE: f64 = 16.0;

/// [`launch_frame`], told whether the side borders in an outer frame are
/// invisible ones that may lie outside the usable area.
fn launch_frame_where(
    saved: Option<&WindowRecord>,
    displays: &[Display],
    rules: &Rules,
    invisible_borders: bool,
) -> Option<Launch> {
    let title_bar = saved
        .map(|record| record.title_bar.max(0.0))
        .unwrap_or(FIRST_LAUNCH_TITLE_BAR);
    let side_borders = saved
        .map(|record| record.side_borders.max(0.0))
        .unwrap_or(0.0);
    let minimum_frame = Size {
        width: rules.minimum.width + side_borders,
        height: rules.minimum.height + title_bar,
    };

    let restored = saved.and_then(|record| {
        let display = saved_display(&record.display, displays)?;
        // A display moved in the arrangement carries the window with it.
        let frame = Frame {
            x: record.frame.x + (display.frame.x - record.display.x),
            y: record.frame.y + (display.frame.y - record.display.y),
            ..record.frame
        };
        // The measured borders are one on each side, and the bottom one is as
        // deep. The top of a window has none.
        let outside = if invisible_borders {
            (side_borders / 2.0).min(MOST_BORDER_OUTSIDE)
        } else {
            0.0
        };
        let may_reach = Frame {
            x: display.work_area.x - outside,
            y: display.work_area.y,
            width: display.work_area.width + outside * 2.0,
            height: display.work_area.height + outside,
        };
        Some(Launch {
            frame: fit(frame, &may_reach, minimum_frame),
            title_bar,
            side_borders,
            maximized: record.maximized,
            area: display.work_area,
            display: display.name.clone(),
            saved: Saved::Restored,
        })
    });
    if restored.is_some() {
        return restored;
    }

    // No record, or its display is gone: the main display, the configured
    // size centred.
    let configured = Size {
        width: rules.configured.width + side_borders,
        height: rules.configured.height + title_bar,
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
        side_borders,
        maximized: rules.first_launch_maximized,
        area: *area,
        display: main.name.clone(),
        saved: if saved.is_some() {
            Saved::DisplayGone
        } else {
            Saved::None
        },
    })
}

/// A display as Tauri reports a monitor: its whole frame and its usable area as
/// `(x, y, width, height)` in physical pixels at the monitor's own scale.
/// Dividing by that scale gives back the points the arrangement is laid out
/// in.
pub(crate) fn display_from_physical(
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

/// How far, in points, a built window's outer size may be from the decided
/// one before its content is sized again.
const SAME_SIZE: f64 = 0.5;

/// The content size that gives a built window the outer size that was
/// decided, or `None` if it already has it.
///
/// A window is built at a content size: the decided frame less the title bar
/// and borders that were measured when the frame was saved. A system can
/// build the window with less around its content than that. Windows does
/// when the app has a menu bar, which is part of what was measured and is
/// put on after the window is sized. `built_outer` and `built_content` are
/// the window as it was built, and what lies between them is what the
/// decided size has to hold.
// Only a window that is fitted to its size needs this, and only Windows does.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn content_to_fit(
    decided: Size,
    built_outer: Size,
    built_content: Size,
) -> Option<Size> {
    let off = (built_outer.width - decided.width)
        .abs()
        .max((built_outer.height - decided.height).abs());
    if off.is_nan() || off <= SAME_SIZE {
        return None;
    }
    let content = Size {
        width: decided.width - (built_outer.width - built_content.width),
        height: decided.height - (built_outer.height - built_content.height),
    };
    (content.width.is_finite()
        && content.height.is_finite()
        && content.width > 0.0
        && content.height > 0.0)
        .then_some(content)
}

/// The content size to give a built window whose content is not the size
/// that was asked for, or `None` if it is.
///
/// This is the rule for a first launch, where nothing was measured: the
/// title bar is a guess, so the outer size cannot be the test, and what the
/// app configured is the content. Windows takes the app's menu bar out of
/// the content after the window is sized, and the content comes out short by
/// the menu bar's depth.
// Only a window that is fitted to its size needs this, and only Windows does.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn content_as_asked(asked: Size, built_content: Size) -> Option<Size> {
    let off = (built_content.width - asked.width)
        .abs()
        .max((built_content.height - asked.height).abs());
    if off.is_nan() || off <= SAME_SIZE {
        return None;
    }
    (asked.width.is_finite() && asked.height.is_finite() && asked.width > 0.0 && asked.height > 0.0)
        .then_some(asked)
}

/// The record for a window whose outer frame is `outer`, saved against the
/// display that holds most of it. `None` only with no display at all.
pub(crate) fn record_for(
    outer: Frame,
    title_bar: f64,
    side_borders: f64,
    maximized: bool,
    displays: &[Display],
) -> Option<WindowRecord> {
    let display = holding_display(&outer, displays)?;
    Some(WindowRecord {
        version: RECORD_VERSION,
        frame: outer,
        title_bar,
        side_borders,
        maximized,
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
/// ones the one whose origin is nearest the saved origin. The first wins a
/// tie.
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

/// The display whose frame overlaps `frame` by the most area. A tie goes to
/// the display holding the frame's top-left corner, and failing that to the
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

/// No larger than the usable area and no smaller than the minimum frame, then
/// moved so every edge, the title bar included, is inside it. Where the area
/// is smaller than the minimum, the minimum wins and the frame sits at the
/// area's top-left.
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

/// A move or resize is written this long after the last one, so a drag writes
/// once and a crash loses at most this much.
pub const DEBOUNCE: Duration = Duration::from_millis(500);

/// What the window reports at a move or a resize, in logical points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Observed {
    /// The outer frame, title bar included.
    pub outer: Frame,
    /// Outer height minus content height, as measured at this event.
    pub title_bar: f64,
    /// Outer width minus content width, as measured at this event.
    pub side_borders: f64,
    pub maximized: bool,
    pub full_screen: bool,
    /// Minimized. Some systems keep a minimized window's frame, and Windows
    /// reports a small one parked far off every display.
    pub minimized: bool,
}

/// When the record is written. It holds the record in memory, updated by
/// every event it records, and hands back the record to write when one is
/// due; its caller writes it and says so with [`Recorder::written`]. The clock
/// is the caller's, so the debounce is tested without sleeping.
///
/// - **A move or a resize** of a plain window is due [`DEBOUNCE`] after the
///   last one.
/// - **Maximizing, leaving it and entering full screen** are due at once. Full
///   screen is saved as maximized, and both keep the frame the window had
///   before.
/// - **While maximized or in full screen nothing is recorded**, so neither the
///   frame the window returns to nor the title bar (a full-screen window has
///   none) is ever taken from a maximized window.
/// - **Maximizing keeps the frame the window had settled at**, the one a
///   debounce last went quiet on. A system may animate to the maximized frame
///   through frames it does not yet call maximized; taken as moves, the last
///   of them would be saved as the frame to return to. A real move less than
///   [`DEBOUNCE`] before maximizing is lost with them, and leaving the
///   maximized state records the frame the system returns to.
/// - **While minimized nothing is recorded** and nothing else changes. The
///   frame a minimized window reports is not one a person left it at, and
///   saved, it would bring the window back as a sliver in a corner.
/// - **At exit** the record is written if the file is behind it
///   ([`Recorder::unwritten`]), never read from the window, which may be gone.
pub struct Recorder {
    /// The record as of the last event recorded.
    latest: Option<WindowRecord>,
    /// The record as of the last time it went quiet: what maximizing keeps.
    settled: Option<WindowRecord>,
    /// What the file holds, as far as this process knows.
    written: Option<WindowRecord>,
    /// Maximized or in full screen at the last event.
    maximized: bool,
    /// When the next write is due.
    due: Option<Instant>,
    /// The due write is for maximizing or leaving it, which later frames do
    /// not push back.
    at_once: bool,
}

impl Recorder {
    /// `launched` is the record of the frame the window was built at,
    /// maximized if the launch maximizes it, and `on_disk` the one the launch
    /// read.
    pub fn new(launched: Option<WindowRecord>, on_disk: Option<WindowRecord>) -> Self {
        Self {
            // The window is built plain and maximized after, so the launch's
            // own maximize arrives as one, keeping the launched frame.
            maximized: false,
            settled: launched.clone(),
            latest: launched,
            written: on_disk,
            due: None,
            at_once: false,
        }
    }

    /// A move or a resize, at `now`.
    pub fn observe(&mut self, seen: Observed, displays: &[Display], now: Instant) {
        if seen.minimized {
            return;
        }
        let maximized = seen.maximized || seen.full_screen;
        match (self.maximized, maximized) {
            (false, true) => {
                if let Some(settled) = &self.settled {
                    let record = WindowRecord {
                        maximized: true,
                        ..settled.clone()
                    };
                    self.settled = Some(record.clone());
                    self.latest = Some(record);
                    self.schedule(now, true);
                }
            }
            (true, true) => {}
            (was_maximized, false) => {
                let Some(record) = record_for(
                    seen.outer,
                    seen.title_bar,
                    seen.side_borders,
                    false,
                    displays,
                ) else {
                    return;
                };
                self.latest = Some(record);
                if was_maximized {
                    self.schedule(now, true);
                } else {
                    self.schedule(now + DEBOUNCE, false);
                }
            }
        }
        self.maximized = maximized;
    }

    /// The window as it is read once more when a debounced write comes due.
    ///
    /// Some systems say a window is maximized only after the resize that
    /// maximizing caused, and send no event when they do. That resize was
    /// recorded as a plain one, and written so, the maximized frame would come
    /// back as the frame to return to. Read as maximized here, it is recorded
    /// as maximizing is. Anything else changes nothing.
    pub fn settle(&mut self, seen: Observed, displays: &[Display], now: Instant) {
        if seen.minimized {
            // A move recorded just before the window was minimized is still
            // the frame to keep. Nothing is read from the window now.
            return;
        }
        if !self.maximized && (seen.maximized || seen.full_screen) {
            self.observe(seen, displays, now);
        }
    }

    /// When the next write is due, if one is.
    pub fn due(&self) -> Option<Instant> {
        self.due
    }

    /// The record to write, if one is due by `now` and the file is behind it.
    /// Taking it clears the due write whether or not the write then succeeds:
    /// a failed write is dropped, and the exit write tries again. A write
    /// refused because the app is restarting is the one put back, by
    /// [`refused`](Self::refused).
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

    /// The write taken as due was refused for a time and is due again
    /// [`DEBOUNCE`] after `now`, unless a later one is already waiting.
    pub fn refused(&mut self, now: Instant) {
        if self.due.is_none() {
            self.due = Some(now + DEBOUNCE);
        }
    }

    /// The file now holds `record`.
    pub fn written(&mut self, record: WindowRecord) {
        self.written = Some(record);
    }

    fn schedule(&mut self, at: Instant, at_once: bool) {
        // A maximize's write still waiting runs first and takes the latest
        // record.
        if self.at_once && self.due.is_some() {
            return;
        }
        self.due = Some(at);
        self.at_once = at_once;
    }
}

/// The one record, kept in `window-state.json` in the folder the app names.
pub struct WindowStateStore {
    names: AppNames,
    path: PathBuf,
    record: Mutex<Option<WindowRecord>>,
}

impl WindowStateStore {
    /// Reads the file, and **never fails**: the worst a lost record costs is a
    /// first launch's frame. A file that does not parse, or is a version this
    /// build does not read, is moved aside rather than read or overwritten.
    pub fn load(names: AppNames, folder: &Path) -> Self {
        let path = folder.join("window-state.json");
        let _ = fs::create_dir_all(folder);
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
            names,
            path,
            record: Mutex::new(record),
        }
    }

    /// What the app calls itself, for a message about this file.
    pub fn names(&self) -> &AppNames {
        &self.names
    }

    /// The record as last loaded or written.
    pub fn record(&self) -> Option<WindowRecord> {
        self.record.lock().clone()
    }

    /// Writes the record. The lock is held across the file write, so memory
    /// and the file never hold two different records. A failure is returned,
    /// never a panic.
    ///
    /// While the app holds saves off to restart, this is refused as any save
    /// is, and [`write_at_exit`](Self::write_at_exit) is the one that lands.
    pub fn write(&self, record: WindowRecord) -> Result<()> {
        self.write_by(record, atomic_write)
    }

    /// Writes the record as the app exits. It is one of the app's last
    /// writes, so a restart that holds new saves off does not refuse it, and
    /// the window comes back where it was left. For the exit alone: a
    /// restart does not wait for a write made this way.
    pub fn write_at_exit(&self, record: WindowRecord) -> Result<()> {
        self.write_by(record, atomic_write_at_exit)
    }

    fn write_by(
        &self,
        record: WindowRecord,
        write: fn(&AppNames, &str, &Path, &[u8]) -> Result<()>,
    ) -> Result<()> {
        let mut held = self.record.lock();
        // The foundation has no code for a fault of the program's own, so
        // this one, which a record of numbers and a name cannot cause, is
        // reported as the write that did not happen.
        let bytes = serde_json::to_vec_pretty(&record).map_err(|error| {
            Error::new(
                ErrorCode::Io,
                format!("The window's place could not be serialized: {error}"),
                false,
            )
        })?;
        write(&self.names, WINDOW_STATE_ACTION, &self.path, &bytes)?;
        *held = Some(record);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    // Many names here say "zoom", which is what macOS calls maximizing a
    // window. They are the names these tests have always had.

    const TB: f64 = 28.0;

    const APP: AppNames = AppNames {
        display: "Notes",
        file_tag: "notes",
    };

    const CONFIGURED_CONTENT: Size = Size {
        width: 1180.0,
        height: 780.0,
    };

    const MINIMUM_CONTENT: Size = Size {
        width: 760.0,
        height: 620.0,
    };

    /// An app that opens maximized the first time.
    const RULES: Rules = Rules {
        configured: CONFIGURED_CONTENT,
        minimum: MINIMUM_CONTENT,
        first_launch_maximized: true,
    };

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
            side_borders: 0.0,
            maximized: zoomed,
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
        launch_frame(saved, displays, &RULES).expect("a display is connected")
    }

    fn inside(outer: &Frame, area: &Frame) -> bool {
        outer.x >= area.x
            && outer.y >= area.y
            && outer.right() <= area.right()
            && outer.bottom() <= area.bottom()
    }

    // --- launch_frame ---

    #[test]
    fn no_record_fills_the_main_display_from_the_configured_size_centred() {
        let external = display("DELL U2723QE", 1512.0, -400.0, 2560.0, 1440.0, false);
        let displays = [external, laptop()];

        let launch = launch(None, &displays);

        assert!(launch.maximized);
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

        assert!(launch.maximized);
        assert_eq!(launch.frame, frame(50.0, 25.0, 1180.0, 705.0));
        assert!(inside(&launch.frame, &small.work_area));
    }

    #[test]
    fn a_saved_display_that_is_gone_falls_back_to_the_main_display_zoomed() {
        let gone = display("LG UltraFine", 1512.0, 0.0, 2560.0, 1440.0, false);
        let saved = record(frame(1700.0, 200.0, 1400.0, 900.0), false, &gone);

        let launch = launch(Some(&saved), &[laptop()]);

        assert!(launch.maximized);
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
                side_borders: 0.0,
                maximized: false,
                area: laptop().work_area,
                display: laptop().name,
                saved: Saved::Restored,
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

        let saved = record_for(spanning, TB, 0.0, false, &displays).unwrap();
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

        let saved = record_for(even, TB, 0.0, false, &displays).unwrap();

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
        assert!(!launch.maximized);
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

        assert!(launch.maximized);
        assert_eq!(launch.frame, frame(120.0, 80.0, 1100.0, 760.0));
    }

    /// Full screen is recorded as maximized, so there is no
    /// full-screen flag to restore: it comes back zoomed, not in a Space.
    #[test]
    fn a_record_saved_from_full_screen_comes_back_zoomed() {
        let full_screen = laptop().frame;
        let un_zoomed = frame(120.0, 80.0, 1100.0, 760.0);
        let saved = record_for(un_zoomed, TB, 0.0, true, &[laptop()]).unwrap();
        assert_eq!(saved.frame, un_zoomed);
        assert_ne!(saved.frame, full_screen);

        let launch = launch(Some(&saved), &[laptop()]);

        assert!(launch.maximized);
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

    /// The round trip: record → `launch_frame` → the builder's `position` and
    /// `inner_size` → the outer frame a window built so reports (content plus
    /// `title_bar`) → a record → the store → a load. Done twice, nothing drifts
    /// by a title bar.
    #[test]
    fn two_round_trips_through_the_builder_and_the_store_do_not_drift() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let displays = [laptop()];
        let first = record(frame(120.0, 80.0, 1100.0, 760.0), false, &laptop());
        WindowStateStore::load(APP, &app_data)
            .write(first.clone())
            .unwrap();

        let mut launches = Vec::new();
        for _ in 0..2 {
            let store = WindowStateStore::load(APP, &app_data);
            let saved = store.record().unwrap();
            assert_eq!(saved, first);

            let launch = launch(Some(&saved), &displays);
            let (x, y) = launch.position();
            let content = launch.inner_size();
            let reported = frame(x, y, content.width, content.height + TB);

            store
                .write(record_for(reported, TB, 0.0, false, &displays).unwrap())
                .unwrap();
            launches.push(launch);
        }

        assert_eq!(launches[0], launches[1]);
        assert_eq!(
            WindowStateStore::load(APP, &app_data).record(),
            Some(first.clone())
        );
    }

    /// With no display there is no frame to decide, so the window is opened
    /// with no position rather than at a frame at the origin.
    #[test]
    fn with_no_display_connected_nothing_is_decided() {
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), true, &laptop());

        assert_eq!(launch_frame(None, &[], &RULES), None);
        assert_eq!(launch_frame(Some(&saved), &[], &RULES), None);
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

    // --- the store ---

    #[test]
    fn a_record_written_by_one_process_is_read_by_the_next() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), true, &laptop());

        WindowStateStore::load(APP, &app_data)
            .write(saved.clone())
            .unwrap();

        assert_eq!(WindowStateStore::load(APP, &app_data).record(), Some(saved));
    }

    #[test]
    fn a_first_launch_reads_no_record_rather_than_failing() {
        let temp = tempfile::tempdir().unwrap();

        let store = WindowStateStore::load(APP, &temp.path().join("app-support"));

        assert_eq!(store.record(), None);
    }

    #[test]
    fn a_record_that_does_not_parse_is_moved_aside_rather_than_overwritten() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        fs::create_dir_all(&app_data).unwrap();
        fs::write(app_data.join("window-state.json"), b"{ frame: wide, ").unwrap();

        let store = WindowStateStore::load(APP, &app_data);
        assert_eq!(store.record(), None);
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), false, &laptop());
        store.write(saved.clone()).unwrap();

        let kept = fs::read_to_string(app_data.join("window-state.invalid.json")).unwrap();
        assert_eq!(kept, "{ frame: wide, ");
        assert_eq!(WindowStateStore::load(APP, &app_data).record(), Some(saved));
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

        let store = WindowStateStore::load(APP, &app_data);

        assert_eq!(store.record(), None);
        assert!(app_data.join("window-state.invalid.json").exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_write_returns_an_error_rather_than_panicking() {
        use std::os::unix::fs::PermissionsExt;

        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let store = WindowStateStore::load(APP, &app_data);
        let saved = record(frame(120.0, 80.0, 1100.0, 760.0), false, &laptop());

        fs::set_permissions(&app_data, fs::Permissions::from_mode(0o555)).unwrap();
        let result = store.write(saved);
        fs::set_permissions(&app_data, fs::Permissions::from_mode(0o755)).unwrap();

        let error = result.unwrap_err();
        assert!(
            error.message.starts_with(WINDOW_STATE_ACTION),
            "{}",
            error.message
        );
        assert_eq!(store.record(), None);
    }

    // --- when the record is written, over a fake clock ---

    const MS: Duration = Duration::from_millis(1);

    /// A plain window at `outer` on the laptop, title bar measured as `TB`.
    fn plain(outer: Frame) -> Observed {
        Observed {
            outer,
            title_bar: TB,
            side_borders: 0.0,
            maximized: false,
            full_screen: false,
            minimized: false,
        }
    }

    /// What Windows reports of a minimized window: a sliver, parked far off
    /// every display, with no content.
    fn minimized() -> Observed {
        Observed {
            outer: frame(-32000.0, -32000.0, 160.0, 28.0),
            title_bar: 28.0,
            side_borders: 160.0,
            minimized: true,
            ..plain(frame(0.0, 0.0, 0.0, 0.0))
        }
    }

    fn zoomed(outer: Frame) -> Observed {
        Observed {
            maximized: true,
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
            // The launch's own zoom, which the file already holds.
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
        assert!(!written.maximized);
        assert_eq!(recorder.due(), None);
        assert_eq!(write_due(&mut recorder, last + DEBOUNCE * 4), None);
    }

    // --- A window built with less around its content than was measured ---

    const fn size(width: f64, height: f64) -> Size {
        Size { width, height }
    }

    /// A window built at the decided outer size is left as it is, so a
    /// system that builds the outer size it is asked for sees no second resize.
    #[test]
    fn a_window_built_at_the_decided_size_is_not_sized_again() {
        let decided = size(540.0, 420.0);

        assert_eq!(content_to_fit(decided, decided, size(540.0, 392.0)), None);
        // Half a point is a whole pixel at 2x, and not a difference.
        assert_eq!(
            content_to_fit(decided, size(540.5, 419.5), size(540.0, 392.0)),
            None
        );
    }

    /// The saved title bar held a menu bar 20 points deep. The window was
    /// built without counting it, 20 points short, and then given the menu
    /// bar, which came out of its content.
    #[test]
    fn a_window_built_short_by_its_menu_bar_gets_the_content_that_fills_the_decided_size() {
        let decided = size(540.0, 420.0);
        let built_outer = size(540.0, 400.0);
        let built_content = size(524.0, 341.0);

        let content = content_to_fit(decided, built_outer, built_content).unwrap();

        // What is around the content is unchanged: 16 across and 59 down.
        assert_eq!(content, size(524.0, 361.0));
        assert_eq!(content.width + 16.0, decided.width);
        assert_eq!(content.height + 59.0, decided.height);
    }

    /// The same when the menu bar is put on after the window is read: the
    /// window is brought to the decided size by what is around it then.
    #[test]
    fn a_window_built_short_is_sized_by_what_is_around_its_content_when_read() {
        let content = content_to_fit(size(540.0, 420.0), size(540.0, 400.0), size(524.0, 361.0));

        assert_eq!(content, Some(size(524.0, 381.0)));
    }

    #[test]
    fn a_window_built_too_large_is_brought_back_as_well() {
        let content = content_to_fit(size(540.0, 420.0), size(560.0, 420.0), size(560.0, 392.0));

        assert_eq!(content, Some(size(540.0, 392.0)));
    }

    /// A reading that makes no sense sizes nothing: the window stays as it
    /// was built.
    #[test]
    fn a_reading_that_leaves_no_room_for_content_sizes_nothing() {
        assert_eq!(
            content_to_fit(size(40.0, 30.0), size(540.0, 400.0), size(100.0, 100.0)),
            None
        );
        assert_eq!(
            content_to_fit(
                size(540.0, 420.0),
                size(f64::NAN, 400.0),
                size(524.0, 341.0)
            ),
            None
        );
    }

    /// A first launch asks for the configured content. One that got it is
    /// left alone.
    #[test]
    fn a_first_window_with_the_content_asked_for_is_not_sized_again() {
        let asked = size(800.0, 600.0);

        assert_eq!(content_as_asked(asked, asked), None);
        assert_eq!(content_as_asked(asked, size(800.5, 599.5)), None);
    }

    /// A menu bar 20 points deep came out of the content after the window
    /// was sized.
    #[test]
    fn a_first_window_whose_content_is_short_by_its_menu_bar_is_given_what_was_asked() {
        let asked = size(800.0, 600.0);

        assert_eq!(content_as_asked(asked, size(800.0, 580.0)), Some(asked));
    }

    #[test]
    fn a_first_window_read_as_nonsense_is_not_sized() {
        assert_eq!(
            content_as_asked(size(800.0, 600.0), size(800.0, f64::NAN)),
            None
        );
        assert_eq!(content_as_asked(size(0.0, 600.0), size(800.0, 580.0)), None);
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
        assert!(written.maximized);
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

    /// The zoom animates through frames macOS does not call zoomed; the frame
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
        assert!(written.maximized);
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
        assert!(!written.maximized);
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
        assert!(!written.maximized);
    }

    /// Full screen is saved as zoomed, at once, and its frame and
    /// title bar, which is the whole display with no title bar, are
    /// never recorded.
    #[test]
    fn full_screen_is_written_at_once_as_zoomed_and_never_measured() {
        let t0 = Instant::now();
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let mut recorder = launched_at(before, false);

        recorder.observe(full_screen(laptop().frame), &[laptop()], t0);
        recorder.observe(full_screen(laptop().frame), &[laptop()], t0 + MS * 700);

        let written = write_due(&mut recorder, t0 + MS * 700).unwrap();
        assert!(written.maximized);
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
        assert!(!written.maximized);
        assert_eq!(written.frame, before);
    }

    /// The exit write: from the record in memory, only if the file is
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
        let launched = record_for(
            launch.frame,
            launch.title_bar,
            launch.side_borders,
            launch.maximized,
            &[laptop()],
        );
        let recorder = Recorder::new(launched.clone(), None);

        assert_eq!(recorder.unwritten(), launched);
        assert!(recorder.unwritten().unwrap().maximized);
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

    /// A write refused because the app is restarting is due again, so an app
    /// that stays open after all still writes it. A later move's own time is
    /// kept.
    #[test]
    fn a_refused_write_is_due_again_a_debounce_later() {
        let t0 = Instant::now();
        let moved = frame(300.0, 90.0, 1100.0, 760.0);
        let mut recorder = launched_at(frame(120.0, 80.0, 1100.0, 760.0), false);
        recorder.observe(plain(moved), &[laptop()], t0);
        let refused_at = t0 + DEBOUNCE;
        assert!(recorder.take_due(refused_at).is_some());

        recorder.refused(refused_at);

        assert_eq!(recorder.due(), Some(refused_at + DEBOUNCE));
        assert_eq!(recorder.take_due(refused_at), None, "not before then");
        assert_eq!(
            recorder
                .take_due(refused_at + DEBOUNCE)
                .map(|record| record.frame),
            Some(moved)
        );

        let again = refused_at + DEBOUNCE * 3;
        recorder.observe(plain(frame(310.0, 90.0, 1100.0, 760.0)), &[laptop()], again);
        // The worker was refused the earlier write while this move waited.
        recorder.refused(again + DEBOUNCE / 2);
        assert_eq!(
            recorder.due(),
            Some(again + DEBOUNCE),
            "the move's own time"
        );
    }

    /// A minimized window's frame is not where it was left. On Windows it is
    /// a sliver far off every display, and that must never be saved: not
    /// after the debounce, and not at exit.
    #[test]
    fn a_minimized_window_s_frame_is_never_recorded() {
        let t0 = Instant::now();
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let mut recorder = launched_at(before, false);

        recorder.observe(minimized(), &[laptop()], t0);

        assert_eq!(recorder.due(), None);
        assert_eq!(write_due(&mut recorder, t0 + DEBOUNCE * 2), None);
        assert_eq!(recorder.unwritten(), None);

        // Brought back, it reports the frame it had, and nothing is written.
        recorder.observe(plain(before), &[laptop()], t0 + MS * 900);
        assert_eq!(write_due(&mut recorder, t0 + MS * 900 + DEBOUNCE), None);
    }

    /// A window moved and minimized inside the debounce: the move is still
    /// written, and the read made as the write comes due, which finds the
    /// window minimized, does not replace it.
    #[test]
    fn a_move_just_before_minimizing_is_kept_and_the_minimized_frame_is_not() {
        let t0 = Instant::now();
        let mut recorder = launched_at(frame(120.0, 80.0, 1100.0, 760.0), false);
        let moved = frame(300.0, 90.0, 1100.0, 760.0);

        recorder.observe(plain(moved), &[laptop()], t0);
        recorder.observe(minimized(), &[laptop()], t0 + MS * 100);
        recorder.settle(minimized(), &[laptop()], t0 + DEBOUNCE);

        let written = write_due(&mut recorder, t0 + DEBOUNCE).unwrap();
        assert_eq!(written.frame, moved);
        assert!(!written.maximized);
        assert_eq!(recorder.unwritten(), None);
    }

    /// A maximized window that is minimized stays saved as maximized, with
    /// the frame to return to.
    #[test]
    fn minimizing_a_zoomed_window_keeps_it_saved_as_zoomed() {
        let t0 = Instant::now();
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let mut recorder = launched_at(before, true);

        recorder.observe(minimized(), &[laptop()], t0);
        recorder.observe(zoomed(laptop().work_area), &[laptop()], t0 + MS * 900);

        assert_eq!(recorder.due(), None);
        assert_eq!(recorder.unwritten(), None);
    }

    // --- borders that are part of the frame and are not drawn ---

    /// A window drawn flush against the left and bottom edges on Windows: its
    /// outer frame starts 8 points before the left edge and ends 8 below the
    /// bottom. It comes back there, and not a border's width inside.
    #[test]
    fn a_window_left_against_an_edge_comes_back_against_it_where_borders_are_invisible() {
        let desktop = Display {
            name: "DISPLAY1".to_owned(),
            frame: frame(0.0, 0.0, 1920.0, 1080.0),
            work_area: frame(0.0, 0.0, 1920.0, 1040.0),
            main: true,
        };
        let against = WindowRecord {
            side_borders: 16.0,
            ..record(frame(-8.0, 400.0, 900.0, 648.0), false, &desktop)
        };

        let on_windows =
            launch_frame_where(Some(&against), std::slice::from_ref(&desktop), &RULES, true)
                .unwrap();
        let elsewhere = launch_frame_where(
            Some(&against),
            std::slice::from_ref(&desktop),
            &RULES,
            false,
        )
        .unwrap();

        assert_eq!(on_windows.frame, against.frame);
        // Where borders are drawn, the same numbers are a window partly off
        // the display, and it is moved inside.
        assert_eq!(elsewhere.frame, frame(0.0, 392.0, 900.0, 648.0));
        // The top has no border, and a frame may not reach past more than one.
        let far = WindowRecord {
            frame: frame(-40.0, -30.0, 900.0, 648.0),
            ..against.clone()
        };
        let pulled =
            launch_frame_where(Some(&far), std::slice::from_ref(&desktop), &RULES, true).unwrap();
        assert_eq!(pulled.frame, frame(-8.0, 0.0, 900.0, 648.0));
    }

    /// The record is a file. One that claims borders hundreds of points wide
    /// does not open the window mostly off its display.
    #[test]
    fn a_record_with_borders_too_wide_to_be_true_stays_within_a_border_of_the_display() {
        let desktop = Display {
            name: "DISPLAY1".to_owned(),
            frame: frame(0.0, 0.0, 1920.0, 1080.0),
            work_area: frame(0.0, 0.0, 1920.0, 1040.0),
            main: true,
        };
        let damaged = WindowRecord {
            side_borders: 800.0,
            ..record(frame(-400.0, 700.0, 1700.0, 740.0), false, &desktop)
        };

        let launch = launch_frame_where(Some(&damaged), &[desktop], &RULES, true).unwrap();

        assert_eq!(launch.frame.x, -MOST_BORDER_OUTSIDE);
        assert_eq!(
            launch.frame.y + launch.frame.height,
            1040.0 + MOST_BORDER_OUTSIDE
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
