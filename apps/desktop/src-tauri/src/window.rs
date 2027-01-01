//! Where `main` comes back after a relaunch (LC-279b), on the Longshell window
//! plugin (LC-319p 1.2b).
//!
//! The plugin decides the frame, builds the window at it before it is shown,
//! and writes `window-state.json` as the window moves. What stays here is what
//! only LongClaw can say: its names, that a first launch fills the display
//! (LC-279b D4.1), and the diagnostic line its packaged checks read.
//!
//! The plugin has one command, `restored`, and LongClaw does not call it, so
//! the capability grants none of the plugin's permissions.

use serde_json::json;
use tauri::plugin::TauriPlugin;
use tauri::Runtime;
use tauri_plugin_longshell_window::{Builder, Shown};

use crate::core::error::LONGCLAW;

/// The window's label in `tauri.conf.json`.
pub const MAIN: &str = "main";

/// A first launch, and a launch whose saved display is gone, fills the main
/// display (LC-279b D4.1 and D4.2).
const FIRST_LAUNCH_MAXIMIZED: bool = true;

/// The window plugin as LongClaw uses it.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new(LONGCLAW)
        .first_launch_maximized(FIRST_LAUNCH_MAXIMIZED)
        .on_shown(|shown| println!("{}", window_shown_line(shown)))
        .build()
}

/// `LONGCLAW_LOCAL_DIAGNOSTIC window_shown`, as `report_visible_ui` prints its
/// own: the outer frame read at the moment of the show beside the frame that
/// was decided, and the measured title bar (LC-279b D3). The keys are the ones
/// the line has always had, where macOS's word for maximized is zoomed.
fn window_shown_line(shown: &Shown) -> String {
    let line = json!({
        "via": shown.via,
        "decided": shown.decided,
        "zoomed": shown.maximized,
        "expected": shown.expected,
        "shown": shown.shown,
        "title_bar": shown.title_bar,
        "is_zoomed": shown.is_maximized,
        "matches": shown.matches,
    });
    format!("LONGCLAW_LOCAL_DIAGNOSTIC window_shown={line}")
}

#[cfg(test)]
mod tests {
    use std::fs;

    use tauri_plugin_longshell_window::{
        launch_frame, Display, Frame, Rules, Saved, Size, WindowStateStore,
    };

    use super::*;

    /// `window-state.json` byte for byte as LongClaw 0.5.0 wrote it, before
    /// the window code moved into the plugin: a window on a 14" laptop's own
    /// display, not zoomed.
    const WRITTEN_BY_0_5_0: &str = r#"{
  "version": 1,
  "frame": {
    "x": 120.0,
    "y": 80.0,
    "width": 1100.0,
    "height": 760.0
  },
  "title_bar": 0.0,
  "zoomed": false,
  "display": {
    "name": "Built-in Retina Display",
    "x": 0.0,
    "y": 0.0,
    "width": 1512.0,
    "height": 982.0
  }
}"#;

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

    /// The `main` entry of `tauri.conf.json`, which the plugin builds from.
    fn main_in_tauri_conf() -> serde_json::Value {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        conf["app"]["windows"]
            .as_array()
            .unwrap()
            .iter()
            .find(|window| window["label"] == MAIN)
            .unwrap()
            .clone()
    }

    /// The rules the plugin reads from that entry and from [`plugin`].
    fn rules() -> Rules {
        let main = main_in_tauri_conf();
        let number = |key: &str| main[key].as_f64().unwrap();
        Rules {
            configured: Size {
                width: number("width"),
                height: number("height"),
            },
            minimum: Size {
                width: number("minWidth"),
                height: number("minHeight"),
            },
            first_launch_maximized: FIRST_LAUNCH_MAXIMIZED,
        }
    }

    #[test]
    fn a_window_file_an_earlier_longclaw_wrote_still_brings_its_window_back() {
        let temp = tempfile::tempdir().unwrap();
        let app_data = temp.path().join("io.longclaw.desktop");
        fs::create_dir_all(&app_data).unwrap();
        let file = app_data.join("window-state.json");
        fs::write(&file, WRITTEN_BY_0_5_0).unwrap();

        let store = WindowStateStore::load(LONGCLAW, &app_data);
        let saved = store.record().expect("the earlier file is still read");
        let launch = launch_frame(Some(&saved), &[laptop()], &rules()).unwrap();

        // The window comes back where the file says, at the size it says.
        assert_eq!(launch.saved, Saved::Restored);
        assert_eq!(launch.frame, frame(120.0, 80.0, 1100.0, 760.0));
        assert_eq!(launch.position(), (120.0, 80.0));
        assert_eq!(
            launch.inner_size(),
            Size {
                width: 1100.0,
                height: 760.0
            }
        );
        assert!(!launch.maximized);
        // It was read where it is, not moved aside as a file that cannot be.
        assert!(!app_data.join("window-state.invalid.json").exists());

        // And what is written back is the same file, so an earlier LongClaw
        // would read this one's.
        store.write(saved).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), WRITTEN_BY_0_5_0);
    }

    #[test]
    fn a_zoomed_window_file_comes_back_zoomed_with_its_un_zoomed_frame() {
        let temp = tempfile::tempdir().unwrap();
        fs::write(
            temp.path().join("window-state.json"),
            WRITTEN_BY_0_5_0.replace(r#""zoomed": false"#, r#""zoomed": true"#),
        )
        .unwrap();

        let saved = WindowStateStore::load(LONGCLAW, temp.path())
            .record()
            .unwrap();
        let launch = launch_frame(Some(&saved), &[laptop()], &rules()).unwrap();

        assert!(launch.maximized);
        assert_eq!(launch.frame, frame(120.0, 80.0, 1100.0, 760.0));
    }

    /// The plugin builds `main` only because Tauri's own setup does not, and
    /// takes the first launch's size and the minimum from the same entry.
    #[test]
    fn main_is_left_for_the_plugin_to_build_and_a_first_launch_fills_the_display() {
        let main = main_in_tauri_conf();
        assert_eq!(main["create"], false);

        let launch = launch_frame(None, &[laptop()], &rules()).unwrap();

        assert!(launch.maximized);
        assert_eq!(
            launch.inner_size(),
            Size {
                width: 1180.0,
                height: 780.0
            }
        );
        // Smaller than the minimum is grown to it.
        assert_eq!(
            rules().minimum,
            Size {
                width: 760.0,
                height: 620.0
            }
        );
    }

    /// The line the packaged checks read keeps its keys.
    #[test]
    fn the_window_shown_line_keeps_the_keys_it_has_always_had() {
        let at = frame(120.0, 80.0, 1100.0, 760.0);
        let line = window_shown_line(&Shown {
            via: "queue",
            decided: at,
            maximized: true,
            placed: true,
            expected: laptop().work_area,
            shown: Some(laptop().work_area),
            title_bar: Some(0.0),
            is_maximized: Some(true),
            matches: true,
        });

        let json = line
            .strip_prefix("LONGCLAW_LOCAL_DIAGNOSTIC window_shown=")
            .expect("the line's name");
        let read: serde_json::Value = serde_json::from_str(json).unwrap();
        let mut keys: Vec<&str> = read
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "decided",
                "expected",
                "is_zoomed",
                "matches",
                "shown",
                "title_bar",
                "via",
                "zoomed"
            ]
        );
        assert_eq!(read["zoomed"], true);
        assert_eq!(read["is_zoomed"], true);
        assert_eq!(read["decided"]["width"], 1100.0);
    }
}
