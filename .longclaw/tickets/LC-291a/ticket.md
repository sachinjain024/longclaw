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
updated_at: 2026-12-02T13:10:07.758Z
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
- **Closing a terminal (⌘W):** ⌘W closes the focused pane, and closing a terminal's last pane closes the terminal. If nothing is running in it, it closes at once. If a command or an agent is running, a warning names what is running and offers _Close_ or _Cancel_. _Quit and Stop All Terminals_ uses the same rule across every terminal and lists everything still running.
- **Working directory:** a terminal opens in the project root, the directory that holds `.longclaw/`.
- **Palette:** the ⌘K `New terminal` row (LC-20) is enabled and works.
- **New terminal shortcut:** ⌘T. It is unbound in the app and in `keyboard-focus-map.md` today, and it is what terminal apps use for a new terminal.
- **Copy ships with the feature:** the PR that ships terminals also lifts the "no terminals" rule (`website-content-brief.md` §6, the README, release notes' _What is not here_), and adds the changelog entry, a blog post and the landing-page changes.

## Design (recommended 2026-12-02)

### One terminal host, small and stable

- **The host:** a small Rust process (`longclaw-terminal-host`, built in this Cargo workspace) holds every PTY. It does only what has to outlive the app: spawn login shells, hold their PTYs, keep a ring buffer of raw output per terminal (a few MB) so the app can repaint, report what is running, and store agent resume records. Terminal emulation, layout, names and UI state stay in the app. A small host changes rarely, which makes the update path rare as well.
- **Launch:** register it as a per-user LaunchAgent through `SMAppService.agent` (macOS 13+). launchd then owns it: it is not the app's child, it dies at logout (decided above), and _Quit and Stop All Terminals_ unregisters it.
- **Exactly one host per user:** it takes a `flock`ed lock file and a single well-known Unix socket in a `0700` directory under Application Support, and checks the peer uid on every connection. Two hosts can never run together, which is the precondition for the next two rules.

### Surviving an app update: hand the PTYs over

- **The handshake is frozen:** a `hello` that reports `protocolVersion` and `handoff` never changes shape, whatever else the protocol does.
- **If the protocol matches,** the updated app attaches to the running host. This is the common case, because the host rarely changes.
- **If the host is older,** the app starts the new host in _receive_ mode. The old host sends each PTY master fd (`SCM_RIGHTS` over the socket) along with its ring buffer, the shell pid and the terminal's records, then releases the lock and exits. The new host takes the lock and the socket. Shells never notice, because their PTY never closes, so `npm run dev` keeps running.
- **Shells the new host did not start:** they are reparented to launchd. The new host tracks them with `kqueue` `EVFILT_PROC`/`NOTE_EXIT` and EOF on the master. Their exit status is lost, which nothing needs.
- **If the handoff fails,** keep the old host and the shells, show _Terminals are running on an older version; restart them to update_, and never kill a shell to finish an update. Old hosts cannot pile up, because there is only ever one.
- **This is also why an agent can never be resumed twice:** resume is decided only by the one host saying that the terminal's PTY is gone. An unreachable host whose lock is still held means _reconnecting_, not _resume_.

### Agent session ids: from the agent's own hooks to the host, never over the network

- **The hook command is the `longclaw` CLI itself:** `longclaw terminal agent-event --agent claude|codex`. It reads the hook's JSON on stdin (`session_id`, `cwd`, `source`, `hook_event_name`), reads `LONGCLAW_TERMINAL_ID` and `LONGCLAW_TERMINAL_SOCKET` from the environment the host gave the shell, and writes one message to the host's Unix socket. Outside a LongClaw terminal those variables are absent and it exits 0 silently, so the hook is harmless in any other terminal.
- **Why the host, not the app, receives it:** the agent may start or stop while the app is closed. The host writes resume records to disk atomically, so they survive the host dying at logout or a reboot. Those are the cases where a resume is needed.
- **Events:**
  - `SessionStart` (any `source`) records or replaces the terminal's session.
  - `SessionEnd` retires it, so only a live session is resumed.
  - A terminal whose PTY died with a live record reopens as `claude --resume <id>` / `codex resume <id>` in the saved cwd. The resume sends the agent nothing.
- **Installation is opt-in, like installing the CLI (LC-249a, LC-285r):**
  - _Resume agents after a restart_ in Settings writes the hook into `~/.claude/settings.json` and `~/.codex/hooks.json`, says what it wrote, and removes it when turned off.
  - Codex asks the user to review new hooks once (_Hooks need review_), and the copy has to say so.
  - Never install silently into a user's agent config.
- **No hook needed when LongClaw launches the agent:** starting an agent from a ticket can pass `claude --session-id <uuid>` with an id LongClaw chose, so its resume record exists before the agent writes a byte.
- **The network audit stays clean:** no loopback HTTP listener anywhere, only Unix sockets.

### What counts as "running" (for ⌘W and Quit and Stop All Terminals)

- **The host decides, from the PTY:** the shell is idle when `tcgetpgrp(master)` is the shell's own process group **and** the shell has no other processes in its session. That covers background jobs (`npm run dev &`), which closing would also kill.
- **The warning names the thing:** an agent with a live resume record is named as the agent (_Claude Code is running_), and anything else by its process name (_npm run dev_).

## Open questions for the spec

- **Where app-side state lives:** terminal names, layout, pane sizes, ticket links and the last screen go in app state (Application Support), not `.longclaw/`, because shells are per-machine. Decide whether a ticket's linked terminal is shown on the ticket.
- **⌘W everywhere else:** in Tauri's default macOS menu, ⌘W is _Close Window_ today. Terminals take it over while a terminal has focus. Decide whether it keeps closing the window on the Board, and what closing the window means once terminals outlive it.
- The ring buffer's size, and whether a repaint that starts mid-escape-sequence needs a reset before replay.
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
- [ ] ⌘W closes the focused pane; warn with Close/Cancel when something is running <!-- longclaw:item=ck_0b8bd753 -->
- [ ] Host upgrade by PTY handoff (SCM_RIGHTS); frozen hello handshake <!-- longclaw:item=ck_1f234897 -->
- [ ] Opt-in agent-resume hooks for Claude Code and Codex via longclaw terminal agent-event <!-- longclaw:item=ck_4e4b420c -->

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

<!-- longclaw:event
id: evt_f25fa3e7
kind: update
occurred_at: 2026-12-02T13:10:07.758Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_0b8bd753.added
    to: ⌘W closes the focused pane; warn with Close/Cancel when something is running
  - field: checklist.ck_1f234897.added
    to: Host upgrade by PTY handoff (SCM_RIGHTS); frozen hello handshake
  - field: checklist.ck_4e4b420c.added
    to: Opt-in agent-resume hooks for Claude Code and Codex via longclaw terminal agent-event
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->
