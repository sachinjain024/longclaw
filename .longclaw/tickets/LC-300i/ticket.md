---
format: longclaw.ticket/v1
id: 707ddf48-895f-4afb-8778-4ee543399da3
key: LC-300i
title: "Terminals fast-follow: contain a failed terminal surface instead of blanking the window"
status: done
priority: p2
labels:
  - frontend
  - ready-for-agent
created_at: 2026-12-19T21:19:07.766Z
updated_at: 2026-12-26T10:56:36.085Z
---

Fast follow-up to LC-291a (terminals), moved out of its checklist item 13.1 (raised in the review of #165) so the launch items can go ahead.

The terminal surface is a lazily loaded chunk (xterm.js and its add-ons) with no error boundary around it. When the chunk fails to load, `React.lazy` rethrows, nothing catches it, React unmounts the whole tree and the window goes blank. LC-291a 7.2c was exactly this: under Tauri's `freezePrototype`, xterm's `o.toString = s` assignments threw as the module evaluated. That one cause is fixed by the `frozenPrototype.ts` Vite plugin, but any other failure of the chunk still blanks the window — a network or parse error, or the next library to hit the override mistake. No boundary was added in 7.2c because the spec has no state or copy for a failed terminal surface.

## Checklist intent

Decide what the window shows when the terminal surface cannot load, and what it says (copy-deck rows, with the user's approval), then contain the failure to the terminal pane so the board, sidebar and the rest of the app stay usable.

## Checklist

- [x] Decide the failed-terminal-surface state and its copy (copy-deck rows approved by the user) <!-- longclaw:item=ck_44dd58a1 -->
- [x] Wrap the lazy terminal surface in an error boundary that shows that state, with a test that a failing chunk leaves the board and sidebar on screen <!-- longclaw:item=ck_bf975485 -->

## Activity

<!-- longclaw:event
id: evt_18842f0a
kind: create
occurred_at: 2026-12-19T21:19:07.766Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3186bf08
kind: update
occurred_at: 2026-12-26T02:59:27.997Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
  - field: checklist.ck_bf975485.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Built. A terminal whose code fails to load, or that throws as it draws, now loses only its own pane. The pane says so and offers Try Again and Close Terminal (Close Pane in a split); the board, the rail and the other terminals stay.

Copy, waiting for the owner's approval:
- term.failed: This terminal couldn't be shown. Its shell is still running. Try again, or quit LongClaw and open it again. (The second sentence is left out when no shell is running.)
- term.failed.retry: Try Again
- term.failed.close: Close Terminal, or Close Pane in a split

Try Again helps when the terminal failed as it drew. When its code failed to load, WebKit may answer with the same failure until the app is reopened, so the note says to do that. The shells keep running through a quit.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_269c0072
kind: update
occurred_at: 2026-12-26T10:56:36.085Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: in_progress
    to: done
  - field: checklist.ck_44dd58a1.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

The owner approved the message on 2026-12-26.

The review of #244 found three problems, all fixed:
- A failed pane did not take the keyboard, so typing at it went to the shell of the pane before. Try Again now takes focus wherever the shell would have.
- xterm opens after React has drawn, where an error left a blank pane with no way back. That error now shows the message too, and what was half opened is taken down.
- In a very short split the buttons could be cut off. The message scrolls.

Tried in a separate copy of the app with its own settings and terminal host: code that cannot load, an error as it draws, an error as it opens, a 50px high pane, Try Again and Close Pane. Try Again recovered every one, including code that failed to load, without reopening the app.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_56137793
kind: comment
occurred_at: 2026-12-26T11:41:01.848Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Second review of #244: under the stopped shell's banner, a very short split still hid Try Again and Close Pane. The whole pane now scrolls, both banners together. Checked in WebKit at 200 by 50 and 200 by 30: both buttons can be scrolled to with the wheel and hit, where before neither could.
<!-- /longclaw:event -->
