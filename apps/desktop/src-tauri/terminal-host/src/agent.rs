//! The host as a launchd job (LC-291a, spec § The host, checklist 2.4).
//!
//! The host runs as a per-user LaunchAgent in the `gui/<uid>` domain, so it is
//! not the app's child, outlives the window, and goes with the login session
//! when the user logs out. It is loaded with `launchctl bootstrap` from a
//! plist this module writes, rather than registered through `SMAppService`:
//! that ties the job's approval to the app's code signature, and LongClaw is
//! signed ad hoc, so every update would look like a new app to it.
//!
//! The job runs a **copy** of the host, kept under a folder named for its
//! contents, so replacing the app during an update never moves the binary out
//! from under a running host or a restart of it.
//!
//! **Restarted after a crash only.** `KeepAlive` is `SuccessfulExit = false`:
//! a host that crashes or is killed comes back, throttled, while one that
//! exits 0 stays down. A host exits 0 after handing its terminals over and
//! when it finds another host already in its place, and in neither case is
//! there anything to restart.
//!
//! The shells outlive the job's host without `AbandonProcessGroup`: each leads
//! a session of its own (`pty.rs`), so the process group launchd cleans up
//! when the host exits holds the host alone. `probe:terminal` holds this.
//!
//! The job always starts the host with `--receive`, which takes the terminals
//! from a host already running and otherwise starts empty, so a restart and an
//! update's new host start the same way.

use std::ffi::CStr;
use std::fs;
use std::io::{self, Read};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::pty;

/// The job's label.
pub const LABEL: &str = "io.longclaw.terminal-host";

/// The job's other label (LC-291a 7.1). An update's new host cannot be
/// loaded under the label of the job it takes over from: launchd will not
/// load a second job under one label, and unloading the first ends its host
/// and every shell in it. So the two labels take turns: the new host is
/// loaded under whichever is free, in receive mode, takes the terminals from
/// the old job's host, which exits 0 and stays down, and the old job is then
/// unloaded.
pub const ALTERNATE_LABEL: &str = "io.longclaw.terminal-host.alternate";

/// Both of the job's labels, [`LABEL`] first.
pub const LABELS: [&str; 2] = [LABEL, ALTERNATE_LABEL];

/// The label an update's new host is loaded under while `running` has the
/// host.
pub fn other_label(running: &str) -> &'static str {
    if running == ALTERNATE_LABEL {
        LABEL
    } else {
        ALTERNATE_LABEL
    }
}

/// Where the plist of the job under `label` is kept.
pub fn plist_path(support: &Path, label: &str) -> PathBuf {
    support.join(format!("{label}.plist"))
}

/// The least time between two starts of the job, in seconds: launchd's own
/// default, written down so it is not a surprise.
pub const THROTTLE: u32 = 10;

/// The host's folder when none is given: `longclaw-terminals` in the user's
/// own temporary folder (`/var/folders/…/T/`). It is private to the user,
/// short enough for a socket path whatever the user is called, and cleared at
/// reboot, which a host that ends with the login session does not mind.
pub fn default_dir() -> Option<PathBuf> {
    let mut buffer = vec![0u8; 1024];
    // SAFETY: confstr writes at most buffer.len() bytes, NUL included.
    let needed = unsafe {
        libc::confstr(
            libc::_CS_DARWIN_USER_TEMP_DIR,
            buffer.as_mut_ptr().cast(),
            buffer.len(),
        )
    };
    if needed == 0 || needed > buffer.len() {
        return None;
    }
    let temp = CStr::from_bytes_until_nul(&buffer).ok()?.to_str().ok()?;
    Some(PathBuf::from(temp).join("longclaw-terminals"))
}

/// The host's log in [`support_dir`]: its standard error, which the app's
/// _Show Log_ opens after a crash (LC-291a 4.2). It stays on the Mac.
pub const LOG: &str = "host.log";

/// Where the job's plist, its copies of the host and its log live:
/// `~/Library/Application Support/io.longclaw.desktop/terminal-host`.
pub fn support_dir() -> Option<PathBuf> {
    Some(pty::home()?.join("Library/Application Support/io.longclaw.desktop/terminal-host"))
}

/// A job as launchd is told it.
#[derive(Debug, Clone)]
pub struct Job {
    pub label: String,
    /// The installed copy of the host ([`install`]).
    pub program: PathBuf,
    /// `--dir`, or the host's [`default_dir`] when `None`.
    pub dir: Option<PathBuf>,
    /// `--shell`, for the probe; the login shell when `None`.
    pub shell: Option<PathBuf>,
    /// Where the host's standard error goes: the log the app shows after a
    /// crash.
    pub log: PathBuf,
    pub throttle: u32,
}

impl Job {
    /// The job for `program`, as the app runs it.
    pub fn new(program: PathBuf, support: &Path) -> Job {
        Job {
            label: LABEL.to_owned(),
            program,
            dir: None,
            shell: None,
            log: support.join(LOG),
            throttle: THROTTLE,
        }
    }

    /// The job's property list.
    pub fn plist(&self) -> String {
        let mut arguments = vec![self.program.display().to_string(), "--receive".to_owned()];
        if let Some(dir) = &self.dir {
            arguments.extend(["--dir".to_owned(), dir.display().to_string()]);
        }
        if let Some(shell) = &self.shell {
            arguments.extend(["--shell".to_owned(), shell.display().to_string()]);
        }
        let arguments: String = arguments
            .iter()
            .map(|argument| format!("\t\t<string>{}</string>\n", escape(argument)))
            .collect();
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>{label}</string>
	<key>ProgramArguments</key>
	<array>
{arguments}	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<dict>
		<key>SuccessfulExit</key>
		<false/>
	</dict>
	<key>ThrottleInterval</key>
	<integer>{throttle}</integer>
	<key>ProcessType</key>
	<string>Interactive</string>
	<key>StandardErrorPath</key>
	<string>{log}</string>
</dict>
</plist>
"#,
            label = escape(&self.label),
            throttle = self.throttle,
            log = escape(&self.log.display().to_string()),
        )
    }
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// Copy the host at `build` to `<root>/<content hash>/longclaw-terminal-host`,
/// unless an intact copy is already there, and return the copy's path. A copy
/// whose contents no longer match its folder's name is replaced: the name is
/// a promise about the bytes, and a job must not start whatever is there.
pub fn install(build: &Path, root: &Path) -> io::Result<PathBuf> {
    let hash = content_hash(build)?;
    let folder = root.join(format!("{hash:016x}"));
    let program = folder.join("longclaw-terminal-host");
    if program.is_file() && content_hash(&program)? == hash {
        return Ok(program);
    }
    fs::create_dir_all(&folder)?;
    // Copied beside its place and renamed in, so no job ever starts a
    // half-written binary.
    let partial = folder.join(".longclaw-terminal-host.partial");
    fs::copy(build, &partial)?;
    fs::set_permissions(&partial, fs::Permissions::from_mode(0o755))?;
    fs::rename(&partial, &program)?;
    Ok(program)
}

/// FNV-1a over the file: stable across builds of this crate, which a folder
/// name has to be.
fn content_hash(path: &Path) -> io::Result<u64> {
    let mut file = fs::File::open(path)?;
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 {
            return Ok(hash);
        }
        for byte in &buffer[..count] {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
    }
}

/// The user's launchd domain, `gui/<uid>`: the login session's, which ends
/// at logout and takes its jobs with it.
pub fn domain() -> String {
    // SAFETY: getuid cannot fail.
    format!("gui/{}", unsafe { libc::getuid() })
}

/// What [`bootstrap`] did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Bootstrap {
    /// The job was loaded, which started the host.
    Loaded,
    /// A job under this label was loaded already, and was left as it is.
    AlreadyLoaded,
}

/// Write `job`'s plist to `path` and load it, which starts the host.
///
/// A job already loaded under the label is left alone, plist and all:
/// replacing it would mean booting it out, which ends its host and every
/// shell in it. Moving to a new host is a handover (`handoff.rs`), not a
/// reload.
pub fn bootstrap(job: &Job, path: &Path) -> io::Result<Bootstrap> {
    if describe(&job.label).is_some() {
        return Ok(Bootstrap::AlreadyLoaded);
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    if let Some(parent) = job.log.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, job.plist())?;
    launchctl(&["bootstrap", &domain(), &path.display().to_string()])?;
    Ok(Bootstrap::Loaded)
}

/// Unload the job, which ends its host if it is running.
pub fn bootout(label: &str) -> io::Result<()> {
    launchctl(&["bootout", &format!("{}/{label}", domain())])
}

/// Start the loaded job's host again. A host that exited 0 — after stepping
/// aside for another, say — is one launchd leaves down by design, so a client
/// that finds the job loaded and no host answering asks for one this way.
pub fn kickstart(label: &str) -> io::Result<()> {
    launchctl(&["kickstart", &format!("{}/{label}", domain())])
}

/// What launchd says of the job, or `None` when it is not loaded.
pub fn describe(label: &str) -> Option<String> {
    let output = Command::new("/bin/launchctl")
        .args(["print", &format!("{}/{label}", domain())])
        .output()
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

/// The job's running host, or `None` when it is not loaded or not running.
pub fn running_pid(label: &str) -> Option<u32> {
    pid_in(&describe(label)?)
}

/// Whether launchd's description of a job says its host ran and has ended:
/// it has run at least once and is not running now. A job loaded a moment
/// ago that launchd has not started yet has not ended.
pub fn has_ended(description: &str) -> bool {
    let runs = description
        .lines()
        .find_map(|line| line.trim().strip_prefix("runs = ")?.parse::<u32>().ok())
        .unwrap_or(0);
    runs > 0 && pid_in(description).is_none()
}

/// The program a job runs, from launchd's description of it.
pub fn program_in(description: &str) -> Option<PathBuf> {
    description
        .lines()
        .find_map(|line| line.trim().strip_prefix("program = "))
        .map(PathBuf::from)
}

/// Remove every copy of the host under `root` ([`install`]) but those in
/// `keep`: an update leaves its predecessor's copy behind, and once no job
/// runs it nothing will again. A copy a loaded job still names must be in
/// `keep`, since launchd would start it again after a crash.
pub fn prune(root: &Path, keep: &[PathBuf]) -> io::Result<()> {
    let entries = match fs::read_dir(root) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    for entry in entries {
        let folder = entry?.path();
        let kept = keep.iter().any(|program| program.parent() == Some(&folder));
        // Only the folders `install` makes: sixteen hex digits.
        let named = folder
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.len() == 16 && name.chars().all(|c| c.is_ascii_hexdigit()));
        if named && !kept && folder.is_dir() {
            fs::remove_dir_all(&folder)?;
        }
    }
    Ok(())
}

fn pid_in(description: &str) -> Option<u32> {
    description
        .lines()
        .find_map(|line| line.trim().strip_prefix("pid = ")?.parse().ok())
}

fn launchctl(arguments: &[&str]) -> io::Result<()> {
    let output = Command::new("/bin/launchctl").args(arguments).output()?;
    if output.status.success() {
        Ok(())
    } else {
        Err(io::Error::other(format!(
            "launchctl {} failed: {}",
            arguments.join(" "),
            String::from_utf8_lossy(&output.stderr).trim()
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_default_folder_is_the_users_own_and_fits_a_socket_path() {
        let dir = default_dir().unwrap();
        assert!(dir.ends_with("longclaw-terminals"));
        assert!(dir.starts_with("/var/folders") || dir.starts_with("/private/var/folders"));
        // A socket path is at most 104 bytes, NUL included.
        assert!(dir.join("host.sock").as_os_str().len() < 104);
    }

    #[test]
    fn the_plist_restarts_after_a_failure_only_and_always_receives() {
        let job = Job {
            dir: Some(PathBuf::from("/tmp/a & b")),
            ..Job::new(PathBuf::from("/opt/host"), Path::new("/tmp/support"))
        };
        let plist = job.plist();
        let path = std::env::temp_dir().join(format!("lc-plist-{}.plist", std::process::id()));
        fs::write(&path, &plist).unwrap();
        let lint = Command::new("/usr/bin/plutil")
            .arg("-lint")
            .arg(&path)
            .output()
            .unwrap();
        let _ = fs::remove_file(&path);
        assert!(lint.status.success(), "{plist}");
        assert!(plist.contains(
            "<key>KeepAlive</key>\n\t<dict>\n\t\t<key>SuccessfulExit</key>\n\t\t<false/>"
        ));
        assert!(plist.contains("<string>/opt/host</string>\n\t\t<string>--receive</string>"));
        assert!(plist.contains("<string>/tmp/a &amp; b</string>"));
        assert!(plist.contains("<string>/tmp/support/host.log</string>"));
    }

    #[test]
    fn an_install_is_named_for_its_contents_and_made_once() {
        let root = std::env::temp_dir().join(format!("lc-install-{}", std::process::id()));
        let build = root.join("build");
        fs::create_dir_all(&root).unwrap();
        fs::write(&build, b"one").unwrap();
        let first = install(&build, &root.join("bin")).unwrap();
        assert_eq!(install(&build, &root.join("bin")).unwrap(), first);
        assert_eq!(fs::read(&first).unwrap(), b"one");
        assert_eq!(
            fs::metadata(&first).unwrap().permissions().mode() & 0o777,
            0o755
        );
        fs::write(&build, b"two").unwrap();
        let second = install(&build, &root.join("bin")).unwrap();
        assert_ne!(second, first, "another build, another folder");
        assert_eq!(
            fs::read(&first).unwrap(),
            b"one",
            "the old copy is left alone"
        );

        // A copy changed after it was made is made again.
        fs::write(&first, b"tampered").unwrap();
        fs::write(&build, b"one").unwrap();
        assert_eq!(install(&build, &root.join("bin")).unwrap(), first);
        assert_eq!(fs::read(&first).unwrap(), b"one");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_labels_take_turns() {
        assert_eq!(other_label(LABEL), ALTERNATE_LABEL);
        assert_eq!(other_label(ALTERNATE_LABEL), LABEL);
        assert_eq!(
            plist_path(Path::new("/s"), ALTERNATE_LABEL),
            PathBuf::from("/s/io.longclaw.terminal-host.alternate.plist")
        );
    }

    #[test]
    fn a_job_has_ended_once_it_ran_and_is_not_running() {
        assert!(
            !has_ended("\tstate = waiting\n\truns = 0\n"),
            "not started yet"
        );
        assert!(!has_ended("\tstate = running\n\truns = 1\n\tpid = 12\n"));
        assert!(has_ended(
            "\tstate = not running\n\truns = 1\n\tlast exit code = 0\n"
        ));
        assert_eq!(
            program_in("\tprogram = /a/b/longclaw-terminal-host\n"),
            Some(PathBuf::from("/a/b/longclaw-terminal-host"))
        );
    }

    #[test]
    fn pruning_keeps_the_copies_a_job_names_and_nothing_else_it_did_not_make() {
        let root = std::env::temp_dir().join(format!("lc-prune-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let build = root.join("build");
        fs::create_dir_all(&root).unwrap();
        fs::write(&build, b"one").unwrap();
        let bin = root.join("bin");
        let old = install(&build, &bin).unwrap();
        fs::write(&build, b"two").unwrap();
        let new = install(&build, &bin).unwrap();
        fs::create_dir_all(bin.join("not-a-copy")).unwrap();
        prune(&bin, std::slice::from_ref(&new)).unwrap();
        assert!(new.is_file());
        assert!(!old.parent().unwrap().exists(), "the old copy went");
        assert!(
            bin.join("not-a-copy").exists(),
            "what install did not make stays"
        );
        prune(&root.join("missing"), &[]).unwrap();
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_pid_is_read_from_launchds_description() {
        let description = "\tstate = running\n\tparent pid = 1\n\tpid = 41877\n";
        assert_eq!(pid_in(description), Some(41877));
        assert_eq!(pid_in("\tstate = not running\n"), None);
    }
}
