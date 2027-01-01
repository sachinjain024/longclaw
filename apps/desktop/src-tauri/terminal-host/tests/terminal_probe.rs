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
//! - **handover-from-baseline** and **launchd-from-baseline** (checklist
//!   7.2): **handover** above and **launchd** below, with the baseline host
//!   as the old build and this checkout's as the new: an update's handover
//!   between versions rather than between two copies of one build. The baseline is a
//!   pinned commit's host (`perf/terminal-probe.mjs`, `BASELINE`), built in a
//!   temporary worktree, until a release ships terminals and the pin moves to
//!   its tag. Each handover also checks the frozen `hello`: the old host
//!   answers it from a version that can hand over, and no newer than the
//!   receiver's. `--self-test` has the baseline host close each PTY before
//!   sending it, as in **handover**; the launchd variant is not run by it.
//!
//! - **launchd** (checklist 2.4): the host as the LaunchAgent the app loads,
//!   in this user's real `gui` domain under labels of the probe's own. A host
//!   killed with `SIGKILL` is restarted; a host that exits 0 after a handover
//!   stays down, and the shell it handed over survives the job's host going.
//!   The receiver is loaded as the app's update loads it (7.1): a second job,
//!   under the other label, in receive mode. launchd then says the old job's
//!   host has ended, and unloading the old job leaves the new one and the
//!   shell running.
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
//! - **agent-resume** (checklist 6.3): a fake agent (`common::fake_agent`,
//!   a `claude` that says how it was started and whether anything was typed
//!   to it) is recorded on a terminal, and its host is killed. The shell is
//!   made to outlive the host by a few seconds, as one ignoring the hang-up
//!   would. While the host holds the terminal, and again while the original
//!   shell is still running after the crash, a resume is refused: the
//!   terminal is not offered, and asking gives a plain shell with the record
//!   kept. Once the shell has gone, the terminal is offered, and the resume
//!   starts the agent with its session id, in the session's folder, sending
//!   it nothing; the record moves to the new terminal. `--self-test` runs it
//!   against a host that skips the live-shell check, and the case must see
//!   the resume happen beside the original.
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
use common::{fake_agent, wait_for, wait_until_listening, Client, SIZE, TIMEOUT};
use longclaw_terminal_host::agent::{self, Bootstrap, Job};
use longclaw_terminal_host::claim::SOCKET;
use longclaw_terminal_host::hello::{say_hello, HostHello, HANDOFF_SINCE};
use longclaw_terminal_host::jobs;
use longclaw_terminal_host::process::ProcessIdentity;
use longclaw_terminal_host::protocol::{Agent, AgentEvent, Message, Request, TerminalId};
use longclaw_terminal_host::records::Records;

fn build(variable: &str) -> PathBuf {
    std::env::var_os(variable)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_BIN_EXE_longclaw-terminal-host")))
}

/// The baseline host (7.2): the build an update hands over from, which
/// `perf/terminal-probe.mjs` builds from its pinned commit. Never this build
/// by default, since a case that ran this build against itself would report
/// on a handover between versions it never drove.
fn baseline() -> PathBuf {
    let path = std::env::var_os("LONGCLAW_PROBE_BASELINE_HOST").map(PathBuf::from);
    match path {
        Some(path) if path.is_file() => path,
        _ => panic!(
            "no baseline host: LONGCLAW_PROBE_BASELINE_HOST must name one. \
             Run `npm run probe:terminal`, which builds it from the pinned commit"
        ),
    }
}

/// What the host serving `socket` says of itself in answer to the frozen
/// `hello`.
fn hello_of(socket: &Path) -> Option<HostHello> {
    let mut stream = std::os::unix::net::UnixStream::connect(socket).ok()?;
    stream.set_read_timeout(Some(TIMEOUT)).ok()?;
    say_hello(&mut stream).ok()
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

/// The handover case, from `old_build` to `new_build`: each check that
/// failed, as a sentence.
fn handover(name: &str, old_build: &Path, new_build: &Path) -> Vec<String> {
    println!("{name}: {} -> {}", old_build.display(), new_build.display());
    let dir = std::env::temp_dir().join(format!("lctp-{}", std::process::id()));
    let socket = dir.join(SOCKET);
    let mut old = host(old_build, &dir);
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

    let old_hello = hello_of(&socket);
    check(
        old_hello.is_some_and(|hello| hello.protocol_version >= HANDOFF_SINCE),
        &format!(
            "the old host answers the frozen hello from a version that can hand over \
             (protocol {:?}, handoff since {HANDOFF_SINCE})",
            old_hello.map(|hello| hello.protocol_version)
        ),
    );

    run.hosts
        .push(host(new_build, &dir).arg("--receive").spawn().unwrap());
    let status = wait_for(&mut run.hosts[0]);
    check(status.success(), "the old host exited cleanly");
    wait_until_listening(&socket);
    check(
        run.hosts[1].try_wait().unwrap().is_none(),
        "the new host serves the socket",
    );
    let new_hello = hello_of(&socket);
    check(
        matches!((old_hello, new_hello), (Some(old), Some(new))
            if old.protocol_version <= new.protocol_version),
        &format!(
            "the old host's protocol is no newer than the new one's ({:?} -> {:?})",
            old_hello.map(|hello| hello.protocol_version),
            new_hello.map(|hello| hello.protocol_version)
        ),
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

/// The jobs, loaded under the probe's own two labels, and everything they
/// made.
struct Loaded {
    labels: Vec<String>,
    root: PathBuf,
}

impl Drop for Loaded {
    fn drop(&mut self) {
        for label in &self.labels {
            let _ = agent::bootout(label);
        }
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

/// The launchd case: the job runs `old_build`, and the update loads
/// `new_build` under the other label. Each check that failed, as a sentence.
fn launchd(name: &str, old_build: &Path, new_build: &Path) -> Vec<String> {
    let root = std::env::temp_dir().join(format!("lctpa-{}", std::process::id()));
    let dir = root.join("h");
    let socket = dir.join(SOCKET);
    let label = format!("{}.probe-{}", agent::LABEL, std::process::id());
    let alternate = format!("{label}.alternate");
    let _loaded = Loaded {
        labels: vec![label.clone(), alternate.clone()],
        root: root.clone(),
    };
    let program = agent::install(old_build, &root.join("bin")).unwrap();
    let job = Job {
        label: label.clone(),
        dir: Some(dir.clone()),
        shell: Some(PathBuf::from("/bin/sh")),
        // Short, so the case can tell "stays down" from "not restarted yet".
        throttle: 1,
        ..Job::new(program, &root)
    };
    println!(
        "{name}: {} as {}, then {} as {alternate}",
        old_build.display(),
        job.label,
        new_build.display()
    );
    let plist = root.join("job.plist");
    let loaded_first = agent::bootstrap(&job, &plist).unwrap();
    wait_until_listening(&socket);

    let mut checks = Checks::default();
    let description = agent::describe(&job.label).unwrap_or_default();
    checks.check(
        description.contains(&format!("domain = {}", agent::domain())),
        "the job is in the login session's domain, which ends at logout",
    );
    checks.check(
        agent::program_in(&description).as_deref() == Some(job.program.as_path()),
        "launchd names the copy the job runs, which pruning keeps",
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

    // An update (7.1): the newer host is loaded under the other label, in
    // receive mode, as the app loads it, and takes the terminal over.
    let old_hello = hello_of(&socket);
    let receiver = Job {
        label: alternate.clone(),
        program: agent::install(new_build, &root.join("bin")).unwrap(),
        ..job.clone()
    };
    agent::bootstrap(&receiver, &root.join("alternate.plist")).unwrap();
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
    checks.check(adopted, "the other label's job has the terminal");
    let receiving_hello = hello_of(&socket);
    checks.check(
        matches!((old_hello, receiving_hello), (Some(old), Some(new))
            if old.protocol_version >= HANDOFF_SINCE
                && old.protocol_version <= new.protocol_version),
        &format!(
            "the old job's host could hand over, and its protocol is no newer than the \
             other label's ({:?} -> {:?})",
            old_hello.map(|hello| hello.protocol_version),
            receiving_hello.map(|hello| hello.protocol_version)
        ),
    );
    let description = agent::describe(&job.label).unwrap_or_default();
    checks.check(
        agent::has_ended(&description),
        "launchd says the old job's host has ended, so unloading it ends nothing",
    );
    let receiving = agent::running_pid(&alternate);
    agent::bootout(&job.label).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    checks.check(
        receiving.is_some()
            && agent::running_pid(&alternate) == receiving
            && shell.is_alive()
            && Client::connect(&socket)
                .list()
                .into_iter()
                .any(|t| t.id == id && !t.exited),
        "unloading the old job leaves the new one's host and the shell running",
    );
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
    let new = build("LONGCLAW_PROBE_NEW_HOST");
    let findings = launchd("launchd", &new, &new);
    assert!(findings.is_empty(), "launchd failed: {findings:#?}");
}

#[test]
#[ignore = "run by `npm run probe:terminal`"]
fn probe_launchd_from_baseline() {
    if self_test() {
        println!("launchd-from-baseline: not part of the self-test");
        return;
    }
    let findings = launchd(
        "launchd-from-baseline",
        &baseline(),
        &build("LONGCLAW_PROBE_NEW_HOST"),
    );
    assert!(
        findings.is_empty(),
        "launchd-from-baseline failed: {findings:#?}"
    );
}

/// The handover self-test's verdict (LC-291a 12.5, 18.2): the sabotaged host
/// must be caught by the row that watches the shell, not by any row at all. A
/// finding from the hello checks alone would keep the inversion green if the
/// old host stopped honouring `close-before-send`, and the probe would be blind
/// to the one loss the self-test stages. The adoption row (`the terminal kept
/// its id`) is not enough either: it also fails when the receiver drops or
/// re-keys a terminal it was handed, which has nothing to do with the staged
/// close, so it is left to say what it says and only the shell row counts.
fn assert_shell_lost(name: &str, findings: &[String]) {
    assert!(
        findings.iter().any(|f| f.starts_with("the shell survived")),
        "self-test: {name}: the PTY was closed before sending and the shell-lost row \
         did not catch it: {findings:#?}"
    );
}

#[test]
#[ignore = "run by `npm run probe:terminal`"]
fn probe_handover_from_baseline() {
    let findings = handover(
        "handover-from-baseline",
        &baseline(),
        &build("LONGCLAW_PROBE_NEW_HOST"),
    );
    if self_test() {
        assert_shell_lost("handover-from-baseline", &findings);
        println!("self-test: the probe saw the shell lost from the baseline host, as it must");
    } else {
        assert!(
            findings.is_empty(),
            "handover-from-baseline failed: {findings:#?}"
        );
    }
}

#[test]
#[ignore = "run by `npm run probe:terminal`"]
fn probe_handover() {
    let findings = handover(
        "handover",
        &build("LONGCLAW_PROBE_OLD_HOST"),
        &build("LONGCLAW_PROBE_NEW_HOST"),
    );
    if self_test() {
        assert_shell_lost("handover", &findings);
        println!("self-test: the probe saw the shell lost, as it must");
    } else {
        assert!(findings.is_empty(), "handover failed: {findings:#?}");
    }
}

/// The agent-resume case: each check that failed, as a sentence.
fn agent_resume(sabotage: Option<&str>) -> Vec<String> {
    let build = build("LONGCLAW_PROBE_NEW_HOST");
    println!(
        "agent-resume: {}{}",
        build.display(),
        sabotage
            .map(|s| format!(" (sabotage: {s})"))
            .unwrap_or_default()
    );
    let dir = std::env::temp_dir().join(format!("lctpa-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let dir = dir.canonicalize().unwrap();
    let socket = dir.join(SOCKET);
    let shell = fake_agent(&dir);
    let (project, session) = (dir.join("project"), dir.join("session"));
    std::fs::create_dir_all(&project).unwrap();
    std::fs::create_dir_all(&session).unwrap();
    // The host's state folder is the run's own folder: no real record is
    // read or written.
    let start = || {
        let mut command = Command::new(&build);
        command.arg("--dir").arg(&dir).arg("--shell").arg(&shell);
        if let Some(sabotage) = sabotage {
            command.env("LONGCLAW_TERMINAL_HOST_SABOTAGE", sabotage);
        }
        command.spawn().unwrap()
    };
    let mut run = Run {
        dir: dir.clone(),
        hosts: vec![start()],
    };
    wait_until_listening(&socket);

    let mut checks = Checks::default();
    let mut check = |ok: bool, what: &str| checks.check(ok, what);
    let record_of = |id: &TerminalId| Records::open(&dir).get(id).cloned();

    // An agent on a terminal, as its hook records it.
    let mut app = Client::connect(&socket);
    let id = app.create_with(Some(&project), None);
    app.agent_event(
        &id,
        Agent::Claude,
        AgentEvent::SessionStart,
        Some("s-1"),
        Some(&session),
    );
    let pid = app.list().into_iter().find(|t| t.id == id).unwrap().pid;
    let original = ProcessIdentity::of(pid).expect("the shell is running");
    // The shell outlives its host for a few seconds, as one ignoring the
    // hang-up does: the resume must wait for it.
    let mut pane = Client::connect(&socket);
    pane.attach(&id);
    pane.type_line(&id, "trap '' HUP; sleep 4; echo slept-$((40+2))");
    let sleeping = eventually(Duration::from_secs(5), || {
        app.list()
            .into_iter()
            .any(|t| t.id == id && t.command.as_deref() == Some("sleep 4"))
    });
    check(
        sleeping,
        "the shell is running its sleep when the host goes",
    );

    let (beside, resumed) = app.replace(Some(&project), None, &id, true);
    check(
        resumed.is_none() && record_of(&id).is_some(),
        "no resume while the host holds the terminal, and the record stays",
    );
    app.send(Request::Close { id: beside });
    let _ = app.recv();

    // The host crashes. launchd would start another; the probe does.
    let _ = run.hosts[0].kill();
    let _ = run.hosts[0].wait();
    drop(pane);
    drop(app);
    run.hosts.push(start());
    wait_until_listening(&socket);
    let mut app = Client::connect(&socket);
    let alive = original.is_alive();
    check(alive, "the original shell is still running after the crash");
    let offered = app.resumable();
    check(
        !alive || offered.is_empty(),
        &format!("not offered while the original shell runs (offered {offered:?})"),
    );
    let (beside, resumed) = app.replace(Some(&project), Some(1), &id, true);
    check(
        !alive || (resumed.is_none() && record_of(&id).is_some()),
        &format!(
            "no resume while the original shell runs, and the record stays (resumed {resumed:?})"
        ),
    );
    if resumed.is_some() {
        println!("    resumed beside the original shell, pid {pid}");
    }
    app.send(Request::Close { id: beside });
    let _ = app.recv();

    let gone = eventually(Duration::from_secs(10), || !original.is_alive());
    check(gone, "the original shell goes once its sleep ends");
    let offered = app.resumable();
    check(
        offered
            .iter()
            .any(|one| one.id == id && one.agent == Agent::Claude),
        &format!("offered once the shell has gone (offered {offered:?})"),
    );
    let (fresh, resumed) = app.replace(Some(&project), Some(10), &id, true);
    check(
        resumed == Some(Agent::Claude),
        &format!("the resume resumes Claude Code (resumed {resumed:?})"),
    );
    let mut pane = Client::connect(&socket);
    // The agent may have spoken before the pane attached: then it is in the
    // snapshot, not on the stream.
    let (_, snapshot) = pane.attach(&fresh);
    let (streamed, _) = read_for(&mut pane, Duration::from_secs(4));
    let seen = snapshot + &streamed;
    check(
        seen.contains(&format!(
            "fake-claude --resume s-1 in {}",
            session.display()
        )),
        "the agent was started with its session id, in the session's folder",
    );
    check(
        seen.contains("fake-claude heard nothing"),
        "the agent was sent nothing",
    );
    if !seen.contains("fake-claude heard nothing") {
        println!("    the new shell showed: {seen:?}");
    }
    let carried = record_of(&fresh);
    check(
        record_of(&id).is_none()
            && carried
                .as_ref()
                .is_some_and(|record| record.session_id.as_deref() == Some("s-1")),
        "the record moved to the new terminal",
    );
    check(
        app.resumable().is_empty(),
        "nothing is offered once it is resumed",
    );
    drop(run);
    checks.0
}

#[test]
#[ignore = "run by `npm run probe:terminal`"]
fn probe_agent_resume() {
    if !self_test() {
        let findings = agent_resume(None);
        assert!(findings.is_empty(), "agent-resume failed: {findings:#?}");
        return;
    }
    let findings = agent_resume(Some("resume-while-alive"));
    let row = |start: &str| findings.iter().any(|f| f.starts_with(start));
    assert!(
        row("not offered while the original shell runs")
            && row("no resume while the original shell runs"),
        "self-test: the host resumed beside a live shell and the probe did not catch it: \
         {findings:#?}"
    );
    println!("self-test: the probe saw the resume beside the live shell, as it must");
}

#[test]
fn ticks_are_read_in_order() {
    assert_eq!(ticks("echo tick-$i\r\ntick-1\r\ntick-2\r\n"), vec![1, 2]);
}
