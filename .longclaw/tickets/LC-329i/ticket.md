---
format: longclaw.ticket/v1
id: 5ec13e71-e4ff-46ec-8c6b-f12ef14c05c5
key: LC-329i
title: "Terminals: three small follow-ups from LC-309v's reviews"
status: todo
priority: none
labels:
  - frontend
type: bug
created_at: 2026-12-26T02:34:16.451Z
updated_at: 2026-12-26T12:44:16.794Z
---

Three optional findings from the reviews of LC-309v's PRs were recorded for later and not done before that ticket closed. This ticket holds them. They do not depend on each other. The first is the only one a person can notice.

## 1. A file link drops out beside a spinner whose text looks like a path

From the review of #237 (14.4 on LC-309v).

A program that redraws a line with changing text such as `(1.2s)` or `[3/40]` can make a real file path on the same row stop being a link. A ⌘-click on the path then does nothing.

`filePathLinks` in `apps/desktop/src/terminalPaths.ts` keeps one answer for the whole set of paths on a row: `key` is every path joined together. Text like `3/40` reads as a path, so each redraw makes a new set, and the answer already known for the real path is thrown away. Keep the answers per path instead.

## 2. A write in `TerminalView` that the app may not need

From the review of #228 (14.1 on LC-309v).

`apps/desktop/src/TerminalView.tsx:315` writes `ESC[?1047l` to each new terminal, so that xterm draws a cursor in panes that never had focus. The review found it redundant in the app, because the host's snapshot already starts with `ESC[?1049l` (`terminal-host/src/snapshot.rs:103`). The theme matrix's test card has no such start.

Either give the test card the snapshot's start and drop the write, or keep the write and correct its comment.

## 3. A `TicketPanel` test that can read the order too early

From the review of #235 (14.3 on LC-309v).

"drops a second press made while the first write is still out" (`apps/desktop/src/TicketPanel.test.tsx:690`) waits for the second read to be called, then checks the checklist's order at once, at line 711. On a slow machine the order may not be drawn yet, so the test can fail when nothing is wrong. #235 fixed another race in this file. LC-310t tracks a similar one in `App.rail.test.tsx`.

## Checklist

- [ ] A real path stays a link while other text on its row changes, with a test that redraws (1.2s) and [3/40] beside it <!-- longclaw:item=ck_7f4bc751 -->
- [ ] The ESC[?1047l write is dropped, or its comment is corrected; an unfocused pane of a restored split still shows its cursor, and npm run matrix is clean <!-- longclaw:item=ck_d622eb90 -->
- [ ] The TicketPanel test waits for the order it checks <!-- longclaw:item=ck_20c59cce -->
- [ ] A dead shell whose view also fails shows one close button, not two the same (TerminalSurface.tsx, TerminalBanner.tsx) <!-- longclaw:item=ck_1a52d920 -->

## Activity

<!-- longclaw:event
id: evt_bd5d6899
kind: create
occurred_at: 2026-12-26T02:34:16.451Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_30b15e15
kind: update
occurred_at: 2026-12-26T12:44:16.794Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1a52d920.added
    to: A dead shell whose view also fails shows one close button, not two the same (TerminalSurface.tsx, TerminalBanner.tsx)
-->
### Claude Code updated this ticket

Added from the last review of #244 (LC-300i), as Optional. Both buttons work; the second is a spare Tab stop.
<!-- /longclaw:event -->
