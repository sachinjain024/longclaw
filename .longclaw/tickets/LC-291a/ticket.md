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
updated_at: 2026-12-02T13:03:41.438Z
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
- **Restart:** terminals survive an app restart. The shells keep running. A command such as `npm run dev` is still running when the app comes back, and the app reattaches to it.
- **Agents resume:** if a terminal was running an agent (Claude Code, Codex, …) and its shell did not survive (machine reboot, the host process died), the terminal reopens by resuming that agent session, e.g. `claude --resume <id>` / `codex resume <id>`, rather than coming back as a bare shell.
- **Quit:** ⌘Q quits the app and leaves the terminals running. A separate **Quit and Stop All Terminals** command, offered in the UI, also stops the terminal host and every shell in it.
- **Logout and shutdown:** the terminal host and its shells may be killed. Nothing has to survive a logout, and the host must not hold up logout or a volume unmount. After the next launch, terminals that were running agents resume them (above), and the rest come back as fresh shells in their saved place.
- **App updates:** terminals survive an app update the same way they survive a restart. Shells keep running through it and the updated app reattaches.
- **Back where you were:** after a restart or update, the app reopens on the screen and state you left: the same project, the same surface (Board or a terminal), the same terminal focused, its split layout and pane sizes, its scrollback repainted, and the sidenav as it was.
- **Working directory:** a terminal opens in the project root, the directory that holds `.longclaw/`.
- **Palette:** the ⌘K `New terminal` row (LC-20) is enabled and works.
- **New terminal shortcut:** ⌘T. It is unbound in the app and in `keyboard-focus-map.md` today, and it is what terminal apps use for a new terminal.
- **Copy ships with the feature:** the PR that ships terminals also lifts the "no terminals" rule (`website-content-brief.md` §6, the README, release notes' _What is not here_), and adds the changelog entry, a blog post and the landing-page changes.

## Open questions for the spec

- **The terminal host.** A shell can only outlive the app if something other than the app holds its PTY. That means a separate terminal-host process, owned by launchd rather than the app, which the app reconnects to over a Unix socket (token-protected, versioned by protocol). The spec decides:
  - **Updates without losing shells.** The updated app has to reach a host started by the older version. Either the host protocol stays backward compatible, with the new app talking to the old host until no shell is left in it, or the old host hands its PTYs (file descriptors over the socket) to the new one. Running hosts from older versions must not pile up, and an agent must never be resumed while its original is still running in an older host.
  - How a reconnecting app repaints each terminal's screen (scrollback replay) and finds every terminal it is not displaying, including ones in a project the window is not showing.
  - What _Quit and Stop All Terminals_ asks first when an agent or a command is still running in one of them.
- **Capturing the agent session.** An agent's session id has to be recorded per terminal while the agent runs: for example from Claude Code's `SessionStart` hook and Codex's equivalent, reported back to the app. Choose how that report reaches the app. A loopback HTTP endpoint is a network listener, which `audit:network` has to account for. A Unix socket is not.
  - The resume record is retired when the agent ends cleanly (`SessionEnd`), so only a live session is resumed.
  - Resuming only reopens the conversation and sends the agent nothing.
- **Where the state lives:** terminal names, layout, ticket links and resume records go in app state, not `.longclaw/`. Shells and agent session ids are per-machine.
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
- [ ] Terminal host process that outlives the app; app reattaches on launch <!-- longclaw:item=ck_f8d000d9 -->
- [ ] Record agent session ids per terminal and resume them when the shell is lost <!-- longclaw:item=ck_20e4ad1c -->
- [ ] Quit and Stop All Terminals command in the UI <!-- longclaw:item=ck_dcf4a97c -->
- [ ] Terminals survive an app update; old hosts do not pile up <!-- longclaw:item=ck_89be20d4 -->
- [ ] Restore the previous screen and state after a restart or update <!-- longclaw:item=ck_7ba2326b -->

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

<!-- longclaw:event
id: evt_252f88bd
kind: update
occurred_at: 2026-12-02T12:56:41.891Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_f8d000d9.added
    to: Terminal host process that outlives the app; app reattaches on launch
  - field: checklist.ck_20e4ad1c.added
    to: Record agent session ids per terminal and resume them when the shell is lost
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c30a0c0f
kind: update
occurred_at: 2026-12-02T13:03:41.438Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_dcf4a97c.added
    to: Quit and Stop All Terminals command in the UI
  - field: checklist.ck_89be20d4.added
    to: Terminals survive an app update; old hosts do not pile up
  - field: checklist.ck_7ba2326b.added
    to: Restore the previous screen and state after a restart or update
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->
