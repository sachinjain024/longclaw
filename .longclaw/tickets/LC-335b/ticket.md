---
format: longclaw.ticket/v1
id: 839d3b1f-fb23-4ec1-83d5-a484091f2ce1
key: LC-335b
title: "Longshell: extract diagnostics as a plugin"
status: todo
priority: none
labels:
  - longshell
  - platform
  - needs-triage
type: feature
created_at: 2026-12-27T01:06:03.733Z
updated_at: 2026-12-27T09:31:52.052Z
---

## The idea

Extract LongClaw's diagnostics into a Longshell plugin: local-only diagnostic output, and the startup and interaction probes that measure an app without sending anything anywhere.

Part of Longshell, the framework extracted from LongClaw in LC-319p, and starts after that ticket has created the public repository and made its first release. The definition of a plugin is ADR 0019. It is done when its automated tests pass on macOS, Windows and Linux and LongClaw runs on the released package.

## Why

An app that sends nothing anywhere still needs a way to find out why it is slow or failing. LongClaw has one, and another developer with the same privacy promise would need the same.

## Open questions

- Most of this is development tooling rather than something an app ships. Is it a plugin, a set of scripts, or both?
- The probes drive LongClaw's own screens. Which parts are generic enough to reuse?

## Activity

<!-- longclaw:event
id: evt_755cec96
kind: create
occurred_at: 2026-12-27T01:06:03.733Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5aba2bb4
kind: update
occurred_at: 2026-12-27T05:33:14.151Z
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

<!-- longclaw:event
id: evt_3a2b88d4
kind: update
occurred_at: 2026-12-27T09:31:52.052Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
