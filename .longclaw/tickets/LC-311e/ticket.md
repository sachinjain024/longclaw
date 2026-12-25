---
format: longclaw.ticket/v1
id: 06a52419-3de3-4c1d-aeea-914e20398863
key: LC-311e
title: Reduce vertical space taken by the top bar and window chrome
status: todo
priority: none
labels:
  - frontend
  - design
type: feature
created_at: 2026-12-25T03:10:14.760Z
updated_at: 2026-12-25T03:11:03.875Z
---

## The idea

Reduce the vertical space taken by the top bar and window chrome in the desktop app. Right now the native window title bar (`LongClaw` beside the macOS traffic lights) sits as a full strip above the project header in the sidebar and the terminal/content header in the main pane, stacking too much chrome at the top of the window.

## Why

On laptop-sized screens the stacked title bar and headers push board content and terminal output down and waste vertical space that should go to the project's tickets and terminals.

## Open questions

- Should the window move to an overlay title bar so the traffic lights sit inline with the top row of the sidebar/project rail, or should the top chrome be tightened in another way?
- Where should the window drag region live, and how should full-screen mode collapse any traffic-light inset?
- Should the project header in the sidebar and the terminal/content header share the same height and sit on one horizontal band?
- How does the app name remain clear without duplicating **LongClaw** in both the title bar and chrome? (Follows up on LC-239w's shell-chrome simplification.)

## Evidence

![Stacked native window title bar, sidebar project header, and terminal header at the top of the window](./attachments/att_a5fda056-topbar-stacked-chrome.png)

## Attachments

<!-- longclaw:attachment
id: att_a5fda056
file: attachments/att_a5fda056-topbar-stacked-chrome.png
name: topbar-stacked-chrome.png
media_type: image/png
size: 18364
added_at: 2026-12-25T03:10:47.014Z
added_by:
  type: agent
  id: antigravity
  name: Antigravity
-->
[topbar-stacked-chrome.png](./attachments/att_a5fda056-topbar-stacked-chrome.png)
<!-- /longclaw:attachment -->

## Activity

<!-- longclaw:event
id: evt_d36b56c1
kind: create
occurred_at: 2026-12-25T03:10:14.760Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_79f051b4
kind: update
occurred_at: 2026-12-25T03:10:47.014Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
changes:
  - field: attachments.att_a5fda056.added
    to: topbar-stacked-chrome.png
-->
### Antigravity updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fc9a9e89
kind: update
occurred_at: 2026-12-25T03:11:03.875Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
changes:
  - field: description
-->
### Antigravity updated this ticket
<!-- /longclaw:event -->
