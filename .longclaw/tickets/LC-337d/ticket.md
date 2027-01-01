---
format: longclaw.ticket/v1
id: c2af5d49-1791-481a-a368-34cc459669d4
key: LC-337d
title: Tab did not stop on the theme swatches in the keyboard audit's engine; the focus map says it does
status: todo
priority: none
labels:
  - needs-triage
  - frontend
type: bug
created_at: 2026-12-30T01:05:48.341Z
updated_at: 2026-12-30T01:15:10.654Z
---

`docs/design/prototype/keyboard-focus-map.md:158-159` says the create form's Tab order is name → key → theme swatches (a radio group: arrows move, space selects) → Create → Back. In the engine `npm run a11y:audit` drives, Tab did not stop on the theme swatches in Settings → Theme, which draws the same picker. The create form itself was not walked; that it does the same there is expected from the shared component and is not shown.

## What was seen

Seen while reviewing PR 262 (LC-319p step 1.3b), in the audit's WebKit (playwright-core) and nowhere else. Whether the app's own window does the same, with the macOS _Keyboard navigation_ setting off or on, is not shown:

- The picker's cards are native radio buttons with no `tabIndex`. In Settings → Theme, Tab from the section's tab went System, Light, Dark and then straight past the picker to the next control. Twelve presses never reached it.
- This is not new with LC-319p: the picker had no `tabIndex` before the theme package took it over, and it has none now.

## What was tried, and taken out again

A change in that PR gave the cards a roving tab index (0 on the chosen card, -1 on the rest; the first card where the chosen theme is not one on offer) and added an audit row, A25, to show it:

- With the tab index, Tab reached the chosen card in 5 presses from the section's tab; the down and up arrows moved the choice and the app wore the theme; Tab left the picker and Shift+Tab came back to the chosen card.
- A25's `--self-test` removed only the tab index and the row went red.
- The commits are `c3da2849` and `46d01930` on the branch `LC-319p-1.3b-theme-package` (the package's `react.js`, the demo's `ui/theme.js`, the row in `apps/desktop/perf/a11y-audit.mjs`, a stub for `update_project_theme` in `perf/stubs/core.ts`, two component tests, the same tab index on the demo's appearance radio buttons, and the demo's WebDriver assertions that the chosen preset and appearance were the only tab stops). They were taken out again in the same PR and can be read from its history.

It was taken out because it is a change a person can notice, and `docs/specs/LC-319p-longshell.md:112` lists four corrections as the only deliberate changes of the extraction. Making Tab stop on the picker would be a fifth. That is a decision for the maintainer: either add it to that list, or make the change outside LC-319p.

## What a fix has to show

- The create form's walk, which is the line the focus map has: name, key, theme, Create, Back. The audit already opens the create form.
- Settings → Theme.
- A real app window, with the macOS _Keyboard navigation_ setting off and with it on. The audit cannot show this; it needs a person.
- Where the stored theme is not one on offer, which card Tab and Shift+Tab land on.

## Also

`apps/desktop/scripts/tab-order-guard.mjs` reads buttons and checkboxes in LongClaw's JSX. It does not read radio buttons, and it does not read the theme package, which is written with `createElement`. The picker is the only radio group in the app today, so nothing else is affected, but a second radio group would be unguarded in the same way.

## Activity

<!-- longclaw:event
id: evt_d30f037b
kind: create
occurred_at: 2026-12-30T01:05:48.341Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9e20d9c6
kind: update
occurred_at: 2026-12-30T01:15:10.654Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: title
    from: Tab does not stop on the theme swatches, which the keyboard focus map says it does
    to: Tab did not stop on the theme swatches in the keyboard audit's engine; the focus map says it does
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
