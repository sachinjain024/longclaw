//! Handing terminals to a newer host (LC-291a, spec § The host, checklist 2.3).
//!
//! An update starts the new host in receive mode. It connects to the running
//! host's socket, says `hello`, and asks for a `handoff`. The old host then
//! sends, on that connection, each live terminal as two parts:
//!
//! 1. a one-byte marker carrying the PTY's master file descriptor as
//!    `SCM_RIGHTS`, so the new host holds the same PTY, not a copy of it;
//! 2. a frame whose header is the [`Session`] and whose payload is the
//!    terminal's snapshot.
//!
//! A marker with no descriptor ends the stream. The new host answers each
//! session with `adopted`, and the end with `received`; only then does the old
//! host let go of the lock and exit. Until then nothing has been given up: the
//! old host still holds every PTY, so if the new one fails at any point, the
//! old host takes its terminals back and no shell notices.
//!
//! The markers are read one byte at a time with `recvmsg`, and frames with
//! exact reads, so a descriptor always arrives with the byte it was sent on.
//!
//! A terminal whose shell has already exited is not handed over: there is
//! nothing left to keep, and its last screen goes with the old host.

use std::io;
use std::mem;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::hello::{say_hello, HANDOFF_SINCE};
use crate::process::ProcessIdentity;
use crate::protocol::{read_frame, write_frame, Request, Size, TerminalId, PROTOCOL_VERSION};

/// The marker byte that carries a terminal's descriptor.
const SESSION: u8 = b'S';
/// The marker byte, with no descriptor, that ends the stream.
const END: u8 = b'E';

/// What a terminal is, beyond its PTY, as one host hands it to the next.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: TerminalId,
    pub size: Size,
    /// The shell, checked by start time before the new host adopts it.
    pub shell: ProcessIdentity,
    pub title: Option<String>,
}

/// The longest either side waits for the other mid-handoff. A side that has
/// not answered by then is gone, and the old host takes its terminals back.
pub const PATIENCE: Duration = Duration::from_secs(10);

/// A terminal as the new host receives it.
#[derive(Debug)]
pub struct Adoption {
    pub session: Session,
    pub master: OwnedFd,
    /// Replayed into the new host's model, which then matches the old one's.
    pub snapshot: Vec<u8>,
}

/// One marker read off the stream.
#[derive(Debug)]
pub enum Marker {
    /// A terminal follows: its PTY's master.
    Session(OwnedFd),
    /// No more terminals.
    End,
}

/// Send a terminal's PTY master.
pub fn send_session(stream: &UnixStream, fd: RawFd) -> io::Result<()> {
    send_marker(stream, SESSION, Some(fd))
}

/// End the stream.
pub fn send_end(stream: &UnixStream) -> io::Result<()> {
    send_marker(stream, END, None)
}

fn send_marker(stream: &UnixStream, byte: u8, fd: Option<RawFd>) -> io::Result<()> {
    let mut data = [byte];
    let mut iov = libc::iovec {
        iov_base: data.as_mut_ptr() as *mut libc::c_void,
        iov_len: 1,
    };
    // SAFETY: CMSG_SPACE is a size computation.
    let space = unsafe { libc::CMSG_SPACE(mem::size_of::<RawFd>() as u32) } as usize;
    let mut control = vec![0u8; space];
    // SAFETY: an all-zero msghdr is valid; every pointer set below outlives
    // the sendmsg call.
    let mut message: libc::msghdr = unsafe { mem::zeroed() };
    message.msg_iov = &mut iov;
    message.msg_iovlen = 1;
    if let Some(fd) = fd {
        message.msg_control = control.as_mut_ptr() as *mut libc::c_void;
        message.msg_controllen = space as libc::socklen_t;
        // SAFETY: the control buffer has room for one header and one fd, as
        // CMSG_SPACE computed.
        unsafe {
            let header = libc::CMSG_FIRSTHDR(&message);
            (*header).cmsg_level = libc::SOL_SOCKET;
            (*header).cmsg_type = libc::SCM_RIGHTS;
            (*header).cmsg_len = libc::CMSG_LEN(mem::size_of::<RawFd>() as u32) as _;
            std::ptr::write_unaligned(libc::CMSG_DATA(header) as *mut RawFd, fd);
        }
    }
    // SAFETY: a valid socket and a fully initialised msghdr.
    let sent = unsafe { libc::sendmsg(stream.as_raw_fd(), &message, 0) };
    match sent {
        1 => Ok(()),
        -1 => Err(io::Error::last_os_error()),
        _ => Err(io::Error::new(
            io::ErrorKind::WriteZero,
            "the marker was not sent",
        )),
    }
}

/// Read the next marker.
pub fn recv_marker(stream: &UnixStream) -> io::Result<Marker> {
    let mut data = [0u8; 1];
    let mut iov = libc::iovec {
        iov_base: data.as_mut_ptr() as *mut libc::c_void,
        iov_len: 1,
    };
    // SAFETY: CMSG_SPACE is a size computation.
    let space = unsafe { libc::CMSG_SPACE(mem::size_of::<RawFd>() as u32) } as usize;
    let mut control = vec![0u8; space];
    // SAFETY: as in send_marker.
    let mut message: libc::msghdr = unsafe { mem::zeroed() };
    message.msg_iov = &mut iov;
    message.msg_iovlen = 1;
    message.msg_control = control.as_mut_ptr() as *mut libc::c_void;
    message.msg_controllen = space as libc::socklen_t;
    // SAFETY: a valid socket and buffers that outlive the call.
    let received = unsafe { libc::recvmsg(stream.as_raw_fd(), &mut message, 0) };
    match received {
        -1 => return Err(io::Error::last_os_error()),
        0 => {
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "the old host closed the handoff",
            ))
        }
        _ => {}
    }
    let fd = received_fd(&message);
    if message.msg_flags & libc::MSG_CTRUNC != 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "a marker carried more descriptors than one",
        ));
    }
    match (data[0], fd) {
        (SESSION, Some(fd)) => Ok(Marker::Session(fd)),
        (END, None) => Ok(Marker::End),
        _ => Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "a handoff marker did not match its descriptor",
        )),
    }
}

fn received_fd(message: &libc::msghdr) -> Option<OwnedFd> {
    // SAFETY: the kernel filled the control buffer; CMSG_FIRSTHDR returns null
    // when it holds no header.
    unsafe {
        let header = libc::CMSG_FIRSTHDR(message);
        if header.is_null()
            || (*header).cmsg_level != libc::SOL_SOCKET
            || (*header).cmsg_type != libc::SCM_RIGHTS
        {
            return None;
        }
        let fd = std::ptr::read_unaligned(libc::CMSG_DATA(header) as *const RawFd);
        // Received descriptors are new in this process and owned here.
        let fd = OwnedFd::from_raw_fd(fd);
        set_cloexec(&fd);
        Some(fd)
    }
}

/// Take every terminal from the host answering at `socket`. `None` when no
/// host answers there, so there is nothing to take.
///
/// On success the old host has been told `received` and is exiting; the
/// caller claims the endpoint next. On an error nothing was taken: the old
/// host still holds every PTY, and the descriptors received so far are
/// dropped. A host from a newer build is an error before anything is asked
/// of it.
pub fn receive(socket: &Path) -> io::Result<Option<Vec<Adoption>>> {
    let mut stream = match UnixStream::connect(socket) {
        Ok(stream) => stream,
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::ConnectionRefused
            ) =>
        {
            return Ok(None)
        }
        Err(error) => return Err(error),
    };
    stream.set_read_timeout(Some(PATIENCE))?;
    stream.set_write_timeout(Some(PATIENCE))?;

    let hello = say_hello(&mut stream)?;
    if hello.protocol_version < HANDOFF_SINCE {
        return Err(io::Error::other(format!(
            "the running host speaks protocol {}, which has no handoff",
            hello.protocol_version
        )));
    }
    // A newer build's host is never handed to this older one: its terminals
    // stay with it, asked nothing past `hello` (LC-291a 17.2).
    if hello.protocol_version > PROTOCOL_VERSION {
        return Err(io::Error::other(format!(
            "the running host speaks protocol {}, newer than this host's {PROTOCOL_VERSION}",
            hello.protocol_version
        )));
    }

    write_frame(&mut stream, &Request::Handoff, b"")?;
    let mut adopted = Vec::new();
    loop {
        let master = match recv_marker(&stream)? {
            Marker::Session(master) => master,
            Marker::End => break,
        };
        let frame = read_frame(&mut stream)?.ok_or_else(closed)?;
        let session: Session = frame
            .decode()
            .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
        if sabotage("exit-after-first") {
            std::process::exit(1);
        }
        if sabotage("fail-after-first") {
            return Err(io::Error::other("the handoff was broken on purpose"));
        }
        write_frame(
            &mut stream,
            &Request::Adopted {
                id: session.id.clone(),
            },
            b"",
        )?;
        adopted.push(Adoption {
            session,
            master,
            snapshot: frame.payload,
        });
    }
    write_frame(&mut stream, &Request::Received, b"")?;
    Ok(Some(adopted))
}

fn closed() -> io::Error {
    io::Error::new(
        io::ErrorKind::UnexpectedEof,
        "the other host closed the handoff",
    )
}

/// Whether a debug build was asked to break the handoff at `point`, which
/// `probe:terminal --self-test` and the tests use to show they would see a
/// lost shell. Release builds never read the variable.
pub fn sabotage(point: &str) -> bool {
    cfg!(debug_assertions)
        && std::env::var("LONGCLAW_TERMINAL_HOST_SABOTAGE").as_deref() == Ok(point)
}

fn set_cloexec(fd: &OwnedFd) {
    // SAFETY: a valid descriptor.
    unsafe { libc::fcntl(fd.as_raw_fd(), libc::F_SETFD, libc::FD_CLOEXEC) };
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::io::{Read, Write};

    #[test]
    fn a_descriptor_crosses_with_its_marker_and_the_end_has_none() {
        let (left, right) = UnixStream::pair().unwrap();
        let (mut reading, writing) = UnixStream::pair().unwrap();
        send_session(&left, writing.as_raw_fd()).unwrap();
        send_end(&left).unwrap();
        drop(writing);

        let Marker::Session(received) = recv_marker(&right).unwrap() else {
            panic!("expected a session");
        };
        // The received descriptor is the same socket: writing to it reaches
        // the other end of the original pair.
        File::from(received).write_all(b"same").unwrap();
        let mut seen = [0u8; 4];
        reading.read_exact(&mut seen).unwrap();
        assert_eq!(&seen, b"same");
        assert!(matches!(recv_marker(&right).unwrap(), Marker::End));
    }

    #[test]
    fn markers_and_frames_interleave_without_losing_a_byte() {
        use crate::protocol::{read_frame, write_frame, Request};
        let (mut left, mut right) = UnixStream::pair().unwrap();
        let (_keep, sent) = UnixStream::pair().unwrap();
        send_session(&left, sent.as_raw_fd()).unwrap();
        write_frame(&mut left, &Request::List, b"snapshot").unwrap();
        send_end(&left).unwrap();

        assert!(matches!(recv_marker(&right).unwrap(), Marker::Session(_)));
        let frame = read_frame(&mut right).unwrap().unwrap();
        assert_eq!(frame.payload, b"snapshot");
        assert!(matches!(recv_marker(&right).unwrap(), Marker::End));
    }

    /// LC-291a 17.2: a newer build's host on the socket is never handed to
    /// this older one. The receiver says hello, hears the newer version and
    /// leaves without asking for the handoff, so the newer host keeps every
    /// terminal.
    #[test]
    fn a_newer_host_is_not_asked_for_its_terminals() {
        use crate::protocol::Message;
        use std::os::unix::net::UnixListener;
        let dir = std::env::temp_dir().join(format!("lchandoff-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let socket = dir.join("socket");
        let listener = UnixListener::bind(&socket).unwrap();
        let newer = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let hello = read_frame(&mut stream).unwrap().unwrap();
            assert!(matches!(
                hello.decode::<Request>(),
                Ok(Request::Hello { .. })
            ));
            write_frame(
                &mut stream,
                &Message::Hello {
                    protocol_version: PROTOCOL_VERSION + 1,
                    handoff: false,
                },
                b"",
            )
            .unwrap();
            // What the receiver asks next, if anything, before it goes.
            stream.set_read_timeout(Some(PATIENCE)).unwrap();
            read_frame(&mut stream)
                .ok()
                .flatten()
                .map(|frame| frame.header)
        });
        let refused = receive(&socket);
        let asked = newer.join().unwrap();
        let _ = std::fs::remove_dir_all(&dir);
        assert!(asked.is_none(), "the newer host was asked {asked:?}");
        assert!(refused.is_err(), "a newer host's terminals were received");
    }

    #[test]
    fn a_closed_stream_is_an_error_not_an_end() {
        let (left, right) = UnixStream::pair().unwrap();
        drop(left);
        let error = recv_marker(&right).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::UnexpectedEof);
    }

    #[test]
    fn a_session_marker_without_a_descriptor_is_refused() {
        let (left, right) = UnixStream::pair().unwrap();
        send_marker(&left, SESSION, None).unwrap();
        assert!(recv_marker(&right).is_err());
    }
}
