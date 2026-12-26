---
format: longclaw.ticket/v1
id: 87d869d6-4910-46f4-becb-8c548916d0c6
key: LC-306z
title: Three terminal::client tests fail under load with "terminal host unreachable"
status: todo
priority: p2
labels:
  - platform
type: bug
created_at: 2026-12-23T07:41:09.035Z
updated_at: 2026-12-23T07:41:09.035Z
---

Three `terminal::client` Rust tests fail together when the machine is under load, and pass when run on their own or single-threaded. While LC-271h steps 2–6 shipped (PRs #219–#223, 2026-12-22 and 2026-12-23), `npm run verify` went red on them in most gate runs, on branches with no Rust in their diff; each time the builder re-ran verify, or ran `terminal::client` with `--test-threads=1`, to get green.

The three tests:

- `terminal::client::tests::a_detached_shell_keeps_running_and_reattaches_with_its_screen`
- `terminal::client::tests::a_gone_host_is_started_once_and_a_live_one_is_used`
- `terminal::client::tests::a_late_detach_leaves_the_pane_that_took_over`

They fail with the client's "terminal host unreachable" error (`client.rs:889`, context `host: unreachable`). The machine's load average was between 6 and 200 at the time. A gate that goes red for reasons unrelated to the change trains everyone to re-run it until it turns green, and that hides a real failure the day one turns up.

Steps to reproduce: on a loaded machine (any parallel build alongside), run `npm run test:rust` a few times. Then run `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml terminal::client -- --test-threads=1`, which passes.

Find out whether the tests share a host, a socket path or a launchd label across threads, or whether a fixed timeout in the client or the tests is too short under load. Then fix the cause rather than raising the timeout to fit the machine.

## Activity

<!-- longclaw:event
id: evt_f4b4b153
kind: create
occurred_at: 2026-12-23T07:41:09.035Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c07f1660
kind: comment
occurred_at: 2026-12-26T11:03:19.478Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

A related timeout, in another suite. CI on #244 failed once on terminal-host's socket test a_lost_terminals_agent_is_resumed_in_its_session_folder_and_its_record_follows: no frame came within its 10 seconds (tests/common/mod.rs:50, run 51888337521). That PR changes no Rust. The suite then passed 6 times out of 6 on a Mac, with the keyboard audit running beside it.
<!-- /longclaw:event -->
