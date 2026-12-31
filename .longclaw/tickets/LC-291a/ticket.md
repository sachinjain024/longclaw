---
format: longclaw.ticket/v1
id: 432720d7-357b-4c66-af1b-f4416fb81718
key: LC-291a
title: "Terminals: Slack-style two-column sidenav with Board and Terminals, rename, start from a ticket, and split panes"
status: done
priority: urgent
labels:
  - ready-for-agent
created_at: 2026-12-02T11:56:36.982Z
updated_at: 2026-12-31T09:21:10.505Z
---

Phase 2 adds terminals to the app. Today the only trace of them is the disabled `New terminal` row in the ⌘K palette (LC-20, LC-120). The prototype's reserved terminal region was dropped from v0 (LC-74). This ticket is the parent for the whole feature. It records every decision taken so far (settled in a grilling session on 2026-12-02), and its checklist is the build order: numbered slices, each small enough to review, each merging to `main` behind the `terminals` flag. A UX prototype with its copy deck comes before any UI code, as `AGENTS.md` requires, and the spec (`docs/specs/LC-291a-terminals.md`) follows its review.

**Prototype:** `docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html`, deleted by 8.4 once every slice had landed; it is in the history at `7511358`. It had 12 scenes, a copy deck and a Feedback scene that turns review notes into one Markdown block for this ticket.

## Delivery

- **One ticket, sliced in the checklist.** No sub-tickets. Each slice lands on `main` in its own PR.
- **Behind a build-time `terminals` flag:** a Vite define on the frontend and an optional Cargo feature on the Rust side. Release builds compile the feature out entirely, including the terminal host binary. `npm run dev` turns it on. Shipping is flipping the defaults and deleting the flag.
- **The new sidebar is behind the flag too.** If terminals never ship, nothing about the sidebar changes for users. Release builds keep today's sidebar (Starred included) until launch, so both sidebars live in the code until then.
- **Launched in 8.3.** The two bullets above are how terminals were delivered and no longer describe the code: the flag and the old sidebar are deleted, and every build has terminals. The host ships in the bundle as `Contents/MacOS/longclaw-host`, signed with the app, and is installed as `longclaw-terminal-host`.
- **Nothing is announced until the last slice.** The no-oversell rule (`website-content-brief.md` §6) holds until then.

## Sidebar: a Slack-style rail plus project options

- **Two columns:** `| project rail | project options |`.
- **The rail is the project list:**
  - Every project is a square initial tile, coloured from that project's own theme (`ProjectReference.theme`).
  - It is one flat list in the registry's stored `order`. The **Starred concept is removed**: no Star/Unstar, and the `starred` field is ignored.
  - Drag to reorder. ⌘1–9 counts positions in the rail, as today.
  - The active project gets an edge bar and a filled tile.
  - **A tile has no right-click menu** (settled in review of the spec, PR #113). Today's project-row menu goes: Star with Starred, and _Rename_ and _Remove from app_ to the project's Settings (its Name field and its danger zone). A tile keeps the ⚠ Unreachable state.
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
- **The ticket panel docks beside a terminal and never covers one.** The terminal gives up the width and its PTY is resized to the columns left. Below a 60-column floor the window holds only the sidebar and the terminal, so the ticket chip is hidden; a panel docked when the window narrows past the floor closes. Opening the ticket from Board or ⌘K changes the tab, and the terminal keeps running, one click away in the sidebar. One ticket has one panel: opening it in one place closes it in the other. `Esc` never closes the docked panel, because it belongs to the shell; ⌘L does.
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
  - **Automatic name:** cwd and command (`longclaw · npm run dev`), following the shell's title while the program that set it is still in the foreground (settled in 3.3): vim's title goes when vim exits, and a prompt's title gives way to the job it starts. When the host cannot tell who set a title (a terminal handed over from an older host), the title stays. A title the host reads late, after the job has started, counts as the job's, so the shell's title stays until the job ends or another title is set (LC-338e).
  - **Rename:** double-click the row, _Rename_ in its menu, or Enter on the focused row. It is an inline field: Enter saves, Esc cancels, and an empty name restores the automatic one. Leaving the field saves, and focus stays where it went. A user-given name sticks.
- **The sidebar list:**
  - Drag, or ⌥↑ / ⌥↓ on a focused row, to reorder, as the rail does. New terminals go to the bottom.
  - The list is one Tab stop with arrow-key rows. ⇧F10 or the context-menu key opens the menu.
- **The row's right-click menu:** _Rename_, _Split Vertically ⌘D_, _Split Horizontally ⌘⇧D_, _Open Ticket KEY_ (ticket terminals only), _Restart Shell_ (exited only), a separator, then _Close Terminal ⌘W_.
- **Splits follow iTerm2:**
  - **⌘D** splits vertically (side-by-side panes) and **⌘⇧D** splits horizontally (stacked panes).
  - Splits are panes inside one terminal: one sidebar row, one tab stop.
  - **⌘⌥ + arrow keys** move between panes.
- **The pane's right-click menu:** _Copy_, _Paste_, _Select All_, _Clear terminal_, a separator, then _Split Vertically_, _Split Horizontally_, _Close Pane_.
- **Clearing:** ⌘K stays the palette, so clearing is _Clear terminal_ in the palette (listed at the root while a terminal is the open tab) and in the pane menu. `⌃L` works as usual.
- **A terminal row leads with what is running:** the running agent's mark (Claude Code, Codex, Grok, …), and the terminal glyph otherwise. The agent is known from the foreground process's name against a list of known agents, so an agent without hooks still gets its mark. The same mark leads the terminal header and the palette's Tabs row.
- **Statuses after the name**, always also in words in the tooltip and `aria-label`:
  - **Agent needs you:** a filled bell, in the human accent, and the whole row outlined and washed in that accent so it is found by eye down the list.
  - **Agent done:** a green check in a ring, outlined rather than filled, until the next prompt.
  - **Agent running:** a dotted circle. It turns while the agent works, and stays still for an agent without hooks.
  - **Command running:** no mark. The row is the terminal glyph and the name.
  - **Idle shell:** nothing.
  - **Exited:** the row dims and shows `exited N`, or plain `exited` when there is no code to give (a signal ended the shell, or it was handed over between hosts). Return in its pane starts a new shell in its place, as does _Restart Shell_ in its row menu (settled in 3.8).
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
- **⌘F opens the scrollback search** over the pane's top right (built in 3.5). Typing finds as it goes, Return and ⇧Return step through the matches, and Esc in its field closes it and gives focus back to the shell. It floats rather than taking a row, so opening it never resizes the PTY.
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
  - Still from the project's Settings only (**Remove from app**); the rail has no right-click menu at all (settled in review of scene I and of the spec).
  - The dialog's body changes for every removal: _Project files and tickets live in the directory. You can open the project anytime later._ With terminals it adds _The following active terminals will get closed:_ and lists them.
  - Confirming stops its shells and deletes its terminal state and resume records.
  - Files are never touched.
- **An unreachable project:**
  - Live shells keep running and stay visible.
  - New terminals are disabled: _Locate the project's folder to open a terminal_.
  - After _Locate…_, existing shells stay where they are and new ones use the new root.
  - **A shell that ends while the project is unreachable is dead** (settled in review of scene I). It never restarts somewhere else and does not wait for the folder. Its banner reads _This shell has ended, and its project's folder can't be found._ with _Close Pane_ while the terminal is split (closing that pane alone, so its live siblings stay; settled in review of 5.1) and _Close Terminal_ otherwise, and its header drops _Press Return to start a new one_. The same holds after a logout or reboot.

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
- **Launched as a per-user LaunchAgent** in the `gui/<uid>` domain, loaded with `launchctl bootstrap` from a plist the app writes (not `SMAppService`, which ties approval to the code signature of an ad-hoc-signed app; 2.4). launchd owns it: it is not the app's child, it dies at logout, it restarts after a crash but not after a clean exit, and _Quit and Stop All Terminals_ boots it out. It runs a copy of the host under a content-hash folder, so an update never moves the binary from under it.
- **Exactly one host per user:**
  - It holds a `flock`ed lock file and one well-known Unix socket in a `0700` directory (`longclaw-terminals` in the user's own temporary folder, short enough for a socket path), and checks the peer uid on every connection.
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
- **If the handoff fails,** keep the old host and the shells, and say so once (`life.handover` in the copy deck). Never kill a shell to finish an update. The app does not use the old host's terminals: they keep running unseen until _Restart Terminals_ (decided in 7.1). Hosts cannot pile up, because there is only ever one.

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
  | Grok | `grok` | `~/.grok/hooks/longclaw.json` (its own file) | working, done, needs you, session | yes, with `grok --resume <id>` |
  | Gemini CLI | `gemini` | `~/.gemini/settings.json` | working, done, needs you, session | yes, with `gemini --resume <id>`, in the session's project folder |
  | Antigravity | `agy` | `~/.gemini/config/hooks.json`, under its own key | working, done | no: there is no needs-you event, and `agy --continue` resumes only the most recent conversation |
  | Cursor | `cursor-agent` | none yet | only that it is running | no |

  Confirmed against each agent's documentation in the host spike (2.1). Grok's hook payload is camelCase (`sessionId`, `hookEventName`) where the others are snake_case, so each adapter maps field names as well as event names; Gemini CLI's needs-you is `Notification` with `notification_type` `ToolPermission`. Open for 6.2: whether Grok also runs the user-level Claude Code hooks. Details and sources are in the spec, under _Agents_.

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
  - the start-time check before signalling;
  - the "running" rule;
  - the snapshot round trip (vim, alternate screen).
- **`probe:terminal`,** run locally, with each run quoted in the PR:
  - restart reattach (same PID, the counter kept going, the screen matches);
  - handover between two host builds (shell survives, one host, the old one exited);
  - agent resume via a fake agent (never while the original is alive);
  - the ⌘W rule (idle, foreground job, background job);
  - `--self-test` closes each PTY before sending and must see the shell lost.
- **Existing gates extended:**
  - `a11y:audit` rows for the rail, tabs, terminal list, menus and the ⌘W dialog;
  - `npm run matrix` for the palettes;
  - **`perf:terminal`** for throughput and reattaching 20 terminals;
  - `audit:network`: the host adds no peer.

## Copy

The PR that ships terminals lifts the "no terminals" rule (`website-content-brief.md` §6, the README, release notes' _What is not here_). The same slice adds the changelog entry, a blog post and the landing-page changes. Every string goes through the prototype's copy deck first, and the settled deck is written into this ticket.

## Review decisions

The prototype review ran on PR #113 and settled on 2026-12-03 with all twelve scenes approved. One line per scene:

- **A · In place.** The two-column sidebar: a rail of theme-coloured project tiles, then the project column with Board and Terminals as tabs. Every terminal status is drawn in place, as proposed.
- **B · The terminal tab.**
  - The ticket panel docks beside a terminal at 340px and never overlays it. Below the 60-column floor (the 760px window) the ticket chip is hidden; opening the ticket from Board or ⌘K changes the tab, and the terminal keeps running.
  - The running agent's mark leads the row, the header and the palette entry, with the terminal glyph as the fallback.
  - Marks: needs you is a filled bell, and the row is outlined and washed in the human accent. Done is a green check in a ring. A working agent is a dotted circle that turns. A shell command has no mark.
  - The header shows no status words; the mark carries them as its tooltip and screen-reader text. Rail tiles count the agents that need you, the current project's tile included.
- **C · From a ticket.** The ticket's **Terminal** button opens one menu: _New Terminal_, a rule, then the ticket's open terminals. The card menu and ⌘K follow the same shape. LongClaw never starts an agent. New terminals are named `KEY · title`, then `KEY · title 2`, `3`. Opening either kind gives the three-pane view.
- **D · Menus and renaming.** The row menu is Rename, the two splits, Open Ticket (on ticket terminals), Restart Shell (on exited terminals), a rule and Close Terminal. It has no agent-specific rows. Rename is inline, and no action label ends in an ellipsis (`docs/design/copy-guidelines.md`).
- **E · Closing and quitting.** One generic close warning for every case: _A process is still running here. Closing stops it._ The Quit and Stop note reads _Use ⌘Q to only quit the app. The processes keep running and will be here when you open the app again._
- **F · The palette.** Approved as proposed.
- **G · Agents.**
  - The hooks install automatically, with no notice and no preview. They are verified and repaired on every launch and whenever an agent's settings file changes, and the documentation explains them.
  - Settings → Agents is only where to turn a hook off.
  - There is one adapter per agent: Claude Code, Codex, Grok and Gemini CLI. Antigravity gets status only, and Cursor gets no hook until its support is confirmed.
- **H · Restart, crash, update.** Approved as proposed.
- **I · Projects that move or go away.**
  - A shell that ends while its project is unreachable is dead, and its banner offers _Close Pane_ in a split (that pane alone) or _Close Terminal_ otherwise, rather than waiting for Locate (the split case settled in review of 5.1).
  - Removing a project stays in Settings. The dialog reads _Project files and tickets live in the directory. You can open the project anytime later._ and, with terminals, _The following active terminals will get closed:_.
- **J · Edges.** Approved as proposed.
- **K · Open questions.** Variant A for both: the + on the Terminals heading, and split and close as icon buttons in the terminal header.
- **L · Every card.**
  - The board shows no terminals, because terminal state is local to one machine and a team project's board could not show it truthfully.
  - The card's status row reads type icon, points as `3pt`, then the checklist fraction with a pie. A finished checklist has no pie.
  - Labels have their own row, and the agent line follows.

## Copy deck

The settled deck from the prototype's `COPY.rows`, 143 strings, plus the pane menu's three toasts added in 3.3, the scrollback search's nine strings added in 3.5 (approved 2026-12-16) and one refusal added in 3.7 (approved 2026-12-16), two status rows added in 3.8 (approved 2026-12-16) and two rows added in 3.9 (approved 2026-12-16) and one toast added in 4.1 (`life.store.failed`, approved 2026-12-17), and in 4.2 a changed `life.reboot.shell` and one new error, `life.crash.log.nohome` (approved 2026-12-17, the error as changed in that review), and one button added in 5.1's review (`gone.close.pane`, approved 2026-12-17), and in 6.3 a changed `life.reboot.agent` (approved 2026-12-17), and in 7.1 a changed `life.handover.action` and three new rows for its warning, `life.handover.title`, `.body` and `.confirm` (approved 2026-12-17), and one aria-label added in 10.7 (`settings.agents.switch.aria.status`, approved 2026-12-17), and in 10.11 one toast, `life.crash.resume.failed` (approved 2026-12-18): 168 rows in all, including the existing neighbours kept for tone. `{name}`-style holes are filled at run time. Rules: `docs/design/copy-guidelines.md`.

| id | kind | where | text | status |
| --- | --- | --- | --- | --- |
| `rail.aria` | aria-label | The rail's nav landmark | Projects | existing |
| `rail.tile.aria` | aria-label | A project tile | {name}, ⌘{n} | new |
| `rail.tile.aria.needs` | aria-label | A project tile whose agents need you | {name}, ⌘{n}, {count} waiting for you | new |
| `rail.tile.title` | title | A project tile's tooltip | {name} | new |
| `rail.tile.unreachable` | aria-label | An unreachable project's tile (it shows ⚠) | {name}, unreachable | changed |
| `rail.add.aria` | aria-label | The + tile at the foot of the rail | Add a project | new |
| `rail.add.create` | menu row | + tile menu | Create Project | moved |
| `rail.add.open` | menu row | + tile menu | Open Folder | moved |
| `column.settings` | aria-label | Gear beside the project name | Project settings | existing |
| `column.nav.aria` | aria-label | The project column's nav landmark (Board and Terminals) | {name} | new |
| `nav.board` | tab row | Project column, first row | Board | new |
| `nav.terminals` | section heading | Project column, above the terminal rows | Terminals | new |
| `nav.terminals.add` | aria-label | + beside the Terminals heading | New terminal | new |
| `nav.terminals.add.title` | title | + beside the Terminals heading | New Terminal ⌘T | new |
| `nav.terminals.newrow` | tab row | Variant B: the last row of the Terminals list | New terminal | new |
| `nav.terminals.empty` | empty state | Terminals section with none open | No terminals yet. | new |
| `nav.terminals.empty.button` | button | Under the empty state | New Terminal | new |
| `status.needs` | status | Row tooltip, header mark tooltip, aria | {agent} needs your input | new |
| `status.working` | status | Row tooltip, header mark tooltip, aria | {agent} is working | new |
| `status.done` | status | Row tooltip, header mark tooltip, aria | {agent} is done | new |
| `status.running` | status | Row tooltip, header mark tooltip, aria | {command} is running | new |
| `status.idle` | status | Read out only: the header mark's hidden text | Idle | new |
| `status.exited` | status | Row, right edge | exited {code} | new |
| `status.exited.dead` | status | Terminal header, aria: a shell that ended in a project that can't be found | The shell exited with code {code}. | new |
| `status.exited.dead.nocode` | status | Terminal header, aria: a dead shell with no code to give (added in 3.9, approved 2026-12-16) | The shell exited. | new |
| `status.exited.long` | status | Terminal header, aria | The shell exited with code {code}. Press Return to start a new one. | new |
| `status.exited.nocode` | status | Row, right edge, when there is no code to give: a signal ended the shell, or it was handed over (added in 3.8, approved 2026-12-16) | exited | new |
| `status.exited.long.nocode` | status | Terminal header, aria, when there is no code to give (added in 3.8, approved 2026-12-16) | The shell exited. Press Return to start a new one. | new |
| `status.stopped` | status | Row, right edge, after the terminal host crashed | stopped | new |
| `status.stopped.long` | status | Terminal header, aria, after a host crash; since 4.2 Return restarts a stopped shell; these words, which do not say so, were approved as written 2026-12-17 | The shell stopped unexpectedly | new |
| `term.row.aria` | aria-label | A terminal row | {name}, {status} | new |
| `live.needs` | live region | Polite announcement when an agent stops for input | {name}: {agent} needs your input | new |
| `live.exited` | live region | Polite announcement when a shell exits | {name}: the shell exited with code {code} | new |
| `term.name.auto` | name pattern | A terminal's automatic name; the folder names it only when there is no command (changed in 19.3, approved 2026-12-18) | {command} | new |
| `term.name.ticket` | name pattern | A terminal started from a ticket | {key} · {title} | new |
| `term.name.ticket.n` | name pattern | A ticket's second and later terminals | {key} · {title} {n} | new |
| `term.header.name.title` | title | The terminal's name in its header | Double-click to rename | new |
| `term.header.ticket.aria` | aria-label | The ticket chip in a ticket terminal's header | Open ticket {key} | new |
| `term.header.splitv` | aria-label | Header action | Split vertically | new |
| `term.header.splitv.title` | title | Header action | Split Vertically ⌘D | new |
| `term.header.splith` | aria-label | Header action | Split horizontally | new |
| `term.header.splith.title` | title | Header action | Split Horizontally ⇧⌘D | new |
| `term.header.close` | aria-label | Header action | Close terminal | new |
| `term.header.close.title` | title | Header action, a split terminal | Close Terminal | new |
| `term.header.close.title.single` | title | Header action, a terminal with one pane | Close Terminal ⌘W | new |
| `term.pane.aria` | aria-label | Each pane of a split terminal | {name}, pane {n} of {total} | new |
| `term.pane.aria.single` | aria-label | An unsplit terminal's only pane | {name} | new |
| `term.find.field` | placeholder | Scrollback search, over the pane's top right on ⌘F | Find | new |
| `term.find.aria` | aria-label | The scrollback search's field | Find in {name} | new |
| `term.find.none` | note (live region) | Beside the field when the scrollback has no match | No matches | new |
| `term.find.previous` | aria-label | Scrollback search button | Previous match | new |
| `term.find.previous.title` | title | Scrollback search button | Previous Match ⇧↵ | new |
| `term.find.next` | aria-label | Scrollback search button | Next match | new |
| `term.find.next.title` | title | Scrollback search button | Next Match ↵ | new |
| `term.find.close` | aria-label | Scrollback search button | Close find | new |
| `term.find.close.title` | title | Scrollback search button | Close Find Esc | new |
| `menu.row.aria` | aria-label | A terminal row's context menu | {name} actions | new |
| `menu.row.rename` | menu row | Terminal row menu | Rename | new |
| `menu.row.splitv` | menu row | Terminal row menu, pane menu | Split Vertically | new |
| `menu.hint.splitv` | menu hint | Beside Split Vertically | ⌘D | new |
| `menu.row.splith` | menu row | Terminal row menu, pane menu | Split Horizontally | new |
| `menu.hint.splith` | menu hint | Beside Split Horizontally | ⇧⌘D | new |
| `menu.row.ticket` | menu row | Terminal row menu, ticket terminals only | Open Ticket {key} | new |
| `menu.row.restart` | menu row | Terminal row menu, exited terminals only | Restart Shell | new |
| `menu.row.close` | menu row | Terminal row menu | Close Terminal | new |
| `menu.hint.close` | menu hint | Beside Close Pane; beside Close Terminal only when it has one pane | ⌘W | new |
| `menu.pane.aria` | aria-label | Right-click inside a pane | Terminal pane actions | new |
| `menu.pane.copy` | menu row | Pane menu | Copy | new |
| `menu.hint.copy` | menu hint | Beside Copy | ⌘C | new |
| `menu.pane.paste` | menu row | Pane menu | Paste | new |
| `menu.hint.paste` | menu hint | Beside Paste | ⌘V | new |
| `menu.pane.selectall` | menu row | Pane menu | Select All | new |
| `menu.hint.selectall` | menu hint | Beside Select All | ⌘A | new |
| `menu.pane.clear` | menu row | Pane menu; palette when a terminal is the open tab | Clear Terminal | new |
| `menu.pane.copy.done` | toast | After the pane menu's Copy | Copied | new |
| `menu.pane.copy.failed` | toast | When the pane menu's Copy is refused | Could not copy the selection | new |
| `menu.pane.paste.failed` | toast | When the pane menu's Paste is refused | Could not paste | new |
| `menu.pane.close` | menu row | Pane menu | Close Pane | new |
| `rename.aria` | aria-label | Inline rename field on a row or in the header | Terminal name | new |
| `rename.placeholder` | placeholder | Inline rename field, when emptied | {auto} | new |
| `ticket.term.button` | button | Ticket panel header, before its other actions | Terminal | new |
| `ticket.term.button.aria` | aria-label | Ticket panel header | Terminal for {key} | new |
| `ticket.term.menu.new` | menu row | Ticket's Terminal menu and a card's menu, always first | New Terminal | new |
| `ticket.term.new` | palette row | Palette root, while a ticket is open | New Terminal for {key} | new |
| `ticket.term.attached.aria` | aria-label | An open terminal listed in a ticket's menu | {name}, {status} | new |
| `card.type.aria` | aria-label | A card's type icon; its name is also the tooltip | Type: {name} | new |
| `card.estimate.points` | card value | A card's estimate, on a points system | {n}pt | changed |
| `ticket.term.footnote` | menu hint | Foot of the ticket's Terminal menu | Opens in {root} | new |
| `ticket.term.refused` | refusal | Error toast if a terminal is asked for with something that is not a ticket key; no control in the app can send one (added in 3.7, approved 2026-12-16) | A terminal can only be started for a ticket key. | new |
| `card.menu.aria` | aria-label | Right-click on a board card or list row | {key} actions | new |
| `ticket.panel.close` | aria-label | Ticket panel close | Close ticket | existing |
| `palette.aria` | aria-label | The palette dialog | Command palette | existing |
| `palette.placeholder` | placeholder | Palette input | Type a command… | existing |
| `palette.group.tabs` | group caption | Palette root, the current project's tabs | Tabs | new |
| `palette.group.commands` | group caption | Palette root, under the tabs | Commands | new |
| `palette.newterm` | palette row | Palette root | New Terminal | changed |
| `palette.newterm.tag` | palette tag | Beside New Terminal | ⌘T | new |
| `palette.clear` | palette row | Palette root, while a terminal is focused | Clear Terminal | new |
| `palette.create` | palette row | Palette root | Create ticket | existing |
| `palette.goto` | palette row | Palette root | Go to project… | existing |
| `palette.group.ticket` | group caption | Palette root, while a ticket is open | {key} | new |
| `palette.tab.terminal` | palette tag | Beside a terminal in the Tabs group | terminal | new |
| `close.title` | dialog title | ⌘W on a terminal with something running | Close “{name}”? | new |
| `close.title.pane` | dialog title | ⌘W on one pane of a split | Close this pane? | new |
| `close.body` | dialog body | Close warning: a terminal or a pane with anything running in it | A process is still running here. Closing stops it. | new |
| `close.confirm` | button | Close warning | Close | new |
| `close.confirm.pane` | button | Close warning for a pane | Close Pane | new |
| `close.cancel` | button | Every dialog here | Cancel | existing |
| `quitstop.title` | dialog title | ⌥⌘Q with anything running | Quit and stop all terminals? | new |
| `quitstop.body` | dialog body | Quit and Stop warning | These are still running, and quitting this way stops them: | new |
| `quitstop.note` | note | Under the list | Use ⌘Q to only quit the app. The processes keep running and will be here when you open the app again. | new |
| `quitstop.confirm` | button | Quit and Stop warning | Quit and Stop | new |
| `quitstop.more` | note | Last line of a long list | and {count} more | new |
| `menu.app.quit` | menu row | App menu (native) | Quit LongClaw | existing |
| `menu.app.quitstop` | menu row | App menu (native), under Quit | Quit and Stop All Terminals | new |
| `menu.file.newterm` | menu row | File menu (native) | New Terminal | new |
| `menu.file.closewindow` | menu row | File / Window menu (native) | Close Window | changed |
| `settings.agents.nav` | nav row | Settings navigation | Agents | new |
| `settings.agents.title` | heading | Settings → Agents | Agents | new |
| `settings.agents.intro` | note | Under the heading | LongClaw adds a small hook to each agent's own settings, so it knows which session runs in which terminal and when an agent needs you. Nothing leaves your Mac. | new |
| `settings.agents.claude` | field label | An agent row | Claude Code | new |
| `settings.agents.codex` | field label | An agent row | Codex | new |
| `settings.agents.grok` | field label | An agent row | Grok | new |
| `settings.agents.gemini` | field label | An agent row | Gemini CLI | new |
| `settings.agents.antigravity` | field label | An agent row | Antigravity | new |
| `settings.agents.cursor` | field label | An agent row, with no switch | Cursor | new |
| `settings.agents.does` | note | Under each agent's name | Resume after a restart and show when it needs you. | new |
| `settings.agents.does.status` | note | Under an agent that reports its status but cannot be resumed (Antigravity) | Shows when it is working and when it is done. LongClaw can't resume it after a restart yet. | new |
| `settings.agents.nohook` | note | Under an agent LongClaw cannot hook (Cursor) | LongClaw can't add a hook to it yet. Its terminal shows that it is running. | new |
| `settings.agents.file` | note | Under each agent's name | Its hook is in {file}. | changed |
| `settings.agents.codex.review` | note | Codex row, when on | Codex asks you to review LongClaw's hook the first time it starts after the hook is added. | new |
| `settings.agents.unreadable` | note | An agent whose settings file is not valid JSON | LongClaw can't read {file}, so it has left it alone. Once the file is fixed, LongClaw adds its hook again. | new |
| `settings.agents.missing` | note | An agent that is not installed | Not installed. | new |
| `settings.agents.switch.aria` | aria-label | Each switch | Resume {agent} and show its status | new |
| `settings.agents.switch.aria.status` | aria-label | The switch of an agent that reports its status but cannot be resumed (Antigravity) (added in 10.7, approved 2026-12-17) | Show {agent}'s status | new |
| `settings.agents.without` | note | Foot of the section | Without the hook, an agent comes back as a plain shell after a restart, and its terminal only shows that it is running. | new |
| `life.reconnecting` | note | Terminal pane while the app reattaches after launch, and after the host's end of a pane's stream closes until the host says whether it still holds the shell (4.2) | Reconnecting to your terminals… | new |
| `life.crash` | banner | Top of each pane whose shell died with the terminal host; also, without Show Log, a terminal the host lost while LongClaw was closed whose new shell could not be started (4.2, approved 2026-12-17) | This terminal's shell stopped unexpectedly. | new |
| `life.crash.resume` | button | Crash banner, first, where the host holds a live record of the stopped terminal's agent (6.3) | Resume {agent} | new |
| `life.crash.resume.failed` | toast | After _Resume {agent}_ on the crash banner, when the host could no longer resume the agent (its record stopped being live between the banner showing and the press) and started a plain shell in its place (added in 10.11, approved 2026-12-18) | {agent} couldn't be resumed, so this terminal has a new shell instead. | new |
| `life.crash.restart` | button | Crash banner | Restart Shell | new |
| `life.crash.log` | button | Crash banner | Show Log | new |
| `life.crash.log.nohome` | error | Show Log, on a Mac that gives the account no home folder (added in 4.2; changed and approved 2026-12-17); a log macOS will not open says the shared `macOS would not open host.log.` | Terminals need a home directory but macOS didn't give anything. | new |
| `life.store.failed` | toast | Once a session, when the terminals' layout cannot be saved to the TerminalStore (4.1, approved 2026-12-17); the shared write-error shape, `{action} failed for {file}. {why}` | Saving your terminals' layout failed for terminals.json. {why} | new |
| `life.reboot.agent` | banner | A terminal whose shell stopped while LongClaw was closed, now a new shell with its agent resumed in it (a logout, a restart of the Mac, or the host crashing unseen); changed in 6.3, approved 2026-12-17: like `life.reboot.shell`, the app cannot tell a restart from a logout or an unseen crash | The shell here stopped while LongClaw was closed, so {agent} was resumed in a new one. | changed |
| `life.reboot.shell` | banner | A terminal whose shell stopped while LongClaw was closed (a logout, a restart of the Mac, or the host crashing unseen; also one that stopped with a crashed host and was not restarted before ⌘Q, which this note then misdescribes), now a new shell in its place; changed in 4.2, approved 2026-12-17: nothing on the Mac keeps the old output, and the app cannot tell a restart from a logout or an unseen crash | The shell here stopped while LongClaw was closed, so this is a new one. | changed |
| `life.banner.dismiss` | aria-label | Banner close | Dismiss | new |
| `life.handover` | banner | Under the project column after an update whose handover failed | Your terminals are still running on the previous version. | new |
| `life.handover.action` | button | Handover banner; changed in 7.1: asks first (`life.handover.title`), then every terminal starts again as a new shell in its place, with no note | Restart Terminals | changed |
| `life.handover.title` | dialog title | Restart Terminals' warning, which lists nothing: the app cannot ask the previous version's host what is running (added in 7.1, approved 2026-12-17) | Restart all terminals? | new |
| `life.handover.body` | dialog body | Restart Terminals' warning (added in 7.1, approved 2026-12-17) | They are still running on the previous version. Restarting stops every process in them and starts a new shell in each terminal's place. | new |
| `life.handover.confirm` | button | Restart Terminals' warning (added in 7.1, approved 2026-12-17) | Restart Terminals | new |
| `gone.newterm` | refusal | Disabled + beside Terminals, unreachable project | Locate the project's folder to open a terminal | new |
| `gone.dead` | banner | A terminal whose shell ended while its project is unreachable | This shell has ended, and its project's folder can't be found. | new |
| `gone.close` | button | Dead-shell banner, a terminal with one pane | Close Terminal | new |
| `gone.close.pane` | button | Dead-shell banner, a pane of a split terminal: closes that pane alone (added in review of 5.1, approved 2026-12-17) | Close Pane | new |
| `gone.locate` | button | Unreachable banner | Locate… | existing |
| `remove.title` | dialog title | Removing a project that has terminals | Remove “{name}” from LongClaw? | existing |
| `remove.body` | dialog body | Remove project (ConfirmDialog.tsx, RemoveProjectConfirm) | Project files and tickets live in the directory. You can open the project anytime later. | changed |
| `remove.terminals` | dialog body | Remove project, when it has terminals | The following active terminals will get closed: | new |
| `remove.terminals.more` | note | Last line of Remove project's list, past the first four (added in 3.9, approved 2026-12-16) | and {count} more | new |
| `remove.confirm` | button | Remove project | Remove from app | existing |
| `header.filter` | placeholder | Board header | Filter tickets | existing |
| `header.order` | field label | Board header | Order | existing |
| `header.order.value` | button | Board header | Priority | existing |
| `header.board` | button | Board header view switch | Board | existing |
| `header.list` | button | Board header view switch | List | existing |
| `header.new` | button | Board header | New ticket | existing |

## Checklist

- [x] 0.1 UX prototype with copy deck (lc-build-prototype): rail, tabs, terminal header, menus, ⌘W and Quit and Stop dialogs, Settings → Agents, every board card; all twelve scenes approved on PR #113 <!-- longclaw:item=ck_877a1053 -->
- [x] 0.2 Spec at docs/specs/LC-291a-terminals.md, written after the prototype review: decisions and review changes, pointing at the copy deck on this ticket; the agent facts left unconfirmed are settled by the host spike (2.1); recorded with ticket reference <!-- longclaw:item=ck_02955e0f -->
- [x] 0.3 terminals build flag: Vite define + optional Cargo feature, off in release, on in npm run dev <!-- longclaw:item=ck_9c293f08 -->
- [x] 1.1 Sidebar: project rail with theme-coloured initial tiles, flat list, drag to reorder, ⌘1–9, no right-click menu (Rename moves to Settings), ⚠, tooltip, roving focus (flagged) <!-- longclaw:item=ck_f1f96e69 -->
- [x] 1.2 Sidebar: + tile replaces footer pair; create form opens in the options column; Starred removed (flagged) <!-- longclaw:item=ck_1b07f2d3 -->
- [x] 1.3 Sidebar: options column with identity header, Board and an empty Terminals section; a11y:audit rows <!-- longclaw:item=ck_265f0c1f -->
- [x] 2.1 Host spike: longclaw-terminal-host crate, one PTY, alacritty_terminal screen model, snapshot on reattach <!-- longclaw:item=ck_8fea5f4c -->
- [x] 2.2 Host spike: endpoint claim (link then rename), flock, peer-uid check, can't-tell-is-alive; unit tests <!-- longclaw:item=ck_09e599ce -->
- [x] 2.3 Host spike: SCM_RIGHTS handover between two builds with start-time check; probe:terminal handover case with --self-test <!-- longclaw:item=ck_5ba6a6f4 -->
- [x] 2.4 Host spike: launchd LaunchAgent (launchctl bootstrap) with KeepAlive on crash; dies at logout <!-- longclaw:item=ck_6605cdb5 -->
- [x] 2.5 Host: fix the flaky claim.rs unit tests (a_dead_hosts_socket_is_replaced_and_never_left_missing, a_host_that_holds_the_lock_but_does_not_answer_is_unreachable_not_gone), which under verify's load see a dropped socket still accepting, likely a forked child holding the listener between fork and exec; reproduce, fix, and prove it with repeated runs <!-- longclaw:item=ck_2f0d99df -->
- [x] 3.1 Terminals: xterm.js (WebGL, fit, search, unicode11, web-links) over a Tauri Channel; one fixed dark palette as tokens, not themed; npm run matrix <!-- longclaw:item=ck_7b7eb668 -->
- [x] 3.2 Terminals: ⌘T, palette New terminal, the Terminals heading's + and the empty state's New Terminal (deferred from 1.3), open in project root, login shell and environment, longclaw appended to PATH <!-- longclaw:item=ck_6a2863f2 -->
- [x] 3.3 Terminals: sidebar list, automatic names, rename, reorder, row menu, pane menu, Clear terminal <!-- longclaw:item=ck_626541b6 -->
- [x] 3.4 Terminals: tabs (⌃Tab, ⌘⇧[ ], ⌘K Tabs group), one-row terminal header, ticket panel beside a terminal; probe:header <!-- longclaw:item=ck_e48bef39 -->
- [x] 3.5 Terminals: keyboard ownership (fixed app list, Ctrl and Esc to the shell, Option types characters); ⌘F finds in the scrollback (the search add-on is loaded in 3.1) <!-- longclaw:item=ck_e1482749 -->
- [x] 3.5a Terminals: copy review of the nine new term.find.* rows in the copy deck (⌘F search bar, added in 3.5) <!-- longclaw:item=ck_a47e46fc -->
- [x] 3.5b Terminals: manual check of the ⌘F field with a real Japanese IME in the built app — Return commits a candidate without stepping, Esc cancels it without closing the bar <!-- longclaw:item=ck_e4f75a5e -->
- [x] 3.6 Terminals: ⌘W pane/terminal close with running warning; Board not closable; Close Window loses ⌘W; ⌘⌥Q Quit and Stop All Terminals <!-- longclaw:item=ck_00d0318c -->
- [x] 3.6a Terminals: manual check of the native menu in a running app with the terminals flag on — ⌘W beeps on Board, Close Window has no shortcut (and with no key window), ⌥⌘Q Quit and Stop All Terminals <!-- longclaw:item=ck_d77a6222 -->
- [x] 3.7 Terminals: start from a ticket (New Terminal plus the ticket's open terminals, numbered names, docked panel); the card's status row (type icon, points, checklist pie) and labels row <!-- longclaw:item=ck_03c4e070 -->
- [x] 3.7a Terminals: re-run perf:board and perf:list with the terminals flag on at 60 Hz and quote the numbers (3.7's runs were at 30 Hz, so not comparable) <!-- longclaw:item=ck_ac936b7e -->
- [x] 3.7b Terminals: browser check of the card's type icon and points (3.7's test data had neither); ticket.term.refused copy approved 2026-12-16 <!-- longclaw:item=ck_7f42bd68 -->
- [x] 3.7c Terminals: bring perf:board back within budget with the terminals flag on — at 5,000 tickets scroll's median is 23 ms against the floor's 18 + 4, and scroll's and ArrowDown's p95 are 36–38 and 30–31 ms against 18–19 and 15 with the flag off; the list and the 600-ticket floor are unaffected, so look for work that grows with the ticket count <!-- longclaw:item=ck_791ddfe4 -->
- [x] 3.8 Terminals: row statuses for an ended shell (dims, exited N or plain exited when there is no code; Return in its pane or Restart Shell starts a new one) and a running command, and the exit code in the ticket's terminal menu (narrowed: the agent statuses and the rail's badge moved to 6.1 and 6.2) <!-- longclaw:item=ck_6497018b -->
- [x] 3.9 Terminals: removing a project stops its terminals; unreachable project keeps live shells, blocks new ones <!-- longclaw:item=ck_6d4b7394 -->
- [x] 4.1 Restart: reattach on launch, restore project, tab, focused terminal, scrollback (host snapshot); TerminalStore with each terminal's one-pane layout (narrowed: split layout and sizes moved to 5.1, as splits do not exist yet) <!-- longclaw:item=ck_1912329a -->
- [x] 4.1a Terminals: copy review of life.store.failed (the toast when the TerminalStore cannot be written, added in 4.1); needs the user's approval before the flag lifts <!-- longclaw:item=ck_29f0c6ce -->
- [x] 4.2 Restart: logout/reboot restores fresh shells in place; host crash banner with Restart Shell and Show Log (narrowed: the banner's Resume {agent} moved to 6.3, as resume records arrive with 6.1) <!-- longclaw:item=ck_c2b29bee -->
- [x] 4.2a Terminals: copy review of life.reboot.shell (changed in 4.2: no old output is kept, and a logout, an unseen crash, or a crash left stopped before ⌘Q looks the same as a restart), life.crash.log.nohome (new in 4.2), life.crash's second use, a lost shell whose new shell could not be started, and status.stopped.long, which says nothing of Return although Return restarts a stopped shell since 4.2 (the rail rule says a stopped shell's words say what Return does); needs the user's approval before the flag lifts <!-- longclaw:item=ck_fdb77d02 -->
- [x] 4.3 Restart: probe:terminal restart case; perf:terminal reattach of 20 terminals, and typing latency now that a pane sends input one command at a time (batch input if it shows; PR #125) <!-- longclaw:item=ck_b5c96ca0 -->
- [x] 4.3a Restart: attach the shown pane first and the hidden ones after its snapshot is drawn, so a relaunch with 20 terminals paints the shown one within 750 ms (alone it painted in 153 ms; beside 19 hidden panes, each parsing a 2.7 MB Channel message and its snapshot on the main thread, about 1.3 s: it tracks the pane count, not the frame rate); confirm with perf:terminal at 60 Hz, as 4.3's run was at 30 Hz in Low Power Mode <!-- longclaw:item=ck_d0b99a40 -->
- [x] 4.4 Terminals: move the terminal lifecycle out of App.tsx into a useTerminalLifecycle hook (store read and write, reattach, relaunch, lost and stopped shells, restart and close; 3.6–4.2 code, about 376 lines from 4.2 alone), with no change in behaviour, before 5.1 adds splits (deferred from PR #146's review) <!-- longclaw:item=ck_4671a73e -->
- [x] 5.1 Splits: ⌘D vertical, ⌘⇧D horizontal, row and pane menus, ⌘⌥ arrows between panes, resizable dividers; split layout, sizes and focused pane kept in the TerminalStore (a split layout kind beside 4.1's pane) and restored on launch (moved from 4.1); note a pre-5.1 build moves a store holding splits aside <!-- longclaw:item=ck_401f4b87 -->
- [x] 6.1 Agents: longclaw terminal agent-event; host stores resume records on disk; Unix socket only; the host keeps each terminal's agent status (needs you, working, done) from its events and lists it (moved from 3.8) <!-- longclaw:item=ck_269e6b8f -->
- [x] 6.2 Agents: one hook adapter per agent (Claude Code, Codex, Grok, Gemini CLI; Antigravity status only); install automatically; verify and repair on every launch and on file change (backup, no rewrite of unparseable files, path follows the app); Settings → Agents switches; clean removal; the row and header statuses needs you (filled bell, row outlined and washed in the human accent), working (turning dotted circle) and done (check in a ring), live.needs, and the rail's needs-you badge (moved from 3.8) <!-- longclaw:item=ck_05b350be -->
- [x] 6.3 Agents: automatic resume after logout/reboot; the crash banner's Resume {agent}, offered where the host holds a live record for the stopped terminal (moved from 4.2); probe:terminal agent-resume case <!-- longclaw:item=ck_9129f9d1 -->
- [x] 6.3a Terminals: copy review of life.reboot.agent (changed in 6.3 from "Your Mac restarted. {agent} was resumed where it left off.": a logout or a crash while LongClaw was closed looks the same as a restart, as with life.reboot.shell); needs the user's approval before the flag lifts <!-- longclaw:item=ck_676de3f4 -->
- [x] 7.1 Updates: frozen hello handshake; handover wired into the update flow; failed-handover message <!-- longclaw:item=ck_7ad8c2a6 -->
- [x] 7.1a Terminals: copy review of the three rows for Restart Terminals' warning (life.handover.title, life.handover.body, life.handover.confirm) and life.handover.action's changed note, added in 7.1; needs the user's approval before the flag lifts <!-- longclaw:item=ck_a75f2c23 -->
- [x] 7.2 Updates: probe:terminal handover against the previous released host; audit:network shows no host peer <!-- longclaw:item=ck_de32316a -->
- [x] 7.2a Updates: run audit:network by hand on a terminals-on bundle (npm run build:app:terminals, then audit:network --terminals), offline and then online, opening a terminal during each; quote both runs, then tick 7.2 <!-- longclaw:item=ck_c3dae733 -->
- [x] 7.2b Terminals: on a terminals-on bundle (d575e7e), Settings draws on top of the board and none of its controls take a click, so audit:network cannot drive Settings → Updates → Check now; found in both 7.2a runs; blocks the 7.2a re-run <!-- longclaw:item=ck_4af4bcd6 -->
- [x] 7.2c Terminals: on a terminals-on bundle (d575e7e), choosing Terminal in the sidebar turns the window blank, so no shell ever ran in either 7.2a run and C8 saw only an idle host; blocks the 7.2a re-run <!-- longclaw:item=ck_603f4c3f -->
- [x] 7.2d Updates: audit:network resolves the update hosts with dns.resolve4/resolve6 (network-audit.mjs:458), which can answer differently from the app's system resolver; the 7.2a online run reported the app's update check to github.com (4.186.157.192, in GitHub's published web range 4.186.157.192/28) as an external connection and failed C6 for the same reason. Resolve as the app does (dns.lookup) so a good run passes; blocks the 7.2a re-run <!-- longclaw:item=ck_700c989a -->
- [x] 8.1 Launch: lift the no-terminals rule (content brief §6, README, What is not here) <!-- longclaw:item=ck_48bf65b2 -->
- [x] 8.3 Launch: flip the flag defaults and delete the flag; perf:terminal numbers quoted <!-- longclaw:item=ck_c199e6ab -->
- [x] 8.4 Close the review, last on the PR once the spec and every slice have landed: delete docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html and move its README entry to the past prototypes, naming the last commit that holds the file <!-- longclaw:item=ck_6ac0b6f8 -->
- [x] 9.1 #149 Nit: terminalChordsAct already requires selectedTerminal, so the guard at App.tsx:1108 checks it twice, and the inline comment at :1089-1091 repeats the helper's JSDoc <!-- longclaw:item=ck_5eda6dd8 -->
- [x] 9.2 #149 Consider: before readTerminalStore answers, startShell (terminalLifecycle.ts:231) works out the floor without the stored rows, so a terminal started right after a reboot can get an id the store still names and be merged into a stored row by withStored (terminalStore.ts:376-402); gate new terminal, split and restart on storeLoaded, or include the stored ids in the floor <!-- longclaw:item=ck_db6d228c -->
- [x] 10.1 #151 Optional: agentEvent checks the terminal under the terminals lock, drops it, then takes records, so a close landing in the gap retires the record and the event writes it back for a terminal that no longer exists; ids only rise, so nothing ever removes it, and it is the shape 6.3 resumes from (record present, shell gone); hold the terminals guard while noting, or re-check the terminal under the records lock (terminal-host/src/host.rs:541) <!-- longclaw:item=ck_3603f69c -->
- [x] 10.2 #151 Optional: any fs::read error on agents.json is treated as no records yet, not only NotFound, so a file that exists but cannot be read (EACCES, EIO) is replaced by the next save and every record is lost; match on ErrorKind::NotFound and move anything else aside (or refuse to save), as the parse-failure path does (terminal-host/src/records.rs:128) <!-- longclaw:item=ck_3a7fc768 -->
- [x] 10.3 #151 Consider: Claude Code's Notification carries a notification_type (permission prompt, idle prompt, auth success, elicitation), and an idle reminder after Stop flips a finished turn back to needs you; filter by notification_type as for Gemini, or register the hook with a matcher in 6.2; and if an agent runs its SessionEnd hook when its shell is hung up at logout, the record is retired before the reboot it should survive; check on a real install before 6.3 relies on it (terminal-host/src/hook.rs:89) <!-- longclaw:item=ck_36e54308 -->
- [x] 10.4 #152 Optional: npm run dev installs hooks into the developer's real home pointing at a worktree's target/debug/longclaw (apps/desktop/src-tauri/src/terminal/hooks.rs:250 for_this_app); gate installation in debug builds behind an env opt-in, or install only from an .app bundle <!-- longclaw:item=ck_df2825c0 -->
- [x] 10.5 #152 Optional: whether Grok runs user-level Claude Code hooks is unverified, and reports_on refuses a Claude event when the foreground is node …/grok or bun … (docs/specs/LC-291a-terminals.md:594, terminal-host/src/protocol.rs reports_on); verify on a real install before the flag lifts <!-- longclaw:item=ck_e78d6ae6 -->
- [x] 10.6 #152 Consider: after a permission is approved the bell stays until Stop (apps/desktop/src-tauri/src/terminal/hooks.rs:119 event lists, terminal-host/src/hook.rs); register a tool-use event (PreToolUse/PostToolUse, Gemini BeforeTool) mapped to working <!-- longclaw:item=ck_434c4116 -->
- [x] 10.7 #152 Nit: settings.agents.switch.aria says "Resume Antigravity…" though Antigravity cannot be resumed (apps/desktop/src/AgentsPane.tsx:51); add a copy-deck .status variant for status-only agents <!-- longclaw:item=ck_c86d7c4b -->
- [x] 10.8 #152 Optional: stale status cleared only inside List, so a chained or quickly typed next command keeps the agent's last status (needs-you bell, badge); track the foreground process group per event and drop status when it changes (terminal-host/src/host.rs:500) <!-- longclaw:item=ck_752c47b4 -->
- [x] 10.9 #152 Nit: the "Two copies of the app" bullet was spliced into "The file" bullet, so the switch-off sentences sit under the wrong heading (docs/specs/LC-291a-terminals.md:640) <!-- longclaw:item=ck_d180e37b -->
- [x] 10.10 #153 Optional: a crash the app saw, then ⌘Q without choosing, resumes the agent automatically on relaunch (the stopped terminal goes through the relaunch path with resume), against the spec's "After a crash, resume is offered, not automatic" (docs/specs/LC-291a-terminals.md:549), and life.reboot.agent then says the shell stopped while LongClaw was closed; record it in the spec and 6.3a's decision, or pass resume: false on relaunch for a terminal the store already had as stopped or host-less when the app quit (apps/desktop/src/terminalLifecycle.ts:909) <!-- longclaw:item=ck_a35564d6 -->
- [x] 10.11 #153 Consider: resumePane gives no word when Resume {agent} produces a plain shell (the record stopped being live between the banner showing and the press, created.resumed absent); a note, or keeping the banner up (apps/desktop/src/terminalLifecycle.ts:815) <!-- longclaw:item=ck_9a2bc65e -->
- [x] 10.11a Terminals: copy review of life.crash.resume.failed (new in 10.11: the toast after Resume {agent} when the host could no longer resume the agent and started a plain shell); needs the user's approval before the flag lifts <!-- longclaw:item=ck_24360905 -->
- [x] 10.12 #153 Consider: resumableTerminals() is asked once, right after the list that found the shells gone, and the host offers a resume only once the old shell's pid and start time are gone (records.rs:85), so a shell still exiting from its SIGHUP at that moment is never offered a resume and nothing asks again; inferred, not reproduced (apps/desktop/src/terminalLifecycle.ts:975) <!-- longclaw:item=ck_e1a59042 -->
- [x] 10.13 #153 Nit: the resume line is typed into the PTY before the login shell has read its profile, so a profile that reads stdin (an update prompt, read) would swallow the command; worth one line in the spec's decision list (apps/desktop/src-tauri/terminal-host/src/host.rs:663) <!-- longclaw:item=ck_c9feddf9 -->
- [x] 10.14 #153 Nit: Request::Create's parameters are passed one by one through three signatures, two now needing #[allow(clippy::too_many_arguments)], and HostClient::resumable duplicates list's Request::List round trip; a struct, or one list call (apps/desktop/src-tauri/src/terminal/client.rs:152, terminal-host/src/host.rs:631, src-tauri/src/terminal/commands.rs:62) <!-- longclaw:item=ck_bef9c03a -->
- [x] 10.15 #153 Nit: the prototype's copy object still has the old life.reboot.agent, and life.reboot.shell at :933 is stale the same way since 4.2; settle both when 6.3a is reviewed (docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html:932) <!-- longclaw:item=ck_a5c8bcb1 -->
- [x] 11.1 #154 Optional: the 1 MiB MAX_INPUT cap (terminal-host/src/hook.rs:61-63, read at src/cli.rs:189) now meets tool-event payloads; an oversized one is truncated, fails to parse and is dropped, so the bell stays until Stop; fix the stale "a few hundred bytes" comment and raise the cap or read the event name from a truncated payload, with a test <!-- longclaw:item=ck_221743b0 -->
- [x] 11.2 #154 Optional: settings.agents.switch.aria.status was added to the copy deck without updating the deck's summary count or marking it not yet approved (.longclaw/tickets/LC-291a/ticket.md:318, :456); needs the user's copy approval like 4.1a/4.2a before the flag lifts <!-- longclaw:item=ck_6ff029bc -->
- [x] 11.3 #154 Consider: any PostToolUse now means working, so a parallel tool finishing while another tool's permission prompt is open clears the bell while the person still has to answer; check on a real install (terminal-host/src/hook.rs:107-108) <!-- longclaw:item=ck_329bbe89 -->
- [x] 11.4 #154 FYI: the tool-use hooks have no matcher, so every tool call in every agent session runs the hook (exits at once outside LongClaw, waits up to 1 s inside) (apps/desktop/src-tauri/src/terminal/hooks.rs:130,150,165,183) <!-- longclaw:item=ck_7c067195 -->
- [x] 11.5 From 10.3, check on a real install, for Claude Code, Codex, Gemini CLI and Grok, both directions of the SessionEnd reason=other guard: (a) when the agent's shell is hung up (log out of macOS with the agent idle, and again mid-turn), does it run its SessionEnd hook, and with which reason? A reason other than other (prompt_input_exit, exit) or none still retires the record the reboot should resume; (b) which reason do /exit, Ctrl+D, Ctrl+C twice (at the prompt, mid-turn, and from a permission dialog) and closing the terminal send? A deliberate quit that sends other keeps a record a later reboot resumes. Settle the guard on what both show before the terminals flag lifts (terminal-host/src/hook.rs, the SessionEnd arm of parse) <!-- longclaw:item=ck_16430546 -->
- [x] 12.1 #157 Optional: a request queued behind Restart Terminals can start a receiver when no older host is left: the sidebar's poll blocks in hand_over while restart_host holds the lock, then runs try_hand_over once it is released as NotTried; if the webview's post-restart list reaches launch() first, launch() boots the receiver out, the queued call abandons, sets Failed, and the life.handover notice comes back over fresh shells on this version's host; in hand_over, after taking the lock, re-check that an older host still answers hello (else return Ok and let connect re-greet), and optionally hold launching across retire() and the wait for Gone (apps/desktop/src-tauri/src/terminal/client.rs:593-600, restart_host :508-524, launchd.rs:85-90) <!-- longclaw:item=ck_26735c89 -->
- [x] 12.2 #157 Optional: the three new warning rows (life.handover.title, .body, .confirm) are in the copy deck but no scene draws the warning, so 7.1a's review reads the dialog's copy out of context; draw the confirm as a second handover state in scene H from the same COPY rows before 7.1a is reviewed (docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html:938-940) <!-- longclaw:item=ck_25106a1e -->
- [x] 12.3 #157 Consider: after Restart Terminals' confirm the notice's button unmounts and focus falls to the body; land it on the column's terminal list or the first relaunched terminal, and give keyboard-focus-map.md a line either way so A21 can assert it (apps/desktop/src/terminalLifecycle.ts:1151, ProjectColumn.tsx) <!-- longclaw:item=ck_71f8812a -->
- [x] 12.4 #158 Optional: audit:network --terminals teardown boots out the host jobs before SIGTERMing the app, so the app's client can find the socket gone and launch io.longclaw.terminal-host again in the gap, leaving it loaded after the app is killed; kill the app and wait first, then boot out the labels not loaded at start (apps/desktop/perf/network-audit.mjs:1028-1050) <!-- longclaw:item=ck_4e9e803b -->
- [x] 12.5 #158 Consider: the handover-from-baseline self-test (and handover's) passes on any finding, so a hello-check failure could keep the inversion green if the baseline stopped honouring close-before-send; assert the shell-lost or adoption check specifically (apps/desktop/src-tauri/terminal-host/tests/terminal_probe.rs:780) <!-- longclaw:item=ck_f9fca60d -->
- [x] 12.6 #158 Nit: process.argv.includes("--terminals") is repeated where the TERMINALS constant exists or could be hoisted, and the launchctl bootout try/catch is written twice and could be one helper (apps/desktop/perf/network-audit.mjs:172,208,1031-1044,1411-1421) <!-- longclaw:item=ck_f0913d69 -->
- [x] 12.7 #158 Nit: two blank lines inside existing lists, unrelated to 7.2 (docs/specs/LC-291a-terminals.md:529,600) <!-- longclaw:item=ck_45c9bc5d -->
- [x] 12.8 #160 Optional: the late re-judgement's external-only guard is untested; without it terminal-host rows would be reclassified and drop out of hostFindings, and --self-test-classify still passes; add a host row and a loopback row to the late-judgement case (network-audit.mjs:501) <!-- longclaw:item=ck_30ce6a92 -->
- [x] 12.9 #160 Consider: refreshSanctionedAddresses is fired every 500ms unawaited and dns.lookup runs on libuv's 4-thread pool, so slow DNS can queue lookups and delay the final awaited refresh; skip a refresh while one is in flight (network-audit.mjs:475, :961) <!-- longclaw:item=ck_ad69765a -->
- [x] 13.2 #165 Consider: the rewrite's lookbehind (?<=^|[;{}\s]) also accepts whitespace, so 'return o.toString=s;' or 'a = o.toString=s;' would be rewritten too and silently change value, since Object.defineProperty returns the object, and LEFTOVER would not catch it; drop \s (or allow only \n) so those fall through to the refusal; latent on an xterm upgrade, not a current bug (frozenPrototype.ts:52-58) <!-- longclaw:item=ck_06332b8c -->
- [x] 13.3 #165 Nit: { code: rewritten, map: null } tells Rollup the code did not move, but the rewrite lengthens a line of a minified one-line module, so dev source-map columns for xterm frames are off; use this.getCombinedSourcemap() or MagicString if it ever matters (frozenPrototype.ts:101) <!-- longclaw:item=ck_831db4b8 -->
- [x] 14.1 #163 Consider: the flag that lands focus after Restart Terminals clears only when every reconnecting terminal finishes or the handover fails again; a terminal whose project is gone from projects waits forever (terminalLifecycle.ts:969-972), so the flag can stay set and move focus at a later empty reconnecting set; clear it once the person moves focus after the confirm, or when the restart's own batch has started (apps/desktop/src/App.tsx:531-553) <!-- longclaw:item=ck_3332f123 -->
- [x] 14.2 #163 FYI: ⌘T, split or restart pressed before the terminal store is read now waits for it with nothing on screen; a local read that both paths end, so the delay is tiny (apps/desktop/src/terminalLifecycle.ts:303) <!-- longclaw:item=ck_f1690f0b -->
- [x] 15.1 #161 Optional: note_held holds the terminals lock while Records::note saves to disk (two sync_all fsyncs), so every Input/Resize/Attach/List in every terminal waits behind each agent status change; take the records lock under the terminals lock, release terminals, then note and save, or quote a perf:terminal typing run during agent events (terminal-host/src/host.rs:611-616) <!-- longclaw:item=ck_5c9d5120 -->
- [x] 15.2 #161 Consider: older_host_answers() treats one timed-out hello as "no older host", so a single stall makes connect return handover_failed while the state is NotTried and the webview offers Restart Terminals; skip the handover only when the socket is Gone or served by this version, else fall through to try_hand_over (src/terminal/client.rs:607, :667-680) <!-- longclaw:item=ck_d623b36b -->
- [x] 15.3 #161 Nit: create_in_place takes a public NewTerminal.cli_dir and always overwrites it, so both callers pass cli_dir: None (src/terminal/client.rs:244-251) <!-- longclaw:item=ck_7ac6a017 -->
- [x] 15.4 #161 FYI: replace() carries a resumed record onto the new terminal outside the terminals lock, so a Stop in that window can bring the record back, the same race as 10.1 on a narrower path; pre-existing (terminal-host/src/host.rs:681-684) <!-- longclaw:item=ck_91fcd1e7 -->
- [x] 16.1 #162 Optional: two code comments still call copy unapproved that this PR records as approved (apps/desktop/src/terminalClose.ts:136-138 "not yet approved (checklist 7.1a)", apps/desktop/src/TerminalBanner.tsx:13 "for review in 6.3a") <!-- longclaw:item=ck_5058b96e -->
- [x] 16.2 #162 Nit: docs/specs/LC-291a-terminals.md:590 runs to ~100 columns where the paragraph wraps at ~76 <!-- longclaw:item=ck_33e575f4 -->
- [x] 17.1 #171 FYI: two simultaneous resume requests for the same old terminal both resume the agent in two shells, only one keeping the record; pre-existing, unreachable today since the crash banner offers each record once (terminal-host/src/host.rs, Host::replace) <!-- longclaw:item=ck_54bb3f93 -->
- [x] 17.2 #171 Optional: a newer build's host whose hello stalls once is still handed over to an older build — nothing_to_hand_over checks the version only when a hello answers and falls back to probe == Gone on a stall; refuse hello.protocol_version > PROTOCOL_VERSION in handoff::receive (terminal-host/src/handoff.rs:211-217) and soften the 'never' in the doc comment (src/terminal/client.rs:696-708) <!-- longclaw:item=ck_bbeeeeff -->
- [x] 17.3 #171 Nit: the comment in hand_over ('Only a socket proven gone or served by this build says so') is stale since a newer host answering also means nothing to hand over (src/terminal/client.rs:636-638) <!-- longclaw:item=ck_9db4ad59 -->
- [x] 17.4 #171 Optional: the 14.1 landing's ignore-focus-inside-a-dialog rule is untested (replacing it with false keeps App.rail.test.tsx green) and [role="dialog"] matches every dialog, not just the restart warning; scope it to the warning and add a test that tabs to the warning's Cancel between confirm and answer (apps/desktop/src/App.tsx:556-560) <!-- longclaw:item=ck_1eb085b6 -->
- [x] 18.1 #175 Consider: audit:network --terminals teardown sleeps a fixed 3s after SIGTERM and never confirms the app exited before booting out the host labels; a future graceful-quit handler slower than 3s would bring back 12.4's race unseen; wait for the child's exit event bounded by 3s and warn when it does not come (apps/desktop/perf/network-audit.mjs:1150-1153) <!-- longclaw:item=ck_87bf6840 -->
- [x] 18.2 #175 Nit: assert_shell_lost also passes on the adoption row alone, which fails on receiver regressions unrelated to the staged close-before-send; both quoted runs failed on the shell row, so the assert could require it alone (apps/desktop/src-tauri/terminal-host/tests/terminal_probe.rs:777-782) <!-- longclaw:item=ck_0bcaf9b4 -->
- [x] 18.3 #175 FYI: the 12.8 late-judgement loopback row stays loopback with or without the external-only guard, so only the host row tests it; fine as a whole-sample fixture (apps/desktop/perf/network-audit.mjs:699-702) <!-- longclaw:item=ck_97ea763f -->
- [x] 19.1 Agents: the running agent's own mark leads the terminal row, the terminal header and the palette's Tabs row, the terminal glyph otherwise (ticket § Agent integration, spec story 52; never built: TerminalList.tsx always draws ›_). Known from the foreground process, with no hook needed, so it shows in a ticket terminal whose name is fixed. Match past an interpreter: codex and gemini run as node …/codex.js and node …/gemini.js, so the first word of argv is node (protocol.rs Agent::of_command reads only that word, so reports_on cannot name them either). One table, easy to extend, per agent: id, display name, the command names and script names that identify it, and its mark as SVG. Start with Claude Code, Codex, Grok, Gemini CLI, Antigravity (agy), Cursor (cursor-agent), OpenCode, MiniMax, DeepSeek, GitHub Copilot CLI, Amp, Aider, Qwen Code, Goose, Crush, Factory Droid and Kiro; check each command name against a real install or its docs. Modelled on Orca, which swaps the row icon for the agent's while it runs <!-- longclaw:item=ck_6b05ecc8 -->
- [x] 19.2 Agents: npm run dev installs the agent hooks by default, pointed at its own target/debug/longclaw, reversing 10.4's default; LONGCLAW_DEV_AGENT_HOOKS=0 opts out (hooks.rs hook_target, CONTRIBUTING.md, spec § Agents) <!-- longclaw:item=ck_3e3c1aa9 -->
- [x] 19.3 Terminals: the automatic name is the command alone (zsh, npm run dev), not {dir} · {command}; the folder names a terminal only when there is no command (term.name.auto, terminalNames.ts) <!-- longclaw:item=ck_9df3b679 -->
- [x] 20.1 #178 Optional: settle marks the handover Failed when an older host answers handoff: true (still handing off), so after try_hand_over's 30 s timeout Restart Terminals is offered and its retire boots out a receiver mid-adoption; require handoff: false on the Failed arm so (older, handoff: true) is Unsettled, and optionally stay Unsettled while the timed-out receiver has not ended; pre-existing on main (src/terminal/client.rs, HostClient::settle) <!-- longclaw:item=ck_3366b908 -->
- [x] 20.2 #178 Nit: a_recheck_that_meets_this_versions_host_is_a_handover drives the receiver-ended-and-abandoned path, where handed_over() is a no-op since abandon_receiver cleared receiving (launchd.rs), not the try-timed-out path the this-version arm exists for; drive the timeout path instead (src/terminal/client.rs tests) <!-- longclaw:item=ck_45f98ce1 -->
- [x] 21.1 #179 Optional: goose (pressly/goose migrations), copilot (AWS Copilot CLI) and amp (Amp editor) are also common non-agent commands, so running them shows the agent's mark; keep, narrow or drop each and record why (apps/desktop/src/agents.tsx:145,159,189) <!-- longclaw:item=ck_eb643e77 -->
- [x] 21.2 #179 Nit: the scripts field repeats commands on every row but Crush, since agentOf already matches script names against commands; keep only the extra names like run-crush (agents.tsx:33,276) <!-- longclaw:item=ck_d441caa9 -->
- [x] 21.3 #179 Nit: Rust and TS accept slightly different python interpreter names although the doc comment says they read argv the same way (protocol.rs:435, agents.tsx:249) <!-- longclaw:item=ck_4525eb06 -->
- [x] 21.4 #179 FYI: DeepSeek is left out of the agent table because dsh, its CLI, has no interactive terminal mode yet; add it once it has one <!-- longclaw:item=ck_1cb08c42 -->
- [x] 21.5 #179 FYI: only the first non-flag argument is checked, so python -W ignore -m aider or node -r dotenv/config …/codex.js fall back to the hook's agent or the terminal glyph (agents.tsx agentOf) <!-- longclaw:item=ck_44c8ec50 -->
- [x] 22.1 #183 Consider: Amp's takes tests a flag for /, . or ~ too, so amp --settings-file=~/x loses the mark; count a first word starting with - as Amp's, and note that a dot-less path (amp Makefile) keeps it (apps/desktop/src/agents.tsx:184) <!-- longclaw:item=ck_9d3c76cc -->
- [x] 22.2 #183 FYI: GOOSE is an allowlist that follows block/goose's cli.rs, so a new Goose subcommand loses the mark without a failing test; say so in the row's comment and update the list when Goose adds one (apps/desktop/src/agents.tsx:287) <!-- longclaw:item=ck_210de00b -->
- [x] 22.3 #188 Nit: of_command's doc comment links to the private is_interpreter, which cargo doc warns on (rustdoc::private_intra_doc_links); drop the link brackets (terminal-host/src/protocol.rs:357) <!-- longclaw:item=ck_2cd612a2 -->
- [x] 22.4 #189 Nit: the ticked 21.4 still says DeepSeek is out because it has no first-party CLI, which #189 showed is no longer true; reword it to the real reason, that dsh has no interactive terminal mode yet (ticket.md, item 21.4) <!-- longclaw:item=ck_145add85 -->
- [x] 22.5 #191 Nit: agentOf's doc comment calls the Rust side is_interpreter's caller in protocol.rs; name Agent::of_command, as the Rust comment names agentOf (apps/desktop/src/agents.tsx:342) <!-- longclaw:item=ck_e4889022 -->

## Ticket References

<!-- longclaw:reference
id: ref_c5092c77
path: docs/specs/LC-291a-terminals.md
added_at: 2026-12-03T11:38:50.029Z
added_by:
  type: agent
  id: claude-code
  name: Claude Code
-->
[LC-291a-terminals.md](../../../docs/specs/LC-291a-terminals.md)
<!-- /longclaw:reference -->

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

<!-- longclaw:event
id: evt_b8ae9709
kind: update
occurred_at: 2026-12-03T11:24:01.878Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Prototype review closed: Review decisions and the settled Copy deck (143 rows) are in this ticket. Also restores the Testing and Copy sections, which earlier edits in this review had cut off the end of the description.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6c2f34bb
kind: update
occurred_at: 2026-12-03T11:24:10.049Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6ac0b6f8.added
    to: "8.4 Close the review, last on the PR once the spec and every slice have landed: delete docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html and move its README entry to the past prototypes, naming the last commit that holds the file"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8aeec574
kind: update
occurred_at: 2026-12-03T11:38:50.029Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: references.ref_c5092c77.added
    to: LC-291a-terminals.md
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1cc91ac0
kind: update
occurred_at: 2026-12-03T11:38:50.281Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: product, frontend, platform, post-mvp
    to: ready-for-agent
  - field: checklist.ck_02955e0f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Spec written: docs/specs/LC-291a-terminals.md (recorded as a reference), synthesised from the ticket, the approved prototype review and the copy deck. Testing seams agreed: the host's socket protocol, the app's IPC boundary with the shared fixture, and the agent-event command plus the hook installer over fixture files.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d4dcba2e
kind: update
occurred_at: 2026-12-03T11:59:28.568Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_02955e0f.text
    from: "0.2 Spec at docs/specs/LC-291a-terminals.md, written after the prototype review: decisions, review changes, spike results, settled copy deck; recorded with ticket reference"
    to: "0.2 Spec at docs/specs/LC-291a-terminals.md, written after the prototype review: decisions and review changes, pointing at the copy deck on this ticket; the agent facts left unconfirmed are settled by the host spike (2.1); recorded with ticket reference"
-->
### Claude Code updated this ticket

Review of the spec (PR #113, e0c634a): its gaps against the ticket are filled. 0.2 no longer waits on spike results; the open agent facts are 2.1's. Scene D's decision line now names Restart Shell on exited terminals, as the copy deck and the Terminals section do.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0228e26d
kind: update
occurred_at: 2026-12-03T12:12:07.311Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Decided on the spec review's point 3: a rail tile has no right-click menu. Rename and Remove from app live in the project's Settings; Star goes with Starred.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9751f3a0
kind: update
occurred_at: 2026-12-03T12:21:57.860Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_877a1053.text
    from: "0.1 UX prototype with copy deck (lc-build-prototype), the complete flow: rail, tabs, terminal header, menus, ⌘W and Quit and Stop dialogs, agent notice; host spike (slice 2) runs alongside"
    to: "0.1 UX prototype with copy deck (lc-build-prototype): rail, tabs, terminal header, menus, ⌘W and Quit and Stop dialogs, Settings → Agents, every board card; all twelve scenes approved on PR #113"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6583140f
kind: update
occurred_at: 2026-12-03T12:21:57.890Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_877a1053.checked
    from: "false"
    to: "true"
  - field: checklist.ck_f1f96e69.text
    from: "1.1 Sidebar: project rail with theme-coloured initial tiles, flat list, drag to reorder, ⌘1–9, menu, ⚠, tooltip, roving focus (flagged)"
    to: "1.1 Sidebar: project rail with theme-coloured initial tiles, flat list, drag to reorder, ⌘1–9, no right-click menu (Rename moves to Settings), ⚠, tooltip, roving focus (flagged)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4479bb7b
kind: update
occurred_at: 2026-12-03T12:58:19.608Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9c293f08.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

0.3 done on branch lc-291a-terminals-flag: Cargo feature `terminals`, Vite define `__LONGCLAW_TERMINALS__` read through src/features.ts, both on in `npm run dev` via LONGCLAW_TERMINALS=1 and --features terminals; release:audit fails if any release path turns it on (self-test: 1 accepted, 4 rejected).
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2ea2db76
kind: comment
occurred_at: 2026-12-03T16:18:12.602Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Host spike 2.1, code half, on branch lc-291a-host-spike: `apps/desktop/src-tauri/terminal-host`, a workspace member the app reaches only through the `terminals` feature.

What it settled:
- **Wire format.** Frames are `u32 header length | JSON header | u32 payload length | payload`. Headers are typed, tagged enums (`hello`, `create`, `attach`, `detach`, `input`, `resize`, `list` in; `hello`, `created`, `snapshot`, `output`, `exit`, `terminals`, `error` out). Errors use ADR 0010's shape. Documented in `protocol.rs`.
- **PTY.** The host opens it itself (libc `openpty`), not through `alacritty_terminal::tty`, which reads `$SHELL` first and ties the shell to a `Child`. `alacritty_terminal` is the screen model only.
- **Snapshot.** Rendered from the model: main screen and scrollback, the alternate screen over it, cursor, pen, modes. It can't carry the scroll region, tab stops, saved cursor or charset, which the model keeps private; a resize on attach redraws them. It is bounded to the frame limit by halving the history.
- **Exit.** The exit follows the PTY closing. A job cannot hold the PTY past the shell, even after leaving its session: macOS revokes the terminal when the session leader exits. A test holds this.

Still open before 2.1 is ticked: the spec's agent check (each agent's hook events and resume command against its documentation), as its own documentation PR.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ae1ec745
kind: update
occurred_at: 2026-12-13T18:13:01.706Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_8fea5f4c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

2.1 complete. The code landed in #117. The agent check is done: Grok's and Gemini CLI's hook events and resume commands are confirmed against their documentation and written into the spec (Agents). Two findings for 6.2: Grok's hook payload is camelCase, so adapters map field names as well as event names; and it is unconfirmed whether Grok also runs the user-level Claude Code hooks.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e901d95b
kind: update
occurred_at: 2026-12-13T18:46:58.592Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_09e599ce.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

2.2 done on branch lc-291a-host-claim (claim.rs). The host takes an exclusive flock before it touches the socket, so a refusal proves an incumbent dead only to the lock holder. The socket is claimed by binding a private name, hard-linking it into place, proving an incumbent dead by connecting, re-checking the entry's inode, and renaming over it; the well-known name is never unlinked. The folder is made 0700, and one that is someone else's or a link is refused. Every connection is checked with getpeereid. probe() says Alive, Gone (refused or missing, and the lock free) or Unreachable (anything else), and Unreachable never resumes. A second host exits 3. Not tested: the inode re-check against a simultaneous claimer, which can't be staged reliably.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5248f05a
kind: update
occurred_at: 2026-12-14T02:21:31.708Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5ba6a6f4.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

2.3 (host handover) done. A host started with --receive connects to the running one and asks for a handoff. The old host stops every reader at a gate (poll on the PTY plus a wake pipe), so no byte is read that the snapshot misses. Then, per terminal, it sends the PTY master over SCM_RIGHTS followed by a Session frame (id, size, shell pid and start time, title) with the snapshot as payload, and waits for adopted. After an end marker and received it exits; the new host claims the socket with a 10s lock wait. If anything fails, the old host resumes every reader and keeps every shell. While a handoff runs, create is refused with the new recoverable handing_off code. PROTOCOL_VERSION is now 2. Adopted shells are tracked by EOF alone: macOS revokes the terminal on exit, and the status belongs to launchd. The spec line naming kqueue was corrected. probe:terminal is new and has a handover case between two builds (--old/--new) with --self-test; the self-test closes the PTY before sending, and the probe sees the shell lost. Exited terminals are not handed over.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f77b364c
kind: update
occurred_at: 2026-12-14T03:18:10.120Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_6605cdb5.checked
    from: "false"
    to: "true"
  - field: checklist.ck_6605cdb5.text
    from: "2.4 Host spike: SMAppService LaunchAgent with KeepAlive on crash; dies at logout"
    to: "2.4 Host spike: launchd LaunchAgent (launchctl bootstrap) with KeepAlive on crash; dies at logout"
-->
### Claude Code updated this ticket

2.4 (host under launchd) is done, and the route changed from the spec. Orca, read from its installed app, loads its terminal daemons with launchctl rather than SMAppService. It runs a copy of the daemon outside the app bundle, keeps one job per protocol version and does no handover: six of its old-version daemons are running on this Mac. SMAppService ties a job's approval to the code signature, and LongClaw is ad-hoc signed, so we follow the launchctl route as the user chose: agent.rs copies the host to Application Support/io.longclaw.desktop/terminal-host/<content hash>/, writes a plist and runs launchctl bootstrap gui/<uid>. The label is io.longclaw.terminal-host, and the plist is kept on disk. KeepAlive is {SuccessfulExit: false} with ThrottleInterval 10 and ProcessType Interactive; the job always passes --receive. A host that finds another in its place now exits 0, not 3, so launchd does not restart it in a loop. Its default folder is longclaw-terminals in the per-user temp dir (confstr _CS_DARWIN_USER_TEMP_DIR). probe:terminal's new launchd case runs in the real gui domain under a probe label. It shows that a SIGKILLed host is restarted, a host that exits 0 after a handover stays down, and the shell survives. Mutations: KeepAlive=true and no KeepAlive each turn a check red. Finding: AbandonProcessGroup is not needed, because the shells lead their own sessions, so it is left out. Dies at logout is checked through the job's domain (gui/<uid>), since a logout can't be driven from a test. For 7.x: in the probe the receiver ran outside launchd, so the update flow still has to make the new host the job. The candidate is two alternating labels: bootstrap B with --receive, B takes over from A, A exits 0, boot A out. Old content-hash copies also need pruning. A crash loses that host's terminals (4.x shows it).
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_57b0d4fa
kind: update
occurred_at: 2026-12-14T04:06:15.520Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f1f96e69.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

1.1 built behind the terminals flag: ProjectRail.tsx draws the registry as one flat list of theme-coloured initial tiles, replacing the Starred and Local sections and the row's ⋮ menu. Drag and ⌥↑/⌥↓ reorder through moveWithin, ⌘1–9 reads the same chords, the active tile has the edge bar and fill, an unreachable one shows ⚠ and says so in its name, the name is the tooltip, and the rail is one Tab stop with arrows, Home and End. Rename and Remove from app were already in Settings. Starred removal elsewhere and the + tile are 1.2.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2bb61a2c
kind: update
occurred_at: 2026-12-14T04:26:53.014Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1b07f2d3.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

1.2 built behind the terminals flag: a + tile at the foot of the rail, outside its scrolling list and the last stop of its arrow keys, opens Create Project and Open Folder, replacing the side panel's footer pair. Create Project opens the quick create form in the options column; its Cancel puts focus back on the +. The palette offers no Star or Unstar; the starred field is ignored, not deleted. The quick create's Choose folder no longer wraps in the 232px column.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_51ca1c75
kind: update
occurred_at: 2026-12-14T07:21:56.805Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_265f0c1f.checked
    from: "false"
    to: "true"
  - field: checklist.ck_6a2863f2.text
    from: "3.2 Terminals: ⌘T, palette New terminal, open in project root, login shell and environment, longclaw appended to PATH"
    to: "3.2 Terminals: ⌘T, palette New terminal, the Terminals heading's + and the empty state's New Terminal (deferred from 1.3), open in project root, login shell and environment, longclaw appended to PATH"
-->
### Claude Code updated this ticket

1.3 built behind the terminals flag: the project column under the identity header (a landmark named for the project, Board as the current tab, a Terminals section reading 'No terminals yet.'), and a11y:audit rows A10 (the rail) and A11 (the column), run with npm run a11y:audit:terminals. The heading's + and the empty state's New Terminal are deferred to 3.2, which brings the ⌘T they run; item 3.2 now names them.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3edeee82
kind: update
occurred_at: 2026-12-14T08:04:54.305Z
actor:
  type: human
  id: local
changes:
  - field: priority
    from: none
    to: urgent
-->
### You updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_04db0e57
kind: update
occurred_at: 2026-12-14T11:27:01.015Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e1482749.text
    from: "3.5 Terminals: keyboard ownership (fixed app list, Ctrl and Esc to the shell, Option types characters)"
    to: "3.5 Terminals: keyboard ownership (fixed app list, Ctrl and Esc to the shell, Option types characters); ⌘F finds in the scrollback (the search add-on is loaded in 3.1)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5fb25744
kind: update
occurred_at: 2026-12-14T11:27:01.052Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7b7eb668.text
    from: "3.1 Terminals: xterm.js (WebGL, fit, search, unicode11, web-links) over a Tauri Channel; token palettes; npm run matrix"
    to: "3.1 Terminals: xterm.js (WebGL, fit, search, unicode11, web-links) over a Tauri Channel; one fixed dark palette as tokens, not themed; npm run matrix"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_96349e86
kind: comment
occurred_at: 2026-12-14T11:27:01.088Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

3.1a (the xterm.js view, its Channel frames, its palette and the matrix rows) is on branch lc-291a-3.1-xterm; 3.1b, the host client and the link-open command, follows. Two decisions from review: the terminal is one fixed dark palette, the same in every theme and appearance, since the theme colours the rail and the board rather than the shell (item 3.1 and the spec's story 97 now say so); and ⌘F, whose search add-on 3.1 loads, is bound with the rest of the terminal's keys in 3.5 (item 3.5 now names it).
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b9df21fb
kind: update
occurred_at: 2026-12-14T12:05:03.802Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7b7eb668.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.1 done on PR #125: 3.1a the xterm.js view, its Channel frames, one fixed dark palette and the matrix rows; 3.1b the host client (adopts a live host, starts one through launchd only when it is proven gone, never beside one it cannot reach), a connection per pane for its frames, input and resize, the commands over it, terminalSession for the webview, and terminal_open_link, which opens http and https only. Nothing mounts a terminal yet: ⌘T and New terminal (3.2) are the first to call createTerminal and terminalSession and to pass openTerminalLink to the view. The host is built for npm run dev (build:host) and is not in the release bundle, which has no terminals until 8.3.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3a759ab1
kind: update
occurred_at: 2026-12-14T13:09:14.555Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2f0d99df.added
    to: "2.5 Host: fix the flaky claim.rs unit tests (a_dead_hosts_socket_is_replaced_and_never_left_missing, a_host_that_holds_the_lock_but_does_not_answer_is_unreachable_not_gone), which under verify's load see a dropped socket still accepting, likely a forked child holding the listener between fork and exec; reproduce, fix, and prove it with repeated runs"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_02e4d98c
kind: update
occurred_at: 2026-12-14T13:09:14.622Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b5c96ca0.text
    from: "4.3 Restart: probe:terminal restart case; perf:terminal reattach of 20 terminals"
    to: "4.3 Restart: probe:terminal restart case; perf:terminal reattach of 20 terminals, and typing latency now that a pane sends input one command at a time (batch input if it shows; PR #125)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f0cc2cb8
kind: update
occurred_at: 2026-12-14T13:09:21.898Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2f0d99df.moved
    from: "33"
    to: "11"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_68c907e5
kind: update
occurred_at: 2026-12-15T05:02:06.012Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: checklist.ck_6a2863f2.checked
    from: "false"
    to: "true"
-->
### Codex updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b4e08d21
kind: update
occurred_at: 2026-12-15T05:36:33.414Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: checklist.ck_2f0d99df.checked
    from: "false"
    to: "true"
-->
### Codex updated this ticket

2.5 reproduced in 100 parallel runs alongside the process and agent tests. The dead-host case failed 13 times and the held-lock case failed 20 times. Both passed 100 runs alone. Moved the three cases that depend on immediate descriptor release to tests/claim.rs, a separate test binary that spawns no children. All three passed 100 runs alongside the same process and agent tests. No retries or production changes.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f0a987ad
kind: update
occurred_at: 2026-12-15T10:59:30.301Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_626541b6.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.3 built behind the terminals flag. The host lists each terminal's title, foreground folder and command (proc_pidinfo, KERN_PROCARGS2; no rc edits) and clears a terminal itself so a reattach agrees (protocol 4). The column's terminals are one Tab stop with arrow-key rows, named automatically and polled each second; inline rename (Return, double-click, Rename); drag and ⌥↑/⌥↓ reorder; the row menu (Rename) and the pane menu (Copy, Paste, Select All, Clear Terminal); Clear Terminal in ⌘K. a11y:audit A11 walks the list. The other menu rows arrive with their slices: the splits with 5.1, Close Terminal and Close Pane with 3.6, Open Ticket with 3.7, Restart Shell with 3.8. Names and order live for the app session until the TerminalStore (4.1). Settled in review: a title names a terminal only while the program that set it is in front, falling back to the title when that cannot be told.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_028ce401
kind: update
occurred_at: 2026-12-15T11:55:49.449Z
actor:
  type: agent
  id: grok
  name: Grok
changes:
  - field: checklist.ck_e48bef39.checked
    from: "false"
    to: "true"
-->
### Grok updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_66aeef24
kind: update
occurred_at: 2026-12-15T15:35:53.123Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_e1482749.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.5 done: inside a pane every key is the shell's but the fixed list (one rule, terminalKeys.ts), so ⌃+letter, Esc and ⌥+key reach the shell and no app handler; ⌘F opens a floating scrollback search. Its nine strings are new in the copy deck and want review.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bb19d703
kind: update
occurred_at: 2026-12-15T16:39:51.119Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a47e46fc.added
    to: "3.5a Terminals: copy review of the nine new term.find.* rows in the copy deck (⌘F search bar, added in 3.5)"
  - field: checklist.ck_e4f75a5e.added
    to: "3.5b Terminals: manual check of the ⌘F field with a real Japanese IME in the built app — Return commits a candidate without stepping, Esc cancels it without closing the bar"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_de03099f
kind: update
occurred_at: 2026-12-15T16:39:57.316Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a47e46fc.moved
    from: "34"
    to: "17"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f61d7964
kind: update
occurred_at: 2026-12-15T16:39:57.349Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e4f75a5e.moved
    from: "35"
    to: "18"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_abad141f
kind: update
occurred_at: 2026-12-15T17:11:51.611Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_00d0318c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.6 built behind the terminals flag. ⌘W closes the open terminal: the host is asked at the press whether anything runs (protocol 5's running rule: any process besides the shell on the PTY's device, so a background job counts). An idle shell closes at once; otherwise 'Close “{name}”?' asks, focus on Cancel. Closing hangs up every process on the terminal, the shell included, and kills any still there after 2s; the tab moves to the next terminal or Board. The header's Close (Close Terminal ⌘W), the row menu's Close Terminal and the pane menu's Close Pane do the same; until splits (5.1) a terminal is its one pane, so close.title.pane waits. ⌘W on Board is left alone, and with terminals on the native menu's Close Window (File and Window) has no shortcut, so it beeps. ⌥⌘Q and the new app-menu item Quit and Stop All Terminals list what runs across projects (four, then 'and N more'; the command is left out when the automatic name already ends with it) and ask; with nothing running they quit at once. Confirming stops every terminal in the host, boots the launchd job out and exits. probe:terminal has a close case (idle, foreground job, background job) with a self-test sabotage; a11y:audit A13 walks both dialogs. Not driven here: the native menu in a running app.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9560e1b8
kind: comment
occurred_at: 2026-12-15T17:17:33.257Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

3.6 review note (PR #136): a process on a terminal's PTY that belongs to another user (a sudo child) refuses both the hang-up and the kill from the unprivileged host, so Close and Quit and Stop cannot stop it themselves; it ends when the PTY is revoked as its last holder goes. If close.body's 'Closing stops it' is ever held to the letter, this is the exception.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5f2350df
kind: update
occurred_at: 2026-12-15T19:04:23.843Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d77a6222.added
    to: "3.6a Terminals: manual check of the native menu in a running app with the terminals flag on — ⌘W beeps on Board, Close Window has no shortcut (and with no key window), ⌥⌘Q Quit and Stop All Terminals"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a6f273ae
kind: update
occurred_at: 2026-12-15T19:04:24.147Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d77a6222.moved
    from: "36"
    to: "20"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e72aa908
kind: update
occurred_at: 2026-12-15T20:04:26.041Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_03c4e070.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.7 built behind the terminals flag. The ticket panel's Terminal button (first in its header actions), a card's and a list row's right-click menu (leading the existing rows, then a rule) and ⌘K (a group named for the open ticket, first at the root) offer New Terminal and the ticket's open terminals. New Terminal opens a plain shell in the project root with LONGCLAW_TICKET set (terminal_create takes the key, held to a key's shape), named KEY · title, then the lowest free number; the number is split off only against the ticket's own base name, so a title ending in a number is not cut, and it stays clear of the ellipsis in the row, header and menu. Either choice opens the terminal and, where the window can dock, docks the ticket beside it without taking focus from the shell; below the floor Board's panel closes. The row menu gains Open Ticket KEY. The card's lower rows are rebuilt behind the flag only (release keeps the properties row): status row (type icon in its label colour, points as 3pt, fraction and 12px pie, no pie when finished) and labels row (up to three, shortening), each drawn only when it has content; taller only with both, via new tokens board-card-two-rows / -acknowledged-two-rows, which card-height-guard now adds up. a11y:audit A14 walks it by keyboard. One new string, ticket.term.refused, added to the deck for review.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a892a9c0
kind: comment
occurred_at: 2026-12-15T20:41:38.775Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Decided later, on purpose (PR #138 review round 2): a ticket terminal's name is fixed when the terminal starts. Retitling the ticket afterwards leaves the terminal, and the ticket's menu, on KEY · old title, and its number is no longer kept clear of the ellipsis because the base name it is split against is the current title. Round 0 behaved the same and the spec does not say a ticket terminal follows a retitle; 3.8 or a later slice decides whether it should.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0b0ff55b
kind: update
occurred_at: 2026-12-15T21:18:44.918Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ac936b7e.added
    to: "3.7a Terminals: re-run perf:board and perf:list with the terminals flag on at 60 Hz and quote the numbers (3.7's runs were at 30 Hz, so not comparable)"
  - field: checklist.ck_7f42bd68.added
    to: "3.7b Terminals: copy review of ticket.term.refused and a browser check of the card's type icon and points (3.7's test data had neither)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fcb29d14
kind: update
occurred_at: 2026-12-15T21:18:45.142Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ac936b7e.moved
    from: "37"
    to: "22"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d3508de7
kind: update
occurred_at: 2026-12-15T21:18:45.172Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7f42bd68.moved
    from: "38"
    to: "23"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_51c2c494
kind: update
occurred_at: 2026-12-16T03:28:01.309Z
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
id: evt_ee723404
kind: update
occurred_at: 2026-12-16T03:28:16.476Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6497018b.text
    from: "3.8 Terminals: row statuses (needs you, working, running, exited) and the rail's needs-you badge"
    to: "3.8 Terminals: row statuses for an ended shell (dims, exited N or plain exited when there is no code; Return in its pane or Restart Shell starts a new one) and a running command, and the exit code in the ticket's terminal menu (narrowed: the agent statuses and the rail's badge moved to 6.1 and 6.2)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2c9f6b5b
kind: update
occurred_at: 2026-12-16T03:28:16.511Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_269e6b8f.text
    from: "6.1 Agents: longclaw terminal agent-event; host stores resume records on disk; Unix socket only"
    to: "6.1 Agents: longclaw terminal agent-event; host stores resume records on disk; Unix socket only; the host keeps each terminal's agent status (needs you, working, done) from its events and lists it (moved from 3.8)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_36eb973a
kind: update
occurred_at: 2026-12-16T03:28:16.543Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_05b350be.text
    from: "6.2 Agents: one hook adapter per agent (Claude Code, Codex, Grok, Gemini CLI; Antigravity status only); install automatically; verify and repair on every launch and on file change (backup, no rewrite of unparseable files, path follows the app); Settings → Agents switches; clean removal"
    to: "6.2 Agents: one hook adapter per agent (Claude Code, Codex, Grok, Gemini CLI; Antigravity status only); install automatically; verify and repair on every launch and on file change (backup, no rewrite of unparseable files, path follows the app); Settings → Agents switches; clean removal; the row and header statuses needs you (filled bell, row outlined and washed in the human accent), working (turning dotted circle) and done (check in a ring), live.needs, and the rail's needs-you badge (moved from 3.8)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0a08a03b
kind: update
occurred_at: 2026-12-16T03:28:16.578Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6497018b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.8 narrowed by the user's decision (option B), because needs you, working and done come only from the agents' hooks, which 6.1 and 6.2 build: 3.8 ships what can be shown truthfully today. Built behind the terminals flag: the host lists each ended terminal's exit code (protocol 6; none when a signal ended it or it was adopted in a handover). An ended shell's row dims and shows exited N, or plain exited with no code (new deck rows status.exited.nocode and status.exited.long.nocode, for review); the header shows status.exited.long; Return in the ended pane, or Restart Shell in its row menu (exited only), puts a new shell in its place with its position, given name and ticket. A running command is named in the row's tooltip and label, with no mark; an idle shell shows nothing. The ticket's terminal menu says exited N. Moved to 6.1/6.2: needs you, working, done, their marks, live.needs and the rail's needs-you badge. Left out: the agent's mark from the foreground process (the prototype's marks are stand-ins and the shipped marks an open asset question); status marks in the Quit and Stop list; live.exited; a ticket terminal following a retitle. a11y:audit A15 walks it by keyboard.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_272cb542
kind: update
occurred_at: 2026-12-16T06:51:26.552Z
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
id: evt_8396c981
kind: update
occurred_at: 2026-12-16T06:51:26.584Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6d4b7394.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.9 built behind the terminals flag. Removing a project (Settings' danger zone, or the unreachable screen) now names its live terminals in the dialog (remove.body changed, remove.terminals, with the first four named and the rest counted) and, once the removal has landed, closes every one of its terminals in the host and forgets them; a removal that fails stops nothing, and a shell still starting when its project goes is closed when it lands. An unreachable project keeps its live shells listed and open, and refuses new ones (already so since 3.2; restart now reads reachability at the press). A shell seen ended while its project is unreachable is dead, for good, even once the folder is found: its header reads status.exited.dead, Return starts nothing, its row menu drops Restart Shell, and a banner over its pane (gone.dead) offers Close Terminal, which ⇧Tab from the pane reaches. Two new deck rows for review: status.exited.dead.nocode and remove.terminals.more. Left for 4.1 and 6.1: dropping the TerminalStore entries and the host's resume records on removal, which do not exist yet. a11y:audit A16 walks it by keyboard.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4c8a40c2
kind: update
occurred_at: 2026-12-16T09:01:51.829Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a47e46fc.checked
    from: "false"
    to: "true"
  - field: checklist.ck_7f42bd68.text
    from: "3.7b Terminals: copy review of ticket.term.refused and a browser check of the card's type icon and points (3.7's test data had neither)"
    to: "3.7b Terminals: browser check of the card's type icon and points (3.7's test data had neither); ticket.term.refused copy approved 2026-12-16"
-->
### Claude Code updated this ticket

Copy review: the user approved the nine term.find.* rows (3.5) and ticket.term.refused (3.7) as written on 2026-12-16. 3.5a ticked; 3.7b narrowed to the browser check.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b77e4ab8
kind: update
occurred_at: 2026-12-16T09:06:00.601Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Copy review: the user approved status.exited.nocode, status.exited.long.nocode (3.8), status.exited.dead.nocode and remove.terminals.more (3.9) as written on 2026-12-16. Every row the deck marked for review is now approved.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c528d329
kind: update
occurred_at: 2026-12-16T10:11:19.344Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1912329a.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1d82e9ab
kind: update
occurred_at: 2026-12-16T10:21:02.878Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1912329a.text
    from: "4.1 Restart: reattach on launch, restore project, tab, focus, splits and sizes, scrollback; TerminalStore"
    to: "4.1 Restart: reattach on launch, restore project, tab, focused terminal, scrollback (host snapshot); TerminalStore with each terminal's one-pane layout (narrowed: split layout and sizes moved to 5.1, as splits do not exist yet)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_610d6a91
kind: update
occurred_at: 2026-12-16T10:21:02.919Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_401f4b87.text
    from: "5.1 Splits: ⌘D vertical, ⌘⇧D horizontal, row and pane menus, ⌘⌥ arrows between panes, resizable dividers"
    to: "5.1 Splits: ⌘D vertical, ⌘⇧D horizontal, row and pane menus, ⌘⌥ arrows between panes, resizable dividers; split layout, sizes and focused pane kept in the TerminalStore (a split layout kind beside 4.1's pane) and restored on launch (moved from 4.1); note a pre-5.1 build moves a store holding splits aside"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0c97957e
kind: update
occurred_at: 2026-12-16T10:32:50.898Z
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
id: evt_7cc35b43
kind: update
occurred_at: 2026-12-16T10:32:56.478Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_29f0c6ce.added
    to: "4.1a Terminals: copy review of life.store.failed (the toast when the TerminalStore cannot be written, added in 4.1); needs the user's approval before the flag lifts"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a3a105d1
kind: update
occurred_at: 2026-12-16T10:32:56.533Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_29f0c6ce.moved
    from: "39"
    to: "27"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fdaf7c9f
kind: update
occurred_at: 2026-12-16T11:28:05.681Z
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
id: evt_816e3805
kind: update
occurred_at: 2026-12-16T11:28:29.727Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c2b29bee.text
    from: "4.2 Restart: logout/reboot restores fresh shells in place; host crash banner with Resume or Restart shell and Show log"
    to: "4.2 Restart: logout/reboot restores fresh shells in place; host crash banner with Restart Shell and Show Log (narrowed: the banner's Resume {agent} moved to 6.3, as resume records arrive with 6.1)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bb388746
kind: update
occurred_at: 2026-12-16T11:28:29.767Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9129f9d1.text
    from: "6.3 Agents: automatic resume after logout/reboot; probe:terminal agent-resume case"
    to: "6.3 Agents: automatic resume after logout/reboot; the crash banner's Resume {agent}, offered where the host holds a live record for the stopped terminal (moved from 4.2); probe:terminal agent-resume case"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4a716a73
kind: update
occurred_at: 2026-12-16T11:28:29.807Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_fdb77d02.added
    to: "4.2a Terminals: copy review of life.reboot.shell (changed in 4.2: no old output is kept, and a logout or unseen crash looks the same as a restart) and life.crash.log.nohome (new in 4.2); needs the user's approval before the flag lifts"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f863770c
kind: update
occurred_at: 2026-12-16T11:28:49.708Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_fdb77d02.moved
    from: "40"
    to: "29"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2056ede3
kind: update
occurred_at: 2026-12-16T11:28:49.738Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c2b29bee.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

4.2 built behind the terminals flag. Logout or reboot: a stored terminal the host no longer holds comes back as a fresh shell in its place, with its position, name, ticket (LONGCLAW_TICKET) and tab, under a note (life.reboot.shell, dismissable) once its project is known; in a project whose folder is missing, or one already dead, it is a dead shell (3.9) and closes without the host. Host crash while the app is open: the client now ends a pane's stream with a lost frame when the host's end closes before the shell's exit (a detach or a newer pane never sees one); the app keeps the pane's screen, says Reconnecting until a list made after the loss answers, attaches the pane again when the host still holds the shell (a handover), and otherwise marks it stopped: row stopped, header The shell stopped unexpectedly, and a banner (life.crash) with Restart Shell, which puts a new shell in its place, and Show Log, which opens the host's log (host.log in Application Support) in the default app. A stopped or host-less shell closes without asking the host. Quit and Stop All Terminals now empties the TerminalStore, so stopped terminals do not come back as fresh shells. Narrowed: Resume {agent} moved to 6.3 (no resume records before 6.1). Copy: life.reboot.shell changed (no old output is kept, and a logout or unseen crash cannot be told from a restart) and life.crash.log.nohome added, for review in 4.2a. a11y:audit A17 walks the crash banner by keyboard.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ef9638c3
kind: update
occurred_at: 2026-12-16T11:41:20.275Z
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
id: evt_2f550597
kind: update
occurred_at: 2026-12-16T11:41:20.352Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_fdb77d02.text
    from: "4.2a Terminals: copy review of life.reboot.shell (changed in 4.2: no old output is kept, and a logout or unseen crash looks the same as a restart) and life.crash.log.nohome (new in 4.2); needs the user's approval before the flag lifts"
    to: "4.2a Terminals: copy review of life.reboot.shell (changed in 4.2: no old output is kept, and a logout, an unseen crash, or a crash left stopped before ⌘Q looks the same as a restart), life.crash.log.nohome (new in 4.2), and life.crash's second use, a lost shell whose new shell could not be started; needs the user's approval before the flag lifts"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ef70d449
kind: update
occurred_at: 2026-12-16T11:50:53.105Z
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
id: evt_66fc61ca
kind: update
occurred_at: 2026-12-16T11:50:53.297Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_fdb77d02.text
    from: "4.2a Terminals: copy review of life.reboot.shell (changed in 4.2: no old output is kept, and a logout, an unseen crash, or a crash left stopped before ⌘Q looks the same as a restart), life.crash.log.nohome (new in 4.2), and life.crash's second use, a lost shell whose new shell could not be started; needs the user's approval before the flag lifts"
    to: "4.2a Terminals: copy review of life.reboot.shell (changed in 4.2: no old output is kept, and a logout, an unseen crash, or a crash left stopped before ⌘Q looks the same as a restart), life.crash.log.nohome (new in 4.2), life.crash's second use, a lost shell whose new shell could not be started, and status.stopped.long, which says nothing of Return although Return restarts a stopped shell since 4.2 (the rail rule says a stopped shell's words say what Return does); needs the user's approval before the flag lifts"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d9dcd8e3
kind: update
occurred_at: 2026-12-16T11:50:53.329Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4671a73e.added
    to: "4.4 Terminals: move the terminal lifecycle out of App.tsx into a useTerminalLifecycle hook (store read and write, reattach, relaunch, lost and stopped shells, restart and close; 3.6–4.2 code, about 376 lines from 4.2 alone), with no change in behaviour, before 5.1 adds splits (deferred from PR #146's review)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d5facbe2
kind: update
occurred_at: 2026-12-16T11:50:57.839Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4671a73e.moved
    from: "41"
    to: "31"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c71b4fd3
kind: update
occurred_at: 2026-12-16T13:40:03.250Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b5c96ca0.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

4.3 done: probe:terminal gains a restart case (the app's connections all go while a shell runs a counter, a new one reattaches 1.5 s later: same pid, the counter kept going, the stream carries on from the snapshot, and the snapshot replayed into a screen model holds exactly the lines the pane held when it quit, scrollback included, then the ticks it missed; its --self-test has the host close the PTY when the app's connection goes, and the case sees the shell lost). New perf:terminal in two halves, with budgets decided from the spike's (the spec names the gate and no numbers; perf/README.md tabulates them): a release host through the app's HostClient, and 20 real TerminalViews over the real terminalSession in WebKit with only the IPC stubbed. Typing: input is sent one command at a time, and keys did not wait behind each other (keydown to command sent p95 2 ms at 100 keys/s; the host's input command answers in 0.21 ms p95), so batching was not needed; --round-trip=15 shows the wait row going red when a round trip outlasts the gap between keys. Reattach: the host has all 20 snapshots (12,000 lines each, 783 KB, 2.7 MB as Channel JSON) at the Channel in 76-134 ms, but in the webview the shown pane painted at about 1.3 s with 19 hidden panes parsing beside it, against 153 ms alone, over the 750 ms budget; the run was at 30 Hz in Low Power Mode, so not comparable, and 4.3a follows it up.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_53b66613
kind: update
occurred_at: 2026-12-16T13:40:07.913Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d0b99a40.added
    to: "4.3a Restart: re-run perf:terminal at 60 Hz (4.3's run was at 30 Hz in Low Power Mode) and, if the shown pane still paints after 750 ms with 20 terminals, attach the shown pane first and the hidden ones after its snapshot is drawn (alone it painted in 153 ms; with 19 hidden panes parsing beside it, about 1.3 s)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3ec4fafb
kind: update
occurred_at: 2026-12-16T13:40:08.174Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d0b99a40.moved
    from: "42"
    to: "31"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ebbfc4d1
kind: update
occurred_at: 2026-12-16T13:51:47.480Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d0b99a40.text
    from: "4.3a Restart: re-run perf:terminal at 60 Hz (4.3's run was at 30 Hz in Low Power Mode) and, if the shown pane still paints after 750 ms with 20 terminals, attach the shown pane first and the hidden ones after its snapshot is drawn (alone it painted in 153 ms; with 19 hidden panes parsing beside it, about 1.3 s)"
    to: "4.3a Restart: attach the shown pane first and the hidden ones after its snapshot is drawn, so a relaunch with 20 terminals paints the shown one within 750 ms (alone it painted in 153 ms; beside 19 hidden panes, each parsing a 2.7 MB Channel message and its snapshot on the main thread, about 1.3 s: it tracks the pane count, not the frame rate); confirm with perf:terminal at 60 Hz, as 4.3's run was at 30 Hz in Low Power Mode"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_011c192c
kind: update
occurred_at: 2026-12-16T15:17:04.846Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4671a73e.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1f84f077
kind: update
occurred_at: 2026-12-16T17:00:55.140Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_401f4b87.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

5.1 built behind the terminals flag. ⌘D splits the open terminal's focused pane side by side and ⇧⌘D stacks it, each new pane its own shell in the host (LONGCLAW_TICKET carried on a ticket terminal) taking focus; the header's Split Vertically / Split Horizontally buttons, the row menu's and the pane menu's Split rows do the same. ⌥⌘ + arrows move between panes and hold at the edge; a click or Tab into a pane focuses it. Dividers drag (pointer only; no key resizes a pane, so a divider is not a Tab stop and is hidden from screen readers). ⌘W and Close Pane close the focused pane (Close this pane? / Close Pane when it runs anything), the terminal with its last; the header's and the row's Close Terminal close every pane, asking when any runs anything, and carry ⌘W only while the terminal has one pane. Panes are placed by share in one box, so a split or a close never remounts a shell's view. A row reads as its focused pane (name, status); each pane has its own banner (reconnecting, stopped, renewed, dead). TerminalStore: a split layout kind beside 4.1's pane (direction, share, first, second), a split terminal's focused pane, and a dead pane other than the row's own on its leaf; an unsplit terminal is written exactly as 4.1 wrote it and the version stays 1, so a pre-5.1 build reads a store without splits as before and moves one holding a split aside as terminals.invalid.json (spec § Modules). Restored on launch: each pane reattaches or relaunches on its own. a11y:audit gains A18 (splits from the keyboard); keyboard-focus-map.md:341-343 and 363 replaced in place. No new copy: every string is in the settled deck.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5c1e0a27
kind: update
occurred_at: 2026-12-17T02:02:02.000Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

5.1, review round 1 point 2, settled by the user as option (b): while a terminal is split, a dead pane's banner offers Close Pane (new deck row gone.close.pane, a button), which closes that pane alone through ⌘W's pane close, so its live siblings stay and the split collapses as it does for ⌘W; an unsplit terminal's banner keeps Close Terminal (gone.close). § Projects, review of scene I and the deck updated to match.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_624c54cd
kind: update
occurred_at: 2026-12-17T03:23:25.706Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5eda6dd8.added
    to: "9.1 #149 Nit: terminalChordsAct already requires selectedTerminal, so the guard at App.tsx:1108 checks it twice, and the inline comment at :1089-1091 repeats the helper's JSDoc"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_63609c5e
kind: update
occurred_at: 2026-12-17T03:36:34.980Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_db6d228c.added
    to: "9.2 #149 Consider: before readTerminalStore answers, startShell (terminalLifecycle.ts:231) works out the floor without the stored rows, so a terminal started right after a reboot can get an id the store still names and be merged into a stored row by withStored (terminalStore.ts:376-402); gate new terminal, split and restart on storeLoaded, or include the stored ids in the floor"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1d4d603e
kind: update
occurred_at: 2026-12-17T04:37:29.594Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_269e6b8f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

6.1 built: `longclaw terminal agent-event --agent claude|codex|grok|gemini|antigravity` maps each agent's hook JSON (and Codex's notify argument) into the host's event map and writes one `agentEvent` to the host's Unix socket, printing nothing and always exiting 0; outside a LongClaw terminal it does nothing. The host keeps one agent record per terminal (agent, session id, folder, shell, status) in `agents.json` in its state folder (Application Support for the launchd job), written atomically, and lists each terminal's agent and status in `terminals` (protocol 8). A record is retired by SessionEnd, by closing its terminal (even one the host no longer holds) and by a new shell taking its id, never because its shell ended, so 6.3 can decide a resume from it. The app does not show the status yet (6.2); Antigravity's event names are taken from both the Gemini and Claude families until 6.2 checks them on a real install.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_aca39988
kind: update
occurred_at: 2026-12-17T04:41:49.706Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3603f69c.added
    to: "10.1 #151 Optional: agentEvent checks the terminal under the terminals lock, drops it, then takes records, so a close landing in the gap retires the record and the event writes it back for a terminal that no longer exists; ids only rise, so nothing ever removes it, and it is the shape 6.3 resumes from (record present, shell gone); hold the terminals guard while noting, or re-check the terminal under the records lock (terminal-host/src/host.rs:541)"
  - field: checklist.ck_3a7fc768.added
    to: "10.2 #151 Optional: any fs::read error on agents.json is treated as no records yet, not only NotFound, so a file that exists but cannot be read (EACCES, EIO) is replaced by the next save and every record is lost; match on ErrorKind::NotFound and move anything else aside (or refuse to save), as the parse-failure path does (terminal-host/src/records.rs:128)"
  - field: checklist.ck_36e54308.added
    to: "10.3 #151 Consider: Claude Code's Notification carries a notification_type (permission prompt, idle prompt, auth success, elicitation), and an idle reminder after Stop flips a finished turn back to needs you; filter by notification_type as for Gemini, or register the hook with a matcher in 6.2; and if an agent runs its SessionEnd hook when its shell is hung up at logout, the record is retired before the reboot it should survive; check on a real install before 6.3 relies on it (terminal-host/src/hook.rs:89)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2b4cd699
kind: update
occurred_at: 2026-12-17T05:25:32.948Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_05b350be.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

6.2 built behind the terminals flag. One hook adapter per agent (Claude Code, Codex, Grok, Gemini CLI; Antigravity status only), installed automatically into each installed agent's own settings file, checked and repaired on every launch and when the file changes (merge keeping order and indentation, backup beside the file, unparseable files left alone and said in Settings, the path follows the app, symlinks written through). Settings → Agents lists every agent with its switch; turning one off removes only LongClaw's lines and stays off. terminal_list carries each terminal's agent; the row and header show needs you (filled bell, row outlined and washed in the human accent), working (turning dotted circle) and done (check in a ring), only while something runs on the terminal; live.needs is announced politely; the rail's tile counts the project's agents that need you. The host ignores an event from one agent's hook while another agent is in the foreground (Grok running Claude Code's hooks). Codex's needs you is PermissionRequest (it has no Notification); Antigravity's events were checked against its hooks reference: SessionStart, PreInvocation, Stop, camelCase. a11y:audit A19 walks it by keyboard. Decisions in the spec's § Agents, as built in 6.2.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2663d69a
kind: update
occurred_at: 2026-12-17T05:37:35.136Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_df2825c0.added
    to: "10.4 #152 Optional: npm run dev installs hooks into the developer's real home pointing at a worktree's target/debug/longclaw (apps/desktop/src-tauri/src/terminal/hooks.rs:250 for_this_app); gate installation in debug builds behind an env opt-in, or install only from an .app bundle"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f6abe921
kind: update
occurred_at: 2026-12-17T05:37:35.166Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e78d6ae6.added
    to: "10.5 #152 Optional: whether Grok runs user-level Claude Code hooks is unverified, and reports_on refuses a Claude event when the foreground is node …/grok or bun … (docs/specs/LC-291a-terminals.md:594, terminal-host/src/protocol.rs reports_on); verify on a real install before the flag lifts"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_46f2d64a
kind: update
occurred_at: 2026-12-17T05:37:35.192Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_434c4116.added
    to: "10.6 #152 Consider: after a permission is approved the bell stays until Stop (apps/desktop/src-tauri/src/terminal/hooks.rs:119 event lists, terminal-host/src/hook.rs); register a tool-use event (PreToolUse/PostToolUse, Gemini BeforeTool) mapped to working"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f5380c0d
kind: update
occurred_at: 2026-12-17T05:37:35.218Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c86d7c4b.added
    to: "10.7 #152 Nit: settings.agents.switch.aria says \"Resume Antigravity…\" though Antigravity cannot be resumed (apps/desktop/src/AgentsPane.tsx:51); add a copy-deck .status variant for status-only agents"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5d775cb3
kind: update
occurred_at: 2026-12-17T05:47:45.196Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_752c47b4.added
    to: "10.8 #152 Optional: stale status cleared only inside List, so a chained or quickly typed next command keeps the agent's last status (needs-you bell, badge); track the foreground process group per event and drop status when it changes (terminal-host/src/host.rs:500)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fb2671dd
kind: update
occurred_at: 2026-12-17T05:47:45.224Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d180e37b.added
    to: "10.9 #152 Nit: the \"Two copies of the app\" bullet was spliced into \"The file\" bullet, so the switch-off sentences sit under the wrong heading (docs/specs/LC-291a-terminals.md:640)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4cb0f972
kind: update
occurred_at: 2026-12-17T06:36:11.108Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_9129f9d1.checked
    from: "false"
    to: "true"
  - field: checklist.ck_676de3f4.added
    to: "6.3a Terminals: copy review of life.reboot.agent (changed in 6.3 from \"Your Mac restarted. {agent} was resumed where it left off.\": a logout or a crash while LongClaw was closed looks the same as a restart, as with life.reboot.shell); needs the user's approval before the flag lifts"
-->
### Claude Code updated this ticket

6.3 built behind the terminals flag. A new shell taking a lost one's place names it to the host (create's replaces) and may ask it to resume. The host resumes only a live record: a session id fit to type, an agent resumable by id (not Antigravity), and a shell that is no longer running (pid and start time), never one it still holds. It starts the login shell in the session's folder, types the agent's resume command into it (claude --resume, codex resume, grok --resume, gemini --resume, the id checked against [A-Za-z0-9._:-], starting alphanumeric, at most 256, and single-quoted), and carries the record to the new terminal; otherwise it retires the old record unless that shell still runs. After a logout or reboot every relaunched terminal asks to resume, and the note names the agent (life.reboot.agent, changed for review in 6.3a). After a crash the banner offers Resume {agent} first for each terminal the host lists as resumable; Restart Shell and Return give a plain shell and retire the record. Closing a terminal the host no longer holds now asks the host to close it, which retires its record. Protocol 8 to 9. probe:terminal gains an agent-resume case with a fake agent and --self-test; a11y:audit A20 walks Resume by keyboard. Decisions in the spec's § Status, as built in 6.3.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_dd94b498
kind: update
occurred_at: 2026-12-17T06:36:17.433Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_676de3f4.moved
    from: "54"
    to: "37"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c0021584
kind: update
occurred_at: 2026-12-17T06:50:56.199Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a35564d6.added
    to: "10.10 #153 Optional: a crash the app saw, then ⌘Q without choosing, resumes the agent automatically on relaunch (the stopped terminal goes through the relaunch path with resume), against the spec's \"After a crash, resume is offered, not automatic\" (docs/specs/LC-291a-terminals.md:549), and life.reboot.agent then says the shell stopped while LongClaw was closed; record it in the spec and 6.3a's decision, or pass resume: false on relaunch for a terminal the store already had as stopped or host-less when the app quit (apps/desktop/src/terminalLifecycle.ts:909)"
  - field: checklist.ck_9a2bc65e.added
    to: "10.11 #153 Consider: resumePane gives no word when Resume {agent} produces a plain shell (the record stopped being live between the banner showing and the press, created.resumed absent); a note, or keeping the banner up (apps/desktop/src/terminalLifecycle.ts:815)"
  - field: checklist.ck_e1a59042.added
    to: "10.12 #153 Consider: resumableTerminals() is asked once, right after the list that found the shells gone, and the host offers a resume only once the old shell's pid and start time are gone (records.rs:85), so a shell still exiting from its SIGHUP at that moment is never offered a resume and nothing asks again; inferred, not reproduced (apps/desktop/src/terminalLifecycle.ts:975)"
  - field: checklist.ck_c9feddf9.added
    to: "10.13 #153 Nit: the resume line is typed into the PTY before the login shell has read its profile, so a profile that reads stdin (an update prompt, read) would swallow the command; worth one line in the spec's decision list (apps/desktop/src-tauri/terminal-host/src/host.rs:663)"
  - field: checklist.ck_bef9c03a.added
    to: "10.14 #153 Nit: Request::Create's parameters are passed one by one through three signatures, two now needing #[allow(clippy::too_many_arguments)], and HostClient::resumable duplicates list's Request::List round trip; a struct, or one list call (apps/desktop/src-tauri/src/terminal/client.rs:152, terminal-host/src/host.rs:631, src-tauri/src/terminal/commands.rs:62)"
  - field: checklist.ck_a5c8bcb1.added
    to: "10.15 #153 Nit: the prototype's copy object still has the old life.reboot.agent, and life.reboot.shell at :933 is stale the same way since 4.2; settle both when 6.3a is reviewed (docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html:932)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_80d62c2d
kind: update
occurred_at: 2026-12-17T06:56:10.907Z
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
id: evt_41db8d4e
kind: update
occurred_at: 2026-12-17T06:56:17.894Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_df2825c0.checked
    from: "false"
    to: "true"
  - field: checklist.ck_434c4116.checked
    from: "false"
    to: "true"
  - field: checklist.ck_c86d7c4b.checked
    from: "false"
    to: "true"
  - field: checklist.ck_d180e37b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2696b485
kind: update
occurred_at: 2026-12-17T07:07:50.725Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_221743b0.added
    to: "11.1 #154 Optional: the 1 MiB MAX_INPUT cap (terminal-host/src/hook.rs:61-63, read at src/cli.rs:189) now meets tool-event payloads; an oversized one is truncated, fails to parse and is dropped, so the bell stays until Stop; fix the stale \"a few hundred bytes\" comment and raise the cap or read the event name from a truncated payload, with a test"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5536f2a6
kind: update
occurred_at: 2026-12-17T07:07:50.758Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6ff029bc.added
    to: "11.2 #154 Optional: settings.agents.switch.aria.status was added to the copy deck without updating the deck's summary count or marking it not yet approved (.longclaw/tickets/LC-291a/ticket.md:318, :456); needs the user's copy approval like 4.1a/4.2a before the flag lifts"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c8542042
kind: update
occurred_at: 2026-12-17T07:07:50.795Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_329bbe89.added
    to: "11.3 #154 Consider: any PostToolUse now means working, so a parallel tool finishing while another tool's permission prompt is open clears the bell while the person still has to answer; check on a real install (terminal-host/src/hook.rs:107-108)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5190f837
kind: update
occurred_at: 2026-12-17T07:07:50.829Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7c067195.added
    to: "11.4 #154 FYI: the tool-use hooks have no matcher, so every tool call in every agent session runs the hook (exits at once outside LongClaw, waits up to 1 s inside) (apps/desktop/src-tauri/src/terminal/hooks.rs:130,150,165,183)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e5fb0b8e
kind: update
occurred_at: 2026-12-17T07:41:35.436Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_676de3f4.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

6.3a: the user approved the life.reboot.agent copy as shipped in 6.3 ("The shell here stopped while LongClaw was closed, so {agent} was resumed in a new one.").
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5801b328
kind: update
occurred_at: 2026-12-17T07:54:49.220Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_16430546.added
    to: "11.5 #10.3 Check on a real install: when a shell running Claude Code, Codex, Gemini CLI or Grok is hung up (log out of macOS with the agent idle and mid-turn), does the agent run its SessionEnd hook, and with which reason? 10.3 ignores a SessionEnd whose reason is other, so the record survives for the reboot's resume; if the agent sends another reason (prompt_input_exit, exit) or none on a hangup, the record is still retired and needs another guard (terminal-host/src/hook.rs, the SessionEnd arm of parse)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_dfa7cab0
kind: update
occurred_at: 2026-12-17T07:55:01.245Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_16430546.text
    from: "11.5 #10.3 Check on a real install: when a shell running Claude Code, Codex, Gemini CLI or Grok is hung up (log out of macOS with the agent idle and mid-turn), does the agent run its SessionEnd hook, and with which reason? 10.3 ignores a SessionEnd whose reason is other, so the record survives for the reboot's resume; if the agent sends another reason (prompt_input_exit, exit) or none on a hangup, the record is still retired and needs another guard (terminal-host/src/hook.rs, the SessionEnd arm of parse)"
    to: "11.5 From 10.3, check on a real install: when a shell running Claude Code, Codex, Gemini CLI or Grok is hung up (log out of macOS with the agent idle, and again mid-turn), does the agent run its SessionEnd hook, and with which reason? 10.3 ignores a SessionEnd whose reason is other, so the record survives for the reboot's resume; if a hangup sends another reason (prompt_input_exit, exit) or none, the record is still retired and needs another guard (terminal-host/src/hook.rs, the SessionEnd arm of parse)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_55fd48d2
kind: update
occurred_at: 2026-12-17T07:55:01.301Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3a7fc768.checked
    from: "false"
    to: "true"
  - field: checklist.ck_36e54308.checked
    from: "false"
    to: "true"
  - field: checklist.ck_221743b0.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a6ec6fd2
kind: update
occurred_at: 2026-12-17T08:09:54.178Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_16430546.text
    from: "11.5 From 10.3, check on a real install: when a shell running Claude Code, Codex, Gemini CLI or Grok is hung up (log out of macOS with the agent idle, and again mid-turn), does the agent run its SessionEnd hook, and with which reason? 10.3 ignores a SessionEnd whose reason is other, so the record survives for the reboot's resume; if a hangup sends another reason (prompt_input_exit, exit) or none, the record is still retired and needs another guard (terminal-host/src/hook.rs, the SessionEnd arm of parse)"
    to: "11.5 From 10.3, check on a real install, for Claude Code, Codex, Gemini CLI and Grok, both directions of the SessionEnd reason=other guard: (a) when the agent's shell is hung up (log out of macOS with the agent idle, and again mid-turn), does it run its SessionEnd hook, and with which reason? A reason other than other (prompt_input_exit, exit) or none still retires the record the reboot should resume; (b) which reason do /exit, Ctrl+D, Ctrl+C twice (at the prompt, mid-turn, and from a permission dialog) and closing the terminal send? A deliberate quit that sends other keeps a record a later reboot resumes. Settle the guard on what both show before 6.3's resume relies on it (terminal-host/src/hook.rs, the SessionEnd arm of parse)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_49b97ffa
kind: update
occurred_at: 2026-12-17T08:16:20.826Z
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
id: evt_e7b9da8a
kind: update
occurred_at: 2026-12-17T08:16:25.795Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a75f2c23.added
    to: "7.1a Terminals: copy review of the three rows for Restart Terminals' warning (life.handover.title, life.handover.body, life.handover.confirm) and life.handover.action's changed note, added in 7.1; needs the user's approval before the flag lifts"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_739fd28a
kind: update
occurred_at: 2026-12-17T08:16:25.859Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a75f2c23.moved
    from: "65"
    to: "39"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6e281d99
kind: update
occurred_at: 2026-12-17T08:16:25.889Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7ad8c2a6.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b4aff0ff
kind: update
occurred_at: 2026-12-17T08:21:11.276Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_16430546.text
    from: "11.5 From 10.3, check on a real install, for Claude Code, Codex, Gemini CLI and Grok, both directions of the SessionEnd reason=other guard: (a) when the agent's shell is hung up (log out of macOS with the agent idle, and again mid-turn), does it run its SessionEnd hook, and with which reason? A reason other than other (prompt_input_exit, exit) or none still retires the record the reboot should resume; (b) which reason do /exit, Ctrl+D, Ctrl+C twice (at the prompt, mid-turn, and from a permission dialog) and closing the terminal send? A deliberate quit that sends other keeps a record a later reboot resumes. Settle the guard on what both show before 6.3's resume relies on it (terminal-host/src/hook.rs, the SessionEnd arm of parse)"
    to: "11.5 From 10.3, check on a real install, for Claude Code, Codex, Gemini CLI and Grok, both directions of the SessionEnd reason=other guard: (a) when the agent's shell is hung up (log out of macOS with the agent idle, and again mid-turn), does it run its SessionEnd hook, and with which reason? A reason other than other (prompt_input_exit, exit) or none still retires the record the reboot should resume; (b) which reason do /exit, Ctrl+D, Ctrl+C twice (at the prompt, mid-turn, and from a permission dialog) and closing the terminal send? A deliberate quit that sends other keeps a record a later reboot resumes. Settle the guard on what both show before the terminals flag lifts (terminal-host/src/hook.rs, the SessionEnd arm of parse)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_cb51247e
kind: comment
occurred_at: 2026-12-17T08:25:04.489Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

7.1 (updates) built behind the terminals flag. hello is read through a frozen shape of its own (terminal-host/src/hello.rs), and its bytes and the handoff's handoff, adopted, received and Session frames are pinned by tests. A host that answers hello with an older protocol gets a handover, at most once a session: the app loads this build's host under the job's other label (io.longclaw.terminal-host and io.longclaw.terminal-host.alternate take turns across updates) in receive mode, waits for it to answer in this protocol, then unloads the old job, whose host exited 0, and prunes host copies no loaded job runs. A receiver whose handoff fails now exits 0, not 1, so launchd does not retry it every throttle interval and pause the old host's terminals each time; the app unloads its job once launchd says it has ended, and never unloads one still running. Decided with the user: after a failed handover the app does not use the previous version's host (option B). The stored panes stay reconnecting, every request is refused with handover: failed, and life.handover is said once under the project column. Restart Terminals asks first (three new rows, checklist 7.1a), then unloads every job and starts each terminal again as a new shell in its place, with no note (decided with the user); an agent with a live record is resumed. Quit and Stop now boots out both labels. probe:terminal's launchd case loads the receiver as a second job under a second probe label. a11y:audit A21 walks the notice and its warning by keyboard.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bafea495
kind: update
occurred_at: 2026-12-17T08:30:34.565Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_26735c89.added
    to: "12.1 #157 Optional: a request queued behind Restart Terminals can start a receiver when no older host is left: the sidebar's poll blocks in hand_over while restart_host holds the lock, then runs try_hand_over once it is released as NotTried; if the webview's post-restart list reaches launch() first, launch() boots the receiver out, the queued call abandons, sets Failed, and the life.handover notice comes back over fresh shells on this version's host; in hand_over, after taking the lock, re-check that an older host still answers hello (else return Ok and let connect re-greet), and optionally hold launching across retire() and the wait for Gone (apps/desktop/src-tauri/src/terminal/client.rs:593-600, restart_host :508-524, launchd.rs:85-90)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7a72239f
kind: update
occurred_at: 2026-12-17T08:30:34.598Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_25106a1e.added
    to: "12.2 #157 Optional: the three new warning rows (life.handover.title, .body, .confirm) are in the copy deck but no scene draws the warning, so 7.1a's review reads the dialog's copy out of context; draw the confirm as a second handover state in scene H from the same COPY rows before 7.1a is reviewed (docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html:938-940)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8b7678ae
kind: update
occurred_at: 2026-12-17T08:30:34.627Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_71f8812a.added
    to: "12.3 #157 Consider: after Restart Terminals' confirm the notice's button unmounts and focus falls to the body; land it on the column's terminal list or the first relaunched terminal, and give keyboard-focus-map.md a line either way so A21 can assert it (apps/desktop/src/terminalLifecycle.ts:1151, ProjectColumn.tsx)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_27cdb5e1
kind: update
occurred_at: 2026-12-17T09:15:46.519Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a75f2c23.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

7.1a: the user approved the copy for Restart Terminals' warning as shipped in 7.1: life.handover.title ("Restart all terminals?"), life.handover.body ("They are still running on the previous version. Restarting stops every process in them and starts a new shell in each terminal's place."), life.handover.confirm ("Restart Terminals"), and life.handover.action's changed note. No copy changed.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_90c250d3
kind: update
occurred_at: 2026-12-17T09:15:46.566Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c3dae733.added
    to: "7.2a Updates: run audit:network by hand on a terminals-on bundle (npm run build:app:terminals, then audit:network --terminals), offline and then online, opening a terminal during each; quote both runs, then tick 7.2"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b2c05e8c
kind: update
occurred_at: 2026-12-17T09:15:49.506Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c3dae733.moved
    from: "69"
    to: "41"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_dcdc7c11
kind: comment
occurred_at: 2026-12-17T09:15:57.137Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

7.2 built (harness only; 7.2 stays open for the human audit:network pass, 7.2a). No release has shipped a terminal host, so probe:terminal hands over from a pinned baseline, 7.1's merge 5ef6410 (the first host with the frozen hello), built in a temporary git worktree with cargo --offline and kept under target/probe-baseline/<sha>/. New cases handover-from-baseline and launchd-from-baseline; every handover now checks the old host answers hello from a version that can hand over, no newer than the receiver's. --self-test has the baseline host close each PTY before sending and must see the shell lost. Move the pin to a release tag once a release ships terminals. audit:network --terminals audits a bundle from the new build:app:terminals (its own target folder, host copied beside the app, signed ad hoc) and watches the host found by its launchd labels: any inet socket or moved byte counter of the host's is a finding, and control C8 fails a run that never saw a host. It refuses to start while a host job is loaded and boots out the jobs the app loaded at the end. --self-test-host loads a debug host under a label of its own, clean and then with the debug-only open-peer sabotage, and must see the first clean and the second reported.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7c8e25e7
kind: update
occurred_at: 2026-12-17T09:21:23.528Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4e9e803b.added
    to: "12.4 #158 Optional: audit:network --terminals teardown boots out the host jobs before SIGTERMing the app, so the app's client can find the socket gone and launch io.longclaw.terminal-host again in the gap, leaving it loaded after the app is killed; kill the app and wait first, then boot out the labels not loaded at start (apps/desktop/perf/network-audit.mjs:1028-1050)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_72f2ffc9
kind: update
occurred_at: 2026-12-17T09:21:23.587Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f9fca60d.added
    to: "12.5 #158 Consider: the handover-from-baseline self-test (and handover's) passes on any finding, so a hello-check failure could keep the inversion green if the baseline stopped honouring close-before-send; assert the shell-lost or adoption check specifically (apps/desktop/src-tauri/terminal-host/tests/terminal_probe.rs:780)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e6948584
kind: update
occurred_at: 2026-12-17T09:21:23.618Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f0913d69.added
    to: "12.6 #158 Nit: process.argv.includes(\"--terminals\") is repeated where the TERMINALS constant exists or could be hoisted, and the launchctl bootout try/catch is written twice and could be one helper (apps/desktop/perf/network-audit.mjs:172,208,1031-1044,1411-1421)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_93048f3f
kind: update
occurred_at: 2026-12-17T09:21:23.647Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_45c9bc5d.added
    to: "12.7 #158 Nit: two blank lines inside existing lists, unrelated to 7.2 (docs/specs/LC-291a-terminals.md:529,600)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c2935014
kind: update
occurred_at: 2026-12-17T12:33:16.812Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4af4bcd6.added
    to: "7.2b Terminals: on a terminals-on bundle (d575e7e), Settings draws on top of the board and none of its controls take a click, so audit:network cannot drive Settings → Updates → Check now; found in both 7.2a runs; blocks the 7.2a re-run"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_de300041
kind: update
occurred_at: 2026-12-17T12:33:16.859Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_603f4c3f.added
    to: "7.2c Terminals: on a terminals-on bundle (d575e7e), choosing Terminal in the sidebar turns the window blank, so no shell ever ran in either 7.2a run and C8 saw only an idle host; blocks the 7.2a re-run"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8c29d49e
kind: update
occurred_at: 2026-12-17T12:33:16.905Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_700c989a.added
    to: "7.2d Updates: audit:network resolves the update hosts with dns.resolve4/resolve6 (network-audit.mjs:458), which can answer differently from the app's system resolver; the 7.2a online run reported the app's update check to github.com (4.186.157.192, in GitHub's published web range 4.186.157.192/28) as an external connection and failed C6 for the same reason. Resolve as the app does (dns.lookup) so a good run passes; blocks the 7.2a re-run"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9691e2bc
kind: update
occurred_at: 2026-12-17T12:33:16.939Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4af4bcd6.moved
    from: "75"
    to: "42"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9c7a2443
kind: update
occurred_at: 2026-12-17T12:33:16.967Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_603f4c3f.moved
    from: "76"
    to: "43"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8d776f05
kind: update
occurred_at: 2026-12-17T12:33:16.998Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_700c989a.moved
    from: "77"
    to: "44"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c4fa9332
kind: update
occurred_at: 2026-12-17T12:46:29.976Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_700c989a.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

7.2d built: audit:network now also asks the system resolver (dns.lookup, getaddrinfo, the cache the app's request fills) for the update hosts, and judges every external row again after the run, against the last awaited refresh; silent phases still fail on the update check. audit:network --self-test-classify passes and goes red with the late judgement disabled. 7.2a still needs re-running by hand.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1415da0c
kind: update
occurred_at: 2026-12-17T12:46:56.387Z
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
id: evt_7dd0c169
kind: update
occurred_at: 2026-12-17T12:47:05.849Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_29f0c6ce.checked
    from: "false"
    to: "true"
  - field: checklist.ck_fdb77d02.checked
    from: "false"
    to: "true"
  - field: checklist.ck_6ff029bc.checked
    from: "false"
    to: "true"
  - field: checklist.ck_a5c8bcb1.checked
    from: "false"
    to: "true"
  - field: checklist.ck_25106a1e.checked
    from: "false"
    to: "true"
  - field: checklist.ck_c9feddf9.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

4.1a, 4.2a, 11.2: the user approved the copy 2026-12-17 as written for life.store.failed ("Saving your terminals' layout failed for terminals.json. {why}"), life.reboot.shell ("The shell here stopped while LongClaw was closed, so this is a new one."), life.crash's second use, status.stopped.long ("The shell stopped unexpectedly", which does not mention Return) and settings.agents.switch.aria.status ("Show {agent}'s status"), and changed life.crash.log.nohome from "Terminals need a home folder, and macOS did not give one." to "Terminals need a home directory but macOS didn't give anything.", in the deck, the prototype and terminal_show_log. Every deck row once marked not yet approved is now approved; the deck's summary records 2026-12-17 and 167 rows. 10.15: the prototype's life.reboot.agent and life.reboot.shell now match the deck, and its COPY gains life.crash.log.nohome. 12.2: scene H draws Restart Terminals' warning as a second handover case from the life.handover.title, .body and .confirm rows, walked in light and dark. 10.13: the spec's 6.3 resume decision says the line is typed before the profile is read, so a profile that reads stdin takes it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c6c0910c
kind: update
occurred_at: 2026-12-17T12:50:20.987Z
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
id: evt_702ba4b5
kind: update
occurred_at: 2026-12-17T12:50:26.335Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_24360905.added
    to: "10.11a Terminals: copy review of life.crash.resume.failed (new in 10.11: the toast after Resume {agent} when the host could no longer resume the agent and started a plain shell); needs the user's approval before the flag lifts"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2cc2e3f7
kind: update
occurred_at: 2026-12-17T12:50:31.346Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_24360905.moved
    from: "75"
    to: "59"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8e561e7c
kind: update
occurred_at: 2026-12-17T13:03:19.577Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3603f69c.checked
    from: "false"
    to: "true"
  - field: checklist.ck_26735c89.checked
    from: "false"
    to: "true"
  - field: checklist.ck_bef9c03a.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ada2e1aa
kind: update
occurred_at: 2026-12-17T13:09:17.981Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5eda6dd8.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_654f9abf
kind: update
occurred_at: 2026-12-17T13:09:18.087Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_db6d228c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_68f8e5ae
kind: update
occurred_at: 2026-12-17T13:09:18.170Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9a2bc65e.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6b22fb83
kind: update
occurred_at: 2026-12-17T13:09:18.409Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_71f8812a.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_cf51c807
kind: update
occurred_at: 2026-12-17T13:09:26.001Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5058b96e.added
    to: "16.1 #162 Optional: two code comments still call copy unapproved that this PR records as approved (apps/desktop/src/terminalClose.ts:136-138 \"not yet approved (checklist 7.1a)\", apps/desktop/src/TerminalBanner.tsx:13 \"for review in 6.3a\")"
  - field: checklist.ck_33e575f4.added
    to: "16.2 #162 Nit: docs/specs/LC-291a-terminals.md:590 runs to ~100 columns where the paragraph wraps at ~76"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1213c5b6
kind: update
occurred_at: 2026-12-17T13:13:29.571Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5c9d5120.added
    to: "15.1 #161 Optional: note_held holds the terminals lock while Records::note saves to disk (two sync_all fsyncs), so every Input/Resize/Attach/List in every terminal waits behind each agent status change; take the records lock under the terminals lock, release terminals, then note and save, or quote a perf:terminal typing run during agent events (terminal-host/src/host.rs:611-616)"
  - field: checklist.ck_d623b36b.added
    to: "15.2 #161 Consider: older_host_answers() treats one timed-out hello as \"no older host\", so a single stall makes connect return handover_failed while the state is NotTried and the webview offers Restart Terminals; skip the handover only when the socket is Gone or served by this version, else fall through to try_hand_over (src/terminal/client.rs:607, :667-680)"
  - field: checklist.ck_7ac6a017.added
    to: "15.3 #161 Nit: create_in_place takes a public NewTerminal.cli_dir and always overwrites it, so both callers pass cli_dir: None (src/terminal/client.rs:244-251)"
  - field: checklist.ck_91fcd1e7.added
    to: "15.4 #161 FYI: replace() carries a resumed record onto the new terminal outside the terminals lock, so a Stop in that window can bring the record back, the same race as 10.1 on a narrower path; pre-existing (terminal-host/src/host.rs:681-684)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_45013147
kind: update
occurred_at: 2026-12-17T13:17:51.696Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3332f123.added
    to: "14.1 #163 Consider: the flag that lands focus after Restart Terminals clears only when every reconnecting terminal finishes or the handover fails again; a terminal whose project is gone from projects waits forever (terminalLifecycle.ts:969-972), so the flag can stay set and move focus at a later empty reconnecting set; clear it once the person moves focus after the confirm, or when the restart's own batch has started (apps/desktop/src/App.tsx:531-553)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_aa867fdf
kind: update
occurred_at: 2026-12-17T13:17:51.739Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f1690f0b.added
    to: "14.2 #163 FYI: ⌘T, split or restart pressed before the terminal store is read now waits for it with nothing on screen; a local read that both paths end, so the delay is tiny (apps/desktop/src/terminalLifecycle.ts:303)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b1dfd3d6
kind: update
occurred_at: 2026-12-17T13:19:22.453Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_30ce6a92.added
    to: "12.8 #160 Optional: the late re-judgement's external-only guard is untested; without it terminal-host rows would be reclassified and drop out of hostFindings, and --self-test-classify still passes; add a host row and a loopback row to the late-judgement case (network-audit.mjs:501)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ae2afb8a
kind: update
occurred_at: 2026-12-17T13:19:22.509Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ad69765a.added
    to: "12.9 #160 Consider: refreshSanctionedAddresses is fired every 500ms unawaited and dns.lookup runs on libuv's 4-thread pool, so slow DNS can queue lookups and delay the final awaited refresh; skip a refresh while one is in flight (network-audit.mjs:475, :961)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_10d37383
kind: update
occurred_at: 2026-12-17T13:31:10.055Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4af4bcd6.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

7.2b: .settings-panel was placed at grid-area 1 / 3, the right-hand column of the three-column shell; the rail's has-rail grid adds a fourth column, so the third became the board's and the board, drawn later in the same cell, took every click. Fixed by placing it in the last column (1 / -2); a11y:audit:terminals A22 now asks elementFromPoint whether Settings' controls, and Updates → Check now, are what is drawn where they stand. Confirmed by hand on a fresh build:app:terminals bundle.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_00bd4b98
kind: comment
occurred_at: 2026-12-17T13:31:10.095Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

7.2c, found while confirming 7.2b (not fixed there): the blank window is a TypeError, 'Attempted to assign to readonly property', thrown from @xterm/addon-webgl (addon-webgl.mjs:100, a compiled TypeScript namespace doing r.toString = …). tauri.conf.json sets freezePrototype: true, so Object.prototype.toString is non-writable and the assignment throws; with no error boundary React unmounts the whole tree. It reproduces in npm run dev, and at launch whenever terminals.json holds a terminal, even with selected: null. The WebKit audits never freeze prototypes, which is why none of them goes red.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_998e31b0
kind: update
occurred_at: 2026-12-17T15:35:03.918Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_603f4c3f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

7.2c: confirmed, and wider than first noted. Both @xterm/xterm (xterm.mjs) and @xterm/addon-webgl compile VS Code's KeyCodeUtils namespace, which does o.toString = s on a plain object as the module evaluates; under Tauri's freezePrototype that assignment throws (the override mistake), the lazy terminal chunk fails to load, React.lazy rethrows and with no error boundary the window goes blank. freezePrototype stays on. A Vite plugin (apps/desktop/frozenPrototype.ts, in the app's and the perf harness's configs) rewrites each such assignment in the @xterm modules into Object.defineProperty, keeps them out of dev pre-bundling so npm run dev is rewritten too, and fails the build on any assignment to an Object.prototype name it could not rewrite. frozenPrototype.test.mjs loads the real modules in a child Node behind Tauri's own Object.freeze(Object.prototype): as shipped they throw, rewritten they load. a11y:audit now freezes the prototype in every page, as Tauri does; with the plugin taken out, a11y:audit:terminals goes red on A11-A21 (focus=body, no pane), with it all pass. No error boundary was added: the spec has no state or copy for a failed terminal surface; left as a follow-up.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0c1e6846
kind: update
occurred_at: 2026-12-17T15:39:38.436Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6eeb1993.added
    to: "13.1 #165 Optional: the terminal surface has no error boundary, and the follow-up is only prose (ticket.md:4046) with no item or ticket tracking it; any other failure of the lazy terminal chunk (network or parse error, the next library to hit the override mistake) still unmounts the whole tree and blanks the window; decide the missing state and copy, then contain it"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3aa93a26
kind: update
occurred_at: 2026-12-17T15:39:38.480Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_06332b8c.added
    to: "13.2 #165 Consider: the rewrite's lookbehind (?<=^|[;{}\\s]) also accepts whitespace, so 'return o.toString=s;' or 'a = o.toString=s;' would be rewritten too and silently change value, since Object.defineProperty returns the object, and LEFTOVER would not catch it; drop \\s (or allow only \\n) so those fall through to the refusal; latent on an xterm upgrade, not a current bug (frozenPrototype.ts:52-58)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e43c62e0
kind: update
occurred_at: 2026-12-17T15:39:38.526Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_831db4b8.added
    to: "13.3 #165 Nit: { code: rewritten, map: null } tells Rollup the code did not move, but the rewrite lengthens a line of a minified one-line module, so dev source-map columns for xterm frames are off; use this.getCombinedSourcemap() or MagicString if it ever matters (frozenPrototype.ts:101)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bff0a022
kind: update
occurred_at: 2026-12-17T15:39:45.308Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6eeb1993.moved
    from: "89"
    to: "81"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_db5d766e
kind: update
occurred_at: 2026-12-17T15:39:45.354Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_06332b8c.moved
    from: "90"
    to: "82"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_07876172
kind: update
occurred_at: 2026-12-17T15:39:45.394Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_831db4b8.moved
    from: "91"
    to: "83"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_27888742
kind: update
occurred_at: 2026-12-18T05:05:59.330Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_45c9bc5d.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7510a506
kind: update
occurred_at: 2026-12-18T05:05:59.369Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7ac6a017.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_de8eb242
kind: update
occurred_at: 2026-12-18T05:05:59.409Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5058b96e.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e8fef1f3
kind: update
occurred_at: 2026-12-18T05:05:59.447Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_33e575f4.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7676e292
kind: update
occurred_at: 2026-12-18T05:35:07.903Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e4f75a5e.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.5b checked by hand in the dev app (terminals on) with the Japanese Romaji IME, 2026-12-18. Return: typing nihon showed 日本 underlined; the first Return only committed the candidate and the highlight stayed on match 1; the next Return stepped to the next match and ⇧Return stepped back. Esc: toukyou showed 東京 underlined (live conversion); the first Esc took it back to とうきょう and the second cleared the field, with the bar open after both; only the third Esc, with nothing being composed, closed the bar. Passes.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6240abaa
kind: update
occurred_at: 2026-12-18T06:05:46.457Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d77a6222.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.6a checked by hand in the dev app (terminals on), 2026-12-18. ⌘W on Board: nothing happens and the window stays open. No beep is heard, and the user accepts silence (story 62 asks only that nothing happens), so no beep is to be added. Close Window: File → Close Window shows no shortcut. With the window minimised by ⌘M and LongClaw still active, File → Close Window does nothing: the app keeps running and the window stays in the Dock. ⌥⌘Q: the app menu shows Quit and Stop All Terminals ⌥⌘Q directly under Quit LongClaw. With nothing running it quits at once. With Claude Code running, it asks 'Quit and stop all terminals?' and lists '✳ Claude Code · claude' above the ⌘Q note. Cancel leaves the app and the terminal running. The menu item opens the same dialog, and Quit and Stop exits; on relaunch no terminal comes back. ⌘Q, by contrast, leaves the terminals running, and they are there after relaunch. Passes.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_59d7386e
kind: update
occurred_at: 2026-12-18T06:11:01.762Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d623b36b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bea6c5a1
kind: update
occurred_at: 2026-12-18T06:11:01.871Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3332f123.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_68da9d86
kind: update
occurred_at: 2026-12-18T06:11:01.929Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5c9d5120.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_42c7b805
kind: update
occurred_at: 2026-12-18T06:11:01.974Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_91fcd1e7.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fd5c8bc5
kind: update
occurred_at: 2026-12-18T06:17:38.717Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7f42bd68.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.7b checked by hand in the dev app (terminals on), 2026-12-18, on this repo's own board. Bug 1pt (LC-268q): a bug glyph in its label colour, then 1pt. Chore 3pt (LC-269s): a wrench, then 3pt. Points with no type (LC-261h): the row starts at 1pt with no gap, then 0/6 and an empty pie; its labels row sits below. Feature 3pt, done (LC-256a): a star, 3pt and 38/38 with no pie, then three labels shortened to fit. A card with a status row and labels is taller only by the extra row, and nothing clips. Changing a type to docs, or to a type the project names itself, draws the page glyph and the diamond. The type name's tooltip (title) did not show on hover; the user accepted this and skipped it, since the icon carries the name in its aria-label (card.type.aria). Passes.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_dff5a2e0
kind: update
occurred_at: 2026-12-18T06:41:26.240Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ac936b7e.checked
    from: "false"
    to: "true"
  - field: checklist.ck_791ddfe4.added
    to: "3.7c Terminals: bring perf:board back within budget with the terminals flag on — at 5,000 tickets scroll's median is 23 ms against the floor's 18 + 4, and scroll's and ArrowDown's p95 are 36–38 and 30–31 ms against 18–19 and 15 with the flag off; the list and the 600-ticket floor are unaffected, so look for work that grows with the ticket count"
-->
### Claude Code updated this ticket

3.7a re-run at 60 Hz with Low Power Mode off (frame_ms=17 on every run), 2026-12-18, WebKit 26.5, LONGCLAW_TERMINALS=1, 5,000 tickets; the floor is the 600-ticket run. p50 / p95 / max in ms, floor p50 / p95 after.

perf:list, flag on, within budget: ArrowDown 14 / 16 / 27 (14 / 24); scroll 17 / 18 / 20 (17 / 19); filter 16 / 24 / 26 (16 / 24); external write → paint 15 / 16 / 20 (15 / 16).

perf:board, flag on, OVER BUDGET on scroll, three runs alike: ArrowDown 14 / 30–31 / 33–46 (13 / 14–15); scroll 23 / 36–38 / 45–46 (18 / 19–20); filter 15–16 / 26–27 / 29–31 (16 / 25); external write → paint 14–15 / 15–16 / 23–27 (15 / 16–18). Scroll's median is 23 against the floor's 18 + 4.

perf:board, flag off, same machine and build, two runs, within budget: ArrowDown 14 / 15 / 16–17; scroll 18 / 18–19 / 19–20; filter 15 / 30–33 / 34–35; external write → paint 15–16 / 16–17 / 22–23. So the flag costs the board about 5 ms on scroll's median and doubles scroll's and ArrowDown's p95; the list is untouched. The 600-ticket floor is the same with the flag on or off (scroll 18 / 19), so the cost grows with the ticket count rather than with the card's markup. 3.7c follows it up.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bd17cf5a
kind: update
occurred_at: 2026-12-18T06:41:26.293Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_791ddfe4.moved
    from: "92"
    to: "24"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1087350a
kind: update
occurred_at: 2026-12-18T06:41:26.331Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_791ddfe4.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.7c done, 2026-12-18. The cost was the project rail's scroller, not the card rows and not the ticket count. Bisected over perf:board's scroll with the flag on: the card rows forced off (CARD_ROWS false) still 22 / 41; the board's terminalMenu prop removed 22 / 38; the rail swapped for an empty .project-rail 18 / 19; the rail with no projects 18 / 19. The rail never re-rendered or mutated during a scroll (5 renders at load, none after; a MutationObserver saw nothing under it), so the cost was WebKit's alone: a run with CSS injected at load showed .rail-list's overflow-y: auto is what costs, and overflow: visible, contain: paint or will-change: transform each took scroll back to 17 / 19. The fix is contain: paint on .rail-list (styles.css), which keeps the rail scrolling and changes nothing drawn, since a scroller already clips at the same edge. Correction to 3.7a: the 600-ticket floor looked unaffected because its first column runs out after 35 scroll frames, not because the cost grows with the ticket count.

After, at 60 Hz, 5,000 tickets, p50 / p95 / max (floor p50 / p95). perf:board, flag on, two runs, within budget: ArrowDown 14 / 16 / 17–19 (13–14 / 15–16); scroll 18 / 20 / 20–28 (18 / 19); filter 15 / 29–31 / 34–37 (16 / 27–29); external write → paint 14 / 16 / 23–25 (15 / 17–18). perf:list, flag on, within budget: ArrowDown 14 / 18 / 25 (14 / 19); scroll 17 / 20 / 23 (17 / 19); filter 15 / 25 / 28 (16 / 25); external write → paint 14 / 16 / 20 (14 / 17). perf:board, flag off, unchanged: ArrowDown 14 / 16 / 20; scroll 17 / 20 / 20; filter 15 / 31 / 32; external write → paint 16 / 17 / 25.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_252f6876
kind: update
occurred_at: 2026-12-18T06:50:06.300Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_54bb3f93.added
    to: "17.1 #171 FYI: two simultaneous resume requests for the same old terminal both resume the agent in two shells, only one keeping the record; pre-existing, unreachable today since the crash banner offers each record once (terminal-host/src/host.rs:716-731)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_db7d7ec6
kind: update
occurred_at: 2026-12-18T07:00:58.246Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_54bb3f93.text
    from: "17.1 #171 FYI: two simultaneous resume requests for the same old terminal both resume the agent in two shells, only one keeping the record; pre-existing, unreachable today since the crash banner offers each record once (terminal-host/src/host.rs:716-731)"
    to: "17.1 #171 FYI: two simultaneous resume requests for the same old terminal both resume the agent in two shells, only one keeping the record; pre-existing, unreachable today since the crash banner offers each record once (terminal-host/src/host.rs, Host::replace)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_05628a75
kind: update
occurred_at: 2026-12-18T07:10:49.217Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_24360905.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

10.11a: the user approved the copy 2026-12-18 as written for life.crash.resume.failed ("{agent} couldn't be resumed, so this terminal has a new shell instead.").
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e9a0bbfb
kind: update
occurred_at: 2026-12-18T07:11:32.655Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: checklist.ck_d0b99a40.checked
    from: "false"
    to: "true"
-->
### Codex updated this ticket

4.3a done. At 60 Hz (17 ms median frame), perf:terminal with 20 panes painted the shown pane in 320 ms against 1,070 ms before the change. All 20 drew in 1,102 ms. The trace now checks that no hidden pane attaches before the shown pane parses its snapshot.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_46f5c81a
kind: update
occurred_at: 2026-12-18T07:22:35.127Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4e9e803b.checked
    from: "false"
    to: "true"
  - field: checklist.ck_f9fca60d.checked
    from: "false"
    to: "true"
  - field: checklist.ck_f0913d69.checked
    from: "false"
    to: "true"
  - field: checklist.ck_30ce6a92.checked
    from: "false"
    to: "true"
  - field: checklist.ck_ad69765a.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f6215a9e
kind: update
occurred_at: 2026-12-18T07:24:45.196Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_bbeeeeff.added
    to: "17.2 #171 Optional: a newer build's host whose hello stalls once is still handed over to an older build — nothing_to_hand_over checks the version only when a hello answers and falls back to probe == Gone on a stall; refuse hello.protocol_version > PROTOCOL_VERSION in handoff::receive (terminal-host/src/handoff.rs:211-217) and soften the 'never' in the doc comment (src/terminal/client.rs:696-708)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f4b35b2e
kind: update
occurred_at: 2026-12-18T07:24:45.237Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9db4ad59.added
    to: "17.3 #171 Nit: the comment in hand_over ('Only a socket proven gone or served by this build says so') is stale since a newer host answering also means nothing to hand over (src/terminal/client.rs:636-638)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5fdb70d2
kind: update
occurred_at: 2026-12-18T07:27:10.052Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_87bf6840.added
    to: "18.1 #175 Consider: audit:network --terminals teardown sleeps a fixed 3s after SIGTERM and never confirms the app exited before booting out the host labels; a future graceful-quit handler slower than 3s would bring back 12.4's race unseen; wait for the child's exit event bounded by 3s and warn when it does not come (apps/desktop/perf/network-audit.mjs:1150-1153)"
  - field: checklist.ck_0bcaf9b4.added
    to: "18.2 #175 Nit: assert_shell_lost also passes on the adoption row alone, which fails on receiver regressions unrelated to the staged close-before-send; both quoted runs failed on the shell row, so the assert could require it alone (apps/desktop/src-tauri/terminal-host/tests/terminal_probe.rs:777-782)"
  - field: checklist.ck_97ea763f.added
    to: "18.3 #175 FYI: the 12.8 late-judgement loopback row stays loopback with or without the external-only guard, so only the host row tests it; fine as a whole-sample fixture (apps/desktop/perf/network-audit.mjs:699-702)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d4f80495
kind: update
occurred_at: 2026-12-18T07:45:11.607Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: checklist.ck_752c47b4.checked
    from: "false"
    to: "true"
-->
### Codex updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_44c73415
kind: update
occurred_at: 2026-12-18T07:53:16.661Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1eb085b6.added
    to: "17.4 #171 Optional: the 14.1 landing's ignore-focus-inside-a-dialog rule is untested (replacing it with false keeps App.rail.test.tsx green) and [role=\"dialog\"] matches every dialog, not just the restart warning; scope it to the warning and add a test that tabs to the warning's Cancel between confirm and answer (apps/desktop/src/App.tsx:556-560)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4c854810
kind: update
occurred_at: 2026-12-18T10:24:59.065Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_54bb3f93.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8c64a5d7
kind: update
occurred_at: 2026-12-18T10:24:59.161Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_bbeeeeff.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b3c49d6d
kind: update
occurred_at: 2026-12-18T10:24:59.222Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9db4ad59.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0be1a84a
kind: update
occurred_at: 2026-12-18T10:24:59.273Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1eb085b6.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_51b8fb3a
kind: update
occurred_at: 2026-12-18T10:55:49.796Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e78d6ae6.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

10.5 checked on a real install, 2026-12-18, Grok 1.0.112. Grok runs the user-level Claude Code hooks: grok inspect, run from a folder with no project config, lists 13 hooks marked 'user [claude]' from ~/.claude/settings.json, and a load error that names that file; Harness Compatibility shows claude → hooks on (default). Hooks wait for folder trust in an interactive session. So LongClaw's Claude Code hook fires inside Grok as --agent claude, as the spec feared. The guard holds: ~/.grok/bin/grok is a native arm64 Mach-O, not node or bun, and run in a pty its TUI leads the tty's foreground process group (pid = pgid = tpgid) with argv 'grok'. KERN_PROCARGS2 therefore reads grok, Agent::of_command names Grok, and reports_on refuses the Claude event while Grok's own is believed. The spec's two open-question passages are settled with this. Not run end to end in a LongClaw terminal, since a debug build would install hooks into the real home. Also not seen: whether a Grok tool call ever takes the foreground group, in which case a Claude event fired then would be believed.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fe7ea63e
kind: update
occurred_at: 2026-12-18T10:55:49.832Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6b05ecc8.added
    to: "19.1 Agents: the running agent's own mark leads the terminal row, the terminal header and the palette's Tabs row, the terminal glyph otherwise (ticket § Agent integration, spec story 52; never built: TerminalList.tsx always draws ›_). Known from the foreground process, with no hook needed, so it shows in a ticket terminal whose name is fixed. Match past an interpreter: codex and gemini run as node …/codex.js and node …/gemini.js, so the first word of argv is node (protocol.rs Agent::of_command reads only that word, so reports_on cannot name them either). One table, easy to extend, per agent: id, display name, the command names and script names that identify it, and its mark as SVG. Start with Claude Code, Codex, Grok, Gemini CLI, Antigravity (agy), Cursor (cursor-agent), OpenCode, MiniMax, DeepSeek, GitHub Copilot CLI, Amp, Aider, Qwen Code, Goose, Crush, Factory Droid and Kiro; check each command name against a real install or its docs. Modelled on Orca, which swaps the row icon for the agent's while it runs"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_37208f20
kind: comment
occurred_at: 2026-12-18T10:55:49.867Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

19.1 added at the user's request, 2026-12-18, after Grok in a ticket terminal showed no sign of running. Three causes, none of them Grok's own. First, the agent mark was never built. Second, the dev app installed no hooks without LONGCLAW_DEV_AGENT_HOOKS=1 (10.4; reversed by 19.2), so no agent got a status. Third, a ticket terminal's name is fixed as KEY · title and never takes an agent's title. Grok does set one (OSC 0 'grok'), as Claude Code sets '✳ Claude Code'.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_cd118b8a
kind: update
occurred_at: 2026-12-18T10:56:22.839Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3e3c1aa9.added
    to: "19.2 Agents: npm run dev installs the agent hooks by default, pointed at its own target/debug/longclaw, reversing 10.4's default; LONGCLAW_DEV_AGENT_HOOKS=0 opts out (hooks.rs hook_target, CONTRIBUTING.md, spec § Agents)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_81cb64a9
kind: update
occurred_at: 2026-12-18T10:56:22.900Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3e3c1aa9.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

19.2 at the user's request, 2026-12-18: a dev build should show the agents' statuses, as the installed app does. The trade-off 10.4 avoided is accepted. Hooks from a worktree point at its target/debug/longclaw, so they are stale once the worktree is deleted, until the next launch of any copy (the installed app, or another npm run dev) points them at its own.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9e361827
kind: update
occurred_at: 2026-12-18T10:58:05.769Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9df3b679.added
    to: "19.3 Terminals: the automatic name is the command alone (zsh, npm run dev), not {dir} · {command}; the folder names a terminal only when there is no command (term.name.auto, terminalNames.ts)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1dad1f1d
kind: update
occurred_at: 2026-12-18T10:58:05.830Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9df3b679.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

19.3 at the user's request, 2026-12-18: the 'longclaw · ' prefix takes the sidebar's width and adds nothing, since a project's terminals nearly always sit in the project's own folder. term.name.auto becomes {command}, approved by the user. The deck row, the spec's story 23, copy-guidelines.md's middle-dot example and the prototype's copy object are updated to match. A title still wins over the command, and a given or ticket name is still fixed. Two terminals running the same command now share a name; renaming one tells them apart.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1e47fed6
kind: update
occurred_at: 2026-12-18T11:07:43.920Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3366b908.added
    to: "20.1 #178 Optional: settle marks the handover Failed when an older host answers handoff: true (still handing off), so after try_hand_over's 30 s timeout Restart Terminals is offered and its retire boots out a receiver mid-adoption; require handoff: false on the Failed arm so (older, handoff: true) is Unsettled, and optionally stay Unsettled while the timed-out receiver has not ended; pre-existing on main (src/terminal/client.rs, HostClient::settle)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_568e7779
kind: update
occurred_at: 2026-12-18T11:07:43.957Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_45f98ce1.added
    to: "20.2 #178 Nit: a_recheck_that_meets_this_versions_host_is_a_handover drives the receiver-ended-and-abandoned path, where handed_over() is a no-op since abandon_receiver cleared receiving (launchd.rs), not the try-timed-out path the this-version arm exists for; drive the timeout path instead (src/terminal/client.rs tests)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2d0579d0
kind: update
occurred_at: 2026-12-18T11:46:07.370Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6b05ecc8.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

19.1 done, 2026-12-18. One table, apps/desktop/src/agents.tsx: per agent an id, display name, command names, script names and a mark. agentOf matches the foreground's program by name, and past node, nodejs, bun or python[N.N] to the first non-flag argument, by its file name without .js/.mjs/.cjs/.ts/.py, so node …/bin/codex, node …/gemini.js and python3.12 …/bin/aider are named. The mark leads the terminal row, the header and the palette's Tabs row while something runs; the hook's agent is the fallback when the foreground names none; ›_ otherwise. Agent::of_command (terminal-host protocol.rs) looks past the same interpreters, so reports_on now names Codex and Gemini CLI under node. Marks are LongClaw's own line drawings in currentColor, the prototype's six stand-ins plus ten new, not vendor logos. Commands confirmed on this Mac (which): claude, codex (node script), grok, gemini (node script), agy. From the npm registry's bin field: opencode (opencode-ai), mcode (@minimax-ai/code), copilot (@github/copilot), amp (@ampcode/cli), qwen (@qwen-code/qwen-code), crush (@charmland/crush), droid (@factory/cli). From docs or install scripts: cursor-agent (cursor.com/install, which also links agent, left out as too common a word), aider (aider-chat pyproject scripts), goose (block/goose download_cli.sh), kiro-cli (kiro.dev/docs/cli). DeepSeek left out: it has no first-party CLI, only community ones.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b5063d94
kind: update
occurred_at: 2026-12-18T11:48:40.674Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: checklist.ck_3366b908.checked
    from: "false"
    to: "true"
-->
### Codex updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_574bd021
kind: update
occurred_at: 2026-12-18T11:52:26.200Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_eb643e77.added
    to: "21.1 #179 Optional: goose (pressly/goose migrations), copilot (AWS Copilot CLI) and amp (Amp editor) are also common non-agent commands, so running them shows the agent's mark; keep, narrow or drop each and record why (apps/desktop/src/agents.tsx:145,159,189)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d58b2817
kind: update
occurred_at: 2026-12-18T11:52:26.242Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d441caa9.added
    to: "21.2 #179 Nit: the scripts field repeats commands on every row but Crush, since agentOf already matches script names against commands; keep only the extra names like run-crush (agents.tsx:33,276)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bb33b9f9
kind: update
occurred_at: 2026-12-18T11:52:26.286Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4525eb06.added
    to: "21.3 #179 Nit: Rust and TS accept slightly different python interpreter names although the doc comment says they read argv the same way (protocol.rs:435, agents.tsx:249)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f83f3fa4
kind: update
occurred_at: 2026-12-18T11:52:26.323Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1cb08c42.added
    to: "21.4 #179 FYI: DeepSeek is left out of the agent table because it has no first-party CLI; add it only once one exists"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5990a1ef
kind: update
occurred_at: 2026-12-18T11:52:26.360Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_44c8ec50.added
    to: "21.5 #179 FYI: only the first non-flag argument is checked, so python -W ignore -m aider or node -r dotenv/config …/codex.js fall back to the hook's agent or the terminal glyph (agents.tsx agentOf)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fa8f78b2
kind: update
occurred_at: 2026-12-18T12:43:17.262Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_eb643e77.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b4757793
kind: update
occurred_at: 2026-12-18T12:54:14.271Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9d3c76cc.added
    to: "22.1 #183 Consider: Amp's takes tests a flag for /, . or ~ too, so amp --settings-file=~/x loses the mark; count a first word starting with - as Amp's, and note that a dot-less path (amp Makefile) keeps it (apps/desktop/src/agents.tsx:184)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_99a030dc
kind: update
occurred_at: 2026-12-18T12:54:14.314Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_210de00b.added
    to: "22.2 #183 FYI: GOOSE is an allowlist that follows block/goose's cli.rs, so a new Goose subcommand loses the mark without a failing test; say so in the row's comment and update the list when Goose adds one (apps/desktop/src/agents.tsx:287)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fbc49d7b
kind: update
occurred_at: 2026-12-18T13:19:18.782Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d441caa9.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6d1d1be6
kind: update
occurred_at: 2026-12-18T13:30:18.727Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4525eb06.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d71adf5d
kind: update
occurred_at: 2026-12-18T13:39:46.534Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2cd612a2.added
    to: "22.3 #188 Nit: of_command's doc comment links to the private is_interpreter, which cargo doc warns on (rustdoc::private_intra_doc_links); drop the link brackets (terminal-host/src/protocol.rs:357)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_dd59d2fa
kind: update
occurred_at: 2026-12-18T13:44:37.035Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1cb08c42.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

21.4 done, 2026-12-18. DeepSeek stays out of the agent table, with the reason recorded beside it in apps/desktop/src/agents.tsx. DeepSeek now publishes a first-party CLI: dsh, DeepSeek Harness (github.com/deepseek-ai/deepseek-harness, npm @deepseek-ai/dsh, bin dsh -> lib/bin.js, 0.3.0-rc.4, a developer preview). It is browser-first (dsh web), and its shipped profiles are web, headless, acp, sdk, sdk-preset, sdk-minimal and cua-mcp (docs/cli-help.md, packages/util/official-bundles/README.md), with no interactive terminal profile; add it once one ships. dsh is also the old distributed shell, so a future row needs a takes narrowing. deepseek-ai/dsh-superagent-prototype calls itself not an official product. Community CLIs are excluded as not first-party: deepcode (@vegamo/deepcode-cli), deepseek-tui (Hmbown/DeepSeek-TUI), deepseek (PyPI deepseek-agent).
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4ff73410
kind: update
occurred_at: 2026-12-18T13:45:13.704Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: checklist.ck_45f98ce1.checked
    from: "false"
    to: "true"
-->
### Codex updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_51ae3cfe
kind: update
occurred_at: 2026-12-18T13:53:50.038Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_145add85.added
    to: "22.4 #189 Nit: the ticked 21.4 still says DeepSeek is out because it has no first-party CLI, which #189 showed is no longer true; reword it to the real reason, that dsh has no interactive terminal mode yet (ticket.md, item 21.4)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9094f875
kind: update
occurred_at: 2026-12-18T13:57:20.624Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_44c8ec50.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

21.5 done, 2026-12-18, option (a): the limit is documented and pinned rather than handled. agentOf (apps/desktop/src/agents.tsx) and Agent::of_command (terminal-host/src/protocol.rs) read only the first argument after an interpreter that is not a flag, so a flag's value given as its own word (python -W ignore -m aider, node -r dotenv/config …/codex.js) is taken for the script and the line names no agent; --require=dotenv/config, one word, is skipped. Both doc comments now say so and why: which flags take a value differs per interpreter and version, and a missed agent only falls back (the hook's agent or the terminal glyph, and reports_on believes the hook), where a wrong one would be shown or would make reports_on refuse a true report. The cases are a new flagValuesNotSkipped list in src-tauri/tests/fixtures/interpreters.json that both suites read, each checked as recognised without its flag and unrecognised with it. Handling the flags would change this to a per-interpreter table of value-taking flags kept identical on both sides.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ac968ace
kind: update
occurred_at: 2026-12-18T14:06:09.388Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e4889022.added
    to: "22.5 #191 Nit: agentOf's doc comment calls the Rust side is_interpreter's caller in protocol.rs; name Agent::of_command, as the Rust comment names agentOf (apps/desktop/src/agents.tsx:342)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3d8a2848
kind: update
occurred_at: 2026-12-18T14:40:14.010Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1cb08c42.text
    from: "21.4 #179 FYI: DeepSeek is left out of the agent table because it has no first-party CLI; add it only once one exists"
    to: "21.4 #179 FYI: DeepSeek is left out of the agent table because dsh, its CLI, has no interactive terminal mode yet; add it once it has one"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ae75451f
kind: update
occurred_at: 2026-12-18T14:40:14.053Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9d3c76cc.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_50047220
kind: update
occurred_at: 2026-12-18T14:40:14.094Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_210de00b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_065f431b
kind: update
occurred_at: 2026-12-18T14:40:14.132Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2cd612a2.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2183c0a1
kind: update
occurred_at: 2026-12-18T14:40:14.168Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_145add85.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1404691a
kind: update
occurred_at: 2026-12-18T14:40:14.204Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e4889022.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a6fcb6ba
kind: update
occurred_at: 2026-12-18T15:49:14.357Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_06332b8c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b434a7d3
kind: update
occurred_at: 2026-12-18T15:52:14.275Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_97ea763f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

18.3 accepted 2026-12-18. A missing guard can only change a row whose kind was assigned outside classify(). Of the rows here, that is only the host row, so the host row is the only one that can catch it. Loopback comes from classify() itself, so re-running classify() leaves it loopback either way, which makes that row filler for a realistic sample (network-audit.mjs:698-701). The comment there now also says that a future kind assigned outside classify() needs its own row in the fixture.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d8e9b274
kind: update
occurred_at: 2026-12-18T15:54:48.323Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f1690f0b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

14.2 accepted 2026-12-18. The wait is for one local file read (terminal_store_read), and both of its outcomes release it (terminalLifecycle.ts:458 and :469), so ⌘T, a split or a restart pressed at launch is held back for milliseconds at most. The read has no timeout: if the command ever hung, those actions would do nothing until relaunch. Nothing in a file read hangs today, so 9.2's guarantee that a new id never collides with a stored row is worth it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d4ee073c
kind: update
occurred_at: 2026-12-18T15:56:29.752Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7c067195.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

11.4 accepted 2026-12-18. The tool-use hook has to see every tool call: it clears needs-you once a permission is approved (10.6), and any tool can be the one that asked, so a matcher would either leave the bell stuck after some tool or list them all. Outside LongClaw the hook is a process spawn that exits at once (hook.rs:332). Inside LongClaw it adds one local socket round trip, and PATIENCE (1 s) is only the ceiling for a wedged host. The adapter's events doc in hooks.rs now says why there is no matcher.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a9bd0260
kind: update
occurred_at: 2026-12-18T16:10:14.002Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_831db4b8.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

13.3 fixed 2026-12-18. The transform now rewrites in place with MagicString and returns its map (hires: boundary), so columns after a rewrite map back to xterm's own source in npm run dev. Release builds set no build.sourcemap, so they were never affected. magic-string 0.30.21, already in the tree through vitest, is now a direct devDependency. frozenPrototype.test.mjs checks the mapping on a fixture and on the installed @xterm/xterm and @xterm/addon-webgl, and all three tests go red with an identity map in place of the real one.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9ffe6d54
kind: update
occurred_at: 2026-12-18T16:33:36.514Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e1a59042.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

10.12 accepted 2026-12-18, unreproduced. resumableTerminals() is asked once when a shell goes with a crashed host (offerResume, terminalLifecycle.ts), and the host offers a record only once the old shell's pid and start time are gone (records.rs:85), so a shell still exiting from its SIGHUP at that moment may get no Resume {agent}. Nobody has seen it, the app can't tell "still exiting" from "no agent" to retry selectively, and the banner still offers Restart Shell. Reopen as a bug with a reproduction if it ever shows.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0788d94c
kind: update
occurred_at: 2026-12-18T16:39:54.728Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a35564d6.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

10.10 fixed 2026-12-18. The review's resume: false was not possible as written: the store did not record stopped, and a new shell given the id would have retired the agent's record. The terminal store now keeps each project's stopped panes (store.rs ProjectTerminalState.stopped, omitted when empty, so a pre-10.10 build reads and ignores it). A launch brings a pane stored stopped back stopped, with the host's Resume {agent} offer, and relaunches only the rest. A pane that could not be started again (unstarted) is not written as stopped, and Restart Terminals still starts everything again. Spec § Resume after a reboot says so. Tests: store.rs contract and refusal, terminalStore.test.ts, and two terminalLifecycle.test.ts cases, each red with its half of the fix removed.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e1fd2866
kind: update
occurred_at: 2026-12-18T16:42:10.043Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0bcaf9b4.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2dafd3fc
kind: update
occurred_at: 2026-12-18T17:00:37.835Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_87bf6840.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_eca563c5
kind: comment
occurred_at: 2026-12-18T17:08:26.981Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Correction to two reasons recorded 2026-12-18 (review of #201, item 7). 14.2: the two storeRead.settle() calls were at terminalLifecycle.ts:460 and :470 on main, not :458 and :469; on this branch they are in the store read's success and failure handlers of the launch effect. 10.12: the liveness check that holds a resume back while the old shell is alive is AgentRecord::resume in terminal-host/src/records.rs (:103-105), not records.rs:85, which is the status_group field.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e301840f
kind: comment
occurred_at: 2026-12-18T17:11:04.028Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Precision on the correction above: AgentRecord::resume's liveness check spans terminal-host/src/records.rs:103-106, and status_group is the field at :87.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6f2b2203
kind: update
occurred_at: 2026-12-19T01:55:27.767Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_329bbe89.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

11.3 reproduced on a real install, 2026-12-19, Claude Code 2.1.353 in npm run dev, manual permission mode. Two parallel tools in one message (sleep 15 and a Write) did not show it: the sleep was already finished above the Write prompt and the bell held until the prompt was answered; when the prompt appeared was not timed. A background subagent does overlap. A logging hook beside LongClaw's recorded PostToolUse Agent (main thread, no agent_id) at 06:56:48, Notification permission_prompt at 06:56:54, then PostToolUse Bash with agent_id a166234d… at 06:56:56, 07:03 and 07:09. The bell rang and the subagent's first sleep cleared it to working two seconds later, with the Write prompt still open. Fix: a Claude Code PostToolUse or PostToolUseFailure that carries agent_id is ignored (terminal-host/src/hook.rs). Trade-off: a prompt the subagent itself raises keeps the bell until the main thread's next event (the Agent tool returning, or Stop). Also seen: the permission_prompt Notification arrived about 6s after the turn began, so the bell lags the prompt by Claude Code's own delay.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9d06ba11
kind: comment
occurred_at: 2026-12-19T02:30:11.433Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Agent marks: the stand-ins from the prototype (19.1) read as other things at 14px; Grok's was a circle with a slash, the sign for stop. Settled with the user 2026-12-19: every agent uses its vendor's real mark, monochrome in currentColor. 13 come from Lobe Icons 1.107.0 (MIT, notice in agents.tsx): Claude Code, Codex, Grok, Gemini CLI, Antigravity, Cursor, OpenCode, MiniMax, GitHub Copilot, Amp, Qwen, Goose, Kiro. Aider, Crush and Factory Droid are in neither Lobe Icons nor Simple Icons and keep their stand-ins. Grok's real mark is itself a ring with a diagonal sweep, so it still echoes a slashed circle at 14px.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5471edd9
kind: comment
occurred_at: 2026-12-19T08:39:38.005Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Agent marks, after the user's review of #210: Claude Code uses the Claude spark (Lobe Icons claude), not the Claude Code pixel mark, and Codex uses OpenAI's mark (Lobe Icons openai), not the Codex cloud. Grok's mark is approved as it is.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5976d88c
kind: update
occurred_at: 2026-12-19T20:21:57.552Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c3dae733.checked
    from: "false"
    to: "true"
  - field: checklist.ck_de32316a.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

7.2a run by hand on a terminals-on bundle (npm run build:app:terminals, built after 7.2b, 7.2c and 7.2d landed), audit:network --terminals, offline and then online. Both passed C1-C8.

Offline (Wi-Fi off): 36 lsof and 36 nettop samples; app pid 57418, 3 WebKit helpers, terminal host io.longclaw.terminal-host pid 62641. Connections: 0 external, 0 sanctioned, 0 loopback, 0 listening, 0 from the terminal host. Byte counters zero on every monitored process. Check now showed "can't check for updates", as it should offline.

Online (Wi-Fi on): 135 lsof and 135 nettop samples; app pid 9181, 6 WebKit helpers, terminal host pid 11197. Connections: 0 external, 1 sanctioned, 0 loopback, 0 listening, 0 from the terminal host. The sanctioned one was longclaw-desktop.9181 192.168.1.16:60183->4.186.157.192:443 (ESTABLISHED, github.com, in=15971 out=773 bytes), during launch, so C6 passed.

Accepted with two caveats:
- Restart was not driven in either run. The step was marked, but the launched app was still alive at teardown (appExitedAfterSigterm: true in both records). The harness cannot follow a relaunch anyway: it watches the app it spawned and that app's descendants, so a relaunched app's own process is not monitored, only its new WebKit helpers and the host.
- Online, the terminal ran an agent that was asked a question. Any traffic from it is not in the record by design: the host is watched by its launchd label, and its shells and their children are the person's, not the host's (network-audit.mjs:108-125). The host itself opened no socket and moved no bytes. The second set of 3 WebKit helpers online came from something that started a webview during the run; none had a connection.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ff04a70f
kind: update
occurred_at: 2026-12-19T21:08:12.674Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_16430546.checked
    from: "false"
    to: "true"
  - field: checklist.ck_8a16bcd2.added
    to: "11.6 From 11.5: Grok 1.0.116 sends SessionEnd reason shutdown on /exit, Ctrl+D, Ctrl+C and on a hangup alike (a macOS logout, closing the terminal), so the reason=other guard never holds for it and a logout retires the record the reboot should resume; ignore Grok's SessionEnd as a Codex quit already is, so the record goes when the terminal closes or a shell is back in front (terminal-host/src/hook.rs, the SessionEnd arm of parse)"
  - field: checklist.ck_baef0b4b.added
    to: "11.7 From 11.5: Codex 0.179 runs its hooks in its shared codex app-server --managed-daemon, not in the terminal's process, so the hook has the daemon's environment: no LONGCLAW_TERMINAL_ID or LONGCLAW_TERMINAL_SOCKET, and longclaw terminal agent-event --agent codex does nothing for any event (every capture said terminal=none); a daemon started inside one LongClaw terminal would instead report every Codex session as that terminal. Find another way to tie a Codex event to its terminal, or say Codex has no status"
  - field: checklist.ck_d4008b0e.added
    to: "11.8 From 11.5: Grok also runs the hooks in ~/.claude/settings.json, so in a Grok terminal LongClaw's --agent claude hook fires beside --agent grok and the host hears each event twice, once as Claude Code; Grok's payload carries the snake_case keys too, so the claude parser takes it. Decide which agent the host believes and drop the other"
  - field: checklist.ck_6e6edf59.added
    to: "11.9 From 11.5: Gemini CLI 0.68 runs its SessionEnd hook three times on one /exit, about 30ms apart, the last after Gemini has exited (parent pid 1); check the host takes the repeats as one end"
  - field: checklist.ck_90d61820.added
    to: "11.10 From 11.5: an idle Claude Code session (no prompt yet) has no transcript, so after a logout claude --resume <id> finds no conversation and exits at once, while the terminal says 'Claude Code was resumed in a new one'; its SessionEnd says other, so the record stays and the next relaunch fails the same way. Keep a record only once the session has a transcript, or retire it when the resume exits at once"
-->
### Claude Code updated this ticket

11.5 run by hand on 2026-12-20, terminals-on bundle, with a capture hook beside LongClaw's SessionEnd hook in each agent's config, logging every payload raw. Versions: Claude Code (current), Grok 1.0.116, Codex 0.179.0, Gemini CLI 0.68.0.

(b) The reason each way of quitting sends, in LongClaw terminals:

| | Claude Code | Grok | Codex | Gemini CLI |
|---|---|---|---|---|
| /exit | prompt_input_exit | shutdown | other | exit (fired 3 times) |
| Ctrl+D | prompt_input_exit | shutdown | | |
| Ctrl+C twice at the prompt | prompt_input_exit | shutdown | | |
| Ctrl+C twice mid-turn | prompt_input_exit | shutdown | | |
| Ctrl+C twice from a permission dialog | prompt_input_exit | n/a, bypass mode shows none | | |
| close the terminal | other | shutdown | | |

(a) Logout of macOS at 02:30:46, LongClaw left running, four terminals: Claude Code idle (t3) and mid-turn (t7), Grok idle (t8 or t9) and mid-turn. Both Claude Code hooks ran and sent other, so both records were kept and both were resumed after login (t3's session into t12, t7's into t11, matched by session id). Both Grok hooks ran and sent shutdown, so both records were retired, and after login both terminals said "The shell here stopped while LongClaw was closed, so this is a new one."

Settled:
- Claude Code: the guard is right. A hangup sends other and keeps the record; every deliberate quit sends prompt_input_exit and retires it; closing the terminal sends other, but the close retires the record anyway (host.rs:653).
- Grok: the guard fails. It sends shutdown on a quit and on a hangup alike, so no reason tells them apart and a logout loses the resume (11.6).
- Codex: /exit sends other, so a quit keeps the record as the trade expects. Its hooks do not reach the host at all here (11.7).
- Gemini CLI: /exit sends exit, three times (11.9). Its hangup is unchecked: Gemini would not log in on this machine.
- Antigravity has no SessionEnd, as 6.2 recorded.

Found on the way: Grok runs Claude Code's hooks too (11.8), and an idle Claude Code session does not resume (11.10): t12 showed "Claude Code was resumed in a new one", Claude exited at once (SessionEnd other at 02:32:52) because the session had no transcript, and the record is still in agents.json.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_df9e8bcf
kind: update
occurred_at: 2026-12-19T21:08:17.738Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_8a16bcd2.moved
    from: "115"
    to: "73"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fbeb2eff
kind: update
occurred_at: 2026-12-19T21:08:17.777Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_baef0b4b.moved
    from: "116"
    to: "74"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_79f16033
kind: update
occurred_at: 2026-12-19T21:08:17.815Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d4008b0e.moved
    from: "117"
    to: "75"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_553bbc01
kind: update
occurred_at: 2026-12-19T21:08:17.851Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6e6edf59.moved
    from: "118"
    to: "76"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c71dfc05
kind: update
occurred_at: 2026-12-19T21:08:17.888Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_90d61820.moved
    from: "119"
    to: "77"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0e616057
kind: update
occurred_at: 2026-12-19T21:14:06.661Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_8a16bcd2.removed
    from: "11.6 From 11.5: Grok 1.0.116 sends SessionEnd reason shutdown on /exit, Ctrl+D, Ctrl+C and on a hangup alike (a macOS logout, closing the terminal), so the reason=other guard never holds for it and a logout retires the record the reboot should resume; ignore Grok's SessionEnd as a Codex quit already is, so the record goes when the terminal closes or a shell is back in front (terminal-host/src/hook.rs, the SessionEnd arm of parse)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_408d9286
kind: update
occurred_at: 2026-12-19T21:14:06.706Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_baef0b4b.removed
    from: "11.7 From 11.5: Codex 0.179 runs its hooks in its shared codex app-server --managed-daemon, not in the terminal's process, so the hook has the daemon's environment: no LONGCLAW_TERMINAL_ID or LONGCLAW_TERMINAL_SOCKET, and longclaw terminal agent-event --agent codex does nothing for any event (every capture said terminal=none); a daemon started inside one LongClaw terminal would instead report every Codex session as that terminal. Find another way to tie a Codex event to its terminal, or say Codex has no status"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_539442c0
kind: update
occurred_at: 2026-12-19T21:14:06.749Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d4008b0e.removed
    from: "11.8 From 11.5: Grok also runs the hooks in ~/.claude/settings.json, so in a Grok terminal LongClaw's --agent claude hook fires beside --agent grok and the host hears each event twice, once as Claude Code; Grok's payload carries the snake_case keys too, so the claude parser takes it. Decide which agent the host believes and drop the other"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_735a366d
kind: update
occurred_at: 2026-12-19T21:14:06.793Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6e6edf59.removed
    from: "11.9 From 11.5: Gemini CLI 0.68 runs its SessionEnd hook three times on one /exit, about 30ms apart, the last after Gemini has exited (parent pid 1); check the host takes the repeats as one end"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5add3066
kind: update
occurred_at: 2026-12-19T21:14:06.830Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_90d61820.removed
    from: "11.10 From 11.5: an idle Claude Code session (no prompt yet) has no transcript, so after a logout claude --resume <id> finds no conversation and exits at once, while the terminal says 'Claude Code was resumed in a new one'; its SessionEnd says other, so the record stays and the next relaunch fails the same way. Keep a record only once the session has a transcript, or retire it when the resume exits at once"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2328fe45
kind: comment
occurred_at: 2026-12-19T21:14:06.872Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Moved 11.6-11.10 to the fast follow-up LC-299b, as its items 1-5, with the 11.5 evidence in its description. LC-299b item 1 (Grok's SessionEnd) should be settled before 8.3 lifts the terminals flag.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c7f3c958
kind: update
occurred_at: 2026-12-19T21:19:15.535Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6eeb1993.removed
    from: "13.1 #165 Optional: the terminal surface has no error boundary, and the follow-up is only prose (ticket.md:4046) with no item or ticket tracking it; any other failure of the lazy terminal chunk (network or parse error, the next library to hit the override mistake) still unmounts the whole tree and blanks the window; decide the missing state and copy, then contain it"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b89ca9d4
kind: comment
occurred_at: 2026-12-19T21:19:15.584Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Moved 13.1 to the fast follow-up LC-300i, with the 7.2c background in its description. It is no longer a gate on the launch items 8.1-8.4.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2f896ab5
kind: update
occurred_at: 2026-12-19T22:18:22.305Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c199e6ab.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

8.3 done on the LC-291a-8.3-launch-terminals PR. The flag is gone: no Cargo feature, no __LONGCLAW_TERMINALS__, no features.ts. The host ships in the bundle as Contents/MacOS/longclaw-host, signed with the app; binary-audit pins its socket API and ADR 0014 records the amendment. The old sidebar, the footer pair and the release-build restore path are deleted. At 980px and under the rail and project column are 56+164px, the old panel's 220px, because at 288px the content header overflowed at 760–800px (probe:header). perf:terminal, host: reattach each p95 47.7ms (budget 750), echo p95 1.21ms (budget 16.7), throughput 43.15 MB/s (budget 10). Webview: shown pane 305ms, all 20 panes 986ms, keydown to echo p95 39ms, throughput 22.73 MB/s. All within budget, but the webview half ran in Low Power Mode (33ms frames) and should be re-run on AC power.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e7f07a42
kind: update
occurred_at: 2026-12-20T02:40:55.361Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_8518265c.removed
    from: "8.2 Launch: changelog entry, blog post, landing-page changes, and the terminals docs page explaining the agent hooks"
-->
### Claude Code updated this ticket

Moved 8.2 (changelog, blog post, landing page and terminals docs page) to the fast follow-up LC-303m. It is no longer a gate on the launch: 8.1 and 8.4 remain.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5fa747c4
kind: comment
occurred_at: 2026-12-20T03:10:31.305Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

8.3 perf:terminal re-run with Low Power Mode off (60 Hz, 17ms frames; comparable). These numbers replace the earlier 30 Hz run's. Host: reattach each p95 74.5ms (budget 750), all 20 p95 77.86ms, echo p95 1.37ms (budget 16.7), throughput 42.63 MB/s (budget 10). Webview: shown pane 309ms (budget 750), all 20 panes 1018ms (budget 2500), keydown to echo p95 12ms one at a time and 17ms at 100 keys/s (budget 50), wait p95 1ms (budget 16.7), throughput 22.22 MB/s (budget 10). All within budget.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_479d680c
kind: update
occurred_at: 2026-12-20T03:13:45.707Z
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
id: evt_44522e7e
kind: update
occurred_at: 2026-12-20T03:26:35.085Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_48bf65b2.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

8.1 done: lifted the no-terminals rule in AGENTS.md, website-content-brief.md §6, apps/website/README.md and the website-change skill, and dropped the 'no terminals' line from docs/user-guide.md. The site still says nothing about terminals: no release up to 0.4.0 carries them, so the rule that replaces it is the release one (describe them once the download does, LC-303m). Past release notes keep their What is not here bullet, which is true of those releases.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_90e40c0c
kind: update
occurred_at: 2026-12-20T04:00:43.767Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6ac0b6f8.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

8.4: the prototype is deleted, its README entry moved to the past prototypes at 7511358 (the last commit that changed it; main holds it unchanged up to c8ac37c). The settled copy deck and the review decisions stay in this ticket; the description's Prototype line, the spec's Further Notes and the rail's styles.css comment now point at that commit. Every checklist item is now settled.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_644b09c8
kind: update
occurred_at: 2026-12-20T04:11:16.896Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: in_progress
    to: done
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_be9d616b
kind: update
occurred_at: 2026-12-31T09:21:10.505Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
