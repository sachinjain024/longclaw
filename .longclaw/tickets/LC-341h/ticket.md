---
format: longclaw.ticket/v1
id: 45300fdb-3574-435d-a4c6-a4f62abee098
key: LC-341h
title: The native watcher test for a folder that moved away fails now and then on a developer Mac
status: todo
priority: none
labels:
  - needs-triage
  - storage
type: bug
created_at: 2026-12-31T10:29:22.453Z
updated_at: 2026-12-31T10:29:22.453Z
---

`filesystem_round_trip_reports_a_folder_that_moved_away_unprompted` in `apps/desktop/src-tauri/tests/watcher_integration.rs` fails now and then on a developer Mac and turns `npm run verify` red. It is the native-adapter test that moves a project's folder away, waits to be told, and puts it back.

```
thread 'filesystem_round_trip_reports_a_folder_that_moved_away_unprompted' panicked at tests/watcher_integration.rs:30:10:
an external change should become visible without a manual refresh: Timeout
test result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 21 filtered out; finished in 13.54s
```

## When it has failed

- 2026-12-31, on `142f6e77` (PR #272), once inside `npm run verify`, with the message above. That branch changes no watcher code. The next `verify` on the same head passed.
- Straight after that, run by itself: 2 of 15 times, once through `npm run test:watcher` (12.49 s) and once directly.
- LC-187 records it failing once in `verify` and passing on a rerun.

Later the same day it passed 31 times of 31 alone and 23 of 23 with 16 busy processes. Two leftover shells were each using a full core throughout, so they do not explain it.

## What is not known

- **Which of the test's two waits timed out:** being told that the folder went, or that it came back. The log does not say. A run with `RUST_BACKTRACE=1` would, and none has failed yet with it on.
- **Whether this is LC-324k.** That ticket is about a folder that comes back and is never reported, seen in the test's twin on the polling adapter, with the same message at the same line. If the second wait is the one that fails here, it is probably the same defect. If it is the first, it is another.

Read `docs/plans/completed/10-npm-native-watcher-timeout.md` first. The test stays on the native adapter, and a longer time limit is not a fix.

## Done when

- The wait that times out is known, and the cause with it.
- The defect is fixed with a test that fails every time without the fix, or this ticket is closed into LC-324k with the evidence that it is the same one.

## Activity

<!-- longclaw:event
id: evt_abb66d63
kind: create
occurred_at: 2026-12-31T10:29:22.453Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
