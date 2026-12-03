---
format: longclaw.ticket/v1
id: c1f58b91-5e0a-47d5-958e-d012f1f0a216
key: LC-294y
title: "Bring the app's copy in line with the copy guidelines: no ellipsis after an action, no em dash, rename in place"
status: todo
priority: none
labels:
  - frontend
  - ready-for-agent
created_at: 2026-12-03T10:36:13.274Z
updated_at: 2026-12-03T10:36:13.274Z
---

The app's interface copy predates `docs/design/copy-guidelines.md` and breaks three of its rules: action labels that end in an ellipsis, em dashes in interface text and headings, and rename flows that are not in place. LC-291a's review settled the rules. This ticket brings the shipped app in line with them so that new copy has one consistent neighbour to match.

## What to change

- **No ellipsis after an action.** Known offenders, all from a sweep of `apps/desktop/src` on 2026-12-03:
  - `CommandPalette.tsx`: `Go to project…`, `Change status…`, `Set priority…`, `Search tickets…`, `Change project theme…`, `Change board ordering…` (each opens a sub-list in the palette).
  - `References.tsx`: `Attach a file…`, `Add a reference…`.
  - `ticketMenu.tsx`: `Pick a date…`.
  - `ProjectSettings.tsx`: `Locate…`.
  - Comments that still name `Rename…` and `All settings…` (`settingsSections.ts`, `SettingsGlyphs.tsx`), so the next reader does not copy them.
  - Keep: in-flight states (`Checking…`, `Restarting…`, `Installing…`, `Searching…`, `opening…`) and placeholders (`Type a command…`, `Search…`). The guidelines name both as exceptions.
- **No em dash in interface text or headings.** Audit every user-facing string, `aria-label`, `title` and toast. Source comments and design tokens are not copy. Replace each em dash with a full stop, colon, comma, parentheses or a middle dot, as the guidelines say.
- **Rename happens in place.** Check every rename surface (project, label, ticket title) edits where it stands. Return saves, Esc cancels, and emptying the field restores the automatic name where there is one.

## Done when

- A sweep of user-facing strings finds no action ending in `…` or `...`, and no em dash.
- Tests that assert the old labels are updated, and `npm run verify` passes.
- `docs/design/foundations/components.md`'s ellipsis rule and the guidelines still agree.

## Activity

<!-- longclaw:event
id: evt_b3e7387d
kind: create
occurred_at: 2026-12-03T10:36:13.274Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
