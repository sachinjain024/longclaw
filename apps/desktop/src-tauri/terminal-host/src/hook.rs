//! `longclaw terminal agent-event` (LC-291a 6.1, spec § Modules and § Agents):
//! the command each agent's hook runs.
//!
//! It reads the hook's JSON, maps the agent's own field and event names into
//! the host's event map, and writes one `agentEvent` to the host's socket,
//! named by `LONGCLAW_TERMINAL_SOCKET`, for the terminal named by
//! `LONGCLAW_TERMINAL_ID`. Outside a LongClaw terminal — either variable
//! missing — it does nothing.
//!
//! **It never fails the agent.** An agent runs its hooks on every prompt and
//! every turn, and reads what they print: Claude Code adds a `SessionStart`
//! or `UserPromptSubmit` hook's standard output to the conversation, and
//! treats some exit codes as a refusal. So the command prints nothing on
//! standard output, exits 0 whatever happens, and waits on the host for at
//! most [`PATIENCE`]. Only a usage mistake — a bad `--agent`, which is the
//! installer's to fix — says anything, on standard error. Grok's
//! `idle_prompt` asks the host a question first, and may wait that long twice.
//!
//! The event map (spec § Status), each agent's names into it:
//!
//! | agent        | fields      | start / end                  | working                                                  | done              | needs you |
//! |--------------|-------------|------------------------------|----------------------------------------------------------|-------------------|-----------|
//! | claude       | snake_case  | `SessionStart`, `SessionEnd` | `UserPromptSubmit`, `PostToolUse`, `PostToolUseFailure` | `Stop`            | `Notification` |
//! | codex        | snake_case  | the same                     | `UserPromptSubmit`, `PostToolUse`                        | the same          | `PermissionRequest` (or `Notification`) |
//! | grok         | camelCase   | `SessionStart` only          | the same as claude                                       | the same, or `Notification` of type `idle_prompt` | `Notification` |
//! | gemini       | snake_case  | `SessionStart`, `SessionEnd` | `BeforeAgent`, `AfterTool`                               | `AfterAgent`      | `Notification` of type `ToolPermission` |
//! | antigravity  | camelCase   | `SessionStart` only          | `PreInvocation`                                          | `Stop`            | none |
//!
//! **A tool that ran means working** (10.6): needs you is a tool waiting on
//! the person's approval, and nothing else said the approval had been given,
//! so the bell stayed until the turn ended. A tool that ran, or failed, after
//! it can only have been let through. The event before a tool runs
//! (`PreToolUse`, Gemini CLI's `BeforeTool`) is not used: it comes before the
//! permission prompt, so it cannot clear it. Codex's `PostToolUse` covers a
//! command that failed as well, and it has no `PostToolUseFailure`.
//!
//! **Only the main thread's tools say so** (11.3). A Claude Code subagent
//! runs its own tools, and its hook events carry an `agent_id` that the main
//! thread's do not. A background subagent keeps running while the main
//! thread waits on a permission prompt, so its next tool cleared the bell
//! two seconds after it rang, with the prompt still open (checked on Claude
//! Code 2.1.353). A subagent's `PostToolUse` and `PostToolUseFailure` are
//! therefore ignored. A prompt the subagent itself raised then keeps the bell
//! until the main thread's next event (the `Agent` tool returning, or
//! `Stop`): a bell that stays too long, never one that goes too soon.
//!
//! Codex's turn-complete `notify` program is also understood: it is given its
//! JSON as its last argument rather than on standard input, and its
//! `agent-turn-complete` means _done_. Codex's hooks have no `Notification`:
//! a tool waiting on the person's approval is its `PermissionRequest`.
//!
//! **Not every notification needs you** (10.3). Claude Code's `Notification`
//! carries a `notification_type`, and only the types that wait on the person
//! ring, as only Gemini CLI's `ToolPermission` does: `permission_prompt`,
//! `elicitation_dialog` and `elicitation_url_dialog` (an MCP server's form or
//! browser link), `agent_needs_input` (a background session or a teammate
//! waiting on an answer), and `quota_auto_resume_stale` (a usage limit reset
//! while the Mac slept, and Claude Code waits for Enter). The rest say
//! something happened and wait on nothing: `idle_prompt`, the reminder a
//! minute after a turn ended, which would flip a finished turn back to
//! _needs you_; `auth_success`, `auth_storage_failure`, `elicitation_complete`,
//! `elicitation_response`, `agent_completed`, `quota_auto_resume_fired`,
//! `quota_auto_resume_disabled` and `plugin_notification`. A type not known
//! here is ignored; a payload with no type at all (a Claude Code from before
//! the field) still rings. Source: the `Notification` matcher table of
//! `code.claude.com/docs/en/hooks`. Grok's follow the same rule (LC-299b 3):
//! it documents `permission_prompt`, which waits, and `idle_prompt` and
//! `task_complete`, which do not.
//!
//! **Grok's `idle_prompt` ends a turn still said to be working** (LC-299b 3).
//! Grok sends no `Stop` for a turn that was interrupted or failed, so it would
//! say working until the next prompt. `idle_prompt` comes about a minute after
//! any of its turns ends. That is late enough for another session to have
//! started, or for a background subagent to be waiting on a permission, so it
//! means done only while the terminal's record is Grok's, names the same
//! session and says working. The command asks the host for its list first
//! ([`still_working`]), which every host that takes `agentEvent` answers, so
//! nothing on the socket changes. A needs you is left alone: the host cannot
//! tell a subagent's open prompt from the main session's declined one, so a
//! declined permission keeps its bell until the next event — again a bell that
//! stays too long, never one that goes too soon. Claude Code's `idle_prompt`
//! is still ignored.
//!
//! **A session that ended for no reason of its own is not retired** (10.3).
//! Claude Code and Gemini CLI give `SessionEnd` a `reason`: `clear`,
//! `resume`, `logout` (of the agent's account), `prompt_input_exit` (quit at
//! the prompt: `/exit`, Ctrl+D, Ctrl+C twice) and `other`. A shell hung up at
//! a logout ends its agent for no reason the agent knows of, and its record
//! is what a resume after the reboot is decided from, so a `SessionEnd`
//! whose reason is `other` is ignored: the record stays, and the status goes
//! when the shell is back in front (6.2) or the terminal is closed. Nothing
//! when the hook runs tells a hangup from a quit (the agent and its shell are
//! both still alive, waiting on the hook, and the terminal is not hung up
//! while the host can hear the hook), so this is a trade: a quit that says
//! `other` keeps a record that a reboot would resume, as a Codex `exit`
//! already does. What each agent sends on a hangup and on each way of
//! quitting is checked on a real install (11.5), not here.
//!
//! **Grok's `SessionEnd` is never taken as an end** (LC-299b 1). Grok
//! 1.0.116 gives the reason `shutdown` for `/exit`, Ctrl+D, Ctrl+C twice, a
//! closed terminal and a logout alike (11.5), so no reason tells the hangup a
//! reboot should resume from a quit. The trade is the one above: a Grok that
//! was quit keeps its record until the terminal is closed or another session
//! starts there, and a reboot before then resumes it.
//!
//! **Grok names each event twice** (LC-299b 3). Its hooks guide
//! (`~/.grok/docs/user-guide/10-hooks.md`, Grok 1.0.116) gives
//! `hook_event_name` Claude Code's name (`Stop`) and `hookEventName` its own
//! (`stop`, `post_tool_use`). Either name is taken from either key, since no
//! captured payload has settled it.
//!
//! **A Grok subagent's events are not the session's** (LC-299b 3). They carry
//! a `subagentType`, and a session of their own that a resume must not take
//! for the terminal's. Only a notification that waits on the person counts,
//! and it leaves the recorded session as it is.
//!
//! **A Grok event through Claude Code's hook is dropped** (LC-299b 3). Grok
//! runs the hooks in `~/.claude/settings.json` as well as its own, so each of
//! its events also reaches `--agent claude`, and its payload carries Claude
//! Code's snake_case keys beside its camelCase ones. The host refuses that
//! copy when `grok` is in front ([`Agent::reports_on`]), but believes it when
//! it cannot name what is, and the copy then took over Grok's record. So
//! `--agent claude` ignores a payload with a `hookEventName` or `sessionId` of
//! its own: Claude Code's reference (`code.claude.com/docs/en/hooks`) has
//! neither at the top level of any hook's input. Inside a tool's input or
//! output they are only that tool's data. A payload cut at [`MAX_INPUT`]
//! before those keys is told by `GROK_SESSION_ID`, which Grok gives every
//! hook: its session is that one, or was cut away too.
//!
//! **A Claude Code session is named once there is something to resume**
//! (LC-299b 5). Claude Code writes a session's transcript only once a prompt
//! has been sent (checked on 2.1.358: none at `SessionStart` or at the first
//! `UserPromptSubmit`, there by `Stop`), and `claude --resume` of a session
//! without one exits at once. So a `SessionStart` whose `transcript_path` is
//! not on disk is reported without its session id: the terminal has its
//! agent, and nothing to resume. The first prompt's event names the session.
//! A resumed session has its transcript from the start, and is named then.
//!
//! **A payload over [`MAX_INPUT`] is still read** (11.1). A tool event
//! carries the tool's input and its output, and a large file read or a long
//! command's output makes it megabytes. The command keeps the first
//! [`MAX_INPUT`] bytes, reads the rest to nothing — inside a LongClaw
//! terminal or not — so the agent's write never meets a closed pipe, and
//! takes the top-level string fields from the part it kept. Claude Code
//! writes the event's name, session and folder before the tool's input and
//! output (its reference's `PostToolUse` example); for the other agents that
//! order is unchecked, and a payload of theirs cut before its name is
//! dropped, as every cut payload was before.
//!
//! Antigravity's names were checked in 6.2 against its hooks reference
//! (`antigravity.google/docs/hooks`): `SessionStart`, `PreInvocation` before
//! each model call, and `Stop` when its loop ends, in a camelCase payload
//! whose conversation is `conversationId`. It has no session end and nothing
//! that waits on the person. Its records keep no session id anyway.

use std::io::{self, Read};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{Map, Value};

use crate::protocol::{
    read_frame, write_frame, Agent, AgentEvent, AgentStatus, Message, Request, TerminalId,
};

/// The longest the command waits on the host, to connect, write and hear
/// back. A host slower than this loses the event, and the status catches up
/// on the next one.
pub const PATIENCE: Duration = Duration::from_secs(1);

/// The most hook JSON the command keeps. A session or turn event is a few
/// hundred bytes, but a tool event carries the tool's input and output and
/// can run to megabytes; past this, only the top-level string fields before
/// the cut are read ([`read_payload`]).
pub const MAX_INPUT: u64 = 1024 * 1024;

/// A hook's standard input: the first [`MAX_INPUT`] bytes, and the rest read
/// and thrown away, so the agent writing it never meets a closed pipe.
pub fn read_input(mut reader: impl Read) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    (&mut reader).take(MAX_INPUT).read_to_end(&mut bytes)?;
    // What was kept is used whether or not the rest could be read.
    let _ = io::copy(&mut reader, &mut io::sink());
    Ok(bytes)
}

/// The hook's JSON, or for one cut at [`MAX_INPUT`], an object of the
/// top-level string fields that came before the cut. Anything else that
/// does not parse is `None`.
pub fn read_payload(bytes: &[u8]) -> Option<Value> {
    match serde_json::from_slice::<Value>(bytes) {
        Ok(payload) => Some(payload),
        Err(_) if bytes.len() as u64 >= MAX_INPUT => leading_strings(bytes).map(Value::Object),
        Err(_) => None,
    }
}

/// The top-level string fields of a JSON object, read up to where `bytes`
/// stop or stop making sense; any other value is skipped. `None` when
/// `bytes` is not the start of an object.
fn leading_strings(bytes: &[u8]) -> Option<Map<String, Value>> {
    let space = |at: &mut usize| {
        while bytes.get(*at).is_some_and(u8::is_ascii_whitespace) {
            *at += 1;
        }
    };
    // The end of the string starting at `at`, past its closing quote.
    let string_end = |at: usize| -> Option<usize> {
        let mut at = at + 1;
        loop {
            match bytes.get(at)? {
                b'"' => return Some(at + 1),
                b'\\' => at += 2,
                _ => at += 1,
            }
        }
    };
    let decode = |from: usize, to: usize| serde_json::from_slice::<String>(&bytes[from..to]).ok();
    let mut fields = Map::new();
    let mut at = 0;
    space(&mut at);
    if bytes.get(at) != Some(&b'{') {
        return None;
    }
    at += 1;
    loop {
        space(&mut at);
        if bytes.get(at) != Some(&b'"') {
            break;
        }
        let Some(end) = string_end(at) else { break };
        let Some(key) = decode(at, end) else { break };
        at = end;
        space(&mut at);
        if bytes.get(at) != Some(&b':') {
            break;
        }
        at += 1;
        space(&mut at);
        if bytes.get(at) == Some(&b'"') {
            let Some(end) = string_end(at) else { break };
            let Some(value) = decode(at, end) else { break };
            fields.insert(key, Value::String(value));
            at = end;
        } else {
            // Skip a number, literal, array or object to the comma after it.
            let mut depth = 0usize;
            loop {
                match bytes.get(at) {
                    None => return Some(fields),
                    Some(b'"') => match string_end(at) {
                        Some(end) => at = end,
                        None => return Some(fields),
                    },
                    Some(b'{' | b'[') => {
                        depth += 1;
                        at += 1;
                    }
                    Some(b'}' | b']') if depth > 0 => {
                        depth -= 1;
                        at += 1;
                    }
                    Some(b',' | b'}') if depth == 0 => break,
                    Some(_) => at += 1,
                }
            }
        }
        space(&mut at);
        if bytes.get(at) != Some(&b',') {
            break;
        }
        at += 1;
    }
    Some(fields)
}

/// What one hook means to the host.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hook {
    pub event: AgentEvent,
    pub session_id: Option<String>,
    pub cwd: Option<PathBuf>,
    /// Only for a turn of this session that is still working: Grok's
    /// `idle_prompt` (LC-299b 3).
    pub if_working: bool,
}

/// Grok's own name for an event it shares with Claude Code, as Claude Code's;
/// any other name as it is.
fn claudes_name(name: &str) -> &str {
    match name {
        "session_start" => "SessionStart",
        "session_end" => "SessionEnd",
        "user_prompt_submit" => "UserPromptSubmit",
        "post_tool_use" => "PostToolUse",
        "post_tool_use_failure" => "PostToolUseFailure",
        "notification" => "Notification",
        "stop" => "Stop",
        other => other,
    }
}

/// Whether Grok's `payload` comes from a subagent's session, not the
/// terminal's.
fn from_grok_subagent(payload: &Value) -> bool {
    ["subagentType", "agent_type"]
        .iter()
        .any(|key| payload.get(key).is_some_and(|kind| !kind.is_null()))
}

/// Whether `payload` names a transcript that is not on disk: a Claude Code
/// session no prompt has been sent to (LC-299b 5). One that names none, or
/// whose file cannot be looked for, is taken to have it.
fn without_transcript(payload: &Value) -> bool {
    payload
        .get("transcript_path")
        .and_then(Value::as_str)
        .is_some_and(|path| matches!(Path::new(path).try_exists(), Ok(false)))
}

/// The hook `payload` from `agent`, or `None` for an event the host has no
/// use for (a tool about to run, a compaction, a notification that is not a
/// request).
pub fn parse(agent: Agent, payload: &Value) -> Option<Hook> {
    let text = |key: &str| payload.get(key).and_then(Value::as_str);
    // Codex's `notify`, which has its own shape.
    if agent == Agent::Codex && text("type").is_some() {
        return (text("type") == Some("agent-turn-complete")).then(|| Hook {
            event: AgentEvent::Done,
            session_id: text("thread-id").map(str::to_owned),
            cwd: text("cwd").map(PathBuf::from),
            if_working: false,
        });
    }
    // Grok runs Claude Code's hooks beside its own (LC-299b 3).
    if agent == Agent::Claude
        && ["hookEventName", "sessionId"]
            .iter()
            .any(|key| payload.get(key).is_some())
    {
        return None;
    }
    let (session_id, name) = match agent {
        Agent::Grok => (
            text("sessionId").or_else(|| text("session_id")),
            text("hook_event_name")
                .or_else(|| text("hookEventName"))
                .map(claudes_name),
        ),
        Agent::Antigravity => (text("conversationId"), text("hookEventName")),
        _ => (text("session_id"), text("hook_event_name")),
    };
    let subagent = agent == Agent::Grok && from_grok_subagent(payload);
    let mut if_working = false;
    let event = match (agent, name?) {
        // A subagent's turn is not the session's (LC-299b 3).
        (Agent::Grok, name) if subagent && name != "Notification" => return None,
        (_, "SessionStart") => AgentEvent::SessionStart,
        (Agent::Antigravity, "PreInvocation") => AgentEvent::Working,
        (Agent::Antigravity, "Stop") => AgentEvent::Done,
        (Agent::Antigravity, _) => return None,
        // Grok gives a hangup and a quit the same reason (LC-299b 1).
        (Agent::Grok, "SessionEnd") => return None,
        // A session ended by a hangup is one a resume may want (10.3).
        (_, "SessionEnd") if text("reason") == Some("other") => return None,
        (_, "SessionEnd") => AgentEvent::SessionEnd,
        (Agent::Gemini, "BeforeAgent") => AgentEvent::Working,
        (Agent::Gemini, "AfterAgent") => AgentEvent::Done,
        (Agent::Gemini, "Notification") => {
            if text("notification_type") != Some("ToolPermission") {
                return None;
            }
            AgentEvent::NeedsYou
        }
        (Agent::Gemini, "AfterTool") => AgentEvent::Working,
        (Agent::Codex, "PermissionRequest") => AgentEvent::NeedsYou,
        // A subagent's tool says nothing about the main thread's prompt (11.3).
        (Agent::Claude, "PostToolUse" | "PostToolUseFailure") if text("agent_id").is_some() => {
            return None
        }
        (Agent::Claude | Agent::Codex | Agent::Grok, "PostToolUse") => AgentEvent::Working,
        (Agent::Claude | Agent::Grok, "PostToolUseFailure") => AgentEvent::Working,
        (Agent::Claude | Agent::Codex | Agent::Grok, "UserPromptSubmit") => AgentEvent::Working,
        (Agent::Claude | Agent::Codex | Agent::Grok, "Stop") => AgentEvent::Done,
        // Only a notification that waits on the person (10.3).
        (Agent::Claude | Agent::Grok, "Notification") => {
            match text("notification_type").or_else(|| text("notificationType")) {
                None
                | Some(
                    "permission_prompt"
                    | "elicitation_dialog"
                    | "elicitation_url_dialog"
                    | "agent_needs_input"
                    | "quota_auto_resume_stale",
                ) => AgentEvent::NeedsYou,
                // Its turn ended, with or without a `Stop` (LC-299b 3).
                Some("idle_prompt") if agent == Agent::Grok && !subagent => {
                    if_working = true;
                    AgentEvent::Done
                }
                Some(_) => return None,
            }
        }
        (Agent::Codex, "Notification") => AgentEvent::NeedsYou,
        _ => return None,
    };
    Some(Hook {
        event,
        session_id: session_id.filter(|_| !subagent).map(str::to_owned),
        cwd: text("cwd").map(PathBuf::from),
        if_working,
    })
}

/// What the command did, for its tests: it prints none of it.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Not in a LongClaw terminal: nothing was sent, and standard input was
    /// read to nothing.
    Outside,
    /// `--agent` is missing or names no agent LongClaw has a hook for.
    Usage(String),
    /// The hook is one the host has no use for, or its JSON is unreadable.
    Ignored,
    /// The host has the event.
    Noted,
    /// The host could not be reached, or refused the event.
    Undelivered(String),
}

/// The command's arguments after `terminal agent-event`, its environment, and
/// where its hook JSON comes from: standard input, unless a `notify`
/// argument carries it. Standard input is read to its end even when the
/// command has no use for it (outside a LongClaw terminal, a usage mistake),
/// so the agent writing it never meets a closed pipe.
pub fn run(
    arguments: &[String],
    env: impl Fn(&str) -> Option<String>,
    stdin: impl FnOnce() -> Option<Vec<u8>>,
) -> Outcome {
    let present = |name: &str| env(name).filter(|value| !value.is_empty());
    let mut agent = None;
    let mut positional = None;
    let mut usage = None;
    let mut words = arguments.iter();
    while let Some(word) = words.next() {
        match word.as_str() {
            "--agent" => agent = words.next().cloned(),
            _ if word.starts_with("--") => {
                // Read on, so a `notify` argument after it is still seen.
                usage.get_or_insert_with(|| format!("Unknown option {word}."));
            }
            _ => positional = Some(word.clone()),
        }
    }
    // Standard input is read to its end whatever happens next, so the agent
    // writing it never meets a closed pipe (11.1) — but not when `notify`
    // passed its JSON as an argument, since nothing may ever close it then.
    let mut stdin = Some(stdin);
    let mut drain = || {
        if positional.is_none() {
            if let Some(read) = stdin.take() {
                let _ = read();
            }
        }
    };
    let (Some(terminal), Some(socket)) = (
        present("LONGCLAW_TERMINAL_ID"),
        present("LONGCLAW_TERMINAL_SOCKET"),
    ) else {
        drain();
        return Outcome::Outside;
    };
    if let Some(message) = usage {
        drain();
        return Outcome::Usage(message);
    }
    let Some(agent) = agent.as_deref().and_then(Agent::from_name) else {
        drain();
        return Outcome::Usage(format!(
            "--agent must be one of {}.",
            Agent::ALL.map(Agent::name).join(", ")
        ));
    };
    let payload = match positional {
        Some(argument) => Some(argument.into_bytes()),
        None => stdin.take().and_then(|read| read()),
    };
    let Some(payload) = payload.and_then(|bytes| read_payload(&bytes)) else {
        return Outcome::Ignored;
    };
    let Some(mut hook) = parse(agent, &payload) else {
        return Outcome::Ignored;
    };
    // Grok also puts the session in its environment. An `idle_prompt` must say
    // its own: that one may be the session that came after it.
    let grok_session = present("GROK_SESSION_ID");
    if hook.session_id.is_none()
        && agent == Agent::Grok
        && !from_grok_subagent(&payload)
        && !hook.if_working
    {
        hook.session_id = grok_session;
    } else if agent == Agent::Claude
        && grok_session.is_some()
        && (hook.session_id.is_none() || hook.session_id == grok_session)
    {
        // Grok's own event, cut before the keys that say so (LC-299b 3).
        return Outcome::Ignored;
    }
    // After the check above, which reads a missing session as Grok's.
    if agent == Agent::Claude
        && hook.event == AgentEvent::SessionStart
        && without_transcript(&payload)
    {
        hook.session_id = None;
    }
    let (socket, id) = (Path::new(&socket), TerminalId(terminal));
    if hook.if_working {
        match still_working(socket, &id, agent, hook.session_id.as_deref()) {
            Ok(true) => {}
            Ok(false) => return Outcome::Ignored,
            Err(error) => return Outcome::Undelivered(error.to_string()),
        }
    }
    match deliver(socket, id, agent, hook) {
        Ok(()) => Outcome::Noted,
        Err(error) => Outcome::Undelivered(error.to_string()),
    }
}

/// Whether the host at `socket` has `agent` working on terminal `id` in
/// `session`.
fn still_working(
    socket: &Path,
    id: &TerminalId,
    agent: Agent,
    session: Option<&str>,
) -> io::Result<bool> {
    match exchange(socket, &Request::List)? {
        Message::Terminals { terminals, .. } => Ok(terminals
            .into_iter()
            .find(|terminal| terminal.id == *id)
            .and_then(|terminal| terminal.agent)
            .is_some_and(|state| {
                state.agent == agent
                    && state.status == Some(AgentStatus::Working)
                    && session.is_some()
                    && state.session_id.as_deref() == session
            })),
        other => Err(unexpected(other)),
    }
}

/// Write the event to the host at `socket` and wait for it to be noted.
pub fn deliver(socket: &Path, id: TerminalId, agent: Agent, hook: Hook) -> io::Result<()> {
    let request = Request::AgentEvent {
        id,
        agent,
        event: hook.event,
        session_id: hook.session_id,
        cwd: hook.cwd,
    };
    match exchange(socket, &request)? {
        Message::AgentNoted { .. } => Ok(()),
        other => Err(unexpected(other)),
    }
}

/// Send the host at `socket` one request, and read its answer.
fn exchange(socket: &Path, request: &Request) -> io::Result<Message> {
    // A Unix socket connects at once or is refused, so only the exchange
    // needs a time limit.
    let mut stream = UnixStream::connect(socket)?;
    stream.set_read_timeout(Some(PATIENCE))?;
    stream.set_write_timeout(Some(PATIENCE))?;
    write_frame(&mut stream, request, b"")?;
    let frame = read_frame(&mut stream)?
        .ok_or_else(|| io::Error::new(io::ErrorKind::UnexpectedEof, "the host hung up"))?;
    frame
        .decode()
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))
}

/// An answer that is not the one asked for: a refusal, or something else.
fn unexpected(answer: Message) -> io::Error {
    match answer {
        Message::Error(error) => io::Error::other(error.message),
        other => io::Error::other(format!("the host said {other:?}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::os::unix::net::UnixListener;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::thread;

    fn hook(event: AgentEvent, session: Option<&str>, cwd: Option<&str>) -> Option<Hook> {
        Some(Hook {
            event,
            session_id: session.map(str::to_owned),
            cwd: cwd.map(PathBuf::from),
            if_working: false,
        })
    }

    #[test]
    fn each_agents_events_map_into_the_hosts() {
        let claude = |name: &str| {
            parse(
                Agent::Claude,
                &json!({ "session_id": "s", "cwd": "/p", "hook_event_name": name, "source": "startup" }),
            )
        };
        assert_eq!(
            claude("SessionStart"),
            hook(AgentEvent::SessionStart, Some("s"), Some("/p"))
        );
        assert_eq!(claude("SessionEnd").unwrap().event, AgentEvent::SessionEnd);
        assert_eq!(
            claude("UserPromptSubmit").unwrap().event,
            AgentEvent::Working
        );
        assert_eq!(claude("Stop").unwrap().event, AgentEvent::Done);
        assert_eq!(claude("Notification").unwrap().event, AgentEvent::NeedsYou);
        // A tool that ran means the turn is going again: a permission the
        // person just approved is no longer waiting (10.6). Before a tool
        // runs is before its permission prompt, so it says nothing.
        assert_eq!(claude("PostToolUse").unwrap().event, AgentEvent::Working);
        assert_eq!(
            claude("PostToolUseFailure").unwrap().event,
            AgentEvent::Working
        );
        assert_eq!(claude("PreToolUse"), None);
        // A subagent's tool is not the person's answer: a background one
        // keeps running while the main thread's prompt waits (11.3).
        let subagent = |name: &str| {
            parse(
                Agent::Claude,
                &json!({ "session_id": "s", "hook_event_name": name, "agent_id": "a1", "tool_name": "Bash" }),
            )
        };
        assert_eq!(subagent("PostToolUse"), None);
        assert_eq!(subagent("PostToolUseFailure"), None);
        assert_eq!(
            subagent("Notification").unwrap().event,
            AgentEvent::NeedsYou
        );
        assert_eq!(subagent("Stop").unwrap().event, AgentEvent::Done);

        // Grok names an event twice, as Claude Code does in the snake_case
        // key and its own way in the camelCase one, and either will do.
        for (claudes, own, event) in [
            (
                "SessionStart",
                "session_start",
                Some(AgentEvent::SessionStart),
            ),
            (
                "UserPromptSubmit",
                "user_prompt_submit",
                Some(AgentEvent::Working),
            ),
            ("PostToolUse", "post_tool_use", Some(AgentEvent::Working)),
            (
                "PostToolUseFailure",
                "post_tool_use_failure",
                Some(AgentEvent::Working),
            ),
            ("Notification", "notification", Some(AgentEvent::NeedsYou)),
            ("Stop", "stop", Some(AgentEvent::Done)),
            ("SessionEnd", "session_end", None),
            ("PreToolUse", "pre_tool_use", None),
        ] {
            for names in [
                json!({ "hookEventName": own, "hook_event_name": claudes }),
                json!({ "hookEventName": own }),
                json!({ "hookEventName": claudes }),
                json!({ "hook_event_name": claudes }),
            ] {
                let mut payload = names.clone();
                payload["sessionId"] = json!("g");
                payload["cwd"] = json!("/p");
                assert_eq!(
                    parse(Agent::Grok, &payload),
                    event.and_then(|event| hook(event, Some("g"), Some("/p"))),
                    "{names}"
                );
            }
        }

        // Gemini CLI's turn is BeforeAgent and AfterAgent, and only a
        // permission request needs you.
        let gemini = |payload: Value| parse(Agent::Gemini, &payload).map(|hook| hook.event);
        assert_eq!(
            gemini(json!({ "hook_event_name": "BeforeAgent" })),
            Some(AgentEvent::Working)
        );
        assert_eq!(
            gemini(json!({ "hook_event_name": "AfterAgent" })),
            Some(AgentEvent::Done)
        );
        assert_eq!(
            gemini(
                json!({ "hook_event_name": "Notification", "notification_type": "ToolPermission" })
            ),
            Some(AgentEvent::NeedsYou)
        );
        assert_eq!(
            gemini(json!({ "hook_event_name": "Notification", "notification_type": "Other" })),
            None
        );
        assert_eq!(
            gemini(json!({ "hook_event_name": "AfterTool" })),
            Some(AgentEvent::Working)
        );
        assert_eq!(gemini(json!({ "hook_event_name": "BeforeTool" })), None);
        assert_eq!(gemini(json!({ "hook_event_name": "PostToolUse" })), None);
        assert_eq!(gemini(json!({ "hook_event_name": "Stop" })), None);

        // Antigravity reports a turn in camelCase, has no session end, and
        // never needs you.
        let antigravity = |name: &str| {
            parse(Agent::Antigravity, &json!({ "hookEventName": name })).map(|hook| hook.event)
        };
        assert_eq!(antigravity("SessionStart"), Some(AgentEvent::SessionStart));
        assert_eq!(antigravity("PreInvocation"), Some(AgentEvent::Working));
        assert_eq!(antigravity("Stop"), Some(AgentEvent::Done));
        assert_eq!(antigravity("SessionEnd"), None);
        assert_eq!(antigravity("PreToolUse"), None);
        assert_eq!(antigravity("PostToolUse"), None);
        assert_eq!(
            parse(Agent::Antigravity, &json!({ "hook_event_name": "Stop" })),
            None
        );
    }

    /// Claude Code's idle reminder and sign-in notice do not need you (10.3).
    #[test]
    fn only_a_claude_notification_that_waits_on_the_person_needs_you() {
        let notification = |kind: Option<&str>| {
            let mut payload = json!({ "session_id": "s", "hook_event_name": "Notification" });
            if let Some(kind) = kind {
                payload["notification_type"] = json!(kind);
            }
            parse(Agent::Claude, &payload).map(|hook| hook.event)
        };
        // Each type in Claude Code's matcher table, decided on purpose.
        for waits in [
            "permission_prompt",
            "elicitation_dialog",
            "elicitation_url_dialog",
            "agent_needs_input",
            "quota_auto_resume_stale",
        ] {
            assert_eq!(
                notification(Some(waits)),
                Some(AgentEvent::NeedsYou),
                "{waits}"
            );
        }
        for says in [
            "idle_prompt",
            "auth_success",
            "auth_storage_failure",
            "elicitation_complete",
            "elicitation_response",
            "agent_completed",
            "quota_auto_resume_fired",
            "quota_auto_resume_disabled",
            "plugin_notification",
            "a_type_from_a_later_release",
        ] {
            assert_eq!(notification(Some(says)), None, "{says}");
        }
        // A Claude Code from before the field.
        assert_eq!(notification(None), Some(AgentEvent::NeedsYou));
        // Grok's: idle_prompt says the turn ended, and does not ring
        // (LC-299b 3).
        for (kind, event) in [
            ("permission_prompt", Some(AgentEvent::NeedsYou)),
            ("idle_prompt", Some(AgentEvent::Done)),
            ("task_complete", None),
        ] {
            for key in ["notificationType", "notification_type"] {
                let mut payload =
                    json!({ "hookEventName": "notification", "hook_event_name": "Notification" });
                payload[key] = json!(kind);
                assert_eq!(
                    parse(Agent::Grok, &payload).map(|hook| hook.event),
                    event,
                    "{key}: {kind}"
                );
            }
        }
    }

    /// A Grok subagent has a session of its own, which must not become the
    /// one a resume names (LC-299b 3).
    #[test]
    fn a_grok_subagents_events_are_not_the_sessions() {
        let payload = |own: &str, claudes: &str| {
            json!({
                "hookEventName": own, "hook_event_name": claudes,
                "sessionId": "child", "session_id": "child", "subagentType": "explore",
            })
        };
        for (own, claudes) in [
            ("user_prompt_submit", "UserPromptSubmit"),
            ("post_tool_use", "PostToolUse"),
            ("post_tool_use_failure", "PostToolUseFailure"),
            ("stop", "Stop"),
        ] {
            assert_eq!(parse(Agent::Grok, &payload(own, claudes)), None, "{own}");
        }

        // Nor is its idle_prompt the end of the main turn.
        let mut prompt = payload("notification", "Notification");
        prompt["notificationType"] = json!("idle_prompt");
        assert_eq!(parse(Agent::Grok, &prompt), None);

        // Its permission prompt waits on the person, whatever session asked.
        prompt["notificationType"] = json!("permission_prompt");
        let (socket, served) = stub();
        let env = |name: &str| match name {
            "LONGCLAW_TERMINAL_ID" => Some("t1".to_owned()),
            "LONGCLAW_TERMINAL_SOCKET" => Some(socket.display().to_string()),
            "GROK_SESSION_ID" => Some("child".to_owned()),
            _ => None,
        };
        let outcome = run(&words(&["--agent", "grok"]), env, || {
            Some(prompt.to_string().into_bytes())
        });
        assert_eq!(outcome, Outcome::Noted);
        assert!(matches!(
            &served.join().unwrap()[..],
            [Request::AgentEvent {
                event: AgentEvent::NeedsYou,
                session_id: None,
                ..
            }]
        ));
    }

    /// A session ended for no reason of its own — a hangup at logout — keeps
    /// the record a resume is decided from (10.3).
    #[test]
    fn a_session_that_ended_for_no_reason_of_its_own_is_not_an_end() {
        for agent in [Agent::Claude, Agent::Gemini, Agent::Codex] {
            let end = |reason: Option<&str>| {
                let mut payload = json!({ "session_id": "s", "hook_event_name": "SessionEnd" });
                if let Some(reason) = reason {
                    payload["reason"] = json!(reason);
                }
                parse(agent, &payload).map(|hook| hook.event)
            };
            assert_eq!(end(Some("other")), None, "{agent:?}");
            for reason in [
                None,
                Some("prompt_input_exit"),
                Some("clear"),
                Some("resume"),
                Some("logout"),
                Some("exit"),
            ] {
                assert_eq!(
                    end(reason),
                    Some(AgentEvent::SessionEnd),
                    "{agent:?} {reason:?}"
                );
            }
        }
    }

    /// Grok says `shutdown` for a hangup and for every way of quitting, so
    /// none of its ends is taken as one (LC-299b 1).
    #[test]
    fn groks_session_end_is_never_an_end() {
        for reason in [None, Some("shutdown"), Some("other"), Some("exit")] {
            for name in ["session_end", "SessionEnd"] {
                let mut payload = json!({
                    "sessionId": "g", "hookEventName": name, "hook_event_name": "SessionEnd",
                });
                if let Some(reason) = reason {
                    payload["reason"] = json!(reason);
                }
                assert_eq!(parse(Agent::Grok, &payload), None, "{name} {reason:?}");
            }
        }
    }

    /// Grok runs Claude Code's hooks beside its own, and its payload has both
    /// agents' keys: only its own hook takes it (LC-299b 3).
    #[test]
    fn a_grok_payload_through_claudes_hook_is_ignored() {
        for name in [
            "SessionStart",
            "UserPromptSubmit",
            "PostToolUse",
            "PostToolUseFailure",
            "Notification",
            "Stop",
            "SessionEnd",
        ] {
            let mut payload = json!({ "session_id": "g", "hook_event_name": name });
            assert!(parse(Agent::Claude, &payload).is_some(), "{name}");
            // The same keys inside a tool's data are that tool's own.
            let data = json!({ "sessionId": "x", "hookEventName": "x" });
            payload["tool_input"] = data.clone();
            payload["tool_response"] = data;
            assert!(parse(Agent::Claude, &payload).is_some(), "{name}: nested");
            for key in ["hookEventName", "sessionId"] {
                let mut payload = payload.clone();
                payload[key] = json!(name);
                assert_eq!(parse(Agent::Claude, &payload), None, "{name}: {key}");
            }
        }
    }

    /// Cut before its camelCase keys, Grok's payload is told by its session,
    /// or by having none.
    #[test]
    fn an_oversized_grok_payload_through_claudes_hook_is_ignored() {
        let big = "x".repeat(MAX_INPUT as usize);
        let named = format!(
            r#"{{ "session_id": "g", "hook_event_name": "PostToolUse", "tool_response": "{big}", "sessionId": "g" }}"#
        );
        let unnamed = format!(
            r#"{{ "hook_event_name": "PostToolUse", "tool_response": "{big}", "session_id": "g" }}"#
        );
        let outcome = |payload: &str, grok_session: Option<&str>| {
            run(
                &words(&["--agent", "claude"]),
                |name| match name {
                    "LONGCLAW_TERMINAL_ID" => Some("t1".to_owned()),
                    "LONGCLAW_TERMINAL_SOCKET" => Some("/nonexistent/longclaw.sock".to_owned()),
                    "GROK_SESSION_ID" => grok_session.map(str::to_owned),
                    _ => None,
                },
                || read_input(payload.as_bytes()).ok(),
            )
        };
        assert_eq!(outcome(&named, Some("g")), Outcome::Ignored);
        assert_eq!(outcome(&unnamed, Some("g")), Outcome::Ignored);
        // A Claude Code started from inside Grok has a session of its own,
        // and one outside it may have its session cut away.
        assert!(matches!(
            outcome(&named, Some("other")),
            Outcome::Undelivered(_)
        ));
        assert!(matches!(outcome(&unnamed, None), Outcome::Undelivered(_)));
    }

    /// A tool event's output can be megabytes. Cut at MAX_INPUT, its name,
    /// session and folder are still read (11.1).
    #[test]
    fn an_oversized_payload_is_read_from_the_part_kept() {
        // In Claude Code's order, which a `json!` object would sort.
        let big = "x".repeat(MAX_INPUT as usize * 2);
        let payload = format!(
            r#"{{ "session_id": "s\"1", "cwd": "/w", "permission_mode": "default",
                "hook_event_name": "PostToolUse", "tool_name": "Read",
                "tool_input": {{ "file_path": "/w/big.log", "limit": [1, 2, {{ "a": "}}" }}] }},
                "tool_use_id": "u1",
                "tool_response": {{ "content": "{big}" }} }}"#
        )
        .into_bytes();
        serde_json::from_slice::<Value>(&payload).expect("the whole payload is JSON");
        assert!(payload.len() as u64 > MAX_INPUT * 2);

        // The input is cut at MAX_INPUT, and the rest is read to nothing.
        let mut reader = io::Cursor::new(payload.clone());
        let kept = read_input(&mut reader).unwrap();
        assert_eq!(kept.len() as u64, MAX_INPUT);
        assert_eq!(reader.position() as usize, payload.len(), "drained");

        assert_eq!(
            read_payload(&kept).and_then(|payload| parse(Agent::Claude, &payload)),
            hook(AgentEvent::Working, Some("s\"1"), Some("/w"))
        );
        // What follows a skipped object is still read.
        assert_eq!(
            read_payload(&kept).unwrap().get("tool_use_id"),
            Some(&json!("u1"))
        );
        // A field cut in half is not read, and nothing after it.
        let at = kept
            .windows(4)
            .position(|window| window == b"\"/w\"")
            .unwrap();
        let mut cut = kept[..at + 2].to_vec();
        cut.resize(MAX_INPUT as usize, b' ');
        let fields = read_payload(&cut).unwrap();
        assert_eq!(fields.get("session_id"), Some(&json!("s\"1")));
        assert_eq!(fields.get("cwd"), None);

        // A payload under the limit that does not parse is still nothing.
        assert_eq!(read_payload(br#"{"hook_event_name":"Stop""#), None);
        // Nor is one over it that is not an object.
        assert_eq!(read_payload(&vec![b'['; MAX_INPUT as usize]), None);
    }

    #[test]
    fn an_oversized_tool_event_is_delivered() {
        let (socket, served) = stub();
        let env = |name: &str| match name {
            "LONGCLAW_TERMINAL_ID" => Some("t1".to_owned()),
            "LONGCLAW_TERMINAL_SOCKET" => Some(socket.display().to_string()),
            _ => None,
        };
        let payload = serde_json::to_vec(&json!({
            "session_id": "s1",
            "hook_event_name": "PostToolUse",
            "tool_response": "y".repeat(MAX_INPUT as usize + 1),
        }))
        .unwrap();
        let outcome = run(&words(&["--agent", "claude"]), env, || {
            read_input(payload.as_slice()).ok()
        });
        assert_eq!(outcome, Outcome::Noted);
        assert!(matches!(
            &served.join().unwrap()[..],
            [Request::AgentEvent {
                event: AgentEvent::Working,
                ..
            }]
        ));
    }

    #[test]
    fn codexs_notify_means_done() {
        assert_eq!(
            parse(
                Agent::Codex,
                &json!({ "type": "agent-turn-complete", "thread-id": "th", "cwd": "/p" })
            ),
            hook(AgentEvent::Done, Some("th"), Some("/p"))
        );
        assert_eq!(parse(Agent::Codex, &json!({ "type": "other" })), None);
        assert_eq!(
            parse(
                Agent::Codex,
                &json!({ "hook_event_name": "UserPromptSubmit" })
            )
            .unwrap()
            .event,
            AgentEvent::Working
        );
        // A tool waiting on the person's approval.
        assert_eq!(
            parse(
                Agent::Codex,
                &json!({ "hook_event_name": "PermissionRequest", "tool_name": "Bash" })
            )
            .unwrap()
            .event,
            AgentEvent::NeedsYou
        );
        // Codex's tool ran, so an approval is no longer waiting; it has no
        // PostToolUseFailure, since its PostToolUse covers a failed command.
        let codex = |name: &str| {
            parse(Agent::Codex, &json!({ "hook_event_name": name })).map(|hook| hook.event)
        };
        assert_eq!(codex("PostToolUse"), Some(AgentEvent::Working));
        assert_eq!(codex("PostToolUseFailure"), None);
        assert_eq!(codex("PreToolUse"), None);
    }

    /// A stub host: accepts one connection, hands its request to the test,
    /// and answers `agentNoted`.
    fn stub() -> (PathBuf, thread::JoinHandle<Vec<Request>>) {
        static COUNT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "lchook-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let socket = dir.join("s");
        let listener = UnixListener::bind(&socket).unwrap();
        let served = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = Vec::new();
            while let Ok(Some(frame)) = read_frame(&mut stream) {
                let request: Request = frame.decode().unwrap();
                if let Request::AgentEvent { id, .. } = &request {
                    write_frame(&mut stream, &Message::AgentNoted { id: id.clone() }, b"").unwrap();
                }
                seen.push(request);
            }
            seen
        });
        (socket, served)
    }

    fn words(line: &[&str]) -> Vec<String> {
        line.iter().map(|word| (*word).to_owned()).collect()
    }

    #[test]
    fn a_hook_in_a_longclaw_terminal_sends_one_event() {
        let (socket, served) = stub();
        let env = |name: &str| match name {
            "LONGCLAW_TERMINAL_ID" => Some("t3".to_owned()),
            "LONGCLAW_TERMINAL_SOCKET" => Some(socket.display().to_string()),
            _ => None,
        };
        let input =
            br#"{"session_id":"s9","cwd":"/w","hook_event_name":"UserPromptSubmit","prompt":"hi"}"#;
        let outcome = run(&words(&["--agent", "claude"]), env, || Some(input.to_vec()));
        assert_eq!(outcome, Outcome::Noted);
        assert_eq!(
            served.join().unwrap(),
            vec![Request::AgentEvent {
                id: TerminalId("t3".into()),
                agent: Agent::Claude,
                event: AgentEvent::Working,
                session_id: Some("s9".into()),
                cwd: Some("/w".into()),
            }]
        );
    }

    #[test]
    fn outside_a_longclaw_terminal_input_is_drained_and_nothing_sent() {
        // Read to its end, so the agent writing it never meets a closed pipe.
        let payload = vec![b' '; MAX_INPUT as usize * 2];
        let mut reader = io::Cursor::new(payload.as_slice());
        let outcome = run(
            &words(&["--agent", "claude"]),
            |name| (name == "LONGCLAW_TERMINAL_ID").then(|| "t1".to_owned()),
            || read_input(&mut reader).ok(),
        );
        assert_eq!(outcome, Outcome::Outside);
        assert_eq!(reader.position() as usize, payload.len(), "drained");

        // A usage mistake inside one drains it too.
        let inside = |name: &str| match name {
            "LONGCLAW_TERMINAL_ID" => Some("t1".to_owned()),
            "LONGCLAW_TERMINAL_SOCKET" => Some("/nonexistent/longclaw.sock".to_owned()),
            _ => None,
        };
        for line in [
            &["--agent", "cursor"][..],
            &["--agent", "claude", "--bad"][..],
        ] {
            let read = std::cell::Cell::new(false);
            let outcome = run(&words(line), inside, || {
                read.set(true);
                None
            });
            assert!(matches!(outcome, Outcome::Usage(_)), "{line:?}");
            assert!(read.get(), "{line:?}: drained");
        }

        // Codex's `notify` passes its JSON as an argument, and its standard
        // input may never close: it is left alone, inside or out.
        let notify = r#"{"type":"agent-turn-complete"}"#;
        let outcome = run(
            &words(&["--agent", "codex", notify]),
            |name| (name == "LONGCLAW_TERMINAL_ID").then(|| "t1".to_owned()),
            || panic!("standard input is not read beside a notify argument"),
        );
        assert_eq!(outcome, Outcome::Outside);
    }

    #[test]
    fn a_bad_agent_unreadable_json_and_a_gone_host_are_all_quiet() {
        let env = |name: &str| match name {
            "LONGCLAW_TERMINAL_ID" => Some("t1".to_owned()),
            "LONGCLAW_TERMINAL_SOCKET" => Some("/nonexistent/longclaw.sock".to_owned()),
            _ => None,
        };
        assert!(matches!(
            run(&words(&["--agent", "cursor"]), env, || None),
            Outcome::Usage(_)
        ));
        assert_eq!(
            run(&words(&["--agent", "claude"]), env, || Some(
                b"not json".to_vec()
            )),
            Outcome::Ignored
        );
        assert!(matches!(
            run(&words(&["--agent", "claude"]), env, || Some(
                br#"{"hook_event_name":"Stop"}"#.to_vec()
            )),
            Outcome::Undelivered(_)
        ));
    }

    #[test]
    fn codexs_notify_argument_is_read_instead_of_standard_input() {
        let (socket, served) = stub();
        let env = |name: &str| match name {
            "LONGCLAW_TERMINAL_ID" => Some("t1".to_owned()),
            "LONGCLAW_TERMINAL_SOCKET" => Some(socket.display().to_string()),
            _ => None,
        };
        let notify = r#"{"type":"agent-turn-complete","thread-id":"th","cwd":"/w"}"#;
        let outcome = run(&words(&["--agent", "codex", notify]), env, || {
            panic!("standard input is not read when notify passes an argument")
        });
        assert_eq!(outcome, Outcome::Noted);
        let seen = served.join().unwrap();
        assert!(matches!(
            &seen[..],
            [Request::AgentEvent { event: AgentEvent::Done, session_id: Some(s), .. }] if s == "th"
        ));
    }
}
