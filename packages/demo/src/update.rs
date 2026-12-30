//! Updates, through `tauri-plugin-longshell-updater`.
//!
//! The demo has no update server, so a build of it is given no address and
//! its updates are unavailable. An app that has one writes
//! `.update_address("https://updates.example.com/latest.json")` and
//! `.public_key("…")` here, names the host in `Builder::new`, and is done.
//!
//! A test build is told the address and the key by the tests, which run a
//! server of their own on this machine and make a key for the run.

use tauri_plugin_longshell_updater::Builder;

use crate::note::APP;

#[cfg(not(feature = "webdriver"))]
pub fn plugin() -> Builder {
    Builder::new(APP, &[])
}

/// The only host a test build may ask: this machine.
#[cfg(feature = "webdriver")]
const TEST_HOST: &str = "127.0.0.1";

#[cfg(feature = "webdriver")]
pub fn plugin() -> Builder {
    let mut builder = Builder::new(APP, &[TEST_HOST]);
    if let Ok(address) = std::env::var("LONGSHELL_DEMO_UPDATE_ADDRESS") {
        builder = builder.update_address(address);
    }
    if let Ok(key) = std::env::var("LONGSHELL_DEMO_UPDATE_KEY") {
        builder = builder.public_key(key);
    }
    builder.on_failure(|what| eprintln!("update: {what}"))
}
