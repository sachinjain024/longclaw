//! What the socket tests and `probe:terminal` share: a typed client for the
//! host's socket, and waiting on processes and sockets.
#![allow(dead_code)] // Each test crate uses its own part of this.

use std::os::unix::net::UnixStream;
use std::path::Path;
use std::process::Child;
use std::thread;
use std::time::{Duration, Instant};

use longclaw_terminal_host::protocol::{
    read_frame, write_frame, ErrorCode, Message, Request, Size, TerminalId, TerminalInfo,
};

pub const TIMEOUT: Duration = Duration::from_secs(10);
pub const SIZE: Size = Size { cols: 80, rows: 24 };

pub fn wait_for(process: &mut Child) -> std::process::ExitStatus {
    let started = Instant::now();
    loop {
        if let Some(status) = process.try_wait().unwrap() {
            return status;
        }
        assert!(started.elapsed() < TIMEOUT, "the process never exited");
        thread::sleep(Duration::from_millis(20));
    }
}

pub fn wait_until_listening(socket: &Path) {
    let started = Instant::now();
    while UnixStream::connect(socket).is_err() {
        assert!(started.elapsed() < TIMEOUT, "the host never listened");
        thread::sleep(Duration::from_millis(20));
    }
}

pub struct Client {
    pub stream: UnixStream,
}

impl Client {
    pub fn send(&mut self, request: Request) {
        write_frame(&mut self.stream, &request, b"").unwrap();
    }

    pub fn recv(&mut self) -> (Message, Vec<u8>) {
        let frame = read_frame(&mut self.stream)
            .expect("a frame before the timeout")
            .expect("the host is still there");
        let message = frame
            .decode::<Message>()
            .unwrap_or_else(|error| panic!("{error}: {}", frame.header));
        (message, frame.payload)
    }

    pub fn type_line(&mut self, id: &TerminalId, line: &str) {
        let request = Request::Input { id: id.clone() };
        write_frame(&mut self.stream, &request, format!("{line}\n").as_bytes()).unwrap();
    }

    /// Raw bytes to the terminal, as a key the shell reads: `\x03` is ⌃C.
    pub fn input(&mut self, id: &TerminalId, bytes: &[u8]) {
        let request = Request::Input { id: id.clone() };
        write_frame(&mut self.stream, &request, bytes).unwrap();
    }

    pub fn create(&mut self) -> TerminalId {
        self.create_with(None, None)
    }

    pub fn create_with(&mut self, cwd: Option<&Path>, ticket: Option<&str>) -> TerminalId {
        self.create_above(cwd, ticket, None)
    }

    /// Create, numbered above `t<floor>` when given one.
    pub fn create_above(
        &mut self,
        cwd: Option<&Path>,
        ticket: Option<&str>,
        floor: Option<u64>,
    ) -> TerminalId {
        self.send(Request::Create {
            size: SIZE,
            cwd: cwd.map(Path::to_path_buf),
            cli_dir: None,
            ticket: ticket.map(str::to_owned),
            floor,
        });
        match self.recv() {
            (Message::Created { id, pid }, _) => {
                assert!(pid > 0);
                id
            }
            other => panic!("expected created, got {other:?}"),
        }
    }

    /// Attach, returning the snapshot's size and repaint.
    pub fn attach(&mut self, id: &TerminalId) -> (Size, String) {
        self.send(Request::Attach { id: id.clone() });
        match self.recv() {
            (Message::Snapshot { id: of, size }, repaint) => {
                assert_eq!(&of, id);
                (size, String::from_utf8_lossy(&repaint).into_owned())
            }
            other => panic!("expected a snapshot, got {other:?}"),
        }
    }

    /// Read output frames until their bytes contain `needle`.
    pub fn output_until(&mut self, needle: &str) -> String {
        let mut seen = Vec::new();
        let started = Instant::now();
        while !String::from_utf8_lossy(&seen).contains(needle) {
            assert!(
                started.elapsed() < TIMEOUT,
                "never saw {needle:?} in {:?}",
                String::from_utf8_lossy(&seen)
            );
            match self.recv() {
                (Message::Output { .. }, bytes) => seen.extend_from_slice(&bytes),
                other => panic!("expected output, got {other:?}"),
            }
        }
        String::from_utf8_lossy(&seen).into_owned()
    }

    /// Read until the exit frame: `(code, signal)`.
    pub fn exit(&mut self) -> (Option<i32>, Option<i32>) {
        let started = Instant::now();
        loop {
            assert!(started.elapsed() < TIMEOUT, "the shell never exited");
            if let (Message::Exit { code, signal, .. }, _) = self.recv() {
                return (code, signal);
            }
        }
    }

    pub fn list(&mut self) -> Vec<TerminalInfo> {
        self.send(Request::List);
        match self.recv() {
            (Message::Terminals { terminals }, _) => terminals,
            other => panic!("expected terminals, got {other:?}"),
        }
    }

    pub fn error(&mut self) -> ErrorCode {
        match self.recv() {
            (Message::Error(error), _) => error.code,
            other => panic!("expected an error, got {other:?}"),
        }
    }
}

impl Client {
    pub fn connect(socket: &Path) -> Client {
        let stream = UnixStream::connect(socket).unwrap();
        stream.set_read_timeout(Some(TIMEOUT)).unwrap();
        Client { stream }
    }
}
