---
format: longclaw.ticket/v1
id: b890daf8-7140-4bef-984f-c92006a50b03
key: LC-339y
title: Cancel superseded CI runs and skip app jobs for docs-only and ticket-only pull requests
status: todo
priority: none
labels:
  - platform
type: chore
created_at: 2026-12-31T05:50:06.008Z
updated_at: 2026-12-31T05:50:06.008Z
---

## The idea

Stop spending runners on CI that tells us nothing.

1. **Cancel superseded runs.** When a pull request gets a new push, cancel the CI still running for its older commit. Never cancel runs on `main`.
2. **Skip the app jobs when a pull request changes only prose or tickets.** Today every pull request runs the desktop gate, app build and theme matrix.

## Why

macOS runners are the scarce part: at most 5 run at once, and one pull request on the `longshell` branch uses 4. The desktop gate alone takes about 16 minutes, and up to 26.

## Watch out for

- Some documents are checked by the gate, such as the design docs whose lines are cited. Changes to those must still run the checks that read them.
- A path filter looks at the whole pull request, not its last commit. It will not skip CI for a ticket-only commit on a pull request that also changes code; LC-337u covers that case.
- No check is required on `main` today. If one is made required later, a workflow skipped by a path filter leaves that check pending and blocks the merge, so skip at the job level instead.

## Activity

<!-- longclaw:event
id: evt_014114ae
kind: create
occurred_at: 2026-12-31T05:50:06.008Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
