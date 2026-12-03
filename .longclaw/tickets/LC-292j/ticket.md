---
format: longclaw.ticket/v1
id: 535e9741-26c1-4f19-8b02-95e2d00f1a7e
key: LC-292j
title: Custom project icons and colours in the project rail
status: todo
priority: none
labels:
  - product
  - frontend
  - post-mvp
created_at: 2026-12-02T14:15:29.928Z
updated_at: 2026-12-02T14:15:29.928Z
---

The project rail from LC-291a draws every project as a square initial tile, coloured from the project's theme. Two projects with the same initial (_LongClaw_, _Lists_) look alike, and only the hover tooltip or the active marker tells them apart. Let a person choose an icon (emoji or image) and a tile colour per project.

Decide in the spec:

- whether the choice is per-machine (Application Support, like LC-291a's terminal state) or shared in `longclaw.yaml` (a format change);
- where the image is stored;
- how an unreachable project's tile still shows ⚠.

Follows LC-291a's rail. Not before it.

## Activity

<!-- longclaw:event
id: evt_3208caad
kind: create
occurred_at: 2026-12-02T14:15:29.928Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->

### Claude Code created this ticket

<!-- /longclaw:event -->
