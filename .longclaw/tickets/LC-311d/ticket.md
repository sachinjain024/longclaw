---
format: longclaw.ticket/v1
id: ce95f3e2-0377-4809-a820-a00371e7b68c
key: LC-311d
title: Settings is wider than its window at 200% zoom
status: todo
priority: none
labels:
  - frontend
type: bug
created_at: 2026-12-25T04:35:40.208Z
updated_at: 2026-12-25T04:35:40.208Z
---

With the app zoomed to 200%, the Settings panel is wider than the room it has. Its right edge runs past the side of the window, so notes and fields are cut off.

## Steps

1. Open a project in a window 1440 px wide.
2. Press ⌘+ until the zoom is 200%.
3. Open Settings.

**Expected:** the panel fits the window, and every note, field and button in it can be read and reached.

**Actual:** the panel's right edge is about 40 px outside the window. At 760 px, the narrowest window, the pane beside the panel's own list is about 57 px wide and has to be scrolled to read anything.

## How it was seen

Found while building LC-309v step 7. The zoom was emulated in WebKit with half the viewport at twice the scale, and it has not been checked in a built app. A reviewer of #232 found `main` had it before that step.

LC-247u is a different case: one row of the labels editor at the narrowest window, with no zoom.

## Activity

<!-- longclaw:event
id: evt_8ee5dc03
kind: create
occurred_at: 2026-12-25T04:35:40.208Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
