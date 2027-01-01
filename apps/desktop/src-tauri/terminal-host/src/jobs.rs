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
//! **Stopping.** Closing a terminal hangs up every process on it, the shell
//! included, as a terminal window closing does. A process still there after
//! [`GRACE`] is killed: "Closing stops it" (copy deck `close.body`) is a
//! promise, and a job that ignores the hang-up does not get to break it. Each
//! process is held by its pid and start time, so a pid recycled in the
//! meantime is never signalled.

use std::fs::File;
use std::mem;
use std::os::fd::AsRawFd;
use std::thread;
use std::time::{Duration, Instant};

use crate::process::ProcessIdentity;

/// How long a hung-up process has to go before it is killed.
pub const GRACE: Duration = Duration::from_secs(2);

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

/// Every process whose controlling terminal is `device`: what closing the
/// terminal stops. Empty once the shell has gone, since the terminal is
/// revoked with it.
pub fn on_terminal(device: u32) -> Vec<ProcessIdentity> {
    on_device(device)
        .into_iter()
        .filter_map(ProcessIdentity::of)
        .collect()
}

/// The running rule, for the terminal on `device` whose shell is `shell`.
pub fn running(shell: u32, device: Option<u32>) -> bool {
    device.is_some_and(|device| is_running(shell, &on_terminal(device)))
}

/// Hang up each process: `SIGHUP`, then `SIGCONT`, so a stopped job (⌃Z)
/// wakes to take it rather than waiting for the kill.
pub fn hang_up(processes: &[ProcessIdentity]) {
    for process in processes {
        let _ = process.signal(libc::SIGHUP);
        let _ = process.signal(libc::SIGCONT);
    }
}

/// Wait up to `grace` for every process to go, then kill whichever has not.
/// Answers whether all of them have gone.
pub fn finish(processes: &[ProcessIdentity], grace: Duration) -> bool {
    let started = Instant::now();
    while processes.iter().any(ProcessIdentity::is_alive) && started.elapsed() < grace {
        thread::sleep(Duration::from_millis(20));
    }
    for process in processes {
        let _ = process.signal(libc::SIGKILL);
    }
    let killed = Instant::now();
    while processes.iter().any(ProcessIdentity::is_alive) {
        if killed.elapsed() > Duration::from_secs(2) {
            return false;
        }
        thread::sleep(Duration::from_millis(20));
    }
    true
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

/// The pids of every process whose controlling terminal is `device`.
fn on_device(device: u32) -> Vec<u32> {
    // SAFETY: a null buffer asks for the size only.
    let needed = unsafe { libc::proc_listpids(PROC_TTY_ONLY, device, std::ptr::null_mut(), 0) };
    if needed <= 0 {
        return Vec::new();
    }
    // Room for a few more, started between the two calls.
    let mut pids = vec![0 as libc::pid_t; needed as usize / mem::size_of::<libc::pid_t>() + 16];
    let size = (pids.len() * mem::size_of::<libc::pid_t>()) as libc::c_int;
    // SAFETY: the buffer holds `size` bytes, and the call writes at most that.
    let written =
        unsafe { libc::proc_listpids(PROC_TTY_ONLY, device, pids.as_mut_ptr().cast(), size) };
    if written <= 0 {
        return Vec::new();
    }
    pids.truncate(written as usize / mem::size_of::<libc::pid_t>());
    pids.into_iter()
        .filter(|&pid| pid > 0)
        .map(|pid| pid as u32)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::process::ExitStatusExt;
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

    #[test]
    fn a_new_ptys_device_has_nothing_on_it_yet() {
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
        let (master, _slave) = unsafe {
            use std::os::fd::FromRawFd;
            (File::from_raw_fd(master), File::from_raw_fd(slave))
        };
        let device = device(&master).expect("a PTY has a device");
        // Open, but nobody's controlling terminal.
        assert!(on_terminal(device).is_empty());
        assert!(!running(1, Some(device)));
    }

    #[test]
    fn a_process_that_ignores_the_hang_up_is_killed_after_the_grace() {
        let folder = tempfile::tempdir().unwrap();
        let trapped = folder.path().join("trapped");
        // An ignored signal stays ignored across exec. The file says the trap
        // is set, so the hang-up never arrives before it.
        let mut child = Command::new("/bin/sh")
            .args(["-c", "trap '' HUP; : > \"$0\"; exec /bin/sleep 30"])
            .arg(&trapped)
            .spawn()
            .unwrap();
        let process = ProcessIdentity::of(child.id()).unwrap();
        // Reaped as it goes, as a shell's jobs are by their parent.
        let reaper = thread::spawn(move || child.wait().unwrap());
        let started = Instant::now();
        while !trapped.exists() {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "the trap was never set"
            );
            thread::sleep(Duration::from_millis(20));
        }
        hang_up(&[process]);
        let started = Instant::now();
        assert!(finish(&[process], Duration::from_millis(300)));
        assert!(
            started.elapsed() >= Duration::from_millis(300),
            "it took the hang-up"
        );
        assert!(reaper.join().unwrap().signal() == Some(libc::SIGKILL));
    }

    #[test]
    fn a_process_that_takes_the_hang_up_is_not_waited_on() {
        let mut child = Command::new("/bin/sleep").arg("30").spawn().unwrap();
        let process = ProcessIdentity::of(child.id()).unwrap();
        hang_up(&[process]);
        assert_eq!(child.wait().unwrap().signal(), Some(libc::SIGHUP));
        let started = Instant::now();
        assert!(finish(&[process], Duration::from_secs(5)));
        assert!(started.elapsed() < Duration::from_secs(1));
    }
}
