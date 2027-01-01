//! A process named by its pid and its start time (LC-291a, spec § The host).
//!
//! A pid alone is not a process: once a shell exits, its pid can be given to
//! anything else. A handover carries each shell as a pid and the time it
//! started, and the host checks both before it treats a pid as its shell or
//! sends it a signal, so a recycled pid is never adopted and never killed.

use std::io;
use std::mem;

use serde::{Deserialize, Serialize};

/// A process, as a pid and the microsecond it started.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessIdentity {
    pub pid: u32,
    pub start_time: u64,
}

impl ProcessIdentity {
    /// The identity of the process with this pid now, or `None` when there
    /// is none.
    pub fn of(pid: u32) -> Option<ProcessIdentity> {
        start_time(pid).map(|start_time| ProcessIdentity { pid, start_time })
    }

    /// Whether this process is still running: its pid is taken by a process
    /// that started when it did.
    pub fn is_alive(&self) -> bool {
        start_time(self.pid) == Some(self.start_time)
    }

    /// Send `signal`, only if the pid is still this process. A pid that has
    /// gone, or now names a process that started at another time, is refused
    /// with `ESRCH` and nothing is signalled.
    pub fn signal(&self, signal: libc::c_int) -> io::Result<()> {
        if !self.is_alive() {
            return Err(io::Error::from_raw_os_error(libc::ESRCH));
        }
        // SAFETY: kill takes no pointers.
        if unsafe { libc::kill(self.pid as libc::pid_t, signal) } == 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }
}

/// When the process with this pid started, in microseconds since the epoch.
fn start_time(pid: u32) -> Option<u64> {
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
    (written == size).then(|| info.pbi_start_tvsec * 1_000_000 + info.pbi_start_tvusec)
}

/// For a test about to start a program with `pre_exec`, which forks. After a
/// fork macOS sets up its notification library in the child, and if another
/// thread was setting it up in the parent at that moment the child dies there
/// of `SIGTRAP`, before its program runs (LC-339m). Tests start their first
/// programs at the same moment, on a thread each; this sets it up beforehand.
#[cfg(test)]
pub fn ready_to_fork() {
    extern "C" {
        // `<notify.h>`, in libSystem. Asking about any token sets it up, and
        // waits for a thread that is doing so.
        fn notify_is_valid_token(token: libc::c_int) -> bool;
    }
    // SAFETY: takes no pointers, and any token may be asked about.
    unsafe { notify_is_valid_token(0) };
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use std::time::{Duration, Instant};

    fn wait_until_gone(identity: &ProcessIdentity) {
        let started = Instant::now();
        while identity.is_alive() {
            assert!(started.elapsed() < Duration::from_secs(5), "never went");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn a_running_process_has_an_identity_and_a_gone_one_does_not() {
        let mut child = Command::new("/bin/sleep").arg("30").spawn().unwrap();
        let identity = ProcessIdentity::of(child.id()).unwrap();
        assert!(identity.is_alive());
        assert!(identity.start_time > 0);
        child.kill().unwrap();
        child.wait().unwrap();
        assert!(!identity.is_alive());
        assert_eq!(ProcessIdentity::of(child.id()), None);
    }

    #[test]
    fn a_pid_that_started_at_another_time_is_never_signalled() {
        let mut child = Command::new("/bin/sleep").arg("30").spawn().unwrap();
        let real = ProcessIdentity::of(child.id()).unwrap();
        let recycled = ProcessIdentity {
            pid: real.pid,
            start_time: real.start_time - 1,
        };
        let error = recycled.signal(libc::SIGTERM).unwrap_err();
        assert_eq!(error.raw_os_error(), Some(libc::ESRCH));
        assert!(real.is_alive(), "the process was not touched");
        real.signal(libc::SIGTERM).unwrap();
        child.wait().unwrap();
        wait_until_gone(&real);
    }

    #[test]
    fn this_process_has_a_stable_identity() {
        let me = ProcessIdentity::of(std::process::id()).unwrap();
        assert_eq!(ProcessIdentity::of(std::process::id()), Some(me));
    }
}
