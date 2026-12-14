//! `longclaw-terminal-host --dir <folder> [--receive] [--shell <program>]`
//!
//! Claims the host's endpoint in `<folder>` and serves it. Exits 3 when
//! another host already has it, so whatever started this one can tell that
//! apart from a failure.
//!
//! With `--receive`, an update's new host first takes every terminal from the
//! host running there, if one is (`handoff.rs`), then claims the endpoint as
//! that host exits. Exits 1, leaving the old host with every terminal, when
//! the handoff fails.

use std::path::PathBuf;
use std::process::ExitCode;
use std::time::Duration;

use longclaw_terminal_host::claim::{claim_within, ClaimError, LOCK_PATIENCE, SOCKET};
use longclaw_terminal_host::handoff::receive;
use longclaw_terminal_host::host::{serve, Options};

/// How long a host that has just received waits for the old one to exit.
/// The old host exits on `received`, so this is generous.
const HANDOVER_PATIENCE: Duration = Duration::from_secs(10);

fn main() -> ExitCode {
    let mut dir = None;
    let mut shell = None;
    let mut receiving = false;
    let mut args = std::env::args_os().skip(1);
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--dir") => dir = args.next().map(PathBuf::from),
            Some("--shell") => shell = args.next().map(PathBuf::from),
            Some("--receive") => receiving = true,
            _ => {
                eprintln!("longclaw-terminal-host: unknown argument {arg:?}");
                return ExitCode::from(2);
            }
        }
    }
    let Some(dir) = dir else {
        eprintln!("usage: longclaw-terminal-host --dir <folder> [--receive] [--shell <program>]");
        return ExitCode::from(2);
    };
    let (adopted, patience) = if receiving {
        match receive(&dir.join(SOCKET)) {
            Ok(Some(adopted)) => (adopted, HANDOVER_PATIENCE),
            Ok(None) => (Vec::new(), LOCK_PATIENCE),
            Err(error) => {
                eprintln!("longclaw-terminal-host: the handoff failed: {error}");
                return ExitCode::FAILURE;
            }
        }
    } else {
        (Vec::new(), LOCK_PATIENCE)
    };
    let claim = match claim_within(&dir, patience) {
        Ok(claim) => claim,
        Err(error) => {
            eprintln!("longclaw-terminal-host: {error}");
            return ExitCode::from(match error {
                ClaimError::AlreadyRunning => 3,
                _ => 1,
            });
        }
    };
    let options = Options {
        socket: claim.socket.clone(),
        shell,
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
