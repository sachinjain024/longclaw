//! `longclaw-terminal-host`: the host's own binary, for its tests and probes.
//! The command line itself is [`longclaw_terminal_host::entry`].

use std::process::ExitCode;

fn main() -> ExitCode {
    longclaw_terminal_host::entry::run()
}
