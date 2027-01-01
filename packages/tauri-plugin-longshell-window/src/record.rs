//! Writing where the window is as it moves.
//!
//! `state::Recorder` decides when; this is the wiring around it. Every move
//! and resize of the restored window is read and handed over, which is all
//! the main thread does: no file is written there. A worker thread waits for
//! the recorder's next due write and makes it. When the app exits, whatever
//! the file is behind on is written from the record in memory: quitting from
//! the menu reaches the exit with no close request before it, and by then the
//! window may be gone.
//!
//! The exit write is one of the app's last writes. An app that restarts to
//! open a new version of itself holds new saves off first, and the exit write
//! is the one that hold does not refuse. A write of the worker's that the hold
//! does refuse is left for it. An update on Windows ends the app with no exit
//! event, and makes the same write just before it starts the installer.
//!
//! A write that fails is logged and dropped. It never reaches the window.

use std::sync::Arc;
use std::time::Instant;

use longshell_core::ErrorCode;
use parking_lot::{Condvar, Mutex};
use tauri::{AppHandle, Manager, Monitor, Runtime, WebviewWindow};

use crate::state::{
    display_from_physical, Display, Frame, Observed, Recorder, WindowRecord, WindowStateStore,
};

/// Reads the window as it is now, from any thread. `None` once it is gone.
pub type Reader = Box<dyn Fn() -> Option<(Observed, Vec<Display>)> + Send + Sync>;

/// The recorder, the store it writes to, and the worker's wake-up.
pub struct Recording {
    /// The label of the window that is recorded.
    label: String,
    recorder: Mutex<Recorder>,
    wake: Condvar,
    store: WindowStateStore,
    /// Held from taking a record to writing it, so the worker's write and the
    /// exit write land in the order they were taken.
    writing: Mutex<()>,
    /// Reads the window once more when a debounced write comes due.
    reader: Option<Reader>,
}

impl Recording {
    /// Starts the worker. `launched` is the record of the frame the window was
    /// built at; `None` when it was built with no frame decided, which leaves
    /// nothing to keep until the first move.
    pub fn start(
        label: &str,
        store: WindowStateStore,
        launched: Option<WindowRecord>,
        reader: Option<Reader>,
    ) -> Arc<Self> {
        let recording = Self::at_exit_only(label, store, launched, reader);
        let tag = recording.store.names().file_tag;
        let worker = recording.clone();
        std::thread::Builder::new()
            .name("window-state".into())
            .spawn(move || worker.run())
            .map_err(|error| {
                eprintln!("{tag}: the window's place will be saved only at quit: {error}")
            })
            .ok();
        recording
    }

    /// The same with no worker: nothing is written until the app exits.
    ///
    /// Either way the exit write is registered among the app's last writes,
    /// since an update on Windows ends the app with no exit event.
    pub fn at_exit_only(
        label: &str,
        store: WindowStateStore,
        launched: Option<WindowRecord>,
        reader: Option<Reader>,
    ) -> Arc<Self> {
        let recording = Arc::new(Self {
            label: label.to_owned(),
            recorder: Mutex::new(Recorder::new(launched, store.record())),
            wake: Condvar::new(),
            store,
            writing: Mutex::new(()),
            reader,
        });
        let exiting = recording.clone();
        longshell_core::on_last_writes(move || exiting.write_at_exit());
        recording
    }

    fn run(&self) {
        loop {
            let due_now = {
                let mut recorder = self.recorder.lock();
                match recorder.due() {
                    None => self.wake.wait(&mut recorder),
                    Some(due) => {
                        if due > Instant::now() {
                            let _ = self.wake.wait_until(&mut recorder, due);
                        }
                    }
                }
                recorder.due().is_some_and(|due| due <= Instant::now())
            };
            // No lock is held while the window is read: the read is answered
            // by the main thread, which may be waiting to record a move.
            if due_now {
                if let Some((seen, displays)) = self.reader.as_ref().and_then(|read| read()) {
                    self.recorder.lock().settle(seen, &displays, Instant::now());
                }
            }
            self.write(WindowStateStore::write, |recorder| {
                recorder.take_due(Instant::now())
            });
        }
    }

    /// The app is exiting: whatever the file is behind on is written now, as
    /// one of the app's last writes.
    fn write_at_exit(&self) {
        self.write(WindowStateStore::write_at_exit, |recorder| {
            recorder.unwritten()
        });
    }

    fn observe(&self, seen: Observed, displays: &[Display]) {
        self.recorder.lock().observe(seen, displays, Instant::now());
        self.wake.notify_one();
    }

    fn write(
        &self,
        write: fn(&WindowStateStore, WindowRecord) -> longshell_core::Result<()>,
        take: impl FnOnce(&mut Recorder) -> Option<WindowRecord>,
    ) {
        let _writing = self.writing.lock();
        let Some(record) = take(&mut self.recorder.lock()) else {
            return;
        };
        match write(&self.store, record.clone()) {
            Ok(()) => self.recorder.lock().written(record),
            // The app is restarting. The record stays unwritten and the exit
            // write saves it. The write is also due again, for the app that
            // lets the restart go and stays open.
            Err(error) if error.code == ErrorCode::Restarting => {
                self.recorder.lock().refused(Instant::now());
            }
            Err(error) => {
                eprintln!(
                    "{}: the window's place could not be saved: {}",
                    self.store.names().file_tag,
                    error.message
                );
            }
        }
    }
}

/// A move or a resize of the window labelled `label`: if it is the restored
/// window, it is read and recorded.
pub fn on_moved_or_resized<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let Some(recording) = app.try_state::<Arc<Recording>>() else {
        return;
    };
    if recording.label != label {
        return;
    }
    let Some(window) = app.get_webview_window(label) else {
        return;
    };
    if let Some((seen, displays)) = read(&window) {
        recording.observe(seen, &displays);
    }
}

/// The app is exiting: the record is written if the file is behind it.
pub fn on_exit<R: Runtime>(app: &AppHandle<R>) {
    if let Some(recording) = app.try_state::<Arc<Recording>>() {
        recording.write_at_exit();
    }
}

/// The window and the displays as they are now.
pub fn read<R: Runtime>(window: &WebviewWindow<R>) -> Option<(Observed, Vec<Display>)> {
    let seen = observe(window)?;
    let displays = displays(
        window.available_monitors().unwrap_or_default(),
        window.primary_monitor().ok().flatten(),
    );
    Some((seen, displays))
}

/// The window as it is recorded, in logical points.
fn observe<R: Runtime>(window: &WebviewWindow<R>) -> Option<Observed> {
    let scale = window.scale_factor().ok()?;
    let position = window.outer_position().ok()?.to_logical::<f64>(scale);
    let outer = window.outer_size().ok()?.to_logical::<f64>(scale);
    let inner = window.inner_size().ok()?.to_logical::<f64>(scale);
    Some(Observed {
        outer: Frame {
            x: position.x,
            y: position.y,
            width: outer.width,
            height: outer.height,
        },
        title_bar: outer.height - inner.height,
        side_borders: outer.width - inner.width,
        maximized: window.is_maximized().unwrap_or(false),
        full_screen: window.is_fullscreen().unwrap_or(false),
        minimized: window.is_minimized().unwrap_or(false),
    })
}

/// The connected displays in points, the main one marked.
pub fn displays(monitors: Vec<Monitor>, primary: Option<Monitor>) -> Vec<Display> {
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

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::Duration;

    use longshell_core::AppNames;

    use super::*;
    use crate::state::{SavedDisplay, DEBOUNCE, RECORD_VERSION};

    const APP: AppNames = AppNames {
        display: "Notes",
        file_tag: "notes",
    };

    fn frame(x: f64, y: f64, width: f64, height: f64) -> Frame {
        Frame {
            x,
            y,
            width,
            height,
        }
    }

    fn laptop() -> Display {
        Display {
            name: "Built-in Retina Display".to_owned(),
            frame: frame(0.0, 0.0, 1512.0, 982.0),
            work_area: frame(0.0, 25.0, 1512.0, 957.0),
            main: true,
        }
    }

    fn record(outer: Frame) -> WindowRecord {
        WindowRecord {
            version: RECORD_VERSION,
            frame: outer,
            title_bar: 0.0,
            side_borders: 0.0,
            maximized: false,
            display: SavedDisplay {
                name: laptop().name,
                x: 0.0,
                y: 0.0,
                width: 1512.0,
                height: 982.0,
            },
        }
    }

    fn moved_to(outer: Frame) -> Observed {
        Observed {
            outer,
            title_bar: 0.0,
            side_borders: 0.0,
            maximized: false,
            full_screen: false,
            minimized: false,
        }
    }

    /// The worker thread, on the real clock: a move reaches the file after
    /// the debounce and not before, which is what a killed process keeps.
    #[test]
    fn the_worker_writes_a_move_once_the_debounce_has_passed() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let launched = record(frame(120.0, 80.0, 1100.0, 760.0));
        let store = WindowStateStore::load(APP, &app_data);
        store.write(launched.clone()).unwrap();
        let recording = Recording::start("main", store, Some(launched.clone()), None);

        recording.observe(moved_to(frame(300.0, 90.0, 1100.0, 760.0)), &[laptop()]);

        std::thread::sleep(DEBOUNCE / 2);
        assert_eq!(
            WindowStateStore::load(APP, &app_data).record(),
            Some(launched)
        );
        std::thread::sleep(DEBOUNCE + Duration::from_millis(500));
        assert_eq!(
            WindowStateStore::load(APP, &app_data)
                .record()
                .map(|saved| saved.frame),
            Some(frame(300.0, 90.0, 1100.0, 760.0))
        );
    }

    /// The exit write: a move still inside the debounce is written when the
    /// app exits, at once.
    #[test]
    fn the_exit_write_saves_a_move_still_inside_the_debounce() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let launched = record(frame(120.0, 80.0, 1100.0, 760.0));
        let recording = Recording::start(
            "main",
            WindowStateStore::load(APP, &app_data),
            Some(launched),
            None,
        );

        recording.observe(moved_to(frame(300.0, 90.0, 1100.0, 760.0)), &[laptop()]);
        recording.write_at_exit();

        assert_eq!(
            WindowStateStore::load(APP, &app_data)
                .record()
                .map(|saved| saved.frame),
            Some(frame(300.0, 90.0, 1100.0, 760.0))
        );
    }

    /// Set for a run of this test binary with one test in it, which may take
    /// the hold or make the last writes.
    const ALONE: &str = "LONGSHELL_WINDOW_TEST_ALONE";

    /// Runs `test`, which is ignored and does nothing unless it is run from
    /// here, in a process of its own.
    fn run_alone(test: &str) {
        let alone = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                &format!("record::tests::{test}"),
                "--ignored",
                "--nocapture",
            ])
            .env(ALONE, "1")
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&alone.stdout);
        assert!(
            alone.status.success() && said.contains("1 passed"),
            "{said}\n{}",
            String::from_utf8_lossy(&alone.stderr)
        );
    }

    /// An update on Windows ends the app with no exit event, and makes the
    /// registered last writes instead. They belong to the process, and made
    /// here they would write what the tests beside this one left waiting.
    #[test]
    fn the_windows_place_is_saved_among_the_last_writes() {
        run_alone("alone_the_last_writes_save_a_move_that_nothing_else_has");
    }

    /// The recording has no worker, so nothing else can write the move.
    #[test]
    #[ignore = "makes the last writes: run by the_windows_place_is_saved_among_the_last_writes"]
    fn alone_the_last_writes_save_a_move_that_nothing_else_has() {
        if std::env::var_os(ALONE).is_none() {
            return;
        }
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let on_disk = || WindowStateStore::load(APP, &app_data).record();
        let recording = Recording::at_exit_only(
            "main",
            WindowStateStore::load(APP, &app_data),
            Some(record(frame(120.0, 80.0, 1100.0, 760.0))),
            None,
        );
        let moved = frame(300.0, 90.0, 1100.0, 760.0);
        recording.observe(moved_to(moved), &[laptop()]);
        assert_eq!(on_disk(), None);

        longshell_core::make_last_writes();

        assert_eq!(on_disk().map(|saved| saved.frame), Some(moved));
    }

    /// The app takes the hold to restart while a move is still waiting to be
    /// written. The worker's write is refused, as any save is, and is due
    /// again. If the app lets the restart go and stays open, the write then
    /// lands. If it restarts, the exit write saves the record under the hold.
    ///
    /// The hold belongs to the process, and taken here it would refuse the
    /// writes of the tests beside this one. So the test runs this binary
    /// again, with only the test below in it, and that run takes the hold.
    #[test]
    fn a_write_the_hold_refuses_is_due_again_and_the_exit_write_saves_it() {
        run_alone("alone_a_refused_write_is_due_again_and_left_for_the_exit_write");
    }

    /// The body of the test above. It does nothing unless that test started
    /// it, so asking for the ignored tests beside the others takes no hold.
    #[test]
    #[ignore = "takes the hold: run by a_write_the_hold_refuses_is_due_again_and_the_exit_write_saves_it"]
    fn alone_a_refused_write_is_due_again_and_left_for_the_exit_write() {
        if std::env::var_os(ALONE).is_none() {
            return;
        }
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let launched = record(frame(120.0, 80.0, 1100.0, 760.0));
        let store = WindowStateStore::load(APP, &app_data);
        store.write(launched.clone()).unwrap();
        let recording = Recording::start("main", store, Some(launched.clone()), None);
        let on_disk = || WindowStateStore::load(APP, &app_data).record();
        let files = || -> Vec<String> {
            std::fs::read_dir(&app_data)
                .unwrap()
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect()
        };
        // The worker's own write, made here as it makes it, at a moment when
        // whatever is waiting is due. Its thread makes the same one when the
        // time has passed, and is refused or let through the same way.
        let write_as_the_worker_does = || {
            let due = Instant::now() + DEBOUNCE * 2;
            let mut taken = false;
            recording.write(WindowStateStore::write, |recorder| {
                let record = recorder.take_due(due);
                taken = record.is_some();
                record
            });
            taken
        };
        // Read with no write in progress, the worker's included.
        let is_due = || {
            let _no_write = recording.writing.lock();
            recording.recorder.lock().due().is_some()
        };

        // The app lets the restart go and stays open.
        let first = frame(300.0, 90.0, 1100.0, 760.0);
        let hold = longshell_core::RestartHold::try_take().expect("nothing is being saved");
        recording.observe(moved_to(first), &[laptop()]);
        assert!(
            write_as_the_worker_does(),
            "the move was due, and was handed to the write"
        );
        assert_eq!(on_disk(), Some(launched), "the hold refused the write");
        assert_eq!(files(), ["window-state.json"]);
        assert!(is_due(), "the refused write is due again");
        drop(hold);
        // The worker's thread may have made this write first, once the hold
        // was gone: either way the file holds the move.
        write_as_the_worker_does();
        assert_eq!(on_disk().map(|saved| saved.frame), Some(first));
        assert!(!is_due(), "nothing is left to write");

        // The app restarts.
        let second = frame(420.0, 140.0, 1100.0, 760.0);
        let _hold = longshell_core::RestartHold::try_take().expect("nothing is being saved");
        recording.observe(moved_to(second), &[laptop()]);
        assert!(write_as_the_worker_does());
        assert_eq!(on_disk().map(|saved| saved.frame), Some(first));

        recording.write_at_exit();

        assert_eq!(on_disk().map(|saved| saved.frame), Some(second));
        assert_eq!(files(), ["window-state.json"]);
    }

    /// A system that says "maximized" only after the resize, and sends no
    /// event when it does: the worker reads the window once more before it
    /// writes, and saves the frame from before as the one to return to.
    #[test]
    fn a_resize_the_system_calls_maximized_afterwards_is_saved_as_maximized() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let launched = record(before);
        let store = WindowStateStore::load(APP, &app_data);
        store.write(launched.clone()).unwrap();
        let said = Arc::new(AtomicBool::new(false));
        let reads = said.clone();
        let reader: Reader = Box::new(move || {
            Some((
                Observed {
                    maximized: reads.load(Ordering::SeqCst),
                    ..moved_to(laptop().work_area)
                },
                vec![laptop()],
            ))
        });
        let recording = Recording::start("main", store, Some(launched), Some(reader));

        // The resize arrives first, as a plain one.
        recording.observe(moved_to(laptop().work_area), &[laptop()]);
        said.store(true, Ordering::SeqCst);

        std::thread::sleep(DEBOUNCE + Duration::from_millis(500));
        let saved = WindowStateStore::load(APP, &app_data).record().unwrap();
        assert!(saved.maximized);
        assert_eq!(saved.frame, before);
    }

    /// Windows moves a minimized window far off every display and says so
    /// with a move. Neither that move, nor the read the worker makes when a
    /// write comes due, nor the exit write may save where it was parked.
    #[test]
    fn a_window_parked_by_minimizing_is_not_written_by_the_worker_or_at_exit() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let before = frame(120.0, 80.0, 1100.0, 760.0);
        let launched = record(before);
        let store = WindowStateStore::load(APP, &app_data);
        store.write(launched.clone()).unwrap();
        let parked = || Observed {
            title_bar: 28.0,
            side_borders: 160.0,
            minimized: true,
            ..moved_to(frame(-32000.0, -32000.0, 160.0, 28.0))
        };
        let reader: Reader = Box::new(move || Some((parked(), vec![laptop()])));
        let recording = Recording::start("main", store, Some(launched.clone()), Some(reader));

        recording.observe(parked(), &[laptop()]);
        std::thread::sleep(DEBOUNCE + Duration::from_millis(500));
        recording.write_at_exit();

        assert_eq!(
            WindowStateStore::load(APP, &app_data).record(),
            Some(launched)
        );
    }
}
