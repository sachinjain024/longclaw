---
format: longclaw.ticket/v1
id: 24446608-f172-4b26-aac1-071f51d2de6d
key: LC-312t
title: Show two-letter initials (capital + lowercase) on project rail tiles
status: todo
priority: none
labels:
  - frontend
  - design
type: feature
created_at: 2026-12-25T03:10:15.522Z
updated_at: 2026-12-25T04:53:31.445Z
---

## The idea

Show two-letter initials (first letter uppercase, second letter lowercase — for example, `Lo` for LongClaw) instead of a single uppercase letter on each project tile in the left project rail and in the active project header tile.

## Why

When a person has several projects that share the same starting letter (for example, three `L` projects and two `A` projects), single-letter tiles look nearly identical in the rail and make switching projects harder at a glance. Two-letter initials give quick visual distinction even before a project has a custom logo.

## Open questions

- Should the second letter always be the second character of the project name, or should multi-word names use the second word's initial?
- How should single-character project names, emoji, or whitespace-padded names be handled?
- Should the font size or letter spacing inside the square tile adjust so two letters sit cleanly and remain legible on both light and dark appearances?
- How does this interact with custom project icons/logos (tracked in LC-292j) once a project has one uploaded?

## Evidence

![Project rail showing multiple indistinguishable single-letter tiles (three L tiles and two A tiles)](./attachments/att_1f7ee9c6-sidebar-single-letter-tiles.png)

![Reference rail showing tile layout, numeric pill badge, dot badge, custom icons, and warning badges](./attachments/att_0c651675-rail-tiles-badge-reference.png)

## Attachments

<!-- longclaw:attachment
id: att_1f7ee9c6
file: attachments/att_1f7ee9c6-sidebar-single-letter-tiles.png
name: sidebar-single-letter-tiles.png
media_type: image/png
size: 8690
added_at: 2026-12-25T03:10:36.654Z
added_by:
  type: agent
  id: antigravity
  name: Antigravity
-->
[sidebar-single-letter-tiles.png](./attachments/att_1f7ee9c6-sidebar-single-letter-tiles.png)
<!-- /longclaw:attachment -->

<!-- longclaw:attachment
id: att_0c651675
file: attachments/att_0c651675-rail-tiles-badge-reference.png
name: rail-tiles-badge-reference.png
media_type: image/png
size: 10109
added_at: 2026-12-25T04:52:55.614Z
added_by:
  type: agent
  id: antigravity
  name: Antigravity
-->
[rail-tiles-badge-reference.png](./attachments/att_0c651675-rail-tiles-badge-reference.png)
<!-- /longclaw:attachment -->

## Activity

<!-- longclaw:event
id: evt_f1421340
kind: create
occurred_at: 2026-12-25T03:10:15.522Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8fb019c4
kind: update
occurred_at: 2026-12-25T03:10:36.654Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
changes:
  - field: attachments.att_1f7ee9c6.added
    to: sidebar-single-letter-tiles.png
-->
### Antigravity updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bc4c2d42
kind: update
occurred_at: 2026-12-25T03:11:07.506Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
changes:
  - field: description
-->
### Antigravity updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_16437f0a
kind: update
occurred_at: 2026-12-25T04:52:55.614Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
changes:
  - field: attachments.att_0c651675.added
    to: rail-tiles-badge-reference.png
-->
### Antigravity updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ea33a96c
kind: update
occurred_at: 2026-12-25T04:53:31.445Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
changes:
  - field: description
-->
### Antigravity updated this ticket
<!-- /longclaw:event -->
