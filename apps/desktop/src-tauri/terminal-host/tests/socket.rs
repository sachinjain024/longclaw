//! The host's socket protocol, driven as the app will drive it (LC-291a,
//! Testing seam 1): a real host process, real shells on real PTYs, and nothing
//! but frames on its Unix socket.
//!
//! The shell is `/bin/sh` rather than the account's login shell, so a test does
//! not depend on whoever's profile is on the machine. Commands compute their
//! marker (`$((40+2))`) so the echo of what was typed never matches it.

mod common;

use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use common::{wait_for, wait_until_listening, Client, SIZE, TIMEOUT};
use longclaw_terminal_host::claim::{probe, HostState, SOCKET};
use longclaw_terminal_host::protocol::{
    write_frame, ErrorCode, Message, Request, Size, TerminalId, TerminalInfo, PROTOCOL_VERSION,
};

/// The host binary, serving `dir` with `/bin/sh` as the shell.
fn host_process(dir: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_longclaw-terminal-host"));
    command.arg("--dir").arg(dir).args(["--shell", "/bin/sh"]);
    command
}

struct Host {
    process: Child,
    socket: PathBuf,
    dir: PathBuf,
}

impl Host {
    fn start() -> Host {
        Host::start_with(|_| {})
    }

    /// Start a host, with `adjust` applied to its command first.
    fn start_with(adjust: impl FnOnce(&mut Command)) -> Host {
        static COUNT: AtomicUsize = AtomicUsize::new(0);
        // Short: a socket path has to fit in 104 bytes.
        let dir = std::env::temp_dir().join(format!(
            "lcth-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::SeqCst)
        ));
        let socket = dir.join(SOCKET);
        let mut command = host_process(&dir);
        adjust(&mut command);
        let process = command.spawn().unwrap();
        wait_until_listening(&socket);
        Host {
            process,
            socket,
            dir,
        }
    }

    fn client(&self) -> Client {
        Client::connect(&self.socket)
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
        wait_until_listening(&self.socket);
    }

    /// Start a receiving host on the same folder, as an update does, and
    /// return it running alongside this one.
    fn receiver(&self, adjust: impl FnOnce(&mut Command)) -> Child {
        let mut command = host_process(&self.dir);
        command.arg("--receive");
        adjust(&mut command);
        command.spawn().unwrap()
    }

    /// Hand over to a new host: this one exits, cleanly, and the new one is
    /// serving at the same socket.
    fn hand_over(&mut self) {
        let receiver = self.receiver(|_| {});
        let status = wait_for(&mut self.process);
        assert!(status.success(), "the old host exited {status}");
        self.process = receiver;
        wait_until_listening(&self.socket);
    }
}

impl Drop for Host {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn hello_reports_the_protocol_and_no_handoff() {
    let host = Host::start();
    let mut client = host.client();
    client.send(Request::Hello {
        protocol_version: PROTOCOL_VERSION,
    });
    assert_eq!(
        client.recv().0,
        Message::Hello {
            protocol_version: PROTOCOL_VERSION,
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
fn the_bundled_command_follows_installed_commands_on_path() {
    let host = Host::start_with(|command| {
        command.env("PATH", "/usr/bin:/bin:/installed");
    });
    let mut client = host.client();
    client.send(Request::Create {
        size: SIZE,
        cwd: Some(host.dir.clone()),
        cli_dir: Some("/My App.app/Contents/MacOS".into()),
        ticket: None,
    });
    let (Message::Created { id, .. }, _) = client.recv() else {
        panic!("expected a terminal")
    };
    client.attach(&id);
    client.type_line(&id, "echo \"$PATH:end-$((1+1))\"");
    let output = client.output_until(":end-2");
    assert!(
        output.contains("/installed:/My App.app/Contents/MacOS:end-2"),
        "{output:?}"
    );
}

#[test]
fn the_bundled_command_is_optional_when_its_folder_cannot_go_on_path() {
    let host = Host::start();
    let mut client = host.client();
    client.send(Request::Create {
        size: SIZE,
        cwd: Some(host.dir.clone()),
        cli_dir: Some("/Apps:Local/LongClaw.app/Contents/MacOS".into()),
        ticket: None,
    });
    let (Message::Created { id, .. }, _) = client.recv() else {
        panic!("expected a terminal")
    };
    client.attach(&id);
    client.type_line(&id, "echo alive-$((1+1))");
    client.output_until("alive-2");
}

#[test]
fn a_missing_project_root_refuses_creation_instead_of_opening_at_home() {
    let host = Host::start();
    let mut client = host.client();
    client.send(Request::Create {
        size: SIZE,
        cwd: Some(host.dir.join("missing")),
        cli_dir: None,
        ticket: None,
    });
    assert_eq!(client.error(), ErrorCode::SpawnFailed);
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

/// The listed terminal `id`, once `ready` holds for it.
fn listed_when(
    host: &Host,
    id: &TerminalId,
    ready: impl Fn(&TerminalInfo) -> bool,
) -> TerminalInfo {
    // Asked on a connection of its own, as the app's sidebar does: an
    // attached one is busy with the stream.
    let mut asking = host.client();
    let started = Instant::now();
    loop {
        let info = asking
            .list()
            .into_iter()
            .find(|info| &info.id == id)
            .expect("the terminal is listed");
        if ready(&info) {
            return info;
        }
        assert!(started.elapsed() < TIMEOUT, "never ready: {info:?}");
        thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn a_list_names_what_each_terminal_runs_and_where() {
    let host = Host::start();
    let folder = tempfile::tempdir().unwrap();
    let mut client = host.client();
    let id = client.create_with(Some(folder.path()), None);
    client.attach(&id);
    client.type_line(&id, "echo ready; sleep 30");
    client.output_until("ready");
    let info = listed_when(&host, &id, |info| {
        info.command.as_deref() == Some("sleep 30")
    });
    assert_eq!(info.title, None);
    assert_eq!(
        info.cwd.map(|path| path.canonicalize().unwrap()),
        Some(folder.path().canonicalize().unwrap())
    );
}

#[test]
fn a_title_names_the_terminal_while_the_program_that_set_it_runs() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    // A job of its own sets the title, as vim does, then keeps running.
    client.type_line(
        &id,
        "sh -c 'printf \"\\033]2;my title\\007\"; echo titled; sleep 30'",
    );
    client.output_until("titled");
    let info = listed_when(&host, &id, |info| info.title.is_some());
    assert_eq!(info.title.as_deref(), Some("my title"));

    // It ends, and the shell is in front again: the title is left behind.
    write_frame(
        &mut client.stream,
        &Request::Input { id: id.clone() },
        b"\x03",
    )
    .unwrap();
    let info = listed_when(&host, &id, |info| info.command.as_deref() == Some("sh"));
    assert_eq!(
        info.title, None,
        "a title its program left behind: {info:?}"
    );
}

#[test]
fn a_title_the_shell_set_gives_way_to_the_job_it_starts() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    // As a shell's prompt does: it sets the title, then runs a job.
    client.type_line(
        &id,
        "printf '\\033]2;at the prompt\\007'; echo titled; sleep 30",
    );
    client.output_until("titled");
    let info = listed_when(&host, &id, |info| {
        info.command.as_deref() == Some("sleep 30")
    });
    assert_eq!(info.title, None, "the job is named for itself: {info:?}");
}

#[test]
fn clearing_drops_the_scrollback_for_every_client_and_a_reattach() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    // Old output above the prompt, and a line left drawn below the cursor.
    client.type_line(
        &id,
        "for i in $(seq 1 60); do echo old-line-$i; done; printf 'done\\n\\nbelow-%s\\033[A' $((3+4))",
    );
    // Only the output says `below-7`: the echoed command line does not.
    client.output_until("below-7");
    client.send(Request::Clear { id: id.clone() });
    let started = Instant::now();
    loop {
        assert!(started.elapsed() < TIMEOUT, "never cleared");
        match client.recv() {
            (Message::Cleared { id: of }, payload) => {
                assert_eq!(of, id);
                assert!(payload.is_empty());
                break;
            }
            (Message::Output { .. }, _) => {}
            other => panic!("expected cleared, got {other:?}"),
        }
    }
    // Straight after the clear, before anything is typed over the screen.
    let (_, screen) = host.client().attach(&id);
    assert!(
        !screen.contains("old-line"),
        "the old output is gone: {screen:?}"
    );
    assert!(
        !screen.contains("below-7"),
        "and the line below the cursor's: {screen:?}"
    );

    client.type_line(&id, "echo after-$((2+2))");
    client.output_until("after-4");
    let (_, screen) = host.client().attach(&id);
    assert!(screen.contains("after-4"), "new output is kept: {screen:?}");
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
        cli_dir: None,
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
        protocol_version: 3,
    });
    assert!(matches!(client.recv().0, Message::Hello { .. }));
}

#[test]
fn a_second_host_on_the_same_folder_steps_aside() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let second = host_process(&host.dir).output().unwrap();
    // Success: launchd restarts the host only on a failure, and a host that
    // finds another in its place has nothing to restart for.
    assert!(second.status.success(), "{second:?}");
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

/// Wait until `id` is listed as exited.
fn wait_until_exited(client: &mut Client, id: &TerminalId) {
    let started = Instant::now();
    while !client.list().iter().any(|t| &t.id == id && t.exited) {
        assert!(started.elapsed() < TIMEOUT, "{id} never exited");
        thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn a_handover_keeps_every_shell_its_screen_and_its_id() {
    let mut host = Host::start();
    let mut client = host.client();
    let first = client.create();
    let second = client.create();
    client.attach(&first);
    client.type_line(&first, "echo before-$((40+2))");
    client.output_until("before-42");
    // A client of its own: the attached one is still streaming the prompt.
    let before = host.client().list();

    host.hand_over();

    let mut client = host.client();
    let mut after = client.list();
    after.sort_by(|a, b| a.id.0.cmp(&b.id.0));
    let mut before = before;
    before.sort_by(|a, b| a.id.0.cmp(&b.id.0));
    assert_eq!(
        after
            .iter()
            .map(|t| (&t.id, t.pid, t.exited))
            .collect::<Vec<_>>(),
        before
            .iter()
            .map(|t| (&t.id, t.pid, false))
            .collect::<Vec<_>>(),
        "the same shells, under the same ids, still running"
    );
    let (size, repaint) = client.attach(&first);
    assert_eq!(size, SIZE);
    assert!(
        repaint.contains("before-42"),
        "the screen came along: {repaint:?}"
    );
    client.type_line(&first, "echo after-$((40+2))");
    client.output_until("after-42");
    let mut other = host.client();
    other.attach(&second);
    other.type_line(&second, "echo second-$((40+2))");
    other.output_until("second-42");
    let third = host.client().create();
    assert_eq!(third.0, "t3", "ids carry on after the adopted ones");
}

#[test]
fn an_adopted_shell_reports_its_exit() {
    let mut host = Host::start();
    let mut client = host.client();
    let id = client.create();
    host.hand_over();

    let mut client = host.client();
    client.attach(&id);
    client.type_line(&id, "exit 7");
    // Not our child, so no status: the exit says the shell went, not how.
    assert_eq!(client.exit(), (None, None));
}

#[test]
fn a_receiver_that_dies_mid_handover_leaves_every_shell_with_the_old_host() {
    let mut host = Host::start();
    let mut client = host.client();
    let first = client.create();
    let second = client.create();

    let mut receiver = host.receiver(|command| {
        command.env("LONGCLAW_TERMINAL_HOST_SABOTAGE", "exit-after-first");
    });
    assert!(!wait_for(&mut receiver).success());

    assert!(
        host.process.try_wait().unwrap().is_none(),
        "the old host stayed"
    );
    assert!(client.list().iter().all(|t| !t.exited));
    for (id, marker) in [(&first, "one"), (&second, "two")] {
        let mut attached = host.client();
        attached.attach(id);
        attached.type_line(id, &format!("echo {marker}-$((40+2))"));
        attached.output_until(&format!("{marker}-42"));
    }
    client.create();
}

#[test]
fn a_shell_lost_in_the_handover_shows_as_exited() {
    // The control for the two tests above: break the handoff so the shell
    // dies, and the list must say so.
    let mut host = Host::start_with(|command| {
        command.env("LONGCLAW_TERMINAL_HOST_SABOTAGE", "close-before-send");
    });
    let id = host.client().create();
    host.hand_over();
    wait_until_exited(&mut host.client(), &id);
}

#[test]
fn a_receiver_with_nothing_to_receive_just_starts() {
    let host = Host::start_with(|command| {
        command.arg("--receive");
    });
    let mut client = host.client();
    let id = client.create();
    assert_eq!(id.0, "t1");
}
