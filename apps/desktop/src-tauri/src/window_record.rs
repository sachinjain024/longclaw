//! Writing where the window is as it moves (LC-279b 1.3, the spec's D5).
//!
//! `window_state::Recorder` decides when; this is the wiring around it. The
//! `on_window_event` handler reads the window at every move and resize of
//! `main` and hands it over, which is all the main thread does: no file is
//! written there. A worker thread waits for the recorder's next due write and
//! makes it. The `RunEvent::Exit` arm of the run callback writes whatever the
//! file is behind on, from the record in memory: ⌘Q reaches `Exit` with no
//! `CloseRequested` or `ExitRequested` before it, and by then the window may
//! be gone (D5's run callback).
//!
//! A write that fails is logged and dropped. It never reaches the UI.

use std::sync::Arc;
use std::time::Instant;

use parking_lot::{Condvar, Mutex};
use tauri::{Manager, Monitor, Runtime, Window, WindowEvent};

use crate::window_state::{
    display_from_physical, Display, Frame, Observed, Recorder, WindowRecord, WindowStateStore,
};

/// The window's label in `tauri.conf.json`.
const MAIN: &str = "main";

/// The recorder, the store it writes to, and the worker's wake-up.
pub struct Recording {
    recorder: Mutex<Recorder>,
    wake: Condvar,
    store: WindowStateStore,
    /// Held from taking a record to writing it, so the worker's write and the
    /// exit write land in the order they were taken.
    writing: Mutex<()>,
}

impl Recording {
    /// Starts the worker. `launched` is the record of the frame the window was
    /// built at; `None` when it was built at the defaults (D6), which leaves
    /// nothing to keep until the first move.
    pub fn start(store: WindowStateStore, launched: Option<WindowRecord>) -> Arc<Self> {
        let recording = Arc::new(Self {
            recorder: Mutex::new(Recorder::new(launched, store.record())),
            wake: Condvar::new(),
            store,
            writing: Mutex::new(()),
        });
        let worker = recording.clone();
        std::thread::Builder::new()
            .name("window-state".into())
            .spawn(move || worker.run())
            .map_err(|error| {
                eprintln!("longclaw: the window's place will be saved only at quit: {error}")
            })
            .ok();
        recording
    }

    fn run(&self) {
        loop {
            {
                let mut recorder = self.recorder.lock();
                match recorder.due() {
                    None => self.wake.wait(&mut recorder),
                    Some(due) => {
                        if due > Instant::now() {
                            let _ = self.wake.wait_until(&mut recorder, due);
                        }
                    }
                }
            }
            self.write(|recorder| recorder.take_due(Instant::now()));
        }
    }

    fn observe(&self, seen: Observed, displays: &[Display]) {
        self.recorder.lock().observe(seen, displays, Instant::now());
        self.wake.notify_one();
    }

    fn write(&self, take: impl FnOnce(&mut Recorder) -> Option<WindowRecord>) {
        let _writing = self.writing.lock();
        let Some(record) = take(&mut self.recorder.lock()) else {
            return;
        };
        match self.store.write(record.clone()) {
            Ok(()) => self.recorder.lock().written(record),
            Err(error) => {
                eprintln!(
                    "longclaw: the window's place could not be saved: {}",
                    error.message
                );
            }
        }
    }
}

/// `Builder::on_window_event`: a move or resize of `main` is read and recorded.
pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) || window.label() != MAIN {
        return;
    }
    let Some(recording) = window.try_state::<Arc<Recording>>() else {
        return;
    };
    let Some(seen) = observe(window) else {
        return;
    };
    let displays = displays(
        window.available_monitors().unwrap_or_default(),
        window.primary_monitor().ok().flatten(),
    );
    recording.observe(seen, &displays);
}

/// The run callback's `RunEvent::Exit` arm.
pub fn on_exit<R: Runtime, M: Manager<R>>(app: &M) {
    if let Some(recording) = app.try_state::<Arc<Recording>>() {
        recording.write(|recorder| recorder.unwritten());
    }
}

/// The window as D3 records it, in logical points.
fn observe<R: Runtime>(window: &Window<R>) -> Option<Observed> {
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
        zoomed: window.is_maximized().unwrap_or(false),
        full_screen: window.is_fullscreen().unwrap_or(false),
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
    use std::time::Duration;

    use super::*;
    use crate::window_state::{SavedDisplay, DEBOUNCE, RECORD_VERSION};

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
            zoomed: false,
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
            zoomed: false,
            full_screen: false,
        }
    }

    /// The worker thread, on the real clock: a move reaches the file after
    /// the debounce and not before, which is what a `kill -9` keeps.
    #[test]
    fn the_worker_writes_a_move_once_the_debounce_has_passed() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let launched = record(frame(120.0, 80.0, 1100.0, 760.0));
        let store = WindowStateStore::load(&app_data);
        store.write(launched.clone()).unwrap();
        let recording = Recording::start(store, Some(launched.clone()));

        recording.observe(moved_to(frame(300.0, 90.0, 1100.0, 760.0)), &[laptop()]);

        std::thread::sleep(DEBOUNCE / 2);
        assert_eq!(WindowStateStore::load(&app_data).record(), Some(launched));
        std::thread::sleep(DEBOUNCE + Duration::from_millis(500));
        assert_eq!(
            WindowStateStore::load(&app_data)
                .record()
                .map(|saved| saved.frame),
            Some(frame(300.0, 90.0, 1100.0, 760.0))
        );
    }

    /// The exit write: a move still inside the debounce is written by the
    /// `Exit` arm, at once.
    #[test]
    fn the_exit_write_saves_a_move_still_inside_the_debounce() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("app-support");
        let launched = record(frame(120.0, 80.0, 1100.0, 760.0));
        let recording = Recording::start(WindowStateStore::load(&app_data), Some(launched));

        recording.observe(moved_to(frame(300.0, 90.0, 1100.0, 760.0)), &[laptop()]);
        recording.write(|recorder| recorder.unwritten());

        assert_eq!(
            WindowStateStore::load(&app_data)
                .record()
                .map(|saved| saved.frame),
            Some(frame(300.0, 90.0, 1100.0, 760.0))
        );
    }
}
