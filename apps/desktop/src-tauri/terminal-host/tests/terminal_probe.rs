//! `npm run probe:terminal` (LC-291a, spec § Testing Decisions): the host's
//! promises that only real processes over real time can show, run locally and
//! quoted in the PR. Ignored by default; `perf/terminal-probe.mjs` runs them.
//!
//! Cases so far:
//!
//! - **handover** (checklist 2.3): a shell running a counter is handed from
//!   one host build to another. The shell survives with the same pid, the old
//!   host exits cleanly, one host serves the socket, and the counter carries
//!   on with no tick lost or repeated between the snapshot and the stream.
//!
//! The builds come from `LONGCLAW_PROBE_OLD_HOST` and `LONGCLAW_PROBE_NEW_HOST`,
//! both this build by default. With `LONGCLAW_PROBE_SELF_TEST=1` the old host
//! closes each PTY before sending it, and a case passes only if it sees the
//! shell lost: a probe that cannot fail proves nothing.

mod common;

use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::{Duration, Instant};

use common::{wait_for, wait_until_listening, Client};
use longclaw_terminal_host::claim::SOCKET;
use longclaw_terminal_host::process::ProcessIdentity;
use longclaw_terminal_host::protocol::{Message, Request};

fn build(variable: &str) -> PathBuf {
    std::env::var_os(variable)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_BIN_EXE_longclaw-terminal-host")))
}

fn self_test() -> bool {
    std::env::var("LONGCLAW_PROBE_SELF_TEST").as_deref() == Ok("1")
}

/// The ticks in `text`, in order: `tick-17` is 17.
fn ticks(text: &str) -> Vec<u64> {
    text.split("tick-")
        .skip(1)
        .filter_map(|rest| {
            let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
            digits.parse().ok()
        })
        .collect()
}

/// Read output for up to `wait`, or until the terminal exits: the text, and
/// whether it exited.
fn read_for(client: &mut Client, wait: Duration) -> (String, bool) {
    client
        .stream
        .set_read_timeout(Some(Duration::from_millis(200)))
        .unwrap();
    let started = Instant::now();
    let mut seen = Vec::new();
    while started.elapsed() < wait {
        match longclaw_terminal_host::protocol::read_frame(&mut client.stream) {
            Ok(Some(frame)) => match frame.decode::<Message>() {
                Ok(Message::Output { .. }) => seen.extend_from_slice(&frame.payload),
                Ok(Message::Exit { .. }) => {
                    return (String::from_utf8_lossy(&seen).into_owned(), true)
                }
                _ => {}
            },
            Ok(None) => return (String::from_utf8_lossy(&seen).into_owned(), true),
            Err(_) => {}
        }
    }
    (String::from_utf8_lossy(&seen).into_owned(), false)
}

struct Run {
    dir: PathBuf,
    hosts: Vec<Child>,
}

impl Drop for Run {
    fn drop(&mut self) {
        for host in &mut self.hosts {
            let _ = host.kill();
            let _ = host.wait();
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn host(binary: &Path, dir: &Path) -> Command {
    let mut command = Command::new(binary);
    command.arg("--dir").arg(dir).args(["--shell", "/bin/sh"]);
    command
}

/// The handover case: each check that failed, as a sentence.
fn handover() -> Vec<String> {
    let (old_build, new_build) = (
        build("LONGCLAW_PROBE_OLD_HOST"),
        build("LONGCLAW_PROBE_NEW_HOST"),
    );
    println!(
        "handover: {} -> {}",
        old_build.display(),
        new_build.display()
    );
    let dir = std::env::temp_dir().join(format!("lctp-{}", std::process::id()));
    let socket = dir.join(SOCKET);
    let mut old = host(&old_build, &dir);
    if self_test() {
        old.env("LONGCLAW_TERMINAL_HOST_SABOTAGE", "close-before-send");
    }
    let mut run = Run {
        dir: dir.clone(),
        hosts: vec![old.spawn().unwrap()],
    };
    wait_until_listening(&socket);

    let mut client = Client::connect(&socket);
    let id = client.create();
    client.attach(&id);
    client.type_line(
        &id,
        "i=0; while [ $i -lt 100000 ]; do i=$((i+1)); echo tick-$i; sleep 0.1; done",
    );
    client.output_until("tick-5\r");
    let pid = Client::connect(&socket)
        .list()
        .into_iter()
        .find(|t| t.id == id)
        .unwrap()
        .pid;
    let shell = ProcessIdentity::of(pid).expect("the shell is running");

    let mut findings = Vec::new();
    let mut check = |ok: bool, what: &str| {
        println!("  {} {what}", if ok { "pass" } else { "FAIL" });
        if !ok {
            findings.push(what.to_owned());
        }
    };

    run.hosts
        .push(host(&new_build, &dir).arg("--receive").spawn().unwrap());
    let status = wait_for(&mut run.hosts[0]);
    check(status.success(), "the old host exited cleanly");
    wait_until_listening(&socket);
    check(
        run.hosts[1].try_wait().unwrap().is_none(),
        "the new host serves the socket",
    );

    let listed = Client::connect(&socket).list();
    let adopted = listed.iter().find(|t| t.id == id);
    check(
        adopted.is_some_and(|t| t.pid == pid),
        "the terminal kept its id and its shell's pid",
    );
    // A shell lost in the handover takes a moment to be seen going.
    std::thread::sleep(Duration::from_millis(300));
    check(shell.is_alive(), "the shell survived");

    let mut client = Client::connect(&socket);
    client.send(Request::Attach { id: id.clone() });
    let (screen, exited_at_once) = match client.recv() {
        (Message::Snapshot { .. }, repaint) => {
            (String::from_utf8_lossy(&repaint).into_owned(), false)
        }
        _ => (String::new(), true),
    };
    let (stream, exited) = read_for(&mut client, Duration::from_secs(1));
    check(!exited_at_once && !exited, "the terminal is still running");
    let last_on_screen = ticks(&screen).into_iter().max();
    let first_streamed = ticks(&stream).into_iter().next();
    check(
        last_on_screen.is_some_and(|tick| tick >= 5),
        "the screen came along",
    );
    check(
        matches!((last_on_screen, first_streamed), (Some(a), Some(b)) if b == a + 1),
        &format!(
            "the counter carried on with no tick lost or repeated \
             (screen ended at {last_on_screen:?}, the stream began at {first_streamed:?})"
        ),
    );
    findings
}

#[test]
#[ignore = "run by `npm run probe:terminal`"]
fn probe_handover() {
    let findings = handover();
    if self_test() {
        assert!(
            !findings.is_empty(),
            "self-test: the PTY was closed before sending and the probe saw nothing wrong"
        );
        println!("self-test: the probe saw the shell lost, as it must");
    } else {
        assert!(findings.is_empty(), "handover failed: {findings:#?}");
    }
}

#[test]
fn ticks_are_read_in_order() {
    assert_eq!(ticks("echo tick-$i\r\ntick-1\r\ntick-2\r\n"), vec![1, 2]);
}
