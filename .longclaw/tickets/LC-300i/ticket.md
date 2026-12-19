---
format: longclaw.ticket/v1
id: 707ddf48-895f-4afb-8778-4ee543399da3
key: LC-300i
title: "Terminals fast-follow: contain a failed terminal surface instead of blanking the window"
status: todo
priority: p2
labels:
  - frontend
  - ready-for-agent
created_at: 2026-12-19T21:19:07.766Z
updated_at: 2026-12-19T21:19:07.766Z
---

Fast follow-up to LC-291a (terminals), moved out of its checklist item 13.1 (raised in the review of #165) so the launch items can go ahead.

The terminal surface is a lazily loaded chunk (xterm.js and its add-ons) with no error boundary around it. When the chunk fails to load, `React.lazy` rethrows, nothing catches it, React unmounts the whole tree and the window goes blank. LC-291a 7.2c was exactly this: under Tauri's `freezePrototype`, xterm's `o.toString = s` assignments threw as the module evaluated. That one cause is fixed by the `frozenPrototype.ts` Vite plugin, but any other failure of the chunk still blanks the window — a network or parse error, or the next library to hit the override mistake. No boundary was added in 7.2c because the spec has no state or copy for a failed terminal surface.

## Checklist intent

Decide what the window shows when the terminal surface cannot load, and what it says (copy-deck rows, with the user's approval), then contain the failure to the terminal pane so the board, sidebar and the rest of the app stay usable.

## Checklist

- [ ] Decide the failed-terminal-surface state and its copy (copy-deck rows approved by the user) <!-- longclaw:item=ck_44dd58a1 -->
- [ ] Wrap the lazy terminal surface in an error boundary that shows that state, with a test that a failing chunk leaves the board and sidebar on screen <!-- longclaw:item=ck_bf975485 -->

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
