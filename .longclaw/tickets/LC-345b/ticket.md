---
format: longclaw.ticket/v1
id: f6a9bda3-faaf-4d6d-b1f2-786b5356d051
key: LC-345b
title: "Command palette: a ticket sharing its number with another is hard to find by that number"
status: todo
priority: none
labels:
  - frontend
type: bug
created_at: 2027-01-01T22:46:15.079Z
updated_at: 2027-01-01T23:31:32.036Z
---

The command palette (`Cmd+K`) cannot reliably find a ticket by its number when several share it. There are two faults, and together they leave only the full key as a way to the other ticket.

## What happened

1. **A bare number offers only one ticket.** With `338` typed, the palette lists only LC-338e. LC-338m has the same number, but the palette does not list it or say that it exists, although its card is visible in the In Progress column. The user concluded that the ticket was missing from the app.
2. **A number with its letter finds nothing.** With `339y` typed, the palette says "No matches", although LC-339y exists. `LC-339y` and `lc-339y` do find it.

The board's own filter (`Cmd+F`) does not have the first fault: with `339` typed it shows both LC-339y and LC-339m.

## What I expected

- Every ticket with that number is listed, so `338` offers both LC-338e and LC-338m.
- `339y` finds LC-339y, as `LC-339y` does. A capital letter (`339Y`) works too.

These must stay true:

- `LC-6` does not offer LC-60.
- A query with the letter offers only that ticket.

## Steps to reproduce

1. Open a project in which two tickets share a number. The LongClaw project has LC-338e and LC-338m, and LC-339m and LC-339y.
2. On the board, press `Cmd+K`.
3. Type `338`. Only LC-338e is listed.
4. Clear it and type `339y`. The palette says "No matches".
5. Clear it and type `LC-339y`. The ticket is listed.

**How often:** every time. The user saw both, and running the app's matching code on these queries gives the same answers.

## Environment

- Development build (`tauri dev`) from the LC-299b branch, with terminals in use. The same matching code is on `main`.
- LongClaw 0.5.0
- Light appearance; theme unknown
- macOS 26.5.2

## Evidence

![The palette with 338 typed lists only LC-338e, while the LC-338m card is visible behind it in In Progress](./attachments/att_dd6b1a46-palette-338-lists-only-lc-338e.png)

![The palette with 339y typed says No matches](./attachments/att_260283bc-palette-339y-no-matches.png)

![The board filter with 339 typed shows both LC-339y and LC-339m](./attachments/att_e626a1aa-board-filter-339-shows-both.png)

## Additional context

- A bare number resolves to the first ticket carrying it. LC-171 added finding a ticket by its key in the palette. LC-232, which added the trailing letters, kept one result per number on purpose, on the basis that the person types the letter to reach the other ticket.
- That fails twice: a person cannot know to type a letter for a ticket they don't know exists, and the letter works only after the project key. A number without the project key is accepted only when it is all digits.
- Shared numbers are normal: two branches each allocate the next number. This project now has them at 337, 338, 339, 340 and 341.

## Attachments

<!-- longclaw:attachment
id: att_dd6b1a46
file: attachments/att_dd6b1a46-palette-338-lists-only-lc-338e.png
name: palette-338-lists-only-LC-338e.png
media_type: image/png
size: 229762
added_at: 2027-01-01T22:46:15.130Z
added_by:
  type: agent
  id: claude-code
  name: Claude Code
-->
[palette-338-lists-only-LC-338e.png](./attachments/att_dd6b1a46-palette-338-lists-only-lc-338e.png)
<!-- /longclaw:attachment -->

<!-- longclaw:attachment
id: att_260283bc
file: attachments/att_260283bc-palette-339y-no-matches.png
name: palette-339y-no-matches.png
media_type: image/png
size: 57436
added_at: 2027-01-01T23:29:40.139Z
added_by:
  type: agent
  id: claude-code
  name: Claude Code
-->
[palette-339y-no-matches.png](./attachments/att_260283bc-palette-339y-no-matches.png)
<!-- /longclaw:attachment -->

<!-- longclaw:attachment
id: att_e626a1aa
file: attachments/att_e626a1aa-board-filter-339-shows-both.png
name: board-filter-339-shows-both.png
media_type: image/png
size: 51705
added_at: 2027-01-01T23:31:31.647Z
added_by:
  type: agent
  id: claude-code
  name: Claude Code
-->
[board-filter-339-shows-both.png](./attachments/att_e626a1aa-board-filter-339-shows-both.png)
<!-- /longclaw:attachment -->

## Activity

<!-- longclaw:event
id: evt_de882783
kind: create
occurred_at: 2027-01-01T22:46:15.079Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ba432fdb
kind: update
occurred_at: 2027-01-01T22:46:15.130Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: attachments.att_dd6b1a46.added
    to: palette-338-lists-only-LC-338e.png
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_155f866c
kind: update
occurred_at: 2027-01-01T22:46:15.164Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_807175c1
kind: update
occurred_at: 2027-01-01T23:29:40.139Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: attachments.att_260283bc.added
    to: palette-339y-no-matches.png
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d34b2f86
kind: update
occurred_at: 2027-01-01T23:29:40.196Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: title
    from: "Command palette: a bare number offers only one ticket when several share it"
    to: "Command palette: a ticket sharing its number with another is hard to find by that number"
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9238844e
kind: update
occurred_at: 2027-01-01T23:31:31.647Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: attachments.att_e626a1aa.added
    to: board-filter-339-shows-both.png
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4af580a4
kind: update
occurred_at: 2027-01-01T23:31:32.036Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
