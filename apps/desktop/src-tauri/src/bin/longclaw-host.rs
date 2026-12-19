//! The terminal host, as the app ships it (LC-291a 8.3). The command line is
//! [`longclaw_terminal_host::entry`].

use std::process::ExitCode;

fn main() -> ExitCode {
    longclaw_terminal_host::entry::run()
}
