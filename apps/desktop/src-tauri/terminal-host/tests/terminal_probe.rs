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
//! - **launchd** (checklist 2.4): the host as the LaunchAgent the app loads,
//!   in this user's real `gui` domain under a label of the probe's own. A host
//!   killed with `SIGKILL` is restarted; a host that exits 0 after a handover
//!   stays down, and the shell it handed over survives the job's host going.
//!   The two halves vouch for each other: "stays down" means something only
//!   because the same run saw the job restart a crash. Logging out cannot be
//!   driven from a test, so the case checks the job is in `gui/<uid>`, the
//!   domain launchd tears down at logout. Not run by `--self-test`.
//!
//! - **close** (checklist 3.6): the ⌘W rule against real processes. An idle
//!   shell reads as not running; a foreground job and a background job read
//!   as running. Closing each stops everything that was on its terminal, the
//!   background job included, and the terminal leaves the list. Under
//!   `--self-test` the host closes the shell alone and reads "running" from
//!   the foreground group, and the case must see the background job missed
//!   and left behind.
//!
//! - **restart** (checklist 4.3): the app quits and opens again while a shell
//!   runs a counter. Every connection the app had goes at once, as it does
//!   when the process ends, and a new one reattaches a moment later. The
//!   shell kept its pid, the counter kept going while nothing was attached,
//!   and the screen matches: replayed into a screen model, the reattach's
//!   snapshot holds every line the app's pane held when it quit, scrollback
//!   included, in order,
//!   followed by the ticks it missed and nothing else, and the stream carries
//!   on from the last of them. `--self-test` runs it twice: once with a host
//!   that closes a terminal's PTY when the connection attached to it goes,
//!   where the case must see the shell lost, and once with a host whose
//!   snapshot leaves the scrollback out, where the shell survives and the
//!   screen-match row must go red.
//!
//! The builds come from `LONGCLAW_PROBE_OLD_HOST` and `LONGCLAW_PROBE_NEW_HOST`,
//! both this build by default. With `LONGCLAW_PROBE_SELF_TEST=1` the old host
//! closes each PTY before sending it, and a case passes only if it sees the
//! shell lost: a probe that cannot fail proves nothing.

mod common;

use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::{Duration, Instant};

use alacritty_terminal::event::VoidListener;
use alacritty_terminal::grid::Dimensions;
use alacritty_terminal::index::{Column, Line};
use alacritty_terminal::term::{Config, Term};
use alacritty_terminal::vte::ansi::Processor;
use common::{wait_for, wait_until_listening, Client, SIZE, TIMEOUT};
use longclaw_terminal_host::agent::{self, Bootstrap, Job};
use longclaw_terminal_host::claim::SOCKET;
use longclaw_terminal_host::jobs;
use longclaw_terminal_host::process::ProcessIdentity;
use longclaw_terminal_host::protocol::{Message, Request};

fn build(variable: &str) -> PathBuf {
    std::env::var_os(variable)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_BIN_EXE_longclaw-terminal-host")))
}

/// The checks a case made: each prints, and each failure is kept.
#[derive(Default)]
struct Checks(Vec<String>);

impl Checks {
    fn check(&mut self, ok: bool, what: &str) {
        println!("  {} {what}", if ok { "pass" } else { "FAIL" });
        if !ok {
            self.0.push(what.to_owned());
        }
    }
}

/// Wait up to `wait` for `condition`, saying whether it came true.
fn eventually(wait: Duration, mut condition: impl FnMut() -> bool) -> bool {
    let started = Instant::now();
    while started.elapsed() < wait {
        if condition() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    condition()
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

    let mut checks = Checks::default();
    let mut check = |ok: bool, what: &str| checks.check(ok, what);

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
    checks.0
}

/// The job, loaded under the probe's own label, and everything it made.
struct Loaded {
    label: String,
    root: PathBuf,
    others: Vec<Child>,
}

impl Drop for Loaded {
    fn drop(&mut self) {
        let _ = agent::bootout(&self.label);
        for other in &mut self.others {
            let _ = other.kill();
            let _ = other.wait();
        }
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

/// The launchd case: each check that failed, as a sentence.
fn launchd() -> Vec<String> {
    let build = build("LONGCLAW_PROBE_NEW_HOST");
    let root = std::env::temp_dir().join(format!("lctpa-{}", std::process::id()));
    let dir = root.join("h");
    let socket = dir.join(SOCKET);
    let mut loaded = Loaded {
        label: format!("{}.probe-{}", agent::LABEL, std::process::id()),
        root: root.clone(),
        others: Vec::new(),
    };
    let program = agent::install(&build, &root.join("bin")).unwrap();
    let job = Job {
        label: loaded.label.clone(),
        dir: Some(dir.clone()),
        shell: Some(PathBuf::from("/bin/sh")),
        // Short, so the case can tell "stays down" from "not restarted yet".
        throttle: 1,
        ..Job::new(program, &root)
    };
    println!("launchd: {} as {}", build.display(), job.label);
    let plist = root.join("job.plist");
    let loaded_first = agent::bootstrap(&job, &plist).unwrap();
    wait_until_listening(&socket);

    let mut checks = Checks::default();
    let description = agent::describe(&job.label).unwrap_or_default();
    checks.check(
        description.contains(&format!("domain = {}", agent::domain())),
        "the job is in the login session's domain, which ends at logout",
    );
    let first = agent::running_pid(&job.label);
    checks.check(
        loaded_first == Bootstrap::Loaded && first.is_some(),
        "launchd started the host",
    );
    let Some(first) = first else {
        return checks.0;
    };
    let again = agent::bootstrap(&job, &plist).unwrap();
    checks.check(
        again == Bootstrap::AlreadyLoaded && agent::running_pid(&job.label) == Some(first),
        "loading the job again leaves the running host alone",
    );

    // SAFETY: kill takes no pointers; the pid is the job's running host.
    unsafe { libc::kill(first as libc::pid_t, libc::SIGKILL) };
    let restarted = eventually(TIMEOUT, || {
        agent::running_pid(&job.label).is_some_and(|pid| pid != first)
            && std::os::unix::net::UnixStream::connect(&socket).is_ok()
    });
    checks.check(restarted, "launchd restarted the host after it was killed");

    let mut client = Client::connect(&socket);
    let id = client.create();
    let pid = client.list().into_iter().find(|t| t.id == id).unwrap().pid;
    let shell = ProcessIdentity::of(pid).expect("the shell is running");

    loaded
        .others
        .push(host(&build, &dir).arg("--receive").spawn().unwrap());
    let stopped = eventually(TIMEOUT, || agent::running_pid(&job.label).is_none());
    checks.check(stopped, "the job's host exited after handing over");
    // Three throttle intervals: long enough for a restart, had one been due.
    std::thread::sleep(Duration::from_secs(3));
    checks.check(
        agent::running_pid(&job.label).is_none(),
        "a host that exited 0 stayed down",
    );
    checks.check(
        shell.is_alive(),
        "the shell survived the job's host exiting",
    );
    let adopted = Client::connect(&socket)
        .list()
        .into_iter()
        .any(|t| t.id == id && t.pid == pid && !t.exited);
    checks.check(adopted, "the new host has the terminal");
    checks.0
}

/// The close case: each check that failed, as a sentence.
fn close() -> Vec<String> {
    let build = build("LONGCLAW_PROBE_NEW_HOST");
    println!("close: {}", build.display());
    let dir = std::env::temp_dir().join(format!("lctpc-{}", std::process::id()));
    let socket = dir.join(SOCKET);
    let mut command = host(&build, &dir);
    if self_test() {
        command.env("LONGCLAW_TERMINAL_HOST_SABOTAGE", "close-shell-only");
    }
    let run = Run {
        dir: dir.clone(),
        hosts: vec![command.spawn().unwrap()],
    };
    wait_until_listening(&socket);

    let mut checks = Checks::default();
    // Everything any case saw on a terminal, killed at the end whatever the
    // checks said, so a failing run leaves nothing behind.
    let mut seen: Vec<ProcessIdentity> = Vec::new();
    let cases = [
        ("an idle shell", None, false),
        ("a foreground job", Some("sleep 301"), true),
        ("a background job", Some("sleep 302 &"), true),
    ];
    for (name, line, running) in cases {
        let mut client = Client::connect(&socket);
        let id = client.create();
        client.attach(&id);
        let expected = 1 + usize::from(running);
        if let Some(line) = line {
            client.type_line(&id, line);
        }
        let pid = Client::connect(&socket)
            .list()
            .into_iter()
            .find(|t| t.id == id)
            .unwrap()
            .pid;
        let shell = ProcessIdentity::of(pid).expect("the shell is running");
        // Never the probe's own terminal: a shell just forked still has it,
        // and what is on it is not this case's to stop.
        let own = jobs::terminal_of(std::process::id());
        let mut on_it = Vec::new();
        eventually(TIMEOUT, || {
            on_it = jobs::terminal_of(shell.pid)
                .filter(|device| Some(*device) != own)
                .map(jobs::on_terminal)
                .unwrap_or_default();
            on_it.len() >= expected
        });
        seen.extend(on_it.iter().copied());
        // Settle on what the host says, so the job has had time to start.
        let said = eventually(Duration::from_secs(3), || {
            Client::connect(&socket)
                .list()
                .into_iter()
                .any(|t| t.id == id && t.running == running)
        });
        checks.check(
            said,
            &format!(
                "{name} reads as {}",
                if running { "running" } else { "idle" }
            ),
        );

        let mut closing = Client::connect(&socket);
        closing.send(Request::Close { id: id.clone() });
        checks.check(
            matches!(closing.recv().0, Message::Closed { .. }),
            &format!("{name}: the host answers closed"),
        );
        checks.check(
            Client::connect(&socket).list().iter().all(|t| t.id != id),
            &format!("{name}: the terminal leaves the list"),
        );
        let gone = eventually(jobs::GRACE + Duration::from_secs(2), || {
            on_it.iter().all(|p| !p.is_alive())
        });
        checks.check(
            gone && on_it.len() >= expected,
            &format!(
                "{name}: everything on its terminal stopped ({} processes)",
                on_it.len()
            ),
        );
    }
    for process in &seen {
        let _ = process.signal(libc::SIGKILL);
    }
    drop(run);
    checks.0
}

/// A pane's screen, as a model fed the bytes the pane was sent.
struct Screen {
    term: Term<VoidListener>,
    parser: Processor,
}

impl Screen {
    fn new() -> Screen {
        Screen {
            term: Term::new(Config::default(), &SIZE, VoidListener),
            parser: Processor::new(),
        }
    }

    fn feed(&mut self, bytes: &[u8]) {
        self.parser.advance(&mut self.term, bytes);
    }

    /// Every line that holds anything, scrollback first, as text.
    fn lines(&self) -> Vec<String> {
        let grid = self.term.grid();
        let top = -(grid.history_size() as i32);
        (top..grid.screen_lines() as i32)
            .map(|line| {
                let row = &grid[Line(line)];
                let text: String = (0..grid.columns()).map(|c| row[Column(c)].c).collect();
                text.trim_end().to_owned()
            })
            .filter(|text| !text.is_empty())
            .collect()
    }
}

/// The restart case against a host broken at `sabotage`, if any: each check
/// that failed, as a sentence.
fn restart(sabotage: Option<&str>) -> Vec<String> {
    let build = build("LONGCLAW_PROBE_NEW_HOST");
    println!(
        "restart: {}{}",
        build.display(),
        sabotage
            .map(|s| format!(" (sabotage: {s})"))
            .unwrap_or_default()
    );
    // A folder per run: the self-test runs this case twice in one process.
    static RUNS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let dir = std::env::temp_dir().join(format!(
        "lctpr-{}-{}",
        std::process::id(),
        RUNS.fetch_add(1, std::sync::atomic::Ordering::SeqCst)
    ));
    let socket = dir.join(SOCKET);
    let mut command = host(&build, &dir);
    if let Some(sabotage) = sabotage {
        command.env("LONGCLAW_TERMINAL_HOST_SABOTAGE", sabotage);
    }
    let _run = Run {
        dir: dir.clone(),
        hosts: vec![command.spawn().unwrap()],
    };
    wait_until_listening(&socket);

    // The app before it quits: a pane attached to a shell running a counter,
    // and what that pane was sent, drawn as it drew it.
    let mut app = Client::connect(&socket);
    let id = app.create();
    let pid = app.list().into_iter().find(|t| t.id == id).unwrap().pid;
    let shell = ProcessIdentity::of(pid).expect("the shell is running");
    let mut pane = Client::connect(&socket);
    let (_, repaint) = pane.attach(&id);
    let mut before = Screen::new();
    before.feed(repaint.as_bytes());
    pane.type_line(
        &id,
        "seq -f scrollback-%g 1 60; i=0; while [ $i -lt 100000 ]; do i=$((i+1)); echo tick-$i; sleep 0.1; done",
    );
    before.feed(pane.output_until("tick-5\r").as_bytes());
    let last_seen = ticks(&before.lines().join("\n")).into_iter().max();

    // The app quits: every connection it had goes at once.
    drop(pane);
    drop(app);
    std::thread::sleep(Duration::from_millis(1500));

    let mut checks = Checks::default();
    let mut check = |ok: bool, what: &str| checks.check(ok, what);
    let listed = Client::connect(&socket).list();
    let kept = listed.iter().find(|t| t.id == id);
    check(
        kept.is_some_and(|t| t.pid == pid && !t.exited),
        "the terminal is listed with its shell's pid, still running",
    );
    check(shell.is_alive(), "the shell survived the app quitting");

    // The app opens again and its pane reattaches.
    let mut pane = Client::connect(&socket);
    pane.send(Request::Attach { id: id.clone() });
    let mut after = Screen::new();
    let exited_at_once = match pane.recv() {
        (Message::Snapshot { .. }, repaint) => {
            after.feed(&repaint);
            false
        }
        _ => true,
    };
    let (stream, exited) = read_for(&mut pane, Duration::from_secs(1));
    check(!exited_at_once && !exited, "the terminal is still running");

    let lines = after.lines();
    let on_screen = ticks(&lines.join("\n")).into_iter().max();
    check(
        matches!((last_seen, on_screen), (Some(a), Some(b)) if b >= a + 5),
        &format!(
            "the counter kept going while the app was closed \
             (the pane quit at {last_seen:?}, the screen came back at {on_screen:?})"
        ),
    );
    let mut expected = before.lines();
    if let (Some(a), Some(b)) = (last_seen, on_screen) {
        expected.extend((a + 1..=b).map(|tick| format!("tick-{tick}")));
    }
    check(
        lines == expected,
        &format!(
            "the screen matches: what the pane held when it quit, then the ticks it missed \
             ({} lines back, {} expected)",
            lines.len(),
            expected.len()
        ),
    );
    if lines != expected {
        println!(
            "    came back: {:?}",
            lines.iter().rev().take(6).collect::<Vec<_>>()
        );
        println!(
            "    expected:  {:?}",
            expected.iter().rev().take(6).collect::<Vec<_>>()
        );
    }
    let first_streamed = ticks(&stream).into_iter().next();
    check(
        matches!((on_screen, first_streamed), (Some(a), Some(b)) if b == a + 1),
        &format!(
            "the stream carried on from the screen \
             (screen ended at {on_screen:?}, the stream began at {first_streamed:?})"
        ),
    );
    let _ = shell.signal(libc::SIGKILL);
    checks.0
}

#[test]
#[ignore = "run by `npm run probe:terminal`"]
fn probe_restart() {
    if !self_test() {
        let findings = restart(None);
        assert!(findings.is_empty(), "restart failed: {findings:#?}");
        return;
    }
    let findings = restart(Some("close-on-disconnect"));
    assert!(
        !findings.is_empty(),
        "self-test: the PTY closed with the app and the probe saw nothing wrong"
    );
    println!("self-test: the probe saw the shell lost with the app, as it must");
    let findings = restart(Some("snapshot-without-scrollback"));
    let row = |start: &str| findings.iter().any(|f| f.starts_with(start));
    assert!(
        row("the screen matches") && !row("the shell survived"),
        "self-test: the snapshot lost its scrollback and the screen-match row did not \
         catch it alone: {findings:#?}"
    );
    println!("self-test: the screen-match row saw the scrollback lost, as it must");
}

#[test]
#[ignore = "run by `npm run probe:terminal`"]
fn probe_close() {
    let findings = close();
    if self_test() {
        assert!(
            !findings.is_empty(),
            "self-test: the host left the background job running and the probe saw nothing wrong"
        );
        println!("self-test: the probe saw the background job missed and left running, as it must");
    } else {
        assert!(findings.is_empty(), "close failed: {findings:#?}");
    }
}

#[test]
#[ignore = "run by `npm run probe:terminal`"]
fn probe_launchd() {
    if self_test() {
        println!("launchd: not part of the self-test");
        return;
    }
    let findings = launchd();
    assert!(findings.is_empty(), "launchd failed: {findings:#?}");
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
