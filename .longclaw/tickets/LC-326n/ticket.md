---
format: longclaw.ticket/v1
id: 15b11d3c-4e09-4a8e-a287-105fa82ea492
key: LC-326n
title: "Terminals: a program that floods a pane keeps drawing for seconds after ⌃C"
status: todo
priority: none
labels:
  - frontend
type: bug
created_at: 2026-12-25T12:18:22.973Z
updated_at: 2026-12-25T12:18:22.973Z
---

A program that writes as fast as it can, such as `yes`, gets further and further ahead of the pane. The shell writes about 40 MB/s to the app and the pane draws about 14 MB/s, and nothing tells the host to slow down, so the rest waits in the window.

Measured for LC-309v item 12 in a real window, on an M1 Pro in Low Power Mode: after `yes` had run for 4 seconds, about 205 MB had been written and the pane went on drawing for 10 seconds after ⌃C. During 30 MB of output, a key typed in the same pane showed after 1.3 s (p95). Keys still reach the shell in a few milliseconds; only the screen is late. The memory held grows for as long as the program runs.

Nothing is lost: since LC-309v item 12 the pane holds what xterm cannot take yet.

To settle: slow the program down, by reading the PTY more slowly, or skip ahead by taking a new snapshot from the host. Slowing it down must not stall a build in a window nobody can see, where WebKit stops drawing. The host queues output for a slow reader without a limit today, so stopping in the app alone only moves the memory to the host. An older running host must keep working.

## Activity

<!-- longclaw:event
id: evt_bf3b2584
kind: create
occurred_at: 2026-12-25T12:18:22.973Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
