---
format: longclaw.ticket/v1
id: 36279836-5193-49ff-829a-46bb4ecc7eff
key: LC-312m
title: "probe:drag no longer covers dragging projects: its sidebar cases find no rows"
status: todo
priority: none
labels:
  - frontend
type: bug
created_at: 2026-12-25T05:05:30.237Z
updated_at: 2026-12-25T05:05:30.237Z
---

`npm run probe:drag` passes 79 of its 82 checks and exits 1 on `main`. The three that fail are the sidebar's project rows, so nothing checks where a dragged project lands.

## Steps

1. On `main`, run `npm run probe:drag`.

**Expected:** every case drives a drag and passes.

**Actual:** three cases stop before they drag anything:

- `sidebar-local`: "Local drew 0 rows to reorder"
- `sidebar-starred`: "Starred drew 0 rows to reorder"
- `sidebar-cross-section`: "Starred drew 0 rows to reorder"

It happens on every run. It was seen on `main` at `fe82856`, and by the builder and the reviewer of #233.

## Why

The cases look for the sidebar's **Local** and **Starred** sections (LC-260j). Projects are now tiles in the rail, which has a drag of its own in `ProjectRail.tsx`, and the probe does not find them. The fault is in the probe. Nobody has checked whether dragging a tile in the rail works.

## Done when

- The probe drags a project in the rail and reads back where it landed, or the cases are replaced by ones that suit the rail.
- `npm run probe:drag` exits 0 on `main`, and its `--self-test` still fails every row.

## Activity

<!-- longclaw:event
id: evt_2bd14d4d
kind: create
occurred_at: 2026-12-25T05:05:30.237Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
