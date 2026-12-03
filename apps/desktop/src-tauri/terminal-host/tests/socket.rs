//! The host's socket protocol, driven as the app will drive it (LC-291a,
//! Testing seam 1): a real host process, real shells on real PTYs, and nothing
//! but frames on its Unix socket.
//!
//! The shell is `/bin/sh` rather than the account's login shell, so a test does
//! not depend on whoever's profile is on the machine. Commands compute their
//! marker (`$((40+2))`) so the echo of what was typed never matches it.

use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use longclaw_terminal_host::protocol::{read_frame, write_frame, Frame};
use serde_json::json;

const TIMEOUT: Duration = Duration::from_secs(10);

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
        std::fs::create_dir_all(&dir).unwrap();
        let socket = dir.join("s");
        let process = Command::new(env!("CARGO_BIN_EXE_longclaw-terminal-host"))
            .arg("--socket")
            .arg(&socket)
            .args(["--shell", "/bin/sh"])
            .spawn()
            .unwrap();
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
    fn send(&mut self, header: serde_json::Value) {
        write_frame(&mut self.stream, &Frame::new(header)).unwrap();
    }

    fn recv(&mut self) -> Frame {
        read_frame(&mut self.stream)
            .expect("a frame before the timeout")
            .expect("the host is still there")
    }

    fn type_line(&mut self, id: &str, line: &str) {
        let payload = format!("{line}\n").into_bytes();
        write_frame(
            &mut self.stream,
            &Frame::with_payload(json!({ "type": "input", "id": id }), payload),
        )
        .unwrap();
    }

    fn create(&mut self, cols: u16, rows: u16) -> String {
        self.send(json!({ "type": "create", "cols": cols, "rows": rows }));
        let created = self.recv();
        assert_eq!(created.kind(), "created", "{:?}", created.header);
        assert!(created.u64("pid").unwrap() > 0);
        created.str("id").unwrap().to_owned()
    }

    /// Attach, returning the snapshot frame.
    fn attach(&mut self, id: &str) -> Frame {
        self.send(json!({ "type": "attach", "id": id }));
        let snapshot = self.recv();
        assert_eq!(snapshot.kind(), "snapshot", "{:?}", snapshot.header);
        snapshot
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
            let frame = self.recv();
            assert_eq!(frame.kind(), "output", "{:?}", frame.header);
            seen.extend_from_slice(&frame.payload);
        }
        String::from_utf8_lossy(&seen).into_owned()
    }
}

#[test]
fn hello_reports_the_protocol_and_no_handoff() {
    let host = Host::start();
    let mut client = host.client();
    client.send(json!({ "type": "hello", "protocolVersion": 1 }));
    let hello = client.recv();
    assert_eq!(hello.kind(), "hello");
    assert_eq!(hello.u64("protocolVersion"), Some(1));
    assert_eq!(hello.header["handoff"], json!(false));
}

#[test]
fn a_shell_takes_input_and_streams_its_output() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create(80, 24);
    client.attach(&id);
    client.type_line(&id, "echo hello-$((40+2))");
    client.output_until("hello-42");
}

#[test]
fn the_shell_gets_longclaws_environment() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create(80, 24);
    client.attach(&id);
    client.type_line(
        &id,
        "echo \"env-$((1+1)):$TERM:$COLORTERM:$TERM_PROGRAM:$LONGCLAW_TERMINAL_ID\"",
    );
    client.output_until(&format!("env-2:xterm-256color:truecolor:LongClaw:{id}"));
}

#[test]
fn a_resize_reaches_the_shell() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create(80, 24);
    client.attach(&id);
    client.send(json!({ "type": "resize", "id": id, "cols": 100, "rows": 30 }));
    client.type_line(&id, "echo size-$((1+1)) $(stty size)");
    client.output_until("size-2 30 100");
}

#[test]
fn a_client_that_reattaches_gets_the_screen_then_the_live_stream() {
    let host = Host::start();
    let id = {
        let mut first = host.client();
        let id = first.create(80, 24);
        first.attach(&id);
        first.type_line(&id, "echo before-$((40+2))");
        first.output_until("before-42");
        id
        // The first client disconnects here, as a quitting app does.
    };
    let mut second = host.client();
    let snapshot = second.attach(&id);
    assert_eq!(snapshot.u64("cols"), Some(80));
    assert_eq!(snapshot.u64("rows"), Some(24));
    let screen = String::from_utf8_lossy(&snapshot.payload);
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
    let id = first.create(80, 24);
    first.attach(&id);
    first.type_line(
        &id,
        "printf 'main-%s\\n' $((40+2)); printf '\\033[?1049hALT-%s' $((1+1))",
    );
    first.output_until("ALT-2");
    drop(first);

    let mut second = host.client();
    let screen = String::from_utf8_lossy(&second.attach(&id).payload).into_owned();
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
    let id = first.create(80, 24);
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
    let id = client.create(80, 24);
    client.attach(&id);
    client.type_line(&id, "echo bye-$((1+1)); exit 3");
    let started = Instant::now();
    let exit = loop {
        assert!(started.elapsed() < TIMEOUT, "the shell never exited");
        let frame = client.recv();
        if frame.kind() == "exit" {
            break frame;
        }
    };
    assert_eq!(exit.u64("code"), Some(3));
    assert_eq!(exit.str("id"), Some(id.as_str()));

    let mut later = host.client();
    let snapshot = later.attach(&id);
    assert!(String::from_utf8_lossy(&snapshot.payload).contains("bye-2"));
    let exit = later.recv();
    assert_eq!(exit.kind(), "exit");
    assert_eq!(exit.u64("code"), Some(3));

    later.send(json!({ "type": "list" }));
    let list = later.recv();
    assert_eq!(list.header["terminals"][0]["exited"], json!(true));
}

/// A program that asks the terminal where the cursor is, while no app is
/// attached, still gets an answer: the host's model replies for it.
#[test]
fn a_query_is_answered_while_no_client_is_attached() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create(80, 24);
    assert_cursor_report(&mut client, &id);
}

/// The app quitting is the case that matters: a client that attached and then
/// went away must not leave the host thinking someone else will answer.
#[test]
fn a_query_is_answered_after_the_last_client_leaves() {
    let host = Host::start();
    let id = {
        let mut first = host.client();
        let id = first.create(80, 24);
        first.attach(&id);
        first.type_line(&id, "echo ready-$((40+2))");
        first.output_until("ready-42");
        id
    };
    // The host sees the connection close and lets go of it, even though the
    // shell has printed nothing since.
    let mut second = host.client();
    let started = Instant::now();
    loop {
        second.send(json!({ "type": "list" }));
        let list = second.recv();
        if list.header["terminals"][0]["attached"] == json!(0) {
            break;
        }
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
fn assert_cursor_report(client: &mut Client, id: &str) {
    client.type_line(
        id,
        "stty -echo -icanon min 1; printf '\\033[6n'; IFS= read -r -d R reply; stty sane; \
         echo \"answered:${reply#*[}:$((40+2))\"",
    );
    thread::sleep(Duration::from_millis(1500));
    let screen = String::from_utf8_lossy(&client.attach(id).payload).into_owned();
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
fn a_request_for_an_unknown_terminal_is_refused_and_the_connection_lives() {
    let host = Host::start();
    let mut client = host.client();
    client.send(json!({ "type": "attach", "id": "t999" }));
    let error = client.recv();
    assert_eq!(error.kind(), "error");
    assert!(error.str("message").unwrap().contains("t999"));
    client.send(json!({ "type": "create", "cols": 1, "rows": 24 }));
    assert_eq!(
        client.recv().kind(),
        "error",
        "a one-column terminal is refused"
    );
    client.send(json!({ "type": "hello", "protocolVersion": 1 }));
    assert_eq!(client.recv().kind(), "hello");
}
