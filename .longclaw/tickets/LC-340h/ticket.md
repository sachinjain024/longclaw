---
format: longclaw.ticket/v1
id: 4c266541-d556-4294-ac74-7b6959c45801
key: LC-340h
title: Speed up the Linux demo app job by splitting its window tests
status: todo
priority: none
labels:
  - platform
type: chore
created_at: 2026-12-31T05:50:06.093Z
updated_at: 2026-12-31T05:50:06.093Z
---

## The idea

Split the Linux demo app job on the `longshell` branch so its window tests run in parallel jobs.

## Why

It is the slowest job outside macOS: about 16 minutes in the middle case and up to 27, over the last 60 CI runs. In the LC-319p run, about 11 minutes of it were the window tests. The same job takes about 7 minutes on Windows and on macOS. Linux runners start almost at once, so extra Linux jobs cost no waiting.

## Approach

- First find out why the window tests are so much slower on Linux. A fix there could make the split unnecessary.
- If a split is still needed, build the test app once and share it, so each job does not repeat the build.
- Every test must still run in exactly one of the jobs.

## Blocked by

None, but the job exists only on the `longshell` branch, so the work belongs there until that branch is merged.

## Activity

<!-- longclaw:event
id: evt_449cf9a0
kind: create
occurred_at: 2026-12-31T05:50:06.093Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
