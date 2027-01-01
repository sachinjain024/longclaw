//! What the socket tests and `probe:terminal` share: a typed client for the
//! host's socket, and waiting on processes and sockets.
#![allow(dead_code)] // Each test crate uses its own part of this.

use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::thread;
use std::time::{Duration, Instant};

use longclaw_terminal_host::protocol::{
    read_frame, write_frame, Agent, AgentEvent, ErrorCode, Message, NewTerminal, Request,
    Resumable, Size, TerminalId, TerminalInfo,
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

/// Terminal `id`'s screen, once it shows `needle`. For what a program prints
/// without being typed to by this client: it may print before any client is
/// attached, and is then in the snapshot and never on the stream, so waiting
/// for it with [`Client::output_until`] waits for a frame that never comes
/// (LC-338e). Each look attaches afresh, on a connection of its own.
pub fn screen_when(socket: &Path, id: &TerminalId, needle: &str) -> String {
    let started = Instant::now();
    loop {
        let (_, screen) = Client::connect(socket).attach(id);
        if screen.contains(needle) {
            return screen;
        }
        assert!(
            started.elapsed() < TIMEOUT,
            "never saw {needle:?} on the screen: {screen:?}"
        );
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
        self.send(Request::Create(NewTerminal {
            size: SIZE,
            cwd: cwd.map(Path::to_path_buf),
            cli_dir: None,
            ticket: ticket.map(str::to_owned),
            floor,
            replaces: None,
            resume: false,
        }));
        match self.recv() {
            (Message::Created { id, pid, .. }, _) => {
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
    /// Only for output this client's own typing brings: what was printed
    /// before it attached is in the snapshot ([`screen_when`]).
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
            (Message::Terminals { terminals, .. }, _) => terminals,
            other => panic!("expected terminals, got {other:?}"),
        }
    }

    /// The terminals the host could resume an agent on (LC-291a 6.3).
    pub fn resumable(&mut self) -> Vec<Resumable> {
        self.send(Request::List);
        match self.recv() {
            (Message::Terminals { resumable, .. }, _) => resumable,
            other => panic!("expected terminals, got {other:?}"),
        }
    }

    /// Start a shell in `replaces`' place, resuming its agent when asked
    /// to (6.3): its id and the agent resumed.
    pub fn replace(
        &mut self,
        cwd: Option<&Path>,
        floor: Option<u64>,
        replaces: &TerminalId,
        resume: bool,
    ) -> (TerminalId, Option<Agent>) {
        self.send(Request::Create(NewTerminal {
            size: SIZE,
            cwd: cwd.map(Path::to_path_buf),
            cli_dir: None,
            ticket: None,
            floor,
            replaces: Some(replaces.clone()),
            resume,
        }));
        match self.recv() {
            (Message::Created { id, resumed, .. }, _) => (id, resumed),
            other => panic!("expected created, got {other:?}"),
        }
    }

    /// An agent's hook reporting on terminal `id`, as `longclaw terminal
    /// agent-event` sends it.
    pub fn agent_event(
        &mut self,
        id: &TerminalId,
        agent: Agent,
        event: AgentEvent,
        session: Option<&str>,
        cwd: Option<&Path>,
    ) {
        self.send(Request::AgentEvent {
            id: id.clone(),
            agent,
            event,
            session_id: session.map(str::to_owned),
            cwd: cwd.map(Path::to_path_buf),
        });
        match self.recv() {
            (Message::AgentNoted { .. }, _) => {}
            other => panic!("expected agentNoted, got {other:?}"),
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

/// A stand-in for Claude Code (LC-291a 6.3), so a resume is seen without
/// running a real agent: a `claude` in `folder/bin` that says how it was
/// started and where, then whether anything was typed to it in its first
/// two seconds, and stays running. Answers the shell to give the host with
/// `--shell`, which puts that `bin` first on `PATH` and runs `/bin/sh`
/// without a login, so no profile puts an installed `claude` ahead of it.
pub fn fake_agent(folder: &Path) -> PathBuf {
    let bin = folder.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let write = |path: PathBuf, text: String| {
        std::fs::write(&path, text).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    };
    write(
        bin.join("claude"),
        "#!/bin/bash\n\
         echo \"fake-claude $* in $(pwd -P)\"\n\
         if read -r -t 2 line; then echo \"fake-claude heard: $line\"; \
         else echo \"fake-claude heard nothing\"; fi\n\
         exec sleep 600\n"
            .to_owned(),
    );
    write(
        folder.join("shell"),
        format!(
            "#!/bin/sh\nPATH='{}':\"$PATH\"; export PATH\nexec /bin/sh\n",
            bin.display()
        ),
    )
}
