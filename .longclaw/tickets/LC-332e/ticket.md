---
format: longclaw.ticket/v1
id: e138e879-2333-4442-84a9-0d92dc646142
key: LC-332e
title: "Longshell: extract terminals as a plugin"
status: todo
priority: none
labels:
  - longshell
  - platform
  - frontend
  - needs-triage
type: feature
created_at: 2026-12-27T01:06:03.211Z
updated_at: 2026-12-27T05:33:14.089Z
---

## The idea

Extract LongClaw's terminals into a Longshell plugin: the terminal host that keeps shells alive across an app restart, split panes, search, file links, fonts, keys and agent status hooks.

Part of Longshell, the framework extracted from LongClaw in LC-319p, and starts after that ticket has created the public repository and made its first release. The definition of a plugin is ADR 0019. It is done when its automated tests pass on macOS, Windows and Linux and LongClaw runs on the released package.

## Why

Shells that survive a restart are hard to build, which makes this one of the most useful plugins for another developer. It is the first plugin after the repository exists.

## Known so far

- The host is already its own crate, but LongClaw's name appears in it and throughout the agent hooks.
- The frontend lifecycle code mixes terminals with app state, projects and ticket-linked terminals, and has to be split.
- Linking a terminal to a ticket stays in LongClaw. The plugin lets an app attach its own reference to a terminal.

## Open questions

- How does an update rename the host or its background job without ending shells that are still running?
- What replaces the launchd job on Windows and Linux?

## Activity

<!-- longclaw:event
id: evt_3e8015e5
kind: create
occurred_at: 2026-12-27T01:06:03.211Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_77193a7d
kind: update
occurred_at: 2026-12-27T05:33:14.089Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: longshell, platform, frontend
    to: longshell, platform, frontend, needs-triage
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
