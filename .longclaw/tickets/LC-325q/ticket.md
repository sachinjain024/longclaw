---
format: longclaw.ticket/v1
id: 50898160-dc7b-44a6-af39-c685f29c7b63
key: LC-325q
title: "Terminals: a hyperlink a program writes (OSC 8) ignores the ⌘-click rule"
status: todo
priority: none
labels:
  - frontend
type: bug
created_at: 2026-12-25T10:49:30.132Z
updated_at: 2026-12-25T11:15:29.635Z
---

A plain click on a web address a program wrote as a hyperlink (OSC 8) shows xterm's own question, "Do you want to navigate to…?", and ⌘ makes no difference. Story 46 of `docs/specs/LC-291a-terminals.md` says ⌘-click opens a link, through the app's allow-list, and that a stray click opens nothing. Web addresses written as plain text already do that.

`apps/desktop/src/TerminalView.tsx` sets no `linkHandler`, so xterm's `OscLinkProvider` uses its `defaultActivate`: a `confirm`, then `window.open`. Neither the ⌘ rule (`linkActivator`) nor `terminal_open_link` is used. Seen in WebKit in the review of PR #237; not tried in the built app, where `window.open` may do nothing. It is on `main` already.

## Steps

1. Open a terminal.
2. Run `printf '\e]8;;https://longclaw.io\e\\docs\e]8;;\e\\\n'`.
3. Click `docs` without ⌘.

Expected: nothing. Got: a question from xterm.

## Done when

- [ ] An OSC 8 link to a web address opens on ⌘-click only, through `terminal_open_link`, and a plain click does nothing
- [ ] A `file://` one, such as GNU `ls --hyperlink` writes, stays plain text, as LC-309v decided. xterm drops those today, and setting a `linkHandler` must not bring them back
- [ ] Where the link really goes can be seen before it is opened, since its text can say something else

## Activity

<!-- longclaw:event
id: evt_c8838226
kind: create
occurred_at: 2026-12-25T10:49:30.132Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0e2d7416
kind: update
occurred_at: 2026-12-25T11:11:12.620Z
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
id: evt_b985dc1c
kind: update
occurred_at: 2026-12-25T11:15:29.635Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
