//! Filesystem access for a project: scanning, reading, and writing.
//!
//! Rust owns every path decision (ADR 0009). Callers name a project root and a
//! ticket key; this module canonicalizes, refuses anything that escapes the
//! project, and performs the read or write.
//!
//! Three rules shape the write path:
//!
//! - Writes are atomic: a sibling temporary file, then a rename.
//! - A write carries the content hash the edit started from, and it is checked
//!   twice — once before the write, and again *as* the write happens, against the
//!   bytes the replacement actually displaced. A newer file on disk is a conflict,
//!   never an overwrite, however late it arrived. See [`atomic_replace`].
//! - A file this build cannot parse, or one from a newer format version, is never
//!   rewritten at all.

use std::collections::BTreeSet;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use uuid::Uuid;
use walkdir::WalkDir;

use super::attachments;
use super::error::{AppError, AppResult, Diagnostic, ErrorCode, LONGCLAW};
use super::model::{
    ActivitySummary, DegradedRow, IndexedRow, OrphanAttachment, TicketDetail, TicketRow,
    TicketWrite,
};
use super::project::{
    is_project_key, is_project_name, is_theme_id, render_agent_contract, render_claude_pointer,
    render_new_project, ProjectDocument, DEFAULT_THEME, PROJECT_INSTRUCTIONS_TEMPLATE,
    PROJECT_NAME_RULE,
};
use super::ticket::{
    validate_property, Actor, NewChecklistItem, Priority, Property, Status, Ticket, TicketDocument,
    TicketEdit, TicketProperties,
};

const PROJECT_DIRECTORY: &str = ".longclaw";
const PROJECT_FILE: &str = "longclaw.yaml";
const TICKETS_DIRECTORY: &str = "tickets";
const TICKET_FILE: &str = "ticket.md";
const ATTACHMENTS_DIRECTORY: &str = "attachments";
const AGENT_CONTRACT_FILE: &str = "AGENTS.md";
/// The name Claude Code looks for, holding a pointer to the contract beside it.
const CLAUDE_POINTER_FILE: &str = "CLAUDE.md";
/// The one generated path LongClaw writes once and never again: it is the user's.
const PROJECT_INSTRUCTIONS_FILE: &str = "PROJECT.md";
/// Bounds how much of a description the index keeps for search.
const SEARCH_TEXT_LIMIT: usize = 4_096;
/// Bounds how much of an unreadable file the raw view carries across IPC.
const RAW_VIEW_LIMIT: usize = 256 * 1024;
/// What a failure on the ticket write path says the human was doing.
pub const SAVING_TICKET: &str = "Saving ticket";
/// What a failure while a file is attached says the human was doing.
pub const ATTACHING_A_FILE: &str = "Attaching a file";

pub fn project_file_path(project_root: &Path) -> PathBuf {
    project_root.join(PROJECT_DIRECTORY).join(PROJECT_FILE)
}

pub fn tickets_root(project_root: &Path) -> PathBuf {
    project_root.join(PROJECT_DIRECTORY).join(TICKETS_DIRECTORY)
}

/// The canonical ticket file inside a ticket directory.
pub fn ticket_file_path(tickets_root: &Path, key: &str) -> PathBuf {
    tickets_root.join(key).join(TICKET_FILE)
}

pub fn agent_contract_path(project_root: &Path) -> PathBuf {
    project_root
        .join(PROJECT_DIRECTORY)
        .join(AGENT_CONTRACT_FILE)
}

pub fn claude_pointer_path(project_root: &Path) -> PathBuf {
    project_root
        .join(PROJECT_DIRECTORY)
        .join(CLAUDE_POINTER_FILE)
}

pub fn project_instructions_path(project_root: &Path) -> PathBuf {
    project_root
        .join(PROJECT_DIRECTORY)
        .join(PROJECT_INSTRUCTIONS_FILE)
}

/// The alphabet a newly minted key's trailing character is drawn from.
///
/// Lowercase only, and that is not a style choice. `fs::create_dir` is how a key
/// is claimed, and macOS folds case, so `LC-211p` and `LC-211P` are two keys and
/// one directory — a mixed-case alphabet would manufacture the collision the
/// suffix exists to prevent, on the one platform the app ships on.
///
/// `l` and `o` are dropped because a key is read aloud, typed into `ticket show`
/// and pasted into commit messages, where they sit next to the `1` and the `0`
/// already in it.
///
/// Twenty-four characters, one of them: two branches that both take max+1 agree
/// on the number and then differ on the letter 23 times out of 24, so about 4%
/// of the collisions this prevents survive it. [`prepare_ticket_renumber`] is
/// what carries that remainder — one character was the founder's call, made with
/// the number in view (LC-232).
pub const KEY_SUFFIX_ALPHABET: &[u8] = b"abcdefghijkmnpqrstuvwxyz";

/// `<PREFIX>-<n>` or `<PREFIX>-<n><s>`, where the prefix is the project key, `n`
/// has no leading zero, and `s` is a single lowercase ASCII letter. Anything else
/// cannot be a ticket directory, which is what stops a caller-supplied key from
/// becoming a path.
///
/// Both forms, because `LC-1` … `LC-233` were minted before the suffix existed
/// and are never renumbered to acquire one (`file_format.md:250`). A key is minted
/// once and never reused, so the grammar is the union of what has been minted.
///
/// The suffix is any lowercase letter rather than only a
/// [`KEY_SUFFIX_ALPHABET`] one: the alphabet is what allocation *draws* from, and
/// holding the reader to it as well would turn a hand-typed `LC-42o` into a
/// directory the app cannot see. Uppercase stays refused — see the alphabet's
/// note on what macOS does with case.
///
/// The prefix is held to `project::is_project_key` rather than a looser local
/// rule. When the two disagreed, this validator accepted ticket directories
/// under a key that project creation refused.
pub fn valid_ticket_key(key: &str) -> bool {
    let Some((prefix, sequence)) = key.split_once('-') else {
        return false;
    };
    let (number, suffix) = split_key_suffix(sequence);
    is_project_key(prefix)
        && !number.is_empty()
        // Subsumes the old `!sequence.contains('-')`: a `-` is not a digit, so
        // `LC-42-1` and `LC-42-1x` both fail here.
        && number.bytes().all(|byte| byte.is_ascii_digit())
        && !number.starts_with('0')
        && suffix.is_none_or(|character| character.is_ascii_lowercase())
}

/// Splits a key's sequence into its number and its trailing character, if it has
/// one. Uppercase is split off too so that `valid_ticket_key` can refuse it as a
/// suffix rather than silently reading `LC-42P` as an unparseable number.
pub fn split_key_suffix(sequence: &str) -> (&str, Option<char>) {
    match sequence.chars().next_back() {
        Some(last) if last.is_ascii_alphabetic() => {
            (&sequence[..sequence.len() - last.len_utf8()], Some(last))
        }
        _ => (sequence, None),
    }
}

/// A trailing character drawn at random from [`KEY_SUFFIX_ALPHABET`].
///
/// The randomness is v4 UUID randomness, which this crate already depends on for
/// ticket and event ids, rather than a second random-number dependency. Bytes
/// at or above the largest multiple of the alphabet length are rejected instead
/// of folded, because `byte % 24` would hand out the first sixteen letters more
/// often than the last eight — a bias in exactly the direction that makes two
/// branches agree.
pub fn random_key_suffix() -> char {
    let alphabet = KEY_SUFFIX_ALPHABET;
    let limit = (u16::from(u8::MAX) + 1) / alphabet.len() as u16 * alphabet.len() as u16;
    loop {
        for byte in Uuid::new_v4().as_bytes() {
            if u16::from(*byte) < limit {
                return char::from(alphabet[usize::from(*byte) % alphabet.len()]);
            }
        }
    }
}

/// Whether a ticket directory belongs to the project keyed `project_key`.
///
/// [`valid_ticket_key`] proves a key's *shape*; this proves *whose* it is. A
/// directory copied out of another project, or left behind by one that was
/// renamed, satisfies the grammar and is still not this project's ticket. The two
/// checks are separate on purpose: grammar is a property of the string, ownership
/// is a property of where the string sits.
pub fn belongs_to_project(project_key: &str, ticket_key: &str) -> bool {
    ticket_key
        .split_once('-')
        .is_some_and(|(prefix, _)| prefix == project_key)
}

/// Why a ticket directory that names another project is shown rather than indexed.
///
/// Written for someone looking at a folder rather than for a format implementer
/// (ADR 0010): it names the key that is there and the key this project uses, and
/// every repair it suggests is one the human performs. LongClaw does not rename or
/// move the directory, and the wording must never imply that it will.
pub fn foreign_project_diagnostic(project_key: &str, ticket_key: &str) -> Diagnostic {
    match ticket_key.split_once('-') {
        Some((prefix, _)) if !prefix.is_empty() => Diagnostic::parse(format!(
            "{ticket_key} is a ticket of project {prefix}, and this project's key is \
             {project_key}. The folder is shown as it is on disk and nothing in it has been \
             changed. Move it back to the {prefix} project, or rename the folder and its \
             key field to a {project_key}- key yourself."
        )),
        _ => Diagnostic::parse(format!(
            "{ticket_key} is not a ticket of project {project_key}. A ticket folder is named \
             {project_key}-<number>, like {project_key}-1. The folder is shown as it is on \
             disk and nothing in it has been changed."
        )),
    }
}

fn key_error(key: &str) -> AppError {
    AppError::new(
        ErrorCode::PermissionDenied,
        "Ticket key is outside the allowed key grammar",
        false,
    )
    .with_context("ticketKey", key.to_owned())
}

/// The canonical path of an existing ticket, proven to live inside the project.
pub fn resolve_ticket_path(project_root: &Path, key: &str) -> AppResult<PathBuf> {
    if !valid_ticket_key(key) {
        return Err(key_error(key));
    }
    let canonical_tickets = canonical_tickets_root(project_root)?;
    let requested = canonical_tickets.join(key).join(TICKET_FILE);
    let canonical = requested.canonicalize().map_err(|error| {
        let code = if error.kind() == std::io::ErrorKind::NotFound {
            ErrorCode::TicketNotFound
        } else {
            ErrorCode::Io
        };
        AppError::new(
            code,
            format!("Ticket {key} is not available: {error}"),
            true,
        )
        .with_context("ticketKey", key.to_owned())
    })?;
    if !canonical.starts_with(&canonical_tickets) || !canonical.is_file() {
        return Err(AppError::new(
            ErrorCode::PermissionDenied,
            "Resolved ticket path escapes the selected project",
            false,
        )
        .with_context("ticketKey", key.to_owned()));
    }
    Ok(canonical)
}

fn canonical_tickets_root(project_root: &Path) -> AppResult<PathBuf> {
    let canonical_root = project_root
        .canonicalize()
        .map_err(|error| AppError::io("Canonicalizing project folder", project_root, error))?;
    let tickets = tickets_root(&canonical_root);
    tickets
        .canonicalize()
        .map_err(|error| AppError::io("Canonicalizing tickets folder", &tickets, error))
}

// -------------------------------------------------------------------- reading

pub fn read_project(project_root: &Path) -> AppResult<ProjectDocument> {
    let path = project_file_path(project_root);
    let bytes =
        fs::read(&path).map_err(|error| AppError::io("Reading project metadata", &path, error))?;
    let raw = String::from_utf8(bytes).map_err(|error| {
        AppError::new(
            ErrorCode::InvalidProject,
            format!("{PROJECT_FILE} is not UTF-8: {error}"),
            true,
        )
        .with_context("path", path.display().to_string())
    })?;
    ProjectDocument::parse(&raw).map_err(|diagnostic| {
        let code = if diagnostic.code == ErrorCode::UnsupportedVersion {
            ErrorCode::UnsupportedVersion
        } else {
            ErrorCode::InvalidProject
        };
        AppError::new(code, diagnostic.message, true)
            .with_context("path", path.display().to_string())
    })
}

/// One ticket file as read: its bytes, its hash, and either the parsed document or
/// the diagnostic explaining why it could not be read.
pub struct TicketFile {
    pub key: String,
    pub path: PathBuf,
    pub relative_path: String,
    pub content_hash: String,
    pub byte_length: usize,
    /// The file as it is on disk. Invalid UTF-8 is replaced for display only; the
    /// bytes themselves are never rewritten.
    pub raw: String,
    pub parsed: Result<TicketDocument, Diagnostic>,
}

impl TicketFile {
    pub fn row(&self) -> TicketRow {
        match &self.parsed {
            Ok(document) => TicketRow::Indexed(self.indexed_row(document.ticket())),
            Err(diagnostic) => TicketRow::Degraded(DegradedRow {
                key: self.key.clone(),
                content_hash: self.content_hash.clone(),
                relative_path: self.relative_path.clone(),
                byte_length: self.byte_length,
                read_only: diagnostic.is_read_only(),
                // A file, alone, cannot say what it last parsed as. The index
                // fills this in from the row it is replacing (`core::index`).
                last_known_status: None,
                diagnostic: diagnostic.clone(),
            }),
        }
    }

    fn indexed_row(&self, ticket: &Ticket) -> IndexedRow {
        IndexedRow {
            key: ticket.key.clone(),
            id: ticket.id.clone(),
            title: ticket.title.clone(),
            status: ticket.status,
            priority: ticket.priority,
            labels: ticket.labels.clone(),
            rank: ticket.rank.clone(),
            ticket_type: ticket.ticket_type.clone(),
            due: ticket.due.clone(),
            start: ticket.start.clone(),
            estimate: ticket.estimate.clone(),
            created_at: ticket.created_at.clone(),
            updated_at: ticket.updated_at.clone(),
            archived_at: ticket.archived_at.clone(),
            checked_count: ticket.checked_count(),
            checklist_count: ticket.checklist.len(),
            comment_count: ticket
                .activity
                .iter()
                .filter(|event| event.kind.as_str() == "comment")
                .count(),
            attachment_count: ticket.attachments.len(),
            last_activity: ticket.last_activity().map(|event| ActivitySummary {
                id: event.id.clone(),
                kind: event.kind.as_str().to_owned(),
                occurred_at: event.occurred_at.clone(),
                actor: event.actor.clone(),
            }),
            content_hash: self.content_hash.clone(),
            relative_path: self.relative_path.clone(),
            record_diagnostics: ticket.record_diagnostics.clone(),
        }
    }

    /// What search matches on. Bounded so a long description cannot make the index
    /// grow without limit.
    pub fn search_text(&self) -> String {
        let mut parts = vec![self.key.clone()];
        if let Ok(document) = &self.parsed {
            let ticket = document.ticket();
            parts.push(ticket.title.clone());
            parts.extend(ticket.labels.iter().cloned());
            parts.push(ticket.description.clone());
        }
        truncate_on_char_boundary(collapse_whitespace(&parts.join(" ")), SEARCH_TEXT_LIMIT)
    }
}

/// Reads one ticket file as a ticket of the project keyed `project_key`. A read
/// never fails as a whole: an unreadable file, or one belonging to another
/// project, becomes a degraded record carrying its raw bytes and a diagnostic.
///
/// The project key is a parameter rather than something derived from the path so
/// that no caller can read a ticket without saying which project it is reading
/// for. Every reader — rebuild, ingest, the detail panel, and the write path that
/// refuses to rewrite a degraded file — inherits the ownership check from here.
pub fn read_ticket_file(path: &Path, project_key: &str) -> AppResult<TicketFile> {
    read_ticket_file_owned_by(path, Some(project_key))
}

/// Reads a ticket file without deciding whether the project owns it.
///
/// Only the conflict path in [`atomic_replace`] uses this. It has just displaced
/// bytes at a path the caller already proved is this project's ticket, and it
/// re-reads the file only to name whoever wrote what it found there.
fn read_ticket_file_unowned(path: &Path) -> AppResult<TicketFile> {
    read_ticket_file_owned_by(path, None)
}

fn read_ticket_file_owned_by(path: &Path, project_key: Option<&str>) -> AppResult<TicketFile> {
    let bytes = fs::read(path).map_err(|error| AppError::io("Reading ticket", path, error))?;
    let key = directory_key(path).ok_or_else(|| {
        AppError::new(
            ErrorCode::ParseFailed,
            "A ticket directory must have a UTF-8 name",
            false,
        )
        .with_context("path", path.display().to_string())
    })?;
    let relative_path = relative_ticket_path(&key);
    let content_hash = content_hash(&bytes);
    let byte_length = bytes.len();
    // Ownership is settled before the contents are believed, and a foreign
    // directory is never parsed: it is not this project's ticket whatever its
    // frontmatter says. The bytes still reach `raw`, so the raw-file view shows it.
    let foreign = project_key.filter(|owner| !belongs_to_project(owner, &key));
    let (raw, parsed) = match foreign {
        Some(owner) => (
            String::from_utf8_lossy(&bytes).into_owned(),
            Err(foreign_project_diagnostic(owner, &key)),
        ),
        None => match std::str::from_utf8(&bytes) {
            Ok(raw) => (raw.to_owned(), TicketDocument::parse(raw, &key)),
            Err(error) => (
                String::from_utf8_lossy(&bytes).into_owned(),
                Err(Diagnostic::parse(format!(
                    "{TICKET_FILE} is not UTF-8 and was left untouched: {error}"
                ))),
            ),
        },
    };
    Ok(TicketFile {
        key,
        path: path.to_path_buf(),
        relative_path,
        content_hash,
        byte_length,
        raw,
        parsed,
    })
}

/// The ticket key a canonical path belongs to: its parent directory's name.
pub fn directory_key(ticket_path: &Path) -> Option<String> {
    ticket_path
        .parent()
        .and_then(Path::file_name)
        .and_then(|name| name.to_str())
        .map(str::to_owned)
}

/// A ticket's path relative to the project folder. Derived from the key rather
/// than by subtracting one path from another, which on macOS would depend on
/// whether the root had been resolved through its symlinks.
fn relative_ticket_path(key: &str) -> String {
    format!("{PROJECT_DIRECTORY}/{TICKETS_DIRECTORY}/{key}/{TICKET_FILE}")
}

/// Reduces every run of whitespace to one space, lowercased.
///
/// Descriptions are hard-wrapped by the humans and agents writing them, so a
/// query has to match across a line break: searching for "watcher coalescing"
/// should find a sentence that happens to wrap between those two words.
pub fn collapse_whitespace(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn truncate_on_char_boundary(mut text: String, limit: usize) -> String {
    if text.len() <= limit {
        return text;
    }
    let boundary = (0..=limit)
        .rev()
        .find(|index| text.is_char_boundary(*index))
        .unwrap_or(0);
    text.truncate(boundary);
    text
}

/// Every canonical ticket file in the project, in key order.
///
/// Symlinks are not followed, so a link pointing outside the project is skipped
/// rather than read.
pub fn scan_ticket_paths(project_root: &Path) -> AppResult<Vec<PathBuf>> {
    let tickets = tickets_root(project_root);
    if !tickets.is_dir() {
        return Err(AppError::new(
            ErrorCode::InvalidProject,
            format!("Project is missing {PROJECT_DIRECTORY}/{TICKETS_DIRECTORY}"),
            true,
        )
        .with_context("path", tickets.display().to_string()));
    }
    let mut paths: Vec<PathBuf> = WalkDir::new(&tickets)
        .min_depth(2)
        .max_depth(2)
        .follow_links(false)
        .sort_by_file_name()
        .into_iter()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file() && entry.file_name() == TICKET_FILE)
        .map(|entry| entry.into_path())
        .collect();
    paths.sort();
    Ok(paths)
}

/// Every directory name under `tickets/`, whether or not it holds a readable
/// ticket. Key allocation reads this rather than the index, so a number is never
/// reused because a ticket was archived or became unreadable.
///
/// Names are returned unfiltered, including ones belonging to another project.
/// Filtering happens at the one place that cares: `next_sequence_of` only counts a
/// name that starts with this project's key, so a foreign directory cannot push
/// this project's sequence forward. See `a_foreign_prefix_directory_does_not_spend_a_key`.
fn scan_ticket_directory_names(project_root: &Path) -> AppResult<BTreeSet<String>> {
    let tickets = tickets_root(project_root);
    let entries = fs::read_dir(&tickets)
        .map_err(|error| AppError::io("Listing ticket directories", &tickets, error))?;
    let mut names = BTreeSet::new();
    for entry in entries {
        let entry =
            entry.map_err(|error| AppError::io("Listing ticket directories", &tickets, error))?;
        if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            if let Some(name) = entry.file_name().to_str() {
                names.insert(name.to_owned());
            }
        }
    }
    Ok(names)
}

/// The full record behind the ticket panel, including the raw file and the state
/// of the attachment directory.
pub fn read_ticket_detail(
    project_root: &Path,
    project_key: &str,
    key: &str,
) -> AppResult<TicketDetail> {
    let path = resolve_ticket_path(project_root, key)?;
    let file = read_ticket_file(&path, project_key)?;
    let ticket = file
        .parsed
        .as_ref()
        .ok()
        .map(|document| document.ticket().clone());
    let diagnostic = file.parsed.as_ref().err().cloned();
    let (missing_attachments, orphan_attachments) = match &ticket {
        Some(ticket) => attachment_state(&path, ticket),
        None => (Vec::new(), Vec::new()),
    };
    let missing_references = ticket
        .as_ref()
        .map(|ticket| attachments::missing_references(project_root, ticket))
        .unwrap_or_default();
    let outside_references = ticket
        .as_ref()
        .map(|ticket| attachments::outside_references(project_root, ticket))
        .unwrap_or_default();
    let unopenable_attachments = ticket
        .iter()
        .flat_map(|ticket| &ticket.attachments)
        .filter(|attachment| {
            !attachments::opens_by_name(attachment.file.rsplit('/').next().unwrap_or_default())
        })
        .map(|attachment| attachment.id.clone())
        .collect();
    let truncated = file.raw.len() > RAW_VIEW_LIMIT;
    let raw = truncate_on_char_boundary(file.raw, RAW_VIEW_LIMIT);
    Ok(TicketDetail {
        key: file.key,
        relative_path: file.relative_path,
        content_hash: file.content_hash,
        byte_length: file.byte_length,
        read_only: diagnostic.as_ref().is_some_and(Diagnostic::is_read_only),
        ticket,
        diagnostic,
        raw,
        raw_truncated: truncated,
        missing_attachments,
        orphan_attachments,
        missing_references,
        outside_references,
        unopenable_attachments,
    })
}

/// Registry entries whose bytes are gone, and bytes with no registry entry.
/// Neither is repaired here: a missing file keeps its metadata and an orphan file
/// is surfaced for recovery, never deleted.
fn attachment_state(ticket_path: &Path, ticket: &Ticket) -> (Vec<String>, Vec<OrphanAttachment>) {
    let directory = match ticket_path.parent() {
        Some(parent) => parent.join(ATTACHMENTS_DIRECTORY),
        None => return (Vec::new(), Vec::new()),
    };
    let mut on_disk = BTreeSet::new();
    if let Ok(entries) = fs::read_dir(&directory) {
        for entry in entries.flatten() {
            if entry.file_type().is_ok_and(|kind| kind.is_file()) {
                if let Some(name) = entry.file_name().to_str() {
                    on_disk.insert(format!("{ATTACHMENTS_DIRECTORY}/{name}"));
                }
            }
        }
    }
    let registered: BTreeSet<String> = ticket
        .attachments
        .iter()
        .map(|attachment| attachment.file.clone())
        .collect();
    let missing = ticket
        .attachments
        .iter()
        .filter(|attachment| !on_disk.contains(&attachment.file))
        .map(|attachment| attachment.id.clone())
        .collect();
    let orphans = on_disk
        .difference(&registered)
        .map(|file| attachments::describe_orphan(ticket_path, file))
        .collect();
    (missing, orphans)
}

// -------------------------------------------------------------------- writing

// How a file is written, and how one is replaced only if it is still the version
// that was read, is `longshell_core`'s. What is LongClaw's own is here: the names
// it goes by, and what a refused ticket save says.
//
// The count behind `writes_in_flight` is the package's too, so it covers every
// write in the process, including one the webview did not start. It is what
// `update::restart_guard` refuses a version change against.
//
// The hold a restart takes on new saves is the package's as well
// (`RestartHold`). The restart to update is the only thing that takes it, and
// nothing in this module does.
pub use longshell_core::{
    clear_hold_seams, clear_inside_write, clear_replace_seams, content_hash, install_hold_seams,
    install_inside_write, install_replace_seams, replace_seams_for_worker, writes_in_flight,
    BeforePutBack, BeforeSwap, ForcedRefusal, HoldSeams, InsideExchange, PutBack, ReplaceSeams,
    RestartHold, Save, WhichExchange,
};
pub(crate) use longshell_core::{is_unsupported, swap_paths, volume_declares_swap};

/// Marks an operation that writes more than one file as one save.
///
/// Hold what it returns until the last file is written. A restart to update
/// waits for the whole operation, so it cannot fall between an attachment's
/// bytes and the ticket that registers them. If LongClaw is already restarting,
/// the operation is refused here, before it has written anything.
pub fn begin_save(action: &str) -> AppResult<Save> {
    Ok(longshell_core::begin_save(&LONGCLAW, action)?)
}

/// Writes `bytes` to `path` so a reader sees either the old file or the new one
/// and never a partial write.
///
/// It replaces the destination unconditionally, which is right for a file this
/// process owns — project metadata, the agent contract, the registry, a
/// brand-new ticket. It is *not* right for replacing a ticket the user and an agent
/// can both write: use [`atomic_replace`] there.
///
/// `action` is what the human was doing, and every failure inside carries it.
/// This function writes tickets, the registry, `longclaw.yaml` and the agent
/// contract, so it cannot name the operation itself: a read-only application
/// support folder reporting "Saving ticket failed for project-registry.json" is
/// a sentence that is precisely wrong about what happened (V0-29).
pub fn atomic_write(action: &str, path: &Path, bytes: &[u8]) -> AppResult<()> {
    Ok(longshell_core::atomic_write(
        &LONGCLAW, action, path, bytes,
    )?)
}

/// Replaces the ticket at `path` with `bytes`, but only if the bytes it displaces
/// are the ones validation saw.
///
/// An external write that lands between the caller's hash check and the replace
/// stays the ticket, and the save is refused with `ErrorCode::Conflict` and the
/// context the conflict banner already reads. How that holds is
/// [`longshell_core::atomic_replace`]'s to say.
pub fn atomic_replace(path: &Path, bytes: &[u8], expected_hash: &str) -> AppResult<()> {
    atomic_replace_with_seams(path, bytes, expected_hash, replace_seams_for_worker())
}

/// The engine captures the seams before it submits a write to a blocking worker,
/// because they are installed on the thread that asked.
pub fn atomic_replace_with_seams(
    path: &Path,
    bytes: &[u8],
    expected_hash: &str,
    seams: ReplaceSeams,
) -> AppResult<()> {
    longshell_core::atomic_replace_with_seams(
        &LONGCLAW,
        SAVING_TICKET,
        path,
        bytes,
        expected_hash,
        seams,
    )
    .map_err(|error| refused_save(path, expected_hash, &content_hash(bytes), error))
}

/// Turns the package's refusal, which knows a path and two hashes, into the one
/// a person saving a ticket reads.
fn refused_save(
    path: &Path,
    expected_hash: &str,
    saved_hash: &str,
    error: longshell_core::Error,
) -> AppError {
    if error.code == longshell_core::ErrorCode::Unsupported {
        return swap_unsupported_error(path);
    }
    if error.code != longshell_core::ErrorCode::Conflict {
        // A failure part way through keeps what it displaced, and its context
        // says where (`recoveredPath`, and `alsoRecoveredPath` when it kept
        // two files), which the failure's own sentence reads.
        return error.into();
    }
    // With no hash the package found nothing to hash at the path. It was gone,
    // unless the package read the path again and found something it could not
    // read.
    let found_nothing = !error.context.contains_key("foundHash");
    let gone = found_nothing
        && error
            .context
            .get("pathHolds")
            .is_none_or(|holds| holds == "missing");
    let recovered = error.context.get("recoveredPath").cloned();
    let recovered_hash = error.context.get("recoveredHash").cloned();
    // A second kept file, which only a replace made of two steps can leave, as
    // one on Windows is: a save landed while the path held no file, and another
    // save was on its way back to the path at the time. (A replace that left
    // the path empty and could not undo it can keep two as well. That one is a
    // failure and not a conflict, and was returned above.)
    let also_recovered = error.context.get("alsoRecoveredPath").cloned();
    let also_recovered_hash = error.context.get("alsoRecoveredHash").cloned();
    let refused = if gone {
        AppError::new(
            ErrorCode::Conflict,
            "This ticket's file was removed while you were saving. Your version was \
             not written over whatever replaced it.",
            true,
        )
        .with_context("path", path.display().to_string())
    } else {
        // The same answer the pre-write check gives, just discovered later, so
        // it is read from the ticket that is there now.
        match read_ticket_file_unowned(path) {
            Ok(file) => conflict_error(&file, expected_hash)
                .with_context("path", path.display().to_string())
                .with_context("racedInsideWrite", "true".to_owned()),
            Err(error) => error,
        }
    };
    let Some(recovered) = recovered else {
        return refused;
    };
    // More than one save landed inside this one, and the package kept the one
    // that is not the ticket now. The message names the file because the
    // message is what the conflict banner and the toast show: a file nobody is
    // told about is a file nobody finds.
    let mut refused = refused.with_context("recoveredPath", recovered.clone());
    // Not always somebody else's change. When a save landed between the two
    // steps and the package could not read the path afterwards, it kept the
    // file that came off whatever it was: the version this save was built on,
    // or this save's own bytes.
    let another_change = recovered_hash
        .as_deref()
        .is_none_or(|hash| hash != expected_hash && hash != saved_hash);
    if let Some(hash) = recovered_hash {
        refused = refused.with_context("recoveredHash", hash);
    }
    if let Some(also) = &also_recovered {
        refused = refused.with_context("alsoRecoveredPath", also.clone());
    }
    if let Some(hash) = also_recovered_hash {
        refused = refused.with_context("alsoRecoveredHash", hash);
    }
    if refused.code == ErrorCode::Conflict {
        refused.message = format!(
            "{} {}",
            refused.message,
            kept_sentence(&recovered, also_recovered.as_deref(), another_change)
        );
    }
    refused
}

/// The sentence that names what a refused save kept beside the ticket.
///
/// `another_change` is whether the first file is known not to be the version
/// the save was built on or the save's own bytes. Where it is one of those,
/// calling it another change would be untrue, so the sentence is the one a
/// failed save already uses, which says only whose save moved the bytes.
fn kept_sentence(recovered: &str, also_recovered: Option<&str>, another_change: bool) -> String {
    match (also_recovered, another_change) {
        (Some(also), true) => format!(
            "Two other changes that landed while you were saving were kept at \
             {recovered} and {also}."
        ),
        (None, true) => {
            format!("Another change that landed while you were saving was kept at {recovered}.")
        }
        (Some(also), false) => {
            format!("The bytes this save displaced were kept at {recovered} and {also}.")
        }
        (None, false) => format!("The bytes this save displaced were kept at {recovered}."),
    }
}

fn swap_unsupported_error(path: &Path) -> AppError {
    AppError::new(
        ErrorCode::Io,
        "This volume cannot exchange two files atomically, so LongClaw cannot \
         guarantee that a save will not overwrite someone else's edit. The ticket \
         was left as it was. Move the project to an APFS or HFS+ volume to edit it \
         in the app.",
        true,
    )
    .with_context("path", path.display().to_string())
}

/// Reads a ticket, applies `edit`, and returns the bytes to write. Nothing is
/// written here: the caller records its self-write receipt first, so the watcher
/// can recognize the change as its own.
///
/// A ticket the project does not own is refused here, by the same route as one
/// that will not parse: [`read_ticket_file`] degrades it, and a degraded file is
/// never rewritten. That is deliberate — rewriting a foreign ticket into
/// conformity is exactly the repair the format contract forbids.
pub fn prepare_ticket_edit(
    project_root: &Path,
    project_key: &str,
    key: &str,
    edit: &TicketEdit,
    expected_hash: &str,
    now: &str,
) -> AppResult<TicketWrite> {
    prepare_ticket_edit_as(
        project_root,
        project_key,
        key,
        edit,
        expected_hash,
        now,
        &Actor::local_human(),
    )
}

/// The same edit, authored by a writer that names itself — the CLI carrying an
/// agent's identity, rather than the person at the keyboard.
#[allow(clippy::too_many_arguments)]
pub fn prepare_ticket_edit_as(
    project_root: &Path,
    project_key: &str,
    key: &str,
    edit: &TicketEdit,
    expected_hash: &str,
    now: &str,
    author: &Actor,
) -> AppResult<TicketWrite> {
    let path = resolve_ticket_path(project_root, key)?;
    let file = read_ticket_file(&path, project_key)?;
    if file.content_hash != expected_hash {
        return Err(
            conflict_error(&file, expected_hash).with_context("path", path.display().to_string())
        );
    }
    let foreign = !belongs_to_project(project_key, &file.key);
    let document = file.parsed.map_err(|diagnostic| {
        let refusal = if foreign {
            format!(
                "LongClaw will not write to a ticket that belongs to another project: {}",
                diagnostic.message
            )
        } else if diagnostic.is_read_only() {
            format!(
                "{key} uses a newer ticket format. This build shows it read-only rather than \
                 rewriting it: {}",
                diagnostic.message
            )
        } else {
            format!(
                "LongClaw will not rewrite a ticket it cannot parse. Fix {key} in an editor \
                 first: {}",
                diagnostic.message
            )
        };
        AppError::from(Diagnostic {
            code: diagnostic.code,
            message: refusal,
            line: diagnostic.line,
        })
        .with_context("ticketKey", key.to_owned())
    })?;
    // A restore and a reference both name a file, and a document only ever sees
    // `ticket.md`: they are checked against the disk here, where every edit
    // passes, so no caller can reach `apply_as` with either unchecked.
    let settled = attachments::settle(project_root, &path, edit)?;
    let edit = settled.as_ref().unwrap_or(edit);
    let applied = document.apply_as(edit, now, author).map_err(|diagnostic| {
        AppError::from(diagnostic).with_context("ticketKey", key.to_owned())
    })?;
    Ok(TicketWrite {
        key: key.to_owned(),
        path,
        bytes: applied.bytes,
        changes: applied.changes,
        expected_hash: Some(expected_hash.to_owned()),
    })
}

/// A stale edit is never written over a newer file. The context carries who
/// changed it and when, so the conflict banner can say so.
///
/// The message states the fact and names no actions. A conflict can land in the
/// ticket panel, which offers Reload and Keep mine, or on the board, which has
/// neither — copy that names buttons is the surface's to write, not the typed
/// error's (V0-29, ADR 0010).
///
/// This reads `last_activity` — the newest record in the file — on purpose, and it
/// is **not** the mistake `core::attribution` exists to prevent. The question here
/// is "who is on disk now, so the banner can name them", not "who made the change
/// we just observed". Leave it alone.
fn conflict_error(file: &TicketFile, expected_hash: &str) -> AppError {
    let mut error = AppError::new(
        ErrorCode::Conflict,
        format!(
            "{} changed on disk. Your version was not written over it.",
            file.key
        ),
        true,
    )
    .with_context("ticketKey", file.key.clone())
    .with_context("expectedHash", expected_hash.to_owned())
    .with_context("actualHash", file.content_hash.clone());
    if let Ok(document) = &file.parsed {
        error = error.with_context("actualUpdatedAt", document.ticket().updated_at.clone());
        if let Some(event) = document.ticket().last_activity() {
            error = error
                .with_context("conflictingAt", event.occurred_at.clone())
                .with_context("conflictingActorType", event.actor.actor_type.as_str());
            if let Some(name) = event.actor.name.clone().or_else(|| event.actor.id.clone()) {
                error = error.with_context("conflictingActorName", name);
            }
        }
    }
    error
}

/// What a caller asks for when creating a ticket. The key is allocated here, not
/// requested.
#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewTicket {
    pub title: String,
    /// The four opt-in properties, nested rather than flat because this is a
    /// request rather than a projection of a file: a caller says what it wants
    /// set, and a caller that wants none of them sends nothing.
    #[serde(default)]
    pub properties: TicketProperties,
    #[serde(default)]
    pub description: String,
    pub status: Option<Status>,
    pub priority: Option<Priority>,
    #[serde(default)]
    pub labels: Vec<String>,
    /// Rows, each of which may already be ticked (LC-242h). Text alone was the
    /// shape until a ticket filed over half-finished work needed to say which
    /// half; [`NewChecklistItem`] carries both, and `checked` defaults to false
    /// so a caller with nothing to tick writes the same file it always did.
    #[serde(default)]
    pub checklist: Vec<NewChecklistItem>,
}

/// Allocates the next key, creates the ticket directory, and returns the bytes to
/// write. The caller must hold the project's creation lock.
///
/// The scan reads canonical directory names rather than the disposable index, and
/// the directory is created with `create_new` semantics, so two racing creations
/// cannot claim the same key and a number is never reused.
pub fn prepare_new_ticket(
    project_root: &Path,
    project_key: &str,
    request: &NewTicket,
    now: &str,
) -> AppResult<TicketWrite> {
    prepare_new_ticket_as(
        project_root,
        project_key,
        request,
        now,
        &Actor::local_human(),
    )
}

/// The same create, authored by a writer that names itself. See
/// [`prepare_ticket_edit_as`].
pub fn prepare_new_ticket_as(
    project_root: &Path,
    project_key: &str,
    request: &NewTicket,
    now: &str,
    author: &Actor,
) -> AppResult<TicketWrite> {
    let title = request.title.trim();
    if title.is_empty() || title.chars().count() > 300 || title.contains('\n') {
        return Err(AppError::new(
            ErrorCode::ParseFailed,
            "A title is a single line of 1 to 300 characters",
            true,
        ));
    }
    // Validated here rather than in the renderer, which has no error to return,
    // and here rather than in each caller, because this is the one path a create
    // takes (ADR 0011). Whether the project *allows* the property is the
    // caller's question: it holds the project, and this does not.
    let mut properties = TicketProperties::default();
    for property in Property::ALL {
        if let Some(value) = request.properties.get(property) {
            properties.set(property, Some(validate_property(property, value)?));
        }
    }
    let tickets = tickets_root(project_root);
    if !tickets.is_dir() {
        fs::create_dir_all(&tickets)
            .map_err(|error| AppError::io("Creating the tickets folder", &tickets, error))?;
    }
    let taken = scan_ticket_directory_names(project_root)?;
    let mut sequence = taken
        .iter()
        .filter_map(|name| next_sequence_of(name, project_key))
        .max()
        .unwrap_or(0)
        + 1;

    for _ in 0..64 {
        // The number comes from the directories in *this* working tree, which is
        // the whole uniqueness domain the scan can see; a sibling branch, a
        // worktree or a second clone reads its own maximum and lands on the same
        // number. The trailing character is what makes those two keys different
        // (LC-232).
        //
        // The *number* is what gets claimed, under its bare name, and the letter
        // arrives by renaming the claim. That ordering is load-bearing. Claiming
        // the suffixed name directly would leave `create_dir` proving only that
        // this letter on this number was free, so two CLI processes in one
        // checkout that both read max+1 would both succeed — two tickets numbered
        // 234, no error, no merge involved, and the atomic claim this scheme
        // rests on quietly reduced to a 1-in-24 coin flip.
        //
        // `LC-234` can only be held by one of them at a time, and that is what
        // makes the check below decisive rather than a race of its own.
        let claim = format!("{project_key}-{sequence}");
        if !valid_ticket_key(&claim) {
            return Err(key_error(&claim));
        }
        let claimed = tickets.join(&claim);
        match fs::create_dir(&claimed) {
            Ok(()) => {
                // Holding the claim is not yet holding the number. The bare name
                // is let go by the rename below, so a writer whose scan is a
                // moment stale can claim `LC-234` again *after* this one renamed
                // it to `LC-234q` — and its own `create_dir` would say the number
                // was free. Asking again while the bare name is held is what
                // settles it: at most one writer holds `LC-234` at a time, so at
                // most one is asking, and by then the other's `LC-234q` is on
                // disk to be seen.
                if spends_the_number(project_root, project_key, sequence, &claim)? {
                    let _ = fs::remove_dir(&claimed);
                    sequence += 1;
                    continue;
                }
                let Some((key, directory)) = name_the_claim(&claimed, project_key, sequence)
                    .inspect_err(|_| {
                        let _ = fs::remove_dir(&claimed);
                    })?
                else {
                    // Every letter on this number is taken by a directory that is
                    // not ours — a merge brought in a full number. Hand the claim
                    // back and take the next one.
                    let _ = fs::remove_dir(&claimed);
                    sequence += 1;
                    continue;
                };
                let path = directory.join(TICKET_FILE);
                let rendered = super::ticket::render_new_ticket_as(
                    &key,
                    title,
                    request.status.unwrap_or(Status::Todo),
                    request.priority.unwrap_or(Priority::None),
                    &request.labels,
                    &properties,
                    &request.description,
                    &request.checklist,
                    now,
                    author,
                );
                // The claimed directory goes back if the request would produce a
                // file this build cannot read, or one whose description a reserved
                // heading would cut short. The number stays spent either way.
                let checked = TicketDocument::parse(&rendered, &key)
                    .map_err(AppError::from)
                    .and_then(|document| {
                        if document.ticket().description == request.description.trim() {
                            Ok(())
                        } else {
                            Err(AppError::new(
                                ErrorCode::ParseFailed,
                                "A description cannot contain a reserved heading \
                                 (## Checklist, ## Attachments, or ## Activity), because that \
                                 starts a section. Indent it or wrap it in a code fence.",
                                true,
                            ))
                        }
                    });
                if let Err(error) = checked {
                    discard_claimed_ticket_directory(&path);
                    return Err(error);
                }
                return Ok(TicketWrite {
                    key,
                    path,
                    bytes: rendered.into_bytes(),
                    changes: Vec::new(),
                    // A create claims a directory nobody else holds, so there is no
                    // predecessor for the write to displace.
                    expected_hash: None,
                });
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => sequence += 1,
            Err(error) => {
                return Err(AppError::io(
                    "Creating the ticket directory",
                    &claimed,
                    error,
                ))
            }
        }
    }
    Err(AppError::new(
        ErrorCode::Io,
        "Could not claim a free ticket key",
        true,
    ))
}

/// Whether any ticket directory other than `claim` already spends `sequence`.
///
/// Read while the caller holds `claim`, which is what makes the answer usable:
/// the bare name is exclusive, so no second writer is between its own claim and
/// its own rename at the same time on the same number.
fn spends_the_number(
    project_root: &Path,
    project_key: &str,
    sequence: u64,
    claim: &str,
) -> AppResult<bool> {
    Ok(scan_ticket_directory_names(project_root)?
        .iter()
        .any(|name| name != claim && next_sequence_of(name, project_key) == Some(sequence)))
}

/// Renames a claimed number to the key it will carry, and answers with both.
///
/// The claim is already exclusive — nobody else holds this number — so the only
/// thing that can refuse the rename is a directory another *tree* brought in on
/// the same number and letter. `rename` replaces a directory only while it is
/// empty, so the one thing this can destroy is residue from a create that died
/// between its claim and its write, which is what
/// [`discard_claimed_ticket_directory`] removes on the paths that do not die.
///
/// `Ok(None)` means all twenty-four letters on this number are held by real
/// directories, which is the caller's cue to take the next number. A rename that
/// failed for any *other* reason is an error rather than a letter to skip: a
/// read-only folder or a full volume would otherwise be reported as "could not
/// claim a free ticket key" after silently burning sixty-four numbers, and ADR
/// 0010 exists because permission and conflict are not one state.
fn name_the_claim(
    claimed: &Path,
    project_key: &str,
    sequence: u64,
) -> AppResult<Option<(String, PathBuf)>> {
    let Some(tickets) = claimed.parent() else {
        return Ok(None);
    };
    for suffix in alphabet_from_a_random_start() {
        let key = format!("{project_key}-{sequence}{suffix}");
        let directory = tickets.join(&key);
        match fs::rename(claimed, &directory) {
            Ok(()) => return Ok(Some((key, directory))),
            // The letter is taken by a directory another tree brought in.
            // `rename` replaces a directory only while it is empty, so this is
            // the answer for every real ticket already sitting on this key.
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::DirectoryNotEmpty | std::io::ErrorKind::AlreadyExists
                ) =>
            {
                continue
            }
            Err(error) => {
                return Err(AppError::io(
                    "Naming the claimed ticket directory",
                    &directory,
                    error,
                ))
            }
        }
    }
    Ok(None)
}

/// The suffix alphabet, walked from a character drawn once.
///
/// One draw, taken here rather than in each caller's search predicate. Drawing
/// per element gives each letter its own 1-in-24 chance on its own turn, so the
/// search misses entirely about 36% of the time and falls back to `a` — which is
/// a real defect this had, in this exact shape, and having one copy of the walk
/// is what keeps it from coming back in only one of the two callers.
fn alphabet_from_a_random_start() -> impl Iterator<Item = char> {
    let alphabet = KEY_SUFFIX_ALPHABET;
    let drawn = random_key_suffix();
    let start = alphabet
        .iter()
        .position(|byte| char::from(*byte) == drawn)
        .unwrap_or(0);
    (0..alphabet.len()).map(move |offset| char::from(alphabet[(start + offset) % alphabet.len()]))
}

/// The number a ticket directory spends, ignoring the trailing character.
///
/// Stripping the suffix is load-bearing rather than tidy. This reads the whole
/// sequence as a `u64`, so `211p` does not parse; an untaught version drops every
/// suffixed directory out of the `max()` below, which makes the maximum 0 once
/// every ticket carries one, and hands the next ticket `LC-1` — then walks it up
/// one directory at a time and gives up after 64 tries.
fn next_sequence_of(directory_name: &str, project_key: &str) -> Option<u64> {
    let sequence = directory_name
        .strip_prefix(project_key)?
        .strip_prefix('-')?;
    split_key_suffix(sequence).0.parse().ok()
}

/// What a renumber did: the key that was given up, the key that was claimed, and
/// every path in the project that still names the old one.
///
/// The references are the human's next job, not LongClaw's. A ticket key is
/// quoted in commit messages, design docs, source comments and other tickets, and
/// none of those are files this app owns — so it finds them and says where they
/// are rather than rewriting them (ADR 0009).
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Renumbered {
    pub from: String,
    pub to: String,
    /// The renumbered ticket's file, at its new path.
    pub path: String,
    /// Project-relative paths, sorted, excluding the renumbered ticket's own
    /// directory — its activity entry names the old key on purpose.
    pub references: Vec<String>,
    /// True when the scan stopped at [`REFERENCE_LIMIT`] and there are more.
    pub references_truncated: bool,
    /// Files the scan skipped for size, so the report never passes off "did not
    /// look" as "nothing there". A key would be a strange thing to find in one,
    /// and the caller is told where they are rather than trusted to assume.
    pub references_unread: Vec<String>,
}

/// Re-keys one of two tickets that were minted with the same key, and moves its
/// directory to match.
///
/// The suffix makes this rare rather than impossible: two branches that both take
/// max+1 agree on the number and then differ on the letter 23 times out of 24, so
/// about 4% of the collisions it prevents still land (`KEY_SUFFIX_ALPHABET`). This
/// is what carries that remainder, and it exists as a command because the editing
/// rule is that a ticket's key and directory path are immutable — a human moving
/// the folder by hand would have to rewrite the frontmatter in the same breath or
/// leave a file the parser refuses.
///
/// `expected_id` is the confirmation, and it is not ceremony. The two tickets in a
/// collision have the same key and the same path and differ only in their `id`, so
/// naming the key alone does not say which one is meant; a resolution that took
/// the wrong side would be silent. The `id` is in the frontmatter of the file the
/// caller is looking at.
///
/// Unlike the `prepare_*` seams this performs its own write, because the rename
/// and the rewrite are one change: a moved directory whose frontmatter still holds
/// the old key is a ticket this build refuses to parse. The order is claim, move,
/// write, and a write that is refused moves the directory back.
pub fn renumber_ticket_as(
    project_root: &Path,
    project_key: &str,
    key: &str,
    expected_id: &str,
    now: &str,
    author: &Actor,
) -> AppResult<Renumbered> {
    let path = resolve_ticket_path(project_root, key)?;
    let file = read_ticket_file(&path, project_key)?;
    let document = file.parsed.as_ref().map_err(|diagnostic| {
        AppError::from(Diagnostic {
            code: diagnostic.code,
            message: format!(
                "LongClaw will not renumber a ticket it cannot parse. Fix {key} in an editor \
                 first: {}",
                diagnostic.message
            ),
            line: diagnostic.line,
        })
        .with_context("ticketKey", key.to_owned())
    })?;
    let actual_id = document.ticket().id.clone();
    if actual_id != expected_id {
        return Err(AppError::new(
            ErrorCode::ParseFailed,
            format!(
                "{key} carries id {actual_id}, and --id named {expected_id}. Two tickets that \
                 collided share a key and a path and differ only in their id, so the id is what \
                 says which of them this renumbers. Read it from the frontmatter of the file you \
                 mean.",
            ),
            true,
        )
        .with_context("ticketKey", key.to_owned())
        .with_context("actualId", actual_id));
    }

    let old_directory = path.parent().map(Path::to_path_buf).ok_or_else(|| {
        AppError::new(
            ErrorCode::Io,
            format!("{key} has no ticket directory"),
            false,
        )
    })?;
    let tickets = tickets_root(project_root);
    let (number, _) = split_key_suffix(key.split_once('-').ok_or_else(|| key_error(key))?.1);

    // The claim is `create_dir`, exactly as it is in allocation: the one operation
    // that proves a key was free at the moment it stopped being free. Walking the
    // alphabet from a drawn start rather than from `a` keeps a second collision on
    // the same number from being handed the same answer twice.
    let mut claimed = None;
    for suffix in alphabet_from_a_random_start() {
        let candidate = format!("{project_key}-{number}{suffix}");
        if candidate == key {
            continue;
        }
        if !valid_ticket_key(&candidate) {
            return Err(key_error(&candidate));
        }
        let directory = tickets.join(&candidate);
        match fs::create_dir(&directory) {
            Ok(()) => {
                claimed = Some((candidate, directory));
                break;
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => {
                return Err(AppError::io(
                    "Claiming the renumbered ticket directory",
                    &directory,
                    error,
                ))
            }
        }
    }
    let Some((new_key, new_directory)) = claimed else {
        return Err(AppError::new(
            ErrorCode::Io,
            format!(
                "Every key on number {number} is already taken, so {key} has nowhere to go. \
                 Renumber one of the others first.",
            ),
            true,
        )
        .with_context("ticketKey", key.to_owned()));
    };

    let applied = document
        .rekey_as(&new_key, now, author)
        .map_err(|diagnostic| {
            let _ = fs::remove_dir(&new_directory);
            AppError::from(diagnostic).with_context("ticketKey", key.to_owned())
        })?;

    // `rename` onto a directory succeeds only while that directory is empty, and
    // the one claimed above is one this call created a moment ago and never wrote
    // to. Nothing another process could have put there is destroyed by this.
    if let Err(error) = fs::rename(&old_directory, &new_directory) {
        let _ = fs::remove_dir(&new_directory);
        return Err(AppError::io(
            "Moving the ticket directory",
            &old_directory,
            error,
        ));
    }
    let new_path = new_directory.join(TICKET_FILE);
    if let Err(error) = atomic_replace(&new_path, &applied.bytes, &file.content_hash) {
        // The file moved but its frontmatter still names the old key, which is a
        // ticket the parser refuses. Put it back where it parses and report the
        // conflict, rather than leaving the collision *and* an unreadable ticket.
        let _ = fs::rename(&new_directory, &old_directory);
        return Err(error);
    }

    let scan = super::references::paths_mentioning_key(project_root, key, &new_directory);
    Ok(Renumbered {
        from: key.to_owned(),
        to: new_key,
        path: super::references::relative_to(project_root, &new_path),
        references: scan.found,
        references_truncated: scan.truncated,
        references_unread: scan.unread,
    })
}

/// Removes a ticket directory that was claimed but never written, so a failed
/// creation does not leave an empty directory behind. The key stays spent.
pub fn discard_claimed_ticket_directory(ticket_path: &Path) {
    if let Some(directory) = ticket_path.parent() {
        // remove_dir only succeeds while the directory is empty, so a partially
        // written ticket is never destroyed by a cleanup.
        let _ = fs::remove_dir(directory);
    }
}

/// Whether a folder already holds a LongClaw project, which is the one thing the
/// folder picker needs to know before it decides which screen comes next
/// (`screen-specs.md:113-115`). `longclaw.yaml`, not the `.longclaw/` directory
/// around it: that is what `initialize_project` refuses on below, what
/// `read_project` goes on to read, and what ADR 0009 names as the thing Rust
/// validates. The spec line said the directory until LC-170's review, and was
/// amended to the file — a `.longclaw/` with no `longclaw.yaml` in it is the
/// residue a failed create leaves behind, and calling that a project would send
/// the picker to `read_project` with nothing to read.
///
/// A folder that cannot be reached is not a project: there is no third answer to
/// give a picker, and every path this is asked about came back from the native
/// picker a moment ago.
pub fn holds_project(project_root: &Path) -> bool {
    project_file_path(project_root).exists()
}

/// Creates `.longclaw/` for a folder that is not a project yet.
pub fn initialize_project(
    project_root: &Path,
    name: &str,
    key: &str,
    theme: Option<&str>,
    now: &str,
) -> AppResult<ProjectDocument> {
    initialize_project_with_contract_writer(
        project_root,
        name,
        key,
        theme,
        now,
        write_agent_instructions,
    )
}

fn initialize_project_with_contract_writer(
    project_root: &Path,
    name: &str,
    key: &str,
    theme: Option<&str>,
    now: &str,
    write_contract: impl FnOnce(&Path, &ProjectDocument) -> AppResult<()>,
) -> AppResult<ProjectDocument> {
    let project_path = project_file_path(project_root);
    // The same question the picker asks before it chooses a screen, asked
    // through the same function on purpose (LC-170): a create form is only ever
    // reached for a folder this said no to, so the two answers drifting apart
    // would put this refusal back at the end of a form nobody needed to fill in.
    if holds_project(project_root) {
        return Err(AppError::new(
            ErrorCode::InvalidProject,
            "This folder already holds a LongClaw project",
            true,
        )
        .with_context("path", project_path.display().to_string()));
    }
    // Refuse a bad key or theme before creating anything. These two come from a
    // create form, so they are the user's to fix, and a folder they chose must
    // look untouched when they fix it. Only after this can the render fail, and a
    // failure there is a programmer fault rather than something a form can fix.
    let theme = theme.unwrap_or(DEFAULT_THEME);
    if !is_project_name(name.trim()) {
        // The same rule renaming uses. Creation accepting a name that the rename
        // surface would refuse is the drift this validation exists to prevent.
        return Err(AppError::new(
            ErrorCode::InvalidProject,
            PROJECT_NAME_RULE,
            true,
        ));
    }
    if !is_project_key(key) {
        return Err(AppError::new(
            ErrorCode::InvalidProject,
            "Project key must start with a letter and use only uppercase letters and digits, \
             such as LC",
            true,
        )
        .with_context("projectKey", key.to_owned()));
    }
    if !is_theme_id(theme) {
        return Err(AppError::new(
            ErrorCode::InvalidProject,
            "Theme must be a preset id with no spaces, such as indigo",
            true,
        )
        .with_context("theme", theme.to_owned()));
    }

    let rendered = render_new_project(&Uuid::new_v4().to_string(), name.trim(), key, theme, now);
    let document = ProjectDocument::parse(&rendered)
        .map_err(|diagnostic| AppError::new(ErrorCode::Internal, diagnostic.message, false))?;

    // Several files, and one save: refused here, before a folder is made, if
    // LongClaw is restarting to update.
    let _save = begin_save("Creating the project")?;
    let longclaw_dir = project_root.join(PROJECT_DIRECTORY);
    let initialization_paths = project_initialization_paths(project_root);
    let pre_existing: BTreeSet<PathBuf> = initialization_paths
        .iter()
        .filter(|path| path.exists())
        .cloned()
        .collect();
    let created_longclaw = !longclaw_dir.exists();
    let result: AppResult<()> = (|| {
        let tickets = tickets_root(project_root);
        fs::create_dir_all(&tickets)
            .map_err(|error| AppError::io("Creating the project folder", &tickets, error))?;
        atomic_write("Creating the project", &project_path, rendered.as_bytes())?;
        write_contract(project_root, &document)?;
        write_project_instructions_if_absent(project_root)?;
        Ok(())
    })();
    if let Err(error) = result {
        let leftovers = if created_longclaw {
            cleanup_failed_project_initialization(project_root)
        } else {
            initialization_paths
                .into_iter()
                .filter(|path| path.exists() && !pre_existing.contains(path))
                .collect()
        };
        let error = if leftovers.is_empty() {
            error
        } else {
            error
                .with_context("leftBehindPaths", display_paths(&leftovers))
                .with_context(
                    "leftBehindReason",
                    if created_longclaw {
                        "Cleanup was attempted, but these claimed paths remained"
                    } else {
                        "Cleanup was skipped because .longclaw existed before this create attempt"
                    },
                )
        };
        return Err(error);
    }
    Ok(document)
}

/// Writes the two generated instruction files LongClaw owns: the contract in
/// `.longclaw/AGENTS.md` and the `CLAUDE.md` pointer beside it.
///
/// Both are derived from the project file, so every path that changes the
/// project reprints them — a rename, a label, a property toggle. Neither is
/// project data, and LongClaw never touches an `AGENTS.md` or `CLAUDE.md` at the
/// repository root: the two it owns live inside `.longclaw/`.
///
/// `PROJECT.md` is deliberately not here. It belongs to the user, so it is
/// written once at creation ([`write_project_instructions_if_absent`]) and never
/// reprinted; a rewrite of it would take their instructions with it.
pub fn write_agent_instructions(project_root: &Path, document: &ProjectDocument) -> AppResult<()> {
    let _save = begin_save("Creating the project")?;
    let contract = render_agent_contract(document.project());
    atomic_write(
        "Creating the project",
        &agent_contract_path(project_root),
        contract.as_bytes(),
    )?;
    atomic_write(
        "Creating the project",
        &claude_pointer_path(project_root),
        render_claude_pointer().as_bytes(),
    )
}

/// Creates `.longclaw/PROJECT.md` when there is not one already, and reports
/// success when there is.
///
/// `create_new` rather than "check, then write": the check-then-write pair has a
/// window in it, and the file this guards is the one file in `.longclaw/` LongClaw
/// cannot reconstruct if it loses it.
pub fn write_project_instructions_if_absent(project_root: &Path) -> AppResult<()> {
    let path = project_instructions_path(project_root);
    match fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
    {
        Ok(mut file) => file
            .write_all(PROJECT_INSTRUCTIONS_TEMPLATE.as_bytes())
            .map_err(|error| AppError::io("Creating the project", &path, error)),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        Err(error) => Err(AppError::io("Creating the project", &path, error)),
    }
}

/// Brings the generated instruction files back in step with the project file,
/// and leaves them alone when they are already in step.
///
/// Every LongClaw-driven project write reprints them, so this exists for the one
/// path that is not a LongClaw write: a person editing `longclaw.yaml` by hand.
/// That is not an exotic case — the app watches `.longclaw/tickets/` and nothing
/// else, so a hand-edit reaches no watcher at all, and `longclaw help` names the
/// file as the place to enable a ticket property, which is the documented way a
/// CLI-only project turns one on. Without this the contract goes on describing
/// the labels and properties the project had before the edit, and a stale line
/// reads exactly like a fresh one.
///
/// It also creates `PROJECT.md` when it is missing, which is how a project made
/// by a build before that file existed gets the file `AGENTS.md` sends its
/// reader to.
///
/// **Write only what differs**, and not for tidiness. Most projects commit
/// `.longclaw/`, so a rewrite with no change in it is a diff somebody has to
/// open to dismiss — the churn LC-66 was about, arriving through another door,
/// and arriving on every command rather than on every project edit. It is also
/// what makes this safe to call from inside a watch: today the watcher covers
/// `.longclaw/tickets/` and these files are outside it, but a write that only
/// ever happens when something changed cannot feed itself if that stops being
/// true.
///
/// **Best effort.** It reports what it rewrote and swallows what it could not:
/// a read-only checkout or a folder that has just gone away is not a reason to
/// refuse to open a project, and the caller is on its way to doing something
/// else. Nothing here is project data.
pub fn reconcile_agent_instructions(
    project_root: &Path,
    document: &ProjectDocument,
) -> Vec<PathBuf> {
    let mut rewritten = Vec::new();
    for (path, wanted) in [
        (
            agent_contract_path(project_root),
            render_agent_contract(document.project()),
        ),
        (claude_pointer_path(project_root), render_claude_pointer()),
    ] {
        if fs::read_to_string(&path).is_ok_and(|current| current == wanted) {
            continue;
        }
        if atomic_write(
            "Updating the project's agent instructions",
            &path,
            wanted.as_bytes(),
        )
        .is_ok()
        {
            rewritten.push(path);
        }
    }
    if !project_instructions_path(project_root).exists()
        && write_project_instructions_if_absent(project_root).is_ok()
    {
        rewritten.push(project_instructions_path(project_root));
    }
    rewritten
}

fn project_initialization_paths(project_root: &Path) -> Vec<PathBuf> {
    vec![
        agent_contract_path(project_root),
        claude_pointer_path(project_root),
        project_instructions_path(project_root),
        project_file_path(project_root),
        tickets_root(project_root),
        project_root.join(PROJECT_DIRECTORY),
    ]
}

/// Removes what a failed creation claimed.
///
/// Only ever called when this attempt created `.longclaw/` itself, which is what
/// makes removing `PROJECT.md` safe: a user's own instructions live inside that
/// directory, so a `PROJECT.md` LongClaw did not just write cannot be here. When
/// the directory was already there the caller skips this entirely and reports
/// what it left behind instead, because a folder somebody else is using is not
/// ours to tidy.
fn cleanup_failed_project_initialization(project_root: &Path) -> Vec<PathBuf> {
    let _ = fs::remove_file(agent_contract_path(project_root));
    let _ = fs::remove_file(claude_pointer_path(project_root));
    let _ = fs::remove_file(project_instructions_path(project_root));
    let _ = fs::remove_file(project_file_path(project_root));
    let _ = fs::remove_dir(tickets_root(project_root));
    let _ = fs::remove_dir(project_root.join(PROJECT_DIRECTORY));
    project_initialization_paths(project_root)
        .into_iter()
        .filter(|path| path.exists())
        .collect()
}

fn display_paths(paths: &[PathBuf]) -> String {
    paths
        .iter()
        .map(|path| path.display().to_string())
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use std::fs;

    use super::{
        atomic_replace, belongs_to_project, content_hash, foreign_project_diagnostic,
        holds_project, initialize_project_with_contract_writer, prepare_new_ticket,
        prepare_ticket_edit, read_ticket_detail, read_ticket_file, resolve_ticket_path,
        scan_ticket_paths, valid_ticket_key, NewTicket, TicketEdit,
    };
    use crate::core::{ErrorCode, TicketRow};

    /// A project with one ticket already on disk, for the failure paths below.
    fn project_with_a_ticket(temp: &std::path::Path) -> (std::path::PathBuf, super::TicketWrite) {
        let project = temp.join("project");
        fs::create_dir_all(project.join(".longclaw/tickets")).unwrap();
        let write = prepare_new_ticket(
            &project,
            "LC",
            &NewTicket {
                title: "A ticket two writers want".to_owned(),
                ..NewTicket::default()
            },
            "2026-08-04T09:00:00Z",
        )
        .unwrap();
        fs::write(&write.path, &write.bytes).unwrap();
        (project, write)
    }

    #[test]
    fn a_refused_stale_write_states_the_fact_and_names_no_buttons() {
        let temp = tempfile::tempdir().unwrap();
        let (project, write) = project_with_a_ticket(temp.path());

        let error = prepare_ticket_edit(
            &project,
            "LC",
            &write.key,
            &TicketEdit {
                title: Some("Mine".to_owned()),
                ..TicketEdit::default()
            },
            "sha256:a-hash-the-disk-moved-past",
            "2026-08-04T09:01:00Z",
        )
        .unwrap_err();

        assert_eq!(error.code, ErrorCode::Conflict);
        // `ConflictBanner`'s two buttons are `TicketPanel` state. A conflict
        // raised on the board has neither, so the typed error must not name
        // them — the surface owns its own actions (V0-29).
        assert!(!error.message.contains("Reload"));
        assert!(!error.message.contains("keep your version"));
        assert!(error.message.contains("changed on disk"));
        assert!(error.message.contains("was not written"));
        // Both keys, so either surface can name what it is talking about. The
        // path is the canonical one the resolver proved is inside the project,
        // which on macOS is `/private/var/…` where the caller said `/var/…`.
        assert_eq!(error.context.get("ticketKey"), Some(&write.key));
        assert_eq!(
            error.context.get("path").map(std::path::PathBuf::from),
            Some(write.path.canonicalize().unwrap())
        );
    }

    #[test]
    fn a_file_removed_mid_save_is_a_conflict_that_names_the_file() {
        let temp = tempfile::tempdir().unwrap();
        let (_project, write) = project_with_a_ticket(temp.path());
        let original = fs::read(&write.path).unwrap();
        // Somebody deletes or renames the ticket while the save is in flight.
        fs::remove_file(&write.path).unwrap();

        let error = atomic_replace(&write.path, b"mine", &content_hash(&original)).unwrap_err();

        // A conflict, not an I/O failure: the bytes this save was built on are
        // gone, and writing over whatever replaced them is the loss the hash
        // check exists to prevent.
        assert_eq!(error.code, ErrorCode::Conflict);
        assert!(error.recoverable);
        assert_eq!(
            error.context.get("path").map(String::as_str),
            Some(write.path.display().to_string().as_str())
        );
        // `ticketKey` is filled by `Engine::commit`, which is the only layer
        // that knows it — see `with_context_if_absent`.
        assert!(!write.path.exists());
    }

    /// A refused save names the file it kept, and calls it another change
    /// only when it is one. The file the package keeps can be the version the
    /// save was built on, or the save's own bytes, when a save landed between
    /// the two steps of an exchange and the path could not be read afterwards.
    #[test]
    fn a_refused_save_calls_a_kept_file_another_change_only_when_it_is_one() {
        let path = std::path::Path::new("/projects/app/.longclaw/tickets/LC-2/ticket.md");
        let refused = |recovered_hash: Option<&str>, also: bool| {
            let mut error = longshell_core::Error::new(
                longshell_core::ErrorCode::Conflict,
                "ticket.md was removed while it was being saved.",
                true,
            )
            .with_context("recoveredPath", "/kept/one");
            if let Some(hash) = recovered_hash {
                error = error.with_context("recoveredHash", hash);
            }
            if also {
                error = error
                    .with_context("alsoRecoveredPath", "/kept/two")
                    .with_context("alsoRecoveredHash", "a-save");
            }
            super::refused_save(path, "read", "mine", error).message
        };
        let fact = "This ticket's file was removed while you were saving. Your version was \
                    not written over whatever replaced it.";

        assert_eq!(
            refused(Some("a-save"), false),
            format!(
                "{fact} Another change that landed while you were saving was kept at /kept/one."
            )
        );
        assert_eq!(
            refused(Some("a-save"), true),
            format!(
                "{fact} Two other changes that landed while you were saving were kept at \
                 /kept/one and /kept/two."
            )
        );
        // A file nobody could read is kept unidentified, and is still what
        // came off the path after another save.
        assert_eq!(
            refused(None, false),
            format!(
                "{fact} Another change that landed while you were saving was kept at /kept/one."
            )
        );
        // The version the save was built on, and the save's own bytes.
        for ours in ["read", "mine"] {
            assert_eq!(
                refused(Some(ours), false),
                format!("{fact} The bytes this save displaced were kept at /kept/one."),
                "{ours}"
            );
            assert_eq!(
                refused(Some(ours), true),
                format!(
                    "{fact} The bytes this save displaced were kept at /kept/one and /kept/two."
                ),
                "{ours}"
            );
        }
    }

    /// The package writes the sentences and the temporary files, and LongClaw
    /// supplies the name in both. These are on people's screens and disks.
    #[test]
    fn a_failed_write_uses_longclaw_s_name_in_the_sentence_and_the_temporary_file() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("gone").join("ticket.md");

        let error = super::atomic_write(super::SAVING_TICKET, &path, b"mine").unwrap_err();

        assert_eq!(
            error.message,
            "Saving ticket failed for ticket.md. It is no longer where LongClaw expected to \
             find it."
        );
        let temporary = std::path::Path::new(&error.context["temporaryPath"]);
        let name = temporary.file_name().unwrap().to_str().unwrap();
        assert!(name.starts_with(".ticket.md.longclaw-"), "{name}");
        assert!(name.ends_with(".tmp"), "{name}");
    }

    /// The package reports a path and two hashes. What a person reads, and the
    /// context the surfaces switch on, are LongClaw's.
    #[test]
    fn a_refused_replace_reads_as_a_ticket_save_and_carries_nothing_generic() {
        let temp = tempfile::tempdir().unwrap();
        let (_project, write) = project_with_a_ticket(temp.path());
        let hash = content_hash(&fs::read(&write.path).unwrap());
        let only_the_path = std::collections::BTreeMap::from([(
            "path".to_owned(),
            write.path.display().to_string(),
        )]);

        let refused = super::atomic_replace_with_seams(
            &write.path,
            b"mine",
            &hash,
            super::ReplaceSeams {
                forced_refusal: Some(super::ForcedRefusal::PlatformBeforeWriting),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert_eq!(refused.code, ErrorCode::Io);
        assert_eq!(
            refused.message,
            "This volume cannot exchange two files atomically, so LongClaw cannot guarantee \
             that a save will not overwrite someone else's edit. The ticket was left as it was. \
             Move the project to an APFS or HFS+ volume to edit it in the app."
        );
        assert_eq!(refused.context, only_the_path);

        fs::remove_file(&write.path).unwrap();
        let removed = atomic_replace(&write.path, b"mine", &hash).unwrap_err();
        assert_eq!(removed.code, ErrorCode::Conflict);
        assert_eq!(
            removed.message,
            "This ticket's file was removed while you were saving. Your version was not written \
             over whatever replaced it."
        );
        assert_eq!(removed.context, only_the_path);
    }

    #[cfg(unix)]
    #[test]
    fn a_save_into_a_read_only_folder_names_the_ticket_and_leaves_it_as_it_was() {
        use std::os::unix::fs::PermissionsExt;

        let temp = tempfile::tempdir().unwrap();
        let (_project, write) = project_with_a_ticket(temp.path());
        let directory = write.path.parent().unwrap().to_path_buf();
        let original = fs::read(&write.path).unwrap();

        fs::set_permissions(&directory, fs::Permissions::from_mode(0o555)).unwrap();
        let error = atomic_replace(&write.path, b"mine", &content_hash(&original)).unwrap_err();
        // Restore before asserting, so a failed assertion still leaves a
        // directory the harness can remove.
        fs::set_permissions(&directory, fs::Permissions::from_mode(0o755)).unwrap();

        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(error.recoverable);
        // The human's file is `ticket.md`. The sibling temporary this save would
        // have written first is LongClaw's business, not theirs.
        assert!(error.message.contains("ticket.md"));
        assert!(!error.message.contains(".tmp"));
        assert_eq!(
            error.context.get("fileName").map(String::as_str),
            Some("ticket.md")
        );
        assert_eq!(
            error.context.get("path").map(String::as_str),
            Some(write.path.display().to_string().as_str())
        );
        assert!(error.message.contains("read-only"));
        assert_eq!(fs::read(&write.path).unwrap(), original);
    }

    #[test]
    fn the_key_grammar_rejects_path_shaped_inputs() {
        assert!(valid_ticket_key("LC-42"));
        assert!(valid_ticket_key("LC2-42"));
        assert!(!valid_ticket_key("../LC-42"));
        assert!(!valid_ticket_key("LC/42"));
        assert!(!valid_ticket_key("lc-42"));
        assert!(!valid_ticket_key("LC-0"));
        assert!(!valid_ticket_key("LC-42-1"));
        assert!(!valid_ticket_key("LC-"));
        assert!(!valid_ticket_key("-42"));
        assert!(!valid_ticket_key("LC"));
        assert!(!valid_ticket_key(""));
    }

    /// Both forms, because `LC-1` … `LC-233` predate the suffix and keep their
    /// keys. Everything the unsuffixed form refused, the suffixed form refuses
    /// too — the trailing character is one more character, not an escape hatch.
    #[test]
    fn the_key_grammar_takes_a_trailing_character_and_still_refuses_the_rest() {
        assert!(valid_ticket_key("LC-211p"));
        assert!(valid_ticket_key("LC2-42q"));
        assert!(valid_ticket_key("LC-1z"));
        // Not in the minting alphabet, and still readable: the alphabet is what
        // allocation draws from, not what the reader accepts.
        assert!(valid_ticket_key("LC-42o"));
        assert!(valid_ticket_key("LC-42l"));

        // macOS folds case, so an uppercase suffix would be a second key on one
        // directory. One case only.
        assert!(!valid_ticket_key("LC-211P"));
        assert!(!valid_ticket_key("LC-0p"));
        assert!(!valid_ticket_key("LC-42-1x"));
        assert!(!valid_ticket_key("LC-p"));
        assert!(!valid_ticket_key("lc-42p"));
        assert!(!valid_ticket_key("../LC-42p"));
        // Two characters is not the length that was chosen.
        assert!(!valid_ticket_key("LC-42pq"));
        assert!(!valid_ticket_key("LC-42_"));
    }

    /// The allocator's silent break. `next_sequence_of` parses the sequence as a
    /// `u64`, so an untaught version drops every suffixed directory out of the
    /// `max()`, reads the store as empty, and hands out `LC-1` — which is taken,
    /// so it walks up one directory at a time. Both keys here are suffixed, so a
    /// regression fails on the number rather than on the shape.
    #[test]
    fn allocation_reads_a_store_whose_tickets_are_all_suffixed() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("project");
        let tickets = project.join(".longclaw/tickets");
        fs::create_dir_all(tickets.join("LC-7q")).unwrap();
        fs::create_dir_all(tickets.join("LC-40b")).unwrap();

        let first = prepare_new_ticket(
            &project,
            "LC",
            &NewTicket {
                title: "After a suffixed store".to_owned(),
                ..NewTicket::default()
            },
            "2026-08-25T09:00:00Z",
        )
        .unwrap();
        fs::write(&first.path, &first.bytes).unwrap();
        let second = prepare_new_ticket(
            &project,
            "LC",
            &NewTicket {
                title: "And again".to_owned(),
                ..NewTicket::default()
            },
            "2026-08-25T09:01:00Z",
        )
        .unwrap();
        fs::write(&second.path, &second.bytes).unwrap();

        assert_eq!(number_of(&first.key), 41, "{} follows LC-40b", first.key);
        assert_eq!(
            number_of(&second.key),
            42,
            "{} follows {}",
            second.key,
            first.key
        );
        assert!(valid_ticket_key(&first.key));
        assert!(valid_ticket_key(&second.key));
    }

    /// A minted key carries exactly one trailing character, and it comes out of
    /// the alphabet the format documents.
    #[test]
    fn a_minted_key_carries_one_character_from_the_alphabet() {
        let temp = tempfile::tempdir().unwrap();
        let mut seen = std::collections::BTreeSet::new();
        for index in 0..40 {
            let project = temp.path().join(format!("project-{index}"));
            fs::create_dir_all(project.join(".longclaw/tickets")).unwrap();
            let write = prepare_new_ticket(
                &project,
                "LC",
                &NewTicket {
                    title: "One of many".to_owned(),
                    ..NewTicket::default()
                },
                "2026-08-25T09:00:00Z",
            )
            .unwrap();
            let suffix = write.key.strip_prefix("LC-1").expect(&write.key);
            assert_eq!(suffix.chars().count(), 1, "{} is one character", write.key);
            let character = suffix.chars().next().unwrap();
            assert!(
                super::KEY_SUFFIX_ALPHABET.contains(&(character as u8)),
                "{character} is not in the alphabet"
            );
            seen.insert(character);
        }
        // 40 draws from 24 characters landing on one letter every time is a
        // constant, not a coincidence; the odds of this failing honestly are
        // 24 / 24^40.
        assert!(seen.len() > 1, "the suffix is drawn, not fixed: {seen:?}");
    }

    /// Two writers in one checkout never spend one number twice.
    ///
    /// The property predates the suffix — `create_dir` on the key was the claim,
    /// and the loser bumped — and LC-232 could have quietly taken it away, because
    /// two processes claiming `LC-234q` and `LC-234x` both succeed. Threads here
    /// stand in for the two `longclaw ticket create` processes that have no lock
    /// between them; the app's own creates are serialized by the engine's, so this
    /// is the harder of the two cases.
    #[test]
    fn two_writers_with_no_lock_between_them_never_spend_one_number_twice() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("project");
        fs::create_dir_all(project.join(".longclaw/tickets")).unwrap();

        let keys: Vec<String> = std::thread::scope(|scope| {
            let writers: Vec<_> = (0..8)
                .map(|writer| {
                    let project = project.clone();
                    scope.spawn(move || {
                        (0..4)
                            .map(|round| {
                                let write = prepare_new_ticket(
                                    &project,
                                    "LC",
                                    &NewTicket {
                                        title: format!("Writer {writer} round {round}"),
                                        ..NewTicket::default()
                                    },
                                    "2026-08-25T09:00:00Z",
                                )
                                .expect("every create should be allocated a key");
                                fs::write(&write.path, &write.bytes).unwrap();
                                write.key
                            })
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            writers
                .into_iter()
                .flat_map(|writer| writer.join().expect("a writer thread"))
                .collect()
        });

        assert_eq!(keys.len(), 32);
        let numbers: std::collections::BTreeSet<u64> =
            keys.iter().map(|key| number_of(key)).collect();
        assert_eq!(
            numbers.len(),
            keys.len(),
            "two tickets in one tree spent one number: {keys:?}"
        );
        // And every number from 1 up is spent, because the loser of a race takes
        // the next one rather than skipping past it.
        assert_eq!(numbers.iter().copied().max(), Some(32), "{numbers:?}");
        for key in &keys {
            assert!(valid_ticket_key(key), "{key}");
        }
    }

    /// The start of the alphabet walk is drawn once, not once per letter.
    ///
    /// This is a real defect caught in review rather than a hypothetical: drawing
    /// inside `position`'s predicate gives each letter its own 1-in-24 chance on
    /// its own turn, so the search misses entirely about 36% of the time and
    /// falls back to `a` — roughly 40% of renumbers landing on one letter against
    /// the 4% the design records, which is 4x the re-collision rate the whole
    /// suffix exists to lower.
    ///
    /// Sixty draws with a threshold of fifteen separates the two: the fixed
    /// allocator lands on `a` 2.5 times on average and clears fifteen about once
    /// in a hundred million runs, while the redrawing one averages twenty-four
    /// and falls below fifteen about once in seventy.
    #[test]
    fn a_renumber_does_not_keep_landing_on_the_first_letter() {
        let temp = tempfile::tempdir().unwrap();
        let mut first_letter = 0;
        let mut seen = std::collections::BTreeSet::new();
        for index in 0..60 {
            let project = temp.path().join(format!("project-{index}"));
            fs::create_dir_all(project.join(".longclaw/tickets")).unwrap();
            let write = prepare_new_ticket(
                &project,
                "LC",
                &NewTicket {
                    title: "Collided".to_owned(),
                    ..NewTicket::default()
                },
                "2026-08-25T09:00:00Z",
            )
            .unwrap();
            fs::write(&write.path, &write.bytes).unwrap();
            let id = read_ticket_detail(&project, "LC", &write.key)
                .unwrap()
                .ticket
                .expect("a readable ticket")
                .id;
            let renumbered = super::renumber_ticket_as(
                &project,
                "LC",
                &write.key,
                &id,
                "2026-08-25T09:01:00Z",
                &super::Actor::local_human(),
            )
            .unwrap();
            let letter = renumbered.to.chars().next_back().unwrap();
            if letter == 'a' {
                first_letter += 1;
            }
            seen.insert(letter);
        }
        assert!(
            first_letter < 15,
            "{first_letter} of 60 renumbers landed on `a`; the walk starts from one \
             draw, not one per letter"
        );
        assert!(seen.len() > 1, "the start is drawn, not fixed: {seen:?}");
    }

    /// The number a key spends, for assertions that must not depend on the draw.
    /// Reads it with the module's own splitter rather than a second rule.
    fn number_of(key: &str) -> u64 {
        let sequence = key.split_once('-').expect(key).1;
        super::split_key_suffix(sequence).0.parse().expect(key)
    }

    #[test]
    fn ownership_is_about_whose_key_it_is_and_not_about_the_grammar() {
        assert!(belongs_to_project("LC", "LC-1"));
        assert!(belongs_to_project("LC", "LC-4210"));
        // The trailing character sits behind the first `-`, so ownership never
        // sees it.
        assert!(belongs_to_project("LC", "LC-211p"));
        assert!(!belongs_to_project("LC", "ZZ-211p"));
        // Shape is `valid_ticket_key`'s job, and these are still not ours.
        assert!(!belongs_to_project("LC", "ZZ-1"));
        assert!(!belongs_to_project("LC", "LCX-1"));
        assert!(!belongs_to_project("LC", "lc-1"));
        assert!(!belongs_to_project("LC", "LC"));
        assert!(!belongs_to_project("LC", "notes"));
        assert!(!belongs_to_project("LC", ""));
        // A longer project key is not shadowed by its own prefix.
        assert!(belongs_to_project("LC2", "LC2-1"));
        assert!(!belongs_to_project("LC2", "LC-1"));
    }

    #[test]
    fn the_diagnostic_names_both_keys_and_promises_nothing_was_touched() {
        let message = foreign_project_diagnostic("LC", "ZZ-1").message;
        assert!(message.contains("ZZ-1"));
        assert!(message.contains("ZZ"));
        assert!(message.contains("LC"));
        assert!(message.contains("nothing in it has been changed"));

        // A directory that is not key-shaped at all still gets an answer a human
        // can act on, without being told a prefix it does not have.
        let unshaped = foreign_project_diagnostic("LC", "notes").message;
        assert!(unshaped.contains("notes"));
        assert!(unshaped.contains("LC-<number>"));
    }

    #[test]
    fn a_late_project_creation_failure_removes_the_directory_it_claimed() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("project");
        fs::create_dir(&project).unwrap();

        let error = match initialize_project_with_contract_writer(
            &project,
            "Residue Proof",
            "RP",
            Some("indigo"),
            "2026-08-02T00:00:00Z",
            |_root, _document| {
                Err(crate::core::AppError::new(
                    ErrorCode::Io,
                    "injected agent-contract write failure",
                    true,
                ))
            },
        ) {
            Ok(_) => panic!("the injected contract write should fail"),
            Err(error) => error,
        };

        assert_eq!(error.code, ErrorCode::Io);
        assert!(!project.join(".longclaw/longclaw.yaml").exists());
        assert!(!project.join(".longclaw/tickets").exists());
        assert!(!project.join(".longclaw").exists());
    }

    #[test]
    fn a_late_project_creation_failure_names_pre_existing_residue() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("project");
        fs::create_dir_all(project.join(".longclaw/keep-me")).unwrap();

        let error = match initialize_project_with_contract_writer(
            &project,
            "Residue Naming",
            "RN",
            Some("indigo"),
            "2026-08-02T00:00:00Z",
            |_root, _document| {
                Err(crate::core::AppError::new(
                    ErrorCode::Io,
                    "injected agent-contract write failure",
                    true,
                ))
            },
        ) {
            Ok(_) => panic!("the injected contract write should fail"),
            Err(error) => error,
        };

        assert_eq!(
            error.context["leftBehindReason"],
            "Cleanup was skipped because .longclaw existed before this create attempt"
        );
        let left_behind_paths: BTreeSet<&str> = error.context["leftBehindPaths"].lines().collect();
        assert!(
            left_behind_paths.contains(project.join(".longclaw/longclaw.yaml").to_str().unwrap())
        );
        assert!(left_behind_paths.contains(project.join(".longclaw/tickets").to_str().unwrap()));
        assert!(!left_behind_paths.contains(project.join(".longclaw").to_str().unwrap()));
        assert!(!left_behind_paths.contains(project.join(".longclaw/keep-me").to_str().unwrap()));
        assert!(project.join(".longclaw/keep-me").is_dir());
        assert!(project.join(".longclaw/longclaw.yaml").is_file());
        assert!(project.join(".longclaw/tickets").is_dir());
    }

    /// The folder picker's branch (`screen-specs.md:113-115`) and creation's
    /// refusal have to be the same question asked twice, or the picker sends a
    /// folder to the create form that creation will not take — three answered
    /// questions and then `This folder already holds a LongClaw project`, which
    /// is what LC-170 was filed for.
    #[test]
    fn a_folder_holds_a_project_exactly_when_creating_in_it_would_be_refused() {
        let temp = tempfile::tempdir().unwrap();
        let plain = temp.path().join("plain");
        fs::create_dir(&plain).unwrap();

        assert!(!holds_project(&plain));
        initialize_project_with_contract_writer(
            &plain,
            "Plain",
            "PLN",
            Some("indigo"),
            "2026-08-07T00:00:00Z",
            |_root, _document| Ok(()),
        )
        .expect("a plain folder takes a create");

        assert!(holds_project(&plain));
        let error = match initialize_project_with_contract_writer(
            &plain,
            "Second",
            "SEC",
            Some("indigo"),
            "2026-08-07T00:00:01Z",
            |_root, _document| Ok(()),
        ) {
            Ok(_) => panic!("a folder that holds a project should refuse a create"),
            Err(error) => error,
        };
        assert_eq!(error.code, ErrorCode::InvalidProject);
        assert!(error.message.contains("already holds a LongClaw project"));
    }

    /// `.longclaw/` is not the question — `longclaw.yaml` is. The spec line said
    /// "already contains `.longclaw/`" until LC-170's review, and a picker that
    /// took it literally would call the residue folder of a failed create a
    /// project and send the user to `read_project`, which has nothing to read.
    /// `screen-specs.md:113-115` now names the file, so this pins the spec rather
    /// than a departure from it.
    #[test]
    fn a_longclaw_directory_without_the_project_file_is_not_a_project() {
        let temp = tempfile::tempdir().unwrap();
        let residue = temp.path().join("residue");
        fs::create_dir_all(residue.join(".longclaw/tickets")).unwrap();

        assert!(!holds_project(&residue));
        // A folder nobody has made yet answers rather than failing: the question
        // is asked of whatever the native picker hands back.
        assert!(!holds_project(&temp.path().join("never-existed")));
    }

    #[test]
    fn a_directory_from_another_project_degrades_with_its_bytes_intact() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("project");
        let directory = project.join(".longclaw/tickets/ZZ-1");
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("ticket.md");
        let raw = concat!(
            "---\n",
            "format: longclaw.ticket/v1\n",
            "id: 019c8ca0-0000-7000-8000-0000000000ff\n",
            "key: ZZ-1\n",
            "title: A ticket of another project\n",
            "status: todo\n",
            "priority: none\n",
            "created_at: 2026-07-29T00:00:00Z\n",
            "updated_at: 2026-07-29T00:00:00Z\n",
            "---\n",
            "\nIts directory and its frontmatter agree with each other.\n",
        );
        fs::write(&path, raw).unwrap();

        // Read as its own project's ticket it is perfectly readable, which is the
        // point: the file is not broken, it is somewhere it does not belong.
        assert!(read_ticket_file(&path, "ZZ").unwrap().parsed.is_ok());

        let file = read_ticket_file(&path, "LC").unwrap();
        assert_eq!(file.key, "ZZ-1");
        let diagnostic = file.parsed.as_ref().expect_err("should be degraded");
        assert_eq!(diagnostic.code, ErrorCode::ParseFailed);
        assert!(!diagnostic.is_read_only());
        assert!(diagnostic.message.contains("ZZ"));
        assert!(diagnostic.message.contains("LC"));
        // Degrading is a display decision, never a repair.
        assert_eq!(fs::read_to_string(&path).unwrap(), raw);
        assert_eq!(file.raw, raw);
    }

    #[test]
    fn a_foreign_prefix_directory_does_not_spend_a_key() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("project");
        let tickets = project.join(".longclaw/tickets");
        fs::create_dir_all(tickets.join("LC-1")).unwrap();
        fs::create_dir_all(tickets.join("ZZ-9")).unwrap();

        let write = prepare_new_ticket(
            &project,
            "LC",
            &NewTicket {
                title: "The next key follows this project's own sequence".to_owned(),
                ..NewTicket::default()
            },
            "2026-07-30T09:00:00Z",
        )
        .unwrap();
        assert_eq!(number_of(&write.key), 2, "{}", write.key);
        assert!(tickets.join("ZZ-9").is_dir());
    }

    #[cfg(unix)]
    #[test]
    fn a_ticket_symlink_that_escapes_the_project_is_refused_and_left_in_place() {
        use std::os::unix::fs::symlink;

        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("project");
        let tickets = project.join(".longclaw/tickets");
        let outside = temp.path().join("outside");
        fs::create_dir_all(&tickets).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("ticket.md"), "not in the project").unwrap();
        symlink(&outside, tickets.join("LC-1")).unwrap();

        let error = resolve_ticket_path(&project, "LC-1").unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(outside.join("ticket.md").is_file());
        assert!(scan_ticket_paths(&project).unwrap().is_empty());
    }

    #[test]
    fn a_file_that_is_not_utf8_becomes_a_degraded_record_with_its_bytes_intact() {
        let temp = tempfile::tempdir().unwrap();
        let directory = temp.path().join(".longclaw/tickets/LC-1");
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("ticket.md");
        fs::write(&path, [0xff, 0xfe, b'h', b'i']).unwrap();

        let file = read_ticket_file(&path, "LC").unwrap();
        assert_eq!(file.key, "LC-1");
        assert_eq!(file.relative_path, ".longclaw/tickets/LC-1/ticket.md");
        let diagnostic = file.parsed.as_ref().expect_err("should be degraded");
        assert!(diagnostic.message.contains("UTF-8"));
        assert_eq!(fs::read(&path).unwrap(), [0xff, 0xfe, b'h', b'i']);
    }

    #[test]
    fn a_file_with_no_frontmatter_fence_becomes_a_degraded_record_with_its_bytes_intact() {
        let temp = tempfile::tempdir().unwrap();
        let directory = temp.path().join(".longclaw/tickets/LC-1");
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("ticket.md");
        // Valid UTF-8, this project's directory, and no `---` anywhere: the one
        // shape that reaches `parse` with nothing for it to read (LC-168).
        let raw = "Somebody wrote notes here and never opened a frontmatter block.\n";
        fs::write(&path, raw).unwrap();

        let file = read_ticket_file(&path, "LC").unwrap();
        assert_eq!(file.key, "LC-1");
        assert_eq!(file.relative_path, ".longclaw/tickets/LC-1/ticket.md");
        assert_eq!(file.raw, raw);
        assert_eq!(file.byte_length, raw.len());
        let diagnostic = file.parsed.as_ref().expect_err("should be degraded");
        assert_eq!(diagnostic.code, ErrorCode::ParseFailed);
        assert!(diagnostic.message.contains("frontmatter delimiter"));
        // A located diagnostic, so the raw-file view has a line to point at (D-52).
        assert_eq!(diagnostic.line, Some(1));
        assert!(!diagnostic.is_read_only());

        // The row the index would carry, which is what reaches a snapshot.
        let TicketRow::Degraded(row) = file.row() else {
            panic!("a file with no frontmatter must produce a degraded row");
        };
        assert_eq!(row.key, "LC-1");
        assert_eq!(row.byte_length, raw.len());
        assert!(!row.read_only);
        // Degrading is a display decision, never a repair.
        assert_eq!(fs::read_to_string(&path).unwrap(), raw);
    }

    #[test]
    fn a_registered_attachment_with_no_bytes_is_reported_and_an_orphan_file_is_kept() {
        let temp = tempfile::tempdir().unwrap();
        let directory = temp.path().join(".longclaw/tickets/LC-1");
        fs::create_dir_all(directory.join("attachments")).unwrap();
        fs::write(
            directory.join("ticket.md"),
            concat!(
                "---\n",
                "format: longclaw.ticket/v1\n",
                "id: storage-attachments\n",
                "key: LC-1\n",
                "title: Attachment states\n",
                "status: todo\n",
                "priority: none\n",
                "created_at: 2026-07-29T00:00:00Z\n",
                "updated_at: 2026-07-29T00:00:00Z\n",
                "---\n",
                "\n",
                "## Attachments\n",
                "\n",
                "<!-- longclaw:attachment\n",
                "id: att_gone\n",
                "file: attachments/att_gone-missing.txt\n",
                "name: missing.txt\n",
                "media_type: text/plain\n",
                "size: 3\n",
                "added_at: 2026-07-29T00:00:00Z\n",
                "added_by:\n",
                "  type: human\n",
                "  id: local\n",
                "-->\n",
                "[missing.txt](./attachments/att_gone-missing.txt)\n",
                "<!-- /longclaw:attachment -->\n",
            ),
        )
        .unwrap();
        fs::write(directory.join("attachments/stray.txt"), "stray").unwrap();

        let detail = read_ticket_detail(temp.path(), "LC", "LC-1").unwrap();
        assert_eq!(detail.missing_attachments, vec!["att_gone".to_owned()]);
        assert_eq!(
            detail.orphan_attachments,
            vec![crate::core::OrphanAttachment {
                file: "attachments/stray.txt".to_owned(),
                size: 5,
                media_type: Some("text/plain".to_owned()),
            }]
        );
        assert!(directory.join("attachments/stray.txt").is_file());
        assert!(!detail.raw_truncated);
        assert!(detail.ticket.is_some());
        assert!(detail.diagnostic.is_none());
    }
}
