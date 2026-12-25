---
format: longclaw.ticket/v1
id: 2dde4619-c9c3-4e77-8983-2f9adc1f5293
key: LC-315d
title: Add collapsible right panel toggled from the top bar with Board / Ticket view
status: todo
priority: none
labels:
  - frontend
  - design
type: feature
created_at: 2026-12-25T08:57:26.206Z
updated_at: 2026-12-25T08:57:26.206Z
---

## The idea

Add a collapsible right panel to the desktop app shell, toggled by an icon on the extreme right of the top bar. The panel provides icons/tabs to switch between different content surfaces (starting with **Board / Ticket** and later the project directory/files).

## Why

People working inside a terminal or reading a ticket want quick access to the Board, the current Ticket, and project files side by side without switching away from their active view.

## Scope

- Toggle icon on the extreme right of the top bar to open and close the right panel.
- Panel header with icons/tabs to switch between right-panel content views.
- First content surface: **Board / Ticket** view inside the right panel.
- Persists open/closed state and active right-panel tab across relaunches.

## Blocked by

None, can start immediately.

## Open questions

- How does the right panel interact with the existing slide-over Ticket Panel when a ticket is open on the Board?
- What is the default right-panel width and minimum width on smaller laptop screens (for example, at the 760px window minimum width)?
- Should there be a keyboard shortcut to toggle the right panel and switch between its tabs?
- How does the top-bar toggle icon align with the top-bar space reduction in LC-311e?

## Related tickets

- LC-238s — adjustable, persisted ticket panel width.
- LC-311e — reduce vertical space taken by the top bar and window chrome.

## Activity

<!-- longclaw:event
id: evt_54767578
kind: create
occurred_at: 2026-12-25T08:57:26.206Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
