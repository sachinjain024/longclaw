//! What a terminal runs besides its shell, and stopping all of it (LC-291a
//! 3.6; ticket § Keyboard, ⌘W, and spec § Testing, the "running" rule).
//!
//! **The running rule.** A terminal is running something when any process
//! other than its shell has the shell's terminal as its controlling terminal:
//! a foreground job (`npm run dev`, an agent, vim) and a background job
//! (`sleep 300 &`) alike. An idle shell at its prompt is alone on its
//! terminal. ⌘W closes an idle terminal at once and warns about any other, so
//! "running" is decided here, once, rather than from the foreground group,
//! which would miss the background job.
//!
//! The processes are found by the PTY's device (`proc_listpids`,
//! `PROC_TTY_ONLY`), read from the PTY itself rather than from the shell: a
//! shell just forked has not yet made the PTY its terminal, and still has the
//! host's, which is never one to hang up. A process that left the
//! session (`setsid`, a daemon) is not on the terminal and is not counted: it
//! outlives the terminal whatever happens to it.
//!
//! **Stopping.** Closing a terminal hangs up every process of its session, the
//! shell included, as a terminal window closing does. Whatever the session
//! still holds after [`GRACE`] is killed: "Closing stops it" (copy deck
//! `close.body`) is a promise, and a job that ignores the hang-up does not get
//! to break it. Nor does one that starts a program after the hang-up (LC-339m):
//! [`finish`] kills what it finds then, and looks again until a look finds
//! nothing, rather than working through a list made at the close.
//!
//! **The session, not the terminal, is what is looked for.** The terminal is
//! revoked when its shell goes, and its jobs are no longer found on it, but
//! they keep the session they were started in, which is named by the shell's
//! pid (`getsid`). A process that left it with `setsid` is in a session of its
//! own, and is not found.
//!
//! **Nothing else is signalled.** macOS gives no new process the pid of a
//! session that still has a process in it, so a session is the shell's from
//! the close, when the shell was seen in it, until it is empty. Once it is, or
//! once another process has the shell's pid, it is not looked for again.
//! A process is asked for its session once more just before each signal, so a
//! pid recycled since the look is not signalled either.

use std::collections::HashSet;
use std::fs::File;
use std::mem;
use std::os::fd::AsRawFd;
use std::thread;
use std::time::{Duration, Instant};

use crate::process::ProcessIdentity;

/// How long a hung-up process has to go before it is killed.
pub const GRACE: Duration = Duration::from_secs(2);

/// How long the kill has to take before [`finish`] gives up.
const KILL_PATIENCE: Duration = Duration::from_secs(2);

/// How long [`not_empty`] looks for a session to turn out empty.
const ASK_PATIENCE: Duration = Duration::from_millis(500);

/// How long [`finish`] waits between two looks.
const LOOK_AGAIN: Duration = Duration::from_millis(20);

/// `libproc.h`'s `PROC_ALL_PIDS`: list every process.
const PROC_ALL_PIDS: u32 = 1;

/// `libproc.h`'s `PROC_TTY_ONLY`: list the processes on one terminal.
const PROC_TTY_ONLY: u32 = 3;

/// The device a process without a controlling terminal reports.
const NO_DEVICE: u32 = u32::MAX;

/// Whether the processes on a terminal, `on_terminal`, mean it is running
/// something: any besides its shell.
pub fn is_running(shell: u32, on_terminal: &[ProcessIdentity]) -> bool {
    on_terminal.iter().any(|process| process.pid != shell)
}

/// The device of the PTY whose master is `master`: its slave's, which is the
/// controlling terminal of every process on it.
pub fn device(master: &File) -> Option<u32> {
    // `<sys/ttycom.h>`: `_IOR('t', 83, char[128])`, the slave's path.
    const TIOCPTYGNAME: libc::c_ulong = 0x4080_7453;
    let mut name = [0 as libc::c_char; 128];
    // SAFETY: a valid descriptor and a 128-byte buffer, as the request asks.
    if unsafe { libc::ioctl(master.as_raw_fd(), TIOCPTYGNAME, name.as_mut_ptr()) } != 0 {
        return None;
    }
    // SAFETY: an all-zero stat is a valid value to be overwritten.
    let mut status: libc::stat = unsafe { mem::zeroed() };
    // SAFETY: the kernel NUL-terminates the name; the buffer is a stat.
    if unsafe { libc::stat(name.as_ptr(), &mut status) } != 0 {
        return None;
    }
    Some(status.st_rdev as u32)
}

/// Every process whose controlling terminal is `device`. Empty once the shell
/// has gone, since the terminal is revoked with it.
pub fn on_terminal(device: u32) -> Vec<ProcessIdentity> {
    pids(PROC_TTY_ONLY, device)
        .into_iter()
        .filter_map(ProcessIdentity::of)
        .collect()
}

/// The running rule, for the terminal on `device` whose shell is `shell`.
pub fn running(shell: u32, device: Option<u32>) -> bool {
    device.is_some_and(|device| is_running(shell, &on_terminal(device)))
}

/// Whether `shell` still leads the session of the terminal on `device`: it is
/// the process it was, or its pid is on the terminal. The second is for a
/// shell that became a program running as another user (`exec top`), which
/// gives no start time to know it by. Only this terminal's session can be on
/// its device, and the host holds the device, so a recycled pid is not on it.
/// Leading a session of its own would not be enough: so does the `login` of
/// each Terminal window, which runs as root and takes our signals.
pub fn leads(shell: ProcessIdentity, device: Option<u32>) -> bool {
    shell.is_alive()
        || device.is_some_and(|device| pids(PROC_TTY_ONLY, device).contains(&shell.pid))
}

/// Hang up every process of the session `shell` leads, `shell` included:
/// `SIGHUP`, then `SIGCONT`, so a stopped job (⌃Z) wakes to take it rather
/// than waiting for the kill. `shell` must lead it ([`leads`]).
pub fn hang_up(shell: ProcessIdentity) {
    for member in Sessions::of(&[shell]).look() {
        member.signal(libc::SIGHUP);
        member.signal(libc::SIGCONT);
    }
}

/// Wait up to `grace` for the session of each of `shells` to empty, then kill
/// whatever is in one until none is left. Answers whether all of them emptied:
/// another user's process (`sudo`) refuses the kill, and can hold one open.
///
/// Each shell, or a process of its session, must have been running just before
/// this is called: that is what makes the session with its pid its own.
pub fn finish(shells: &[ProcessIdentity], grace: Duration) -> bool {
    let mut sessions = Sessions::of(shells);
    sessions.wait(grace, |_| {})
        || sessions.wait(KILL_PATIENCE, |member| member.signal(libc::SIGKILL))
}

/// Which of `shells`' sessions, left by [`finish`], still have a process in
/// them. Nothing is signalled: nobody has followed them since, so one may be
/// another's by now, and a wrong answer is the most that can come of it.
pub fn not_empty(shells: &[ProcessIdentity]) -> Vec<ProcessIdentity> {
    let mut sessions = Sessions::of(shells);
    sessions.wait(ASK_PATIENCE, |_| {});
    sessions.open
}

/// A process found in a session. Not a [`ProcessIdentity`]: the kernel gives
/// no start time for one that runs as another user, as `top` does, though it
/// takes our signals. Being in the session is what makes it ours to stop.
#[derive(Debug, PartialEq, Eq)]
struct Member {
    pid: u32,
    session: u32,
}

impl Member {
    /// Send `signal`, only if the pid is still in the session.
    fn signal(&self, signal: libc::c_int) {
        if session_of(self.pid) == Some(self.session) {
            // SAFETY: kill takes no pointers.
            unsafe { libc::kill(self.pid as libc::pid_t, signal) };
        }
    }
}

/// The session process `pid` is in, or `None` when it has gone.
fn session_of(pid: u32) -> Option<u32> {
    // SAFETY: getsid takes no pointers.
    u32::try_from(unsafe { libc::getsid(pid as libc::pid_t) }).ok()
}

/// The sessions being ended, each by its shell, until it is empty.
struct Sessions {
    open: Vec<ProcessIdentity>,
    /// The pids the last look listed and then found no process for.
    going: HashSet<u32>,
}

impl Sessions {
    fn of(shells: &[ProcessIdentity]) -> Sessions {
        Sessions {
            open: shells.to_vec(),
            going: HashSet::new(),
        }
    }

    /// Look until every session is empty or `patience` has passed, giving
    /// `each` whatever a look finds. Answers whether all of them emptied.
    fn wait(&mut self, patience: Duration, each: impl Fn(&Member)) -> bool {
        let started = Instant::now();
        loop {
            self.look().iter().for_each(&each);
            if self.open.is_empty() {
                return true;
            }
            if started.elapsed() >= patience {
                return false;
            }
            thread::sleep(LOOK_AGAIN);
        }
    }

    /// Every process in an open session now. A session it finds empty is
    /// closed, once the look can tell: a process that was listed and had gone
    /// before it was asked for its session may have been in this one, and have
    /// started another that the list was too early for. A pid that had already
    /// gone at the last look is only a zombie, and starts nothing.
    fn look(&mut self) -> Vec<Member> {
        // Another process with the shell's pid: the session emptied, and its
        // name is free for someone else's.
        self.open
            .retain(|shell| ProcessIdentity::of(shell.pid).is_none_or(|now| now == *shell));
        let mut found = Vec::new();
        let mut going = HashSet::new();
        let listed = pids(PROC_ALL_PIDS, 0);
        for &pid in &listed {
            let Some(session) = session_of(pid) else {
                going.insert(pid);
                continue;
            };
            if self.open.iter().any(|shell| shell.pid == session) {
                found.push(Member { pid, session });
            }
        }
        // This process is always listed, so an empty list is a failed one.
        if !listed.is_empty() && going.is_subset(&self.going) {
            self.open
                .retain(|shell| found.iter().any(|member| member.session == shell.pid));
        }
        self.going = going;
        found
    }
}

/// The controlling terminal of process `pid`, as a device number. Tests ask
/// it of a shell that has long since made its PTY its terminal.
pub fn terminal_of(pid: u32) -> Option<u32> {
    // SAFETY: an all-zero proc_bsdinfo is a valid value to be overwritten.
    let mut info: libc::proc_bsdinfo = unsafe { mem::zeroed() };
    let size = mem::size_of::<libc::proc_bsdinfo>() as libc::c_int;
    // SAFETY: the buffer is a proc_bsdinfo of the size given.
    let written = unsafe {
        libc::proc_pidinfo(
            pid as libc::c_int,
            libc::PROC_PIDTBSDINFO,
            0,
            &mut info as *mut _ as *mut libc::c_void,
            size,
        )
    };
    (written == size && info.e_tdev != NO_DEVICE && info.e_tdev != 0).then_some(info.e_tdev)
}

/// The pids `proc_listpids` lists for `kind` and its argument `of`.
fn pids(kind: u32, of: u32) -> Vec<u32> {
    let width = mem::size_of::<libc::pid_t>();
    // SAFETY: a null buffer asks for the size only.
    let needed = unsafe { libc::proc_listpids(kind, of, std::ptr::null_mut(), 0) };
    if needed <= 0 {
        return Vec::new();
    }
    // Room for a few more, started between the two calls.
    let mut pids = vec![0 as libc::pid_t; needed as usize / width + 16];
    loop {
        let size = (pids.len() * width) as libc::c_int;
        // SAFETY: the buffer holds `size` bytes, and the call writes at most that.
        let written = unsafe { libc::proc_listpids(kind, of, pids.as_mut_ptr().cast(), size) };
        if written <= 0 {
            return Vec::new();
        }
        if written < size {
            pids.truncate(written as usize / width);
            break;
        }
        // Full, so it may have left some out.
        pids = vec![0; pids.len() * 2];
    }
    pids.into_iter()
        .filter(|&pid| pid > 0)
        .map(|pid| pid as u32)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::process::{CommandExt, ExitStatusExt};
    use std::process::Command;

    fn identity(pid: u32) -> ProcessIdentity {
        ProcessIdentity { pid, start_time: 1 }
    }

    #[test]
    fn a_shell_alone_on_its_terminal_is_idle() {
        assert!(!is_running(7, &[identity(7)]));
        assert!(!is_running(7, &[]));
    }

    #[test]
    fn any_other_process_on_the_terminal_is_running() {
        // A foreground job and a background job look the same from here.
        assert!(is_running(7, &[identity(7), identity(8)]));
        assert!(is_running(7, &[identity(8)]));
    }

    #[test]
    fn a_pid_that_is_not_running_has_no_terminal() {
        assert_eq!(terminal_of(u32::MAX >> 1), None);
        assert!(!running(u32::MAX >> 1, None));
    }

    /// A new PTY: its master and its slave.
    fn pty() -> (File, File) {
        let (mut master, mut slave) = (-1, -1);
        // SAFETY: openpty fills two descriptors; the rest may be null.
        let opened = unsafe {
            libc::openpty(
                &mut master,
                &mut slave,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        assert_eq!(opened, 0);
        // SAFETY: both descriptors are ours from here.
        unsafe {
            use std::os::fd::FromRawFd;
            (File::from_raw_fd(master), File::from_raw_fd(slave))
        }
    }

    #[test]
    fn a_new_ptys_device_has_nothing_on_it_yet() {
        let (master, _slave) = pty();
        let device = device(&master).expect("a PTY has a device");
        // Open, but nobody's controlling terminal.
        assert!(on_terminal(device).is_empty());
        assert!(!running(1, Some(device)));
    }

    /// Everything in the session `shell` leads.
    fn in_session(shell: ProcessIdentity) -> Vec<Member> {
        Sessions::of(&[shell]).look()
    }

    /// `script` under `/bin/sh`, leading a session of its own as a shell on a
    /// terminal does, once it has made the file it is given as `$0`. Reaped as
    /// it goes. Whatever its session still holds is killed in the end.
    struct Leader {
        process: ProcessIdentity,
        reaper: Option<thread::JoinHandle<std::process::ExitStatus>>,
        _folder: tempfile::TempDir,
    }

    impl Leader {
        fn start(script: &str) -> Leader {
            let folder = tempfile::tempdir().unwrap();
            let ready = folder.path().join("ready");
            let mut command = Command::new("/bin/sh");
            command.args(["-c", script]).arg(&ready);
            crate::process::ready_to_fork();
            // SAFETY: setsid is async-signal-safe.
            unsafe {
                command.pre_exec(|| match libc::setsid() {
                    -1 => Err(std::io::Error::last_os_error()),
                    _ => Ok(()),
                });
            }
            let mut child = command.spawn().unwrap();
            let process = ProcessIdentity::of(child.id()).unwrap();
            let reaper = thread::spawn(move || child.wait().unwrap());
            let leader = Leader {
                process,
                reaper: Some(reaper),
                _folder: folder,
            };
            let started = Instant::now();
            while !ready.exists() {
                assert!(started.elapsed() < Duration::from_secs(10), "never ready");
                thread::sleep(Duration::from_millis(20));
            }
            leader
        }

        fn signal(&mut self) -> Option<i32> {
            self.reaper.take().unwrap().join().unwrap().signal()
        }
    }

    impl Drop for Leader {
        fn drop(&mut self) {
            finish(&[self.process], Duration::ZERO);
        }
    }

    #[test]
    fn a_process_that_ignores_the_hang_up_is_killed_after_the_grace() {
        // An ignored signal stays ignored across exec. The file says the trap
        // is set, so the hang-up never arrives before it.
        let mut leader = Leader::start("trap '' HUP; : > \"$0\"; exec /bin/sleep 7766");
        hang_up(leader.process);
        let started = Instant::now();
        assert!(finish(&[leader.process], Duration::from_millis(300)));
        assert!(
            started.elapsed() >= Duration::from_millis(300),
            "it took the hang-up"
        );
        assert_eq!(leader.signal(), Some(libc::SIGKILL));
    }

    #[test]
    fn a_process_that_takes_the_hang_up_is_not_waited_on() {
        let mut leader = Leader::start(": > \"$0\"; exec /bin/sleep 7766");
        hang_up(leader.process);
        assert_eq!(leader.signal(), Some(libc::SIGHUP));
        let started = Instant::now();
        assert!(finish(&[leader.process], Duration::from_secs(5)));
        assert!(started.elapsed() < Duration::from_secs(1));
    }

    /// A job that never stops starting programs is outrun (LC-339m): one
    /// started between a look and its kill is found by the next look.
    #[test]
    fn a_job_that_keeps_starting_programs_is_stopped_with_all_of_them() {
        let leader = Leader::start(
            "trap '' HUP; : > \"$0\"; while :; do /bin/sleep 7766 & /bin/sleep 0.01; done",
        );
        hang_up(leader.process);
        assert!(finish(&[leader.process], Duration::from_millis(300)));
        assert_eq!(in_session(leader.process), []);
        thread::sleep(Duration::from_millis(200));
        assert_eq!(in_session(leader.process), [], "one was missed");
    }

    /// `top` is setuid: it runs as root, and still takes our signals.
    #[test]
    fn a_setuid_program_is_found_and_stopped() {
        let leader =
            Leader::start("trap '' HUP; /usr/bin/top -l 60 -s 1 > /dev/null & : > \"$0\"; wait");
        let started = Instant::now();
        // Known by having no identity, which `/bin/sh` and its fork have.
        while in_session(leader.process)
            .iter()
            .all(|member| ProcessIdentity::of(member.pid).is_some())
        {
            assert!(started.elapsed() < Duration::from_secs(10), "no top");
            thread::sleep(Duration::from_millis(20));
        }
        hang_up(leader.process);
        assert!(finish(&[leader.process], Duration::from_millis(100)));
        assert_eq!(in_session(leader.process), []);
    }

    /// What makes a Stop answer an error: a session that does not empty.
    #[test]
    fn a_session_that_does_not_empty_in_time_is_told() {
        let leader = Leader::start(": > \"$0\"; exec /bin/sleep 7766");
        let mut sessions = Sessions::of(&[leader.process]);
        assert!(!sessions.wait(Duration::from_millis(50), |_| {}));
        assert!(leader.process.is_alive());
    }

    /// The shell's pid now names a program running as root, on no terminal of
    /// ours: it leads a session, and is not the shell.
    #[test]
    fn a_root_program_with_the_shells_pid_is_not_the_shell() {
        let leader = Leader::start(": > \"$0\"; exec /usr/bin/top -l 60 -s 1 > /dev/null");
        let started = Instant::now();
        while ProcessIdentity::of(leader.process.pid).is_some() {
            assert!(started.elapsed() < Duration::from_secs(10), "no top");
            thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(session_of(leader.process.pid), Some(leader.process.pid));
        let (master, _slave) = pty();
        let device = device(&master);
        assert!(device.is_some());
        assert!(!leads(leader.process, device));
        assert!(!leads(leader.process, None));
    }

    /// The shell's pid now names another process, leading a session of its
    /// own: that session is not the terminal's, and nothing in it is touched.
    #[test]
    fn a_session_that_took_over_the_shells_pid_is_left_alone() {
        let leader = Leader::start("/bin/sleep 7766 & : > \"$0\"; wait");
        let gone = ProcessIdentity {
            pid: leader.process.pid,
            start_time: leader.process.start_time - 1,
        };
        assert_eq!(in_session(gone), []);
        assert!(finish(&[gone], Duration::ZERO));
        assert!(leader.process.is_alive());
        assert!(in_session(leader.process).len() > 1);
    }
}
