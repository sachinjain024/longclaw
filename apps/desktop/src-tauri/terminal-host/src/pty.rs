//! Starting a shell on a new PTY (LC-291a, spec § The shell and its environment).
//!
//! The host opens the PTY itself rather than through `alacritty_terminal`'s
//! `tty` module, which picks the shell from `$SHELL` before the user database
//! and sets its own environment. The master is a plain file descriptor, which
//! is what a handover (checklist 2.3) sends to another host. The shell is still
//! a `std::process::Child` here; 2.3 replaces that with a pid and its start
//! time, because an adopted shell is not this process's child.

use std::ffi::{c_char, c_void, CStr, OsStr, OsString};
use std::fs::File;
use std::io;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

use crate::protocol::Size;

/// What to start and where.
pub struct Spawn {
    /// The program, or `None` for the account's login shell.
    pub program: Option<PathBuf>,
    /// The working folder. The home folder only when `None`.
    pub cwd: Option<PathBuf>,
    pub cli_dir: Option<PathBuf>,
    pub size: Size,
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
    // SAFETY: an all-zero passwd is a valid value for getpwuid_r to fill.
    let mut record: libc::passwd = unsafe { std::mem::zeroed() };
    let mut buffer = vec![0 as c_char; 16 * 1024];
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
    let path = |pointer: *const c_char| {
        // SAFETY: non-null and NUL-terminated, from the record above.
        PathBuf::from(OsStr::from_bytes(
            unsafe { CStr::from_ptr(pointer) }.to_bytes(),
        ))
    };
    Some((path(record.pw_shell), path(record.pw_dir)))
}

/// `LANG` for a shell: the macOS locale as a UTF-8 locale this machine has,
/// or `en_US.UTF-8`. Read from the system rather than the host's environment,
/// which under launchd has no `LANG` at all.
pub fn lang() -> String {
    lang_for(current_locale().as_deref(), |name| {
        Path::new("/usr/share/locale").join(name).is_dir()
    })
}

/// The decision in [`lang`], over a locale identifier such as `en_GB` or
/// `en_US@rg=gbzzzz` and a test for whether a locale is installed.
fn lang_for(identifier: Option<&str>, installed: impl Fn(&str) -> bool) -> String {
    identifier
        .map(|id| id.split('@').next().unwrap_or(id))
        .map(|id| format!("{id}.UTF-8"))
        .filter(|candidate| installed(candidate))
        .unwrap_or_else(|| "en_US.UTF-8".to_owned())
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFLocaleCopyCurrent() -> *const c_void;
    fn CFLocaleGetIdentifier(locale: *const c_void) -> *const c_void;
    fn CFStringGetCString(
        string: *const c_void,
        buffer: *mut c_char,
        size: isize,
        encoding: u32,
    ) -> u8;
    fn CFRelease(object: *const c_void);
}

/// The user's locale identifier, from Core Foundation.
fn current_locale() -> Option<String> {
    const UTF8: u32 = 0x0800_0100;
    let mut buffer = [0 as c_char; 128];
    // SAFETY: CFLocaleCopyCurrent returns an owned locale, released below;
    // the identifier is borrowed from it and read before the release.
    unsafe {
        let locale = CFLocaleCopyCurrent();
        if locale.is_null() {
            return None;
        }
        let identifier = CFLocaleGetIdentifier(locale);
        let copied = !identifier.is_null()
            && CFStringGetCString(identifier, buffer.as_mut_ptr(), buffer.len() as isize, UTF8)
                != 0;
        CFRelease(locale);
        copied.then(|| {
            CStr::from_ptr(buffer.as_ptr())
                .to_string_lossy()
                .into_owned()
        })
    }
}

fn winsize(size: Size) -> libc::winsize {
    libc::winsize {
        ws_row: size.rows,
        ws_col: size.cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    }
}

/// Open a PTY of the given size and start `spawn.program` on it as a login
/// shell: its own session, the PTY as its controlling terminal, and `-` before
/// its name so the shell reads the user's profile.
pub fn spawn(spawn: Spawn) -> io::Result<Shell> {
    let size = winsize(spawn.size);
    let (mut master, mut slave) = (-1, -1);
    // SAFETY: openpty writes two descriptors it opened into the two ints, and
    // only reads the winsize.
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
    if let Some(dir) = spawn.cli_dir {
        // Keep installed copies ahead of the bundle, even under launchd.
        let path =
            std::env::var_os("PATH").unwrap_or_else(|| "/usr/bin:/bin:/usr/sbin:/sbin".into());
        // A colon in a folder name cannot be represented in PATH. In that
        // case leave the inherited path alone and still open the shell.
        if let Ok(path) = std::env::join_paths(std::env::split_paths(&path).chain([dir])) {
            command.env("PATH", path);
        }
    }
    command
        .arg0(format!("-{name}"))
        .stdin(Stdio::from(slave.try_clone()?))
        .stdout(Stdio::from(slave.try_clone()?))
        .stderr(Stdio::from(slave))
        .env_remove("LONGCLAW_TICKET")
        .env_remove("LONGCLAW_PROJECT_ROOT")
        .envs(spawn.env);
    if let Some(cwd) = spawn.cwd.or_else(home) {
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
pub fn resize(master: &File, size: Size) -> io::Result<()> {
    let size = winsize(size);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lang_is_the_locale_as_utf8_when_this_machine_has_it() {
        let installed = |name: &str| name == "en_GB.UTF-8";
        assert_eq!(lang_for(Some("en_GB"), installed), "en_GB.UTF-8");
        // A region override after `@` is not part of a POSIX locale name.
        assert_eq!(lang_for(Some("en_GB@rg=gbzzzz"), installed), "en_GB.UTF-8");
    }

    #[test]
    fn lang_falls_back_to_us_english() {
        let installed = |_: &str| false;
        assert_eq!(lang_for(Some("zh-Hans_CN"), installed), "en_US.UTF-8");
        assert_eq!(lang_for(None, installed), "en_US.UTF-8");
    }

    #[test]
    fn the_machines_lang_is_an_installed_utf8_locale() {
        let lang = lang();
        assert!(lang.ends_with(".UTF-8"), "{lang}");
        assert!(Path::new("/usr/share/locale").join(&lang).is_dir() || lang == "en_US.UTF-8");
    }
}
