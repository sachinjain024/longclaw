---
format: longclaw.ticket/v1
id: ea0974c6-1e29-42cd-b32b-692fb6426efa
key: LC-336c
title: Run LongClaw on Windows and Linux
status: todo
priority: none
labels:
  - longshell
  - platform
  - needs-triage
type: feature
created_at: 2026-12-27T01:06:03.812Z
updated_at: 2026-12-27T05:33:14.171Z
---

## The idea

Run LongClaw itself on Windows and Linux.

## Why

LC-319p makes Longshell's foundation, window, theme and updater work on macOS, Windows and Linux, which removes part of the work. The rest of LongClaw is still built and tested only for macOS.

## Known so far

- There is no Windows or Linux machine to test on by hand, so it relies on automated tests and public feedback, and is labelled beta until real users confirm it.
- Terminals depend on their own Longshell plugin working on those systems.

## Open questions

- Which parts ship first, and can LongClaw ship there without terminals?
- How do the command-line install, keyboard shortcuts and file opening work on each system?
- Are the Windows builds signed?

## Activity

<!-- longclaw:event
id: evt_758b289e
kind: create
occurred_at: 2026-12-27T01:06:03.812Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a711a5da
kind: update
occurred_at: 2026-12-27T05:33:14.171Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: longshell, platform
    to: longshell, platform, needs-triage
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
