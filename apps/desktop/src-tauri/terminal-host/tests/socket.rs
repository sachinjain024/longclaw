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

use common::{fake_agent, screen_when, wait_for, wait_until_listening, Client, SIZE, TIMEOUT};
use longclaw_terminal_host::claim::{probe, HostState, SOCKET};
use longclaw_terminal_host::foreground;
use longclaw_terminal_host::hook::{self, Outcome};
use longclaw_terminal_host::jobs;
use longclaw_terminal_host::process::ProcessIdentity;
use longclaw_terminal_host::protocol::{
    write_frame, Agent, AgentEvent, AgentState, AgentStatus, ErrorCode, Message, NewTerminal,
    Request, Resumable, Size, TerminalId, TerminalInfo, PROTOCOL_VERSION,
};
use longclaw_terminal_host::records::Records;
use serde_json::json;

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
        self.restart_with(|_| {});
    }

    /// Start a host again on the same folder, with `adjust` applied first.
    fn restart_with(&mut self, adjust: impl FnOnce(&mut Command)) {
        let mut command = host_process(&self.dir);
        adjust(&mut command);
        self.process = command.spawn().unwrap();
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
    client.send(Request::Create(NewTerminal {
        size: SIZE,
        cwd: Some(host.dir.clone()),
        cli_dir: Some("/My App.app/Contents/MacOS".into()),
        ticket: None,
        floor: None,
        replaces: None,
        resume: false,
    }));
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
    client.send(Request::Create(NewTerminal {
        size: SIZE,
        cwd: Some(host.dir.clone()),
        cli_dir: Some("/Apps:Local/LongClaw.app/Contents/MacOS".into()),
        ticket: None,
        floor: None,
        replaces: None,
        resume: false,
    }));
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
    client.send(Request::Create(NewTerminal {
        size: SIZE,
        cwd: Some(host.dir.join("missing")),
        cli_dir: None,
        ticket: None,
        floor: None,
        replaces: None,
        resume: false,
    }));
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

/// The running rule (3.6): a terminal runs something while any process
/// besides its shell is on it, in front or behind; alone, its shell is idle.
#[test]
fn a_terminal_is_running_while_a_job_is_in_front_or_behind() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    client.type_line(&id, "echo ready-$((1+1))");
    client.output_until("ready-2");
    listed_when(&host, &id, |info| !info.running);

    // `%1` rather than `$!`, which an interactive shell takes as history.
    client.type_line(&id, "sleep 30 & echo behind-$((2+3))");
    client.output_until("behind-5");
    let info = listed_when(&host, &id, |info| info.running);
    assert_eq!(info.command.as_deref(), Some("sh"), "the shell is in front");

    // Listed as running from its fork, the job may not be `sleep` yet, and a
    // plain `kill` is then lost, which leaves `wait` waiting its 30 s out.
    client.type_line(&id, "kill -9 %1; wait; echo idle-$((3+4))");
    client.output_until("idle-7");
    listed_when(&host, &id, |info| !info.running);

    client.type_line(&id, "sleep 30");
    listed_when(&host, &id, |info| {
        info.running && info.command.as_deref() == Some("sleep 30")
    });
}

/// Everything on terminal `id` now, the shell included.
fn on_terminal(host: &Host, id: &TerminalId, at_least: usize) -> Vec<ProcessIdentity> {
    let started = Instant::now();
    loop {
        let info = listed_when(host, id, |_| true);
        let shell = ProcessIdentity::of(info.pid).expect("the shell is running");
        // A shell just forked still has the test's own terminal.
        let device = jobs::terminal_of(shell.pid)
            .filter(|device| Some(*device) != jobs::terminal_of(std::process::id()));
        let processes = device.map(jobs::on_terminal).unwrap_or_default();
        if processes.len() >= at_least {
            return processes;
        }
        assert!(started.elapsed() < TIMEOUT, "only {processes:?}");
        thread::sleep(Duration::from_millis(20));
    }
}

fn all_gone(processes: &[ProcessIdentity], wait: Duration) -> bool {
    let started = Instant::now();
    while processes.iter().any(ProcessIdentity::is_alive) {
        if started.elapsed() > wait {
            return false;
        }
        thread::sleep(Duration::from_millis(20));
    }
    true
}

/// ⌘W (3.6): closing hangs up the shell, its foreground job and its
/// background job, answers `closed`, and the terminal leaves the list. Its
/// pane's stream ends with the exit.
#[test]
fn closing_stops_the_shell_and_its_jobs_in_front_and_behind() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    client.type_line(&id, "sleep 31 & sleep 32");
    // A job is on the terminal from its fork, and a hang-up that lands before
    // it is `sleep` can be lost: the host then kills it after the grace.
    let started = Instant::now();
    let processes = loop {
        let processes = on_terminal(&host, &id, 3);
        let runs = |line: &str| {
            processes.iter().any(|process| {
                foreground::of(process.pid as libc::pid_t)
                    .command
                    .as_deref()
                    == Some(line)
            })
        };
        if runs("sleep 31") && runs("sleep 32") {
            break processes;
        }
        assert!(started.elapsed() < TIMEOUT, "only {processes:?}");
        thread::sleep(Duration::from_millis(20));
    };

    let mut closing = host.client();
    closing.send(Request::Close { id: id.clone() });
    assert_eq!(closing.recv().0, Message::Closed { id: id.clone() });
    assert!(
        host.client().list().iter().all(|info| info.id != id),
        "a closed terminal is not listed"
    );
    assert_eq!(client.exit(), (None, Some(libc::SIGHUP)));
    assert!(
        all_gone(&processes, Duration::from_secs(1)),
        "every process on it went with the hang-up: {processes:?}"
    );
    closing.send(Request::Close { id });
    assert_eq!(closing.error(), ErrorCode::UnknownTerminal);
}

/// A job that ignores the hang-up is killed once the grace is over: closing
/// stops it either way.
#[test]
fn closing_kills_a_job_that_ignores_the_hang_up() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    // The job writes its pid once its trap is set: taken sooner, the
    // processes can be the forks on the way to it, which are gone by the
    // close, and the job is not among them to be seen ignoring the hang-up.
    let written = host.dir.join("trapped");
    client.type_line(
        &id,
        &format!(
            "sh -c \"trap '' HUP; echo \\$\\$ > '{}'; exec sleep 33\" &",
            written.display()
        ),
    );
    let started = Instant::now();
    let pid = loop {
        let pid = std::fs::read_to_string(&written).unwrap_or_default();
        // The line's end, so that half a pid is never read.
        if let Some(pid) = pid.strip_suffix('\n') {
            break pid.parse().unwrap();
        }
        assert!(started.elapsed() < TIMEOUT, "the job never set its trap");
        thread::sleep(Duration::from_millis(20));
    };
    let job = ProcessIdentity::of(pid).expect("the job is running");
    let processes = on_terminal(&host, &id, 2);
    assert!(processes.contains(&job), "{job:?} is not in {processes:?}");

    let closing = Instant::now();
    client.send(Request::Close { id: id.clone() });
    // The pane's stream may carry output first; the answer is on its way.
    let started = Instant::now();
    loop {
        if let (Message::Closed { .. }, _) = client.recv() {
            break;
        }
        assert!(started.elapsed() < TIMEOUT);
    }
    assert!(
        all_gone(&processes, jobs::GRACE + Duration::from_secs(2)),
        "killed after the grace: {processes:?}"
    );
    // Everything else on the terminal goes with the hang-up, so only a job
    // that ignored it lasts the grace out. The clock starts before the close
    // is sent, so a slow machine can only make this longer.
    assert!(
        closing.elapsed() >= jobs::GRACE,
        "the job took the hang-up: all gone after {:?}",
        closing.elapsed()
    );
}

/// _Quit and Stop All Terminals_ (3.6): every terminal is closed, and the
/// answer waits until every process that was on one has gone.
#[test]
fn stopping_closes_every_terminal_and_waits_for_their_processes() {
    let host = Host::start();
    let mut client = host.client();
    let first = client.create();
    let second = client.create();
    let mut typing = host.client();
    typing.attach(&first);
    typing.type_line(&first, "sleep 34 &");
    let mut processes = on_terminal(&host, &first, 2);
    processes.extend(on_terminal(&host, &second, 1));

    client.send(Request::Stop);
    assert_eq!(client.recv().0, Message::Stopped);
    assert!(
        processes.iter().all(|p| !p.is_alive()),
        "nothing outlived the answer: {processes:?}"
    );
    assert!(host.client().list().is_empty());
}

/// The pid in `written`, once its line is whole.
fn pid_in(written: &Path) -> Option<u32> {
    std::fs::read_to_string(written)
        .ok()?
        .strip_suffix('\n')?
        .parse()
        .ok()
}

/// The process whose pid is in `written`, once it runs `command`.
fn process_in(written: &Path, command: &str) -> Option<ProcessIdentity> {
    let process = ProcessIdentity::of(pid_in(written)?)?;
    let runs = foreground::of(process.pid as libc::pid_t).command?;
    (runs == command).then_some(process)
}

/// The process [`process_in`] finds, waited for.
fn process_when(written: &Path, command: &str) -> ProcessIdentity {
    let started = Instant::now();
    loop {
        if let Some(process) = process_in(written, command) {
            return process;
        }
        assert!(started.elapsed() < TIMEOUT, "never ran {command:?}");
        thread::sleep(Duration::from_millis(20));
    }
}

/// A job that ignores the hang-up and starts a second program 1 s later
/// (LC-339m), which is then on no list the host made as the terminal closed.
struct LateJob {
    first: PathBuf,
    first_command: String,
    second: PathBuf,
}

impl LateJob {
    /// What the second program runs as. No other test's `sleep` is this long.
    const SECOND: &'static str = "sleep 7763";

    /// Start the job behind terminal `id`'s shell, and wait until its trap is
    /// set: closed sooner, the terminal's hang-up would end it.
    fn start(host: &Host, client: &mut Client, id: &TerminalId) -> LateJob {
        let script = host.dir.join(format!("late-{id}.sh"));
        let job = LateJob {
            first: host.dir.join(format!("late-{id}.first")),
            first_command: format!("sh {}", script.display()),
            second: host.dir.join(format!("late-{id}.second")),
        };
        std::fs::write(
            &script,
            format!(
                "trap '' HUP\necho $$ > '{}'\nsleep 1\n{} &\necho $! > '{}'\nwait\n",
                job.first.display(),
                LateJob::SECOND,
                job.second.display(),
            ),
        )
        .unwrap();
        client.type_line(id, &format!("{} &", job.first_command));
        process_when(&job.first, &job.first_command);
        job
    }

    /// Whether the second program was started at all. It has 1 s of the
    /// grace to spare; a test that never saw it has shown nothing.
    fn started_second(&self) -> bool {
        pid_in(&self.second).is_some()
    }

    /// What is still running of the job.
    fn left(&self) -> Vec<ProcessIdentity> {
        [
            process_in(&self.first, &self.first_command),
            process_in(&self.second, LateJob::SECOND),
        ]
        .into_iter()
        .flatten()
        .collect()
    }
}

impl Drop for LateJob {
    /// A test that fails leaves nothing running: the first program goes
    /// first, so that it starts no second one after the look for it.
    fn drop(&mut self) {
        for (written, command) in [
            (&self.first, self.first_command.as_str()),
            (&self.second, LateJob::SECOND),
        ] {
            if let Some(process) = process_in(written, command) {
                let _ = process.signal(libc::SIGKILL);
            }
        }
    }
}

/// Closing stops a program its job starts after the close (LC-339m): the
/// kill looks for what is there then, not for what was there at the close.
#[test]
fn closing_stops_a_program_started_after_the_close() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    let job = LateJob::start(&host, &mut client, &id);
    assert!(!job.started_second(), "it started before the close");

    close(&mut host.client(), &id);
    thread::sleep(jobs::GRACE + Duration::from_secs(1));
    assert!(job.started_second(), "the second program never started");
    assert_eq!(job.left(), [], "left running after the grace");
}

/// `stopped` means nothing from any terminal is running (LC-339m), a program
/// started since the Stop was asked for included.
#[test]
fn stopping_waits_for_a_program_started_after_the_stop() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let mut typing = host.client();
    typing.attach(&id);
    let job = LateJob::start(&host, &mut typing, &id);
    assert!(!job.started_second(), "it started before the stop");

    client.send(Request::Stop);
    assert_eq!(client.recv().0, Message::Stopped);
    assert_eq!(job.left(), [], "left running after the answer");
    assert!(job.started_second(), "the second program never started");
}

/// A terminal closed just before has left the list, but its grace is not
/// over: `stopped` waits for it too (LC-339m). The app boots the host out on
/// that answer, and with it whatever was still to do the killing.
#[test]
fn stopping_waits_for_a_terminal_that_is_still_closing() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let mut typing = host.client();
    typing.attach(&id);
    let job = LateJob::start(&host, &mut typing, &id);

    close(&mut host.client(), &id);
    client.send(Request::Stop);
    assert_eq!(client.recv().0, Message::Stopped);
    assert_eq!(job.left(), [], "left running after the answer");
}

/// A host that hands over while a terminal is still closing finishes that
/// first (LC-339m): the new host is never told of the terminal, and the old
/// one is gone once it has handed over.
#[test]
fn a_handover_waits_for_a_terminal_that_is_still_closing() {
    let mut host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let mut typing = host.client();
    typing.attach(&id);
    let job = LateJob::start(&host, &mut typing, &id);

    close(&mut host.client(), &id);
    host.hand_over();
    assert_eq!(job.left(), [], "left running after the handover");
}

/// How a test ends a terminal.
#[derive(Debug, Clone, Copy)]
enum Ends {
    Close,
    Stop,
    CloseAfterAHandover,
}

/// A shell that became a program running as root, as `exec top` makes it, is
/// still the terminal's shell: it and its jobs are stopped (LC-339m). The
/// kernel gives no start time for such a process, so it must not be taken for
/// one that has gone.
fn a_shell_that_became_a_root_program_is_stopped(ends: Ends) {
    const JOB: &str = "sleep 7767";
    /// Ends the shell and its job however the test does.
    struct Left {
        shell: libc::pid_t,
        job: PathBuf,
    }
    impl Left {
        /// The shell leads its session for as long as it is there.
        fn shell_runs(&self) -> bool {
            // SAFETY: getsid takes no pointers.
            unsafe { libc::getsid(self.shell) == self.shell }
        }
    }
    impl Drop for Left {
        fn drop(&mut self) {
            if self.shell_runs() {
                // SAFETY: kill takes no pointers.
                unsafe { libc::kill(self.shell, libc::SIGKILL) };
            }
            if let Some(job) = process_in(&self.job, JOB) {
                let _ = job.signal(libc::SIGKILL);
            }
        }
    }

    let mut host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let shell = listed_when(&host, &id, |_| true).pid;
    let left = Left {
        shell: shell as libc::pid_t,
        job: host.dir.join("job"),
    };
    client.attach(&id);
    let script = host.dir.join("job.sh");
    std::fs::write(
        &script,
        format!("echo $$ > '{}'\nexec {JOB}\n", left.job.display()),
    )
    .unwrap();
    client.type_line(&id, &format!("sh {} &", script.display()));
    let job = process_when(&left.job, JOB);
    client.type_line(&id, "exec top -s 1");
    let started = Instant::now();
    while ProcessIdentity::of(shell).is_some() {
        assert!(started.elapsed() < TIMEOUT, "the shell never became top");
        thread::sleep(Duration::from_millis(20));
    }
    assert!(left.shell_runs(), "the shell ended instead");

    match ends {
        Ends::Close => close(&mut host.client(), &id),
        Ends::CloseAfterAHandover => {
            drop(client);
            host.hand_over();
            close(&mut host.client(), &id);
        }
        Ends::Stop => {
            let mut stopping = host.client();
            stopping.send(Request::Stop);
            assert_eq!(stopping.recv().0, Message::Stopped);
            assert!(!left.shell_runs() && !job.is_alive(), "stopped too soon");
        }
    }
    let started = Instant::now();
    while left.shell_runs() || job.is_alive() {
        assert!(
            started.elapsed() < jobs::GRACE + Duration::from_secs(2),
            "left running: top {}, its job {}",
            left.shell_runs(),
            job.is_alive()
        );
        thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn closing_stops_a_shell_that_became_a_root_program_and_its_job() {
    a_shell_that_became_a_root_program_is_stopped(Ends::Close);
}

#[test]
fn stopping_stops_a_shell_that_became_a_root_program_and_its_job() {
    a_shell_that_became_a_root_program_is_stopped(Ends::Stop);
}

#[test]
fn closing_after_a_handover_stops_a_shell_that_became_a_root_program() {
    a_shell_that_became_a_root_program_is_stopped(Ends::CloseAfterAHandover);
}

/// A process that left the session on purpose (`setsid`, as a daemon does)
/// outlives its terminal, and the kill after the grace (LC-339m).
#[test]
fn a_process_that_left_the_session_outlives_its_terminal() {
    const DAEMON: &str = "sleep 7764";
    /// Ends the daemon however the test does.
    struct Daemon(PathBuf);
    impl Drop for Daemon {
        fn drop(&mut self) {
            if let Some(process) = process_in(&self.0, DAEMON) {
                let _ = process.signal(libc::SIGKILL);
            }
        }
    }

    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    let daemon = Daemon(host.dir.join("daemon"));
    let script = host.dir.join("daemon.pl");
    // macOS has no `setsid` command. The fork is what lets it leave: the
    // leader of a job's process group may not start a session.
    std::fs::write(
        &script,
        format!(
            "use POSIX; fork and exit; POSIX::setsid() > 0 or die;\n\
             open F, '>', '{}'; print F \"$$\\n\"; close F;\n\
             exec 'sleep', '7764';\n",
            daemon.0.display()
        ),
    )
    .unwrap();
    client.type_line(&id, &format!("perl {}", script.display()));
    let process = process_when(&daemon.0, DAEMON);
    // Something that lasts the grace out, so that the kill is reached.
    let job = LateJob::start(&host, &mut client, &id);

    close(&mut host.client(), &id);
    thread::sleep(jobs::GRACE + Duration::from_secs(1));
    assert_eq!(job.left(), [], "left running after the grace");
    assert!(process.is_alive(), "the daemon went with its terminal");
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
        "sh -c 'printf \"\\033]2;my title\\007\"; echo titled-$((1+1)); sleep 30'",
    );
    client.output_until("titled-2");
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

/// Typed as two lines, so that the shell's title is read and noted while the
/// shell is still in front. The host cannot promise this for a title and a job
/// on one line: it may read the title after the job has started, and cannot
/// tell then that the shell set it (LC-338e, `Terminal::title_owner`).
#[test]
fn a_title_the_shell_set_gives_way_to_the_job_it_starts() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    // As a shell's prompt does: it sets the title, then waits for a command.
    client.type_line(
        &id,
        "printf '\\033]2;at the prompt\\007'; echo titled-$((1+1))",
    );
    client.output_until("titled-2");
    let info = listed_when(&host, &id, |info| info.command.as_deref() == Some("sh"));
    assert_eq!(info.title.as_deref(), Some("at the prompt"));

    client.type_line(&id, "sleep 30");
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
    // The row's `exited 3` (LC-291a 3.8) is read from the list.
    assert_eq!(terminals[0].exit_code, Some(3));
}

/// A shell a signal ended has no exit code of its own, so the list says it
/// ended without a number rather than one the shell never chose (3.8).
#[test]
fn a_shell_a_signal_ended_is_listed_without_a_code() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    client.type_line(&id, "kill -9 $$");
    assert_eq!(client.exit(), (None, Some(9)));
    let info = listed_when(&host, &id, |info| info.exited);
    assert_eq!(info.exit_code, None);
}

/// A running terminal has no exit code to list.
#[test]
fn a_running_shell_is_listed_without_a_code() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let info = listed_when(&host, &id, |info| !info.exited);
    assert_eq!(info.exit_code, None);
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
    assert_cursor_report(&host, &mut client, &id);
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
    assert_cursor_report(&host, &mut second, &id);
}

/// Type `ask`, which asks the terminal something and prints what it got, then
/// a colon and 42, and answer the screen it leaves. No client may be attached
/// while it runs, or the host leaves the answering to that client, so the
/// shell says it is done by making a file, however long it took to start.
fn ask_unattended(host: &Host, client: &mut Client, id: &TerminalId, ask: &str) -> String {
    let done = host.dir.join("asked");
    client.type_line(id, &format!("{ask}; : > '{}'", done.display()));
    let started = Instant::now();
    while !done.exists() {
        assert!(started.elapsed() < TIMEOUT, "the shell never got an answer");
        thread::sleep(Duration::from_millis(20));
    }
    screen_when(&host.socket, id, ":42")
}

/// Run a program that asks for the cursor position and blocks until it gets
/// it, with no client attached; then read what it got.
fn assert_cursor_report(host: &Host, client: &mut Client, id: &TerminalId) {
    let seen = ask_unattended(
        host,
        client,
        id,
        "stty -echo -icanon min 1; printf '\\033[6n'; IFS= read -r -d R reply; stty sane; \
         echo \"answered:${reply#*[}:$((40+2))\"",
    );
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

/// A read of the clipboard (OSC 52) is answered by nobody, a copy is no
/// client's but those attached as it came, and neither upsets what follows:
/// the cursor query after them is the only one answered (LC-309v 9).
#[test]
fn a_clipboard_read_is_never_answered() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let seen = ask_unattended(
        &host,
        &mut client,
        &id,
        "stty -echo -icanon min 1; \
         printf '\\033]52;c;ZWFybGllcg==\\007\\033]52;c;?\\007\\033]52;;?\\033\\\\\\033[6n'; \
         IFS= read -r -d R reply; stty sane; \
         echo \"answered:$(printf %s \"$reply\" | od -An -c | tr -d ' \\n'):$((40+2))\"",
    );
    let answer = seen.split("answered:").last().unwrap_or_default();
    assert!(answer.starts_with("033["), "{answer:?}");
    assert!(!answer.contains(']'), "{answer:?}");
}

/// A snapshot carries no copy made before it (LC-309v 9), not even one hidden
/// in the title: there, C1 controls would end the title and start a sequence
/// of its own.
#[test]
fn a_reattach_replays_no_copy() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    client.attach(&id);
    client.type_line(
        &id,
        "printf '\\033]%s;c;ZWFybGllcg==\\007\\033]2;name\\302\\234\\302\\235%s;c;ZWFybGllcg==\\007' 52 52; \
         echo copied-$((40+2))",
    );
    let live = client.output_until("copied-42");
    assert!(live.contains("\x1b]52;c;ZWFybGllcg==\x07"), "{live:?}");
    let (_, screen) = host.client().attach(&id);
    assert!(screen.contains("copied-42"), "{screen:?}");
    assert!(screen.contains("\x1b]2;name"), "{screen:?}");
    assert!(!screen.contains("\x1b]52"), "{screen:?}");
    assert!(!screen.contains(['\u{9c}', '\u{9d}']), "{screen:?}");
}

#[test]
fn a_refused_request_says_why_by_code_and_the_connection_lives() {
    let host = Host::start();
    let mut client = host.client();
    client.send(Request::Attach {
        id: TerminalId("t999".into()),
    });
    assert_eq!(client.error(), ErrorCode::UnknownTerminal);
    client.send(Request::Create(NewTerminal {
        size: Size { cols: 1, rows: 24 },
        cwd: None,
        cli_dir: None,
        ticket: None,
        floor: None,
        replaces: None,
        resume: false,
    }));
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

/// A fresh host numbers from `t1`, which after a reboot or a crash the app's
/// rows and store may still name: the app's floor keeps every new id above
/// them (LC-291a 5.1), and the count never goes back down.
#[test]
fn a_new_terminal_is_numbered_above_the_apps_floor() {
    let host = Host::start();
    let mut client = host.client();
    assert_eq!(client.create_above(None, None, Some(4)).0, "t5");
    assert_eq!(client.create().0, "t6", "no floor: the host's own count");
    assert_eq!(
        client.create_above(None, None, Some(2)).0,
        "t7",
        "a floor below the count changes nothing"
    );
}

/// With adopted shells, a new id is above both them and the floor.
#[test]
fn a_floor_holds_beside_adopted_shells() {
    let mut host = Host::start();
    let mut client = host.client();
    client.create();
    client.create();
    host.hand_over();

    let mut client = host.client();
    assert_eq!(
        client.create_above(None, None, Some(1)).0,
        "t3",
        "the adopted t2 is above the floor"
    );
    assert_eq!(
        client.create_above(None, None, Some(9)).0,
        "t10",
        "the floor is above the adopted shells"
    );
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
    // And the list says the same: `exited`, with no number (3.8).
    let info = listed_when(&host, &id, |info| info.exited);
    assert_eq!(info.exit_code, None);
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
fn a_receiver_whose_handoff_fails_exits_0_and_leaves_every_shell() {
    // Exit 0, so launchd does not start the receiving job again and pause
    // every terminal of the old host each throttle interval (LC-291a 7.1).
    let mut host = Host::start();
    let mut client = host.client();
    let first = client.create();
    let second = client.create();

    let mut receiver = host.receiver(|command| {
        command.env("LONGCLAW_TERMINAL_HOST_SABOTAGE", "fail-after-first");
    });
    assert!(wait_for(&mut receiver).success());

    assert!(
        host.process.try_wait().unwrap().is_none(),
        "the old host stayed"
    );
    for (id, marker) in [(&first, "one"), (&second, "two")] {
        let mut attached = host.client();
        attached.attach(id);
        attached.type_line(id, &format!("echo {marker}-$((40+2))"));
        attached.output_until(&format!("{marker}-42"));
    }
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

/// An agent's hook, as `longclaw terminal agent-event` runs it inside
/// terminal `id` (LC-291a 6.1).
fn hook(host: &Host, id: &TerminalId, agent: &str, payload: serde_json::Value) -> Outcome {
    let socket = host.socket.display().to_string();
    let terminal = id.0.clone();
    hook::run(
        &[String::from("--agent"), agent.to_owned()],
        |name| match name {
            "LONGCLAW_TERMINAL_ID" => Some(terminal.clone()),
            "LONGCLAW_TERMINAL_SOCKET" => Some(socket.clone()),
            _ => None,
        },
        || Some(payload.to_string().into_bytes()),
    )
}

fn agent_of(client: &mut Client, id: &TerminalId) -> Option<AgentState> {
    client
        .list()
        .into_iter()
        .find(|info| &info.id == id)
        .expect("the terminal is listed")
        .agent
}

#[test]
fn a_terminals_agent_status_follows_its_hooks_and_is_listed() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let other = client.create();
    assert_eq!(agent_of(&mut client, &id), None, "no hook has reported");
    // The agent, standing in: something other than the shell in front, as
    // an agent is while it runs (6.2).
    let mut typing = host.client();
    typing.attach(&id);
    typing.type_line(&id, "sleep 30");
    listed_when(&host, &id, |info| {
        info.command.as_deref() == Some("sleep 30")
    });

    let event =
        |name: &str| json!({ "session_id": "s-1", "cwd": "/work", "hook_event_name": name });
    assert_eq!(
        hook(&host, &id, "claude", event("SessionStart")),
        Outcome::Noted
    );
    assert_eq!(
        agent_of(&mut client, &id),
        Some(AgentState {
            agent: Agent::Claude,
            status: None,
            session_id: Some("s-1".into()),
        })
    );
    for (name, status) in [
        ("UserPromptSubmit", AgentStatus::Working),
        ("Notification", AgentStatus::NeedsYou),
        ("Stop", AgentStatus::Done),
    ] {
        assert_eq!(hook(&host, &id, "claude", event(name)), Outcome::Noted);
        assert_eq!(agent_of(&mut client, &id).unwrap().status, Some(status));
    }
    assert_eq!(
        agent_of(&mut client, &other),
        None,
        "one terminal's agent only"
    );

    // The record is on disk, in the state folder, with the shell it ran under.
    let pid = client
        .list()
        .into_iter()
        .find(|info| info.id == id)
        .unwrap()
        .pid;
    let records = Records::open(&host.dir);
    let record = records.get(&id).expect("written as it changed");
    assert_eq!(record.cwd.as_deref(), Some(Path::new("/work")));
    assert_eq!(record.shell.map(|shell| shell.pid), Some(pid));

    // The agent quits with no session end: once the shell is back in front,
    // its status is over and nothing that runs next carries it (6.2). The
    // record, and its session, stay for a resume.
    typing.input(&id, b"\x03");
    // Once the shell has the terminal back: listing is what notices.
    listed_when(&host, &id, |info| {
        !info.running
            && info
                .agent
                .as_ref()
                .is_some_and(|agent| agent.status.is_none())
    });
    let quiet = agent_of(&mut client, &id).expect("the record stays");
    assert_eq!(quiet.status, None);
    assert_eq!(quiet.session_id.as_deref(), Some("s-1"));
    assert_eq!(Records::open(&host.dir).get(&id).unwrap().status, None);
    typing.type_line(&id, "sleep 30");
    listed_when(&host, &id, |info| {
        info.command.as_deref() == Some("sleep 30")
    });
    assert_eq!(
        agent_of(&mut client, &id).unwrap().status,
        None,
        "the next command is not the agent"
    );

    assert_eq!(
        hook(&host, &id, "claude", event("SessionEnd")),
        Outcome::Noted
    );
    assert_eq!(agent_of(&mut client, &id), None, "the session ended");
    assert!(Records::open(&host.dir).get(&id).is_none());
}

#[test]
fn the_next_job_does_not_inherit_a_status_between_lists() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let mut typing = host.client();
    typing.attach(&id);
    typing.type_line(&id, "sleep 30");
    listed_when(&host, &id, |info| {
        info.command.as_deref() == Some("sleep 30")
    });
    let event = json!({"session_id": "s-1", "cwd": "/work", "hook_event_name": "Notification"});
    assert_eq!(hook(&host, &id, "claude", event), Outcome::Noted);
    assert_eq!(
        agent_of(&mut client, &id).unwrap().status,
        Some(AgentStatus::NeedsYou)
    );

    // Observe the new job by its output, without listing at the prompt.
    typing.input(&id, b"\x03");
    typing.type_line(&id, "sh -c 'echo next-$((40+2)); exec sleep 30'");
    typing.output_until("next-42");
    let agent = agent_of(&mut client, &id).expect("the session stays resumable");
    assert_eq!(agent.status, None);
    assert_eq!(agent.session_id.as_deref(), Some("s-1"));
    assert_eq!(Records::open(&host.dir).get(&id).unwrap().status, None);
}

#[test]
fn an_event_for_a_terminal_the_host_does_not_hold_is_refused() {
    let host = Host::start();
    let outcome = hook(
        &host,
        &TerminalId("t99".into()),
        "claude",
        json!({ "hook_event_name": "Stop" }),
    );
    assert!(matches!(outcome, Outcome::Undelivered(_)), "{outcome:?}");
    assert_eq!(Records::open(&host.dir).all().count(), 0);
}

#[test]
fn agent_records_outlive_the_host_until_the_terminal_is_closed() {
    let mut host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let start = json!({ "session_id": "s-2", "cwd": "/w", "hook_event_name": "SessionStart" });
    assert_eq!(hook(&host, &id, "claude", start), Outcome::Noted);

    // A crash: the new host holds no terminal, but the record is still there
    // for a resume to be decided from.
    host.kill();
    host.restart();
    let mut client = host.client();
    assert!(client.list().iter().all(|info| info.id != id));
    assert_eq!(
        Records::open(&host.dir)
            .get(&id)
            .and_then(|record| record.session_id.clone()),
        Some("s-2".into())
    );

    // Closing the gone terminal is how the app forgets its record.
    client.send(Request::Close { id: id.clone() });
    assert_eq!(client.error(), ErrorCode::UnknownTerminal);
    assert!(Records::open(&host.dir).get(&id).is_none());
}

/// Claude Code writes no transcript until a prompt is sent, and `claude
/// --resume` of a session without one exits at once, so an idle session is
/// not one to resume; it is from its first prompt, and one started again with
/// its transcript is from its start (LC-299b 5).
#[test]
fn an_idle_claude_session_is_resumable_only_once_it_has_a_transcript() {
    let scratch = scratch("idle");
    let transcript = scratch.join("s-1.jsonl");
    let event = |name: &str| {
        json!({
            "session_id": "s-1", "cwd": "/w", "hook_event_name": name,
            "transcript_path": transcript,
        })
    };
    let session_of = |host: &Host, id: &TerminalId| {
        let records = Records::open(&host.dir);
        let record = records.get(id).expect("the agent is recorded");
        assert_eq!(record.agent, Agent::Claude);
        record.session_id.clone()
    };
    let mut host = Host::start();
    let mut client = host.client();
    let (idle, prompted, again) = (client.create(), client.create(), client.create());
    for id in [&idle, &prompted] {
        let start = hook(&host, id, "claude", event("SessionStart"));
        assert_eq!(start, Outcome::Noted);
        assert_eq!(session_of(&host, id), None);
    }
    // The transcript is still not there when the first prompt is submitted.
    let prompt = hook(&host, &prompted, "claude", event("UserPromptSubmit"));
    assert_eq!(prompt, Outcome::Noted);
    assert_eq!(session_of(&host, &prompted).as_deref(), Some("s-1"));
    std::fs::write(&transcript, "{}\n").unwrap();
    let start = hook(&host, &again, "claude", event("SessionStart"));
    assert_eq!(start, Outcome::Noted);
    assert_eq!(session_of(&host, &again).as_deref(), Some("s-1"));

    let shells: Vec<_> = client
        .list()
        .into_iter()
        .filter_map(|info| ProcessIdentity::of(info.pid))
        .collect();
    host.kill();
    let started = Instant::now();
    while shells.iter().any(ProcessIdentity::is_alive) {
        assert!(started.elapsed() < TIMEOUT, "a shell outlived its host");
        thread::sleep(Duration::from_millis(20));
    }
    host.restart();
    let resumable: Vec<_> = host.client().resumable();
    let ids: Vec<_> = resumable.into_iter().map(|one| one.id).collect();
    assert_eq!(ids, vec![prompted, again]);
    drop(host);
    let _ = std::fs::remove_dir_all(&scratch);
}

/// Grok ends its session with the same reason at a logout as at `/exit`, so
/// the record stays for the reboot to resume, until the terminal is closed
/// (LC-299b 1).
#[test]
fn groks_session_end_keeps_its_record_until_the_terminal_is_closed() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let start = json!({ "sessionId": "g-1", "cwd": "/w", "hookEventName": "session_start", "hook_event_name": "SessionStart" });
    assert_eq!(hook(&host, &id, "grok", start), Outcome::Noted);

    let end = json!({ "sessionId": "g-1", "hookEventName": "session_end", "hook_event_name": "SessionEnd", "reason": "shutdown" });
    assert_eq!(hook(&host, &id, "grok", end), Outcome::Ignored);
    assert_eq!(
        Records::open(&host.dir)
            .get(&id)
            .and_then(|record| record.session_id.clone()),
        Some("g-1".into())
    );

    client.send(Request::Close { id: id.clone() });
    assert!(matches!(client.recv(), (Message::Closed { .. }, _)));
    assert!(Records::open(&host.dir).get(&id).is_none());
}

/// Grok runs Claude Code's hooks beside its own, so each of its events comes
/// twice, in either order, with both agents' keys. Only its own hook's counts,
/// whether or not the host can name what is in front (LC-299b 3, 6).
#[test]
fn a_grok_event_through_claudes_hook_never_touches_a_record() {
    let host = Host::start();
    let mut client = host.client();
    let recorded = |id: &TerminalId| {
        Records::open(&host.dir)
            .get(id)
            .map(|record| (record.agent, record.session_id.clone(), record.status))
    };
    let mut wrong = Vec::new();
    for (front, runs) in [
        ("sleep 30", "sleep 30"),
        ("grok 30", "bash -c 'exec -a grok sleep 30'"),
    ] {
        for order in [["grok", "claude"], ["claude", "grok"]] {
            let id = client.create();
            let mut typing = host.client();
            typing.attach(&id);
            typing.type_line(&id, runs);
            listed_when(&host, &id, |info| info.command.as_deref() == Some(front));
            let mut status = None;
            // As Grok's hooks guide documents them, both names included.
            for (own, name, extra, after) in [
                ("session_start", "SessionStart", None, None),
                (
                    "user_prompt_submit",
                    "UserPromptSubmit",
                    None,
                    Some(AgentStatus::Working),
                ),
                (
                    "notification",
                    "Notification",
                    Some(("notificationType", "permission_prompt")),
                    Some(AgentStatus::NeedsYou),
                ),
                (
                    "post_tool_use",
                    "PostToolUse",
                    None,
                    Some(AgentStatus::Working),
                ),
                ("stop", "Stop", None, Some(AgentStatus::Done)),
                (
                    "session_end",
                    "SessionEnd",
                    Some(("reason", "shutdown")),
                    Some(AgentStatus::Done),
                ),
            ] {
                let mut event = json!({
                    "hookEventName": own, "hook_event_name": name,
                    "sessionId": "g-1", "session_id": "g-1", "cwd": "/w",
                });
                if let Some((key, value)) = extra {
                    event[key] = json!(value);
                }
                for agent in order {
                    let before = recorded(&id);
                    hook(&host, &id, agent, event.clone());
                    if agent == "grok" {
                        status = after;
                    }
                    let expected = if agent == "grok" {
                        Some((Agent::Grok, Some("g-1".to_owned()), status))
                    } else {
                        before
                    };
                    let found = recorded(&id);
                    if found != expected {
                        wrong.push(format!(
                            "{front}, {order:?}, {name} through {agent}: \
                             {found:?}, not {expected:?}"
                        ));
                    }
                }
            }
            close(&mut client, &id);
            assert_eq!(recorded(&id), None, "closing it retires the record");
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// Grok sends no `Stop` for an interrupted turn, so its `idle_prompt` ends one
/// still working. It comes a minute late, so it must not touch a session that
/// came after, or a prompt a background subagent has open (LC-299b 3).
#[test]
fn groks_idle_prompt_only_ends_its_own_sessions_working_turn() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let mut typing = host.client();
    typing.attach(&id);
    typing.type_line(&id, "sleep 30");
    listed_when(&host, &id, |info| {
        info.command.as_deref() == Some("sleep 30")
    });
    let send = |payload: serde_json::Value| {
        hook(&host, &id, "grok", payload);
        Records::open(&host.dir).get(&id).cloned().unwrap()
    };
    let start = |session: &str| {
        send(json!({
            "hookEventName": "session_start", "hook_event_name": "SessionStart",
            "sessionId": session, "cwd": "/w",
        }))
    };
    let submit = |session: &str| {
        send(json!({
            "hookEventName": "user_prompt_submit", "hook_event_name": "UserPromptSubmit",
            "sessionId": session, "cwd": "/w",
        }))
    };
    let stop = |session: &str| {
        send(json!({
            "hookEventName": "stop", "hook_event_name": "Stop",
            "sessionId": session, "cwd": "/w",
        }))
    };
    let notification = |session: &str, kind: &str| {
        json!({
            "hookEventName": "notification", "hook_event_name": "Notification",
            "sessionId": session, "cwd": "/w", "notificationType": kind,
        })
    };
    let idle = |session: &str| send(notification(session, "idle_prompt"));

    start("g-1");
    assert_eq!(submit("g-1").status, Some(AgentStatus::Working));
    assert_eq!(idle("g-1").status, Some(AgentStatus::Done), "interrupted");

    submit("g-1");
    let done = stop("g-1");
    assert_eq!(idle("g-1"), done, "already done");

    // A background subagent asks after the main turn ended.
    let mut asked = notification("child", "permission_prompt");
    asked["subagentType"] = json!("explore");
    let asked = send(asked);
    assert_eq!(asked.status, Some(AgentStatus::NeedsYou));
    assert_eq!(asked.session_id.as_deref(), Some("g-1"));
    assert_eq!(idle("g-1"), asked, "a subagent's prompt is open");

    // Another session starts within the minute.
    stop("g-1");
    start("g-2");
    let working = submit("g-2");
    assert_eq!(working.session_id.as_deref(), Some("g-2"));
    assert_eq!(idle("g-1"), working, "another session is working");

    // One that does not say its session is not taken for the current one.
    let mut unnamed = notification("", "idle_prompt");
    unnamed.as_object_mut().unwrap().remove("sessionId");
    let socket = host.socket.display().to_string();
    let outcome = hook::run(
        &["--agent".to_owned(), "grok".to_owned()],
        |name| match name {
            "LONGCLAW_TERMINAL_ID" => Some(id.0.clone()),
            "LONGCLAW_TERMINAL_SOCKET" => Some(socket.clone()),
            "GROK_SESSION_ID" => Some("g-2".to_owned()),
            _ => None,
        },
        || Some(unnamed.to_string().into_bytes()),
    );
    assert_eq!(outcome, Outcome::Ignored);
    assert_eq!(Records::open(&host.dir).get(&id), Some(&working));
}

#[test]
fn closing_a_terminal_or_a_new_shell_under_its_id_retires_its_record() {
    let host = Host::start();
    let mut client = host.client();
    let id = client.create();
    let stop = json!({ "session_id": "s-3", "hook_event_name": "Stop" });
    assert_eq!(hook(&host, &id, "codex", stop.clone()), Outcome::Noted);
    client.send(Request::Close { id: id.clone() });
    assert!(matches!(client.recv(), (Message::Closed { .. }, _)));
    assert!(Records::open(&host.dir).get(&id).is_none());

    // A record left under the id the next shell will get, as a host that
    // crashed leaves its terminals' records. The host reads the file when it
    // starts, so the record is planted between a crash and a restart.
    let mut host = host;
    host.kill();
    let number: u64 = id.0.trim_start_matches('t').parse().unwrap();
    let left = TerminalId(format!("t{}", number + 1));
    Records::open(&host.dir)
        .note(longclaw_terminal_host::records::Event {
            terminal: left.clone(),
            agent: Agent::Codex,
            event: AgentEvent::SessionStart,
            session_id: Some("old".into()),
            cwd: None,
            group: None,
            shell: None,
        })
        .unwrap();
    host.restart();
    let mut client = host.client();
    let fresh = client.create_above(None, None, Some(number));
    assert_eq!(fresh, left);
    assert!(
        Records::open(&host.dir).get(&fresh).is_none(),
        "a new shell has no agent yet"
    );
    assert_eq!(agent_of(&mut client, &fresh), None);
}

/// A folder of a test's own beside the host's, for a fake agent and the
/// folders a session runs in.
fn scratch(name: &str) -> PathBuf {
    static COUNT: AtomicUsize = AtomicUsize::new(0);
    let dir = std::env::temp_dir().join(format!(
        "lcts-{name}-{}-{}",
        std::process::id(),
        COUNT.fetch_add(1, Ordering::SeqCst)
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir.canonicalize().unwrap()
}

fn number(id: &TerminalId) -> u64 {
    id.0.trim_start_matches('t').parse().unwrap()
}

fn close(client: &mut Client, id: &TerminalId) {
    client.send(Request::Close { id: id.clone() });
    assert!(matches!(client.recv(), (Message::Closed { .. }, _)));
}

#[test]
fn a_lost_terminals_agent_is_resumed_in_its_session_folder_and_its_record_follows() {
    let scratch = scratch("resume");
    let shell = fake_agent(&scratch);
    let (project, session) = (scratch.join("project"), scratch.join("session"));
    std::fs::create_dir_all(&project).unwrap();
    std::fs::create_dir_all(&session).unwrap();
    let with_fake = |command: &mut Command| {
        command.arg("--shell").arg(&shell);
    };
    let mut host = Host::start_with(with_fake);
    let mut client = host.client();
    let id = client.create_with(Some(&project), None);
    client.agent_event(
        &id,
        Agent::Claude,
        AgentEvent::SessionStart,
        Some("s-1"),
        Some(&session),
    );
    let pid = client.list().into_iter().find(|t| t.id == id).unwrap().pid;
    let original = ProcessIdentity::of(pid).unwrap();

    // Never while the host holds it: the new shell is plain, and the record
    // stays with the shell it belongs to.
    let (beside, resumed) = client.replace(Some(&project), None, &id, true);
    assert_eq!(resumed, None);
    assert!(client.resumable().is_empty());
    assert!(Records::open(&host.dir).get(&id).is_some());
    close(&mut client, &beside);

    // The host crashes, and its shells go with it.
    host.kill();
    let started = Instant::now();
    while original.is_alive() {
        assert!(started.elapsed() < TIMEOUT, "the shell outlived its host");
        thread::sleep(Duration::from_millis(20));
    }
    host.restart_with(with_fake);
    let mut client = host.client();
    assert_eq!(
        client.resumable(),
        vec![Resumable {
            id: id.clone(),
            agent: Agent::Claude
        }]
    );

    let (fresh, resumed) = client.replace(Some(&project), Some(number(&id)), &id, true);
    assert_eq!(resumed, Some(Agent::Claude));
    // The agent starts by itself, so it may have spoken before anyone attached.
    let screen = screen_when(&host.socket, &fresh, "fake-claude heard nothing");
    let started_as = format!("fake-claude --resume s-1 in {}", session.display());
    assert!(screen.contains(&started_as), "{screen:?}");

    let records = Records::open(&host.dir);
    assert!(
        records.get(&id).is_none(),
        "the record left the old terminal"
    );
    let carried = records.get(&fresh).expect("and went to the new one");
    assert_eq!(carried.session_id.as_deref(), Some("s-1"));
    assert_eq!(carried.cwd.as_deref(), Some(session.as_path()));
    assert!(client.resumable().is_empty(), "the new shell holds it now");
    drop(host);
    let _ = std::fs::remove_dir_all(&scratch);
}

#[test]
fn a_resume_is_refused_for_a_live_shell_an_unfit_session_and_a_status_only_agent() {
    let scratch = scratch("refuse");
    let shell = fake_agent(&scratch);
    let mut host = Host::start_with(|command| {
        command.arg("--shell").arg(&shell);
    });
    host.kill();
    let plant = |terminal: &str, agent: Agent, session: &str, shell: Option<ProcessIdentity>| {
        Records::open(&host.dir)
            .note(longclaw_terminal_host::records::Event {
                terminal: TerminalId(terminal.into()),
                agent,
                event: AgentEvent::SessionStart,
                session_id: Some(session.into()),
                cwd: Some(scratch.clone()),
                group: None,
                shell,
            })
            .unwrap();
    };
    // A session id no agent would give: it must never reach a command line.
    plant("t1", Agent::Claude, "x'; touch pwned; '", None);
    // A shell still running: this process stands in for it.
    plant(
        "t2",
        Agent::Codex,
        "c-2",
        ProcessIdentity::of(std::process::id()),
    );
    plant("t3", Agent::Antigravity, "a-3", None);
    host.restart_with(|command| {
        command.arg("--shell").arg(&shell);
    });
    let mut client = host.client();
    assert!(client.resumable().is_empty());

    let (unfit, resumed) = client.replace(Some(&scratch), Some(3), &TerminalId("t1".into()), true);
    assert_eq!(resumed, None);
    let mut pane = host.client();
    pane.attach(&unfit);
    pane.type_line(&unfit, "echo typed-$((40+2))");
    let seen = pane.output_until("typed-42");
    assert!(
        !seen.contains("pwned"),
        "nothing was typed for it: {seen:?}"
    );
    assert!(!scratch.join("pwned").exists());

    let (beside, resumed) = client.replace(Some(&scratch), Some(4), &TerminalId("t2".into()), true);
    assert_eq!(resumed, None);
    let (status_only, resumed) =
        client.replace(Some(&scratch), Some(5), &TerminalId("t3".into()), true);
    assert_eq!(resumed, None);

    let records = Records::open(&host.dir);
    assert!(
        records.get(&TerminalId("t1".into())).is_none(),
        "a plain shell took its place"
    );
    assert!(records.get(&TerminalId("t3".into())).is_none());
    assert!(
        records.get(&TerminalId("t2".into())).is_some(),
        "kept while its shell may still be running it"
    );
    for id in [unfit, beside, status_only] {
        close(&mut client, &id);
    }
    drop(host);
    let _ = std::fs::remove_dir_all(&scratch);
}
