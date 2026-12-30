//! The window's place, when the app restarts to open a new version of itself.
//!
//! The app holds new saves off before it ends its process, and the exit write
//! is one of its last writes: the hold does not refuse it, so a window moved
//! just before the restart opens where it was left.
//!
//! The hold belongs to the process, so this test has a test binary to itself.
//! Taken beside the other tests' writes, it would refuse them.

use std::fs;
use std::time::Instant;

use longshell_core::{AppNames, ErrorCode, RestartHold};
use tauri_plugin_longshell_window::{
    launch_frame, Display, Frame, Observed, Recorder, Rules, Saved, SavedDisplay, Size,
    WindowRecord, WindowStateStore, RECORD_VERSION,
};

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

fn names_in(folder: &std::path::Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

/// The window is moved, then the app takes the hold and exits to restart.
/// The move was still inside the debounce, so only the exit write can save
/// it. The next launch reads the record and decides exactly the frame the
/// window was left at.
#[test]
fn a_window_moved_before_the_last_writes_opens_at_those_coordinates_after_the_restart() {
    let temp = tempfile::tempdir().unwrap();
    let folder = temp.path().join("app-support");
    let launched = WindowRecord {
        version: RECORD_VERSION,
        frame: frame(120.0, 80.0, 1100.0, 760.0),
        title_bar: 28.0,
        side_borders: 0.0,
        maximized: false,
        display: SavedDisplay {
            name: laptop().name,
            x: 0.0,
            y: 0.0,
            width: 1512.0,
            height: 982.0,
        },
    };
    let store = WindowStateStore::load(APP, &folder);
    store.write(launched.clone()).unwrap();
    let mut recorder = Recorder::new(Some(launched.clone()), store.record());

    let left_at = frame(300.0, 90.0, 1000.0, 700.0);
    recorder.observe(
        Observed {
            outer: left_at,
            title_bar: 28.0,
            side_borders: 0.0,
            maximized: false,
            full_screen: false,
            minimized: false,
        },
        &[laptop()],
        Instant::now(),
    );
    let unwritten = recorder.unwritten().expect("the file is behind the move");

    let _hold = RestartHold::try_take().expect("nothing is being saved");

    // A write that is not one of the last is refused, as any save is.
    let refused = store.write(unwritten.clone()).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Restarting);
    assert_eq!(
        WindowStateStore::load(APP, &folder).record(),
        Some(launched),
        "a refused write leaves the record as it was"
    );
    assert_eq!(names_in(&folder), ["window-state.json"]);
    assert_eq!(
        store.record().map(|record| record.frame),
        Some(frame(120.0, 80.0, 1100.0, 760.0))
    );

    // The exit write.
    store.write_at_exit(unwritten).unwrap();
    assert_eq!(names_in(&folder), ["window-state.json"]);

    // The new version's launch, which is another process reading the file.
    let saved = WindowStateStore::load(APP, &folder).record();
    let launch = launch_frame(
        saved.as_ref(),
        &[laptop()],
        &Rules {
            configured: Size {
                width: 1200.0,
                height: 800.0,
            },
            minimum: Size {
                width: 400.0,
                height: 300.0,
            },
            first_launch_maximized: false,
        },
    )
    .expect("a display is connected");
    assert_eq!(launch.saved, Saved::Restored);
    assert_eq!(launch.frame, left_at);
    assert_eq!(launch.position(), (300.0, 90.0));
    assert!(!launch.maximized);
}
