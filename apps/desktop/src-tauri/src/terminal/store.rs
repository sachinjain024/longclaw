//! The `TerminalStore` (LC-291a 4.1; ticket § State, per machine; spec
//! § Modules): what the app needs to reopen exactly where it left off once its
//! shells have outlived it — each project's terminals in sidebar order, the
//! names people gave them, the ticket each was started from, its layout, and
//! the tab the project was last on.
//!
//! It is the machine's, not the project's, so it lives beside the registry in
//! Application Support as `terminals.json`, and **nothing goes in
//! `.longclaw/`**. The shells themselves, their screens and scrollback are the
//! host's; this holds only what the host does not know.
//!
//! The webview hands the document over whole and takes it back whole, as the
//! preferences do (ADR 0012), but the shape is typed here: it is an IPC
//! contract (`ipc-contract.json`, `terminalStore`), and a write that does not
//! fit it is refused rather than stored for the next launch to trip on.
//!
//! **Layout.** A terminal is one pane today, so its layout is one leaf naming
//! the host terminal it shows. Splits (5.1) add a second kind — two children
//! and the share each has — beside it, which is why a terminal carries a
//! layout at all rather than being one id.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

use crate::core::storage::atomic_write;
use crate::core::{AppError, AppResult, ErrorCode};

/// What a failed write says the human was doing.
const STORE_ACTION: &str = "Saving your terminals' layout";

/// The document's version. A file with another is moved aside, not read.
pub const STORE_VERSION: u32 = 1;

/// The whole store, keyed by project id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalStoreDocument {
    pub version: u32,
    #[serde(default)]
    pub projects: BTreeMap<String, ProjectTerminalState>,
}

impl Default for TerminalStoreDocument {
    fn default() -> Self {
        Self {
            version: STORE_VERSION,
            projects: BTreeMap::new(),
        }
    }
}

/// One project's terminals, and its last tab.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTerminalState {
    /// The terminal the project was last on, or `None` for Board.
    #[serde(default)]
    pub selected: Option<String>,
    /// In sidebar order.
    #[serde(default)]
    pub terminals: Vec<StoredTerminal>,
}

/// One sidebar row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredTerminal {
    pub id: String,
    /// The name a person gave it, which sticks (3.3).
    #[serde(default)]
    pub name: Option<String>,
    /// The ticket it was started from (3.7).
    #[serde(default)]
    pub ticket: Option<String>,
    /// The `KEY · title` name it was started with (3.7).
    #[serde(default)]
    pub ticket_name: Option<String>,
    /// Its shell ended while the project's folder could not be found, so it
    /// never starts again (3.9).
    #[serde(default)]
    pub dead: bool,
    pub layout: TerminalLayout,
}

/// What a terminal's area shows. One pane today; 5.1 adds splits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TerminalLayout {
    /// One pane, showing the host terminal `id`.
    Pane { id: String },
}

impl TerminalStoreDocument {
    /// Refuses a document the app could not read back: one of another
    /// version, or a terminal listed twice.
    fn check(&self) -> AppResult<()> {
        if self.version != STORE_VERSION {
            return Err(invalid(format!(
                "The terminal layout is version {}, and this LongClaw writes {STORE_VERSION}.",
                self.version
            )));
        }
        let mut seen = std::collections::HashSet::new();
        for state in self.projects.values() {
            for terminal in &state.terminals {
                if !seen.insert(terminal.id.as_str()) {
                    return Err(invalid(format!(
                        "The terminal {} is listed twice in the layout.",
                        terminal.id
                    )));
                }
            }
        }
        Ok(())
    }
}

fn invalid(message: String) -> AppError {
    AppError::new(ErrorCode::Internal, message, false)
}

pub struct TerminalStore {
    path: PathBuf,
    document: Mutex<TerminalStoreDocument>,
}

impl TerminalStore {
    /// Reads `terminals.json`, and **never fails**: the worst an unreadable
    /// file can cost is terminals that are not put back in their places,
    /// which is no reason to refuse to launch. A file that does not parse is
    /// moved aside rather than overwritten, as the preferences are.
    pub fn load(app_data_dir: &Path) -> Self {
        let path = app_data_dir.join("terminals.json");
        let _ = fs::create_dir_all(app_data_dir);
        let document = match fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice::<TerminalStoreDocument>(&bytes) {
                Ok(document) if document.check().is_ok() => document,
                _ => {
                    let _ = fs::rename(&path, path.with_extension("invalid.json"));
                    TerminalStoreDocument::default()
                }
            },
            Err(_) => TerminalStoreDocument::default(),
        };
        Self {
            path,
            document: Mutex::new(document),
        }
    }

    pub fn read(&self) -> TerminalStoreDocument {
        self.document.lock().clone()
    }

    /// Replaces the document. The lock is held across the file write, so the
    /// file and memory never disagree about which of two writes won.
    pub fn write(&self, document: TerminalStoreDocument) -> AppResult<()> {
        document.check()?;
        let mut held = self.document.lock();
        let bytes = serde_json::to_vec_pretty(&document).map_err(|error| {
            invalid(format!(
                "The terminal layout could not be serialized: {error}"
            ))
        })?;
        atomic_write(STORE_ACTION, &self.path, &bytes)?;
        *held = document;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde_json::Value;

    use super::*;

    fn temp() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    fn fixture() -> TerminalStoreDocument {
        let fixture: Value =
            serde_json::from_str(include_str!("../../tests/fixtures/ipc-contract.json"))
                .expect("IPC contract fixture must be valid JSON");
        serde_json::from_value(fixture["terminalStore"].clone()).expect("the fixture is a store")
    }

    fn sample() -> TerminalStoreDocument {
        let mut projects = BTreeMap::new();
        projects.insert(
            "project-1".to_owned(),
            ProjectTerminalState {
                selected: Some("t1".to_owned()),
                terminals: vec![
                    StoredTerminal {
                        id: "t1".to_owned(),
                        name: Some("dev server".to_owned()),
                        ticket: None,
                        ticket_name: None,
                        dead: false,
                        layout: TerminalLayout::Pane {
                            id: "t1".to_owned(),
                        },
                    },
                    StoredTerminal {
                        id: "t2".to_owned(),
                        name: None,
                        ticket: Some("LC-7".to_owned()),
                        ticket_name: Some("LC-7 · Fix the build".to_owned()),
                        dead: true,
                        layout: TerminalLayout::Pane {
                            id: "t2".to_owned(),
                        },
                    },
                ],
            },
        );
        TerminalStoreDocument {
            version: STORE_VERSION,
            projects,
        }
    }

    #[test]
    fn json_contract_terminal_store() {
        assert_eq!(
            fixture(),
            sample(),
            "the terminal store's JSON contract changed"
        );
        let fixture: Value =
            serde_json::from_str(include_str!("../../tests/fixtures/ipc-contract.json")).unwrap();
        assert_eq!(
            serde_json::to_value(sample()).unwrap(),
            fixture["terminalStore"]
        );
    }

    #[test]
    fn a_first_launch_reads_an_empty_store() {
        let dir = temp();
        let store = TerminalStore::load(dir.path());
        assert_eq!(store.read(), TerminalStoreDocument::default());
    }

    #[test]
    fn what_is_written_is_what_the_next_launch_reads() {
        let dir = temp();
        TerminalStore::load(dir.path()).write(sample()).unwrap();
        assert_eq!(TerminalStore::load(dir.path()).read(), sample());
        // In Application Support, and nowhere else.
        assert!(dir.path().join("terminals.json").is_file());
    }

    #[test]
    fn a_file_that_does_not_parse_is_moved_aside_not_overwritten() {
        let dir = temp();
        fs::write(dir.path().join("terminals.json"), b"{ not json").unwrap();
        let store = TerminalStore::load(dir.path());
        assert_eq!(store.read(), TerminalStoreDocument::default());
        assert_eq!(
            fs::read(dir.path().join("terminals.invalid.json")).unwrap(),
            b"{ not json"
        );
    }

    #[test]
    fn a_file_of_another_version_is_moved_aside() {
        let dir = temp();
        let mut other = sample();
        other.version = 2;
        fs::write(
            dir.path().join("terminals.json"),
            serde_json::to_vec(&other).unwrap(),
        )
        .unwrap();
        assert_eq!(
            TerminalStore::load(dir.path()).read(),
            TerminalStoreDocument::default()
        );
        assert!(dir.path().join("terminals.invalid.json").is_file());
    }

    #[test]
    fn a_layout_this_version_does_not_know_is_not_read() {
        let dir = temp();
        let mut json = serde_json::to_value(sample()).unwrap();
        json["projects"]["project-1"]["terminals"][0]["layout"] =
            serde_json::json!({ "kind": "hologram" });
        fs::write(
            dir.path().join("terminals.json"),
            serde_json::to_vec(&json).unwrap(),
        )
        .unwrap();
        assert_eq!(
            TerminalStore::load(dir.path()).read(),
            TerminalStoreDocument::default()
        );
    }

    #[test]
    fn a_write_that_lists_a_terminal_twice_is_refused_and_changes_nothing() {
        let dir = temp();
        let store = TerminalStore::load(dir.path());
        store.write(sample()).unwrap();
        let mut twice = sample();
        let again = twice.projects["project-1"].terminals[0].clone();
        twice.projects.insert(
            "project-2".to_owned(),
            ProjectTerminalState {
                selected: None,
                terminals: vec![again],
            },
        );
        assert!(store.write(twice).is_err());
        assert_eq!(store.read(), sample());
        assert_eq!(TerminalStore::load(dir.path()).read(), sample());
    }

    #[test]
    fn absent_optional_fields_read_as_empty() {
        let document: TerminalStoreDocument = serde_json::from_value(serde_json::json!({
            "version": 1,
            "projects": {
                "p": { "terminals": [ { "id": "t9", "layout": { "kind": "pane", "id": "t9" } } ] }
            }
        }))
        .unwrap();
        let terminal = &document.projects["p"].terminals[0];
        assert_eq!(terminal.name, None);
        assert!(!terminal.dead);
        assert_eq!(document.projects["p"].selected, None);
    }
}
