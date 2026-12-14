//! The app's side of a terminal (LC-291a), behind the `terminals` feature.
//!
//! Built so far: the frame a pane's output reaches the webview in (checklist
//! 3.1). The host client that fills it, which connects to the host's socket
//! and turns each attached terminal into a Tauri `Channel` of these, comes
//! next; the webview never opens a socket (spec § Modules, the host client).

use serde::Serialize;

/// One frame of a pane's output `Channel` (spec § IPC): a `snapshot` first,
/// then `output` frames, then an `exit` last. A channel belongs to one pane,
/// so a frame carries no terminal id.
///
/// The bytes cross as the architecture probe's `chunk` carries them (ADR
/// 0007): raw terminal output, not text, so a UTF-8 sequence split across two
/// frames is xterm.js's to join rather than ours to break.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "event",
    content = "data",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TerminalFrame {
    /// Repaints the terminal on a fresh one of this size: what the host's
    /// screen model holds when the pane attaches.
    Snapshot {
        cols: u16,
        rows: u16,
        bytes: Vec<u8>,
    },
    /// What the shell wrote since.
    Output { bytes: Vec<u8> },
    /// The shell has ended: the last frame. `code` is its exit status, or
    /// `signal` the signal that ended it.
    Exit {
        code: Option<i32>,
        signal: Option<i32>,
    },
}

#[cfg(test)]
mod json_contract_tests {
    use serde_json::Value;

    use super::TerminalFrame;

    /// The shared fixture the frontend replays (`terminal.test.ts`).
    fn expected(name: &str) -> Value {
        let fixture: Value =
            serde_json::from_str(include_str!("../tests/fixtures/ipc-contract.json"))
                .expect("IPC contract fixture must be valid JSON");
        fixture["terminalFrames"][name].clone()
    }

    fn assert_contract(name: &str, frame: TerminalFrame) {
        let actual = serde_json::to_value(frame).expect("terminal frame must serialize");
        assert_eq!(actual, expected(name), "{name} JSON contract changed");
    }

    #[test]
    fn json_contract_terminal_snapshot() {
        assert_contract(
            "snapshot",
            TerminalFrame::Snapshot {
                cols: 80,
                rows: 24,
                bytes: b"\x1b[2J$ ".to_vec(),
            },
        );
    }

    #[test]
    fn json_contract_terminal_output() {
        // "ok" and the first byte of "é" (0xC3 0xA9): a frame may end inside
        // a character.
        assert_contract(
            "output",
            TerminalFrame::Output {
                bytes: vec![b'o', b'k', 0xC3],
            },
        );
    }

    #[test]
    fn json_contract_terminal_exit() {
        assert_contract(
            "exit",
            TerminalFrame::Exit {
                code: Some(0),
                signal: None,
            },
        );
    }
}
