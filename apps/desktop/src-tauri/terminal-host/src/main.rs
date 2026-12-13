//! `longclaw-terminal-host --dir <folder> [--shell <program>]`
//!
//! Claims the host's endpoint in `<folder>` and serves it. Exits 3 when
//! another host already has it, so whatever started this one can tell that
//! apart from a failure.

use std::path::PathBuf;
use std::process::ExitCode;

use longclaw_terminal_host::claim::{claim, ClaimError};
use longclaw_terminal_host::host::{serve, Options};

fn main() -> ExitCode {
    let mut dir = None;
    let mut shell = None;
    let mut args = std::env::args_os().skip(1);
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--dir") => dir = args.next().map(PathBuf::from),
            Some("--shell") => shell = args.next().map(PathBuf::from),
            _ => {
                eprintln!("longclaw-terminal-host: unknown argument {arg:?}");
                return ExitCode::from(2);
            }
        }
    }
    let Some(dir) = dir else {
        eprintln!("usage: longclaw-terminal-host --dir <folder> [--shell <program>]");
        return ExitCode::from(2);
    };
    let claim = match claim(&dir) {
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
    match serve(&claim.listener, options) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("longclaw-terminal-host: {error}");
            ExitCode::FAILURE
        }
    }
}
