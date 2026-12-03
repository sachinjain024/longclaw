//! `longclaw-terminal-host --socket <path> [--shell <program>]`
//!
//! Binds the socket and serves it. Claiming a well-known socket when another
//! host may hold it is checklist 2.2; until then the path must be free.

use std::os::unix::net::UnixListener;
use std::path::PathBuf;
use std::process::ExitCode;

use longclaw_terminal_host::host::{serve, Options};

fn main() -> ExitCode {
    let mut socket = None;
    let mut shell = None;
    let mut args = std::env::args_os().skip(1);
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--socket") => socket = args.next().map(PathBuf::from),
            Some("--shell") => shell = args.next().map(PathBuf::from),
            _ => {
                eprintln!("longclaw-terminal-host: unknown argument {arg:?}");
                return ExitCode::from(2);
            }
        }
    }
    let Some(socket) = socket else {
        eprintln!("usage: longclaw-terminal-host --socket <path> [--shell <program>]");
        return ExitCode::from(2);
    };
    let listener = match UnixListener::bind(&socket) {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!(
                "longclaw-terminal-host: cannot bind {}: {error}",
                socket.display()
            );
            return ExitCode::FAILURE;
        }
    };
    match serve(listener, Options { socket, shell }) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("longclaw-terminal-host: {error}");
            ExitCode::FAILURE
        }
    }
}
