//! The host's socket protocol (LC-291a, spec § The host and Testing seam 1).
//!
//! The socket carries frames. A frame is a JSON header and a byte payload,
//! each preceded by its length as a big-endian `u32`:
//!
//! ```text
//! u32 header length | header (JSON object with a "type") | u32 payload length | payload
//! ```
//!
//! The payload carries terminal bytes (input, output, a snapshot) so they cross
//! without encoding; it is empty for every other frame. Headers are the two
//! closed, tagged shapes below, camelCase on the wire as ADR 0007 has the app's
//! own IPC: a client sends a [`Request`], the host sends a [`Message`].
//!
//! | request  | answer                                             |
//! |----------|----------------------------------------------------|
//! | `hello`  | `hello`                                            |
//! | `create` | `created`                                          |
//! | `attach` | `snapshot` (the repaint as payload), then the stream: `output` frames, and `exit` last |
//! | `detach` | none; the stream stops                             |
//! | `input`  | none; the payload is written to the shell          |
//! | `resize` | none                                               |
//! | `list`   | `terminals`                                        |
//! | `clear`  | none; each attached stream gets `cleared`          |
//! | `close`  | `closed`; the terminal's processes are hung up and it leaves the list |
//! | `stop`   | `stopped`, once every terminal's processes have gone |
//! | `agentEvent` | `agentNoted`; from `longclaw terminal agent-event`, an agent's hook |
//! | `handoff` | the handoff stream (`handoff.rs`), then the host exits |
//!
//! A request the host refuses is answered with an `error`, in ADR 0010's shape
//! (`code`, `message`, `recoverable`, `context`), and the connection stays
//! open. The spec fixes one thing about the shapes: `hello` and its answer
//! never change, so a newer app can always ask an older host what it speaks.
//!
//! A frame is at most [`MAX_FRAME`] bytes in each part, so a corrupt length
//! cannot make either side allocate without bound.

use std::collections::BTreeMap;
use std::io::{self, Read, Write};
use std::path::PathBuf;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The version `hello` reports. A change to any shape other than `hello`
/// raises it. 2 added the handoff (`handoff`, `adopted`, `received`).
/// 3 adds the app's CLI directory to create. 4 adds `clear`, and each
/// terminal's title, folder and command to `terminals`. 5 adds `close` and
/// `stop`, and whether each terminal is running something to `terminals`.
/// 6 adds each ended terminal's exit code to `terminals`. 7 adds create's
/// `floor`, the number a new terminal's id must be above. 8 adds
/// `agentEvent` and `agentNoted`, and each terminal's `agent` to `terminals`.
/// 9 adds create's `replaces` and `resume`, created's `resumed`, and the
/// `resumable` terminals to `terminals` (LC-291a 6.3).
pub const PROTOCOL_VERSION: u32 = 9;

/// The largest header or payload either side accepts.
pub const MAX_FRAME: u32 = 16 * 1024 * 1024;

/// A terminal's id, unique within one host.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct TerminalId(pub String);

impl std::fmt::Display for TerminalId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// A terminal's size in cells.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Size {
    pub cols: u16,
    pub rows: u16,
}

impl Size {
    /// The range a side may be: a terminal of one column cannot wrap, and a
    /// thousand is past any screen.
    pub const RANGE: std::ops::RangeInclusive<u16> = 2..=1000;

    pub fn is_valid(self) -> bool {
        Self::RANGE.contains(&self.cols) && Self::RANGE.contains(&self.rows)
    }
}

/// The shell a `create` request asks for. `cwd` is the project root;
/// `ticket` is set on a ticket's terminal.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewTerminal {
    #[serde(flatten)]
    pub size: Size,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<PathBuf>,
    /// The app bundle's MacOS folder. The host runs from Application Support.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cli_dir: Option<PathBuf>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ticket: Option<String>,
    /// The new terminal's id is numbered above `t<floor>` (LC-291a 5.1):
    /// the app names every id its rows and its store still hold, so a
    /// host that adopted none of them (after a reboot or a crash) never
    /// gives one of them out again. Absent, the host's own count.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub floor: Option<u64>,
    /// The terminal this shell takes the place of, which the host no
    /// longer holds (LC-291a 6.3): its shell went with a logout, a reboot
    /// or a crash. Its agent record is retired, or carried to the new
    /// terminal when `resume` resumes it. Ignored while the host still
    /// holds it: a live shell's record is its own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replaces: Option<TerminalId>,
    /// Resume the agent `replaces` was running, when the host holds a
    /// live record for it (spec § Status): the new shell is started in
    /// the session's folder and the agent's resume command is typed into
    /// it. The agent is sent nothing else.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub resume: bool,
}

/// What a client asks of the host.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    Hello {
        protocol_version: u32,
    },
    /// Start a shell (`NewTerminal`). A newtype rather than a struct
    /// variant so its fields pass as one value through the client and the
    /// host; the frame is the same, its fields beside `type`.
    Create(NewTerminal),
    Attach {
        id: TerminalId,
    },
    Detach {
        id: TerminalId,
    },
    /// The payload is the bytes to write.
    Input {
        id: TerminalId,
    },
    Resize {
        id: TerminalId,
        #[serde(flatten)]
        size: Size,
    },
    List,
    /// Clear everything but the cursor's line, and the scrollback, in the
    /// host's model and in every attached client's (`cleared`).
    Clear {
        id: TerminalId,
    },
    /// ⌘W (LC-291a 3.6): hang up every process of the terminal, the shell
    /// included, kill whatever is there after a grace, started since or not
    /// (LC-339m), and forget it.
    Close {
        id: TerminalId,
    },
    /// _Quit and Stop All Terminals_ (3.6): close every terminal, and answer
    /// once all of their processes have gone, those of a terminal closed
    /// before included; or with an error, when one could not be stopped and
    /// is still running. What a host left before it handed over is not known
    /// to the next one.
    Stop,
    /// An agent's hook, through `longclaw terminal agent-event` (LC-291a
    /// 6.1): what the agent running on terminal `id` just did. The host keeps
    /// it as the terminal's agent record (`records.rs`).
    AgentEvent {
        id: TerminalId,
        agent: Agent,
        event: AgentEvent,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        session_id: Option<String>,
        /// The session's working folder, which a resume runs in.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        cwd: Option<PathBuf>,
    },
    /// From a newer host in receive mode: send me your terminals
    /// (`handoff.rs`). The answer is the handoff stream, not a frame.
    Handoff,
    /// From the receiving host, during a handoff: this terminal is mine now.
    Adopted {
        id: TerminalId,
    },
    /// From the receiving host, after the end marker: every terminal arrived.
    /// The old host lets go of the lock and exits on this, and not before.
    Received,
}

/// What the host sends.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Message {
    Hello {
        protocol_version: u32,
        /// Whether this host is handing its terminals to a newer one
        /// (checklist 2.3). A client that sees `true` reconnects shortly and
        /// finds the new host, with the same terminals, at the same socket.
        handoff: bool,
    },
    Created {
        id: TerminalId,
        pid: u32,
        /// The agent resumed in it (LC-291a 6.3), when create asked to
        /// resume and there was one to resume.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        resumed: Option<Agent>,
    },
    /// The payload repaints the terminal on a fresh one of this size.
    Snapshot {
        id: TerminalId,
        #[serde(flatten)]
        size: Size,
    },
    /// The payload is what the shell wrote.
    Output {
        id: TerminalId,
    },
    /// _Clear Terminal_ ran here: clear the pane as xterm's `clear` does,
    /// after every frame before this one.
    Cleared {
        id: TerminalId,
    },
    /// The shell has ended: the last frame for this terminal. `code` is its
    /// exit status, or `signal` the signal that ended it.
    Exit {
        id: TerminalId,
        code: Option<i32>,
        signal: Option<i32>,
    },
    Terminals {
        terminals: Vec<TerminalInfo>,
        /// The terminals the host no longer holds whose agent it could
        /// resume (LC-291a 6.3): a live record with a session id, and no
        /// trace of the shell it ran under. Never one it holds.
        #[serde(default)]
        resumable: Vec<Resumable>,
    },
    /// The terminal is closed: it is no longer listed, and its processes are
    /// on their way out.
    Closed {
        id: TerminalId,
    },
    /// Every terminal is closed, and every process that was on one has gone.
    Stopped,
    /// The agent event is kept.
    AgentNoted {
        id: TerminalId,
    },
    Error(HostError),
}

/// One entry of `terminals`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalInfo {
    pub id: TerminalId,
    pub pid: u32,
    pub exited: bool,
    /// How many clients are receiving its stream.
    pub attached: usize,
    /// The last title set, while the foreground process group that set it is
    /// still in front (or always, when the host cannot tell who set it).
    #[serde(default)]
    pub title: Option<String>,
    /// The working folder of the process in the foreground.
    #[serde(default)]
    pub cwd: Option<PathBuf>,
    /// The foreground process's command line, as its name shows it.
    #[serde(default)]
    pub command: Option<String>,
    /// Whether anything besides the shell is on the terminal: a foreground
    /// job or a background one (`jobs.rs`, the running rule). ⌘W warns when
    /// it is.
    #[serde(default)]
    pub running: bool,
    /// The code an ended shell exited with (LC-291a 3.8): the row's
    /// `exited N`. `None` while it runs, and when there is no code to give:
    /// a signal ended it, or it was adopted in a handoff and is not this
    /// host's child to collect.
    #[serde(default)]
    pub exit_code: Option<i32>,
    /// The agent its hook last reported on it, and what that agent is doing
    /// (LC-291a 6.1). `None` when no hook has reported, or the session ended.
    #[serde(default)]
    pub agent: Option<AgentState>,
}

/// A terminal whose agent can be resumed (LC-291a 6.3): `terminals`'
/// `resumable`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Resumable {
    pub id: TerminalId,
    pub agent: Agent,
}

/// An agent LongClaw has a hook for (spec § Agents): the `--agent` of
/// `longclaw terminal agent-event`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    Claude,
    Codex,
    Grok,
    Gemini,
    Antigravity,
}

impl Agent {
    pub const ALL: [Agent; 5] = [
        Agent::Claude,
        Agent::Codex,
        Agent::Grok,
        Agent::Gemini,
        Agent::Antigravity,
    ];

    /// The name `--agent` takes.
    pub fn name(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
            Agent::Grok => "grok",
            Agent::Gemini => "gemini",
            Agent::Antigravity => "antigravity",
        }
    }

    pub fn from_name(name: &str) -> Option<Agent> {
        Agent::ALL.into_iter().find(|agent| agent.name() == name)
    }

    /// The command a person types to start it (spec § Agents, the table's
    /// _Command_ column): how it is known in the foreground.
    pub fn command(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
            Agent::Grok => "grok",
            Agent::Gemini => "gemini",
            Agent::Antigravity => "agy",
        }
    }

    /// The agent a foreground command line runs, when its program is one of
    /// the agents' commands: `claude --resume s1` is Claude Code. An
    /// interpreter is looked past to its script (19.1): Codex and Gemini CLI
    /// run as `node …/bin/codex` and `node …/gemini.js`, so the first word
    /// is `node`. The interpreters are the names `is_interpreter` accepts.
    /// Anything else — a shell, `npm run dev`, a script that is not an
    /// agent's — names no agent. The app's table of agents (`agents.tsx`)
    /// reads a command line the same way, with the same interpreters.
    ///
    /// Only the first argument after an interpreter that is not a flag is
    /// read, so a flag's value given as its own word is taken for the
    /// script: `python -W ignore …/claude` and `node -r dotenv/config
    /// …/codex.js` name no agent, and the hook is believed (21.5). That is
    /// deliberate: which flags take a value differs per interpreter and
    /// version, and an agent missed here only leaves [`Agent::reports_on`]
    /// trusting the hook, where a wrong one would make it refuse a true
    /// report. `agentOf` has the same limit; both suites pin it from
    /// `tests/fixtures/interpreters.json`.
    pub fn of_command(command: &str) -> Option<Agent> {
        let named = |program: &str| {
            Agent::ALL
                .into_iter()
                .find(|agent| agent.command() == program)
        };
        let mut words = command.split_whitespace();
        let program = last_part(words.next()?);
        if let Some(agent) = named(program) {
            return Some(agent);
        }
        if !is_interpreter(program) {
            return None;
        }
        let script = words.find(|word| !word.starts_with('-'))?;
        named(script_name(script))
    }

    /// Whether this agent's hook can be believed about a terminal whose
    /// foreground runs `foreground` (spec § Agents, 6.2): not when another
    /// agent is in front. Grok reads Claude Code's hook files as well as its
    /// own, so inside Grok LongClaw's Claude Code hook fires too, as `claude`;
    /// the foreground says it is Grok's turn. Anything that is not an agent's
    /// command — a shell after the agent quit, a `node` the host cannot name
    /// — says nothing against the hook, and it is believed.
    pub fn reports_on(self, foreground: Option<&str>) -> bool {
        foreground
            .and_then(Agent::of_command)
            .is_none_or(|running| running == self)
    }

    /// Whether a session of it can be resumed by its id. Antigravity's
    /// `agy --continue` resumes only the most recent conversation, so it
    /// reports status alone and its record keeps no session id.
    pub fn resumable(self) -> bool {
        !matches!(self, Agent::Antigravity)
    }

    /// The line typed into a new shell to resume session `session` (spec
    /// § Agents, the table's last column), or `None` when this agent cannot
    /// be resumed or `session` is not a session id.
    ///
    /// The id came from an agent's hook payload, so it is never trusted
    /// into a command line: it must look like an id ([`session_id_is_safe`])
    /// and is single-quoted besides, which every shell a login may have
    /// (sh, bash, zsh, fish) reads as one literal word.
    pub fn resume_command(self, session: &str) -> Option<String> {
        if !session_id_is_safe(session) {
            return None;
        }
        let quoted = format!("'{session}'");
        match self {
            Agent::Claude => Some(format!("claude --resume {quoted}")),
            Agent::Codex => Some(format!("codex resume {quoted}")),
            Agent::Grok => Some(format!("grok --resume {quoted}")),
            Agent::Gemini => Some(format!("gemini --resume {quoted}")),
            Agent::Antigravity => None,
        }
    }
}

/// A path's last part: `/opt/homebrew/bin/node` is `node`.
fn last_part(word: &str) -> &str {
    word.rsplit('/').next().unwrap_or(word)
}

/// Whether `program` runs a script an agent may be: `node`, `nodejs`,
/// `bun`, `python`, `pythonN` or `pythonN.M` (`python3`, `python3.12`) and
/// nothing else. `agentOf` in `agents.tsx` accepts exactly these names, and
/// both test suites read one table of them (`tests/fixtures/interpreters.json`)
/// so the two cannot drift apart (21.3).
fn is_interpreter(program: &str) -> bool {
    if matches!(program, "node" | "nodejs" | "bun") {
        return true;
    }
    let Some(version) = program.strip_prefix("python") else {
        return false;
    };
    if version.is_empty() {
        return true;
    }
    let digits = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
    match version.split_once('.') {
        None => digits(version),
        Some((major, minor)) => digits(major) && digits(minor),
    }
}

/// A script's name: its path's last part, without its extension.
fn script_name(word: &str) -> &str {
    let base = last_part(word);
    [".js", ".mjs", ".cjs", ".ts", ".py"]
        .into_iter()
        .find_map(|extension| base.strip_suffix(extension))
        .unwrap_or(base)
}

/// The longest session id put into a resume command. Every agent's is a UUID
/// or close to one.
pub const SESSION_ID_CHARS: usize = 256;

/// Whether `session` may be typed into a shell as a session id: ASCII
/// letters, digits, `-`, `_`, `.` and `:`, starting with a letter or a digit
/// (so it is never read as an option), at most [`SESSION_ID_CHARS`] long.
/// Nothing a shell treats as special — a quote, a space, `$`, `;`, a
/// backtick, a newline or a control byte — can pass.
pub fn session_id_is_safe(session: &str) -> bool {
    session.len() <= SESSION_ID_CHARS
        && session
            .chars()
            .next()
            .is_some_and(|first| first.is_ascii_alphanumeric())
        && session
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':'))
}

/// What an agent's hook says happened, after its adapter has mapped the
/// agent's own event names (spec § Status, the event map).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AgentEvent {
    /// A session began, or was resumed or cleared: it is recorded.
    SessionStart,
    /// The session ended: its record is retired.
    SessionEnd,
    /// A prompt was submitted.
    Working,
    /// The agent finished its turn.
    Done,
    /// The agent is waiting on the person: a permission, a question.
    NeedsYou,
}

/// What a terminal's agent is doing, as its last event said.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AgentStatus {
    Working,
    Done,
    NeedsYou,
}

/// A terminal's agent, as `terminals` lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentState {
    pub agent: Agent,
    /// `None` between a session's start and its first prompt.
    pub status: Option<AgentStatus>,
    /// The session a resume would name; `None` when no event carried one, or
    /// the agent cannot be resumed by id.
    pub session_id: Option<String>,
}

/// A refused request, in ADR 0010's shape.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HostError {
    pub code: ErrorCode,
    pub message: String,
    /// Whether trying again may succeed.
    pub recoverable: bool,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub context: BTreeMap<String, String>,
}

/// What a client switches on. Closed: a new failure gets a new code.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// The frame is not a request this host knows, or a field is out of range.
    BadRequest,
    /// No terminal has that id.
    UnknownTerminal,
    /// The shell could not be started.
    SpawnFailed,
    /// Writing to or resizing the terminal failed.
    TerminalIo,
    /// The host is handing its terminals to a newer one and starts none
    /// meanwhile. Try again on the new host.
    HandingOff,
}

impl HostError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        HostError {
            code,
            message: message.into(),
            recoverable: matches!(
                code,
                ErrorCode::SpawnFailed | ErrorCode::TerminalIo | ErrorCode::HandingOff
            ),
            context: BTreeMap::new(),
        }
    }

    pub fn with(mut self, key: &str, value: impl Into<String>) -> Self {
        self.context.insert(key.to_owned(), value.into());
        self
    }
}

/// One frame as read off the wire: a header not yet known to be well formed,
/// and the payload.
#[derive(Debug, Clone, PartialEq)]
pub struct Frame {
    pub header: Value,
    pub payload: Vec<u8>,
}

impl Frame {
    /// The header as `T`, or why it is not one.
    pub fn decode<T: DeserializeOwned>(&self) -> Result<T, serde_json::Error> {
        T::deserialize(&self.header)
    }
}

/// Write `header` and `payload` as one frame, in one write, so two writers
/// sharing a socket cannot interleave halves of their frames.
pub fn write_frame(
    writer: &mut impl Write,
    header: &impl Serialize,
    payload: &[u8],
) -> io::Result<()> {
    let header = serde_json::to_vec(header)?;
    let mut bytes = Vec::with_capacity(8 + header.len() + payload.len());
    bytes.extend_from_slice(&length(header.len())?.to_be_bytes());
    bytes.extend_from_slice(&header);
    bytes.extend_from_slice(&length(payload.len())?.to_be_bytes());
    bytes.extend_from_slice(payload);
    writer.write_all(&bytes)?;
    writer.flush()
}

/// The next frame, or `None` when the other side closed between frames.
pub fn read_frame(reader: &mut impl Read) -> io::Result<Option<Frame>> {
    let mut length = [0u8; 4];
    match reader.read_exact(&mut length) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(error) => return Err(error),
    }
    let header = read_part(reader, u32::from_be_bytes(length))?;
    let header: Value = serde_json::from_slice(&header)?;
    if !header.is_object() {
        return Err(invalid("a frame header is not a JSON object"));
    }
    reader.read_exact(&mut length)?;
    let payload = read_part(reader, u32::from_be_bytes(length))?;
    Ok(Some(Frame { header, payload }))
}

fn read_part(reader: &mut impl Read, length: u32) -> io::Result<Vec<u8>> {
    if length > MAX_FRAME {
        return Err(invalid("a frame is larger than MAX_FRAME"));
    }
    let mut bytes = vec![0; length as usize];
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

fn length(size: usize) -> io::Result<u32> {
    u32::try_from(size)
        .ok()
        .filter(|&size| size <= MAX_FRAME)
        .ok_or_else(|| invalid("a frame is larger than MAX_FRAME"))
}

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn id(id: &str) -> TerminalId {
        TerminalId(id.into())
    }

    #[test]
    fn an_agent_is_known_by_its_command_in_the_foreground() {
        assert_eq!(Agent::of_command("claude"), Some(Agent::Claude));
        assert_eq!(Agent::of_command("claude --resume s1"), Some(Agent::Claude));
        assert_eq!(
            Agent::of_command("/Users/me/.grok/bin/grok"),
            Some(Agent::Grok)
        );
        assert_eq!(Agent::of_command("agy"), Some(Agent::Antigravity));
        assert_eq!(Agent::of_command("zsh"), None);
        assert_eq!(Agent::of_command("npm run dev"), None);
        assert_eq!(Agent::of_command(""), None);
    }

    #[test]
    fn an_agent_run_by_an_interpreter_is_known_by_its_script() {
        // npm's link for the bin, as zsh runs it through its shebang.
        assert_eq!(
            Agent::of_command("node /Users/me/.nvm/versions/node/v22/bin/codex"),
            Some(Agent::Codex)
        );
        assert_eq!(
            Agent::of_command("node /opt/homebrew/lib/node_modules/@openai/codex/bin/codex.js"),
            Some(Agent::Codex)
        );
        assert_eq!(
            Agent::of_command("node --max-old-space-size=8192 /opt/gemini-cli/bundle/gemini.js"),
            Some(Agent::Gemini)
        );
        assert_eq!(Agent::of_command("bun /x/grok.ts"), Some(Agent::Grok));
        assert_eq!(
            Agent::of_command("python3.12 /x/bin/claude"),
            Some(Agent::Claude)
        );
        // A script that is no agent's, an interpreter alone, a REPL.
        assert_eq!(Agent::of_command("node /opt/gemini/cli.js"), None);
        assert_eq!(Agent::of_command("node"), None);
        assert_eq!(Agent::of_command("node -i"), None);
        // Only an interpreter is looked past.
        assert_eq!(Agent::of_command("vim codex.js"), None);
        assert_eq!(Agent::of_command("pythonista codex"), None);
    }

    #[test]
    fn the_interpreters_are_the_ones_the_app_looks_past_too() {
        // The same table agents.test.tsx reads (21.3).
        let table: serde_json::Value =
            serde_json::from_str(include_str!("../../tests/fixtures/interpreters.json"))
                .expect("the interpreter table parses");
        let names = |key: &str| -> Vec<String> {
            table[key]
                .as_array()
                .expect("a list of names")
                .iter()
                .map(|name| name.as_str().expect("a name").to_owned())
                .collect()
        };
        for name in names("interpreters") {
            assert!(is_interpreter(&name), "{name} is an interpreter");
            assert_eq!(
                Agent::of_command(&format!("{name} /x/bin/claude")),
                Some(Agent::Claude),
                "{name} is looked past"
            );
        }
        for name in names("notInterpreters") {
            assert!(!is_interpreter(&name), "{name} is no interpreter");
            assert_eq!(Agent::of_command(&format!("{name} /x/bin/claude")), None);
        }
    }

    #[test]
    fn a_flags_separate_value_is_not_skipped_as_the_app_does_not() {
        // The same lines agents.test.tsx reads (21.5): each names an agent
        // without its flag, and none with it.
        let table: serde_json::Value =
            serde_json::from_str(include_str!("../../tests/fixtures/interpreters.json"))
                .expect("the interpreter table parses");
        let lines = table["flagValuesNotSkipped"]
            .as_array()
            .expect("a list of command lines");
        assert!(!lines.is_empty());
        for line in lines {
            let command = line.as_str().expect("a command line");
            let words: Vec<&str> = command.split_whitespace().collect();
            let bare = format!("{} {}", words[0], words[words.len() - 1]);
            assert!(Agent::of_command(&bare).is_some(), "{bare} names an agent");
            assert_eq!(Agent::of_command(command), None, "{command}");
        }
        // A flag and its value in one word is skipped.
        assert_eq!(
            Agent::of_command("node --require=dotenv/config /x/bin/codex.js"),
            Some(Agent::Codex)
        );
    }

    #[test]
    fn a_hook_is_believed_unless_another_agent_is_in_front() {
        // Grok runs LongClaw's Claude Code hook too: it is not Claude's turn.
        assert!(!Agent::Claude.reports_on(Some("grok")));
        assert!(Agent::Grok.reports_on(Some("grok")));
        assert!(Agent::Claude.reports_on(Some("claude")));
        // A shell after the agent quit, or a program the host cannot name.
        assert!(Agent::Claude.reports_on(Some("zsh")));
        assert!(Agent::Gemini.reports_on(Some("node /opt/gemini/cli.js")));
        assert!(Agent::Codex.reports_on(None));
        // Gemini CLI in front, run by node: a Claude event is not its.
        assert!(!Agent::Claude.reports_on(Some("node /opt/bin/gemini")));
        assert!(Agent::Gemini.reports_on(Some("node /opt/bin/gemini")));
    }

    #[test]
    fn a_resume_command_names_its_session_and_nothing_else() {
        let id = "0b9e8c1d-4f2a-4c3e-9a1b-2d3c4e5f6a7b";
        assert_eq!(
            Agent::Claude.resume_command(id).unwrap(),
            format!("claude --resume '{id}'")
        );
        assert_eq!(
            Agent::Codex.resume_command(id).unwrap(),
            format!("codex resume '{id}'")
        );
        assert_eq!(
            Agent::Grok.resume_command(id).unwrap(),
            format!("grok --resume '{id}'")
        );
        assert_eq!(
            Agent::Gemini.resume_command(id).unwrap(),
            format!("gemini --resume '{id}'")
        );
        assert_eq!(Agent::Antigravity.resume_command(id), None);
        // A hook's payload is not trusted into a command line.
        for hostile in [
            "",
            "s'; rm -rf ~; '",
            "$(touch /tmp/x)",
            "`id`",
            "a b",
            "a;b",
            "a\nb",
            "a\rb",
            "a\u{1b}b",
            "--dangerously-skip-permissions",
            "-s",
            "é",
        ] {
            assert_eq!(Agent::Claude.resume_command(hostile), None, "{hostile:?}");
        }
        assert!(Agent::Claude
            .resume_command(&"a".repeat(SESSION_ID_CHARS))
            .is_some());
        assert_eq!(
            Agent::Claude.resume_command(&"a".repeat(SESSION_ID_CHARS + 1)),
            None
        );
    }

    #[test]
    fn a_frame_round_trips_with_and_without_a_payload() {
        let mut wire = Vec::new();
        write_frame(&mut wire, &Request::List, b"").unwrap();
        write_frame(&mut wire, &Request::Input { id: id("t1") }, b"ls\r\x00\xff").unwrap();
        let mut reader = wire.as_slice();
        let first = read_frame(&mut reader).unwrap().unwrap();
        assert_eq!(first.decode::<Request>().unwrap(), Request::List);
        assert!(first.payload.is_empty());
        let second = read_frame(&mut reader).unwrap().unwrap();
        assert_eq!(
            second.decode::<Request>().unwrap(),
            Request::Input { id: id("t1") }
        );
        assert_eq!(second.payload, b"ls\r\x00\xff");
        assert_eq!(read_frame(&mut reader).unwrap(), None, "a clean end");
    }

    /// The wire shapes, pinned: the app's host client will be written against
    /// these, and `hello` may never change.
    #[test]
    fn the_shapes_on_the_wire() {
        let cases = [
            (
                serde_json::to_value(Request::Hello {
                    protocol_version: 1,
                })
                .unwrap(),
                json!({ "type": "hello", "protocolVersion": 1 }),
            ),
            (
                serde_json::to_value(Message::Hello {
                    protocol_version: 1,
                    handoff: false,
                })
                .unwrap(),
                json!({ "type": "hello", "protocolVersion": 1, "handoff": false }),
            ),
            (
                serde_json::to_value(Request::Create(NewTerminal {
                    size: Size { cols: 80, rows: 24 },
                    cwd: Some("/p".into()),
                    cli_dir: Some("/app".into()),
                    ticket: None,
                    floor: None,
                    replaces: None,
                    resume: false,
                }))
                .unwrap(),
                json!({ "type": "create", "cols": 80, "rows": 24, "cwd": "/p", "cliDir": "/app" }),
            ),
            (
                serde_json::to_value(Request::Create(NewTerminal {
                    size: Size { cols: 80, rows: 24 },
                    cwd: None,
                    cli_dir: None,
                    ticket: None,
                    floor: Some(7),
                    replaces: Some(id("t3")),
                    resume: true,
                }))
                .unwrap(),
                json!({
                    "type": "create", "cols": 80, "rows": 24, "floor": 7,
                    "replaces": "t3", "resume": true,
                }),
            ),
            (
                serde_json::to_value(Message::Created {
                    id: id("t4"),
                    pid: 9,
                    resumed: Some(Agent::Codex),
                })
                .unwrap(),
                json!({ "type": "created", "id": "t4", "pid": 9, "resumed": "codex" }),
            ),
            (
                serde_json::to_value(Message::Created {
                    id: id("t4"),
                    pid: 9,
                    resumed: None,
                })
                .unwrap(),
                json!({ "type": "created", "id": "t4", "pid": 9 }),
            ),
            (
                serde_json::to_value(Message::Terminals {
                    terminals: Vec::new(),
                    resumable: vec![Resumable {
                        id: id("t3"),
                        agent: Agent::Claude,
                    }],
                })
                .unwrap(),
                json!({
                    "type": "terminals",
                    "terminals": [],
                    "resumable": [{ "id": "t3", "agent": "claude" }],
                }),
            ),
            (
                serde_json::to_value(Message::Snapshot {
                    id: id("t1"),
                    size: Size { cols: 80, rows: 24 },
                })
                .unwrap(),
                json!({ "type": "snapshot", "id": "t1", "cols": 80, "rows": 24 }),
            ),
            (
                serde_json::to_value(Message::Exit {
                    id: id("t1"),
                    code: Some(3),
                    signal: None,
                })
                .unwrap(),
                json!({ "type": "exit", "id": "t1", "code": 3, "signal": null }),
            ),
            (
                serde_json::to_value(Request::Close { id: id("t1") }).unwrap(),
                json!({ "type": "close", "id": "t1" }),
            ),
            (
                serde_json::to_value(Message::Closed { id: id("t1") }).unwrap(),
                json!({ "type": "closed", "id": "t1" }),
            ),
            (
                serde_json::to_value(Request::Stop).unwrap(),
                json!({ "type": "stop" }),
            ),
            (
                serde_json::to_value(Message::Stopped).unwrap(),
                json!({ "type": "stopped" }),
            ),
            (
                serde_json::to_value(Request::AgentEvent {
                    id: id("t1"),
                    agent: Agent::Claude,
                    event: AgentEvent::NeedsYou,
                    session_id: Some("s-1".into()),
                    cwd: Some("/p".into()),
                })
                .unwrap(),
                json!({
                    "type": "agentEvent",
                    "id": "t1",
                    "agent": "claude",
                    "event": "needsYou",
                    "sessionId": "s-1",
                    "cwd": "/p",
                }),
            ),
            (
                serde_json::to_value(Message::AgentNoted { id: id("t1") }).unwrap(),
                json!({ "type": "agentNoted", "id": "t1" }),
            ),
            (
                serde_json::to_value(AgentState {
                    agent: Agent::Gemini,
                    status: Some(AgentStatus::Working),
                    session_id: None,
                })
                .unwrap(),
                json!({ "agent": "gemini", "status": "working", "sessionId": null }),
            ),
            (
                serde_json::to_value(Message::Error(
                    HostError::new(ErrorCode::UnknownTerminal, "No terminal t9.").with("id", "t9"),
                ))
                .unwrap(),
                json!({
                    "type": "error",
                    "code": "unknown_terminal",
                    "message": "No terminal t9.",
                    "recoverable": false,
                    "context": { "id": "t9" },
                }),
            ),
        ];
        for (actual, expected) in cases {
            assert_eq!(actual, expected);
        }
    }

    #[test]
    fn a_request_parses_from_the_wire_shape() {
        let frame = Frame {
            header: json!({ "type": "resize", "id": "t2", "cols": 100, "rows": 30 }),
            payload: Vec::new(),
        };
        assert_eq!(
            frame.decode::<Request>().unwrap(),
            Request::Resize {
                id: id("t2"),
                size: Size {
                    cols: 100,
                    rows: 30
                }
            }
        );
        let unknown = Frame {
            header: json!({ "type": "reboot" }),
            payload: Vec::new(),
        };
        assert!(unknown.decode::<Request>().is_err());
    }

    #[test]
    fn a_frame_cut_short_is_an_error_not_an_end() {
        let mut wire = Vec::new();
        write_frame(&mut wire, &Request::List, b"").unwrap();
        wire.truncate(wire.len() - 2);
        assert!(read_frame(&mut wire.as_slice()).is_err());
    }

    #[test]
    fn an_oversized_length_is_refused_before_allocating() {
        let wire = (MAX_FRAME + 1).to_be_bytes();
        let error = read_frame(&mut wire.as_slice()).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidData);
    }

    #[test]
    fn a_header_that_is_not_an_object_is_refused() {
        let mut wire = Vec::new();
        wire.extend_from_slice(&2u32.to_be_bytes());
        wire.extend_from_slice(b"[]");
        wire.extend_from_slice(&0u32.to_be_bytes());
        assert!(read_frame(&mut wire.as_slice()).is_err());
    }
}
