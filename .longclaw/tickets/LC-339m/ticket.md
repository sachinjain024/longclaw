---
format: longclaw.ticket/v1
id: e958b6f6-6539-496b-b646-d0cd29b6d8b5
key: LC-339m
title: Closing a terminal can leave a job running for good when the job starts as the terminal closes
status: in_progress
priority: none
labels:
  - needs-triage
  - platform
type: bug
created_at: 2026-12-31T10:29:22.157Z
updated_at: 2027-01-01T09:27:17.625Z
---

Closing a terminal can leave a job running for good. A job that starts just after the host has listed what to stop is not on that list, so nothing stops it.

**What a person sees:** the app warns before the close, "A process is still running here. Closing stops it.", and then the terminal goes. Nothing says that a program started in it is still running, with no terminal and no parent. It can hold a port or use the processor until the person finds it or logs out. _Quit and Stop All Terminals_ has the same gap: the host answers `stopped` while the program still runs, and the app then quits without a word about it. Before it quits, the app also boots out the host's launchd job (`terminal_quit_and_stop` in `src-tauri/src/terminal/commands.rs`). Whether that ends the program has not been tried.

## Steps to reproduce

1. Open a terminal and run `sh -c "trap '' HUP; while sleep 1; do sleep 7761 & done" &`. It ignores the hang-up and starts another program every second.
2. At any time after a second or so, close the terminal and confirm. Or choose _Quit and Stop All Terminals_.
3. Wait five seconds, then run `pgrep -fl "^sleep 7761"` in another terminal. After _Quit and Stop All Terminals_ it has to be one outside LongClaw, which has quit. After a close, some are still running, with parent 1. After a quit, some are expected to be, but that route has not been tried in the app.
4. Stop them with `pkill -f "^sleep 7761$"`. Each would otherwise run for about two hours.

Tried at the host with native `/bin/zsh`, 0.7 and 3.3 seconds after the job started: two programs were left after each of two closes, and after each of two stops. The review of PR #272 saw the same in 4 of 4 closes, natively and under Rosetta. The app's own buttons were not used.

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

`Request::Stop` (`host.rs:562`), behind _Quit and Stop All Terminals_, takes its list the same way and has the same gap. It waits for the processes on its list and then answers `stopped`, and programs were still running after that answer in both tries here. In the review, a job outlived a Stop in 4 of 4 tries, natively and under Rosetta.

## Done when

- Closing a terminal stops every process of its session, whenever the process started.
- A test in `terminal-host/tests/socket.rs` runs a job that ignores the hang-up and starts a second program 1 s later, waits for a file the job makes once its trap is set, closes the terminal, and finds nothing left after the grace. It fails every time without the fix: 10 times of 10 as a draft, natively and under Rosetta.
- The host answers `stopped` only once nothing from any terminal is still running, and a test of `Request::Stop` with the same job shows it.
- _Quit and Stop All Terminals_ is tried once in the app with the job in the steps above, and leaves nothing running.
- A process that called `setsid` still outlives its terminal.


## Checklist

- [x] 1 Closing a terminal while its shell is running stops every process of its session, whenever the process started, a setuid program such as top included <!-- longclaw:item=ck_f740cf63 -->
- [x] 2 A test in terminal-host/tests/socket.rs closes a terminal whose job ignores the hang-up and starts a second program 1 s later, and finds nothing left after the grace; it fails without the fix 10 times of 10, natively and under Rosetta <!-- longclaw:item=ck_6d574aee -->
- [x] 3 The host answers stopped only once nothing from a terminal it stops, or from one it closed before, is still running; tested with the same job. It answers an error while something that could not be stopped still runs; tested with a stand-in for that process, since a test cannot start one that refuses the kill. What a host left before a handover is not known to the next host <!-- longclaw:item=ck_f35f1e69 -->
- [x] 4 A process that called setsid still outlives its terminal; tested <!-- longclaw:item=ck_4a550ccd -->
- [ ] 5 By hand, in the app on a MacBook: run the job in the steps above, choose Quit and Stop All Terminals, wait five seconds, and check that pgrep -fl "^sleep 7761" in a terminal outside LongClaw finds nothing <!-- longclaw:item=ck_7d85a679 -->
- [ ] 6 Decide: a job left behind by a shell that had already ended (nohup server &, then exit) still outlives the close and Quit and Stop, as before this fix, and the app gives no warning about it. The review of PR #288 confirmed by test that such a job survives both. Should closing the ended terminal stop it too? This ticket stays open until that is decided <!-- longclaw:item=ck_d2ac6792 -->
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

<!-- longclaw:event
id: evt_57592574
kind: update
occurred_at: 2026-12-31T10:50:12.973Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e4f9bc81
kind: update
occurred_at: 2026-12-31T10:50:52.695Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4cd26cb5
kind: update
occurred_at: 2026-12-31T10:53:37.525Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6c943905
kind: update
occurred_at: 2027-01-01T08:49:42.646Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
  - field: checklist.ck_f740cf63.added
    to: 1 Closing a terminal while its shell is running stops every process of its session, whenever the process started, a setuid program such as top included
  - field: checklist.ck_6d574aee.added
    to: 2 A test in terminal-host/tests/socket.rs closes a terminal whose job ignores the hang-up and starts a second program 1 s later, and finds nothing left after the grace; it fails without the fix 10 times of 10, natively and under Rosetta
  - field: checklist.ck_f35f1e69.added
    to: 3 The host answers stopped only once nothing from a terminal it stops, or from one closed just before, is still running, and answers an error when something cannot be stopped; tested with the same job
  - field: checklist.ck_4a550ccd.added
    to: 4 A process that called setsid still outlives its terminal; tested
  - field: checklist.ck_7d85a679.added
    to: "5 By hand, in the app on a MacBook: run the job in the steps above, choose Quit and Stop All Terminals, wait five seconds, and check that pgrep -fl \"^sleep 7761\" in a terminal outside LongClaw finds nothing"
  - field: checklist.ck_d2ac6792.added
    to: "6 Decide: a job left behind by a shell that had already ended (nohup server &, then exit) still outlives the close and Quit and Stop, as before this fix, and the app gives no warning about it. Should closing the ended terminal stop it too?"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c6ff7a50
kind: update
occurred_at: 2027-01-01T08:49:42.726Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f740cf63.checked
    from: "false"
    to: "true"
  - field: checklist.ck_6d574aee.checked
    from: "false"
    to: "true"
  - field: checklist.ck_f35f1e69.checked
    from: "false"
    to: "true"
  - field: checklist.ck_4a550ccd.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Cause confirmed. A program started after the close's list was on no list, and it kept the shell's session id once the terminal was revoked. The host now looks for the session again until the grace is over, then kills what it finds and looks again until nothing is left. Two more gaps of the same kind are closed: a Stop, or a handover to a newer host, that lands while a terminal is still closing now waits for it. The app's own Quit and Stop All Terminals has not been tried: that is item 5.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6c7d269d
kind: update
occurred_at: 2027-01-01T08:58:17.371Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f35f1e69.text
    from: 3 The host answers stopped only once nothing from a terminal it stops, or from one closed just before, is still running, and answers an error when something cannot be stopped; tested with the same job
    to: 3 The host answers stopped only once nothing from a terminal it stops, or from one closed just before, is still running; tested with the same job. It answers an error when something cannot be stopped; tested with a stand-in for that process, since a test cannot start one that refuses the kill
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_41465fbb
kind: update
occurred_at: 2027-01-01T08:58:17.404Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d2ac6792.text
    from: "6 Decide: a job left behind by a shell that had already ended (nohup server &, then exit) still outlives the close and Quit and Stop, as before this fix, and the app gives no warning about it. Should closing the ended terminal stop it too?"
    to: "6 Decide: a job left behind by a shell that had already ended (nohup server &, then exit) still outlives the close and Quit and Stop, as before this fix, and the app gives no warning about it. The review of PR #288 confirmed by test that such a job survives both. Should closing the ended terminal stop it too? This ticket stays open until that is decided"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_908db021
kind: update
occurred_at: 2027-01-01T09:27:17.625Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f35f1e69.text
    from: 3 The host answers stopped only once nothing from a terminal it stops, or from one closed just before, is still running; tested with the same job. It answers an error when something cannot be stopped; tested with a stand-in for that process, since a test cannot start one that refuses the kill
    to: 3 The host answers stopped only once nothing from a terminal it stops, or from one it closed before, is still running; tested with the same job. It answers an error while something that could not be stopped still runs; tested with a stand-in for that process, since a test cannot start one that refuses the kill. What a host left before a handover is not known to the next host
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
