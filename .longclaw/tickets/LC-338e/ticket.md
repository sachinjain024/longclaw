---
format: longclaw.ticket/v1
id: 23d4620b-a113-4fc4-9fb3-58ccd2c40959
key: LC-338e
title: "A terminal-host test fails now and then on a CI runner: a title the shell set stays while its job runs"
status: todo
priority: none
labels:
  - needs-triage
  - platform
type: bug
created_at: 2026-12-30T09:46:37.595Z
updated_at: 2026-12-30T09:46:37.595Z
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
