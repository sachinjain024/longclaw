---
format: longclaw.ticket/v1
id: f5dac36c-5985-4dee-bfed-3e0723a54fb9
key: LC-316w
title: Make the left and right panels resizable and remember their widths
status: todo
priority: none
labels:
  - frontend
  - design
type: feature
created_at: 2026-12-25T08:57:45.416Z
updated_at: 2026-12-25T08:57:45.416Z
---

## The idea

Let users resize both the left sidebar panel and the right panel by dragging their dividers, and remember the chosen widths across app relaunches.

## Why

Different workflows need different proportions — wider terminal or board space on small screens, wider file tree or ticket view when reading specs and code.

## Scope

- Drag handles on the inner edges of both the left sidebar panel and the right panel.
- Sensible minimum and maximum widths so the main content pane never collapses or pushes controls off screen.
- Persist widths across relaunches (matching the pattern established by LC-238s for the ticket panel).
- Keyboard-accessible resize support or reset-to-default on double-click of the divider.

## Blocked by

- The right panel resize handle depends on LC-315d (collapsible right panel shell). The left panel resize can start immediately.

## Open questions

- Should resizing the left sidebar move only the project sidebar column while keeping the narrow project rail fixed?
- What are the min/max pixel bounds for both panels at the minimum window width?
- Should widths be per-machine (app preferences) or per-project?

## Related tickets

- LC-238s — make the ticket panel width adjustable, and remember it.
- LC-311e — top bar and shell chrome layout.

## Activity

<!-- longclaw:event
id: evt_24b8ce66
kind: create
occurred_at: 2026-12-25T08:57:45.416Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
