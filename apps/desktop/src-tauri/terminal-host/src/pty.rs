//! Starting a shell on a new PTY (LC-291a, spec § The shell and its environment).
//!
//! The host opens the PTY itself rather than through `alacritty_terminal`'s
//! `tty` module, which picks the shell from `$SHELL` before the user database,
//! sets its own environment, and ties the shell to a `std::process::Child`
//! that a handover (checklist 2.3) could not carry to another host. Here the
//! host keeps the master as a plain file descriptor and the shell as a pid.

use std::ffi::{CStr, OsStr, OsString};
use std::fs::File;
use std::io;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

/// What to start and where.
pub struct Spawn {
    /// The program, or `None` for the account's login shell.
    pub program: Option<PathBuf>,
    pub cwd: Option<PathBuf>,
    pub cols: u16,
    pub rows: u16,
    pub env: Vec<(OsString, OsString)>,
}

/// A started shell: the PTY's master side and the process on its other side.
pub struct Shell {
    pub master: File,
    pub child: Child,
}

/// The account's login shell from the user database, not `$SHELL`: the host
/// runs under launchd, whose environment is not the user's.
pub fn login_shell() -> PathBuf {
    user_record()
        .map(|(shell, _)| shell)
        .filter(|shell| shell.is_absolute())
        .unwrap_or_else(|| PathBuf::from("/bin/zsh"))
}

/// The account's home folder from the user database.
pub fn home() -> Option<PathBuf> {
    user_record().map(|(_, home)| home)
}

fn user_record() -> Option<(PathBuf, PathBuf)> {
    let mut record: libc::passwd = unsafe { std::mem::zeroed() };
    let mut buffer = vec![0 as libc::c_char; 16 * 1024];
    let mut found: *mut libc::passwd = std::ptr::null_mut();
    // SAFETY: every pointer is valid for the call, and the strings `record`
    // points at live in `buffer`, which outlives the reads below.
    let status = unsafe {
        libc::getpwuid_r(
            libc::getuid(),
            &mut record,
            buffer.as_mut_ptr(),
            buffer.len(),
            &mut found,
        )
    };
    if status != 0 || found.is_null() || record.pw_shell.is_null() || record.pw_dir.is_null() {
        return None;
    }
    let path = |pointer: *const libc::c_char| {
        // SAFETY: non-null and NUL-terminated, from the record above.
        PathBuf::from(OsStr::from_bytes(
            unsafe { CStr::from_ptr(pointer) }.to_bytes(),
        ))
    };
    Some((path(record.pw_shell), path(record.pw_dir)))
}

/// Open a PTY of the given size and start `spawn.program` on it as a login
/// shell: its own session, the PTY as its controlling terminal, and `-` before
/// its name so the shell reads the user's profile.
pub fn spawn(spawn: Spawn) -> io::Result<Shell> {
    let size = libc::winsize {
        ws_row: spawn.rows,
        ws_col: spawn.cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    let (mut master, mut slave) = (-1, -1);
    // SAFETY: openpty writes two descriptors it opened into the two ints.
    let status = unsafe {
        libc::openpty(
            &mut master,
            &mut slave,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &size as *const _ as *mut _,
        )
    };
    if status != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: both descriptors were just opened and are owned here alone.
    let (master, slave) = unsafe { (OwnedFd::from_raw_fd(master), OwnedFd::from_raw_fd(slave)) };
    set_cloexec(&master)?;

    let program = spawn.program.unwrap_or_else(login_shell);
    let name = program
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "sh".into());
    let mut command = Command::new(&program);
    command
        .arg0(format!("-{name}"))
        .stdin(Stdio::from(slave.try_clone()?))
        .stdout(Stdio::from(slave.try_clone()?))
        .stderr(Stdio::from(slave))
        .envs(spawn.env);
    let cwd = spawn.cwd.filter(|cwd| cwd.is_dir()).or_else(home);
    if let Some(cwd) = cwd.as_deref().filter(|cwd| Path::is_dir(cwd)) {
        command.current_dir(cwd);
    }
    // SAFETY: only async-signal-safe calls between fork and exec.
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() == -1 {
                return Err(io::Error::last_os_error());
            }
            // stdin is the PTY's slave side by now.
            if libc::ioctl(0, libc::TIOCSCTTY as _, 0) == -1 {
                return Err(io::Error::last_os_error());
            }
            for signal in [
                libc::SIGCHLD,
                libc::SIGHUP,
                libc::SIGINT,
                libc::SIGQUIT,
                libc::SIGTERM,
                libc::SIGALRM,
                libc::SIGPIPE,
            ] {
                libc::signal(signal, libc::SIG_DFL);
            }
            Ok(())
        });
    }
    let child = command.spawn()?;
    Ok(Shell {
        master: File::from(master),
        child,
    })
}

/// Tell the PTY its new size; the kernel signals the foreground job.
pub fn resize(master: &File, cols: u16, rows: u16) -> io::Result<()> {
    let size = libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    // SAFETY: a valid descriptor and a valid winsize.
    if unsafe { libc::ioctl(master.as_raw_fd(), libc::TIOCSWINSZ, &size) } == -1 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

fn set_cloexec(fd: &OwnedFd) -> io::Result<()> {
    // SAFETY: a valid descriptor; F_SETFD takes an int.
    if unsafe { libc::fcntl(fd.as_raw_fd(), libc::F_SETFD, libc::FD_CLOEXEC) } == -1 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}
