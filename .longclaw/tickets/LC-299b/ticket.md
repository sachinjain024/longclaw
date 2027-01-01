---
format: longclaw.ticket/v1
id: 0f176dda-0221-4514-94a7-e3370e275488
key: LC-299b
title: "Terminals fast-follow: agent hook gaps found by LC-291a's SessionEnd check"
status: in_progress
priority: p1
labels:
  - platform
  - ready-for-agent
created_at: 2026-12-19T21:13:49.037Z
updated_at: 2026-12-30T09:56:00.553Z
---

Fast follow-up to LC-291a (terminals). Its hand check 11.5, run on 2026-12-20 on a terminals-on bundle, captured every SessionEnd payload each agent's hook received, for every way of quitting and for a macOS logout. The reason=other guard in `terminal-host/src/hook.rs` (LC-291a 10.3) holds for Claude Code, but the run found five gaps in how the agents' hooks reach the terminal host: Grok loses its resume on a logout, Codex's hooks never reach the host, Grok's events arrive twice, Gemini CLI ends three times, and an idle Claude Code session cannot be resumed. They do not block the slices already merged behind the `terminals` flag, but 1 should be settled before the flag lifts (LC-291a 8.3).

## What 11.5 recorded

Versions: Claude Code (current at the time), Grok 1.0.116, Codex 0.179.0, Gemini CLI 0.68.0. Antigravity has no SessionEnd.

| | Claude Code | Grok | Codex | Gemini CLI |
|---|---|---|---|---|
| /exit | prompt_input_exit | shutdown | other | exit (fired 3 times) |
| Ctrl+D | prompt_input_exit | shutdown | | |
| Ctrl+C twice at the prompt | prompt_input_exit | shutdown | | |
| Ctrl+C twice mid-turn | prompt_input_exit | shutdown | | |
| Ctrl+C twice from a permission dialog | prompt_input_exit | none shown (bypass mode) | | |
| close the terminal | other | shutdown | | |
| macOS logout (idle and mid-turn) | other: kept, resumed | shutdown: retired, not resumed | | not checked: Gemini would not log in |

The full run is LC-291a's 11.5 comment.

## Reproducing

Add a capture hook beside LongClaw's SessionEnd hook in the agent's config (`~/.claude/settings.json`, `~/.codex/hooks.json`, `~/.gemini/settings.json`, or a file of its own under `~/.grok/hooks/`) that appends the time, `$LONGCLAW_TERMINAL_ID` and its standard input to a log in the home folder, prints nothing and exits 0. Then run the agent in a LongClaw terminal and end it the way the item names. `~/Library/Application Support/io.longclaw.desktop/terminal-host/agents.json` shows which records survived.

## Checklist

- [x] 1 Grok: Grok 1.0.116 sends SessionEnd reason shutdown on /exit, Ctrl+D, Ctrl+C and on a hangup alike (a macOS logout, closing the terminal), so the reason=other guard never holds for it and a logout retires the record the reboot should resume (both Grok terminals came back as 'this is a new one'). Ignore Grok's SessionEnd as a Codex quit already is, so the record goes when the terminal closes or a shell is back in front (terminal-host/src/hook.rs, the SessionEnd arm of parse). Settle before LC-291a lifts the terminals flag <!-- longclaw:item=ck_a5f62f01 -->
- [ ] 2 Codex: Codex 0.179 runs its hooks in its shared codex app-server --managed-daemon (a process started once, here from an Orca pane), not in the terminal's process, so the hook has the daemon's environment: no LONGCLAW_TERMINAL_ID or LONGCLAW_TERMINAL_SOCKET, and longclaw terminal agent-event --agent codex does nothing for any event (every capture said terminal=none). A daemon started inside one LongClaw terminal would instead report every Codex session as that terminal. Find another way to tie a Codex event to its terminal (its payload has session_id and cwd), or say Codex has no status <!-- longclaw:item=ck_cb8a1e31 -->
- [x] 3 Grok also runs the hooks in ~/.claude/settings.json, so in a Grok terminal LongClaw's --agent claude hook fires beside --agent grok and the host hears each event twice, once as Claude Code, about 20ms apart. Grok's payload carries snake_case keys (hook_event_name, session_id) beside its camelCase ones, so the claude parser takes it. Decide which agent the host believes (the terminal's running command says grok) and drop the other <!-- longclaw:item=ck_0f9c8763 -->
- [ ] 4 Gemini CLI 0.68 runs its SessionEnd hook three times on one /exit, about 30ms apart, the last after Gemini has exited (its parent pid is 1); check the host takes the repeats as one end and that an orphaned hook still reaches it <!-- longclaw:item=ck_407747d7 -->
- [x] 5 An idle Claude Code session (no prompt yet) has no transcript under ~/.claude/projects, so after a logout claude --resume <id> finds no conversation and exits at once, while the terminal says 'The shell here stopped while LongClaw was closed, so Claude Code was resumed in a new one.' Its SessionEnd says other, so the guard keeps the record and every later relaunch fails the same way. Keep a record only once the session has a transcript (SessionStart carries transcript_path), or retire it when the resume exits at once <!-- longclaw:item=ck_988c80d8 -->
- [x] 6 #255 Consider: with both hooks installed (item 3), a duplicate Claude-tagged start or status that arrives last can replace the Grok record, and a Claude-tagged shutdown can then delete it, so a logout still loses the session. Cover both delivery orders with payloads that carry both key styles, and make sure Grok's record survives; do it with item 3, before relying on logout recovery with both hooks installed (terminal-host/tests/socket.rs:1213, terminal-host/src/hook.rs:261, terminal-host/src/records.rs:273) <!-- longclaw:item=ck_d6deee49 -->
- [x] 7 #255 Nit: the event table in the module docs still maps Grok's start and end events to 'the same' as Claude Code's. Mark Grok as SessionStart only, and spell out Gemini CLI's pair on the next row (terminal-host/src/hook.rs:24) <!-- longclaw:item=ck_980e9d14 -->
- [ ] 8.1 #258 Optional: Grok's guide says a separate Stop fires when a session ends (reason channel_closed or shutdown); arriving late from an old session, it can replace the newer session's record, so a logout would resume the old one. Check /new in a real session, then ignore a Grok Stop with either reason (terminal-host/src/hook.rs:366) <!-- longclaw:item=ck_e0734ac7 -->
- [ ] 9 Logout hand check, by the user, last: on a terminals-on bundle with items 1, 3, 5 and 6 in it, log out of macOS and back in with a Grok session idle and mid-turn, a Claude Code session with a prompt sent, and an idle Claude Code one. The first three resume; the idle one comes back as a plain shell that does not say Claude Code was resumed, and stays so on the next relaunch. Check Gemini CLI too once it can log in (11.5 could not) <!-- longclaw:item=ck_f1993121 -->

## Activity

<!-- longclaw:event
id: evt_00e8ac53
kind: create
occurred_at: 2026-12-19T21:13:49.037Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6c391371
kind: update
occurred_at: 2026-12-28T23:20:01.254Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
  - field: checklist.ck_a5f62f01.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Item 1 done on branch LC-299b-1-grok-session-end. Grok's SessionEnd is ignored whatever its reason, so a logout leaves the record the reboot resumes from. One correction to the item's wording: when a shell is back in front the host drops only the status, not the record. A Grok that was quit therefore keeps its record until the terminal is closed or another session starts there, and a reboot before then resumes it, as a Codex exit already does. Covered by a parser test and a host socket test; not checked with a real Grok over a macOS logout.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_02a45f60
kind: update
occurred_at: 2026-12-29T08:24:10.924Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d6deee49.added
    to: "6 #255 Consider: with both hooks installed (item 3), a duplicate Claude-tagged start or status that arrives last can replace the Grok record, and a Claude-tagged shutdown can then delete it, so a logout still loses the session. Cover both delivery orders with payloads that carry both key styles, and make sure Grok's record survives; do it with item 3, before relying on logout recovery with both hooks installed (terminal-host/tests/socket.rs:1213, terminal-host/src/hook.rs:261, terminal-host/src/records.rs:273)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d36b02bf
kind: update
occurred_at: 2026-12-29T08:24:10.950Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_980e9d14.added
    to: "7 #255 Nit: the event table in the module docs still maps Grok's start and end events to 'the same' as Claude Code's. Mark Grok as SessionStart only, and spell out Gemini CLI's pair on the next row (terminal-host/src/hook.rs:24)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bd07b083
kind: update
occurred_at: 2026-12-29T10:28:25.835Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0f9c8763.checked
    from: "false"
    to: "true"
  - field: checklist.ck_d6deee49.checked
    from: "false"
    to: "true"
  - field: checklist.ck_980e9d14.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Items 3, 6 and 7 done on branch LC-299b-3-grok-duplicate-events. The host believes Grok: longclaw terminal agent-event --agent claude now ignores a payload with a top-level hookEventName or sessionId, which Claude Code's hooks reference has on no hook input, and one whose session is the hook's GROK_SESSION_ID, for a payload cut at 1 MiB before those keys. The gap was a foreground the host could not name: with grok itself in front it already refused the copy. A host socket test sends start, status and shutdown events with both key styles through both hooks, in both orders, and fails without the fix. Not checked with a real Grok session or a macOS logout.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9ce4c62b
kind: comment
occurred_at: 2026-12-29T10:49:28.566Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Review of #258 widened item 3. Grok's hooks guide (1.0.116) puts Claude Code's event name (Stop) in hook_event_name and its own (stop) in hookEventName, so LongClaw's Grok hook had ignored every documented event; it now takes either spelling from either key. Grok's permission_prompt means needs you, task_complete is ignored, and idle_prompt means done, because an interrupted, failed or declined turn sends no Stop. A Grok subagent's events are ignored, so its session never becomes the one a resume names; only its permission prompt counts. All of this rests on Grok's documentation: no captured payload was found, and it is not checked in a real Grok session.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_133046b0
kind: comment
occurred_at: 2026-12-29T10:59:37.112Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Corrects the last entry on Grok's idle_prompt, after review round 3 of #258. It now means done only while the terminal's record names the same Grok session and says working, so a late one cannot replace a newer session or clear a permission prompt a background subagent has open. The host cannot tell that prompt from the main session's declined one, so a declined permission keeps needs you until the next event. The hook asks the host for its list before it reports, so the socket protocol is unchanged.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_352f4a73
kind: update
occurred_at: 2026-12-29T11:07:47.112Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e0734ac7.added
    to: "8.1 #258 Optional: Grok's guide says a separate Stop fires when a session ends (reason channel_closed or shutdown); arriving late from an old session, it can replace the newer session's record, so a logout would resume the old one. Check /new in a real session, then ignore a Grok Stop with either reason (terminal-host/src/hook.rs:366)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ffc66e79
kind: update
occurred_at: 2026-12-30T09:56:00.553Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_988c80d8.checked
    from: "false"
    to: "true"
  - field: checklist.ck_f1993121.added
    to: "9 Logout hand check, by the user, last: on a terminals-on bundle with items 1, 3, 5 and 6 in it, log out of macOS and back in with a Grok session idle and mid-turn, a Claude Code session with a prompt sent, and an idle Claude Code one. The first three resume; the idle one comes back as a plain shell that does not say Claude Code was resumed, and stays so on the next relaunch. Check Gemini CLI too once it can log in (11.5 could not)"
-->
### Claude Code updated this ticket

Item 5 done on branch LC-299b-5-idle-claude-transcript. longclaw terminal agent-event sends a Claude Code SessionStart without its session id when the payload's transcript_path is not on disk, so an idle session has nothing to resume and a logout gives it a plain shell; the first prompt's event names the session. Captured with claude -p on Claude Code 2.1.358: no transcript at SessionStart or at the first UserPromptSubmit, there by Stop, and there from SessionStart on --resume. The socket protocol and agents.json are unchanged. Not covered: a record an older build already kept for an idle session still tries to resume until its terminal is closed, and so does one whose transcript was deleted later. Every check that needs a macOS logout is now item 9, with 8.1 beside it, at the end of the list. For item 2: Orca adds --no-daemon to a typed codex through a shell function, so the hooks run in the terminal's own process; Codex 0.180.0 shows no environment variable that does the same.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9eb5ee82
kind: comment
occurred_at: 2027-01-01T23:15:07.876Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Item 2 is put off by the user; what was found so far. Orca keeps Codex in its terminals off the shared server by default (its setting codexTerminalServerIsolation): a shell function, defined by a startup file Orca loads around the user's own, runs codex with --no-daemon, so the hooks run in the terminal's own process. It leaves codex agents, codex queue and --remote alone, skips the flag when codex --help does not list it, and keeps a codex function the user defined. Codex 0.180.0 shows no environment variable that does the same. The proposal is the same for zsh in LongClaw, on by default with a setting to turn it off. It is not decided: it relaxes LC-291a's 'No injection into shell rc files', and it has not been tried with a real Codex in a LongClaw terminal.
<!-- /longclaw:event -->
