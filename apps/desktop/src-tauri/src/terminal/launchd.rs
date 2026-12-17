//! The host's launchd jobs, as the app drives them (LC-291a 2.4, 7.1).
//!
//! The host built beside the app is copied into Application Support
//! (`agent::install`) and run as a per-user LaunchAgent. There are two labels
//! (`agent::LABELS`), and they take turns across updates: an update's new
//! host is loaded under the label the running host's job does not have, in
//! receive mode, takes every terminal from the running host, which exits 0
//! and stays down, and the old job is unloaded. If the new host cannot take
//! them, it exits 0 too and its job is unloaded, leaving the old host as it
//! was (`client.rs`, [`HostJobs`]).
//!
//! Only the app uses this: every test drives the client through jobs of its
//! own, so no test loads a job in the user's launchd domain or writes into
//! their Application Support. `probe:terminal`'s launchd case loads one under
//! a label of its own.

use std::io;
use std::path::PathBuf;
use std::sync::Mutex;

use longclaw_terminal_host::agent::{
    self, bootout, bootstrap, describe, has_ended, other_label, plist_path, program_in,
    running_pid, Job, LABEL, LABELS,
};

use super::client::HostJobs;

/// The app's jobs.
#[derive(Default)]
pub struct LaunchdJobs {
    /// The label an update's receiving host was loaded under, and the one
    /// whose host it is taking over from.
    receiving: Mutex<Option<(&'static str, Option<&'static str>)>>,
}

/// This build's host, installed: its copy's path, and the support folder.
fn installed() -> io::Result<(PathBuf, PathBuf)> {
    let build = std::env::current_exe()?.with_file_name("longclaw-terminal-host");
    if !build.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("no host is built at {}", build.display()),
        ));
    }
    let support = agent::support_dir()
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no home folder"))?;
    let program = agent::install(&build, &support.join("bin"))?;
    Ok((program, support))
}

/// The label whose job's host is running, if one is.
fn running_label() -> Option<&'static str> {
    LABELS
        .into_iter()
        .find(|label| running_pid(label).is_some())
}

fn loaded_labels() -> Vec<&'static str> {
    LABELS
        .into_iter()
        .filter(|label| describe(label).is_some())
        .collect()
}

/// Remove the copies no loaded job runs. Only tidying: a copy left behind
/// costs a few megabytes, so a failure is not the human's problem.
fn prune(program: PathBuf, support: &std::path::Path) {
    let mut keep = vec![program];
    keep.extend(
        LABELS
            .into_iter()
            .filter_map(|label| program_in(&describe(label)?)),
    );
    if let Err(error) = agent::prune(&support.join("bin"), &keep) {
        eprintln!("longclaw: old terminal host copies were not removed: {error}");
    }
}

impl HostJobs for LaunchdJobs {
    /// Load this build's host, the socket having proven no host is there. A
    /// job whose host is running is left be: it is starting, or about to
    /// answer. A loaded job whose host is not running is unloaded first,
    /// which ends nothing, so the job that starts runs this build's copy and
    /// not the one it was loaded with.
    fn launch(&self) -> io::Result<()> {
        let (program, support) = installed()?;
        if running_label().is_some() {
            return Ok(());
        }
        for label in loaded_labels() {
            let _ = bootout(label);
        }
        let job = Job::new(program.clone(), &support);
        bootstrap(&job, &plist_path(&support, LABEL))?;
        prune(program, &support);
        Ok(())
    }

    fn start_receiver(&self) -> io::Result<()> {
        let (program, support) = installed()?;
        let running = running_label();
        let label = running.map_or(agent::ALTERNATE_LABEL, other_label);
        if describe(label).is_some() {
            if running_pid(label).is_some() {
                return Err(io::Error::other(format!(
                    "{label} is running a host already"
                )));
            }
            // Left by a handover that failed, or one this app did not see out.
            bootout(label)?;
        }
        let job = Job {
            label: label.to_owned(),
            ..Job::new(program, &support)
        };
        bootstrap(&job, &plist_path(&support, label))?;
        *self.receiving.lock().unwrap() = Some((label, running));
        Ok(())
    }

    fn receiver_ended(&self) -> bool {
        let Some((label, _)) = *self.receiving.lock().unwrap() else {
            return true;
        };
        describe(label).is_none_or(|description| has_ended(&description))
    }

    fn abandon_receiver(&self) {
        if let Some((label, _)) = self.receiving.lock().unwrap().take() {
            let _ = bootout(label);
        }
    }

    fn handed_over(&self) {
        let Some((_, old)) = self.receiving.lock().unwrap().take() else {
            return;
        };
        // Its host exited 0 after handing over, so unloading it ends nothing.
        if let Some(old) = old {
            let _ = bootout(old);
        }
        if let Ok((program, support)) = installed() {
            prune(program, &support);
        }
    }

    fn retire(&self) -> io::Result<()> {
        boot_out_every_job()
    }
}

/// Unload both of the job's labels, which ends a running host and so hangs
/// up every shell in it: _Quit and Stop All Terminals_ (3.6) and _Restart
/// Terminals_ (7.1). A label not loaded is skipped.
pub fn boot_out_every_job() -> io::Result<()> {
    let mut outcome = Ok(());
    for label in loaded_labels() {
        if let Err(error) = bootout(label) {
            outcome = Err(error);
        }
    }
    outcome
}
