//! The host's socket protocol, driven as the app will drive it (LC-291a,
//! Testing seam 1): a real host process, real shells on real PTYs, and nothing
//! but frames on its Unix socket.
//!
//! The shell is `/bin/sh` rather than the account's login shell, so a test does
//! not depend on whoever's profile is on the machine. Commands compute their
//! marker (`$((40+2))`) so the echo of what was typed never matches it.

use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use longclaw_terminal_host::claim::{probe, HostState, SOCKET};
use longclaw_terminal_host::protocol::{
    read_frame, write_frame, ErrorCode, Message, Request, Size, TerminalId, TerminalInfo,
};

/// The host binary, serving `dir` with `/bin/sh` as the shell.
fn host_process(dir: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_longclaw-terminal-host"));
    command.arg("--dir").arg(dir).args(["--shell", "/bin/sh"]);
    command
}

const TIMEOUT: Duration = Duration::from_secs(10);
const SIZE: Size = Size { cols: 80, rows: 24 };

struct Host {
    process: Child,
    socket: PathBuf,
    dir: PathBuf,
}

impl Host {
    fn start() -> Host {
        static COUNT: AtomicUsize = AtomicUsize::new(0);
        // Short: a socket path has to fit in 104 bytes.
        let dir = std::env::temp_dir().join(format!(
            "lcth-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::SeqCst)
        ));
        let socket = dir.join(SOCKET);
        let process = host_process(&dir).spawn().unwrap();
        let started = Instant::now();
        while UnixStream::connect(&socket).is_err() {
            assert!(started.elapsed() < TIMEOUT, "the host never listened");
            thread::sleep(Duration::from_millis(20));
        }
        Host {
            process,
            socket,
            dir,
        }
    }

    fn client(&self) -> Client {
        let stream = UnixStream::connect(&self.socket).unwrap();
        stream.set_read_timeout(Some(TIMEOUT)).unwrap();
        Client { stream }
    }
}

impl Host {
    /// End the host as a crash would: no chance to tidy anything.
    fn kill(&mut self) {
        self.process.kill().unwrap();
        self.process.wait().unwrap();
    }

    /// Start a host again on the same folder.
    fn restart(&mut self) {
        self.process = host_process(&self.dir).spawn().unwrap();
        let started = Instant::now();
        while UnixStream::connect(&self.socket).is_err() {
            assert!(started.elapsed() < TIMEOUT, "the host never listened");
            thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for Host {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

struct Client {
    stream: UnixStream,
}

impl Client {
    fn send(&mut self, request: Request) {
        write_frame(&mut self.stream, &request, b"").unwrap();
    }

    fn recv(&mut self) -> (Message, Vec<u8>) {
        let frame = read_frame(&mut self.stream)
            .expect("a frame before the timeout")
            .expect("the host is still there");
        let message = frame
            .decode::<Message>()
            .unwrap_or_else(|error| panic!("{error}: {}", frame.header));
        (message, frame.payload)
    }

    fn type_line(&mut self, id: &TerminalId, line: &str) {
        let request = Request::Input { id: id.clone() };
        write_frame(&mut self.stream, &request, format!("{line}\n").as_bytes()).unwrap();
    }

    fn create(&mut self) -> TerminalId {
        self.create_with(None, None)
    }

    fn create_with(&mut self, cwd: Option<&Path>, ticket: Option<&str>) -> TerminalId {
        self.send(Request::Create {
            size: SIZE,
            cwd: cwd.map(Path::to_path_buf),
            ticket: ticket.map(str::to_owned),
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
    fn attach(&mut self, id: &TerminalId) -> (Size, String) {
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
    fn output_until(&mut self, needle: &str) -> String {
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
    fn exit(&mut self) -> (Option<i32>, Option<i32>) {
        let started = Instant::now();
        loop {
            assert!(started.elapsed() < TIMEOUT, "the shell never exited");
            if let (Message::Exit { code, signal, .. }, _) = self.recv() {
                return (code, signal);
            }
        }
    }

    fn list(&mut self) -> Vec<TerminalInfo> {
        self.send(Request::List);
        match self.recv() {
            (Message::Terminals { terminals }, _) => terminals,
            other => panic!("expected terminals, got {other:?}"),
        }
    }

    fn error(&mut self) -> ErrorCode {
        match self.recv() {
            (Message::Error(error), _) => error.code,
            other => panic!("expected an error, got {other:?}"),
        }
    }
}

#[test]
fn hello_reports_the_protocol_and_no_handoff() {
    let host = Host::start();
    let mut client = host.client();
    client.send(Request::Hello {
        protocol_version: 1,
    });
    assert_eq!(
        client.recv().0,
        Message::Hello {
            protocol_version: 1,
            handoff: false
        }
    );
}

#[test]
fn a_shell_takes_input_and_streams_its_output() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    client.type_line(&id, "echo hello-$((40+2))");
    client.output_until("hello-42");
}

#[test]
fn the_shell_gets_longclaws_environment() {
    let host = Host::start();
    let mut client = host.client();
    let root = std::env::temp_dir().canonicalize().unwrap();
    let id = client.create_with(Some(&root), Some("LC-7"));
    client.attach(&id);
    client.type_line(
        &id,
        "echo \"env-$((1+1)):$TERM:$COLORTERM:$TERM_PROGRAM:$LONGCLAW_TERMINAL_ID:$LONGCLAW_TICKET\"",
    );
    client.output_until(&format!(
        "env-2:xterm-256color:truecolor:LongClaw:{id}:LC-7"
    ));
    client.type_line(
        &id,
        "echo \"root-$((1+1)):$LONGCLAW_PROJECT_ROOT:$(pwd -P)\"",
    );
    let root = root.display();
    client.output_until(&format!("root-2:{root}:{root}"));
    client.type_line(&id, "echo \"lang-$((1+1)):$LANG\"");
    let lang = client.output_until(".UTF-8");
    assert!(lang.contains("lang-2:"), "{lang:?}");
}

#[test]
fn a_project_root_that_is_not_a_folder_is_not_passed_on() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create_with(Some(Path::new("/no/such/project")), None);
    client.attach(&id);
    client.type_line(&id, "echo \"root-$((1+1)):${LONGCLAW_PROJECT_ROOT-unset}\"");
    client.output_until("root-2:unset");
}

#[test]
fn a_resize_reaches_the_shell() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    client.send(Request::Resize {
        id: id.clone(),
        size: Size {
            cols: 100,
            rows: 30,
        },
    });
    client.type_line(&id, "echo size-$((1+1)) $(stty size)");
    client.output_until("size-2 30 100");
}

#[test]
fn a_client_that_reattaches_gets_the_screen_then_the_live_stream() {
    let host = Host::start();
    let id = {
        let mut first = host.client();
        let id = first.create();
        first.attach(&id);
        first.type_line(&id, "echo before-$((40+2))");
        first.output_until("before-42");
        id
        // The first client disconnects here, as a quitting app does.
    };
    let mut second = host.client();
    let (size, screen) = second.attach(&id);
    assert_eq!(size, SIZE);
    assert!(
        screen.contains("before-42"),
        "the snapshot holds the old output: {screen:?}"
    );
    second.type_line(&id, "echo after-$((1+1))");
    second.output_until("after-2");
}

#[test]
fn a_reattach_during_a_full_screen_program_repaints_its_screen() {
    let host = Host::start();
    let mut first = host.client();
    let id = first.create();
    first.attach(&id);
    first.type_line(
        &id,
        "printf 'main-%s\\n' $((40+2)); printf '\\033[?1049hALT-%s' $((1+1))",
    );
    first.output_until("ALT-2");
    drop(first);

    let mut second = host.client();
    let (_, screen) = second.attach(&id);
    let alt = screen
        .find("\x1b[?1049h")
        .expect("the snapshot enters the alternate screen");
    let main = screen.find("main-42").expect("the main screen is under it");
    assert!(main < alt, "the main screen is written before the switch");
    assert!(
        screen[alt..].contains("ALT-2"),
        "the alternate screen is written after it"
    );
}

#[test]
fn every_attached_client_sees_the_stream() {
    let host = Host::start();
    let mut first = host.client();
    let id = first.create();
    first.attach(&id);
    let mut second = host.client();
    second.attach(&id);
    first.type_line(&id, "echo both-$((40+2))");
    first.output_until("both-42");
    second.output_until("both-42");
}

#[test]
fn an_exit_is_the_last_frame_and_survives_a_reattach() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    client.type_line(&id, "echo bye-$((1+1)); exit 3");
    assert_eq!(client.exit(), (Some(3), None));

    let mut later = host.client();
    let (_, screen) = later.attach(&id);
    assert!(screen.contains("bye-2"));
    assert!(matches!(
        later.recv().0,
        Message::Exit { code: Some(3), .. }
    ));
    let terminals = later.list();
    assert!(terminals[0].exited);
    assert_eq!(terminals[0].attached, 0);
}

/// A shell that ends with a job still running has ended all the same, even
/// when the job has left the shell's session and holds the PTY: macOS revokes
/// the terminal when the session's leader exits, so the PTY closes. The host
/// sends the exit on that close, and this is what keeps it from waiting on a
/// job that outlives the shell.
#[test]
fn a_shell_that_leaves_a_background_job_behind_still_exits() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    client.type_line(
        &id,
        "perl -e 'use POSIX; exit if fork; POSIX::setsid(); sleep 5' & exit 4",
    );
    assert_eq!(client.exit(), (Some(4), None));
}

/// A program that asks the terminal where the cursor is, while no app is
/// attached, still gets an answer: the host's model replies for it.
#[test]
fn a_query_is_answered_while_no_client_is_attached() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    assert_cursor_report(&mut client, &id);
}

/// The app quitting is the case that matters: a client that attached and then
/// went away must not leave the host thinking someone else will answer.
#[test]
fn a_query_is_answered_after_the_last_client_leaves() {
    let host = Host::start();
    let id = {
        let mut first = host.client();
        let id = first.create();
        first.attach(&id);
        first.type_line(&id, "echo ready-$((40+2))");
        first.output_until("ready-42");
        id
    };
    // The host sees the connection close and lets go of it, even though the
    // shell has printed nothing since.
    let mut second = host.client();
    let started = Instant::now();
    while second.list()[0].attached != 0 {
        assert!(
            started.elapsed() < TIMEOUT,
            "the closed connection is still attached"
        );
        thread::sleep(Duration::from_millis(20));
    }
    assert_cursor_report(&mut second, &id);
}

/// Run a program that asks for the cursor position and blocks until it gets
/// it, with no client attached; then attach and read what it got.
fn assert_cursor_report(client: &mut Client, id: &TerminalId) {
    client.type_line(
        id,
        "stty -echo -icanon min 1; printf '\\033[6n'; IFS= read -r -d R reply; stty sane; \
         echo \"answered:${reply#*[}:$((40+2))\"",
    );
    thread::sleep(Duration::from_millis(1500));
    let (_, screen) = client.attach(id);
    let seen = if screen.contains(":42") {
        screen
    } else {
        client.output_until(":42")
    };
    let answer = seen
        .split("answered:")
        .last()
        .and_then(|rest| rest.split(':').next())
        .unwrap_or_default()
        .to_owned();
    assert!(
        answer.contains(';') && answer.chars().all(|c| c.is_ascii_digit() || c == ';'),
        "the shell read a cursor report, got {answer:?}"
    );
}

#[test]
fn a_refused_request_says_why_by_code_and_the_connection_lives() {
    let host = Host::start();
    let mut client = host.client();
    client.send(Request::Attach {
        id: TerminalId("t999".into()),
    });
    assert_eq!(client.error(), ErrorCode::UnknownTerminal);
    client.send(Request::Create {
        size: Size { cols: 1, rows: 24 },
        cwd: None,
        ticket: None,
    });
    assert_eq!(
        client.error(),
        ErrorCode::BadRequest,
        "one column is refused"
    );
    write_frame(
        &mut client.stream,
        &serde_json::json!({ "type": "reboot" }),
        b"",
    )
    .unwrap();
    assert_eq!(client.error(), ErrorCode::BadRequest, "an unknown request");
    client.send(Request::Hello {
        protocol_version: 1,
    });
    assert!(matches!(client.recv().0, Message::Hello { .. }));
}

#[test]
fn a_second_host_on_the_same_folder_steps_aside() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let second = host_process(&host.dir).output().unwrap();
    assert_eq!(second.status.code(), Some(3), "{second:?}");
    assert!(String::from_utf8_lossy(&second.stderr).contains("already running"));
    assert_eq!(probe(&host.dir), HostState::Alive);
    client.attach(&id);
    client.type_line(&id, "echo still-$((40+2))");
    client.output_until("still-42");
}

#[test]
fn a_host_that_crashed_leaves_its_socket_and_the_next_one_claims_it() {
    let mut host = Host::start();
    host.client().create();
    host.kill();
    assert!(host.socket.exists(), "a host never removes its socket");
    assert_eq!(probe(&host.dir), HostState::Gone);
    host.restart();
    assert_eq!(probe(&host.dir), HostState::Alive);
    let mut client = host.client();
    assert!(
        client.list().is_empty(),
        "a new host starts with no terminals"
    );
    let id = client.create();
    client.attach(&id);
    client.type_line(&id, "echo fresh-$((40+2))");
    client.output_until("fresh-42");
}
