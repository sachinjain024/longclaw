---
format: longclaw.ticket/v1
id: e503516e-db86-49b4-bb51-79212b8c7304
key: LC-301h
title: "Terminals: install and enable terminal colour themes"
status: todo
priority: none
labels:
  - frontend
  - design
created_at: 2026-12-19T21:19:51.022Z
updated_at: 2026-12-19T21:19:51.022Z
---

Let people install terminal colour themes and choose which one LongClaw's terminals use.

Today the terminal is drawn in one fixed dark palette, kept as design tokens (background, ink, selection and the 16 ANSI colours) and identical in every app theme and appearance. That was a deliberate LC-291a decision (spec story 97, `docs/specs/LC-291a-terminals.md` § Design tokens): a shell reads the same everywhere. People who live in a terminal usually have a palette they are used to, and a fixed dark one is also hard on anyone working in the light appearance.

## Open questions for triage

- What does "install" mean: a set of built-in themes shipped with the app, importing a theme file in a common format (iTerm2 `.itermcolors`, Ghostty, Windows Terminal / VS Code JSON), or both?
- Where is the choice made, Settings → Appearance or a terminal section, and is it per machine or per project?
- Does the terminal follow the app's appearance (a light and a dark pick), or is it one choice?
- Contrast: does the app check or adjust a theme whose ink fails against its background?
- Reversing story 97 changes the spec, `npm run matrix` (which asserts the palette is unchanged across theme × appearance) and the website copy rule against custom themes (`docs/design/website-content-brief.md` §6).

## Activity

<!-- longclaw:event
id: evt_ebdb9c71
kind: create
occurred_at: 2026-12-19T21:19:51.022Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
