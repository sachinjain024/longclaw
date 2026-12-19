---
title: "Restore startup measurements and prevent the launch panic"
product: LongClaw
status: proposed
ticket: LC-298t
---

# Restore startup measurements and prevent the launch panic

## Problem Statement

Maintainers cannot tell whether a packaged build opens a populated board within
LongClaw's startup budgets. The local performance check times out after 60 seconds
without a usable sample. The same build reports a worker panic while constructing
an HTTPS client. A person opening LongClaw should be able to work with local
tickets even when an optional network request fails.

## Solution

Run the startup check directly against a freshly built app. It should open the
representative project without assistance, measure the first frame containing
ticket rows on every launch and report the existing budget verdict. The app
should also complete its normal background work without a panic. Verify both
outcomes independently, even if one change restores both.

## User Stories

1. As a maintainer, I want to measure a fresh build before opening it by hand, so that I can catch first-launch regressions.
2. As a maintainer, I want the run to use an isolated copy of the representative project, so that my own projects and preferences stay untouched.
3. As a maintainer, I want a frame with zero rows to be ignored, so that an empty board cannot produce a deceptively fast sample.
4. As a maintainer, I want the timing paired with the first populated frame, so that later repaints cannot change the result.
5. As a maintainer, I want every requested launch accounted for, so that an intermittent failure stays visible.
6. As a maintainer, I want first and warm launch figures reported separately, so that I can compare builds under equivalent conditions.
7. As a maintainer, I want a budget overrun to fail the command, so that slower builds get investigated.
8. As a maintainer, I want to distinguish a missing probe from a board that stayed empty, so that I know where to investigate a timeout.
9. As a LongClaw user, I want my reachable project to open offline, so that network availability never determines whether I can work.
10. As a LongClaw user, I want optional requests to handle connection failures without a panic, so that a background failure does not interrupt my work.
11. As a LongClaw user, I want my automatic update preference respected from launch, so that disabling checks prevents unwanted traffic.
12. As a LongClaw user, I want enabled update checks to keep working, so that I can still learn about new versions.
13. As a release reviewer, I want evidence from a launch that continues after first paint, so that a later worker panic cannot escape detection.
14. As a release reviewer, I want the existing network restrictions verified, so that fixing HTTPS does not expand what the app contacts.

## Implementation Decisions

- Establish separate explanations for the missing sample and the panic. Trace
  project registration, selection of a reachable project, ticket loading,
  visible UI reporting and the harness reading the process output. Identify the
  first point where the expected observation is missing.
- Capture the failing worker's backtrace. Check both the updater and the GitHub
  star count client, which share the release build's HTTP dependencies. Confirm
  which caller constructs a client first and which TLS features the packaged
  build actually includes before selecting a fix.
- Keep local project loading independent of both optional requests. Preserve
  certificate verification, existing request limits, preferences and the network
  boundaries in ADRs 0014 and 0015. Do not suppress panics or disable clients.
- Preserve the visible UI diagnostic and its following elapsed time. Only count
  a positive row count from the staged project paired with its own timing.
  Keep the 60-second limit. On failure distinguish no probe, empty frames only,
  a missing timing and early process exit using local diagnostics. Avoid
  printing ticket titles or project contents.
- Launch in one isolated home: the first launch, then at least 20 warm ones,
  21 by default. Enforce 1,500 ms for the first launch and 750 ms for the warm
  launches' p95 (nearest rank), which is how the spike report defines every
  budget. Refuse a run with fewer than 20 warm launches rather than judge it.
  Only describe a run as cold when the operator has explicitly confirmed a
  dropped page cache.
- *Amended 2026-12-19 (2.1).* This replaced five launches held to the slowest
  warm one. That was stricter than the documented p95, and on a developer Mac
  about one warm launch in four or five lands over 750 ms with nothing changed,
  so the same bundle passed or failed by chance. The budgets themselves are
  unchanged. Measurements are in the ticket's 2.1 comment.

## Testing Decisions

Exercise the packaged app through its existing public diagnostics and process
behavior. A test should still pass if the client library or rendering internals
change while the observable behavior stays the same.

1. **Reproduce on a fresh bundle.** Build with `CI=true npm --prefix apps/desktop run build:app`
   and immediately run `npm run perf:startup`. Record the revision, build,
   launch number, probe observations and panic evidence before changing the
   implementation. If intermittent, compare fresh and subsequent launches
   without discarding the first result.
2. **Measure the populated board.** Repeat after the fix. Require 21 valid
   samples, rendered rows, the first timing, warm p50, p95, minimum and maximum,
   and the budget verdict. Report an overrun separately from missing data.
   Repeat with a fresh isolated home to check that saved state did not mask the
   failure.
3. **Check failure handling.** Exercise the startup harness with an empty frame
   followed by a populated one, empty frames alone, absent output, a populated
   frame missing its timing and early exit. Only the first sequence with a
   matching timing should yield a sample. Use controlled process output for
   these cases if the harness changes.
4. **Observe background work.** The timing harness terminates the child after a
   sample. Keep the same packaged build running separately through the optional
   startup work, capturing both output streams. Confirm a populated board and
   no worker panic even when a request fails. A successful process exit alone
   cannot establish that a worker survived.
5. **Check network behavior.** Run `npm run verify` and use the existing
   `audit:network` procedure on a quiet Mac with an operator driving the app.
   Record offline, automatic-off and online results. Require silence in the
   first two phases and the expected update check in the online phase, with
   no traffic outside the existing allowance. Record any unrun phase explicitly.

## Out of Scope

- Changing budgets, adding a warm-up launch, retrying away failed samples or
  moving the local startup gate into CI.
- Redesigning session restoration, onboarding, the updater or the star count.
- New network destinations, telemetry, project format changes or user settings.

## Further Notes

The report came from macOS 15.3.1 on Apple silicon at `37c40d5` and on the
LC-279b step 1.2 branch during PR #192. LC-256a recorded a similar timeout
followed by five successful launches after opening the bundle manually. That
observation makes the first launch important to preserve. It leaves the cause
of this incident open.
