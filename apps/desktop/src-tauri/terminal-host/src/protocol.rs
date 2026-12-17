//! The host's socket protocol (LC-291a, spec § The host and Testing seam 1).
//!
//! The socket carries frames. A frame is a JSON header and a byte payload,
//! each preceded by its length as a big-endian `u32`:
//!
//! ```text
//! u32 header length | header (JSON object with a "type") | u32 payload length | payload
//! ```
//!
//! The payload carries terminal bytes (input, output, a snapshot) so they cross
//! without encoding; it is empty for every other frame. Headers are the two
//! closed, tagged shapes below, camelCase on the wire as ADR 0007 has the app's
//! own IPC: a client sends a [`Request`], the host sends a [`Message`].
//!
//! | request  | answer                                             |
//! |----------|----------------------------------------------------|
//! | `hello`  | `hello`                                            |
//! | `create` | `created`                                          |
//! | `attach` | `snapshot` (the repaint as payload), then the stream: `output` frames, and `exit` last |
//! | `detach` | none; the stream stops                             |
//! | `input`  | none; the payload is written to the shell          |
//! | `resize` | none                                               |
//! | `list`   | `terminals`                                        |
//! | `clear`  | none; each attached stream gets `cleared`          |
//! | `close`  | `closed`; the terminal's processes are hung up and it leaves the list |
//! | `stop`   | `stopped`, once every terminal's processes have gone |
//! | `handoff` | the handoff stream (`handoff.rs`), then the host exits |
//!
//! A request the host refuses is answered with an `error`, in ADR 0010's shape
//! (`code`, `message`, `recoverable`, `context`), and the connection stays
//! open. The spec fixes one thing about the shapes: `hello` and its answer
//! never change, so a newer app can always ask an older host what it speaks.
//!
//! A frame is at most [`MAX_FRAME`] bytes in each part, so a corrupt length
//! cannot make either side allocate without bound.

use std::collections::BTreeMap;
use std::io::{self, Read, Write};
use std::path::PathBuf;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The version `hello` reports. A change to any shape other than `hello`
/// raises it. 2 added the handoff (`handoff`, `adopted`, `received`).
/// 3 adds the app's CLI directory to create. 4 adds `clear`, and each
/// terminal's title, folder and command to `terminals`. 5 adds `close` and
/// `stop`, and whether each terminal is running something to `terminals`.
/// 6 adds each ended terminal's exit code to `terminals`. 7 adds create's
/// `floor`, the number a new terminal's id must be above.
pub const PROTOCOL_VERSION: u32 = 7;

/// The largest header or payload either side accepts.
pub const MAX_FRAME: u32 = 16 * 1024 * 1024;

/// A terminal's id, unique within one host.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct TerminalId(pub String);

impl std::fmt::Display for TerminalId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// A terminal's size in cells.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Size {
    pub cols: u16,
    pub rows: u16,
}

impl Size {
    /// The range a side may be: a terminal of one column cannot wrap, and a
    /// thousand is past any screen.
    pub const RANGE: std::ops::RangeInclusive<u16> = 2..=1000;

    pub fn is_valid(self) -> bool {
        Self::RANGE.contains(&self.cols) && Self::RANGE.contains(&self.rows)
    }
}

/// What a client asks of the host.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    Hello {
        protocol_version: u32,
    },
    /// Start a shell. `cwd` is the project root; `ticket` is set on a
    /// ticket's terminal.
    Create {
        #[serde(flatten)]
        size: Size,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        cwd: Option<PathBuf>,
        /// The app bundle's MacOS folder. The host runs from Application Support.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        cli_dir: Option<PathBuf>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        ticket: Option<String>,
        /// The new terminal's id is numbered above `t<floor>` (LC-291a 5.1):
        /// the app names every id its rows and its store still hold, so a
        /// host that adopted none of them (after a reboot or a crash) never
        /// gives one of them out again. Absent, the host's own count.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        floor: Option<u64>,
    },
    Attach {
        id: TerminalId,
    },
    Detach {
        id: TerminalId,
    },
    /// The payload is the bytes to write.
    Input {
        id: TerminalId,
    },
    Resize {
        id: TerminalId,
        #[serde(flatten)]
        size: Size,
    },
    List,
    /// Clear everything but the cursor's line, and the scrollback, in the
    /// host's model and in every attached client's (`cleared`).
    Clear {
        id: TerminalId,
    },
    /// ⌘W (LC-291a 3.6): hang up every process on the terminal, the shell
    /// included, kill whichever is left after a grace, and forget it.
    Close {
        id: TerminalId,
    },
    /// _Quit and Stop All Terminals_ (3.6): close every terminal, and answer
    /// once all of their processes have gone.
    Stop,
    /// From a newer host in receive mode: send me your terminals
    /// (`handoff.rs`). The answer is the handoff stream, not a frame.
    Handoff,
    /// From the receiving host, during a handoff: this terminal is mine now.
    Adopted {
        id: TerminalId,
    },
    /// From the receiving host, after the end marker: every terminal arrived.
    /// The old host lets go of the lock and exits on this, and not before.
    Received,
}

/// What the host sends.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Message {
    Hello {
        protocol_version: u32,
        /// Whether this host is handing its terminals to a newer one
        /// (checklist 2.3). A client that sees `true` reconnects shortly and
        /// finds the new host, with the same terminals, at the same socket.
        handoff: bool,
    },
    Created {
        id: TerminalId,
        pid: u32,
    },
    /// The payload repaints the terminal on a fresh one of this size.
    Snapshot {
        id: TerminalId,
        #[serde(flatten)]
        size: Size,
    },
    /// The payload is what the shell wrote.
    Output {
        id: TerminalId,
    },
    /// _Clear Terminal_ ran here: clear the pane as xterm's `clear` does,
    /// after every frame before this one.
    Cleared {
        id: TerminalId,
    },
    /// The shell has ended: the last frame for this terminal. `code` is its
    /// exit status, or `signal` the signal that ended it.
    Exit {
        id: TerminalId,
        code: Option<i32>,
        signal: Option<i32>,
    },
    Terminals {
        terminals: Vec<TerminalInfo>,
    },
    /// The terminal is closed: it is no longer listed, and its processes are
    /// on their way out.
    Closed {
        id: TerminalId,
    },
    /// Every terminal is closed, and every process that was on one has gone.
    Stopped,
    Error(HostError),
}

/// One entry of `terminals`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalInfo {
    pub id: TerminalId,
    pub pid: u32,
    pub exited: bool,
    /// How many clients are receiving its stream.
    pub attached: usize,
    /// The last title set, while the foreground process group that set it is
    /// still in front (or always, when the host cannot tell who set it).
    #[serde(default)]
    pub title: Option<String>,
    /// The working folder of the process in the foreground.
    #[serde(default)]
    pub cwd: Option<PathBuf>,
    /// The foreground process's command line, as its name shows it.
    #[serde(default)]
    pub command: Option<String>,
    /// Whether anything besides the shell is on the terminal: a foreground
    /// job or a background one (`jobs.rs`, the running rule). ⌘W warns when
    /// it is.
    #[serde(default)]
    pub running: bool,
    /// The code an ended shell exited with (LC-291a 3.8): the row's
    /// `exited N`. `None` while it runs, and when there is no code to give:
    /// a signal ended it, or it was adopted in a handoff and is not this
    /// host's child to collect.
    #[serde(default)]
    pub exit_code: Option<i32>,
}

/// A refused request, in ADR 0010's shape.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HostError {
    pub code: ErrorCode,
    pub message: String,
    /// Whether trying again may succeed.
    pub recoverable: bool,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub context: BTreeMap<String, String>,
}

/// What a client switches on. Closed: a new failure gets a new code.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// The frame is not a request this host knows, or a field is out of range.
    BadRequest,
    /// No terminal has that id.
    UnknownTerminal,
    /// The shell could not be started.
    SpawnFailed,
    /// Writing to or resizing the terminal failed.
    TerminalIo,
    /// The host is handing its terminals to a newer one and starts none
    /// meanwhile. Try again on the new host.
    HandingOff,
}

impl HostError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        HostError {
            code,
            message: message.into(),
            recoverable: matches!(
                code,
                ErrorCode::SpawnFailed | ErrorCode::TerminalIo | ErrorCode::HandingOff
            ),
            context: BTreeMap::new(),
        }
    }

    pub fn with(mut self, key: &str, value: impl Into<String>) -> Self {
        self.context.insert(key.to_owned(), value.into());
        self
    }
}

/// One frame as read off the wire: a header not yet known to be well formed,
/// and the payload.
#[derive(Debug, Clone, PartialEq)]
pub struct Frame {
    pub header: Value,
    pub payload: Vec<u8>,
}

impl Frame {
    /// The header as `T`, or why it is not one.
    pub fn decode<T: DeserializeOwned>(&self) -> Result<T, serde_json::Error> {
        T::deserialize(&self.header)
    }
}

/// Write `header` and `payload` as one frame, in one write, so two writers
/// sharing a socket cannot interleave halves of their frames.
pub fn write_frame(
    writer: &mut impl Write,
    header: &impl Serialize,
    payload: &[u8],
) -> io::Result<()> {
    let header = serde_json::to_vec(header)?;
    let mut bytes = Vec::with_capacity(8 + header.len() + payload.len());
    bytes.extend_from_slice(&length(header.len())?.to_be_bytes());
    bytes.extend_from_slice(&header);
    bytes.extend_from_slice(&length(payload.len())?.to_be_bytes());
    bytes.extend_from_slice(payload);
    writer.write_all(&bytes)?;
    writer.flush()
}

/// The next frame, or `None` when the other side closed between frames.
pub fn read_frame(reader: &mut impl Read) -> io::Result<Option<Frame>> {
    let mut length = [0u8; 4];
    match reader.read_exact(&mut length) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(error) => return Err(error),
    }
    let header = read_part(reader, u32::from_be_bytes(length))?;
    let header: Value = serde_json::from_slice(&header)?;
    if !header.is_object() {
        return Err(invalid("a frame header is not a JSON object"));
    }
    reader.read_exact(&mut length)?;
    let payload = read_part(reader, u32::from_be_bytes(length))?;
    Ok(Some(Frame { header, payload }))
}

fn read_part(reader: &mut impl Read, length: u32) -> io::Result<Vec<u8>> {
    if length > MAX_FRAME {
        return Err(invalid("a frame is larger than MAX_FRAME"));
    }
    let mut bytes = vec![0; length as usize];
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

fn length(size: usize) -> io::Result<u32> {
    u32::try_from(size)
        .ok()
        .filter(|&size| size <= MAX_FRAME)
        .ok_or_else(|| invalid("a frame is larger than MAX_FRAME"))
}

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn id(id: &str) -> TerminalId {
        TerminalId(id.into())
    }

    #[test]
    fn a_frame_round_trips_with_and_without_a_payload() {
        let mut wire = Vec::new();
        write_frame(&mut wire, &Request::List, b"").unwrap();
        write_frame(&mut wire, &Request::Input { id: id("t1") }, b"ls\r\x00\xff").unwrap();
        let mut reader = wire.as_slice();
        let first = read_frame(&mut reader).unwrap().unwrap();
        assert_eq!(first.decode::<Request>().unwrap(), Request::List);
        assert!(first.payload.is_empty());
        let second = read_frame(&mut reader).unwrap().unwrap();
        assert_eq!(
            second.decode::<Request>().unwrap(),
            Request::Input { id: id("t1") }
        );
        assert_eq!(second.payload, b"ls\r\x00\xff");
        assert_eq!(read_frame(&mut reader).unwrap(), None, "a clean end");
    }

    /// The wire shapes, pinned: the app's host client will be written against
    /// these, and `hello` may never change.
    #[test]
    fn the_shapes_on_the_wire() {
        let cases = [
            (
                serde_json::to_value(Request::Hello {
                    protocol_version: 1,
                })
                .unwrap(),
                json!({ "type": "hello", "protocolVersion": 1 }),
            ),
            (
                serde_json::to_value(Message::Hello {
                    protocol_version: 1,
                    handoff: false,
                })
                .unwrap(),
                json!({ "type": "hello", "protocolVersion": 1, "handoff": false }),
            ),
            (
                serde_json::to_value(Request::Create {
                    size: Size { cols: 80, rows: 24 },
                    cwd: Some("/p".into()),
                    cli_dir: Some("/app".into()),
                    ticket: None,
                    floor: None,
                })
                .unwrap(),
                json!({ "type": "create", "cols": 80, "rows": 24, "cwd": "/p", "cliDir": "/app" }),
            ),
            (
                serde_json::to_value(Request::Create {
                    size: Size { cols: 80, rows: 24 },
                    cwd: None,
                    cli_dir: None,
                    ticket: None,
                    floor: Some(7),
                })
                .unwrap(),
                json!({ "type": "create", "cols": 80, "rows": 24, "floor": 7 }),
            ),
            (
                serde_json::to_value(Message::Snapshot {
                    id: id("t1"),
                    size: Size { cols: 80, rows: 24 },
                })
                .unwrap(),
                json!({ "type": "snapshot", "id": "t1", "cols": 80, "rows": 24 }),
            ),
            (
                serde_json::to_value(Message::Exit {
                    id: id("t1"),
                    code: Some(3),
                    signal: None,
                })
                .unwrap(),
                json!({ "type": "exit", "id": "t1", "code": 3, "signal": null }),
            ),
            (
                serde_json::to_value(Request::Close { id: id("t1") }).unwrap(),
                json!({ "type": "close", "id": "t1" }),
            ),
            (
                serde_json::to_value(Message::Closed { id: id("t1") }).unwrap(),
                json!({ "type": "closed", "id": "t1" }),
            ),
            (
                serde_json::to_value(Request::Stop).unwrap(),
                json!({ "type": "stop" }),
            ),
            (
                serde_json::to_value(Message::Stopped).unwrap(),
                json!({ "type": "stopped" }),
            ),
            (
                serde_json::to_value(Message::Error(
                    HostError::new(ErrorCode::UnknownTerminal, "No terminal t9.").with("id", "t9"),
                ))
                .unwrap(),
                json!({
                    "type": "error",
                    "code": "unknown_terminal",
                    "message": "No terminal t9.",
                    "recoverable": false,
                    "context": { "id": "t9" },
                }),
            ),
        ];
        for (actual, expected) in cases {
            assert_eq!(actual, expected);
        }
    }

    #[test]
    fn a_request_parses_from_the_wire_shape() {
        let frame = Frame {
            header: json!({ "type": "resize", "id": "t2", "cols": 100, "rows": 30 }),
            payload: Vec::new(),
        };
        assert_eq!(
            frame.decode::<Request>().unwrap(),
            Request::Resize {
                id: id("t2"),
                size: Size {
                    cols: 100,
                    rows: 30
                }
            }
        );
        let unknown = Frame {
            header: json!({ "type": "reboot" }),
            payload: Vec::new(),
        };
        assert!(unknown.decode::<Request>().is_err());
    }

    #[test]
    fn a_frame_cut_short_is_an_error_not_an_end() {
        let mut wire = Vec::new();
        write_frame(&mut wire, &Request::List, b"").unwrap();
        wire.truncate(wire.len() - 2);
        assert!(read_frame(&mut wire.as_slice()).is_err());
    }

    #[test]
    fn an_oversized_length_is_refused_before_allocating() {
        let wire = (MAX_FRAME + 1).to_be_bytes();
        let error = read_frame(&mut wire.as_slice()).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidData);
    }

    #[test]
    fn a_header_that_is_not_an_object_is_refused() {
        let mut wire = Vec::new();
        wire.extend_from_slice(&2u32.to_be_bytes());
        wire.extend_from_slice(b"[]");
        wire.extend_from_slice(&0u32.to_be_bytes());
        assert!(read_frame(&mut wire.as_slice()).is_err());
    }
}
