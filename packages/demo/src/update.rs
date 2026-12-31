//! Updates, through `tauri-plugin-longshell-updater`.
//!
//! The demo has no update server, so a build of it is given no address and
//! its updates are unavailable. An app that has one writes
//! `.update_address("https://updates.example.com/latest.json")` and
//! `.public_key("…")` here, names the host in `Builder::new`, and is done.
//!
//! It does say where a person downloads it from. On Windows the page shows
//! that address beside the restart, since the app closes there while an
//! update installs. The demo has no such page either, so the address is an
//! example.
//!
//! A test build is told the address and the key by the tests, which run a
//! server of their own on this machine and make a key for the run.

use tauri_plugin_longshell_updater::Builder;

use crate::note::APP;

/// Where a person would download the demo from.
const DOWNLOAD_PAGE: &str = "https://example.com/longshell-demo";

#[cfg(not(feature = "webdriver"))]
pub fn plugin() -> Builder {
    Builder::new(APP, &[]).download_page(DOWNLOAD_PAGE)
}

/// The only host a test build may ask: this machine.
#[cfg(feature = "webdriver")]
const TEST_HOST: &str = "127.0.0.1";

#[cfg(feature = "webdriver")]
pub fn plugin() -> Builder {
    let mut builder = Builder::new(APP, &[TEST_HOST]).download_page(DOWNLOAD_PAGE);
    if let Ok(address) = std::env::var("LONGSHELL_DEMO_UPDATE_ADDRESS") {
        builder = builder.update_address(address);
    }
    if let Ok(key) = std::env::var("LONGSHELL_DEMO_UPDATE_KEY") {
        builder = builder.public_key(key);
    }
    if let Some(no_at) = tests::setting("LONGSHELL_DEMO_SAYS_NO_AT") {
        builder = builder.restart_check(tests::says_no_at(no_at));
    }
    if let Some(root) = std::env::var_os("LONGSHELL_DEMO_SYSTEM_ROOT") {
        tests::move_the_system_root(root);
    }
    builder.on_failure(|what| eprintln!("update: {what}"))
}

/// What the tests can have the app do while it updates.
#[cfg(feature = "webdriver")]
mod tests {
    use std::ffi::OsString;
    use std::sync::atomic::{AtomicUsize, Ordering};

    use longshell_core::{Error, ErrorCode, Result};

    pub fn setting(name: &str) -> Option<usize> {
        std::env::var(name).ok()?.parse().ok()
    }

    /// An app that says no the one time it is asked for the `no_at`th time
    /// whether it is safe to restart, and yes every other time.
    pub fn says_no_at(no_at: usize) -> impl Fn() -> Result<()> + Send + Sync + 'static {
        let asked = AtomicUsize::new(0);
        move || {
            let nth = asked.fetch_add(1, Ordering::SeqCst) + 1;
            eprintln!("asked whether it is safe to restart: {nth}");
            if nth == no_at {
                return Err(Error::new(
                    ErrorCode::Conflict,
                    "The demo is still busy.",
                    true,
                ));
            }
            Ok(())
        }
    }

    /// Has the app look for Windows' own programs in `root` from its last
    /// writes on. In an empty folder it finds no `msiexec.exe`, so an MSI is
    /// not started.
    pub fn move_the_system_root(root: OsString) {
        longshell_core::on_last_writes(move || std::env::set_var("SYSTEMROOT", &root));
    }
}
