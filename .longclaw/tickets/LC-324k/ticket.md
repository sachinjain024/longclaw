---
format: longclaw.ticket/v1
id: 5313de36-eb15-4566-b9b6-a6d277e0ae63
key: LC-324k
title: "Watcher: a project that goes away and comes back quickly can stay unavailable"
status: todo
priority: none
labels:
  - storage
type: bug
created_at: 2026-12-25T10:49:30.102Z
updated_at: 2026-12-25T10:49:30.102Z
---

CI failed once on PR #237 (run 51770280353, job 160045737896, macOS runner): `a_root_that_goes_away_while_nothing_is_asked_of_it_is_still_reported` in `apps/desktop/src-tauri/tests/watcher_integration.rs` timed out after 10 s at line 30, "an external change should become visible without a manual refresh". The other 20 tests in the file passed. PR #237 changes neither the engine nor the test.

It looks like a defect in the app and not only in the test: a project can be said to be unavailable and then never recover.

## The likely cause

In `src/engine.rs`, the watcher's worker keeps `reported_missing`, and a returned folder is rebuilt only while that is true. `probe_liveness` sets it. But `process_burst` also reports the project unavailable when the root is gone, and does not set it. `rebuild_now` does the same.

1. The folder is moved. The first burst names tickets but not the tickets folder itself, for example when a slow machine splits the polling watcher's scan over two bursts.
2. `process_burst` finds the root gone and sends `ProjectUnavailable`. `reported_missing` stays false.
3. The folder comes back before the next check sees it gone. `probe_liveness` finds a folder that is there and nothing reported, so it sends nothing. No rebuild ever comes.

## Evidence

- Forcing step 1 on this Mac, by making the worker treat every burst as not naming the tickets folder, gives the same failure at the same line, 11.1 s in.
- Without that, the test passed 240 of 240 times here, 30 at once, in 1.3 to 1.4 s.
- What split the scan on the CI runner was not seen, and the CI log does not say which of the test's two waits timed out.

Do not raise the test's time limit or change the watcher's adapter: neither is the cause.

## Done when

- [ ] A test forces a burst that finds the root gone without naming it, then brings the folder back, and fails today
- [ ] Every path that reports the project unavailable also records it, so the folder's return is always reported

## Activity

<!-- longclaw:event
id: evt_694613c5
kind: create
occurred_at: 2026-12-25T10:49:30.102Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9afcac88
kind: comment
occurred_at: 2026-12-31T13:56:35.566Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Seen a second time, on 2026-12-31, on a macOS runner: https://github.com/sachinjain024/longclaw/actions/runs/52970359474/job/164004555179. Same test, same line and the same 10 second timeout; the other 20 tests in the file passed. The run was a throwaway branch for LC-338m that changed only the uuid crate's version and a comment.
<!-- /longclaw:event -->
