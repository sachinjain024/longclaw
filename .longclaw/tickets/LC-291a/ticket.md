---
format: longclaw.ticket/v1
id: 432720d7-357b-4c66-af1b-f4416fb81718
key: LC-291a
title: "Terminals: Slack-style two-column sidenav with Board and Terminals, rename, start from a ticket, and split panes"
status: in_progress
priority: none
labels:
  - product
  - frontend
  - platform
  - post-mvp
created_at: 2026-12-02T11:56:36.982Z
updated_at: 2026-12-02T12:50:26.910Z
---

Phase 2 adds terminals to the app. Today the only trace of them is the disabled `New terminal` row in the ⌘K palette (LC-20, LC-120). The prototype's reserved terminal region was dropped from v0 (LC-74). This ticket captures the intended UX and the decisions taken so far. A spec (`/to-spec`) and a prototype (`lc-build-prototype`) follow.

## The idea

**A Slack-style two-column sidenav.** The sidenav becomes `| Project icon | Project options |`:

- **Project icon rail**: a narrow column with one icon per registered project, used to switch projects.
- **Project options**: a wider column showing the selected project's name, its directory and Settings, as it does today, plus two new sections:
  - **Board**: shows the tickets (today's board and list surfaces).
  - **Terminals**: lists the project's terminals.

**Terminals:**

- A terminal can be **renamed**.
- A terminal can be **started from a ticket**, and its name is then set from that ticket (e.g. its key and title).
- A terminal can be **split**, following iTerm2's convention: **⌘D** splits vertically (side-by-side panes) and **⌘⇧D** splits horizontally (stacked panes).
- **Right-clicking** a terminal in the sidenav offers _Split vertical_ and _Split horizontal_, with the same meanings as the shortcuts.
- **⌘T** opens a new terminal in the current project.

## Decided (2026-12-02)

- **Split direction:** iTerm2's convention. ⌘D gives side-by-side panes and ⌘⇧D stacked ones.
- **Restart:** terminals survive an app restart.
- **Working directory:** a terminal opens in the project root, the directory that holds `.longclaw/`.
- **Palette:** the ⌘K `New terminal` row (LC-20) is enabled and works.
- **New terminal shortcut:** ⌘T. It is unbound in the app and in `keyboard-focus-map.md` today, and it is what terminal apps use for a new terminal.
- **Copy ships with the feature:** the PR that ships terminals also lifts the "no terminals" rule (`website-content-brief.md` §6, the README, release notes' _What is not here_), and adds the changelog entry, a blog post and the landing-page changes.

## Open questions for the spec

- **What "survive a restart" restores.** A shell process cannot outlive the app unless a background process holds the PTYs. Choose between restoring the terminals' names, split layout, working directory, ticket link and scrollback around a fresh shell, or keeping shells alive in a helper. Also decide where that state lives: `.longclaw/` or app state only.
- The shell and environment a terminal starts with, e.g. `LONGCLAW_TICKET` when it was started from a ticket.
- Where "start a terminal from a ticket" is offered: ticket panel, board card context menu, palette.
- How it fits the keyboard contract (`keyboard-focus-map.md`), `a11y:audit`, `probe:header`, and `audit:network` (a PTY backend must not add any network peer).

## Checklist

- [ ] Spec in docs/specs/LC-291a-terminals.md, recorded as a reference <!-- longclaw:item=ck_085b7127 -->
- [ ] UX prototype with copy deck (lc-build-prototype) <!-- longclaw:item=ck_07af54bc -->
- [ ] Two-column sidenav: project icon rail + project options with Board and Terminals <!-- longclaw:item=ck_c64b17b6 -->
- [ ] PTY backend; terminal opens in the project root <!-- longclaw:item=ck_bbc34675 -->
- [ ] Terminal list: create (⌘T, palette New terminal), rename, start from a ticket <!-- longclaw:item=ck_3c4ab0e0 -->
- [ ] Split panes: ⌘D vertical, ⌘⇧D horizontal, and from the sidenav context menu <!-- longclaw:item=ck_16019671 -->
- [ ] Terminals survive an app restart <!-- longclaw:item=ck_fcf715ec -->
- [ ] Keyboard map, a11y:audit, probe:header and audit:network updated and run <!-- longclaw:item=ck_6afc926a -->
- [ ] Lift the no-terminals copy rule: content brief §6, README, What is not here <!-- longclaw:item=ck_dd242c82 -->
- [ ] Changelog entry, blog post and landing-page changes <!-- longclaw:item=ck_9ea32f0a -->

## Activity

<!-- longclaw:event
id: evt_c101043b
kind: create
occurred_at: 2026-12-02T11:56:36.982Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->

### Claude Code created this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_737aa17f
kind: update
occurred_at: 2026-12-02T12:50:26.910Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
  - field: description
  - field: checklist.ck_085b7127.added
    to: Spec in docs/specs/LC-291a-terminals.md, recorded as a reference
  - field: checklist.ck_07af54bc.added
    to: UX prototype with copy deck (lc-build-prototype)
  - field: checklist.ck_c64b17b6.added
    to: "Two-column sidenav: project icon rail + project options with Board and Terminals"
  - field: checklist.ck_bbc34675.added
    to: PTY backend; terminal opens in the project root
  - field: checklist.ck_3c4ab0e0.added
    to: "Terminal list: create (⌘T, palette New terminal), rename, start from a ticket"
  - field: checklist.ck_16019671.added
    to: "Split panes: ⌘D vertical, ⌘⇧D horizontal, and from the sidenav context menu"
  - field: checklist.ck_fcf715ec.added
    to: Terminals survive an app restart
  - field: checklist.ck_6afc926a.added
    to: Keyboard map, a11y:audit, probe:header and audit:network updated and run
  - field: checklist.ck_dd242c82.added
    to: "Lift the no-terminals copy rule: content brief §6, README, What is not here"
  - field: checklist.ck_9ea32f0a.added
    to: Changelog entry, blog post and landing-page changes
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->
