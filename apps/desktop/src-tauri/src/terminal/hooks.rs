//! The agent hook installer (LC-291a 6.2; spec § Agents and § Modules;
//! ticket § Agent integration).
//!
//! When LongClaw finds an agent it has an adapter for, it merges its hook
//! into that agent's own settings file, with no notice and no prompt. The
//! hook is `longclaw terminal agent-event` by the app's own absolute path
//! (`hook.rs` in the host's crate), and it tells the terminal host what the
//! agent in a terminal is doing.
//!
//! **One adapter per agent:** the file, where in it the hook goes, and which
//! of the agent's events it is registered for. Everything else is shared:
//!
//! - **Merge, never replace.** Everything else in the file is kept as it was,
//!   other tools' hooks included, with its keys in their order and its
//!   indentation. LongClaw's own entries are the ones whose command is a
//!   `longclaw` at an absolute path running `terminal agent-event`, so an
//!   entry from an older copy of the app is found and moved to this one.
//! - **Checked and repaired** on every launch and whenever the file changes
//!   while the app runs ([`watch`]): a missing or edited hook is put back,
//!   duplicates go, and at launch a path to another copy of the app is
//!   rewritten. While the app runs, another copy's entry is left as it is
//!   while that copy's `longclaw` is still there, so two copies open at once
//!   do not rewrite each other's in turn ([`AgentHooks::repair`]). An entry
//!   that is already right is not rewritten, and a file that is already
//!   right is not written at all.
//! - **A backup before LongClaw's first write**, beside the file, as
//!   `<file>.longclaw-backup`: the file as the user had it, which a later
//!   write never replaces with one LongClaw had already edited.
//! - **A file that is not valid JSON is never rewritten.** It is left alone,
//!   and Settings → Agents says so; the next check after it is fixed adds the
//!   hook.
//! - **A switch turned off is never undone by a check.** Turning one off
//!   removes LongClaw's entries and nothing else; the switch is kept in
//!   `agent-hooks.json` in Application Support.
//! - **A symlinked settings file is written through**, so a dotfiles
//!   repository keeps its link.
//!
//! Only the app edits agents' settings; the host never does.

use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use notify::{RecursiveMode, Watcher};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::json::Json;
use crate::core::storage::atomic_write;
use crate::core::{AppError, AppResult, ErrorCode};

/// An agent Settings → Agents lists: the five LongClaw has a hook for, and
/// Cursor, which it lists without one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentId {
    Claude,
    Codex,
    Grok,
    Gemini,
    Antigravity,
    Cursor,
}

impl AgentId {
    /// The `--agent` of the hook's command.
    fn name(self) -> &'static str {
        match self {
            AgentId::Claude => "claude",
            AgentId::Codex => "codex",
            AgentId::Grok => "grok",
            AgentId::Gemini => "gemini",
            AgentId::Antigravity => "antigravity",
            AgentId::Cursor => "cursor",
        }
    }
}

/// Where in its file an agent keeps its hooks.
#[derive(Debug, Clone, Copy)]
enum Shape {
    /// Claude Code's shape, which Codex, Grok and Gemini CLI share: a
    /// top-level `hooks` object from each event's name to a list of groups,
    /// each with its own `hooks` list of commands.
    Events,
    /// Antigravity's: the top level maps a hook set's name to its events, and
    /// LongClaw's set is the one under this key.
    Set(&'static str),
}

/// One agent's adapter (spec § Agents, the table).
#[derive(Debug)]
struct Adapter {
    agent: AgentId,
    /// The settings file, from the home folder.
    file: &'static str,
    /// The agent is installed when any of these exists, from the home folder:
    /// each agent makes its folder the first time it runs.
    installed: &'static [&'static str],
    /// The events the hook is registered for, in the agent's own names
    /// (`hook.rs` maps them). Each with a _needs you_ also has the event
    /// after a tool runs, which is _working_ again: a tool that ran was let
    /// through, so an approval is no longer waiting (10.6). It has no
    /// matcher on purpose: any tool can be the one that asked, so a matcher
    /// would leave the bell up after some tool or name them all (11.4).
    events: &'static [&'static str],
    shape: Shape,
    /// The file is LongClaw's alone (Grok's `hooks/longclaw.json`), so
    /// turning the switch off deletes it once nothing else is in it.
    own_file: bool,
}

const ADAPTERS: [Adapter; 5] = [
    Adapter {
        agent: AgentId::Claude,
        file: ".claude/settings.json",
        installed: &[".claude"],
        events: &[
            "SessionStart",
            "SessionEnd",
            "UserPromptSubmit",
            "Stop",
            "Notification",
            "PostToolUse",
            "PostToolUseFailure",
        ],
        shape: Shape::Events,
        own_file: false,
    },
    // Codex has no `Notification`: a tool waiting on approval is its
    // `PermissionRequest`. It asks the person to review a new hook once. Its
    // `PostToolUse` also follows a command that failed, so it has no
    // `PostToolUseFailure`.
    Adapter {
        agent: AgentId::Codex,
        file: ".codex/hooks.json",
        installed: &[".codex"],
        events: &[
            "SessionStart",
            "SessionEnd",
            "UserPromptSubmit",
            "Stop",
            "PermissionRequest",
            "PostToolUse",
        ],
        shape: Shape::Events,
        own_file: false,
    },
    Adapter {
        agent: AgentId::Grok,
        file: ".grok/hooks/longclaw.json",
        installed: &[".grok"],
        events: &[
            "SessionStart",
            "SessionEnd",
            "UserPromptSubmit",
            "Stop",
            "Notification",
            "PostToolUse",
            "PostToolUseFailure",
        ],
        shape: Shape::Events,
        own_file: true,
    },
    // `~/.gemini` alone may be Antigravity's, so Gemini CLI is known by its
    // own settings file.
    Adapter {
        agent: AgentId::Gemini,
        file: ".gemini/settings.json",
        installed: &[".gemini/settings.json"],
        events: &[
            "SessionStart",
            "SessionEnd",
            "BeforeAgent",
            "AfterAgent",
            "Notification",
            "AfterTool",
        ],
        shape: Shape::Events,
        own_file: false,
    },
    // Antigravity reports a turn and nothing else: no session end, no
    // needs-you event.
    Adapter {
        agent: AgentId::Antigravity,
        file: ".gemini/config/hooks.json",
        installed: &[".gemini/antigravity-cli", ".gemini/config"],
        events: &["SessionStart", "PreInvocation", "Stop"],
        shape: Shape::Set("longclaw"),
        own_file: false,
    },
];

/// Cursor is listed without a switch until its terminal agent is confirmed to
/// run hooks; this folder says it is installed.
const CURSOR_FOLDER: &str = ".cursor";

/// The switches, in Application Support.
pub const SWITCHES_FILE: &str = "agent-hooks.json";

/// The event a check after a file change is told to the webview by, so an
/// open Settings → Agents follows it.
pub const EVENT_NAME: &str = "longclaw://agent-hooks";

/// What a backup is called beside the file it keeps.
pub const BACKUP_SUFFIX: &str = ".longclaw-backup";

/// One row of Settings → Agents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentHookRow {
    pub agent: AgentId,
    /// Whether LongClaw has a hook for it (all but Cursor).
    pub hookable: bool,
    pub installed: bool,
    /// The switch: on unless the person turned it off.
    pub on: bool,
    /// The settings file as Settings names it: `~/.claude/settings.json`.
    pub file: Option<String>,
    /// The file is not valid JSON, so it was left alone.
    pub unreadable: bool,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Switches {
    version: u32,
    /// The agents whose switch is off.
    #[serde(default)]
    off: BTreeSet<AgentId>,
}

/// What a check did to one agent's file.
#[derive(Debug, PartialEq, Eq)]
enum Outcome {
    NotInstalled,
    /// Not valid JSON, or not a shape LongClaw can merge into: left alone.
    Unreadable,
    /// Already right; nothing written.
    Kept,
    Written,
}

/// The installer, managed by the app.
pub struct AgentHooks {
    home: Option<PathBuf>,
    /// The hook's command line up to `--agent`, or `None` when this build has
    /// no `longclaw` beside it to point at; then nothing is added, though a
    /// switch turned off still removes.
    command: Option<String>,
    switches_path: PathBuf,
    /// The switches, and the lock every check is made under, so a launch
    /// check, a file change and a switch never edit one file at once.
    switches: Mutex<Switches>,
}

impl AgentHooks {
    /// The installer for this user and this copy of the app: the hook points
    /// at the `longclaw` beside the running binary, so it follows the app
    /// when the app moves or updates. A debug build points it at its own
    /// `longclaw` too, unless [`DEV_HOOKS_ENV`] is `0` ([`hook_target`]).
    pub fn for_this_app(app_data_dir: &Path) -> Self {
        let beside = std::env::current_exe()
            .ok()
            .and_then(|exe| fs::canonicalize(exe).ok())
            .and_then(|exe| exe.parent().map(|dir| dir.join("longclaw")))
            .filter(|path| path.is_file());
        let longclaw = hook_target(
            beside,
            cfg!(debug_assertions),
            std::env::var_os(DEV_HOOKS_ENV).as_deref(),
        );
        AgentHooks::new(
            longclaw_terminal_host::pty::home(),
            longclaw.as_deref(),
            app_data_dir,
        )
    }

    pub fn new(home: Option<PathBuf>, longclaw: Option<&Path>, app_data_dir: &Path) -> Self {
        let switches_path = app_data_dir.join(SWITCHES_FILE);
        let switches = fs::read(&switches_path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        AgentHooks {
            home,
            command: longclaw.map(|path| format!("{} terminal agent-event", shell_quote(path))),
            switches_path,
            switches: Mutex::new(switches),
        }
    }

    /// Check and repair every agent's hook at launch, and say where each
    /// stands. A hook pointing at another copy of the app becomes this
    /// copy's: the app that launched last is the one the path follows.
    pub fn check(&self) -> Vec<AgentHookRow> {
        let switches = self.switches.lock();
        self.rows(&switches, None, Claim::Take)
    }

    /// Check and repair every agent's hook while the app runs — a settings
    /// file changed, or the pane opened — and say where each stands. A hook
    /// pointing at another copy of the app that is still there is left as
    /// it is: two copies open at once would otherwise rewrite each other's
    /// hook every time the other wrote it.
    pub fn repair(&self) -> Vec<AgentHookRow> {
        let switches = self.switches.lock();
        self.rows(&switches, None, Claim::Share)
    }

    /// Turn `agent`'s switch on or off, add or remove its hook, and say where
    /// every agent stands.
    pub fn set(&self, agent: AgentId, on: bool) -> AppResult<Vec<AgentHookRow>> {
        if !ADAPTERS.iter().any(|adapter| adapter.agent == agent) {
            return Err(AppError::new(
                ErrorCode::PermissionDenied,
                "LongClaw can't add a hook to that agent yet.",
                false,
            ));
        }
        let mut switches = self.switches.lock();
        if on {
            switches.off.remove(&agent);
        } else {
            switches.off.insert(agent);
        }
        switches.version = 1;
        let bytes = serde_json::to_vec_pretty(&*switches).map_err(|error| {
            AppError::new(ErrorCode::Io, format!("{SWITCHES_ACTION}: {error}"), true)
        })?;
        atomic_write(SWITCHES_ACTION, &self.switches_path, &bytes)?;
        Ok(self.rows(&switches, Some(agent), Claim::Take))
    }

    /// The settings files a change to which is worth a check.
    pub fn watched_files(&self) -> Vec<PathBuf> {
        let Some(home) = &self.home else {
            return Vec::new();
        };
        ADAPTERS
            .iter()
            .map(|adapter| written_path(&home.join(adapter.file)))
            .collect()
    }

    /// Every row, reconciling each installed agent's file (only `only`'s,
    /// when given: a switch changes one).
    fn rows(&self, switches: &Switches, only: Option<AgentId>, claim: Claim) -> Vec<AgentHookRow> {
        let mut rows: Vec<AgentHookRow> = ADAPTERS
            .iter()
            .map(|adapter| {
                let on = !switches.off.contains(&adapter.agent);
                let outcome = match &self.home {
                    None => Outcome::NotInstalled,
                    Some(home) if only.is_none_or(|agent| agent == adapter.agent) => {
                        reconcile(adapter, home, self.command.as_deref(), on, claim)
                    }
                    Some(home) => look(adapter, home),
                };
                AgentHookRow {
                    agent: adapter.agent,
                    hookable: true,
                    installed: outcome != Outcome::NotInstalled,
                    on,
                    file: Some(format!("~/{}", adapter.file)),
                    unreadable: outcome == Outcome::Unreadable,
                }
            })
            .collect();
        rows.push(AgentHookRow {
            agent: AgentId::Cursor,
            hookable: false,
            installed: self
                .home
                .as_ref()
                .is_some_and(|home| home.join(CURSOR_FOLDER).exists()),
            on: false,
            file: None,
            unreadable: false,
        });
        rows
    }
}

const SWITCHES_ACTION: &str = "Saving the agents' switches";

/// Set to `0` to keep a debug build from installing its hooks (19.2).
pub const DEV_HOOKS_ENV: &str = "LONGCLAW_DEV_AGENT_HOOKS";

/// The `longclaw` the hooks point at, given the one beside the running
/// binary. A debug build — `npm run dev`, from any worktree — installs them
/// as a release build does (19.2, reversing 10.4's default), pointed at its
/// own `target/debug/longclaw`, so the statuses can be seen while developing.
/// Those hooks go stale when the worktree goes, until the next launch of any
/// copy points them at its own. `opt_out` set to `0` points them at nothing:
/// the build adds no hook and moves none, though a switch turned off still
/// removes.
fn hook_target(
    beside: Option<PathBuf>,
    debug_build: bool,
    opt_out: Option<&OsStr>,
) -> Option<PathBuf> {
    if debug_build && opt_out == Some(OsStr::new("0")) {
        return None;
    }
    beside
}

/// Whose hook a check leaves in a file that holds another copy's.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Claim {
    /// This copy's, in place of any other: at launch, and on a switch.
    Take,
    /// Another copy's, while its `longclaw` is still there; this copy's
    /// otherwise.
    Share,
}

/// Whether `adapter`'s agent is installed, and its file readable, without
/// changing anything.
fn look(adapter: &Adapter, home: &Path) -> Outcome {
    if !installed(adapter, home) {
        return Outcome::NotInstalled;
    }
    match read(&written_path(&home.join(adapter.file))) {
        Read::Unreadable => Outcome::Unreadable,
        _ => Outcome::Kept,
    }
}

fn installed(adapter: &Adapter, home: &Path) -> bool {
    adapter
        .installed
        .iter()
        .any(|path| home.join(path).exists())
}

/// The file a write lands in: through a symlink, to what it points at, so a
/// settings file kept in a dotfiles repository keeps its link.
fn written_path(path: &Path) -> PathBuf {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
        }
        _ => path.to_path_buf(),
    }
}

enum Read {
    Missing,
    Unreadable,
    Document { bytes: Vec<u8>, json: Json },
}

fn read(path: &Path) -> Read {
    match fs::read(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Read::Missing,
        Err(_) => Read::Unreadable,
        Ok(bytes) if bytes.iter().all(u8::is_ascii_whitespace) => Read::Document {
            bytes,
            json: Json::Object(Vec::new()),
        },
        Ok(bytes) => match serde_json::from_slice::<Json>(&bytes) {
            Ok(json @ Json::Object(_)) => Read::Document { bytes, json },
            _ => Read::Unreadable,
        },
    }
}

/// Bring `adapter`'s file to what the switch says: LongClaw's hook in it once
/// when `on`, nowhere in it when off.
fn reconcile(
    adapter: &Adapter,
    home: &Path,
    command: Option<&str>,
    on: bool,
    claim: Claim,
) -> Outcome {
    if !installed(adapter, home) {
        return Outcome::NotInstalled;
    }
    let path = written_path(&home.join(adapter.file));
    let (original, document) = match read(&path) {
        Read::Unreadable => return Outcome::Unreadable,
        Read::Missing if !on || command.is_none() => return Outcome::Kept,
        Read::Missing => (None, Json::Object(Vec::new())),
        Read::Document { bytes, json } => (Some(bytes), json),
    };
    let wanted = match (on, command) {
        (true, Some(command)) => {
            let command = match claim {
                Claim::Take => None,
                Claim::Share => other_live_copy(&document, command, adapter.agent),
            }
            .unwrap_or_else(|| command.to_owned());
            Some(handler(&command, adapter.agent))
        }
        // On, with no `longclaw` to point at: leave whatever is there.
        (true, None) => return Outcome::Kept,
        (false, _) => None,
    };
    let edited = match adapter.shape {
        Shape::Events => edit_events(&document, adapter.events, wanted.as_ref()),
        Shape::Set(name) => edit_set(&document, name, adapter.events, wanted.as_ref()),
    };
    let Some(next) = edited else {
        return Outcome::Unreadable;
    };
    if next == document {
        return Outcome::Kept;
    }
    let written = if adapter.own_file && next == Json::Object(Vec::new()) {
        // Nothing but LongClaw's was in its own file.
        fs::remove_file(&path).or_else(|error| match error.kind() {
            io::ErrorKind::NotFound => Ok(()),
            _ => Err(error),
        })
    } else {
        write(&path, original.as_deref(), &next)
    };
    match written {
        Ok(()) => Outcome::Written,
        Err(error) => {
            // Said nowhere but the log: the next check tries again, and the
            // file is as it was.
            eprintln!(
                "longclaw: the {} hook was not written to {}: {error}",
                adapter.agent.name(),
                path.display()
            );
            Outcome::Kept
        }
    }
}

/// The hook command, less its `--agent`, of another copy of the app whose
/// `longclaw` is still there, when `document` holds one for `agent` and does
/// not hold this copy's (`command`). The first such, in the file's order.
fn other_live_copy(document: &Json, command: &str, agent: AgentId) -> Option<String> {
    let suffix = format!(" --agent {}", agent.name());
    let mut found = Vec::new();
    commands_in(document, &mut found);
    let ours: Vec<&str> = found
        .iter()
        .filter(|line| is_our_command(line))
        .filter_map(|line| line.strip_suffix(suffix.as_str()))
        .collect();
    if ours.contains(&command) {
        return None;
    }
    ours.into_iter()
        .find(|base| our_program(base).is_some_and(|program| program.is_file()))
        .map(str::to_owned)
}

/// Every hook command anywhere in `document`, in order.
fn commands_in<'a>(document: &'a Json, found: &mut Vec<&'a str>) {
    match document {
        Json::Object(members) => {
            for (key, value) in members {
                match (key.as_str(), value) {
                    ("command", Json::String(command)) => found.push(command),
                    _ => commands_in(value, found),
                }
            }
        }
        Json::Array(items) => items.iter().for_each(|item| commands_in(item, found)),
        _ => {}
    }
}

/// LongClaw's hook for `agent`: one command.
fn handler(command: &str, agent: AgentId) -> Json {
    Json::object(vec![
        ("type", Json::str("command")),
        (
            "command",
            Json::String(format!("{command} --agent {}", agent.name())),
        ),
    ])
}

/// The group LongClaw adds under an event: its command alone, with no
/// matcher, so it hears every occurrence.
fn our_group(handler: &Json) -> Json {
    Json::object(vec![("hooks", Json::Array(vec![handler.clone()]))])
}

/// `document` with LongClaw's hook under each of `events` once when `wanted`
/// is given, and nowhere else. `None` when its `hooks` is not an object.
fn edit_events(document: &Json, events: &[&str], wanted: Option<&Json>) -> Option<Json> {
    let Json::Object(members) = document else {
        return None;
    };
    let mut members = members.clone();
    let at = members.iter().position(|(key, _)| key == "hooks");
    let before = match at {
        Some(at) => match &members[at].1 {
            Json::Object(map) => map.clone(),
            _ => return None,
        },
        None => Vec::new(),
    };
    let after = edit_event_map(&before, events, wanted);
    match at {
        // Emptied by taking LongClaw's out: it goes, as it came.
        Some(at) if after.is_empty() && !before.is_empty() => {
            members.remove(at);
        }
        Some(at) => members[at].1 = Json::Object(after),
        None if after.is_empty() => {}
        None => members.push(("hooks".to_owned(), Json::Object(after))),
    }
    Some(Json::Object(members))
}

/// Antigravity's file: LongClaw's set under `name`, exactly as it should be,
/// and LongClaw's command taken out of every other set.
fn edit_set(document: &Json, name: &str, events: &[&str], wanted: Option<&Json>) -> Option<Json> {
    let Json::Object(members) = document else {
        return None;
    };
    let ours = wanted.map(|handler| {
        Json::Object(
            events
                .iter()
                .map(|event| ((*event).to_owned(), Json::Array(vec![our_group(handler)])))
                .collect(),
        )
    });
    let mut out = Vec::new();
    let mut placed = false;
    for (key, value) in members {
        if key == name {
            if let (Some(ours), false) = (&ours, placed) {
                out.push((key.clone(), ours.clone()));
                placed = true;
            }
            continue;
        }
        let value = match value {
            Json::Object(set) => Json::Object(edit_event_map(set, &[], None)),
            other => other.clone(),
        };
        out.push((key.clone(), value));
    }
    if let (Some(ours), false) = (ours, placed) {
        out.push((name.to_owned(), ours));
    }
    Some(Json::Object(out))
}

/// An events map with LongClaw's group under each of `events` once when
/// `wanted` is given, and every other LongClaw command taken out. A group or
/// an event left empty by taking LongClaw's out goes with it; one that was
/// empty already, or is a shape this does not know, is left as it was.
fn edit_event_map(
    map: &[(String, Json)],
    events: &[&str],
    wanted: Option<&Json>,
) -> Vec<(String, Json)> {
    let group = wanted.map(our_group);
    let mut placed: BTreeSet<String> = BTreeSet::new();
    let mut out = Vec::new();
    for (event, groups) in map {
        let Json::Array(groups) = groups else {
            out.push((event.clone(), groups.clone()));
            continue;
        };
        let want_here =
            group.is_some() && events.contains(&event.as_str()) && !placed.contains(event);
        let mut kept = false;
        let mut removed = false;
        let mut next = Vec::new();
        for one in groups {
            // The first group that is exactly LongClaw's stays where it is.
            if want_here && !kept && Some(one) == group.as_ref() {
                kept = true;
                next.push(one.clone());
                continue;
            }
            match without_ours(one) {
                Some(Some(stripped)) => {
                    removed = true;
                    next.push(stripped);
                }
                Some(None) => removed = true,
                None => next.push(one.clone()),
            }
        }
        if want_here {
            placed.insert(event.clone());
            if !kept {
                next.push(group.clone().expect("wanted"));
            }
        }
        if next.is_empty() && removed {
            continue;
        }
        out.push((event.clone(), Json::Array(next)));
    }
    if let Some(group) = &group {
        for event in events {
            if !placed.contains(*event) {
                out.push(((*event).to_owned(), Json::Array(vec![group.clone()])));
            }
        }
    }
    out
}

/// A group with LongClaw's commands taken out: `None` when it had none,
/// `Some(None)` when nothing else was in it.
fn without_ours(group: &Json) -> Option<Option<Json>> {
    let Json::Object(members) = group else {
        return None;
    };
    let at = members.iter().position(|(key, _)| key == "hooks")?;
    let Json::Array(handlers) = &members[at].1 else {
        return None;
    };
    let kept: Vec<Json> = handlers.iter().filter(|h| !is_ours(h)).cloned().collect();
    if kept.len() == handlers.len() {
        return None;
    }
    if kept.is_empty() {
        return Some(None);
    }
    let mut members = members.clone();
    members[at].1 = Json::Array(kept);
    Some(Some(Json::Object(members)))
}

fn is_ours(handler: &Json) -> bool {
    handler
        .get("command")
        .and_then(Json::as_str)
        .is_some_and(is_our_command)
}

/// Whether a hook's command is LongClaw's: a `longclaw` at an absolute path,
/// from any copy of the app, running `terminal agent-event`.
pub fn is_our_command(command: &str) -> bool {
    our_program(command).is_some()
}

/// The `longclaw` a LongClaw hook command runs, when `command` is one.
fn our_program(command: &str) -> Option<PathBuf> {
    let command = command.trim_start();
    let (program, rest) = if let Some(quoted) = command.strip_prefix('\'') {
        // Single-quoted as `shell_quote` writes it: `'\''` is a quote.
        let mut program = String::new();
        let mut rest = quoted;
        loop {
            let end = rest.find('\'')?;
            program.push_str(&rest[..end]);
            rest = &rest[end + 1..];
            match rest.strip_prefix("\\''") {
                Some(after) => {
                    program.push('\'');
                    rest = after;
                }
                None => break,
            }
        }
        (program, rest)
    } else if let Some(quoted) = command.strip_prefix('"') {
        let end = quoted.find('"')?;
        (quoted[..end].to_owned(), &quoted[end + 1..])
    } else {
        let end = command.find(char::is_whitespace).unwrap_or(command.len());
        (command[..end].to_owned(), &command[end..])
    };
    let program = PathBuf::from(program);
    let ours = program.is_absolute()
        && program.file_name().is_some_and(|name| name == "longclaw")
        && rest
            .split_whitespace()
            .take(2)
            .eq(["terminal", "agent-event"]);
    ours.then_some(program)
}

/// `path` as one word of a shell command: as it is when it needs no quoting,
/// single-quoted otherwise.
fn shell_quote(path: &Path) -> String {
    let text = path.to_string_lossy();
    let plain = !text.is_empty()
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "/._-+@%,:=".contains(c));
    if plain {
        text.into_owned()
    } else {
        format!("'{}'", text.replace('\'', "'\\''"))
    }
}

/// The indentation `bytes` was written with: the first indented line's, or
/// two spaces.
fn indent_of(bytes: Option<&[u8]>) -> Vec<u8> {
    bytes
        .and_then(|bytes| {
            bytes
                .split(|&byte| byte == b'\n')
                .skip(1)
                .map(|line| {
                    line.iter()
                        .take_while(|&&byte| byte == b' ' || byte == b'\t')
                        .copied()
                        .collect::<Vec<u8>>()
                })
                .find(|indent| !indent.is_empty())
        })
        .unwrap_or_else(|| b"  ".to_vec())
}

/// Write `document` over `path`: the bytes it held first to the backup,
/// then a sibling file with the original's permissions, renamed into place.
///
/// The backup is the file as the user had it before LongClaw edited it, so
/// it is written only when there is none yet, or when the file holds no
/// LongClaw hook — the user's own, again, after a switch took LongClaw's
/// out. A file LongClaw has already edited never replaces it.
fn write(path: &Path, original: Option<&[u8]>, document: &Json) -> io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::other("a settings file needs a folder"))?;
    fs::create_dir_all(parent)?;
    let mode = fs::metadata(path)
        .map(|meta| meta.permissions().mode() & 0o7777)
        .unwrap_or(0o644);
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    if let Some(bytes) = original {
        // The backup may hold what the settings hold — an API key in an
        // `env` — so it is the user's alone.
        let backup = parent.join(format!("{name}{BACKUP_SUFFIX}"));
        let users_own = match serde_json::from_slice::<Json>(bytes) {
            Ok(json) => {
                let mut found = Vec::new();
                commands_in(&json, &mut found);
                !found.iter().any(|command| is_our_command(command))
            }
            Err(_) => false,
        };
        if users_own || !backup.exists() {
            let mut file = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(&backup)?;
            file.write_all(bytes)?;
            file.sync_all()?;
        }
    }
    let mut bytes = document.to_pretty(&indent_of(original));
    if original.is_none_or(|bytes| bytes.ends_with(b"\n")) {
        bytes.push(b'\n');
    }
    let temporary = parent.join(format!(".{name}.longclaw-{}.tmp", Uuid::new_v4()));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&temporary)?;
        file.write_all(&bytes)?;
        file.set_permissions(fs::Permissions::from_mode(mode))?;
        file.sync_all()?;
        fs::rename(&temporary, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

/// How long a check waits after a file changes, so a burst of writes — an
/// editor's save, an agent's own — is one check.
const SETTLE: Duration = Duration::from_millis(400);

/// Check again whenever one of the agents' settings files changes while the
/// app runs, and hand each check's rows to `changed`. The folders watched are
/// the ones that exist at launch: an agent installed while the app is open is
/// hooked at the next launch.
pub fn watch(hooks: Arc<AgentHooks>, changed: impl Fn(Vec<AgentHookRow>) + Send + 'static) {
    let files = hooks.watched_files();
    let folders: BTreeSet<PathBuf> = files
        .iter()
        .filter_map(|file| file.parent().map(Path::to_path_buf))
        .filter(|folder| folder.is_dir())
        .collect();
    if folders.is_empty() {
        return;
    }
    let (send, receive) = mpsc::channel::<()>();
    let watched = files.clone();
    let watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let Ok(event) = event else {
            return;
        };
        if event.paths.iter().any(|path| watched.contains(path)) {
            let _ = send.send(());
        }
    });
    let Ok(mut watcher) = watcher else {
        return;
    };
    for folder in &folders {
        let _ = watcher.watch(folder, RecursiveMode::NonRecursive);
    }
    thread::spawn(move || {
        // The watcher lives as long as this thread, which is the app's.
        let _watcher = watcher;
        while receive.recv().is_ok() {
            while receive.recv_timeout(SETTLE).is_ok() {}
            changed(hooks.repair());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    const LONGCLAW: &str = "/Applications/LongClaw.app/Contents/MacOS/longclaw";

    struct Fixture {
        _temp: tempfile::TempDir,
        home: PathBuf,
        data: PathBuf,
    }

    fn fixture(installed: &[&str]) -> Fixture {
        let temp = tempfile::tempdir().unwrap();
        let home = temp.path().join("home");
        let data = temp.path().join("data");
        fs::create_dir_all(&data).unwrap();
        for folder in installed {
            fs::create_dir_all(home.join(folder)).unwrap();
        }
        Fixture {
            _temp: temp,
            home,
            data,
        }
    }

    impl Fixture {
        fn hooks(&self, longclaw: &str) -> AgentHooks {
            AgentHooks::new(
                Some(self.home.clone()),
                Some(Path::new(longclaw)),
                &self.data,
            )
        }

        fn json(&self, file: &str) -> Value {
            serde_json::from_slice(&fs::read(self.home.join(file)).unwrap()).unwrap()
        }

        fn text(&self, file: &str) -> String {
            fs::read_to_string(self.home.join(file)).unwrap()
        }

        fn put(&self, file: &str, text: &str) {
            let path = self.home.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }

        fn row(&self, hooks: &AgentHooks, agent: AgentId) -> AgentHookRow {
            hooks
                .check()
                .into_iter()
                .find(|row| row.agent == agent)
                .unwrap()
        }
    }

    fn ours(agent: &str) -> Value {
        json!({ "hooks": [{ "type": "command", "command": format!("{LONGCLAW} terminal agent-event --agent {agent}") }] })
    }

    #[test]
    fn an_installed_agent_gets_its_hook_under_each_of_its_events() {
        let f = fixture(&[".claude", ".codex", ".grok"]);
        let rows = f.hooks(LONGCLAW).check();
        let claude = f.json(".claude/settings.json");
        for event in [
            "SessionStart",
            "SessionEnd",
            "UserPromptSubmit",
            "Stop",
            "Notification",
            "PostToolUse",
            "PostToolUseFailure",
        ] {
            assert_eq!(claude["hooks"][event], json!([ours("claude")]), "{event}");
        }
        // Before a tool runs is before its permission prompt (10.6).
        assert!(claude["hooks"].get("PreToolUse").is_none());
        let codex = f.json(".codex/hooks.json");
        assert_eq!(codex["hooks"]["PermissionRequest"], json!([ours("codex")]));
        assert_eq!(codex["hooks"]["PostToolUse"], json!([ours("codex")]));
        assert!(codex["hooks"].get("Notification").is_none());
        assert!(codex["hooks"].get("PostToolUseFailure").is_none());
        let grok = f.json(".grok/hooks/longclaw.json");
        for event in ["Stop", "PostToolUse", "PostToolUseFailure"] {
            assert_eq!(grok["hooks"][event], json!([ours("grok")]), "{event}");
        }
        // Neither Gemini CLI nor Antigravity is installed: nothing is made.
        assert!(!f.home.join(".gemini").exists());
        let installed: Vec<_> = rows
            .iter()
            .filter(|r| r.installed)
            .map(|r| r.agent)
            .collect();
        assert_eq!(installed, [AgentId::Claude, AgentId::Codex, AgentId::Grok]);
        assert!(rows.iter().all(|row| !row.unreadable));
        let cursor = rows.last().unwrap();
        assert_eq!((cursor.agent, cursor.hookable), (AgentId::Cursor, false));
    }

    #[test]
    fn everything_else_in_the_file_is_kept_in_its_order_and_indentation() {
        let f = fixture(&[".claude"]);
        let before = r#"{
    "model": "opus",
    "env": { "Z": "1", "A": "2" },
    "hooks": {
        "Stop": [
            { "matcher": "", "hooks": [{ "type": "command", "command": "say done" }] }
        ],
        "PreToolUse": [
            { "matcher": "Bash", "hooks": [{ "type": "command", "command": "guard.sh" }] }
        ]
    }
}
"#;
        f.put(".claude/settings.json", before);
        f.hooks(LONGCLAW).check();
        let text = f.text(".claude/settings.json");
        assert!(text.starts_with("{\n    \"model\": \"opus\",\n    \"env\": {\n        \"Z\": \"1\",\n        \"A\": \"2\""), "{text}");
        assert!(text.ends_with("}\n"));
        let after = f.json(".claude/settings.json");
        assert_eq!(
            after["hooks"]["Stop"],
            json!([
                { "matcher": "", "hooks": [{ "type": "command", "command": "say done" }] },
                ours("claude"),
            ])
        );
        assert_eq!(
            after["hooks"]["PreToolUse"][0]["hooks"][0]["command"],
            "guard.sh"
        );
        // The bytes it held were saved first.
        assert_eq!(
            fs::read_to_string(f.home.join(".claude/settings.json.longclaw-backup")).unwrap(),
            before
        );
    }

    #[test]
    fn a_file_that_is_already_right_is_not_written_again() {
        let f = fixture(&[".claude"]);
        let hooks = f.hooks(LONGCLAW);
        hooks.check();
        let path = f.home.join(".claude/settings.json");
        let written = fs::metadata(&path).unwrap().modified().unwrap();
        fs::remove_file(f.home.join(".claude/settings.json.longclaw-backup")).ok();
        std::thread::sleep(Duration::from_millis(20));
        hooks.check();
        assert_eq!(fs::metadata(&path).unwrap().modified().unwrap(), written);
        assert!(!f
            .home
            .join(".claude/settings.json.longclaw-backup")
            .exists());
    }

    #[test]
    fn a_missing_edited_duplicated_or_moved_hook_is_repaired() {
        let f = fixture(&[".claude"]);
        let old =
            "/Volumes/Old/LongClaw.app/Contents/MacOS/longclaw terminal agent-event --agent claude";
        f.put(
            ".claude/settings.json",
            &json!({
                "hooks": {
                    // An old copy of the app, beside somebody else's command.
                    "Stop": [{ "hooks": [
                        { "type": "command", "command": "say done" },
                        { "type": "command", "command": old },
                    ] }],
                    // Edited: a timeout added.
                    "SessionStart": [{ "hooks": [{ "type": "command", "command": format!("{LONGCLAW} terminal agent-event --agent claude"), "timeout": 5 }] }],
                    // Twice.
                    "SessionEnd": [ours("claude"), ours("claude")],
                    // Under an event it is not registered for.
                    "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": old }] }],
                }
            })
            .to_string(),
        );
        f.hooks(LONGCLAW).check();
        let hooks = &f.json(".claude/settings.json")["hooks"];
        assert_eq!(
            hooks["Stop"],
            json!([{ "hooks": [{ "type": "command", "command": "say done" }] }, ours("claude")])
        );
        assert_eq!(hooks["SessionStart"], json!([ours("claude")]));
        assert_eq!(hooks["SessionEnd"], json!([ours("claude")]));
        assert!(
            hooks.get("PreToolUse").is_none(),
            "emptied by taking ours out"
        );
        assert_eq!(hooks["UserPromptSubmit"], json!([ours("claude")]));
    }

    #[test]
    fn a_file_that_is_not_valid_json_is_left_alone_and_said() {
        let f = fixture(&[".claude"]);
        f.put(".claude/settings.json", "{ \"model\": \"opus\", }");
        let hooks = f.hooks(LONGCLAW);
        let row = f.row(&hooks, AgentId::Claude);
        assert!(row.unreadable && row.installed && row.on);
        assert_eq!(f.text(".claude/settings.json"), "{ \"model\": \"opus\", }");
        assert!(!f
            .home
            .join(".claude/settings.json.longclaw-backup")
            .exists());
        // A `hooks` that is not an object is not merged into either.
        f.put(".claude/settings.json", "{ \"hooks\": [] }");
        assert!(f.row(&hooks, AgentId::Claude).unreadable);
        // Once it is fixed, the next check adds the hook.
        f.put(".claude/settings.json", "{ \"model\": \"opus\" }");
        assert!(!f.row(&hooks, AgentId::Claude).unreadable);
        assert_eq!(
            f.json(".claude/settings.json")["hooks"]["Stop"],
            json!([ours("claude")])
        );
    }

    #[test]
    fn turning_a_switch_off_removes_only_longclaws_lines_and_stays_off() {
        let f = fixture(&[".claude", ".grok"]);
        f.put(
            ".claude/settings.json",
            &json!({ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "say done" }] }] } }).to_string(),
        );
        let hooks = f.hooks(LONGCLAW);
        hooks.check();
        let rows = hooks.set(AgentId::Claude, false).unwrap();
        assert!(!rows.iter().find(|r| r.agent == AgentId::Claude).unwrap().on);
        assert_eq!(
            f.json(".claude/settings.json"),
            json!({ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "say done" }] }] } })
        );
        // A check, and a new launch, never put it back.
        hooks.check();
        f.hooks(LONGCLAW).check();
        assert!(!f.text(".claude/settings.json").contains("agent-event"));
        // Grok's file is LongClaw's own, so it goes.
        hooks.set(AgentId::Grok, false).unwrap();
        assert!(!f.home.join(".grok/hooks/longclaw.json").exists());
        // On again, and it is back.
        hooks.set(AgentId::Claude, true).unwrap();
        assert_eq!(
            f.json(".claude/settings.json")["hooks"]["Stop"][1],
            ours("claude")
        );
        assert!(hooks.set(AgentId::Cursor, false).is_err());
    }

    #[test]
    fn a_file_with_only_longclaws_hook_loses_its_hooks_key_when_switched_off() {
        let f = fixture(&[".codex"]);
        let hooks = f.hooks(LONGCLAW);
        hooks.check();
        hooks.set(AgentId::Codex, false).unwrap();
        assert_eq!(f.json(".codex/hooks.json"), json!({}));
    }

    #[test]
    fn antigravity_keeps_longclaws_hooks_under_a_set_of_their_own() {
        let f = fixture(&[".gemini/antigravity-cli"]);
        f.put(
            ".gemini/config/hooks.json",
            &json!({ "lint": { "PostToolUse": [{ "matcher": "edit_file", "hooks": [{ "command": "lint.js" }] }] } }).to_string(),
        );
        let hooks = f.hooks(LONGCLAW);
        hooks.check();
        let file = f.json(".gemini/config/hooks.json");
        assert_eq!(
            file["lint"]["PostToolUse"][0]["hooks"][0]["command"],
            "lint.js"
        );
        for event in ["SessionStart", "PreInvocation", "Stop"] {
            assert_eq!(file["longclaw"][event], json!([ours("antigravity")]));
        }
        hooks.set(AgentId::Antigravity, false).unwrap();
        assert!(f
            .json(".gemini/config/hooks.json")
            .get("longclaw")
            .is_none());
    }

    #[test]
    fn gemini_cli_is_known_by_its_settings_file() {
        let f = fixture(&[".gemini"]);
        let hooks = f.hooks(LONGCLAW);
        assert!(!f.row(&hooks, AgentId::Gemini).installed);
        f.put(".gemini/settings.json", "{}");
        assert!(f.row(&hooks, AgentId::Gemini).installed);
        let file = f.json(".gemini/settings.json");
        assert_eq!(file["hooks"]["BeforeAgent"], json!([ours("gemini")]));
        assert_eq!(file["hooks"]["Notification"], json!([ours("gemini")]));
        assert_eq!(file["hooks"]["AfterTool"], json!([ours("gemini")]));
        assert!(file["hooks"].get("BeforeTool").is_none());
    }

    #[test]
    fn a_symlinked_settings_file_is_written_through_its_link() {
        let f = fixture(&[".claude"]);
        f.put("dotfiles/claude.json", "{}");
        std::os::unix::fs::symlink(
            f.home.join("dotfiles/claude.json"),
            f.home.join(".claude/settings.json"),
        )
        .unwrap();
        f.hooks(LONGCLAW).check();
        assert!(fs::symlink_metadata(f.home.join(".claude/settings.json"))
            .unwrap()
            .file_type()
            .is_symlink());
        assert!(f
            .text("dotfiles/claude.json")
            .contains("agent-event --agent claude"));
    }

    #[test]
    fn the_path_follows_the_app_and_is_quoted_when_it_must_be() {
        let f = fixture(&[".claude"]);
        f.hooks(LONGCLAW).check();
        let moved = "/Users/me/Apps/Long Claw's.app/Contents/MacOS/longclaw";
        f.hooks(moved).check();
        let command =
            f.json(".claude/settings.json")["hooks"]["Stop"][0]["hooks"][0]["command"].clone();
        assert_eq!(
            command,
            "'/Users/me/Apps/Long Claw'\\''s.app/Contents/MacOS/longclaw' terminal agent-event --agent claude"
        );
        assert!(is_our_command(command.as_str().unwrap()));
        assert_eq!(
            f.json(".claude/settings.json")["hooks"]["Stop"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }

    /// Two copies of the app over one home: each launch takes the hook, and
    /// after that neither copy's checks rewrite the other's (review #152).
    #[test]
    fn two_copies_open_at_once_settle_rather_than_rewrite_each_other() {
        let f = fixture(&[".claude"]);
        let before = "{\n  \"model\": \"opus\"\n}\n";
        f.put(".claude/settings.json", before);
        let apps = tempfile::tempdir().unwrap();
        let copy = |name: &str| {
            let path = apps.path().join(name).join("longclaw");
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, "").unwrap();
            path.to_str().unwrap().to_owned()
        };
        let (a, b) = (copy("A.app"), copy("B.app"));
        let (first, second) = (f.hooks(&a), f.hooks(&b));
        let command = || {
            f.json(".claude/settings.json")["hooks"]["Stop"][0]["hooks"][0]["command"]
                .as_str()
                .unwrap()
                .to_owned()
        };
        first.check();
        second.check();
        assert!(command().starts_with(&b), "the last launch takes it");
        let settled = f.text(".claude/settings.json");
        let path = f.home.join(".claude/settings.json");
        let written = fs::metadata(&path).unwrap().modified().unwrap();
        std::thread::sleep(Duration::from_millis(20));
        // Each copy's watcher hears the other's write: no copy answers it.
        for _ in 0..3 {
            first.repair();
            second.repair();
        }
        assert_eq!(f.text(".claude/settings.json"), settled);
        assert_eq!(fs::metadata(&path).unwrap().modified().unwrap(), written);
        // A hook taken out is put back as the copy that was there had it.
        f.put(".claude/settings.json", before);
        first.repair();
        assert!(command().starts_with(&a), "no other copy's to keep");
        // Once a copy is gone, its entry is a stale one and is replaced.
        fs::remove_file(&a).unwrap();
        second.repair();
        assert!(command().starts_with(&b));
        // Through all of it, the backup is the file as the user had it.
        assert_eq!(
            fs::read_to_string(f.home.join(".claude/settings.json.longclaw-backup")).unwrap(),
            before
        );
    }

    #[test]
    fn the_backup_keeps_the_users_file_and_not_one_longclaw_edited() {
        let f = fixture(&[".claude"]);
        let backup = f.home.join(".claude/settings.json.longclaw-backup");
        let users = "{ \"model\": \"opus\" }\n";
        f.put(".claude/settings.json", users);
        f.hooks(LONGCLAW).check();
        assert_eq!(fs::read_to_string(&backup).unwrap(), users);
        // A hook moved to another copy, and an edit of the user's beside it:
        // each is a write over a file LongClaw had already edited.
        f.hooks("/Applications/Other.app/Contents/MacOS/longclaw")
            .check();
        let mut edited = f.json(".claude/settings.json");
        edited["hooks"]["Stop"] = json!([]);
        f.put(".claude/settings.json", &edited.to_string());
        f.hooks(LONGCLAW).check();
        assert_eq!(fs::read_to_string(&backup).unwrap(), users);
        // Switched off, the file is the user's own again; a later switch on
        // backs that up.
        let hooks = f.hooks(LONGCLAW);
        hooks.set(AgentId::Claude, false).unwrap();
        let own = f.text(".claude/settings.json");
        hooks.set(AgentId::Claude, true).unwrap();
        assert_eq!(fs::read_to_string(&backup).unwrap(), own);
    }

    #[test]
    fn only_longclaws_own_command_counts_as_longclaws() {
        assert!(is_our_command(&format!(
            "{LONGCLAW} terminal agent-event --agent codex"
        )));
        assert!(is_our_command(
            "\"/opt/x y/longclaw\" terminal agent-event --agent grok"
        ));
        assert!(!is_our_command(
            "longclaw terminal agent-event --agent claude"
        ));
        assert!(!is_our_command("/usr/local/bin/longclaw ticket list"));
        assert!(!is_our_command(
            "/usr/local/bin/not-longclaw terminal agent-event"
        ));
        assert!(!is_our_command("say done"));
    }

    #[test]
    fn a_new_file_keeps_the_settings_private_permissions_of_the_old() {
        let f = fixture(&[".codex"]);
        f.put(".codex/hooks.json", "{}\n");
        fs::set_permissions(
            f.home.join(".codex/hooks.json"),
            fs::Permissions::from_mode(0o600),
        )
        .unwrap();
        f.hooks(LONGCLAW).check();
        let mode = fs::metadata(f.home.join(".codex/hooks.json"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
        let backup = fs::metadata(f.home.join(".codex/hooks.json.longclaw-backup")).unwrap();
        assert_eq!(backup.permissions().mode() & 0o777, 0o600);
    }

    #[test]
    fn a_debug_build_installs_hooks_unless_told_not_to() {
        let beside = || Some(PathBuf::from("/w/target/debug/longclaw"));
        // `npm run dev` installs them by default (19.2); `0` opts out.
        assert_eq!(hook_target(beside(), true, None), beside());
        assert_eq!(hook_target(beside(), true, Some(OsStr::new(""))), beside());
        assert_eq!(hook_target(beside(), true, Some(OsStr::new("1"))), beside());
        assert_eq!(hook_target(beside(), true, Some(OsStr::new("0"))), None);
        // A release build always points at its own; `0` means nothing there.
        assert_eq!(hook_target(beside(), false, None), beside());
        assert_eq!(
            hook_target(beside(), false, Some(OsStr::new("0"))),
            beside()
        );
        assert_eq!(hook_target(None, false, None), None);
        assert_eq!(hook_target(None, true, None), None);
    }

    #[test]
    fn an_opted_out_debug_build_leaves_a_release_copys_hook_where_it_is() {
        let f = fixture(&[".claude"]);
        f.hooks(LONGCLAW).check();
        let before = f.text(".claude/settings.json");
        // What a debug build opted out with `0` is given.
        AgentHooks::new(Some(f.home.clone()), None, &f.data).check();
        assert_eq!(f.text(".claude/settings.json"), before);
    }

    #[test]
    fn without_a_longclaw_to_point_at_nothing_is_added() {
        let f = fixture(&[".claude"]);
        AgentHooks::new(Some(f.home.clone()), None, &f.data).check();
        assert!(!f.home.join(".claude/settings.json").exists());
    }
}
