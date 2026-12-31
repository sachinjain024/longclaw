---
format: longclaw.ticket/v1
id: 23d4620b-a113-4fc4-9fb3-58ccd2c40959
key: LC-338e
title: "Two terminal-host tests fail now and then on a CI runner: a title the shell set stays while its job runs, and a resumed agent's frame does not come in time"
status: todo
priority: none
labels:
  - needs-triage
  - platform
type: bug
created_at: 2026-12-30T09:46:37.595Z
updated_at: 2026-12-30T15:09:42.821Z
---

`a_title_the_shell_set_gives_way_to_the_job_it_starts` in `apps/desktop/src-tauri/terminal-host/tests/socket.rs` fails now and then on a CI runner, and stops the `Desktop quality gate` when it does. It is a timing failure in the terminal host, not in the test's caller.

## What the test saw

The shell runs `printf '\033]2;at the prompt\007'; echo titled; sleep 30`. Once the terminal is listed with `sleep 30` in front, the title should be gone, because the shell set it and the shell is no longer in front. On the runner the title was still there:

```
thread 'a_title_the_shell_set_gives_way_to_the_job_it_starts' panicked at terminal-host/tests/socket.rs:506:5:
assertion `left == right` failed: the job is named for itself: TerminalInfo { id: TerminalId("t1"), pid: 39644, exited: false, attached: 1, title: Some("at the prompt"), cwd: Some("/Users/runner"), command: Some("sleep 30"), running: true, exit_code: None, agent: None }
  left: Some("at the prompt")
 right: None
test result: FAILED. 43 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 7.55s
```

## When it has failed

- 2026-12-30, PR #266 (LC-319p 1.4c), head `6af26cc6`, run 52719649535. That PR changes nothing under `terminal-host`.
- 2026-12-15, branch `lc-291a-3.6-close-and-quit`, head `f65281d1`, run 49601713168: the same assertion, `left: Some("at the prompt")`, `right: None`. The test was added that day (`f8510a93`).

Found by reading the log of every `Desktop quality gate` job that failed since the test was added: 43 jobs, 2 of them on this test.

## It does not fail on a developer Mac

On `6af26cc6`, on an 8-core Mac: the test alone 30 times, 30 passed; alone 30 times with 16 busy processes running, 30 passed; the whole `socket` suite 10 times, as the gate runs it, 10 passed.

## Likely cause

`host.rs` notes who owns a title when the host *reads* the bytes that set it, not when the shell wrote them: after `parser.advance`, if a title was set, `title_owner` becomes `foreground::group(&self.master)` at that moment. If the reader is late, the shell has already put `sleep 30` in front, so the job is recorded as the title's owner and the title stays for as long as the job runs. A slow shared runner makes the reader late. A person would see it as a terminal that keeps the prompt's title while a job runs.

## Done when

The title a shell set is dropped when a job it starts is in front, however late the host reads the bytes, and the test passes on a runner many times in a row. Or the docs say the title may stay, and the test asks for what the host can promise.

## Activity

<!-- longclaw:event
id: evt_bbd219ca
kind: create
occurred_at: 2026-12-30T09:46:37.595Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_394ef81a
kind: update
occurred_at: 2026-12-30T15:09:42.821Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: title
    from: "A terminal-host test fails now and then on a CI runner: a title the shell set stays while its job runs"
    to: "Two terminal-host tests fail now and then on a CI runner: a title the shell set stays while its job runs, and a resumed agent's frame does not come in time"
-->
### Claude Code updated this ticket

**A second test in the same file fails the same way: now and then, on a CI runner only.** This ticket now covers both.

`a_lost_terminals_agent_is_resumed_in_its_session_folder_and_its_record_follows` in `apps/desktop/src-tauri/terminal-host/tests/socket.rs` waited its 10 seconds for a frame from the host and none came (`tests/common/mod.rs:50`, `TIMEOUT` at line 17). The other 43 tests of the suite passed, and the suite took 13.03 seconds.

```
test a_lost_terminals_agent_is_resumed_in_its_session_folder_and_its_record_follows ... FAILED
thread 'a_lost_terminals_agent_is_resumed_in_its_session_folder_and_its_record_follows' (157796) panicked at terminal-host/tests/common/mod.rs:50:14:
a frame before the timeout: Os { code: 35, kind: WouldBlock, message: "Resource temporarily unavailable" }
test result: FAILED. 43 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 13.03s
```

**When it has failed**

- 2026-12-30, PR #268 (LC-319p 1.4d), head `eb5979d0`, job https://github.com/sachinjain024/longclaw/actions/runs/52771966254/job/163338757126. That PR changes nothing under `apps/desktop`.
- Earlier, on PR #244, run 51888337521: the same test and the same line, recorded in a comment on LC-306z. That PR changed no Rust.

Of the last 60 failed CI runs, 4 had a `Desktop quality gate` job that ran and failed; none of those 4 failed on this test (one was the title test above, on `6af26cc6`).

**It does not fail on a developer Mac.** On `eb5979d0`, on an 8-core Mac: the test alone 20 times, 20 passed; alone 10 times with 16 busy processes running, 10 passed; the whole `socket` suite 5 times, as the gate runs it, 5 passed; and inside `npm run verify` twice, passed.

Nothing under `terminal-host` was changed for this.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_51639a0c
kind: comment
occurred_at: 2026-12-31T05:36:08.600Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

The resumed-agent test failed once more on a CI runner, at the same line.

- 2026-12-31, PR #270 (LC-319p 1.4f), head `bc86c29b`, job https://github.com/sachinjain024/longclaw/actions/runs/52904395415/job/163786602162: `a_lost_terminals_agent_is_resumed_in_its_session_folder_and_its_record_follows` panicked at `terminal-host/tests/common/mod.rs:50:14`, "a frame before the timeout", `WouldBlock`. 43 passed, 1 failed, in 12.84 seconds.
- **One rerun of the job on the same head passed:** https://github.com/sachinjain024/longclaw/actions/runs/52904395415/job/163794847241.

That PR changes nothing under `terminal-host`. `npm run verify` passed on that head on a developer Mac, this test included.
<!-- /longclaw:event -->
