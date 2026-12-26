---
format: longclaw.ticket/v1
id: 56428dbf-e1f5-4fbe-bc47-feca4c061582
key: LC-313c
title: Pasted text can break out of a bracketed paste in a terminal
status: done
priority: none
labels:
  - frontend
type: bug
created_at: 2026-12-25T05:55:04.579Z
updated_at: 2026-12-26T02:56:20.836Z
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

<!-- longclaw:event
id: evt_637134e8
kind: update
occurred_at: 2026-12-26T02:56:20.836Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: done
-->
### Claude Code updated this ticket

Fixed. A paste now reaches the shell with every control character but tab and the line ends drawn as its picture, such as ␛ for ESC. It covers ⌘V, the menu's Paste, and pasted or dropped files.

The marker was not the only way out. On a pty, a ⌃C character in the pasted text also stopped zsh reading, and the line after it ran, with no marker at all. So the whole class goes, not only ESC [201~. With the fix, none of the 30 control characters runs anything in zsh.

macOS's own bash 3.2 never asks for bracketed paste, so a pasted line that ends in Return still runs there, as it does in any terminal.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_158416e0
kind: comment
occurred_at: 2026-12-26T10:56:36.129Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Tried in a separate copy of the app with its own settings and terminal host, in zsh. With the filter off, text holding ESC [201~ and text holding ⌃C each ran their hidden command. With it on, neither did, by ⌘V, and the marker did not by the menu's Paste. A normal paste of several lines still works.
<!-- /longclaw:event -->
