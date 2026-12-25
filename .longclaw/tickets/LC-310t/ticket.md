---
format: longclaw.ticket/v1
id: c1e8139e-2968-4c93-bb2f-856cdec277d3
key: LC-310t
title: "Two frontend tests flake on CI: a new terminal's tab not found, and focus read too early"
status: todo
priority: none
labels:
  - frontend
type: bug
created_at: 2026-12-24T13:26:08.792Z
updated_at: 2026-12-24T13:26:08.792Z
---

Two frontend tests failed once each in CI on PR #228. That PR changes neither file, and neither failure came back locally: 0 failures in 9 stress rounds of each, on the branch and on `main`.

## The failures

1. `apps/desktop/src/App.rail.test.tsx`: **is cancelled by a new terminal before the snapshot, and clears the record (9.48)**. The button `t2 zsh` was not found. CI head `cb72d4a`, run 51583527229.
2. `apps/desktop/src/TicketPanel.test.tsx`: **opens with Close focused when there is no retry to offer**. Focus was not on _Close raw file_ when it was read. CI head `26e1a53`, run 51586922327.

## The likely cause, not confirmed

Both look like timing races on a slow runner. Neither has been reproduced, so confirm the cause before fixing it.

- Test 1 presses ⌘T and then waits for the `t2 zsh` tab with `waitFor`'s default time limit. The first tab in the same test is given 2,500 ms.
- Test 2 waits for the view's heading and then reads `document.activeElement` at once. If focus moves in an effect after that commit, the read can come first. LC-296z was the same shape in `CommandLineInstall.test.tsx`.

## Done when

- [ ] Each failure is reproduced, for example under CPU load, or its cause is shown from the code
- [ ] Each test waits for what it checks, and the components change only if one of them is at fault
- [ ] Other tests in the two files with the same shape are fixed the same way

## Activity

<!-- longclaw:event
id: evt_8902db0d
kind: create
occurred_at: 2026-12-24T13:26:08.792Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_da71b52d
kind: comment
occurred_at: 2026-12-25T09:13:04.786Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Failure 2 is found and fixed in #235, where it failed CI again. Failure 1 is not touched, so this stays open for it.

Cause: the test read focus too early; the panel is not at fault. The raw file view focuses its button in an effect. When the file arrives, React draws the view in one task and runs its effects in the same one only if less than 5 ms has gone. On a slow machine they wait for the next task, and findByRole can return in between, while focus is still on the page body. The effect always follows.

Reproduced every time, without CPU load, by making React's scheduler use up each slice and start the next one 25 ms late. The CI failure came back word for word, and so did two others of the same shape in that file: "gives Retry parse the focus the view opens with" and "holds Tab inside the dialog, file content included".

Fix: the three tests wait for the button to have focus. Under the same forced timing the 21 raw file view tests pass, three runs of three. With the focus call taken out of the view, the same three fail.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4485ca1f
kind: comment
occurred_at: 2026-12-25T10:20:33.452Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

A third test with the same shape, found in the review of #235: `apps/desktop/src/TicketPanel.test.tsx`, "drops a second press made while the first write is still out", reads the checklist order before the second read is drawn (TicketPanel.test.tsx:711). LC-309v lists it as item 14.3.
<!-- /longclaw:event -->
