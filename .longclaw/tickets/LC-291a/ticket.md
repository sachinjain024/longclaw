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
updated_at: 2026-12-03T11:20:17.117Z
---

Phase 2 adds terminals to the app. Today the only trace of them is the disabled `New terminal` row in the ⌘K palette (LC-20, LC-120). The prototype's reserved terminal region was dropped from v0 (LC-74). This ticket is the parent for the whole feature. It records every decision taken so far (settled in a grilling session on 2026-12-02), and its checklist is the build order: numbered slices, each small enough to review, each merging to `main` behind the `terminals` flag. A UX prototype with its copy deck comes before any UI code, as `AGENTS.md` requires, and the spec (`docs/specs/LC-291a-terminals.md`) follows its review.

**Prototype:** `docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html`. Open it in a browser. It has 12 scenes, a copy deck and a Feedback scene that turns review notes into one Markdown block for this ticket.

## Delivery

- **One ticket, sliced in the checklist.** No sub-tickets. Each slice lands on `main` in its own PR.
- **Behind a build-time `terminals` flag:** a Vite define on the frontend and an optional Cargo feature on the Rust side. Release builds compile the feature out entirely, including the terminal host binary. `npm run dev` turns it on. Shipping is flipping the defaults and deleting the flag.
- **The new sidebar is behind the flag too.** If terminals never ship, nothing about the sidebar changes for users. Release builds keep today's sidebar (Starred included) until launch, so both sidebars live in the code until then.
- **Nothing is announced until the last slice.** The no-oversell rule (`website-content-brief.md` §6) holds until then.

## Sidebar: a Slack-style rail plus project options

- **Two columns:** `| project rail | project options |`.
- **The rail is the project list:**
  - Every project is a square initial tile, coloured from that project's own theme (`ProjectReference.theme`).
  - It is one flat list in the registry's stored `order`. The **Starred concept is removed**: no Star/Unstar, and the `starred` field is ignored.
  - Drag to reorder. ⌘1–9 counts positions in the rail, as today.
  - The active project gets an edge bar and a filled tile.
  - Each tile has the project's right-click menu and keeps the ⚠ Unreachable state.
  - The name appears in a tooltip and an `aria-label`, and the rail uses roving focus.
  - A **+** tile at the bottom opens _Create project_ / _Open folder…_, replacing the footer pair. The create form opens in the options column.
  - Custom project icons and colours are a separate follow-up ticket.
  - Rail badge: the **count of a project's agents that need you**, on every tile including the current project's. Nothing else badges the rail.
- **The project options column** has the identity header as today (name, gear, path, disk line), then **Board**, then **Terminals**.

## Tabs

- **Board and the project's terminals behave as tabs**, in sidebar order: Board first, then terminals.
- **No tab bar.** The sidebar is the tab list, and the main area shows one tab at a time.
- **Moving between tabs:**
  - **⌃Tab / ⌃⇧Tab** and **⌘⇧] / ⌘⇧[** cycle the tabs, wrapping round.
  - **⌘K** lists the current project's tabs in a _Tabs_ group, searchable by name.
- **Switching loses nothing:**
  - Board keeps its filter, scroll and open ticket.
  - Each terminal keeps its focused pane and scroll.
  - Each project remembers its last tab.
- **Board is permanent** and cannot be closed.
- **The ticket panel docks beside a terminal and never covers one.** The terminal gives up the width and its PTY is resized to the columns left. Below a 60-column floor the window holds only the sidebar and the terminal, so the ticket chip is hidden; a panel docked when the window narrows past the floor closes. Opening the ticket from Board or ⌘K changes the tab, and the terminal keeps running, one click away in the sidebar.
- **A terminal tab's one-row header** shows:
  - its name, which you can double-click to rename;
  - the ticket chip (`LC-291a`, which opens the panel) on a ticket terminal;
  - its status mark only, with the words as its tooltip and its screen-reader text; an exited or stopped shell keeps its words, because they say what Return does;
  - Split Vertically, Split Horizontally and Close on the right.

  `probe:header` covers it.

## Terminals

- **Creating one:**
  - **⌘T** opens a new terminal in the current project and selects it.
  - A **+ on the Terminals heading**, the same shape as a board column's +, opens one too (settled in review of scene K, variant A; a _New terminal_ row at the end of the list was the alternative).
  - **The terminal header carries Split Vertically, Split Horizontally and Close as icon buttons** (scene K, variant A), so splitting is visible to someone who has never used iTerm2. The menus and ⌘D, ⌘⇧D and ⌘W do the same.
  - The palette's **New terminal** row is enabled.
  - A terminal opens in the **project root**, the folder holding `.longclaw/`.
- **Starting one from a ticket:**
  - **One menu:** the ticket panel's **Terminal** button, a card's right-click menu and a list row's open the same menu. _New Terminal_ comes first, then a rule, then the ticket's open terminals by name with their marks. With a ticket open, the palette lists _New Terminal for KEY_ and the same terminals.
  - **_New Terminal_ always opens a new plain shell** in the project root, with `LONGCLAW_TICKET` and `LONGCLAW_PROJECT_ROOT` set. The first is named `KEY · title`; later ones take the next free number (`KEY · title 2`, `3`, …) and can be renamed like any other. Rows, the header and the menu keep the number clear of the ellipsis.
  - **LongClaw never starts an agent.** You type `claude`, `codex` or anything else yourself. There is no _Start agent_ and no per-project agent command.
  - **Picking an open terminal switches to it.** Either way, on a window wide enough the ticket panel docks to its right: sidebar, terminal, ticket.
  - **A ticket's terminals are its open ones.** An exited terminal counts until it is closed.
- **The board shows no terminals** (settled in review of scene L). A card or list row carries no terminal glyph, count or mark. Terminals are the local machine's state, and the board is the project's: once a project can be shared by a team, a count on a card would be true for one person and wrong for everyone else. A ticket's terminals are reached from its **Terminal** menu, its right-click menu and the sidebar.
- **The card's lower rows, rebuilt to make room** (settled in review of scene L):
  - **Row 1, status:** in this order, the **type as an icon** in the type's own label colour (a bug, a star for a feature, a check for a task, a wrench for a chore, an arrow for an improvement, a page for docs, and a diamond for any type a project names itself; its name is the tooltip and is read out as `Type: {name}`), the **points** as `3pt` (a t-shirt size or a duration as written), the checklist fraction with a **pie** filled to its share in place of the 44px meter (12px, exact rather than stepped, in the acknowledgement colour as the meter was; a **finished checklist has no pie**, and `31/31` stands alone). Later status marks are added here, left to right. Every mark in the row has a fixed width, so nothing shortens: the fullest (a project's own type, 13pt, 12/31) fits the row's 224px.
  - **Row 2, labels:** the labels alone, up to three, each shortening with an ellipsis rather than wrapping (`LabelChip` wraps its name so it can).
  - Then the acknowledged line an agent's write adds, under its rule: two minutes (`ACKNOWLEDGEMENT_WINDOW_MS`), or until the ticket is opened.
  - **A row is drawn only when it has something in it.** A card with labels but no type, points or checklist puts its labels where row 1 would be. A card with neither keeps today's empty 20px row. So a card is 24px taller than today only when it has both a status and labels.
  - **The height stays arithmetic, and simpler.** The properties row is gone, so `--lc-size-board-card-properties` and its acknowledged pair go with it: a card is 108px, plus 24px when it has both a status and labels, plus 28px while acknowledged. `cardStrides` decides it from the ticket's data (properties, checklist, labels), never by measuring, and `card-height-guard` learns the new rows. A card with properties and no labels is now today's plain height.
  - Measured in the prototype's scene L on every card kind, with three-label and long-label worst cases. The terminal count measured there before it was dropped is recorded in the scene's notes.
- **Naming:**
  - **Automatic name:** cwd and command (`longclaw · npm run dev`), following the shell's title.
  - **Rename:** double-click the row, _Rename_ in its menu, or Enter on the focused row. It is an inline field: Enter saves, Esc cancels, and an empty name restores the automatic one. A user-given name sticks.
- **The sidebar list:**
  - Drag to reorder. New terminals go to the bottom.
  - The list is one Tab stop with arrow-key rows. ⇧F10 or the context-menu key opens the menu.
- **The row's right-click menu:** _Rename_, _Split Vertically ⌘D_, _Split Horizontally ⌘⇧D_, _Open Ticket KEY_ (ticket terminals only), _Restart Shell_ (exited only), a separator, then _Close Terminal ⌘W_.
- **Splits follow iTerm2:**
  - **⌘D** splits vertically (side-by-side panes) and **⌘⇧D** splits horizontally (stacked panes).
  - Splits are panes inside one terminal: one sidebar row, one tab stop.
  - **⌘⌥ + arrow keys** move between panes.
- **The pane's right-click menu:** _Copy_, _Paste_, _Select All_, _Clear terminal_, a separator, then _Split Vertically_, _Split Horizontally_, _Close Pane_.
- **Clearing:** ⌘K stays the palette, so clearing is _Clear terminal_ in the palette (listed at the root while a terminal is focused) and in the pane menu. `⌃L` works as usual.
- **A terminal row leads with what is running:** the running agent's mark (Claude Code, Codex, Grok, …), and the terminal glyph otherwise. The agent is known from the foreground process's name against a list of known agents, so an agent without hooks still gets its mark. The same mark leads the terminal header and the palette's Tabs row.
- **Statuses after the name**, always also in words in the tooltip and `aria-label`:
  - **Agent needs you:** a filled bell, in the human accent, and the whole row outlined and washed in that accent so it is found by eye down the list.
  - **Agent done:** a green check in a ring, outlined rather than filled, until the next prompt.
  - **Agent running:** a dotted circle. It turns while the agent works, and stays still for an agent without hooks.
  - **Command running:** no mark. The row is the terminal glyph and the name.
  - **Idle shell:** nothing.
  - **Exited:** the row dims and shows `exited N`. Enter restarts the shell.
  - macOS notifications and a Dock badge are a separate follow-up ticket. There is no "unread output" state.

## Keyboard

- **When a terminal pane has focus, every key goes to the shell except this fixed list:**
  - ⌘K, ⌘T, ⌘W, ⌘D, ⌘⇧D, ⌘1–9;
  - ⌘⇧[ / ⌘⇧], ⌃Tab / ⌃⇧Tab;
  - ⌘Q, ⌘⌥Q, ⌘C / ⌘V / ⌘A;
  - ⌘+ / ⌘− / ⌘0;
  - ⌘⌥ + arrow keys, ⌘F (search scrollback).
- **Every Ctrl+letter goes to the shell.** The Ctrl-as-⌘ rule in `keyContext.ts` is off inside a terminal.
- **Esc goes to the shell** and never closes or clears app UI from inside a terminal.
- **Option+key types the macOS character.** An "Option sends Esc+" setting can come later.
- **⌘W:**
  - It closes the focused pane, and closing the last pane closes the terminal.
  - If nothing is running, it closes at once. Otherwise a warning says, in one generic sentence whatever it is (an agent, a command, a background job, or a pane's process), _A process is still running here. Closing stops it._ and offers _Close_ or _Cancel_ (settled in review of scene E).
  - On Board it does nothing (beep).
- **Window and quit:**
  - _Close Window_ loses its ⌘W shortcut and gets none. The menu item and the red button stay, and both quit the app.
  - **⌘Q quits without a warning.** Terminals keep running.
  - **Quit and Stop All Terminals (⌘⌥Q)** stops the host and every shell, after a warning listing everything still running.

## Surviving restarts, updates and crashes

- **Restart:** the shells keep running (`npm run dev` carries on). The app reattaches and reopens **exactly where you left off**: project, tab, focused terminal, split layout and sizes, repainted scrollback, sidebar.
- **App update:** the same. Shells survive and the updated app reattaches.
- **Logout and shutdown:** the host and its shells may die, and must never hold up a logout or a volume unmount. On the next launch:
  - terminals with a live agent record resume it automatically (`claude --resume <id>` / `codex resume <id>` in the saved cwd, sending the agent nothing);
  - the rest come back as fresh shells in their saved place.
- **The host crashes while the app is open:** launchd restarts the host (`KeepAlive` → `SuccessfulExit: false`, throttled). Each terminal that lost its shell shows _This terminal's shell stopped unexpectedly._ and offers _Resume <agent>_ (not automatic after a crash) or _Restart shell_. Scrollback up to the last snapshot is kept. The crash is logged locally with _Show log_, and nothing is uploaded.

## Projects that move or go away

- **Removing a project:**
  - Still from the project's Settings only (**Remove from app**); the rail has no menu for it (settled in review of scene I).
  - The dialog's body changes for every removal: _Project files and tickets live in the directory. You can open the project anytime later._ With terminals it adds _The following active terminals will get closed:_ and lists them.
  - Confirming stops its shells and deletes its terminal state and resume records.
  - Files are never touched.
- **An unreachable project:**
  - Live shells keep running and stay visible.
  - New terminals are disabled: _Locate the project's folder to open a terminal_.
  - After _Locate…_, existing shells stay where they are and new ones use the new root.
  - **A shell that ends while the project is unreachable is dead** (settled in review of scene I). It never restarts somewhere else and does not wait for the folder. Its banner reads _This shell has ended, and its project's folder can't be found._ with _Close Terminal_, and its header drops _Press Return to start a new one_. The same holds after a logout or reboot.

## Shell and environment

- **The shell:** the account's login shell from the user database (`getpwuid`, not `$SHELL`), started as a **login shell** (`-l`) so the user's profile builds `PATH`.
- **Environment:**
  - `TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM=LongClaw`, `TERM_PROGRAM_VERSION`;
  - `LANG` from the macOS locale, falling back to `en_US.UTF-8`;
  - `LONGCLAW_PROJECT_ROOT`, `LONGCLAW_TICKET` (ticket terminals), `LONGCLAW_TERMINAL_ID`, `LONGCLAW_TERMINAL_SOCKET`.
- **`longclaw` on `PATH`:** the bundle's `longclaw` folder is **appended** to `PATH`, so an installed copy still wins.
- **No injection into shell rc files:**
  - cwd comes from `proc_pidinfo` of the foreground process;
  - the title comes from the title escape sequence;
  - prompt marks are a later, opt-in shell integration.

## Architecture

### Rendering, in the app

- **xterm.js** (`@xterm/xterm`) with the WebGL renderer, plus the fit, search, Unicode 11 and web-links add-ons. It is bundled, so the CSP stays as it is.
- **Data path:** the Rust side connects to the host's socket and streams each pane to the webview over a Tauri `Channel`. The webview never opens a socket.
- **Palettes and font:** a 16-colour terminal palette per theme × appearance, as **tokens**, covered by `npm run matrix`. The font is `--lc-font-mono`.
- **Scrollback:** 10,000 lines per pane in the app.
- **Links:** they need ⌘-click and go through the same open allow-list as attachments (LC-206).

### The terminal host: one per user, small and stable

- **What it is:** a Rust binary, `longclaw-terminal-host`, in this Cargo workspace behind the `terminals` feature.
- **What it does:**
  - spawns login shells;
  - holds their PTYs (`portable-pty`, or `openpty` + `posix_spawn`);
  - keeps a **screen model per pane** (`alacritty_terminal`);
  - reports what is running;
  - stores agent resume records.

  Terminal UI, layout and names stay in the app.

- **Repaint by snapshot, not raw replay:** on reattach the host sends the current screen (alternate screen included), cursor and modes, plus the last N lines of scrollback, then the live stream. Raw replay would draw garbage when the saved bytes start after a switch to the alternate screen. Snapshots are also what a handover carries and what is saved to disk.
- **It answers the terminal's own queries** (e.g. primary device attributes) while no app is attached, so a TUI starting in a background terminal does not hang.
- **Launched as a per-user LaunchAgent** through `SMAppService.agent` (macOS 13+). launchd owns it: it is not the app's child, it dies at logout, and _Quit and Stop All Terminals_ unregisters it.
- **Exactly one host per user:**
  - It holds a `flock`ed lock file and one well-known Unix socket in a `0700` directory under Application Support, and checks the peer uid on every connection.
  - **Claiming the socket:** bind a private name, exclusive `link` into place, and on `EEXIST` prove the incumbent dead by connecting. Re-check the entry, then `rename` into place in one syscall.
  - Never unlink-then-link. Never remove a name you did not create. Never delete the endpoint on shutdown.
- **"Can't tell" is never "dead."** Only a refused or missing connection proves death. A timeout or `EPERM` proves nothing. An unreachable host whose lock is held means _reconnecting_, never _resume_.

### Updates: hand the PTYs over

- **A frozen handshake:** `hello` reports `protocolVersion` and `handoff`, and never changes shape.
- **If the protocol matches,** the updated app attaches. This is the common case, because the host rarely changes.
- **If the host is older:**
  1. The app starts the new host in _receive_ mode.
  2. The old host sends each PTY master fd (`SCM_RIGHTS`), followed by length-prefixed JSON (snapshot, shell pid and its start time, records), then a zero-fd end marker.
  3. The receiver acknowledges every session.
  4. The old host releases the lock and exits, and the new host claims the socket.

  Shells never notice.

- **Adopted shells:** reparented to launchd, tracked with `kqueue` `EVFILT_PROC`/`NOTE_EXIT` plus EOF on the master. Exit status is not needed.
- **Verify a process's start time before signalling it,** so a recycled PID is never killed.
- **If the handoff fails,** keep the old host and the shells, and say _Terminals are running on an older version; restart them to update_. Never kill a shell to finish an update. Hosts cannot pile up, because there is only ever one.

### Agent session ids

- **The hook command:** `<absolute path>/longclaw terminal agent-event --agent claude|codex|grok|gemini|antigravity`.
  - It reads the hook JSON on stdin (`session_id`, `cwd`, `source`, `hook_event_name`) and `LONGCLAW_TERMINAL_ID` / `LONGCLAW_TERMINAL_SOCKET` from the environment, and writes one message to the **host's** Unix socket.
  - Outside a LongClaw terminal it exits 0 silently.
- **The host stores it, not the app,** because agents start and stop while the app is closed. Records are written to disk atomically, so they survive a logout or reboot.
- **Events:**
  - `SessionStart` (any source) records the session.
  - `SessionEnd` retires it.
  - `UserPromptSubmit` → _working_; `Stop` → _done_ (Codex: its turn-complete `notify`); `Notification` → _needs you_.
- **Resume** is decided only by the host reporting the PTY gone with a live record. The resume sends the agent nothing.
- **No loopback HTTP anywhere.** Only Unix sockets, so `audit:network` stays clean.

### State, per machine

- **Nothing goes in `.longclaw/`.**
- **A `TerminalStore`** in Application Support, keyed by project id: names, order, layout and sizes, ticket links, last tab per project.
- **The host's own folder:** snapshots, resume records and logs. Only the host writes it.

## Agent integration (automatic)

Settled in review of scene G: LongClaw does not ask.

- **One adapter per agent:** the file, the key the hook goes under, and how the agent's events map to _working_, _done_, _needs you_ and a session id. The install, the launch check, repair and the Settings switch are shared.

  | Agent | Command | File | Reports | Resumed after a reboot |
  | --- | --- | --- | --- | --- |
  | Claude Code | `claude` | `~/.claude/settings.json` | working, done, needs you, session | yes (`claude --resume <id>`) |
  | Codex | `codex` | `~/.codex/hooks.json` | working, done, needs you, session | yes (`codex resume <id>`) |
  | Grok | `grok` | `~/.grok/hooks/longclaw.json` (its own file) | working, done, needs you, session | yes, once its resume command is confirmed |
  | Gemini CLI | `gemini` | `~/.gemini/settings.json` | working, done; needs you and session once confirmed | yes, once its resume command is confirmed |
  | Antigravity | `agy` | `~/.gemini/config/hooks.json`, under its own key | working, done | no: there is no needs-you event, and `agy --continue` resumes only the most recent conversation |
  | Cursor | `cursor-agent` | none yet | only that it is running | no |

  Cursor's terminal agent gets no hook until it is confirmed to run them. Settings lists it without a switch. The host spike (2.1) checks each agent's events and resume command against its documentation before 6.2 builds its adapter.

- **The hooks go in automatically.** When LongClaw finds an agent it has an adapter for, it merges its hook into that agent's own settings file (the table below). There is no notice, no preview and no prompt.
  - It keeps everything else in the file, including other tools' hooks, and saves a backup before the first write.
  - **Checked on every launch, and while the app runs.** The hooks can change while LongClaw is closed, by hand, by another tool or by the agent's own update. So on every launch, and whenever the file changes while the app is open (a file watcher), LongClaw reads each agent's settings and repairs its own entries. It restores a hook that is missing or edited, removes duplicates, and rewrites a path that points at an old copy of the app. Each repair saves a backup first, and an entry that is already right is not rewritten.
  - **A file that is not valid JSON is never rewritten.** LongClaw leaves it alone, and Settings → Agents says so: _LongClaw can't read {file}, so it has left it alone. Once the file is fixed, LongClaw adds its hook again._ The next check after the file is fixed adds the hook.
  - **A switch turned off is never undone** by a check.
  - **While the app is closed, the hook still works:** it reports to the host, which keeps running. If the hook is broken in that time, nothing repairs it until the next launch. The events in between are lost, and the agent's status catches up on its next event. The host never edits agents' settings; only the app does.
  - The hook exits at once, silently, outside a LongClaw terminal, so it costs an agent nothing anywhere else.
  - Codex shows its own prompt to review a new hook the first time it starts after the hook is added. LongClaw cannot skip it, and Settings says so.
- **The documentation explains it.** The terminals docs page (8.2) explains what the hook is, which file it goes in, and what it powers: notifications, the terminal's status (needs you, working, done) and resuming agents after a logout or reboot. It also covers how to turn it off.
- **Settings → Agents is where to turn it off.** It is app-wide, with one switch per installed agent, on by default: _Resume after a restart and show when it needs you._ Turning a switch off removes only LongClaw's lines, identified by the absolute `longclaw` path, and LongClaw does not add them back.
- **Without the hooks** (switched off):
  - Agents come back as a shell after a restart or reboot; LongClaw never picks a session id.
  - Statuses show only that the agent is running.

  Settings says so.

## Testing

- **Host unit tests,** run by `test:rust` with the feature on in `verify`:
  - the endpoint claim, including "can't tell is alive";
  - handover framing and its end marker;

## Checklist

- [ ] 0.1 UX prototype with copy deck (lc-build-prototype), the complete flow: rail, tabs, terminal header, menus, ⌘W and Quit and Stop dialogs, agent notice; host spike (slice 2) runs alongside <!-- longclaw:item=ck_877a1053 -->
- [ ] 0.2 Spec at docs/specs/LC-291a-terminals.md, written after the prototype review: decisions, review changes, spike results, settled copy deck; recorded with ticket reference <!-- longclaw:item=ck_02955e0f -->
- [ ] 0.3 terminals build flag: Vite define + optional Cargo feature, off in release, on in npm run dev <!-- longclaw:item=ck_9c293f08 -->
- [ ] 1.1 Sidebar: project rail with theme-coloured initial tiles, flat list, drag to reorder, ⌘1–9, menu, ⚠, tooltip, roving focus (flagged) <!-- longclaw:item=ck_f1f96e69 -->
- [ ] 1.2 Sidebar: + tile replaces footer pair; create form opens in the options column; Starred removed (flagged) <!-- longclaw:item=ck_1b07f2d3 -->
- [ ] 1.3 Sidebar: options column with identity header, Board and an empty Terminals section; a11y:audit rows <!-- longclaw:item=ck_265f0c1f -->
- [ ] 2.1 Host spike: longclaw-terminal-host crate, one PTY, alacritty_terminal screen model, snapshot on reattach <!-- longclaw:item=ck_8fea5f4c -->
- [ ] 2.2 Host spike: endpoint claim (link then rename), flock, peer-uid check, can't-tell-is-alive; unit tests <!-- longclaw:item=ck_09e599ce -->
- [ ] 2.3 Host spike: SCM_RIGHTS handover between two builds with start-time check; probe:terminal handover case with --self-test <!-- longclaw:item=ck_5ba6a6f4 -->
- [ ] 2.4 Host spike: SMAppService LaunchAgent with KeepAlive on crash; dies at logout <!-- longclaw:item=ck_6605cdb5 -->
- [ ] 3.1 Terminals: xterm.js (WebGL, fit, search, unicode11, web-links) over a Tauri Channel; token palettes; npm run matrix <!-- longclaw:item=ck_7b7eb668 -->
- [ ] 3.2 Terminals: ⌘T, palette New terminal, open in project root, login shell and environment, longclaw appended to PATH <!-- longclaw:item=ck_6a2863f2 -->
- [ ] 3.3 Terminals: sidebar list, automatic names, rename, reorder, row menu, pane menu, Clear terminal <!-- longclaw:item=ck_626541b6 -->
- [ ] 3.4 Terminals: tabs (⌃Tab, ⌘⇧[ ], ⌘K Tabs group), one-row terminal header, ticket panel beside a terminal; probe:header <!-- longclaw:item=ck_e48bef39 -->
- [ ] 3.5 Terminals: keyboard ownership (fixed app list, Ctrl and Esc to the shell, Option types characters) <!-- longclaw:item=ck_e1482749 -->
- [ ] 3.6 Terminals: ⌘W pane/terminal close with running warning; Board not closable; Close Window loses ⌘W; ⌘⌥Q Quit and Stop All Terminals <!-- longclaw:item=ck_00d0318c -->
- [ ] 3.7 Terminals: start from a ticket (New Terminal plus the ticket's open terminals, numbered names, docked panel); the card's status row (type icon, points, checklist pie) and labels row <!-- longclaw:item=ck_03c4e070 -->
- [ ] 3.8 Terminals: row statuses (needs you, working, running, exited) and the rail's needs-you badge <!-- longclaw:item=ck_6497018b -->
- [ ] 3.9 Terminals: removing a project stops its terminals; unreachable project keeps live shells, blocks new ones <!-- longclaw:item=ck_6d4b7394 -->
- [ ] 4.1 Restart: reattach on launch, restore project, tab, focus, splits and sizes, scrollback; TerminalStore <!-- longclaw:item=ck_1912329a -->
- [ ] 4.2 Restart: logout/reboot restores fresh shells in place; host crash banner with Resume or Restart shell and Show log <!-- longclaw:item=ck_c2b29bee -->
- [ ] 4.3 Restart: probe:terminal restart case; perf:terminal reattach of 20 terminals <!-- longclaw:item=ck_b5c96ca0 -->
- [ ] 5.1 Splits: ⌘D vertical, ⌘⇧D horizontal, row and pane menus, ⌘⌥ arrows between panes, resizable dividers <!-- longclaw:item=ck_401f4b87 -->
- [ ] 6.1 Agents: longclaw terminal agent-event; host stores resume records on disk; Unix socket only <!-- longclaw:item=ck_269e6b8f -->
- [ ] 6.2 Agents: one hook adapter per agent (Claude Code, Codex, Grok, Gemini CLI; Antigravity status only); install automatically; verify and repair on every launch and on file change (backup, no rewrite of unparseable files, path follows the app); Settings → Agents switches; clean removal <!-- longclaw:item=ck_05b350be -->
- [ ] 6.3 Agents: automatic resume after logout/reboot; probe:terminal agent-resume case <!-- longclaw:item=ck_9129f9d1 -->
- [ ] 7.1 Updates: frozen hello handshake; handover wired into the update flow; failed-handover message <!-- longclaw:item=ck_7ad8c2a6 -->
- [ ] 7.2 Updates: probe:terminal handover against the previous released host; audit:network shows no host peer <!-- longclaw:item=ck_de32316a -->
- [ ] 8.1 Launch: lift the no-terminals rule (content brief §6, README, What is not here) <!-- longclaw:item=ck_48bf65b2 -->
- [ ] 8.2 Launch: changelog entry, blog post, landing-page changes, and the terminals docs page explaining the agent hooks <!-- longclaw:item=ck_8518265c -->
- [ ] 8.3 Launch: flip the flag defaults and delete the flag; perf:terminal numbers quoted <!-- longclaw:item=ck_c199e6ab -->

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

<!-- longclaw:event
id: evt_8dee1726
kind: update
occurred_at: 2026-12-02T14:14:46.529Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_085b7127.removed
    from: Spec in docs/specs/LC-291a-terminals.md, recorded as a reference
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_52494d85
kind: update
occurred_at: 2026-12-02T14:14:46.552Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_07af54bc.removed
    from: UX prototype with copy deck (lc-build-prototype)
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_67359f3e
kind: update
occurred_at: 2026-12-02T14:14:46.572Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c64b17b6.removed
    from: "Two-column sidenav: project icon rail + project options with Board and Terminals"
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a2ab0c55
kind: update
occurred_at: 2026-12-02T14:14:46.592Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_bbc34675.removed
    from: PTY backend; terminal opens in the project root
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a8aefb81
kind: update
occurred_at: 2026-12-02T14:14:46.611Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3c4ab0e0.removed
    from: "Terminal list: create (⌘T, palette New terminal), rename, start from a ticket"
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5b280107
kind: update
occurred_at: 2026-12-02T14:14:46.631Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_16019671.removed
    from: "Split panes: ⌘D vertical, ⌘⇧D horizontal, and from the sidenav context menu"
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_87a1712b
kind: update
occurred_at: 2026-12-02T14:14:46.653Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_fcf715ec.removed
    from: Terminals survive an app restart
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_aea22080
kind: update
occurred_at: 2026-12-02T14:14:46.673Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6afc926a.removed
    from: Keyboard map, a11y:audit, probe:header and audit:network updated and run
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_15c0217d
kind: update
occurred_at: 2026-12-02T14:14:46.694Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dd242c82.removed
    from: "Lift the no-terminals copy rule: content brief §6, README, What is not here"
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c347b27a
kind: update
occurred_at: 2026-12-02T14:14:46.723Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9ea32f0a.removed
    from: Changelog entry, blog post and landing-page changes
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_11e07320
kind: update
occurred_at: 2026-12-02T14:14:46.744Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f8d000d9.removed
    from: Terminal host process that outlives the app; app reattaches on launch
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4d687d7b
kind: update
occurred_at: 2026-12-02T14:14:46.767Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_20e4ad1c.removed
    from: Record agent session ids per terminal and resume them when the shell is lost
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bdaa554b
kind: update
occurred_at: 2026-12-02T14:14:46.789Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dcf4a97c.removed
    from: Quit and Stop All Terminals command in the UI
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_306dc218
kind: update
occurred_at: 2026-12-02T14:14:46.810Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_89be20d4.removed
    from: Terminals survive an app update; old hosts do not pile up
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9f170e72
kind: update
occurred_at: 2026-12-02T14:14:46.830Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7ba2326b.removed
    from: Restore the previous screen and state after a restart or update
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9c15b376
kind: update
occurred_at: 2026-12-02T14:14:46.851Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0b8bd753.removed
    from: ⌘W closes the focused pane; warn with Close/Cancel when something is running
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9974eb1b
kind: update
occurred_at: 2026-12-02T14:14:46.871Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1f234897.removed
    from: Host upgrade by PTY handoff (SCM_RIGHTS); frozen hello handshake
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_326e249e
kind: update
occurred_at: 2026-12-02T14:14:46.891Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4e4b420c.removed
    from: Opt-in agent-resume hooks for Claude Code and Codex via longclaw terminal agent-event
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_67e17df1
kind: update
occurred_at: 2026-12-02T14:15:21.340Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_02955e0f.added
    to: 0.1 Spec at docs/specs/LC-291a-terminals.md, recorded with ticket reference
  - field: checklist.ck_877a1053.added
    to: "0.2 UX prototype with copy deck (lc-build-prototype): rail, tabs, terminal header, menus, ⌘W and Quit and Stop dialogs, agent notice"
  - field: checklist.ck_9c293f08.added
    to: "0.3 terminals build flag: Vite define + optional Cargo feature, off in release, on in npm run dev"
  - field: checklist.ck_f1f96e69.added
    to: "1.1 Sidebar: project rail with theme-coloured initial tiles, flat list, drag to reorder, ⌘1–9, menu, ⚠, tooltip, roving focus (flagged)"
  - field: checklist.ck_1b07f2d3.added
    to: "1.2 Sidebar: + tile replaces footer pair; create form opens in the options column; Starred removed (flagged)"
  - field: checklist.ck_265f0c1f.added
    to: "1.3 Sidebar: options column with identity header, Board and an empty Terminals section; a11y:audit rows"
  - field: checklist.ck_8fea5f4c.added
    to: "2.1 Host spike: longclaw-terminal-host crate, one PTY, alacritty_terminal screen model, snapshot on reattach"
  - field: checklist.ck_09e599ce.added
    to: "2.2 Host spike: endpoint claim (link then rename), flock, peer-uid check, can't-tell-is-alive; unit tests"
  - field: checklist.ck_5ba6a6f4.added
    to: "2.3 Host spike: SCM_RIGHTS handover between two builds with start-time check; probe:terminal handover case with --self-test"
  - field: checklist.ck_6605cdb5.added
    to: "2.4 Host spike: SMAppService LaunchAgent with KeepAlive on crash; dies at logout"
  - field: checklist.ck_7b7eb668.added
    to: "3.1 Terminals: xterm.js (WebGL, fit, search, unicode11, web-links) over a Tauri Channel; token palettes; npm run matrix"
  - field: checklist.ck_6a2863f2.added
    to: "3.2 Terminals: ⌘T, palette New terminal, open in project root, login shell and environment, longclaw appended to PATH"
  - field: checklist.ck_626541b6.added
    to: "3.3 Terminals: sidebar list, automatic names, rename, reorder, row menu, pane menu, Clear terminal"
  - field: checklist.ck_e48bef39.added
    to: "3.4 Terminals: tabs (⌃Tab, ⌘⇧[ ], ⌘K Tabs group), one-row terminal header, ticket panel beside a terminal; probe:header"
  - field: checklist.ck_e1482749.added
    to: "3.5 Terminals: keyboard ownership (fixed app list, Ctrl and Esc to the shell, Option types characters)"
  - field: checklist.ck_00d0318c.added
    to: "3.6 Terminals: ⌘W pane/terminal close with running warning; Board not closable; Close Window loses ⌘W; ⌘⌥Q Quit and Stop All Terminals"
  - field: checklist.ck_03c4e070.added
    to: "3.7 Terminals: start from a ticket (shell default, Start agent with --session-id, reuse live terminal); per-project agent command"
  - field: checklist.ck_6497018b.added
    to: "3.8 Terminals: row statuses (needs you, working, running, exited) and the rail's needs-you badge"
  - field: checklist.ck_6d4b7394.added
    to: "3.9 Terminals: removing a project stops its terminals; unreachable project keeps live shells, blocks new ones"
  - field: checklist.ck_1912329a.added
    to: "4.1 Restart: reattach on launch, restore project, tab, focus, splits and sizes, scrollback; TerminalStore"
  - field: checklist.ck_c2b29bee.added
    to: "4.2 Restart: logout/reboot restores fresh shells in place; host crash banner with Resume or Restart shell and Show log"
  - field: checklist.ck_b5c96ca0.added
    to: "4.3 Restart: probe:terminal restart case; perf:terminal reattach of 20 terminals"
  - field: checklist.ck_401f4b87.added
    to: "5.1 Splits: ⌘D vertical, ⌘⇧D horizontal, row and pane menus, ⌘⌥ arrows between panes, resizable dividers"
  - field: checklist.ck_269e6b8f.added
    to: "6.1 Agents: longclaw terminal agent-event; host stores resume records on disk; Unix socket only"
  - field: checklist.ck_05b350be.added
    to: "6.2 Agents: Settings → Agents switches; one-time notice; preview, merge and backup of ~/.claude and ~/.codex hooks; clean removal"
  - field: checklist.ck_9129f9d1.added
    to: "6.3 Agents: automatic resume after logout/reboot; probe:terminal agent-resume case"
  - field: checklist.ck_7ad8c2a6.added
    to: "7.1 Updates: frozen hello handshake; handover wired into the update flow; failed-handover message"
  - field: checklist.ck_de32316a.added
    to: "7.2 Updates: probe:terminal handover against the previous released host; audit:network shows no host peer"
  - field: checklist.ck_48bf65b2.added
    to: "8.1 Launch: lift the no-terminals rule (content brief §6, README, What is not here)"
  - field: checklist.ck_8518265c.added
    to: "8.2 Launch: changelog entry, blog post, landing-page changes"
  - field: checklist.ck_c199e6ab.added
    to: "8.3 Launch: flip the flag defaults and delete the flag; perf:terminal numbers quoted"
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a2f69b25
kind: update
occurred_at: 2026-12-02T15:25:23.505Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_02955e0f.moved
    from: "1"
    to: "2"
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_36907111
kind: update
occurred_at: 2026-12-02T15:25:23.530Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_877a1053.text
    from: "0.2 UX prototype with copy deck (lc-build-prototype): rail, tabs, terminal header, menus, ⌘W and Quit and Stop dialogs, agent notice"
    to: "0.1 UX prototype with copy deck (lc-build-prototype), the complete flow: rail, tabs, terminal header, menus, ⌘W and Quit and Stop dialogs, agent notice; host spike (slice 2) runs alongside"
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6acb9d46
kind: update
occurred_at: 2026-12-02T15:25:23.558Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_02955e0f.text
    from: 0.1 Spec at docs/specs/LC-291a-terminals.md, recorded with ticket reference
    to: "0.2 Spec at docs/specs/LC-291a-terminals.md, written after the prototype review: decisions, review changes, spike results, settled copy deck; recorded with ticket reference"
-->

### Claude Code updated this ticket

<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_cd1dcf0f
kind: update
occurred_at: 2026-12-02T15:37:17.637Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->

### Claude Code updated this ticket

Prototype for review: docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html — 11 scenes (in place, terminal tab, from a ticket, menus and renaming, closing and quitting, palette, agent setup, restart/crash/update, projects that move or go away, edges, open questions), a 145-row copy deck, and a Feedback scene. Walked in light and dark at 1180 and 760; 176 renders with no console errors and nothing overflowing its frame.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_35f12239
kind: update
occurred_at: 2026-12-02T16:02:41.296Z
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
id: evt_5a87928d
kind: update
occurred_at: 2026-12-03T04:58:34.049Z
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
id: evt_1f1c25de
kind: update
occurred_at: 2026-12-03T05:16:23.620Z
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
id: evt_7432c556
kind: update
occurred_at: 2026-12-03T05:31:40.684Z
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
id: evt_7ac40f40
kind: update
occurred_at: 2026-12-03T05:36:50.723Z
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
id: evt_46e21feb
kind: update
occurred_at: 2026-12-03T05:39:54.639Z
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
id: evt_2e741adf
kind: update
occurred_at: 2026-12-03T06:04:39.308Z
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
id: evt_96eb47c4
kind: update
occurred_at: 2026-12-03T06:04:39.332Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_03c4e070.text
    from: "3.7 Terminals: start from a ticket (shell default, Start agent with --session-id, reuse live terminal); per-project agent command"
    to: "3.7 Terminals: start from a ticket (New Terminal plus the ticket's open terminals, numbered names, docked panel); a card's terminal count and mark"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ea22c103
kind: update
occurred_at: 2026-12-03T06:18:11.887Z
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
id: evt_a475465c
kind: update
occurred_at: 2026-12-03T06:18:19.423Z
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
id: evt_294b62f8
kind: update
occurred_at: 2026-12-03T06:34:56.764Z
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
id: evt_4c3239bf
kind: update
occurred_at: 2026-12-03T06:57:19.266Z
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
id: evt_8784a553
kind: update
occurred_at: 2026-12-03T06:57:19.314Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_03c4e070.text
    from: "3.7 Terminals: start from a ticket (New Terminal plus the ticket's open terminals, numbered names, docked panel); a card's terminal count and mark"
    to: "3.7 Terminals: start from a ticket (New Terminal plus the ticket's open terminals, numbered names, docked panel); the card's status row (checklist pie, terminal count) and labels row"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c9704e7e
kind: update
occurred_at: 2026-12-03T07:44:53.059Z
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
id: evt_026654c4
kind: update
occurred_at: 2026-12-03T07:58:25.066Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Review of scene L: the status row reads type icon, points as 3pt, checklist, terminals; a finished checklist has no pie.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_047616d3
kind: comment
occurred_at: 2026-12-03T08:01:35.912Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Prototype review: scene L (Every card) approved — status row of type icon, points as 3pt, checklist (no pie when finished), terminals; labels on their own row.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_93295d0e
kind: update
occurred_at: 2026-12-03T08:04:30.571Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_03c4e070.text
    from: "3.7 Terminals: start from a ticket (New Terminal plus the ticket's open terminals, numbered names, docked panel); the card's status row (checklist pie, terminal count) and labels row"
    to: "3.7 Terminals: start from a ticket (New Terminal plus the ticket's open terminals, numbered names, docked panel); the card's status row (type icon, points, checklist pie) and labels row"
-->
### Claude Code updated this ticket

Review of scene L: the board shows no terminals. Terminal state is local to one machine, and a team project's board could not show it truthfully. Scene L stays approved with this change.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_eba20673
kind: comment
occurred_at: 2026-12-03T08:55:24.912Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Prototype review: scene A (In place) approved — the two-column sidebar with the project rail, Board and terminals as tabs, and every terminal status.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b699c4c7
kind: comment
occurred_at: 2026-12-03T09:04:25.639Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Prototype review: scene B (The terminal tab) approved — the docked ticket panel, agent icons, the needs-you bell and row highlight, the done check, and rail counts.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_16fbd719
kind: comment
occurred_at: 2026-12-03T09:04:56.115Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Prototype review: scene C (From a ticket) approved — the Terminal menu (New Terminal, then the ticket's open terminals), numbered names, and the docked three-pane view.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6e6177ac
kind: comment
occurred_at: 2026-12-03T10:24:15.717Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Copy: rename happens in place, and no action label ends in an ellipsis. Recorded in docs/design/copy-guidelines.md; the deck's Create Project, Open Folder, Set Up and Restart Terminals lose their dots.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_64d79132
kind: update
occurred_at: 2026-12-03T10:36:18.488Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Prototype review: scene D (Menus and renaming) approved. Scene E: the close warning is one generic sentence for every case, 'A process is still running here. Closing stops it.' No em dash in interface copy; automatic names use a middle dot. Both recorded in docs/design/copy-guidelines.md; LC-294y brings the shipped app in line.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f06c3313
kind: comment
occurred_at: 2026-12-03T10:44:21.009Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Prototype review: scene E (Closing and quitting) approved. The Quit and Stop note reads 'Use ⌘Q to only quit the app. The processes keep running and will be here when you open the app again.'
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0f4dd909
kind: comment
occurred_at: 2026-12-03T10:44:54.354Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Prototype review: scene F (The palette) approved.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7ab78d62
kind: update
occurred_at: 2026-12-03T11:03:00.321Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_05b350be.text
    from: "6.2 Agents: Settings → Agents switches; one-time notice; preview, merge and backup of ~/.claude and ~/.codex hooks; clean removal"
    to: "6.2 Agents: install the Claude Code and Codex hooks automatically (merge, backup, repair, path follows the app); Settings → Agents switches to turn them off; clean removal"
-->
### Claude Code updated this ticket

Review of scene G: the agent hooks install automatically, with no notice and no preview. The docs explain them; Settings → Agents turns them off.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b9f0678b
kind: update
occurred_at: 2026-12-03T11:03:00.352Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_8518265c.text
    from: "8.2 Launch: changelog entry, blog post, landing-page changes"
    to: "8.2 Launch: changelog entry, blog post, landing-page changes, and the terminals docs page explaining the agent hooks"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bf4aa7b4
kind: update
occurred_at: 2026-12-03T11:06:56.217Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_05b350be.text
    from: "6.2 Agents: install the Claude Code and Codex hooks automatically (merge, backup, repair, path follows the app); Settings → Agents switches to turn them off; clean removal"
    to: "6.2 Agents: install the Claude Code and Codex hooks automatically; verify and repair them on every launch and on file change (backup, no rewrite of unparseable files, path follows the app); Settings → Agents switches to turn them off; clean removal"
-->
### Claude Code updated this ticket

Scene G: the hooks are verified and repaired on every launch and whenever an agent's settings file changes while the app is open. A file that is not valid JSON is never rewritten.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a65d11d8
kind: update
occurred_at: 2026-12-03T11:07:03.764Z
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
id: evt_e745189a
kind: update
occurred_at: 2026-12-03T11:10:58.179Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_05b350be.text
    from: "6.2 Agents: install the Claude Code and Codex hooks automatically; verify and repair them on every launch and on file change (backup, no rewrite of unparseable files, path follows the app); Settings → Agents switches to turn them off; clean removal"
    to: "6.2 Agents: one hook adapter per agent (Claude Code, Codex, Grok, Gemini CLI; Antigravity status only); install automatically; verify and repair on every launch and on file change (backup, no rewrite of unparseable files, path follows the app); Settings → Agents switches; clean removal"
-->
### Claude Code updated this ticket

Prototype review: scene G (Agents) approved, with hooks for Claude Code, Codex, Grok and Gemini CLI, Antigravity for status only, and Cursor unhooked until confirmed. Scene J (Edges) approved.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ea21595b
kind: update
occurred_at: 2026-12-03T11:12:05.647Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Review of scene I: a shell that ends while its project is unreachable is a dead shell, closed with Close Terminal, not one waiting for Locate.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9d217fe4
kind: update
occurred_at: 2026-12-03T11:17:51.391Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Prototype review: scene I (Projects that move or go away) approved. Removing a project stays in Settings; its dialog reads 'Project files and tickets live in the directory. You can open the project anytime later.' and, with terminals, 'The following active terminals will get closed:'.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_65c044d3
kind: comment
occurred_at: 2026-12-03T11:18:28.986Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Prototype review: scene H (Restart, crash, update) approved.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f880e57d
kind: update
occurred_at: 2026-12-03T11:20:17.117Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Prototype review: scene K (Open questions) approved with variant A for both: the + on the Terminals heading, and split and close as icon buttons in the terminal header. All 12 scenes are approved.
<!-- /longclaw:event -->
