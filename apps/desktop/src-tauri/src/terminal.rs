//! The app's side of a terminal (LC-291a, checklist 3.1): the frame a pane's
//! output reaches the webview in, the host client that fills it (`client.rs`),
//! the commands over both (`commands.rs`), the native menu's Close Window and
//! Quit and Stop All Terminals (`menu.rs`), the per-machine layout the app
//! reopens with (`store.rs`), the agents' hooks (`hooks.rs`, 6.2), the host's
//! launchd jobs and an update's handover between them (`launchd.rs`, 7.1),
//! whether ⌥ is Alt under the keyboard layout in force (`option_key.rs`),
//! dropped files and pasted images (`files.rs`), what a program copies
//! (`clipboard.rs`), file paths ⌘-clicked in a pane (`file_links.rs`), a pane's
//! output joined on its way to the webview (`join.rs`), and the rule a link must pass to be opened. The webview never opens a socket (spec §
//! Modules, the host client).

pub mod client;
pub mod clipboard;
pub mod commands;
pub mod file_links;
pub mod files;
pub mod hooks;
mod join;
mod json;
pub mod launchd;
#[cfg(target_os = "macos")]
pub mod menu;
pub mod option_key;
pub mod store;

use serde::Serialize;
use tauri::ipc::InvokeResponseBody;

use crate::core::{AppError, AppResult, ErrorCode};

/// One frame of a pane's output `Channel` (spec § IPC): a `snapshot` first,
/// then `output` frames, then an `exit` last, or `lost` when the host went
/// first. A channel belongs to one pane,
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
    /// What the shell wrote since. `at` is when it came from the host, in
    /// milliseconds since 1970: a window nobody can see draws its output long
    /// after, and a copy in it must not be made then (LC-309v 9).
    Output { bytes: Vec<u8>, at: u64 },
    /// _Clear Terminal_ ran: clear the pane as xterm's `clear` does, once the
    /// frames before this one are drawn (LC-291a 3.3).
    Cleared,
    /// The shell has ended: the last frame. `code` is its exit status, or
    /// `signal` the signal that ended it.
    Exit {
        code: Option<i32>,
        signal: Option<i32>,
    },
    /// The host's end of the stream closed before the shell's exit came
    /// (LC-291a 4.2): the host crashed, or handed its terminals to a newer
    /// one. The last frame. Which it was is for a list to say: the pane asks
    /// whether the host still holds the terminal before saying it stopped.
    Lost,
}

impl TerminalFrame {
    /// The frame as the pane's Channel carries it. Output goes as bytes: `at`
    /// in eight, little-endian, then the shell's own (LC-309v 12). As a JSON
    /// array of numbers it took about four times the room, and the webview as
    /// long to read as to draw. Every other frame is JSON. The webview's half
    /// is `frameFrom` in `terminal.ts`.
    pub fn into_message(self) -> serde_json::Result<InvokeResponseBody> {
        match self {
            TerminalFrame::Output { bytes, at } => {
                let mut message = Vec::with_capacity(8 + bytes.len());
                message.extend_from_slice(&at.to_le_bytes());
                message.extend_from_slice(&bytes);
                Ok(InvokeResponseBody::Raw(message))
            }
            other => serde_json::to_string(&other).map(InvokeResponseBody::Json),
        }
    }
}

/// The longest link a pane hands over: past any real address, short of a
/// pasted blob.
const LINK_LIMIT: usize = 2048;

/// The link a ⌘-click may open: a web address and nothing else (spec story 46).
///
/// An allow-list, for the reason attachments have one: the question is what
/// macOS will *do* with it. A `file:` URL opens whatever it names, scripts
/// included, and every other scheme hands the text to an app that registered
/// for it. Shell output is anybody's to write, so a link in it is held to
/// `http` and `https` with a host, no whitespace and no control characters.
pub fn link_to_open(url: &str) -> AppResult<&str> {
    let lower = url.get(..8).unwrap_or(url).to_ascii_lowercase();
    let rest = if lower.starts_with("https://") {
        &url[8..]
    } else if lower.starts_with("http://") {
        &url[7..]
    } else {
        ""
    };
    // The authority's host: past any `user@`, short of any `:port`.
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = authority.rsplit('@').next().unwrap_or("");
    let host_present = !host.is_empty() && !host.starts_with(':');
    let clean = !url.chars().any(|c| c.is_whitespace() || c.is_control());
    if host_present && clean && url.len() <= LINK_LIMIT {
        return Ok(url);
    }
    Err(AppError::new(
        ErrorCode::PermissionDenied,
        "LongClaw opens web links from a terminal, and that is not one.",
        false,
    ))
}

#[cfg(test)]
mod link_tests {
    use super::link_to_open;

    #[test]
    fn a_web_address_is_opened_as_it_is() {
        for url in [
            "https://longclaw.io/docs",
            "http://localhost:5173/?q=1#top",
            "HTTPS://Example.com",
        ] {
            assert_eq!(link_to_open(url).unwrap(), url);
        }
    }

    #[test]
    fn anything_else_is_refused() {
        for url in [
            "file:///Users/me/fix.command",
            "javascript:alert(1)",
            "vscode://file/etc/passwd",
            "ssh://host",
            "https://",
            "https:///path",
            "http://:80",
            "https://@",
            "https://me@:443/",
            "https://a b",
            "https://a\u{7}b",
            "mailto:me@example.com",
            "",
        ] {
            assert!(link_to_open(url).is_err(), "{url:?} was let through");
        }
        let long = format!("https://example.com/{}", "a".repeat(2048));
        assert!(link_to_open(&long).is_err());
    }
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

    #[test]
    fn json_contract_terminal_created() {
        let fixture: Value =
            serde_json::from_str(include_str!("../tests/fixtures/ipc-contract.json"))
                .expect("IPC contract fixture must be valid JSON");
        let created = super::client::CreatedTerminal {
            id: "t1".to_owned(),
            pid: 4242,
            resumed: Some(longclaw_terminal_host::protocol::Agent::Claude),
        };
        assert_eq!(
            serde_json::to_value(created).unwrap(),
            fixture["terminalCreated"],
            "terminal_create's JSON contract changed"
        );
    }

    #[test]
    fn json_contract_terminal_resumable() {
        let fixture: Value =
            serde_json::from_str(include_str!("../tests/fixtures/ipc-contract.json"))
                .expect("IPC contract fixture must be valid JSON");
        let resumable = vec![super::client::ResumableTerminal {
            id: "t3".to_owned(),
            agent: longclaw_terminal_host::protocol::Agent::Codex,
        }];
        assert_eq!(
            serde_json::to_value(resumable).unwrap(),
            fixture["terminalResumable"],
            "terminal_resumable's JSON contract changed"
        );
    }

    #[test]
    fn json_contract_terminal_list() {
        use super::client::TerminalSummary;

        let fixture: Value =
            serde_json::from_str(include_str!("../tests/fixtures/ipc-contract.json"))
                .expect("IPC contract fixture must be valid JSON");
        let list = vec![
            TerminalSummary {
                id: "t1".to_owned(),
                exited: false,
                title: None,
                cwd: Some("/Users/me/longclaw".to_owned()),
                command: Some("npm run dev".to_owned()),
                running: true,
                exit_code: None,
                agent: Some(super::client::TerminalAgent {
                    agent: longclaw_terminal_host::protocol::Agent::Claude,
                    status: Some(longclaw_terminal_host::protocol::AgentStatus::NeedsYou),
                }),
            },
            TerminalSummary {
                id: "t2".to_owned(),
                exited: true,
                title: Some("build".to_owned()),
                cwd: None,
                command: None,
                running: false,
                exit_code: Some(1),
                agent: None,
            },
        ];
        assert_eq!(
            serde_json::to_value(list).unwrap(),
            fixture["terminalList"],
            "terminal_list's JSON contract changed"
        );
    }

    #[test]
    fn json_contract_terminal_errors() {
        use longclaw_terminal_host::protocol::TerminalId;

        use super::client::{handover_failed, not_attached, other_version, reconnecting};

        let fixture: Value =
            serde_json::from_str(include_str!("../tests/fixtures/ipc-contract.json"))
                .expect("IPC contract fixture must be valid JSON");
        for (name, error) in [
            ("reconnecting", reconnecting()),
            ("otherVersion", other_version(1)),
            ("handoverFailed", handover_failed(8)),
            ("notAttached", not_attached(&TerminalId("t1".to_owned()))),
            ("linkRefused", super::link_to_open("file:///x").unwrap_err()),
        ] {
            assert_eq!(
                serde_json::to_value(error).unwrap(),
                fixture["terminalErrors"][name],
                "the {name} error's JSON contract changed"
            );
        }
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
                at: 1_798_156_800_000,
            },
        );
    }

    #[test]
    fn json_contract_terminal_output_message() {
        use tauri::ipc::InvokeResponseBody;

        let fixture: Value =
            serde_json::from_str(include_str!("../tests/fixtures/ipc-contract.json"))
                .expect("IPC contract fixture must be valid JSON");
        let output = TerminalFrame::Output {
            bytes: vec![b'o', b'k', 0xC3],
            at: 1_798_156_800_000,
        };
        let InvokeResponseBody::Raw(message) = output.into_message().unwrap() else {
            panic!("output did not go as bytes");
        };
        assert_eq!(
            serde_json::to_value(message).unwrap(),
            fixture["terminalOutputMessage"],
            "output's bytes on the Channel changed"
        );
        let InvokeResponseBody::Json(cleared) = TerminalFrame::Cleared.into_message().unwrap()
        else {
            panic!("a frame other than output did not go as JSON");
        };
        assert_eq!(
            serde_json::from_str::<Value>(&cleared).unwrap(),
            expected("cleared")
        );
    }

    #[test]
    fn json_contract_terminal_cleared() {
        assert_contract("cleared", TerminalFrame::Cleared);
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

    #[test]
    fn json_contract_terminal_lost() {
        assert_contract("lost", TerminalFrame::Lost);
    }
}
