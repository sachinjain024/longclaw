//! What LongClaw gives the Longshell updater plugin, and what it keeps
//! (LC-256a, LC-319p 1.4c,
//! [ADR 0014](../../../../docs/adr/0014-one-optional-check-for-a-newer-longclaw.md)).
//!
//! **The plugin's.** When a check may be made, the request, the signature
//! check, the bundle replacement and the restart that waits for saves are
//! `tauri-plugin-longshell-updater`'s, and so are the commands the pane
//! calls. LongClaw grants each of those by name in `capabilities/main.json`.
//!
//! **LongClaw's.** The hosts it may speak to, its two pages and the sentences
//! for a browser that would not open, the names of what an interrupted
//! install leaves beside the bundle, and the decision to turn automatic
//! checks on. The update address and the public key stay in
//! `tauri.conf.json`, where the release tooling and the release audit read
//! them; the plugin reads them from there.
//!
//! **Offline is the baseline.** Nothing else in the app calls into the update
//! path; it is reached only from the frontend's schedule and the pane's
//! buttons. `tests/update_offline.rs` holds that.

use std::sync::Arc;

use tauri_plugin_longshell_updater::{Builder, Leftovers, Links};
pub use tauri_plugin_longshell_updater::{
    Clock, Release, RestartCheck, Schedule, SystemClock, UpdateFault, UpdatePath, UpdateProgress,
    UpdateState, UpdateStatus, Updater, CHECK_INTERVAL_MS,
};

use crate::core::error::LONGCLAW;
use crate::core::{AppError, AppResult};
use crate::platform;

/// Where a person goes when the in-app update cannot finish.
///
/// The site rather than the GitHub release, because the site is the download
/// the release notes and the install instructions are written about.
pub const DOWNLOAD_PAGE_URL: &str = "https://longclaw.io";

/// The same address, as it is written into a sentence rather than opened.
///
/// A constant rather than `DOWNLOAD_PAGE_URL` with its scheme trimmed off: a
/// trim silently no-ops if the scheme ever changes, and this pair is here
/// precisely because the URL and the prose naming it were kept separately and
/// drifted — both named a `/download` page the site does not serve, so the one
/// way out of a failed update was a 404 (LC-265y). Two constants next to each
/// other are changed together; two strings in different files are not.
pub const DOWNLOAD_PAGE_DISPLAY: &str = "longclaw.io";

/// Where *Full release notes* goes (LC-271h, D10): the site's changelog, where
/// every release is written up with its sentences and its limitations.
pub const CHANGELOG_URL: &str = "https://longclaw.io/changelog/";

/// The same address, as it is written into a sentence rather than opened.
pub const CHANGELOG_DISPLAY: &str = "longclaw.io/changelog";

/// The changelog at one release's anchor, `#v0-5-0`, or the page itself.
///
/// The page is served at `/changelog/`, so the anchor goes after the slash
/// rather than riding a redirect.
///
/// The version is the one the plugin holds as pending, never one the
/// webview names, and it is used only if it is bare semver: anything else
/// would be text composed into a URL, and the page is the right answer for a
/// version the anchor cannot name.
pub fn release_notes_url(version: Option<&str>) -> String {
    let parts: Vec<&str> = version.unwrap_or_default().split('.').collect();
    let bare_semver = parts.len() == 3
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()));
    if bare_semver {
        format!("{CHANGELOG_URL}#v{}", parts.join("-"))
    } else {
        CHANGELOG_URL.to_string()
    }
}

/// Every host the app may speak to, and the whole of the amendment ADR 0014
/// makes to the no-network promise.
///
/// One constant, named by the runtime audit's allowlist as well, so the two
/// cannot drift into disagreeing about what is sanctioned. `github.com` serves
/// the release and redirects its assets to the object store beside it. The
/// plugin is given it: an update address or a file on any other host is
/// refused before a request is made (LC-319p 1.4c).
pub const ALLOWED_HOSTS: [&str; 2] = ["github.com", "objects.githubusercontent.com"];

/// What an interrupted install leaves beside the bundle and in the temporary
/// folder. These are the names every LongClaw since LC-267r has used, so this
/// version's launch still sweeps what an older one left:
/// `.LongClaw.app.lc-update-<token>`, `.LongClaw.app.lc-previous-<token>` and
/// `longclaw-update-<token>`.
pub const LEFTOVERS: Leftovers = Leftovers {
    beside: "lc",
    scratch: "longclaw",
};

/// LongClaw's two pages, and what it says when macOS will not open one.
struct Pages;

impl Links for Pages {
    /// The way out when the in-app update cannot finish: the site's download
    /// page, in the default browser. The webview names no URL.
    fn open_download_page(&self) -> longshell_core::Result<()> {
        if open(DOWNLOAD_PAGE_URL) {
            return Ok(());
        }
        // Spelled from the constant rather than beside it. The two were
        // written out separately and then drifted from the site: both named a
        // `/download` page that does not exist, so the one way out of a failed
        // update was a 404 (LC-265y). A sentence that quotes the URL cannot
        // disagree with it. The Updates pane shows it beside the button as it
        // is (LC-271h, `pane.downloadPage.failed`).
        Err(would_not_open("the download page", DOWNLOAD_PAGE_DISPLAY))
    }

    /// *Full release notes* (LC-271h, D10): the pending release's entry on
    /// longclaw.io/changelog, in the default browser. The webview names
    /// neither a URL nor a version; the version is the one the last check
    /// left pending.
    fn open_release_notes(&self, version: Option<&str>) -> longshell_core::Result<()> {
        if open(&release_notes_url(version)) {
            return Ok(());
        }
        // Shown beside *Full release notes* as it is
        // (`pane.fullNotes.failed`).
        Err(would_not_open("the release notes", CHANGELOG_DISPLAY))
    }
}

fn open(url: &str) -> bool {
    platform::macos::open_web_url(url)
}

/// An I/O failure, which is in both the plugin's set of codes and LongClaw's,
/// so the pane reads it as Rust's own refusal and shows the sentence as it is.
fn would_not_open(what: &str, display: &str) -> longshell_core::Error {
    longshell_core::Error::new(
        longshell_core::ErrorCode::Io,
        format!("macOS would not open {what}. Visit {display} in your browser."),
        true,
    )
}

/// The updater plugin as LongClaw adds it.
///
/// Automatic checks are turned on, which is what makes the pane show a
/// person their own choice, on until they turn it off (ADR 0014). LongClaw
/// registers no restart check: its only reason to refuse a restart is a save,
/// which the count of saves and the hold already cover.
pub fn plugin() -> Builder {
    Builder::new(LONGCLAW, &ALLOWED_HOSTS)
        .automatic_checks(true)
        .leftovers(LEFTOVERS)
        .links(Pages)
        // The step and the cause of a failed install, for the local
        // diagnostic channel: the pane's one sentence is not all a report can
        // quote (LC-267r, spec D7).
        .on_failure(crate::engine::local_diagnostic)
}

/// The update path as the plugin builds it for LongClaw, over an updater a
/// test supplies: LongClaw's name in its sentences, and automatic checks on.
pub fn path_over(
    updater: Option<Arc<dyn Updater>>,
    clock: Arc<dyn Clock>,
    current_version: &str,
) -> UpdatePath {
    UpdatePath::new(LONGCLAW, updater, clock, current_version).automatic_checks(true)
}

/// A scheduled check from a person who has automatic checks on and has
/// never had one succeed: the first one LongClaw makes.
pub const FIRST_SCHEDULED: Schedule = Schedule {
    automatic: true,
    last_success_at: None,
};

/// Refuses a version change while a ticket write is outstanding, in
/// LongClaw's own error. The plugin's `restart_guard` is the guarantee
/// (ADR 0009): the count it reads is kept around the atomic write seams
/// themselves, so a write the webview never started still holds the restart.
pub fn restart_guard(saves_running: usize) -> AppResult<()> {
    tauri_plugin_longshell_updater::restart_guard(&LONGCLAW, saves_running).map_err(AppError::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::ErrorCode;

    /// The names are LongClaw's to give the plugin, and they are the ones
    /// every version since LC-267r wrote. With another name here this
    /// version would leave an older one's interrupted install where it lies.
    #[test]
    fn a_launch_sweeps_what_an_older_version_left_beside_the_bundle() {
        let folder = tempfile::tempdir().expect("a folder for the bundle");
        let bundle = folder.path().join("LongClaw.app");
        std::fs::create_dir(&bundle).expect("the bundle");
        let token = "0123456789abcdef0123456789abcdef";
        // Written out, and not built from `LEFTOVERS`: these are the names
        // on disk, whatever the constant says.
        let staged = folder
            .path()
            .join(format!(".LongClaw.app.lc-update-{token}"));
        let previous = folder
            .path()
            .join(format!(".LongClaw.app.lc-previous-{token}"));
        let bystander = folder.path().join(".LongClaw.app.lc-update-notes");
        for left in [&staged, &previous, &bystander] {
            std::fs::create_dir(left).expect("a leftover");
        }

        let removed = tauri_plugin_longshell_updater::bundle_replace::sweep(&bundle, LEFTOVERS);

        assert_eq!(removed, 2);
        assert!(!staged.exists(), "the staged copy is gone");
        assert!(!previous.exists(), "the parked version is gone");
        assert!(bundle.exists(), "the app is untouched");
        assert!(
            bystander.exists(),
            "and so is a name that is not a leftover"
        );
        // The constant sweeps nothing by itself: the plugin has to be given it.
        assert_eq!(plugin().leftover_names(), LEFTOVERS);
        // The folder an install unpacks into under the prompt. It is made
        // and removed in one call and never swept, so the name is only held.
        assert_eq!(LEFTOVERS.scratch, "longclaw");
    }

    /// The hosts the plugin really holds, whatever the source around the
    /// builder looks like. The release audit reads `ALLOWED_HOSTS` and holds
    /// it to the sanctioned hosts. It fails if this test is gone, commented
    /// out, given another attribute such as `#[ignore]`, or holds anything
    /// but this one assertion.
    #[test]
    fn the_plugin_holds_the_audited_hosts_and_no_other() {
        assert_eq!(plugin().allowed_hosts(), super::ALLOWED_HOSTS);
    }

    struct NothingNewer;

    impl Updater for NothingNewer {
        fn check(&self) -> Result<Option<Release>, UpdateFault> {
            Ok(Some(Release {
                version: "0.2.0".to_owned(),
                date: Some("2026-09-19".to_owned()),
                notes: Some("- A fix".to_owned()),
            }))
        }

        fn download(
            &self,
            _: &Release,
            _: &mut dyn FnMut(u64, Option<u64>),
        ) -> Result<(), UpdateFault> {
            Ok(())
        }

        fn install(&self, _: &Release) -> Result<(), UpdateFault> {
            Ok(())
        }

        fn restart(&self) -> Result<(), UpdateFault> {
            Ok(())
        }
    }

    struct FrozenClock;

    impl Clock for FrozenClock {
        fn now_ms(&self) -> u64 {
            1_000
        }
    }

    fn fixture() -> serde_json::Value {
        serde_json::from_str(include_str!("../tests/fixtures/ipc-contract.json"))
            .expect("IPC contract fixture must be valid JSON")
    }

    #[test]
    fn full_release_notes_open_the_pending_release_on_the_changelog() {
        assert_eq!(
            release_notes_url(Some("0.5.0")),
            "https://longclaw.io/changelog/#v0-5-0"
        );
        assert_eq!(release_notes_url(None), CHANGELOG_URL);
        // Nothing but bare semver is composed into the address.
        for odd in [
            "",
            "v0.5.0",
            "0.5",
            "0.5.0-beta",
            "0.5.0#x",
            "0..5",
            "a.b.c",
        ] {
            assert_eq!(release_notes_url(Some(odd)), CHANGELOG_URL, "{odd}");
        }
        assert_eq!(CHANGELOG_URL, format!("https://{CHANGELOG_DISPLAY}/"));
    }

    #[test]
    fn a_browser_that_would_not_open_is_said_with_the_address_and_in_longclaws_codes() {
        let refusal = AppError::from(would_not_open("the download page", DOWNLOAD_PAGE_DISPLAY));

        assert_eq!(refusal.code, ErrorCode::Io);
        assert_eq!(
            refusal.message,
            "macOS would not open the download page. Visit longclaw.io in your browser."
        );
        assert_eq!(
            would_not_open("the release notes", CHANGELOG_DISPLAY).message,
            "macOS would not open the release notes. Visit longclaw.io/changelog in your browser."
        );
    }

    /// The plugin's sentences are built from the app's name, and LongClaw's
    /// read as they always have.
    #[test]
    fn the_plugins_sentences_name_longclaw() {
        assert_eq!(
            UpdateFault::Offline.error(&LONGCLAW).message,
            "LongClaw could not reach the update host."
        );
        assert_eq!(
            restart_guard(1).expect_err("a save is running").message,
            "LongClaw is still saving. The restart will wait for it."
        );
    }

    #[test]
    fn the_reason_set_is_the_one_the_ipc_contract_pins() {
        let emitted: Vec<&str> = UpdateFault::ALL
            .iter()
            .map(|fault| fault.as_str())
            .collect();

        assert_eq!(
            serde_json::to_value(&emitted).expect("reasons must serialize"),
            fixture()["updateFailureReasons"],
            "the set of update failure reasons changed; `src/updates.ts` switches on it"
        );
    }

    #[test]
    fn the_progress_frames_are_the_shape_the_frontend_replays() {
        for (name, frame) in [
            (
                "started",
                UpdateProgress::Started {
                    version: "0.2.0".to_owned(),
                    total: Some(1024),
                },
            ),
            (
                "progress",
                UpdateProgress::Progress {
                    received: 512,
                    total: Some(1024),
                },
            ),
            (
                "finished",
                UpdateProgress::Finished {
                    version: "0.2.0".to_owned(),
                },
            ),
        ] {
            assert_eq!(
                serde_json::to_value(&frame).expect("a frame must serialize"),
                fixture()["updateProgressFrames"][name],
                "the {name} frame drifted from the contract the pane replays"
            );
        }
    }

    #[test]
    fn the_status_dto_is_the_shape_the_frontend_replays() {
        let path = path_over(Some(Arc::new(NothingNewer)), Arc::new(FrozenClock), "0.1.0");
        let status = path
            .check_scheduled(&FIRST_SCHEDULED)
            .expect("a version is available");

        assert_eq!(
            serde_json::to_value(&status).expect("the status must serialize"),
            fixture()["updateStatus"]["available"]
        );
        assert_eq!(
            serde_json::to_value(path_over(None, Arc::new(FrozenClock), "0.1.0").status())
                .expect("the status must serialize"),
            fixture()["updateStatus"]["unavailable"]
        );
    }
}
