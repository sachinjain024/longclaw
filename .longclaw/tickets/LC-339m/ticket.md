---
format: longclaw.ticket/v1
id: e958b6f6-6539-496b-b646-d0cd29b6d8b5
key: LC-339m
title: Closing a terminal can leave a job running for good when the job starts as the terminal closes
status: todo
priority: none
labels:
  - needs-triage
  - platform
type: bug
created_at: 2026-12-31T10:29:22.157Z
updated_at: 2026-12-31T10:29:38.301Z
---

Closing a terminal can leave a job running for good. A job that starts just after the host has listed what to stop is not on that list, so nothing stops it.

**What a person sees:** nothing, which is the trouble. The terminal is gone, but a program started in it goes on running with no terminal and no parent. It can hold a port or use the processor until the person finds it or logs out. The copy for a close says "Closing stops it".

## Steps to reproduce

1. Open a terminal and run `sh -c "trap '' HUP; sleep 1; sleep 7761" &`. It ignores the hang-up, and starts a second program after one second.
2. Close the terminal within that second.
3. Wait five seconds, then run `pgrep -fl "sleep 7761"`. It is still running, with parent 1.

An ordinary job can be left the same way, but only when the close lands within a few milliseconds of its start.

## How often

Closing 0 to 40 ms after typing the command, and looking 3.5 seconds after the last close. The host was not changed.

| Case | Jobs still running, first count (review of PR #272) | Second count |
|---|---|---|
| `/bin/sh`, `sleep N & sleep N` | 21, from 320 closes | 31, from 320 closes under Rosetta; 0, from 320 closes, run natively |
| `/bin/zsh`, the same | 37, from 320 closes | 3, from 320 closes, run natively |
| A background job that ignores the hang-up and starts a second program 1 s later | 26, from 40 closes | 295, from 320 closes, run natively |

"Natively" means the shell ran as arm64, as it does for a person. A test run from an agent's shell on this Mac runs `/bin/sh` and `/bin/zsh` as x86_64 under Rosetta, which is slower to start a program and so makes the gap wider. The first count did not note which it was.

In a further `/bin/sh` run in that review, 12 jobs stayed, and none of the 12 was on its close's list.

## Likely cause

`Terminal::close` in `apps/desktop/src-tauri/terminal-host/src/host.rs:1221` lists the processes on the terminal once and hangs those up. `jobs::finish` (`terminal-host/src/jobs.rs`) then waits out the grace and kills only that list. A job forked after the list is on neither. If it also misses the hang-up the terminal sends when its shell goes, nothing else stops it. `jobs.rs` promises otherwise: "a job that ignores the hang-up does not get to break it".

The PTY is revoked once the shell has gone, so the jobs cannot be found again by their terminal. The 12 jobs traced in the review still had the shell's session id (`getsid`), so looking for the session again before the kill may find them. A process that left the session on purpose (`setsid`, a daemon) is meant to outlive the terminal and must still do so.

`Request::Stop`, behind _Quit and Stop All Terminals_, takes its list the same way and is likely to have the same gap. That was not tried.

## Done when

- Closing a terminal stops every process of its session, whenever the process started.
- A test in `terminal-host/tests/socket.rs` runs the job in the steps above, waits for a file it makes once its trap is set, closes the terminal, and finds nothing left after the grace. It fails every time without the fix: 10 times of 10 as a draft, natively and under Rosetta.
- _Quit and Stop All Terminals_ is checked the same way.
- A process that called `setsid` still outlives its terminal.

## Activity

<!-- longclaw:event
id: evt_00680e14
kind: create
occurred_at: 2026-12-31T10:29:22.157Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_13b92496
kind: update
occurred_at: 2026-12-31T10:29:38.301Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
