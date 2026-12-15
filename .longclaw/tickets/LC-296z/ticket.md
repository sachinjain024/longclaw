---
format: longclaw.ticket/v1
id: 531f2aea-91a8-40dd-aa1c-ab2c4536614a
key: LC-296z
title: CommandLineInstall focus test reads activeElement before the focus effect runs, and flakes on CI
status: done
priority: p3
labels:
  - frontend
  - ready-for-agent
type: bug
created_at: 2026-12-15T10:45:38.202Z
updated_at: 2026-12-15T11:23:42.699Z
---

`CommandLineInstall.test.tsx` › *installing through the administrator prompt* › **returns focus to the pane's primary when the sheet closes without an install** is flaky on CI. It failed the Desktop quality gate on PR #128 (run 49519457571, attempt 1, head `e69a0ed`), a PR that does not touch the file:

```
AssertionError: expected <body><div>…(4)</div></body> to be <button tabindex="0" …(2)></button> // Object.is equality
 ❯ src/CommandLineInstall.test.tsx > installing through the administrator prompt > returns focus to the pane's primary when the sheet closes without an install
```

It passed 3 of 3 times locally in isolation and in a full `npm run verify`, and `main`'s last four CI runs are green. So this is the runner's timing, not the code.

## Why it races

The test waits for the button to exist, then checks focus synchronously:

```tsx
const retry = await screen.findByRole("button", { name: "Try again" });
expect(document.activeElement).toBe(retry);
```

But focus does not arrive with the button. `useFocusAfterSheet` (`CommandLineInstall.tsx`, ~line 315) moves it in a **passive `useEffect`**, which React flushes after the commit that puts "Try again" in the DOM. `findByRole` can resolve as soon as that commit lands — its MutationObserver fires on the DOM change — and on a slow shared runner the assertion runs before the effect has. Focus is still on `<body>`, which is exactly what the failure prints.

The component is right: in the app, focus does reach the button. Only the test reads it a tick early.

## What a fix has to do

- [x] Wait for focus, not for the button: `await waitFor(() => expect(document.activeElement).toBe(retry))`, or an equivalent that waits on the effect.
- [x] Check the file's sibling focus tests (the `after the password sheet, in the %s` describe, both surfaces) for the same `findBy…` then synchronous `activeElement` shape, and fix them the same way.
- [x] Do not change `useFocusAfterSheet` to focus synchronously in order to green the test. The passive effect is not the defect.

## Activity

<!-- longclaw:event
id: evt_ad64244f
kind: create
occurred_at: 2026-12-15T10:45:38.202Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3ea60623
kind: update
occurred_at: 2026-12-15T10:51:19.584Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f4062475
kind: update
occurred_at: 2026-12-15T10:52:08.629Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: in_progress
    to: in_review
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c9f6eb2a
kind: update
occurred_at: 2026-12-15T11:23:42.699Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: in_review
    to: done
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
