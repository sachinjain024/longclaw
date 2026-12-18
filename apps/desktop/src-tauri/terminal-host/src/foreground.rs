//! What a terminal is running now (LC-291a 3.3; spec § The host, "reports the
//! foreground process, its working folder and title").
//!
//! A terminal's automatic name is `{command}` (copy deck `term.name.auto`):
//! the command line of the process in the PTY's foreground, which is the
//! shell itself while it waits at a prompt; its folder is reported too, and
//! names a terminal only when there is no command. Nothing is
//! injected into the user's shell rc files to learn either (spec § Shell and
//! environment): the foreground process group comes from the PTY, its folder
//! from `proc_pidinfo` and its command line from the kernel's copy of its
//! arguments, which is also where a program's own title lands — `npm run dev`
//! reads as that, not as `node /opt/…/npm-cli.js run dev`.

use std::ffi::CStr;
use std::fs::File;
use std::mem;
use std::os::fd::AsRawFd;
use std::path::PathBuf;

/// The longest command line a name carries. The row shortens it anyway; this
/// keeps a pasted one-liner from riding along on every `list`.
const COMMAND_CHARS: usize = 200;

/// The foreground process of a terminal: where it is and what it is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Foreground {
    pub cwd: Option<PathBuf>,
    pub command: Option<String>,
}

/// The foreground process group of the PTY whose master is `master`, or
/// `None` once the terminal has none (its shell has gone).
pub fn group(master: &File) -> Option<libc::pid_t> {
    // SAFETY: a valid descriptor; tcgetpgrp takes no pointers.
    let group = unsafe { libc::tcgetpgrp(master.as_raw_fd()) };
    (group > 0).then_some(group)
}

/// What the foreground process `group` is: where it is and what it runs.
pub fn of(group: libc::pid_t) -> Foreground {
    // A process group is named for its leader, which is the process the shell
    // started for the job (or the shell itself, at its prompt).
    Foreground {
        cwd: cwd(group),
        command: arguments(group).and_then(|args| command_line(&args)),
    }
}

/// The working folder of process `pid`.
fn cwd(pid: libc::pid_t) -> Option<PathBuf> {
    // SAFETY: an all-zero proc_vnodepathinfo is a valid value to overwrite.
    let mut info: libc::proc_vnodepathinfo = unsafe { mem::zeroed() };
    let size = mem::size_of::<libc::proc_vnodepathinfo>() as libc::c_int;
    // SAFETY: the buffer is a proc_vnodepathinfo of the size given.
    let written = unsafe {
        libc::proc_pidinfo(
            pid,
            libc::PROC_PIDVNODEPATHINFO,
            0,
            &mut info as *mut _ as *mut libc::c_void,
            size,
        )
    };
    if written != size {
        return None;
    }
    // SAFETY: the kernel NUL-terminates the path within its buffer.
    let path = unsafe { CStr::from_ptr(info.pvi_cdir.vip_path.as_ptr().cast()) };
    let path = path.to_str().ok()?;
    (!path.is_empty()).then(|| PathBuf::from(path))
}

/// Process `pid`'s arguments, as the kernel holds them (`KERN_PROCARGS2`).
fn arguments(pid: libc::pid_t) -> Option<Vec<String>> {
    let mut mib = [libc::CTL_KERN, libc::KERN_PROCARGS2, pid];
    let mut size: libc::size_t = 0;
    // SAFETY: a null buffer asks for the size only.
    if unsafe {
        libc::sysctl(
            mib.as_mut_ptr(),
            3,
            std::ptr::null_mut(),
            &mut size,
            std::ptr::null_mut(),
            0,
        )
    } != 0
    {
        return None;
    }
    let mut buffer = vec![0u8; size];
    // SAFETY: the buffer has `size` bytes, and sysctl writes at most that.
    if unsafe {
        libc::sysctl(
            mib.as_mut_ptr(),
            3,
            buffer.as_mut_ptr().cast(),
            &mut size,
            std::ptr::null_mut(),
            0,
        )
    } != 0
    {
        return None;
    }
    buffer.truncate(size);
    parse_procargs(&buffer)
}

/// The arguments in a `KERN_PROCARGS2` buffer: `argc` as a native `i32`, the
/// executable's path, NUL padding, then `argc` NUL-terminated arguments (and
/// the environment, which is not read).
fn parse_procargs(buffer: &[u8]) -> Option<Vec<String>> {
    let argc = i32::from_ne_bytes(buffer.get(..4)?.try_into().ok()?);
    let rest = &buffer[4..];
    let path_end = rest.iter().position(|&byte| byte == 0)?;
    let mut rest = &rest[path_end..];
    while let [0, tail @ ..] = rest {
        rest = tail;
    }
    let mut args = Vec::new();
    for _ in 0..argc.max(0) {
        let Some(end) = rest.iter().position(|&byte| byte == 0) else {
            break;
        };
        args.push(String::from_utf8_lossy(&rest[..end]).into_owned());
        rest = &rest[end + 1..];
    }
    Some(args)
}

/// The command line a name shows: the program by its own name rather than its
/// path, a login shell without its leading `-`, and the arguments after it.
/// A program that set its title has zeroed the arguments after it, which
/// read as empty and are dropped.
fn command_line(args: &[String]) -> Option<String> {
    let mut words = args.iter().filter(|arg| !arg.is_empty());
    let program = words.next()?;
    let program = program.strip_prefix('-').unwrap_or(program);
    // A path is shortened to its last part, but a title is left as it is:
    // `npm run dev` has spaces, and anything after a `/` in it is an argument.
    let program = if program.contains(' ') {
        program
    } else {
        program.rsplit('/').next().unwrap_or(program)
    };
    let line = std::iter::once(program)
        .chain(words.map(String::as_str))
        .collect::<Vec<_>>()
        .join(" ");
    let line: String = line.chars().take(COMMAND_CHARS).collect();
    (!line.is_empty()).then_some(line)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn procargs(path: &str, args: &[&str]) -> Vec<u8> {
        let mut buffer = (args.len() as i32).to_ne_bytes().to_vec();
        buffer.extend_from_slice(path.as_bytes());
        buffer.extend_from_slice(&[0, 0, 0, 0]);
        for arg in args {
            buffer.extend_from_slice(arg.as_bytes());
            buffer.push(0);
        }
        buffer.extend_from_slice(b"HOME=/Users/me\0");
        buffer
    }

    fn line(args: &[&str]) -> Option<String> {
        command_line(&args.iter().map(|arg| arg.to_string()).collect::<Vec<_>>())
    }

    #[test]
    fn the_arguments_are_read_and_the_environment_is_not() {
        let buffer = procargs("/bin/sleep", &["/bin/sleep", "30"]);
        assert_eq!(
            parse_procargs(&buffer),
            Some(vec!["/bin/sleep".to_owned(), "30".to_owned()])
        );
    }

    #[test]
    fn a_buffer_cut_short_reads_what_it_holds() {
        assert_eq!(parse_procargs(&[1, 0]), None);
        let mut buffer = procargs("/bin/ls", &["ls", "-la"]);
        buffer.truncate(buffer.len() - "-la\0HOME=/Users/me\0".len());
        assert_eq!(parse_procargs(&buffer), Some(vec!["ls".to_owned()]));
    }

    #[test]
    fn a_login_shell_is_named_without_its_dash() {
        assert_eq!(line(&["-zsh"]), Some("zsh".into()));
    }

    #[test]
    fn a_program_is_named_without_its_path() {
        assert_eq!(
            line(&["/usr/bin/vim", "src/main.rs"]),
            Some("vim src/main.rs".into())
        );
    }

    #[test]
    fn a_title_a_program_set_is_kept_whole() {
        // What libuv leaves behind after `process.title = "npm run dev"`.
        assert_eq!(
            line(&["npm run dev", "", "", ""]),
            Some("npm run dev".into())
        );
    }

    #[test]
    fn nothing_to_name_is_no_name() {
        assert_eq!(line(&[]), None);
        assert_eq!(line(&["", ""]), None);
    }

    #[test]
    fn a_long_command_line_is_cut() {
        let long = "x".repeat(500);
        assert_eq!(
            line(&["echo", &long]).map(|line| line.chars().count()),
            Some(COMMAND_CHARS)
        );
    }

    #[test]
    fn a_running_process_reports_its_folder_and_command() {
        let folder = tempfile::tempdir().unwrap();
        let mut child = std::process::Command::new("/bin/sleep")
            .arg("30")
            .current_dir(folder.path())
            .spawn()
            .unwrap();
        let pid = child.id() as libc::pid_t;
        let command = arguments(pid).and_then(|args| command_line(&args));
        let at = cwd(pid);
        child.kill().unwrap();
        child.wait().unwrap();
        assert_eq!(command.as_deref(), Some("sleep 30"));
        assert_eq!(
            at.map(|path| path.canonicalize().unwrap()),
            Some(folder.path().canonicalize().unwrap())
        );
    }
}
