---
format: longclaw.ticket/v1
id: 441a2ffe-7f7e-4c82-b496-75734d85d6d7
key: LC-314w
title: An OSC sequence that never ends grows the terminal host's memory without limit
status: todo
priority: none
labels:
  - platform
type: bug
created_at: 2026-12-25T06:07:16.016Z
updated_at: 2026-12-25T08:38:08.925Z
---

The terminal host keeps the whole of an OSC sequence that never ends. Its parser, `vte` 0.15 with the `std` feature, adds every byte to a buffer with no limit until the sequence is closed. A program that starts one and goes on writing makes the host's memory grow for as long as it writes. Any OSC number does it.

The host holds every shell, so if it runs out of memory all of them go. This is in the app already, and LC-309v 9 neither causes it nor makes it worse.

## Measured

In the review of #234, a scratch program using the same crate was fed 200 MB of an unfinished `ESC ]52;c;`, and its memory went from 1.5 MB to 210 MB. That was the scratch program, not the host itself.

## Expected

A sequence past a set size is dropped, its memory is let go, and the output after it is drawn as usual. A normal title, link or copy is not affected.

The pane is already bounded: xterm drops a payload past 10 million characters. A copy of up to 1.4 million base64 characters must still reach the pane, which has its own parser.

## Where it lives

`apps/desktop/src-tauri/terminal-host/src/host.rs`: the reader feeds each terminal's `Processor`. The buffer is `osc_raw` in `vte`'s `Parser`.

## Activity

<!-- longclaw:event
id: evt_28fdcc18
kind: create
occurred_at: 2026-12-25T06:07:16.016Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_baf94f0c
kind: update
occurred_at: 2026-12-25T08:38:08.925Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: ""
    to: platform
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
