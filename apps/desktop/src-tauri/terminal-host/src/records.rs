//! Agent records (LC-291a 6.1, spec § Status and § Agent session ids).
//!
//! An agent's hook reports to the host, through `longclaw terminal
//! agent-event`, what the agent on a terminal just did. The host keeps one
//! record per terminal: which agent, its session id, the folder the session
//! started in, the shell it ran under, and its status (_working_, _done_,
//! _needs you_). The host keeps them, not the app, because agents start and
//! stop while the app is closed.
//!
//! Every change is written to `agents.json` in the host's state folder at
//! once and atomically — a sibling file, synced, renamed over the old one —
//! so the records outlive the host: a crash, a handover (the new host reads
//! the file the old one wrote) and a logout or reboot. A record whose shell is
//! gone is what a resume (6.3) is decided from, so nothing here retires a
//! record because its shell ended; only the session's end, the terminal being
//! closed, or a new shell taking its id does.
//!
//! The status lives in the record too, so it survives a handover with it.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::process::ProcessIdentity;
use crate::protocol::{Agent, AgentEvent, AgentState, AgentStatus, TerminalId};

/// What resuming a terminal's agent needs (LC-291a 6.3): the line to type and
/// the folder to type it in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Resume {
    pub agent: Agent,
    /// The agent's resume command, its session id checked and quoted.
    pub command: String,
    pub cwd: Option<PathBuf>,
}

/// The records' file, in the host's state folder.
pub const FILE: &str = "agents.json";

/// Where an unreadable records file is moved, so it is kept for a person to
/// look at rather than written over. If one is there already, the next goes
/// to the first free `agents.invalid.<n>.json`.
pub const INVALID: &str = "agents.invalid.json";

/// Where an unreadable records file in `folder` is moved: [`INVALID`], or,
/// when an earlier one is already there, the first `agents.invalid.<n>.json`
/// not taken, so no file set aside is ever written over.
fn set_aside(folder: &Path) -> PathBuf {
    let free = |name: String| {
        let path = folder.join(name);
        fs::symlink_metadata(&path).is_err().then_some(path)
    };
    free(INVALID.to_owned())
        .or_else(|| (1u32..).find_map(|n| free(format!("agents.invalid.{n}.json"))))
        .unwrap_or_else(|| folder.join(INVALID))
}

/// The document's version. Incompatible changes raise it.
const VERSION: u32 = 1;

/// The longest session id kept. Every agent's is a UUID or close to one; a
/// longer one is not an id, and is not written into a resume command.
pub use crate::protocol::SESSION_ID_CHARS;

/// One terminal's agent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRecord {
    pub terminal: TerminalId,
    pub agent: Agent,
    /// What a resume names. `None` until an event carries one, and always
    /// for an agent that cannot be resumed by id.
    #[serde(default)]
    pub session_id: Option<String>,
    /// The session's working folder: a resume runs there.
    #[serde(default)]
    pub cwd: Option<PathBuf>,
    #[serde(default)]
    pub status: Option<AgentStatus>,
    /// The foreground job that reported this status, across host handoffs.
    /// Older hosts ignore the field and leave it absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status_group: Option<libc::pid_t>,
    /// The shell the agent ran under, so a later host can tell whether it is
    /// still there: a resume is only ever for a terminal whose shell is gone.
    #[serde(default)]
    pub shell: Option<ProcessIdentity>,
}

impl AgentRecord {
    /// How to resume this record's agent, when it is a live record (spec
    /// § Status, 6.3): an agent that can be resumed by id, a session id fit
    /// to type, and no trace of the shell it ran under — a resume is never
    /// for an agent whose shell may still be running it. Whether the host
    /// holds the terminal is the caller's to check.
    pub fn resume(&self) -> Option<Resume> {
        // `probe:terminal --self-test` resumes beside a live shell, and its
        // agent-resume case must see it.
        let alive = self.shell.is_some_and(|shell| shell.is_alive())
            && !crate::handoff::sabotage("resume-while-alive");
        if alive {
            return None;
        }
        let command = self.agent.resume_command(self.session_id.as_deref()?)?;
        Some(Resume {
            agent: self.agent,
            command,
            cwd: self.cwd.clone(),
        })
    }

    /// The record as `terminals` lists it.
    pub fn state(&self) -> AgentState {
        AgentState {
            agent: self.agent,
            status: self.status,
            session_id: self.session_id.clone(),
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Document {
    version: u32,
    records: Vec<AgentRecord>,
}

/// One event, as the host notes it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Event {
    pub terminal: TerminalId,
    pub agent: Agent,
    pub event: AgentEvent,
    pub session_id: Option<String>,
    pub cwd: Option<PathBuf>,
    pub group: Option<libc::pid_t>,
    /// The terminal's shell now.
    pub shell: Option<ProcessIdentity>,
}

/// Every terminal's agent record, kept in memory and on disk.
#[derive(Debug)]
pub struct Records {
    folder: PathBuf,
    records: BTreeMap<TerminalId, AgentRecord>,
    /// Why nothing may be saved: the file on disk could not be read and
    /// could not be moved aside, and a save would replace it (10.2).
    held: Option<String>,
    /// Terminals whose record a new shell is being started in place of
    /// (6.3), in memory only: the record is that shell's to carry or retire,
    /// and no other may resume it meanwhile (LC-291a 17.1).
    claimed: BTreeSet<TerminalId>,
}

impl Records {
    /// The records in `folder`, or none when there are none yet. A file that
    /// cannot be read as records — it does not parse, or it is there but
    /// reading it failed (EACCES, EIO) — is moved aside, to [`INVALID`] or
    /// beside an earlier one there, and the host starts with none, saying so
    /// on its log. Only a file that is not
    /// there at all is "no records yet": anything else was someone's records,
    /// and the next save would write over them. If it cannot be moved aside
    /// either, the records are never saved, so it is still there for a person
    /// to look at.
    pub fn open(folder: &Path) -> Records {
        let path = folder.join(FILE);
        let unreadable = match fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice::<Document>(&bytes) {
                Ok(document) if document.version == VERSION => {
                    return Records {
                        folder: folder.to_path_buf(),
                        records: document
                            .records
                            .into_iter()
                            .map(|record| (record.terminal.clone(), record))
                            .collect(),
                        held: None,
                        claimed: BTreeSet::new(),
                    };
                }
                Ok(document) => format!("is not agent records (version {})", document.version),
                Err(error) => format!("is not agent records ({error})"),
            },
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return Records {
                    folder: folder.to_path_buf(),
                    records: BTreeMap::new(),
                    held: None,
                    claimed: BTreeSet::new(),
                };
            }
            Err(error) => format!("cannot be read ({error})"),
        };
        let aside = set_aside(folder);
        let held = match fs::rename(&path, &aside) {
            Ok(()) => {
                eprintln!(
                    "longclaw-terminal-host: {} {unreadable}; moved to {}",
                    path.display(),
                    aside.display()
                );
                None
            }
            Err(error) => {
                let why = format!(
                    "{} {unreadable} and could not be moved to {} ({error}); \
                     agent records will not be saved",
                    path.display(),
                    aside.display()
                );
                eprintln!("longclaw-terminal-host: {why}");
                Some(why)
            }
        };
        Records {
            folder: folder.to_path_buf(),
            records: BTreeMap::new(),
            held,
            claimed: BTreeSet::new(),
        }
    }

    /// Claim terminal `id`'s place for one new shell (6.3). False when
    /// another has it already: what is resumed there is resumed once.
    /// Carrying or retiring the record lets the claim go, as does
    /// [`Records::release`].
    pub fn claim(&mut self, id: &TerminalId) -> bool {
        self.claimed.insert(id.clone())
    }

    /// Let go of a claim on `id`'s place, its record left as it is.
    pub fn release(&mut self, id: &TerminalId) {
        self.claimed.remove(id);
    }

    pub fn get(&self, terminal: &TerminalId) -> Option<&AgentRecord> {
        self.records.get(terminal)
    }

    pub fn all(&self) -> impl Iterator<Item = &AgentRecord> {
        self.records.values()
    }

    /// Note what an agent's hook reported, and write the records if that
    /// changed them.
    ///
    /// - `sessionStart` records the session, in place of any record before it.
    /// - `sessionEnd` retires the record, unless it names another agent or
    ///   another session: a session that ended is not the one recorded.
    /// - `working`, `done` and `needsYou` set the status, recording the agent
    ///   first if no record names it — the hook may have been added mid-session,
    ///   and a status catches up on the next event.
    ///
    /// The memory is changed even when the write fails, so the status is
    /// still listed; the error says the disk is behind.
    pub fn note(&mut self, event: Event) -> io::Result<()> {
        let Event {
            terminal,
            agent,
            event,
            session_id,
            cwd,
            shell,
            group,
        } = event;
        let session_id = session_id
            .filter(|_| agent.resumable())
            .filter(|id| !id.is_empty() && id.chars().count() <= SESSION_ID_CHARS);
        let before = self.records.get(&terminal).cloned();
        let current = before.as_ref().filter(|record| record.agent == agent);
        let after = match event {
            AgentEvent::SessionStart => Some(AgentRecord {
                terminal: terminal.clone(),
                agent,
                session_id,
                cwd,
                status: None,
                status_group: None,
                shell,
            }),
            AgentEvent::SessionEnd => {
                let other_session = matches!(
                    (current.and_then(|record| record.session_id.as_ref()), &session_id),
                    (Some(recorded), Some(ended)) if recorded != ended
                );
                if current.is_none() || other_session {
                    before.clone()
                } else {
                    None
                }
            }
            AgentEvent::Working | AgentEvent::Done | AgentEvent::NeedsYou => {
                let status = match event {
                    AgentEvent::Working => AgentStatus::Working,
                    AgentEvent::Done => AgentStatus::Done,
                    _ => AgentStatus::NeedsYou,
                };
                let mut record = current.cloned().unwrap_or_else(|| AgentRecord {
                    terminal: terminal.clone(),
                    agent,
                    session_id: None,
                    cwd: None,
                    status: None,
                    status_group: None,
                    shell,
                });
                record.status = Some(status);
                record.status_group = group;
                // The latest event's session is the one running.
                if session_id.is_some() {
                    record.session_id = session_id;
                }
                if record.cwd.is_none() {
                    record.cwd = cwd;
                }
                if record.shell.is_none() {
                    record.shell = shell;
                }
                Some(record)
            }
        };
        if after == before {
            return Ok(());
        }
        match after {
            Some(record) => self.records.insert(terminal, record),
            None => self.records.remove(&terminal),
        };
        self.save()
    }

    /// Another job or the shell is in front of `terminal`'s agent (6.2): the
    /// agent quit, or was put in the background, so what it last said is no
    /// longer true of the terminal. Its status goes; the record, and the
    /// session a resume names, stay. An agent that quit without a session
    /// end (Codex's `exit`, Antigravity, which has none) would otherwise
    /// mark whatever runs next with its last status.
    pub fn quiet(&mut self, terminal: &TerminalId) -> io::Result<()> {
        match self.records.get_mut(terminal) {
            Some(record) if record.status.is_some() => {
                record.status = None;
                record.status_group = None;
                self.save()
            }
            _ => Ok(()),
        }
    }

    /// Forget terminal `terminal`'s record: it was closed, or a new shell has
    /// its id.
    pub fn retire(&mut self, terminal: &TerminalId) -> io::Result<()> {
        self.claimed.remove(terminal);
        if self.records.remove(terminal).is_some() {
            self.save()
        } else {
            Ok(())
        }
    }

    /// Move terminal `from`'s record to `to`, a new shell resuming its agent
    /// there (6.3): the session is the same one, now under `shell`, and
    /// nothing is known yet of what it is doing. A later logout can resume
    /// it again from here.
    pub fn carry(
        &mut self,
        from: &TerminalId,
        to: &TerminalId,
        shell: Option<ProcessIdentity>,
    ) -> io::Result<()> {
        self.claimed.remove(from);
        let Some(mut record) = self.records.remove(from) else {
            return Ok(());
        };
        record.terminal = to.clone();
        record.status = None;
        record.status_group = None;
        record.shell = shell;
        self.records.insert(to.clone(), record);
        self.save()
    }

    /// Write every record, atomically: a sibling file, synced, renamed over
    /// the old one, and the folder synced so the rename is kept.
    fn save(&self) -> io::Result<()> {
        if let Some(why) = &self.held {
            return Err(io::Error::other(why.clone()));
        }
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&self.folder)?;
        let document = Document {
            version: VERSION,
            records: self.records.values().cloned().collect(),
        };
        let bytes = serde_json::to_vec_pretty(&document)?;
        let partial = self.folder.join(format!(".{FILE}.partial"));
        {
            let mut file = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(&partial)?;
            file.write_all(&bytes)?;
            file.sync_all()?;
        }
        fs::rename(&partial, self.folder.join(FILE))?;
        File::open(&self.folder)?.sync_all()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn folder() -> PathBuf {
        static COUNT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "lcrec-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn id(id: &str) -> TerminalId {
        TerminalId(id.into())
    }

    fn event(terminal: &str, agent: Agent, event: AgentEvent, session: Option<&str>) -> Event {
        Event {
            terminal: id(terminal),
            agent,
            event,
            session_id: session.map(str::to_owned),
            cwd: Some(PathBuf::from("/p")),
            group: None,
            shell: Some(ProcessIdentity {
                pid: 42,
                start_time: 7,
            }),
        }
    }

    #[test]
    fn a_session_is_recorded_kept_on_disk_and_retired_at_its_end() {
        let dir = folder();
        let mut records = Records::open(&dir);
        records
            .note(event(
                "t1",
                Agent::Claude,
                AgentEvent::SessionStart,
                Some("s1"),
            ))
            .unwrap();
        records
            .note(event("t1", Agent::Claude, AgentEvent::Working, Some("s1")))
            .unwrap();

        let reopened = Records::open(&dir);
        let record = reopened.get(&id("t1")).expect("kept on disk");
        assert_eq!(record.session_id.as_deref(), Some("s1"));
        assert_eq!(record.status, Some(AgentStatus::Working));
        assert_eq!(record.cwd.as_deref(), Some(Path::new("/p")));
        assert_eq!(record.shell.map(|shell| shell.pid), Some(42));

        records
            .note(event(
                "t1",
                Agent::Claude,
                AgentEvent::SessionEnd,
                Some("s1"),
            ))
            .unwrap();
        assert!(records.get(&id("t1")).is_none());
        assert!(
            Records::open(&dir).get(&id("t1")).is_none(),
            "retired on disk too"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn quieting_a_record_drops_its_status_and_keeps_its_session() {
        let dir = folder();
        let mut records = Records::open(&dir);
        records
            .note(event("t1", Agent::Codex, AgentEvent::NeedsYou, Some("s1")))
            .unwrap();
        records.quiet(&id("t1")).unwrap();
        let reopened = Records::open(&dir);
        let record = reopened.get(&id("t1")).expect("the record stays");
        assert_eq!(record.status, None);
        assert_eq!(record.session_id.as_deref(), Some("s1"));
        // Nothing to quiet is no write and no error.
        records.quiet(&id("t9")).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn statuses_follow_the_events_and_a_status_without_a_start_records_the_agent() {
        let dir = folder();
        let mut records = Records::open(&dir);
        for (happened, status) in [
            (AgentEvent::Working, AgentStatus::Working),
            (AgentEvent::NeedsYou, AgentStatus::NeedsYou),
            (AgentEvent::Working, AgentStatus::Working),
            (AgentEvent::Done, AgentStatus::Done),
        ] {
            records
                .note(event("t2", Agent::Codex, happened, Some("c1")))
                .unwrap();
            assert_eq!(records.get(&id("t2")).unwrap().status, Some(status));
        }
        assert_eq!(
            records.get(&id("t2")).unwrap().session_id.as_deref(),
            Some("c1")
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_end_of_another_session_or_agent_retires_nothing() {
        let dir = folder();
        let mut records = Records::open(&dir);
        records
            .note(event(
                "t1",
                Agent::Claude,
                AgentEvent::SessionStart,
                Some("new"),
            ))
            .unwrap();
        records
            .note(event(
                "t1",
                Agent::Claude,
                AgentEvent::SessionEnd,
                Some("old"),
            ))
            .unwrap();
        records
            .note(event(
                "t1",
                Agent::Grok,
                AgentEvent::SessionEnd,
                Some("new"),
            ))
            .unwrap();
        assert_eq!(
            records.get(&id("t1")).unwrap().session_id.as_deref(),
            Some("new")
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_agent_that_cannot_be_resumed_keeps_no_session_id() {
        let dir = folder();
        let mut records = Records::open(&dir);
        records
            .note(event(
                "t1",
                Agent::Antigravity,
                AgentEvent::SessionStart,
                Some("a1"),
            ))
            .unwrap();
        records
            .note(event(
                "t1",
                Agent::Antigravity,
                AgentEvent::Done,
                Some("a1"),
            ))
            .unwrap();
        let record = records.get(&id("t1")).unwrap();
        assert_eq!(record.session_id, None);
        assert_eq!(record.status, Some(AgentStatus::Done));

        let long = "x".repeat(SESSION_ID_CHARS + 1);
        records
            .note(event(
                "t2",
                Agent::Claude,
                AgentEvent::SessionStart,
                Some(&long),
            ))
            .unwrap();
        assert_eq!(records.get(&id("t2")).unwrap().session_id, None);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn retiring_forgets_a_terminal_and_an_unreadable_file_is_moved_aside() {
        let dir = folder();
        let mut records = Records::open(&dir);
        records
            .note(event(
                "t1",
                Agent::Gemini,
                AgentEvent::SessionStart,
                Some("g1"),
            ))
            .unwrap();
        records.retire(&id("t1")).unwrap();
        assert!(Records::open(&dir).get(&id("t1")).is_none());

        fs::write(dir.join(FILE), b"{ not json").unwrap();
        let records = Records::open(&dir);
        assert_eq!(records.all().count(), 0);
        assert!(!dir.join(FILE).exists());
        assert_eq!(fs::read(dir.join(INVALID)).unwrap(), b"{ not json");
        let _ = fs::remove_dir_all(&dir);
    }

    /// A records file that is there but cannot be read (10.2): not "no
    /// records yet", so it is moved aside rather than written over.
    #[test]
    fn a_file_that_cannot_be_read_is_moved_aside_not_written_over() {
        use std::os::unix::fs::PermissionsExt;

        let dir = folder();
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(FILE), b"someone's records").unwrap();
        fs::set_permissions(dir.join(FILE), fs::Permissions::from_mode(0o000)).unwrap();
        if fs::read(dir.join(FILE)).is_ok() {
            // Running as root, which reads it anyway: nothing to test.
            let _ = fs::remove_dir_all(&dir);
            return;
        }
        let mut records = Records::open(&dir);
        assert_eq!(records.all().count(), 0);
        assert!(!dir.join(FILE).exists(), "moved aside");
        fs::set_permissions(dir.join(INVALID), fs::Permissions::from_mode(0o600)).unwrap();
        assert_eq!(fs::read(dir.join(INVALID)).unwrap(), b"someone's records");
        // Saving after that writes a new file and leaves the old one alone.
        records
            .note(event(
                "t1",
                Agent::Claude,
                AgentEvent::SessionStart,
                Some("s1"),
            ))
            .unwrap();
        assert!(Records::open(&dir).get(&id("t1")).is_some());
        assert_eq!(fs::read(dir.join(INVALID)).unwrap(), b"someone's records");
        let _ = fs::remove_dir_all(&dir);
    }

    /// And if it cannot be moved aside either, nothing is ever saved over it,
    /// whether reading or parsing it failed.
    #[test]
    fn a_file_that_cannot_be_read_or_moved_is_never_saved_over() {
        use std::os::unix::fs::PermissionsExt;

        for unreadable in ["permission", "parse"] {
            let dir = folder();
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join(FILE), b"someone's records").unwrap();
            if unreadable == "permission" {
                fs::set_permissions(dir.join(FILE), fs::Permissions::from_mode(0o000)).unwrap();
                if fs::read(dir.join(FILE)).is_ok() {
                    let _ = fs::remove_dir_all(&dir);
                    continue;
                }
            }
            // A folder that cannot be written to: nothing in it can be
            // renamed.
            fs::set_permissions(&dir, fs::Permissions::from_mode(0o500)).unwrap();
            if fs::write(dir.join("probe"), b"").is_ok() {
                // Running as root, which writes there anyway.
                fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).unwrap();
                let _ = fs::remove_dir_all(&dir);
                continue;
            }
            let mut records = Records::open(&dir);
            // Writable again, so the refusal below is the records' own.
            fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).unwrap();
            assert_eq!(records.all().count(), 0);
            let refused = records.note(event(
                "t1",
                Agent::Claude,
                AgentEvent::SessionStart,
                Some("s1"),
            ));
            assert!(refused.is_err(), "{unreadable}: the save is refused");
            // The memory still has it, so the status is listed.
            assert!(records.get(&id("t1")).is_some());
            fs::set_permissions(dir.join(FILE), fs::Permissions::from_mode(0o600)).unwrap();
            assert_eq!(
                fs::read(dir.join(FILE)).unwrap(),
                b"someone's records",
                "{unreadable}: the file is untouched"
            );
            let _ = fs::remove_dir_all(&dir);
        }
    }

    /// A second unreadable file is set aside beside the first, not over it.
    #[test]
    fn each_unreadable_file_is_kept_and_none_written_over() {
        let dir = folder();
        fs::create_dir_all(&dir).unwrap();
        for (n, bytes) in [b"first".as_slice(), b"second", b"third"]
            .iter()
            .enumerate()
        {
            fs::write(dir.join(FILE), bytes).unwrap();
            let records = Records::open(&dir);
            assert_eq!(records.all().count(), 0);
            assert!(!dir.join(FILE).exists(), "moved aside, #{n}");
        }
        assert_eq!(fs::read(dir.join(INVALID)).unwrap(), b"first");
        assert_eq!(
            fs::read(dir.join("agents.invalid.1.json")).unwrap(),
            b"second"
        );
        assert_eq!(
            fs::read(dir.join("agents.invalid.2.json")).unwrap(),
            b"third"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_record_is_resumed_only_once_its_shell_is_gone() {
        let dir = folder();
        let mut records = Records::open(&dir);
        let mut gone = event("t1", Agent::Claude, AgentEvent::SessionStart, Some("s-1"));
        // No process started at this microsecond: the shell is gone.
        gone.shell = Some(ProcessIdentity {
            pid: std::process::id(),
            start_time: 1,
        });
        records.note(gone).unwrap();
        let resume = records.get(&id("t1")).unwrap().resume().expect("resumable");
        assert_eq!(resume.agent, Agent::Claude);
        assert_eq!(resume.command, "claude --resume 's-1'");
        assert_eq!(resume.cwd.as_deref(), Some(Path::new("/p")));

        // This very process stands in for a shell still running.
        let mut alive = event("t2", Agent::Codex, AgentEvent::SessionStart, Some("c-1"));
        alive.shell = ProcessIdentity::of(std::process::id());
        records.note(alive).unwrap();
        assert_eq!(records.get(&id("t2")).unwrap().resume(), None);

        // No session, or one not fit to type, is nothing to resume.
        let mut hostile = event(
            "t3",
            Agent::Claude,
            AgentEvent::SessionStart,
            Some("x'; id; '"),
        );
        hostile.shell = None;
        records.note(hostile).unwrap();
        assert_eq!(records.get(&id("t3")).unwrap().resume(), None);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn carrying_a_record_moves_its_session_to_the_new_shell() {
        let dir = folder();
        let mut records = Records::open(&dir);
        records
            .note(event(
                "t1",
                Agent::Gemini,
                AgentEvent::NeedsYou,
                Some("g-1"),
            ))
            .unwrap();
        let shell = Some(ProcessIdentity {
            pid: 77,
            start_time: 8,
        });
        records.carry(&id("t1"), &id("t5"), shell).unwrap();
        let reopened = Records::open(&dir);
        assert!(reopened.get(&id("t1")).is_none());
        let record = reopened.get(&id("t5")).expect("carried, on disk");
        assert_eq!(record.terminal, id("t5"));
        assert_eq!(record.session_id.as_deref(), Some("g-1"));
        assert_eq!(record.status, None);
        assert_eq!(record.shell, shell);
        // Nothing to carry is no write and no error.
        records.carry(&id("t9"), &id("t10"), None).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_file_is_private_and_no_partial_is_left() {
        use std::os::unix::fs::PermissionsExt;

        let dir = folder();
        let mut records = Records::open(&dir);
        records
            .note(event(
                "t1",
                Agent::Claude,
                AgentEvent::SessionStart,
                Some("s1"),
            ))
            .unwrap();
        let mode = fs::metadata(dir.join(FILE)).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
        assert!(!dir.join(format!(".{FILE}.partial")).exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
