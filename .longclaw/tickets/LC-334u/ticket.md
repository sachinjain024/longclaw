---
format: longclaw.ticket/v1
id: e5bd5fdc-9dc4-4784-8363-4d5864dfdb15
key: LC-334u
title: "Longshell: extract local-first file handling as a plugin"
status: todo
priority: none
labels:
  - longshell
  - platform
  - storage
  - needs-triage
type: feature
created_at: 2026-12-27T01:06:03.654Z
updated_at: 2026-12-27T09:31:52.031Z
---

## The idea

Extract LongClaw's local-first file handling into a Longshell plugin: watching a folder, detecting a conflict with an external change, and rebuilding an index from the files. Atomic writes are already in the foundation crate from LC-319p.

Part of Longshell, the framework extracted from LongClaw in LC-319p, and starts after that ticket has created the public repository and made its first release. The definition of a plugin is ADR 0019. It is done when its automated tests pass on macOS, Windows and Linux and LongClaw runs on the released package.

It is not called sync: everything happens on one machine, and CONTEXT.md avoids that word for an external change.

## Why

Keeping files as the only truth while other programs edit them is the hardest part of a local-first app to get right, and LongClaw has already solved it. As a plugin, another developer would not have to solve it again.

## Open questions

- The watcher, engine and index work in tickets and projects throughout. What does the generic version watch and index, and how does an app describe its own files?
- How are the native watcher's guarantees tested on Windows and Linux?

## Activity

<!-- longclaw:event
id: evt_40d496c5
kind: create
occurred_at: 2026-12-27T01:06:03.654Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2133f509
kind: update
occurred_at: 2026-12-27T05:33:14.129Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: longshell, platform, storage
    to: longshell, platform, storage, needs-triage
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_154b2fa7
kind: update
occurred_at: 2026-12-27T09:31:52.031Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
