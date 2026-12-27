---
format: longclaw.ticket/v1
id: 6193c0a1-6993-438a-81bc-a0d41950f94a
key: LC-333f
title: "Longshell: extract app shell and layout as a plugin"
status: todo
priority: none
labels:
  - longshell
  - frontend
  - design
  - needs-triage
type: feature
created_at: 2026-12-27T01:06:03.572Z
updated_at: 2026-12-27T08:14:10.072Z
---

## The idea

Extract LongClaw's window frame into a Longshell plugin: the project rail as a generic rail, collapsible and resizable panels, the title bar, the command palette and keyboard focus handling.

Part of Longshell, the framework extracted from LongClaw in LC-319p, and starts after that ticket has created the public repository and made its first release. The definition of a plugin is ADR 0019. It is done when its automated tests pass on macOS, Windows and Linux and LongClaw runs on the released package.

## Why

This is what people picture when they hear "app shell". It was left out of the first release because it is tangled into the main app component and three open tickets are about to change it.

## Depends on

- LC-311e, top bar and window chrome.
- LC-315d, collapsible right panel.
- LC-316w, resizable left and right panels.

## Open questions

- The command palette imports ticket, priority and property code. How does an app supply its own entries?
- Do other plugins need to declare palette entries or settings panes? ADR 0019 leaves that for when real plugins show the need.

## Activity

<!-- longclaw:event
id: evt_c74f7fe8
kind: create
occurred_at: 2026-12-27T01:06:03.572Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_87f496a4
kind: update
occurred_at: 2026-12-27T05:33:14.109Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: longshell, frontend, design
    to: longshell, frontend, design, needs-triage
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_21c8b81b
kind: update
occurred_at: 2026-12-27T08:14:10.072Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: title
    from: "Longshell: extract shell and layout as a plugin"
    to: "Longshell: extract app shell and layout as a plugin"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
