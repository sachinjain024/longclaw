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
//! without encoding; it is empty for every other frame. The app's host client
//! and the tests speak it through [`read_frame`] and [`write_frame`].
//!
//! The spec fixes one thing about the shape: `hello` and its reply never change
//! shape, so that a newer app can always ask an older host what it speaks.
//!
//! Requests, client to host:
//!
//! | type     | fields                    | payload | answer                          |
//! |----------|---------------------------|---------|---------------------------------|
//! | `hello`  | `protocolVersion`         |         | `hello`                         |
//! | `create` | `cols`, `rows`, `cwd`?    |         | `created` `{ id, pid }`         |
//! | `attach` | `id`                      |         | `snapshot`, then the stream     |
//! | `detach` | `id`                      |         | none; the stream stops          |
//! | `input`  | `id`                      | bytes   | none                            |
//! | `resize` | `id`, `cols`, `rows`      |         | none                            |
//! | `list`   |                           |         | `terminals` `{ terminals }`     |
//!
//! Each entry of `terminals` is `{ id, pid, exited, attached }`, where
//! `attached` counts the clients receiving its stream.
//!
//! Frames the host sends: `hello` `{ protocolVersion, handoff }`; `created`;
//! `snapshot` `{ id, cols, rows }` with the repaint as payload; `output`
//! `{ id }` with bytes; `exit` `{ id, code, signal }`, the last frame for a
//! terminal; `terminals`; and `error` `{ message }` for a request it refused.
//!
//! A frame is at most [`MAX_FRAME`] bytes in each part, so a corrupt length
//! cannot make either side allocate without bound.

use std::io::{self, Read, Write};

use serde_json::Value;

/// The version `hello` reports. A change to any frame other than `hello`
/// raises it.
pub const PROTOCOL_VERSION: u32 = 1;

/// The largest header or payload either side accepts.
pub const MAX_FRAME: u32 = 16 * 1024 * 1024;

/// One frame: its header, whose `type` names it, and its payload.
#[derive(Debug, Clone, PartialEq)]
pub struct Frame {
    pub header: Value,
    pub payload: Vec<u8>,
}

impl Frame {
    pub fn new(header: Value) -> Self {
        Frame {
            header,
            payload: Vec::new(),
        }
    }

    pub fn with_payload(header: Value, payload: Vec<u8>) -> Self {
        Frame { header, payload }
    }

    /// The header's `type`, or `""`.
    pub fn kind(&self) -> &str {
        self.header
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("")
    }

    /// A string field of the header.
    pub fn str(&self, key: &str) -> Option<&str> {
        self.header.get(key).and_then(Value::as_str)
    }

    /// An unsigned field of the header.
    pub fn u64(&self, key: &str) -> Option<u64> {
        self.header.get(key).and_then(Value::as_u64)
    }
}

pub fn write_frame(writer: &mut impl Write, frame: &Frame) -> io::Result<()> {
    let header = serde_json::to_vec(&frame.header)?;
    let mut bytes = Vec::with_capacity(8 + header.len() + frame.payload.len());
    bytes.extend_from_slice(&length(header.len())?.to_be_bytes());
    bytes.extend_from_slice(&header);
    bytes.extend_from_slice(&length(frame.payload.len())?.to_be_bytes());
    bytes.extend_from_slice(&frame.payload);
    // One write per frame, so two writers sharing a socket cannot interleave
    // halves of their frames.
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

    #[test]
    fn a_frame_round_trips_with_and_without_a_payload() {
        let frames = [
            Frame::new(json!({ "type": "hello", "protocolVersion": 1 })),
            Frame::with_payload(
                json!({ "type": "input", "id": "t1" }),
                b"ls\r\x00\xff".to_vec(),
            ),
        ];
        let mut wire = Vec::new();
        for frame in &frames {
            write_frame(&mut wire, frame).unwrap();
        }
        let mut reader = wire.as_slice();
        for frame in &frames {
            assert_eq!(read_frame(&mut reader).unwrap().as_ref(), Some(frame));
        }
        assert_eq!(read_frame(&mut reader).unwrap(), None, "a clean end");
    }

    #[test]
    fn a_frame_cut_short_is_an_error_not_an_end() {
        let mut wire = Vec::new();
        write_frame(&mut wire, &Frame::new(json!({ "type": "list" }))).unwrap();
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
