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
//! installer's to fix — says anything, on standard error.
//!
//! The event map (spec § Status), each agent's names into it:
//!
//! | agent        | fields      | start / end                  | working                                                  | done              | needs you |
//! |--------------|-------------|------------------------------|----------------------------------------------------------|-------------------|-----------|
//! | claude       | snake_case  | `SessionStart`, `SessionEnd` | `UserPromptSubmit`, `PostToolUse`, `PostToolUseFailure` | `Stop`            | `Notification` |
//! | codex        | snake_case  | the same                     | `UserPromptSubmit`, `PostToolUse`                        | the same          | `PermissionRequest` (or `Notification`) |
//! | grok         | camelCase   | the same                     | the same as claude                                       | the same          | `Notification` |
//! | gemini       | snake_case  | the same                     | `BeforeAgent`, `AfterTool`                               | `AfterAgent`      | `Notification` of type `ToolPermission` |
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
//! Codex's turn-complete `notify` program is also understood: it is given its
//! JSON as its last argument rather than on standard input, and its
//! `agent-turn-complete` means _done_. Codex's hooks have no `Notification`:
//! a tool waiting on the person's approval is its `PermissionRequest`.
//!
//! Antigravity's names were checked in 6.2 against its hooks reference
//! (`antigravity.google/docs/hooks`): `SessionStart`, `PreInvocation` before
//! each model call, and `Stop` when its loop ends, in a camelCase payload
//! whose conversation is `conversationId`. It has no session end and nothing
//! that waits on the person. Its records keep no session id anyway.

use std::io;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::Value;

use crate::protocol::{read_frame, write_frame, Agent, AgentEvent, Message, Request, TerminalId};

/// The longest the command waits on the host, to connect, write and hear
/// back. A host slower than this loses the event, and the status catches up
/// on the next one.
pub const PATIENCE: Duration = Duration::from_secs(1);

/// The most hook JSON the command reads. A hook's payload is a few hundred
/// bytes; a Claude Code `Stop` can carry a transcript path, never a transcript.
pub const MAX_INPUT: u64 = 1024 * 1024;

/// What one hook means to the host.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hook {
    pub event: AgentEvent,
    pub session_id: Option<String>,
    pub cwd: Option<PathBuf>,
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
        });
    }
    let (session_key, event_key) = match agent {
        Agent::Grok => ("sessionId", "hookEventName"),
        Agent::Antigravity => ("conversationId", "hookEventName"),
        _ => ("session_id", "hook_event_name"),
    };
    let event = match (agent, text(event_key)?) {
        (_, "SessionStart") => AgentEvent::SessionStart,
        (Agent::Antigravity, "PreInvocation") => AgentEvent::Working,
        (Agent::Antigravity, "Stop") => AgentEvent::Done,
        (Agent::Antigravity, _) => return None,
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
        (Agent::Claude | Agent::Codex | Agent::Grok, "PostToolUse") => AgentEvent::Working,
        (Agent::Claude | Agent::Grok, "PostToolUseFailure") => AgentEvent::Working,
        (Agent::Claude | Agent::Codex | Agent::Grok, "UserPromptSubmit") => AgentEvent::Working,
        (Agent::Claude | Agent::Codex | Agent::Grok, "Stop") => AgentEvent::Done,
        (Agent::Claude | Agent::Codex | Agent::Grok, "Notification") => AgentEvent::NeedsYou,
        _ => return None,
    };
    Some(Hook {
        event,
        session_id: text(session_key).map(str::to_owned),
        cwd: text("cwd").map(PathBuf::from),
    })
}

/// What the command did, for its tests: it prints none of it.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Not in a LongClaw terminal: nothing was read or sent.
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
/// where its hook JSON comes from: standard input, read only once the command
/// knows it is inside a LongClaw terminal and has no `notify` argument.
pub fn run(
    arguments: &[String],
    env: impl Fn(&str) -> Option<String>,
    stdin: impl FnOnce() -> Option<Vec<u8>>,
) -> Outcome {
    let present = |name: &str| env(name).filter(|value| !value.is_empty());
    let (Some(terminal), Some(socket)) = (
        present("LONGCLAW_TERMINAL_ID"),
        present("LONGCLAW_TERMINAL_SOCKET"),
    ) else {
        return Outcome::Outside;
    };
    let mut agent = None;
    let mut positional = None;
    let mut words = arguments.iter();
    while let Some(word) = words.next() {
        match word.as_str() {
            "--agent" => agent = words.next().cloned(),
            _ if word.starts_with("--") => {
                return Outcome::Usage(format!("Unknown option {word}."));
            }
            _ => positional = Some(word.clone()),
        }
    }
    let Some(agent) = agent.as_deref().and_then(Agent::from_name) else {
        return Outcome::Usage(format!(
            "--agent must be one of {}.",
            Agent::ALL.map(Agent::name).join(", ")
        ));
    };
    let payload = match positional {
        Some(argument) => Some(argument.into_bytes()),
        None => stdin(),
    };
    let Some(hook) = payload
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|payload| parse(agent, &payload))
    else {
        return Outcome::Ignored;
    };
    let mut hook = hook;
    // Grok also puts the session in its environment.
    if hook.session_id.is_none() && agent == Agent::Grok {
        hook.session_id = present("GROK_SESSION_ID");
    }
    match deliver(Path::new(&socket), TerminalId(terminal), agent, hook) {
        Ok(()) => Outcome::Noted,
        Err(error) => Outcome::Undelivered(error.to_string()),
    }
}

/// Write the event to the host at `socket` and wait for it to be noted.
pub fn deliver(socket: &Path, id: TerminalId, agent: Agent, hook: Hook) -> io::Result<()> {
    // A Unix socket connects at once or is refused, so only the exchange
    // needs a time limit.
    let mut stream = UnixStream::connect(socket)?;
    stream.set_read_timeout(Some(PATIENCE))?;
    stream.set_write_timeout(Some(PATIENCE))?;
    let request = Request::AgentEvent {
        id,
        agent,
        event: hook.event,
        session_id: hook.session_id,
        cwd: hook.cwd,
    };
    write_frame(&mut stream, &request, b"")?;
    let frame = read_frame(&mut stream)?
        .ok_or_else(|| io::Error::new(io::ErrorKind::UnexpectedEof, "the host hung up"))?;
    match frame.decode::<Message>() {
        Ok(Message::AgentNoted { .. }) => Ok(()),
        Ok(Message::Error(error)) => Err(io::Error::other(error.message)),
        Ok(other) => Err(io::Error::other(format!("the host said {other:?}"))),
        Err(error) => Err(io::Error::new(io::ErrorKind::InvalidData, error)),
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

        // Grok's payload is camelCase, and snake_case means nothing to it.
        assert_eq!(
            parse(
                Agent::Grok,
                &json!({ "sessionId": "g", "cwd": "/p", "hookEventName": "Notification" })
            ),
            hook(AgentEvent::NeedsYou, Some("g"), Some("/p"))
        );
        assert_eq!(
            parse(Agent::Grok, &json!({ "hook_event_name": "Stop" })),
            None
        );
        let grok = |name: &str| {
            parse(Agent::Grok, &json!({ "hookEventName": name })).map(|hook| hook.event)
        };
        assert_eq!(grok("PostToolUse"), Some(AgentEvent::Working));
        assert_eq!(grok("PostToolUseFailure"), Some(AgentEvent::Working));
        assert_eq!(grok("PreToolUse"), None);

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
    fn outside_a_longclaw_terminal_nothing_is_read_or_sent() {
        let read = std::cell::Cell::new(false);
        let outcome = run(
            &words(&["--agent", "claude"]),
            |name| (name == "LONGCLAW_TERMINAL_ID").then(|| "t1".to_owned()),
            || {
                read.set(true);
                None
            },
        );
        assert_eq!(outcome, Outcome::Outside);
        assert!(!read.get(), "standard input is left alone");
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
