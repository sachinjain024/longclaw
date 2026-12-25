---
format: longclaw.ticket/v1
id: 56428dbf-e1f5-4fbe-bc47-feca4c061582
key: LC-313c
title: Pasted text can break out of a bracketed paste in a terminal
status: todo
priority: none
labels:
  - frontend
type: bug
created_at: 2026-12-25T05:55:04.579Z
updated_at: 2026-12-25T06:07:16.039Z
---

Text on the clipboard that holds the end-of-paste marker, `ESC [201~`, breaks out of a paste in a terminal. xterm.js wraps a paste in `ESC [200~` and `ESC [201~` for a program that asked for bracketed paste, and does not remove either from the text (`bracketTextForPaste`). A shell reads what follows the marker as typed, so a newline in it runs the line at once.

The text can come from anywhere, such as a web page. A program's own copy (OSC 52) with the marker in it is already refused by LC-309v.

## Steps

1. Open a terminal with zsh.
2. Copy text made of `echo safe`, the bytes `ESC [201~`, then `; echo ran` and a newline.
3. Paste it with ⌘V, and again with _Paste_ in the pane's menu.

## Expected

The text waits at the prompt until Return is pressed.

## Actual

The line runs as it is pasted, with no Return. Reproduced by sending zsh the bytes such a paste sends, on a pty. Not yet tried in the app.

## Where it lives

`apps/desktop/src/TerminalView.tsx`: ⌘V is xterm's own paste, and _Paste_ is `term.paste`.

## Activity

<!-- longclaw:event
id: evt_ab57bf01
kind: create
occurred_at: 2026-12-25T05:55:04.579Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ffd10657
kind: update
occurred_at: 2026-12-25T06:07:16.039Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Reproduced in the review of #234: zsh on a pty, sent the bytes these steps describe, ran the second command with no Return pressed. It was not pasted in the app.
<!-- /longclaw:event -->
