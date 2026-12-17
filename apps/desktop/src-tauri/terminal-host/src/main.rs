//! `longclaw-terminal-host [--dir <folder>] [--state <folder>] [--receive] [--shell <program>]`
//!
//! Claims the host's endpoint in `<folder>` and serves it. The folder defaults
//! to [`default_dir`], which launchd's job uses, since a job's arguments
//! cannot name the user's own folders. Exits 0, saying why, when another host
//! already has it: launchd restarts the host only after a failure (`agent.rs`),
//! and a host that steps aside has not failed.
//!
//! With `--receive`, an update's new host first takes every terminal from the
//! host running there, if one is (`handoff.rs`), then claims the endpoint as
//! that host exits. When the handoff fails it exits 0, saying why, and leaves
//! the old host with every terminal (LC-291a 7.1): that host still has its
//! place, so as with a host that finds another in its place there is nothing
//! for launchd to restart. A non-zero exit would have launchd start it again
//! every throttle interval, and each attempt pause every terminal of the old
//! host; the app instead sees the receiving job end and unloads it.
//!
//! `--state` is the host's own folder, which outlives a reboot as the
//! temporary one does not: its agent records (6.1). It defaults to
//! [`support_dir`] when no `--dir` is given, as launchd's job gives none, and
//! to the `--dir` folder when one is, so a test or a probe that names its own
//! folder never writes into the user's Application Support.

use std::path::PathBuf;
use std::process::ExitCode;
use std::time::Duration;

use longclaw_terminal_host::agent::{default_dir, support_dir};
use longclaw_terminal_host::claim::{claim_within, ClaimError, LOCK_PATIENCE, SOCKET};
use longclaw_terminal_host::handoff::receive;
use longclaw_terminal_host::host::{serve, Options};

/// How long a host that has just received waits for the old one to exit.
/// The old host exits on `received`, so this is generous.
const HANDOVER_PATIENCE: Duration = Duration::from_secs(10);

fn main() -> ExitCode {
    let mut dir = None;
    let mut state = None;
    let mut shell = None;
    let mut receiving = false;
    let mut args = std::env::args_os().skip(1);
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--dir") => dir = args.next().map(PathBuf::from),
            Some("--state") => state = args.next().map(PathBuf::from),
            Some("--shell") => shell = args.next().map(PathBuf::from),
            Some("--receive") => receiving = true,
            _ => {
                eprintln!("longclaw-terminal-host: unknown argument {arg:?}");
                return ExitCode::from(2);
            }
        }
    }
    let state = state.or_else(|| match &dir {
        Some(dir) => Some(dir.clone()),
        None => support_dir(),
    });
    let Some(dir) = dir.or_else(default_dir) else {
        eprintln!(
            "longclaw-terminal-host: no --dir, and no per-user temporary folder to default to"
        );
        return ExitCode::from(2);
    };
    let state = state.unwrap_or_else(|| dir.clone());
    let (adopted, patience) = if receiving {
        match receive(&dir.join(SOCKET)) {
            Ok(Some(adopted)) => (adopted, HANDOVER_PATIENCE),
            Ok(None) => (Vec::new(), LOCK_PATIENCE),
            Err(error) => {
                eprintln!(
                    "longclaw-terminal-host: the handoff failed, leaving every terminal with the running host: {error}"
                );
                return ExitCode::SUCCESS;
            }
        }
    } else {
        (Vec::new(), LOCK_PATIENCE)
    };
    let claim = match claim_within(&dir, patience) {
        Ok(claim) => claim,
        Err(error) => {
            eprintln!("longclaw-terminal-host: {error}");
            return match error {
                ClaimError::AlreadyRunning => ExitCode::SUCCESS,
                _ => ExitCode::FAILURE,
            };
        }
    };
    let options = Options {
        socket: claim.socket.clone(),
        shell,
        state,
    };
    // `claim` lives until the host exits: it holds the lock.
    match serve(&claim.listener, options, adopted) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("longclaw-terminal-host: {error}");
            ExitCode::FAILURE
        }
    }
}
