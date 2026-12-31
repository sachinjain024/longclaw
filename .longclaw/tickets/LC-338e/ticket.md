---
format: longclaw.ticket/v1
id: 23d4620b-a113-4fc4-9fb3-58ccd2c40959
key: LC-338e
title: "Two terminal-host tests fail now and then on a CI runner: a title the shell set stays while its job runs, and a resumed agent's frame does not come in time"
status: done
priority: none
labels:
  - needs-triage
  - platform
type: bug
created_at: 2026-12-30T09:46:37.595Z
updated_at: 2026-12-31T09:48:26.418Z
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

<!-- longclaw:event
id: evt_5ab1b45a
kind: comment
occurred_at: 2026-12-31T09:15:45.812Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**The cause of both failures is known. The resume test is fixed; the title test waits for a decision.** Both were made to fail on purpose, with the runner's own messages, at `ad5f9a9a` plus temporary delays that are not committed.

**One more failure of the resume test:** 2026-12-31, PR #270, head `295c9ca6`, job https://github.com/sachinjain024/longclaw/actions/runs/52919426134/job/163835685897, the same line, 43 passed and 1 failed in 13.12 seconds. One rerun of the job on that head passed.

**The resume test: the test was wrong, not the host.** The host types the agent's command as it starts the shell, so the agent speaks whether or not a client is attached. What it prints before the client attaches is in the snapshot, and never on the stream. The test threw the snapshot away and waited on the stream for the agent's first line, so a client that attached late waited 10 seconds for a frame that was never due.

- With the attach held back 500 ms or more, the snapshot holds the line and the test fails every time at `tests/common/mod.rs:50`, in 12.6 seconds. The failed jobs took 12.84 to 13.12.
- On this Mac the attach has to be 300 to 500 ms late, part of which is macOS checking a script it has not run before. How late it was on the runner is not in the logs.
- The pane draws the snapshot, so a person loses nothing.
- The test now waits for the terminal's screen to show the agent's lines (`screen_when`). It passes with the attach held back 5 seconds. `probe:terminal`'s agent-resume case had the same fault and now reads the snapshot too.

**The title test: the cause in the description is right.** With each read held back 100 ms or more it fails 5 times of 5 with the runner's message. The host cannot do what the first half of "Done when" asks:

- A shell that sets a title and then starts a job, and a job that sets a title as it starts, give a host that reads late the same bytes with the same job in front. `a_title_names_the_terminal_while_the_program_that_set_it_runs` needs the title kept, and this test needs it dropped.
- The PTY does not say who wrote a byte. The time of the last write to the terminal does not settle it: in 30 tries of 30 it read as later than the job's start, even when only the shell had written.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_dd9c1e85
kind: update
occurred_at: 2026-12-31T09:48:26.418Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: done
-->
### Claude Code updated this ticket

**Decided 2026-12-31: a title the shell set may stay when the host reads it late, and the test asks for what the host can promise.** This is the second half of "Done when". The host does not change. What the runner could still do to the title test is gone, because the test no longer depends on when the host reads.

**Why the host cannot do better.** A shell that sets a title and then starts a job, and a job that sets a title as it starts, look the same to a host that reads late, and the PTY does not say who wrote a byte. Dropping the title whenever the host is unsure would take the title from programs that set it once as they start, such as vim.

**What a person could see:** after a late read, the shell's title stays until the job ends or another title is set. The rule in LC-291a (Naming, Automatic name) and the comment on `title_owner` in `host.rs` now say so.

**The title test** sets the title, waits for the output after it, checks that the title is listed, and only then types `sleep 30`. It passed 5 times of 5 with each read held back 0, 100, 300 and 1000 ms, where the old test passed only at 0. It fails 5 times of 5 when the rule that a title gives way is taken out of the host.

**Five more tests in `socket.rs` had the same kind of fault** and were fixed here, and one more shares a fixed helper. Each of the five was made to fail on purpose first.

- `a_query_is_answered_while_no_client_is_attached` and `a_clipboard_read_is_never_answered` slept 1.5 seconds and then attached. With a shell 2 seconds slow to start, both failed 5 times of 5 with the runner's "a frame before the timeout". They now wait for a file the shell makes when it is done, and pass with a shell 5 seconds slow. `a_query_is_answered_after_the_last_client_leaves` shares the helper.
- `closing_kills_a_job_that_ignores_the_hang_up` slept 300 ms for a trap to be set. With a shell 1 second slow it failed 5 times of 5. It now waits for the job to write its pid once the trap is set.
- `a_terminal_is_running_while_a_job_is_in_front_or_behind` failed twice in 10 runs of the suite on this Mac while the others were being checked. It typed `kill` at a job that was listed from its fork and was not `sleep` yet, and the signal was lost. A `kill` on the same line as the job was lost 12 times of 12, and `kill -9` never. The test now uses `kill -9`.
- `closing_stops_the_shell_and_its_jobs_in_front_and_behind` failed once in the next 10 runs of the suite. It closed the terminal while a job was forked and not `sleep` yet, and the hang-up was lost. With 16 copies running at once and no pause between looks it failed 21 times of 192, and 0 of 192 now that it waits for both jobs to be `sleep`. The host keeps its promise there: a job the hang-up misses is killed after the two-second grace.

**The limit:** none of this was run many times in a row on a CI runner. The evidence is each failure made on purpose, the repetitions on one Mac, and the pull request's own CI runs.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c5aa828f
kind: comment
occurred_at: 2026-12-31T10:29:38.348Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**A correction to the comment above, on `closing_stops_the_shell_and_its_jobs_in_front_and_behind`.** It says the host keeps its promise there, because a job the hang-up misses is killed after the two-second grace. **That holds only for a job that was already on the terminal when the close looked.** A job forked just after that is on nobody's list and can go on running for good. The review of PR #272 found this, and a second run here confirmed it. It is filed as LC-339m, and the host is not changed in this pull request.

**What was measured under Rosetta.** The runs here started from an x86_64 shell, so `/bin/sh` in the tests ran under Rosetta, which starts programs more slowly. A CI runner and a person's Mac run it natively. Run natively as well:

- `kill` typed on the job's own line was lost 12 times of 12, the same as under Rosetta.
- `closing_stops_the_shell_and_its_jobs_in_front_and_behind`, before its fix, failed 0 times of 192 natively, against 21 of 192 under Rosetta. The gap it closes is real, but it may never have been seen on a runner.

**Also changed after the review:** the unit test `a_process_that_ignores_the_hang_up_is_killed_after_the_grace` in `jobs.rs` slept 200 ms for its trap to be set. With the trap one second late it failed. It now waits for a file made once the trap is set.

**Filed besides:** LC-340c, for shells left running when a test host dies under Rosetta, and LC-341h, for a native watcher test that fails now and then.
<!-- /longclaw:event -->
