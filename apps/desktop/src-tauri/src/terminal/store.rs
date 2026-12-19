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
//! **Layout.** A terminal is a tree of panes (5.1): a leaf names the host
//! terminal one pane shows, and a split holds two children, side by side
//! (`vertical`, ⌘D) or stacked (`horizontal`, ⇧⌘D), and the share of the
//! first. A terminal's `id` names its sidebar row: it is the host terminal of
//! the pane it was started with, and it stays the row's name in a split once
//! that pane is closed out of it. An unsplit terminal is always exactly what
//! 4.1 wrote, `{ id, layout: { kind: "pane", id } }`, its id its one pane's:
//! a row left with one pane is written under that pane's id, because a
//! pre-5.1 build takes a terminal's id for its shell. The pane that had focus
//! is `focused`.
//!
//! **Downgrades.** The version stays 1, because a document without a split is
//! one a pre-5.1 build reads as it always did. A document holding a split is
//! not: a pre-5.1 build does not know the `split` kind, so it moves the whole
//! file aside as `terminals.invalid.json` and starts with no stored terminals
//! (the shells keep running in the host, unlisted). That is the price of
//! opening an older build after splitting, and it costs layout, never a shell.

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
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTerminalState {
    /// The terminal the project was last on, or `None` for Board.
    #[serde(default)]
    pub selected: Option<String>,
    /// In sidebar order.
    #[serde(default)]
    pub terminals: Vec<StoredTerminal>,
    /// The panes whose shell went with a crashed host while the app was open
    /// (LC-291a 10.10), each a leaf of one of `terminals`. The next launch
    /// brings them back stopped, offering a resume, rather than starting
    /// them again: after a crash a resume is offered, never automatic. A
    /// pre-10.10 build ignores it and relaunches them, as it always did.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stopped: Vec<String>,
}

/// One sidebar row.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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
    /// never starts again (3.9). Said of the pane `id` names; another pane
    /// of a split says it on its own leaf (5.1).
    #[serde(default)]
    pub dead: bool,
    pub layout: TerminalLayout,
    /// The pane that had focus (5.1), one of the layout's leaves. Absent
    /// means `id`'s, which is all an unsplit terminal has.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focused: Option<String>,
}

/// What a terminal's area shows (5.1): one pane, or a split of two.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TerminalLayout {
    /// One pane, showing the host terminal `id`.
    Pane {
        id: String,
        /// This pane's shell is dead (3.9), for a pane other than the
        /// terminal's own `id`, whose death the terminal's `dead` says.
        #[serde(default, skip_serializing_if = "is_false")]
        dead: bool,
    },
    /// Two panes or splits, side by side or stacked, `share` of the room
    /// going to `first`.
    Split {
        direction: SplitDirection,
        share: f64,
        first: Box<TerminalLayout>,
        second: Box<TerminalLayout>,
    },
}

/// Which way a split lays its two children out (iTerm2's words): `vertical`
/// puts them side by side with a vertical divider, `horizontal` stacks them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SplitDirection {
    Vertical,
    Horizontal,
}

fn is_false(value: &bool) -> bool {
    !*value
}

impl TerminalLayout {
    /// The host terminals the panes show, first to last.
    pub fn leaves(&self) -> Vec<&str> {
        match self {
            Self::Pane { id, .. } => vec![id.as_str()],
            Self::Split { first, second, .. } => {
                let mut ids = first.leaves();
                ids.extend(second.leaves());
                ids
            }
        }
    }

    /// Whether every split's share leaves both children some room.
    fn shares_fit(&self) -> bool {
        match self {
            Self::Pane { .. } => true,
            Self::Split {
                share,
                first,
                second,
                ..
            } => {
                share.is_finite()
                    && *share > 0.0
                    && *share < 1.0
                    && first.shares_fit()
                    && second.shares_fit()
            }
        }
    }
}

impl TerminalStoreDocument {
    /// Refuses a document the app could not read back: one of another
    /// version, a terminal or a pane listed twice, an unsplit terminal whose
    /// pane is not its own id (which a pre-5.1 build would misread), a
    /// focused pane its terminal does not hold, a split that leaves a child
    /// no room, or a stopped pane its project does not hold.
    fn check(&self) -> AppResult<()> {
        if self.version != STORE_VERSION {
            return Err(invalid(format!(
                "The terminal layout is version {}, and this LongClaw writes {STORE_VERSION}.",
                self.version
            )));
        }
        let mut seen = std::collections::HashSet::new();
        let mut rows = std::collections::HashSet::new();
        for state in self.projects.values() {
            for terminal in &state.terminals {
                if !rows.insert(terminal.id.as_str()) {
                    return Err(invalid(format!(
                        "The terminal {} is listed twice in the layout.",
                        terminal.id
                    )));
                }
                if let TerminalLayout::Pane { id, .. } = &terminal.layout {
                    if *id != terminal.id {
                        return Err(invalid(format!(
                            "The terminal {} shows the pane {id} alone, so it should be named for it.",
                            terminal.id
                        )));
                    }
                }
                let leaves = terminal.layout.leaves();
                if let Some(focused) = &terminal.focused {
                    if !leaves.contains(&focused.as_str()) {
                        return Err(invalid(format!(
                            "The terminal {} has focus on a pane it does not hold.",
                            terminal.id
                        )));
                    }
                }
                if !terminal.layout.shares_fit() {
                    return Err(invalid(format!(
                        "The terminal {} has a split that leaves a pane no room.",
                        terminal.id
                    )));
                }
                for leaf in leaves {
                    if !seen.insert(leaf) {
                        return Err(invalid(format!(
                            "The terminal {leaf} is listed twice in the layout."
                        )));
                    }
                }
            }
            for pane in &state.stopped {
                let held = state
                    .terminals
                    .iter()
                    .any(|terminal| terminal.layout.leaves().contains(&pane.as_str()));
                if !held {
                    return Err(invalid(format!(
                        "The terminal {pane} is stopped, but no terminal of its project shows it."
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
                            dead: false,
                        },
                        focused: None,
                    },
                    StoredTerminal {
                        id: "t2".to_owned(),
                        name: None,
                        ticket: Some("LC-7".to_owned()),
                        ticket_name: Some("LC-7 · Fix the build".to_owned()),
                        dead: true,
                        layout: TerminalLayout::Pane {
                            id: "t2".to_owned(),
                            dead: false,
                        },
                        focused: None,
                    },
                    StoredTerminal {
                        id: "t3".to_owned(),
                        name: None,
                        ticket: None,
                        ticket_name: None,
                        dead: false,
                        layout: TerminalLayout::Split {
                            direction: SplitDirection::Vertical,
                            share: 0.5,
                            first: Box::new(TerminalLayout::Pane {
                                id: "t3".to_owned(),
                                dead: false,
                            }),
                            second: Box::new(TerminalLayout::Split {
                                direction: SplitDirection::Horizontal,
                                share: 0.25,
                                first: Box::new(TerminalLayout::Pane {
                                    id: "t4".to_owned(),
                                    dead: false,
                                }),
                                second: Box::new(TerminalLayout::Pane {
                                    id: "t5".to_owned(),
                                    dead: true,
                                }),
                            }),
                        },
                        focused: Some("t4".to_owned()),
                    },
                ],
                stopped: vec!["t4".to_owned()],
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
                stopped: Vec::new(),
            },
        );
        assert!(store.write(twice).is_err());
        assert_eq!(store.read(), sample());
        assert_eq!(TerminalStore::load(dir.path()).read(), sample());
    }

    /// Pre-5.1 `terminals.json`, verbatim in shape: one pane per terminal,
    /// no `focused`, no leaf `dead`. 5.1 reads it unchanged.
    #[test]
    fn a_store_written_before_splits_reads_as_unsplit_terminals() {
        let document: TerminalStoreDocument = serde_json::from_value(serde_json::json!({
            "version": 1,
            "projects": { "p": { "selected": "t1", "terminals": [
                { "id": "t1", "name": null, "ticket": null, "ticketName": null,
                  "dead": true, "layout": { "kind": "pane", "id": "t1" } }
            ] } }
        }))
        .unwrap();
        document.check().unwrap();
        let terminal = &document.projects["p"].terminals[0];
        assert_eq!(terminal.layout.leaves(), vec!["t1"]);
        assert_eq!(terminal.focused, None);
        assert!(terminal.dead);
    }

    /// An unsplit terminal is written exactly as 4.1 wrote it, so a pre-5.1
    /// build goes on reading a store that holds no split.
    #[test]
    fn an_unsplit_terminal_is_written_as_a_pre_split_build_reads_it() {
        let json = serde_json::to_value(&sample().projects["project-1"].terminals[0]).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "id": "t1", "name": "dev server", "ticket": null, "ticketName": null,
                "dead": false, "layout": { "kind": "pane", "id": "t1" }
            })
        );
    }

    #[test]
    fn a_pane_listed_in_two_terminals_is_refused() {
        let dir = temp();
        let store = TerminalStore::load(dir.path());
        let mut twice = sample();
        twice.projects.insert(
            "project-2".to_owned(),
            ProjectTerminalState {
                selected: None,
                terminals: vec![StoredTerminal {
                    id: "t5".to_owned(),
                    name: None,
                    ticket: None,
                    ticket_name: None,
                    dead: false,
                    layout: TerminalLayout::Pane {
                        id: "t5".to_owned(),
                        dead: false,
                    },
                    focused: None,
                }],
                stopped: Vec::new(),
            },
        );
        assert!(store.write(twice).is_err());
    }

    /// A store written before 10.10 has no `stopped`, and reads as nothing
    /// stopped; one with nothing stopped is written without it, so a
    /// pre-10.10 build reads exactly what it wrote.
    #[test]
    fn a_store_with_nothing_stopped_reads_and_writes_without_it() {
        let document: TerminalStoreDocument = serde_json::from_value(serde_json::json!({
            "version": 1,
            "projects": { "p": { "selected": null, "terminals": [
                { "id": "t1", "name": null, "ticket": null, "ticketName": null,
                  "dead": false, "layout": { "kind": "pane", "id": "t1" } }
            ] } }
        }))
        .unwrap();
        document.check().unwrap();
        assert!(document.projects["p"].stopped.is_empty());
        let json = serde_json::to_value(&document.projects["p"]).unwrap();
        assert!(json.get("stopped").is_none());
    }

    #[test]
    fn a_stopped_pane_its_project_does_not_hold_is_refused() {
        let dir = temp();
        let store = TerminalStore::load(dir.path());
        let mut stray = sample();
        stray
            .projects
            .get_mut("project-1")
            .unwrap()
            .stopped
            .push("t9".to_owned());
        assert!(store.write(stray).is_err());
    }

    /// The pane a terminal was started with can be closed out of its split,
    /// and while it is still split the row keeps its id.
    #[test]
    fn a_split_whose_first_pane_was_closed_keeps_its_id() {
        let mut kept = sample();
        let terminal = &mut kept.projects.get_mut("project-1").unwrap().terminals[2];
        terminal.layout = TerminalLayout::Split {
            direction: SplitDirection::Horizontal,
            share: 0.25,
            first: Box::new(TerminalLayout::Pane {
                id: "t4".to_owned(),
                dead: false,
            }),
            second: Box::new(TerminalLayout::Pane {
                id: "t5".to_owned(),
                dead: true,
            }),
        };
        kept.check().unwrap();
    }

    /// Unsplit, a terminal's id is its pane's, or a pre-5.1 build would take
    /// the closed pane for its shell and leave the live one with no row.
    #[test]
    fn an_unsplit_terminal_named_for_another_pane_is_refused() {
        let mut stray = sample();
        let terminal = &mut stray.projects.get_mut("project-1").unwrap().terminals[2];
        terminal.layout = TerminalLayout::Pane {
            id: "t4".to_owned(),
            dead: false,
        };
        terminal.focused = None;
        assert!(stray.check().is_err());
    }

    #[test]
    fn focus_on_a_pane_the_terminal_does_not_hold_is_refused() {
        let mut stray = sample();
        stray.projects.get_mut("project-1").unwrap().terminals[2].focused = Some("t1".to_owned());
        assert!(stray.check().is_err());
    }

    #[test]
    fn a_split_that_leaves_a_pane_no_room_is_refused() {
        for share in [0.0, 1.0, -0.2, f64::NAN] {
            let mut squeezed = sample();
            if let TerminalLayout::Split { share: held, .. } =
                &mut squeezed.projects.get_mut("project-1").unwrap().terminals[2].layout
            {
                *held = share;
            }
            assert!(squeezed.check().is_err(), "share {share} was accepted");
        }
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
