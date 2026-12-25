---
format: longclaw.ticket/v1
id: 88157fd8-aa77-47d1-bce6-f6af67dd61ba
key: LC-327h
title: "Terminals: past 16 open terminals, output in a hidden one makes typing late"
status: todo
priority: none
labels:
  - frontend
type: bug
created_at: 2026-12-25T12:47:58.787Z
updated_at: 2026-12-25T12:49:12.538Z
---

With more than 16 terminals open, output in one of the older ones makes typing in every other one late.

WebKit keeps at most 16 WebGL contexts on a page and drops the oldest. A pane that loses its context goes to xterm's DOM renderer, and the first panes to go are the first opened. When a DOM-rendered pane scrolls, xterm's `SelectionService` asks for a refresh and the renderer redraws every row, whether or not the pane is showing: about 28 ms of the page's one thread per animation frame.

Measured in `perf:terminal`'s page, in WebKit on an M1 Pro, with keys typed in one pane while another, hidden, gets 1 MB/s of output:

| Panes | Output goes to | Key to command sent (p95) | Key to echo parsed (p95) |
| --- | --- | --- | --- |
| 16 | another pane | 1 ms | 2 ms |
| 20 | a pane still on WebGL | 9 ms | 10 ms |
| 20 | a pane that lost WebGL | 38 ms | 98 ms |

That is at 30 Hz, in Low Power Mode, where it varies: in one of two runs the keys missed the busy part of each frame. The review of #238 measured 28 ms and 55 ms at 60 Hz, over the budgets of 16.7 and 33 ms. The code before #238 costs the same (37 and 97 ms at 30 Hz), so it is not new.

To see it: `npm run perf:terminal -- --typing-panes=20`.

One way out is to give a hidden pane no renderer, or to let its WebGL context go while it is hidden and take one again as it is shown. The shown pane loses its context too when it was opened first, so it should also be sure to keep one.

## Activity

<!-- longclaw:event
id: evt_ae36105e
kind: create
occurred_at: 2026-12-25T12:47:58.787Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4c9cdd9d
kind: update
occurred_at: 2026-12-25T12:49:12.538Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
