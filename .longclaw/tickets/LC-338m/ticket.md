---
format: longclaw.ticket/v1
id: b665badd-dc09-4739-ab2a-d926f0a2c9d9
key: LC-338m
title: Keep macOS CI running when GitHub is short of ARM Mac runners
status: todo
priority: none
labels:
  - platform
  - ready-for-agent
type: chore
created_at: 2026-12-31T05:50:05.907Z
updated_at: 2026-12-31T11:39:21.535Z
---

## The idea

Need fewer Macs, for less time, so that GitHub's shortage of ARM Mac runners stops less of our CI.

## Why

In the last 60 CI runs (29 to 31 December 2026), 112 of 268 macOS jobs never got a runner, and 39 of the 60 runs lost at least one job this way. GitHub cancels such a job after about 15 minutes, and it then has to run again. Linux jobs started within half a minute.

GitHub's message on these jobs notes capacity constraints on macOS arm64 runners. Our limit of 5 macOS jobs at a time is not the main cause: most were cancelled while none of the workflow's other macOS jobs was running.

A pull request on `longshell` needs 4 macOS jobs, and one on `main` needs 2. Each is another chance to get no runner.

## Approach

Run the checks that do not need a Mac on Linux, keep compiled Rust dependencies between runs, and give the theme matrix no Mac of its own. The aim is 1 Mac for a pull request on `main` and 2 on `longshell`, and a gate of 10 minutes or less. The spec, recorded as a reference on this ticket, has the timings, the design and the decisions to review.

## Not in this ticket

- Running the gate on CircleCI when GitHub has no runner: LC-341c.
- A self-hosted runner on a personal Mac. The repository is public, and GitHub advises against self-hosted runners for public repositories.

## Checklist

- [ ] 1 Run every check that does not need a Mac in a Linux job, and only the rest in the macOS gate; npm run verify still runs all of them <!-- longclaw:item=ck_d3840dc7 -->
- [ ] 2 Keep compiled Rust dependencies between CI runs, saved from main only, and let the watcher test reuse the build of the Rust tests <!-- longclaw:item=ck_200b56b8 -->
- [ ] 3 Give the theme matrix no macOS runner of its own on a pull request: Linux if its results match, otherwise a step of the macOS gate <!-- longclaw:item=ck_e35780cd -->
- [ ] 4 Bring steps 1 to 3 to longshell, and drop its separate macOS package job, whose lint and tests the gate already runs <!-- longclaw:item=ck_dc2ba55a -->
- [ ] 5 Measure 10 green runs against the spec's targets, then decide whether every pull request still builds the app and whether GitHub's Intel Macs are worth trying <!-- longclaw:item=ck_2b3db309 -->

## Ticket References

<!-- longclaw:reference
id: ref_a0c5660b
path: docs/specs/LC-338m-fewer-macos-jobs.md
added_at: 2026-12-31T11:21:01.543Z
added_by:
  type: agent
  id: claude-code
  name: Claude Code
-->
[LC-338m-fewer-macos-jobs.md](../../../docs/specs/LC-338m-fewer-macos-jobs.md)
<!-- /longclaw:reference -->

## Activity

<!-- longclaw:event
id: evt_aabb369d
kind: create
occurred_at: 2026-12-31T05:50:05.907Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1d004326
kind: update
occurred_at: 2026-12-31T07:20:29.821Z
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
id: evt_7fb37a0c
kind: update
occurred_at: 2026-12-31T10:34:24.734Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_d3840dc7.added
    to: Move the guards, ESLint, type check and frontend tests to a Linux job
  - field: checklist.ck_e35780cd.added
    to: "Run fewer macOS jobs: theme matrix on Linux if results match, and no separate macOS package job on longshell"
  - field: checklist.ck_200b56b8.added
    to: Cache compiled Rust dependencies between CI runs, and measure the gate again
  - field: checklist.ck_dc2ba55a.added
    to: If macOS jobs still go without runners, try GitHub's Intel Macs
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8b3a3e74
kind: update
occurred_at: 2026-12-31T11:21:00.051Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d3840dc7.text
    from: Move the guards, ESLint, type check and frontend tests to a Linux job
    to: 1 Run every check that does not need a Mac in a Linux job, and only the rest in the macOS gate; npm run verify still runs all of them
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f7ea479b
kind: update
occurred_at: 2026-12-31T11:21:00.076Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_200b56b8.text
    from: Cache compiled Rust dependencies between CI runs, and measure the gate again
    to: 2 Keep compiled Rust dependencies between CI runs, saved from main only, and let the watcher test reuse the build of the Rust tests
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_355fe021
kind: update
occurred_at: 2026-12-31T11:21:00.097Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e35780cd.text
    from: "Run fewer macOS jobs: theme matrix on Linux if results match, and no separate macOS package job on longshell"
    to: "3 Give the theme matrix no macOS runner of its own on a pull request: Linux if its results match, otherwise a step of the macOS gate"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7ab5d19e
kind: update
occurred_at: 2026-12-31T11:21:00.118Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dc2ba55a.text
    from: If macOS jobs still go without runners, try GitHub's Intel Macs
    to: 4 Bring steps 1 to 3 to longshell, and drop its separate macOS package job, whose lint and tests the gate already runs
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_15904174
kind: update
occurred_at: 2026-12-31T11:21:00.138Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2b3db309.added
    to: 5 Measure 10 green runs against the spec's targets, and decide whether GitHub's Intel Macs are worth trying
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9dcc232e
kind: update
occurred_at: 2026-12-31T11:21:01.543Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: references.ref_a0c5660b.added
    to: LC-338m-fewer-macos-jobs.md
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_11db3b21
kind: update
occurred_at: 2026-12-31T11:21:01.944Z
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
id: evt_d714a12e
kind: update
occurred_at: 2026-12-31T11:21:07.232Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e35780cd.moved
    from: "2"
    to: "3"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_90683566
kind: update
occurred_at: 2026-12-31T11:35:27.974Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2b3db309.text
    from: 5 Measure 10 green runs against the spec's targets, and decide whether GitHub's Intel Macs are worth trying
    to: 5 Measure 10 green runs against the spec's targets, then decide whether every pull request still builds the app and whether GitHub's Intel Macs are worth trying
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f2946cae
kind: update
occurred_at: 2026-12-31T11:39:21.535Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: platform
    to: platform, ready-for-agent
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
