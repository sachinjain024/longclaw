//! The frozen handshake (LC-291a 7.1; spec § The host, _Updates hand the PTYs
//! over_).
//!
//! `hello` is the one exchange every build of the app and of the host speaks,
//! whatever [`PROTOCOL_VERSION`] each was built with: a newer app says it to
//! an older host to learn that the host is older, and a newer host in receive
//! mode says it before asking for a `handoff`. So it is read here with a shape
//! of its own, not through [`Message`](crate::protocol::Message), whose other
//! variants are free to change: what decodes an answer here may never depend
//! on them.
//!
//! On the wire, and never to change:
//!
//! ```text
//! request  {"type":"hello","protocolVersion":<u32>}
//! answer   {"type":"hello","protocolVersion":<u32>,"handoff":<bool>}
//! ```
//!
//! Each is a frame (`protocol.rs`) with an empty payload. A field added to
//! either later is ignored by every build before it, which is the only way it
//! may ever grow.
//!
//! The handoff that follows `hello` between two hosts is frozen with it, from
//! version [`HANDOFF_SINCE`]: the `handoff`, `adopted` and `received`
//! requests, the [`Session`](crate::handoff::Session) frame and the markers
//! (`handoff.rs`). The tests below pin both.

use std::io::{self, Read, Write};

use serde::Deserialize;

use crate::protocol::{read_frame, write_frame, Request, PROTOCOL_VERSION};

/// The first protocol version whose host can hand its terminals over.
pub const HANDOFF_SINCE: u32 = 2;

/// What a host says of itself in answer to `hello`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostHello {
    pub protocol_version: u32,
    /// The host is handing its terminals to a newer one: ask again shortly.
    pub handoff: bool,
}

/// The answer's frozen shape: the `type` is checked, everything else a later
/// build might add is ignored.
#[derive(Deserialize)]
struct Answer {
    #[serde(rename = "type")]
    kind: String,
    #[serde(flatten)]
    hello: HostHello,
}

/// Say `hello` with this build's version, and read the host's answer.
pub fn say_hello(stream: &mut (impl Read + Write)) -> io::Result<HostHello> {
    write_frame(
        stream,
        &Request::Hello {
            protocol_version: PROTOCOL_VERSION,
        },
        b"",
    )?;
    let frame = read_frame(stream)?.ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::UnexpectedEof,
            "the host closed the connection before answering hello",
        )
    })?;
    read_answer(&frame.header)
}

fn read_answer(header: &serde_json::Value) -> io::Result<HostHello> {
    let answer = Answer::deserialize(header).map_err(|error| {
        io::Error::new(
            io::ErrorKind::InvalidData,
            format!("the host answered hello with {header}: {error}"),
        )
    })?;
    if answer.kind != "hello" {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("the host answered hello with {header}"),
        ));
    }
    Ok(answer.hello)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::handoff::Session;
    use crate::process::ProcessIdentity;
    use crate::protocol::{Message, Size, TerminalId};
    use serde_json::json;
    use std::os::unix::net::UnixStream;

    /// A frame's bytes: its header's length, the header, and an empty payload.
    fn frame(header: &str) -> Vec<u8> {
        let mut bytes = (header.len() as u32).to_be_bytes().to_vec();
        bytes.extend_from_slice(header.as_bytes());
        bytes.extend_from_slice(&0u32.to_be_bytes());
        bytes
    }

    fn written(header: &impl serde::Serialize) -> Vec<u8> {
        let mut bytes = Vec::new();
        write_frame(&mut bytes, header, b"").unwrap();
        bytes
    }

    /// The bytes on the wire, exactly: a change here strands every app and
    /// host built before it.
    #[test]
    fn hello_is_these_bytes_both_ways() {
        assert_eq!(
            written(&Request::Hello {
                protocol_version: 9
            }),
            frame(r#"{"type":"hello","protocolVersion":9}"#)
        );
        assert_eq!(
            written(&Message::Hello {
                protocol_version: 9,
                handoff: false
            }),
            frame(r#"{"type":"hello","protocolVersion":9,"handoff":false}"#)
        );
    }

    #[test]
    fn an_answer_is_read_as_any_build_wrote_it() {
        // An older host's, and one from a later build that added a field.
        for (header, expected) in [
            (
                json!({ "type": "hello", "protocolVersion": 2, "handoff": true }),
                HostHello {
                    protocol_version: 2,
                    handoff: true,
                },
            ),
            (
                json!({ "type": "hello", "protocolVersion": 40, "handoff": false, "since": "x" }),
                HostHello {
                    protocol_version: 40,
                    handoff: false,
                },
            ),
        ] {
            assert_eq!(read_answer(&header).unwrap(), expected);
        }
        assert!(read_answer(&json!({ "type": "error", "code": "bad_request" })).is_err());
        assert!(read_answer(&json!({ "type": "hello", "protocolVersion": 2 })).is_err());
    }

    #[test]
    fn hello_round_trips_over_a_socket() {
        let (mut app, mut host) = UnixStream::pair().unwrap();
        let answering = std::thread::spawn(move || {
            let asked = read_frame(&mut host).unwrap().unwrap();
            assert_eq!(
                asked.header,
                json!({ "type": "hello", "protocolVersion": PROTOCOL_VERSION })
            );
            host.write_all(&frame(
                r#"{"type":"hello","protocolVersion":3,"handoff":false}"#,
            ))
            .unwrap();
        });
        assert_eq!(
            say_hello(&mut app).unwrap(),
            HostHello {
                protocol_version: 3,
                handoff: false
            }
        );
        answering.join().unwrap();
    }

    /// The handoff a newer host asks an older one for, frozen with `hello`.
    #[test]
    fn the_handoff_exchange_is_these_shapes() {
        let cases = [
            (written(&Request::Handoff), r#"{"type":"handoff"}"#),
            (
                written(&Request::Adopted {
                    id: TerminalId("t1".into()),
                }),
                r#"{"type":"adopted","id":"t1"}"#,
            ),
            (written(&Request::Received), r#"{"type":"received"}"#),
        ];
        for (bytes, header) in cases {
            assert_eq!(bytes, frame(header), "{header}");
        }
        let session = Session {
            id: TerminalId("t3".into()),
            size: Size { cols: 80, rows: 24 },
            shell: ProcessIdentity {
                pid: 41,
                start_time: 7,
            },
            title: Some("vim".into()),
        };
        let wire = json!({
            "id": "t3",
            "size": { "cols": 80, "rows": 24 },
            "shell": { "pid": 41, "startTime": 7 },
            "title": "vim",
        });
        assert_eq!(serde_json::to_value(&session).unwrap(), wire);
        assert_eq!(serde_json::from_value::<Session>(wire).unwrap(), session);
    }
}
