---
title: "Terminals: a project rail, Board and terminals as tabs, and terminals that outlive the app"
product: LongClaw
status: proposed
ticket: LC-291a
---

# Terminals: a project rail, Board and terminals as tabs, and terminals that outlive the app

This is the spec for [LC-291a](../../.longclaw/tickets/LC-291a/ticket.md), written on
2026-12-03. It draws on three sources:

- the decisions recorded in the ticket, from the grilling session of 2026-12-02;
- the prototype review on PR #113, where all twelve scenes were approved;
- the ticket's settled _Review decisions_ and _Copy deck_.

The ticket is the build order: its checklist slices are numbered, and each one
lands on `main` in its own PR, behind the `terminals` flag until 8.3 deleted
it. This spec is what the slices build. The words on screen are the ticket's copy deck, and they follow
[`docs/design/copy-guidelines.md`](../design/copy-guidelines.md).

## Problem Statement

People run LongClaw beside a terminal, often several terminals. They work a
ticket on the board, then switch to iTerm2 or Terminal to run `npm run dev` or to
start Claude Code or Codex on that ticket, then switch back to see what changed.
This causes four problems:

- **Nothing connects a terminal to the ticket it is for.** Which window was
  working on LC-288d, and is that agent waiting for an answer? You find out by
  hunting through windows.
- **An agent that needs you is silent.** An agent stops to ask for permission or
  input, and nothing in LongClaw says so. The work stalls until you happen to
  look.
- **Quitting, restarting or updating loses the session.** Close the terminal
  app, restart the Mac or install an update, and running commands die. Agents
  lose their conversations, and you rebuild the layout by hand.
- **The project list is in the way.** The sidebar's project list, Starred
  section and footer buttons take the space that a project's own work (its
  board and its terminals) would need. Switching projects means scrolling a
  list.

Today the only sign that terminals were planned is a disabled _New terminal_ row
in the ⌘K palette.

## Solution

LongClaw gets terminals of its own, scoped to a project and tied to tickets.

- **A two-column sidebar.** A narrow **rail** of square project tiles, each in
  its project's own theme colour, replaces the project list. Beside it, the
  **project column** keeps today's identity header (name, gear, path, disk
  line), then **Board**, then its **Terminals**. A tile carries a count when that project's agents need you.
- **Board and terminals are tabs.** The main area shows one at a time and
  switching loses nothing. There is no tab bar: the sidebar is the tab list.
- **Terminals open in the project root.** They come from ⌘T, the + on the
  Terminals heading, or a ticket's **Terminal** menu. A terminal started from a
  ticket is named for it (`LC-291a · title`), and the ticket panel docks beside
  it so the work and the ticket sit side by side.
- **The sidebar shows what each terminal is doing.** A running agent's own mark
  leads the row. A filled bell, with the row outlined and washed, means an agent
  needs you. A green check in a ring means it is done. A turning dotted circle
  means it is working.
- **Terminals outlive the app.** A small background process, the **terminal
  host**, holds the shells. ⌘Q, a restart and an update leave everything running.
  The app reopens exactly where you left off, with the screen repainted. After a
  logout or reboot, agents that report their session resume their conversation.
- **LongClaw knows what an agent is doing** through a small hook it adds
  automatically to each supported agent's own settings: Claude Code, Codex, Grok
  and Gemini CLI, with Antigravity for status only. The documentation explains
  the hook, and Settings → Agents turns it off.
- **Splits follow iTerm2.** ⌘D splits side by side and ⇧⌘D stacked, inside one
  terminal.

The board itself shows no terminals. Terminal state belongs to one machine,
and a project's board will one day be shared by a team. The card's lower rows
are rebuilt in the same work: the type as an icon, points as `3pt`, and the
checklist as a small pie.

## User Stories

### The rail and the project column

1. As someone with several projects, I want every project as a tile in a narrow
   rail, so that switching projects is one click and never a scroll through a
   list.
2. As someone with several projects, I want each tile coloured from its
   project's own theme, so that I recognise a project by its colour before I
   read its initial.
3. As a keyboard user, I want ⌘1–9 to count positions in the rail, so that the
   shortcut I already use still reaches the same projects.
4. As someone arranging my projects, I want to drag tiles to reorder them, so
   that the rail is in the order I think in.
5. As a keyboard user, I want the rail to be one Tab stop with arrow keys between
   tiles, so that I can move through many projects without many Tab presses.
6. As a screen-reader user, I want each tile to announce its project's name, its
   shortcut and how many agents are waiting for me, so that the rail is not a
   column of unnamed squares.
7. As someone juggling agents across projects, I want a tile to show how many of
   its agents need me, so that I know another project is waiting without opening
   it.
8. As someone in a project, I want the current project's tile to carry its count
   too, so that the rail is one consistent signal rather than "other projects
   only".
9. As someone creating a project, I want the + tile at the bottom of the rail to
   offer _Create Project_ and _Open Folder_, replacing the footer pair, with the
   create form opening in the project column, so that adding a project is where
   the projects are.
10. As someone whose project folder has moved, I want its tile to keep the
    unreachable state, so that I can see the problem from the rail.
11. As someone who used Starred, I want the rail's single ordered list to replace
    it, so that there is one way to arrange projects instead of two.

### Tabs

12. As someone working in a project, I want Board and each terminal to behave as
    tabs in the sidebar, so that the main area shows the one thing I am doing.
13. As a keyboard user, I want ⌃Tab / ⌃⇧Tab and ⇧⌘] / ⇧⌘[ to cycle the tabs and
    wrap round, so that I move between Board and terminals without the mouse.
14. As someone with many terminals, I want ⌘K to list the project's tabs in a
    _Tabs_ group, searchable by name, so that I can jump to one by typing.
15. As someone switching away from Board, I want it to keep its filter, scroll and
    open ticket, so that coming back costs nothing.
16. As someone switching between terminals, I want each to keep its focused pane
    and scroll, so that I return to exactly where I was.
17. As someone switching projects, I want each project to remember its last tab,
    so that a project reopens on what I was doing in it.
18. As someone who wants no surprises, I want Board to be permanent and not
    closable, so that I cannot lose the project's main view by accident.

### Creating and naming terminals

19. As a developer, I want ⌘T to open a terminal in the current project and select
    it, so that a shell is one keystroke away.
20. As someone using the mouse, I want a + on the Terminals heading, the same shape
    as a board column's +, so that opening a terminal is findable and consistent.
21. As a developer, I want a terminal to open in the project root (the folder that
    holds `.longclaw/`), so that I start where the project's files are.
22. As a palette user, I want the palette's _New terminal_ row enabled, so that
    the command that has been disabled since v0 finally works.
23. As a developer, I want a terminal named automatically from its command
    (`npm run dev`, or `zsh` at a prompt), following the shell's title, so that
    I can tell terminals apart without naming them, in a narrow sidebar.
24. As someone organising my terminals, I want to rename one inline by
    double-clicking, pressing Return on it, or choosing _Rename_, so that renaming
    is quick and never opens a dialog.
25. As someone renaming, I want Return to save, Esc to cancel and an empty name to
    restore the automatic one, so that a rename can always be undone.
26. As someone who named a terminal, I want my name to stick, so that the shell's
    title does not overwrite it.
27. As someone with many terminals, I want to drag them to reorder, with new ones
    going to the bottom, so that the list stays in my order.

### Starting from a ticket

28. As someone working a ticket, I want its **Terminal** button to open one menu
    listing _New Terminal_ and then the ticket's open terminals, so that starting
    and returning to work on a ticket use the same control.
29. As someone working a ticket, I want _New Terminal_ to open a plain shell named
    `KEY · title`, so that the terminal says which ticket it is for.
30. As someone running two things for one ticket, I want the second terminal named
    `KEY · title 2`, then `3`, so that names never collide and I can rename them.
31. As someone reading a long name, I want the number kept clear of the ellipsis in
    the row, the header and the menu, so that `… 2` and `… 3` stay distinguishable.
32. As an agent user, I want the ticket terminal to carry `LONGCLAW_TICKET` and
    `LONGCLAW_PROJECT_ROOT`, so that the agent I start there knows its ticket.
33. As an agent user, I want LongClaw never to start an agent for me, so that I
    choose the agent and its flags by typing them myself.
34. As someone opening a ticket's terminal, I want the ticket panel docked to its
    right (sidebar, terminal, ticket), so that I read the ticket while the work
    runs.
35. As someone on the board, I want a card's right-click menu, a list row's menu
    and ⌘K (with a ticket open) to offer the same terminal menu, so that every
    route to a ticket's terminals looks alike.
36. As someone tidying up, I want an exited terminal to count as the ticket's until
    I close it, so that I can read what it printed before it goes.

### The terminal tab

37. As a developer, I want a terminal to fill the main area with a one-row header
    (name, ticket chip, status mark, split and close buttons), so that the shell
    gets the space.
38. As someone who has never used iTerm2, I want Split Vertically, Split
    Horizontally and Close as icon buttons in the header, so that I can see that
    splitting exists.
39. As a developer, I want ⌘D to split side by side and ⇧⌘D to split stacked,
    inside one terminal, so that splits work the way iTerm2 taught me.
40. As a keyboard user, I want ⌥⌘ + arrow keys to move between panes, so that I
    never reach for the mouse inside a split.
41. As someone reading a ticket while a terminal runs, I want the ticket chip in
    the header to dock the ticket panel beside the terminal, never over it, so
    that nothing in the terminal is hidden.
42. As someone on a narrow window, I want the chip hidden below the 60-column
    floor, so that I am never offered a layout that cannot fit.
43. As someone on a narrow window, I want opening the ticket from Board or ⌘K to
    change the tab while the terminal keeps running, so that I lose neither.
44. As a developer, I want right-click in a pane to offer Copy, Paste, Select All,
    Clear terminal, the splits and Close Pane, so that the common actions are
    where my pointer is.
45. As a developer, I want _Clear terminal_ in the palette and the pane menu (⌘K
    stays the palette), so that clearing does not steal the palette's key.
46. As a developer, I want ⌘-click on a link to open it through the same
    allow-list as attachments, and on a file path to open it in my editor, so
    that a stray click never opens something and no click ever runs a file.
47. As a developer, I want ⌘F to search the scrollback, so that I can find earlier
    output.

### Keys inside a terminal

48. As a shell user, I want every key to go to the shell except a short fixed list
    of app shortcuts, so that my shell's own bindings work.
49. As a shell user, I want every ⌃+letter to go to the shell, so that ⌃C, ⌃R and
    ⌃A behave as they do in any terminal.
50. As a shell user, I want Esc to go to the shell and never close app UI from
    inside a terminal, so that vim and agent prompts get their Esc.
51. As someone typing accents, I want ⌥+key to type the macOS character where my
    keyboard layout needs it, and to be Alt where it does not (LC-309v).

### Statuses

52. As an agent user, I want a terminal row to lead with the running agent's own
    mark (Claude Code, Codex, Grok…), falling back to the terminal glyph, so that I
    see what is running in each terminal.
53. As an agent user, I want a filled bell after the name, and the row outlined and
    washed in the human accent, when an agent needs me, so that I find it down a
    long list by eye.
54. As an agent user, I want a green check in a ring when an agent's turn is done,
    until I prompt it again, so that I know the result is ready to read.
55. As an agent user, I want a dotted circle that turns while an agent works, and
    stays still for an agent without a hook (Cursor, or a switched-off hook), so
    that I can tell working from waiting, and know when LongClaw cannot tell.
56. As a developer running a command, I want no mark beside it, so that marks mean
    "an agent wants something" and nothing else.
57. As a screen-reader user, I want every mark's meaning in words in its tooltip
    and accessible name, so that a mark is never the only signal.
58. As someone whose shell exited, I want the row dimmed with `exited N`, and
    Return to start a new shell, so that a dead shell is obvious and one key from
    working again.

### Closing and quitting

59. As someone closing a pane, I want ⌘W to close the focused pane, and the
    terminal with its last pane, so that ⌘W means "close the thing I am in".
60. As someone closing something busy, I want one plain warning, _A process is
    still running here. Closing stops it._, so that I decide in one read whatever
    is running.
61. As someone closing an idle shell, I want it to close at once, so that I am not
    asked about nothing.
62. As someone on Board, I want ⌘W to do nothing, so that I cannot close the window
    with a reflex.
63. As someone quitting, I want ⌘Q to quit without asking and leave my terminals
    running, so that quitting never costs me a session.
64. As someone who wants everything stopped, I want _Quit and Stop All Terminals_
    (⌥⌘Q) to list what will stop and ask first, so that stopping everything is
    deliberate.
65. As someone at the Quit and Stop warning, I want it to say _Use ⌘Q to only quit
    the app. The processes keep running and will be here when you open the app
    again._, so that I learn the safer choice where I need it.

### Surviving restarts, updates and crashes

66. As a developer, I want my shells to keep running when I quit and reopen
    LongClaw, so that `npm run dev` never notices.
67. As a developer, I want the app to reopen exactly where I left off (project,
    tab, focused terminal, splits and sizes, repainted screen), so that a restart
    is invisible.
68. As someone installing an update, I want my shells to survive it and the new
    app to reattach, so that updating is never a reason to delay.
69. As an agent user after a logout or reboot, I want agents that report their
    session to resume their conversation in place automatically, so that a reboot
    does not lose the thread.
70. As a developer after a reboot, I want other terminals back as fresh shells in
    their saved places, so that my layout survives even when processes cannot.
71. As someone logging out, I want terminals never to hold up the logout or an
    unmount, so that LongClaw never blocks the Mac.
72. As someone whose terminal host crashed, I want each affected terminal to say
    so and offer _Resume <agent>_ or _Restart Shell_, with _Show Log_, so that I
    choose what happens and can see why.
73. As someone after an update that could not hand the terminals over, I want to
    be told once that they run on the previous version, so that nothing is killed
    to finish an update.
74. As someone who cares about privacy, I want crash logs kept locally and never
    uploaded, so that nothing leaves my Mac.

### Projects that move or go away

75. As someone whose project folder is unreachable, I want its live shells to keep
    running and stay visible, so that a moved folder does not kill work.
76. As someone in an unreachable project, I want new terminals refused, with the
    reason on the disabled +, and after _Locate…_ existing shells left where they
    are while new ones use the new root, so that a terminal never opens somewhere
    unexpected.
77. As someone in an unreachable project, I want a shell that has ended to show
    _This shell has ended, and its project's folder can't be found._ with _Close
    Terminal_ (_Close Pane_ in a split, which leaves the live panes beside it),
    so that a dead shell is closed rather than left waiting.
78. As someone removing a project, I want the dialog to say _Project files and
    tickets live in the directory. You can open the project anytime later._ and
    list the active terminals that will close, so that I know what removing stops.
79. As someone removing a project, I want its terminal state and resume records
    deleted and its files untouched, so that removal is clean and safe.

### Agents and their hooks

80. As an agent user, I want LongClaw to add its hook to my agents' settings
    automatically, so that the bell, the check and resume work without setup.
81. As an agent user, I want the hook merged in, keeping everything else in the
    file including other tools' hooks, with a backup first, so that LongClaw never
    damages my settings.
82. As an agent user, I want the hook checked and repaired on every launch and when
    the file changes, so that an edit, an agent update or a moved app never
    silently breaks it.
83. As an agent user with a broken settings file, I want LongClaw to leave a file it
    cannot parse alone and tell me in Settings, so that it never makes a bad file
    worse.
84. As someone who does not want the hook, I want a switch per agent in Settings →
    Agents that removes only LongClaw's lines and stays off, so that refusing is
    easy and permanent.
85. As an agent user, I want the hook to do nothing outside a LongClaw terminal, so
    that it costs my agent nothing anywhere else.
86. As a Codex user, I want Settings to warn me that Codex asks to review a new
    hook, so that the prompt is not a surprise.
87. As an Antigravity user, I want to be told it reports working and done but
    cannot resume yet, so that I know what to expect.
88. As a Cursor user, I want Cursor listed as not hookable yet, so that its missing
    statuses are explained rather than broken.
89. As a curious user, I want the documentation to explain what the hook is, where
    it lives and what it powers, so that a change to my settings is never a
    mystery.

### The board card

90. As someone reading the board, I want no terminal marks on cards, so that a
    shared board never shows one person's machine as the project's truth.
91. As someone scanning cards, I want the type as an icon in its own colour, with
    its name as the tooltip, so that type reads at a glance in little space.
92. As someone estimating in points, I want points written `3pt`, so that the number
    is not mistaken for something else.
93. As someone tracking a checklist, I want a small pie filled to the share beside
    the fraction, and no pie at 100%, so that progress takes 12px instead of a
    meter's 44.
94. As someone with labelled tickets, I want labels on their own row, up to three,
    shortening rather than wrapping, so that labels never crowd the status.
95. As someone scanning the board, I want a card only as tall as its contents need,
    in fixed steps, so that the board stays even and fast.

### Accessibility, appearance and trust

96. As a keyboard-only user, I want every new control (rail, tabs, terminal list,
    menus, dialogs) reachable and operable without a pointer, so that terminals do
    not break the keyboard contract.
97. As someone using a theme, I want the terminal in one fixed dark palette
    whatever the theme and appearance, so that a shell reads the same everywhere.
98. As someone who checks what software does, I want no network traffic from the
    terminal host and no loopback HTTP, so that terminals add nothing to the
    network audit.
99. As someone with a release build before launch, I want the feature compiled out
    entirely, so that nothing half-built ships.

## Implementation Decisions

### Delivery

- **One ticket, sliced.** The ticket's checklist is the order. Each slice merges
  to `main` in its own PR, and no sub-tickets are filed.
- **A build-time `terminals` flag.** The frontend has a Vite define. On the
  Rust side, an optional Cargo feature gates the terminal host binary, its
  commands and its dependencies. Release builds compile it all out, and
  `npm run dev` turns it on. Shipping is flipping the defaults and deleting the
  flag.
- **The new sidebar is behind the same flag.** Release builds keep today's
  sidebar, Starred included, until launch, so both sidebars live in the code
  until then.
- **Launched in 8.3.** The two bullets above are how terminals were delivered,
  and they no longer describe the code: the Vite define, the Cargo feature and
  the old sidebar are deleted, and every build has terminals. The host ships
  in the bundle as `Contents/MacOS/longclaw-host`, signed with the app, and is
  installed under Application Support as `longclaw-terminal-host`, the name
  launchd runs it by and its log lines carry.
- **Nothing is announced before the last slice.** The website's no-oversell rule
  holds until then.

### Modules

- **The terminal host (new).** It is a standalone Rust binary in the existing
  Cargo workspace. It:
  - spawns login shells and holds their PTYs;
  - keeps a screen model per pane (`alacritty_terminal`);
  - reports the foreground process, its working folder and title;
  - answers terminal queries while no app is attached;
  - stores agent session records;
  - hands its PTYs over to a newer host.

  Terminal UI, layout and names do not live here; they stay in the app.

- **The host client (new, in the app's Rust side).** It connects to the host's
  socket, launches or adopts the host, and turns each pane into a Tauri `Channel`
  stream for the webview. The webview never opens a socket.
- **The `TerminalStore` (new, in the app's Rust side).** It keeps the per-machine
  terminal state in Application Support, keyed by project id: names, order,
  layout and sizes, ticket links, and the last tab per project. Nothing goes in
  `.longclaw/`.
  - A terminal's layout is a tree (5.1): a `pane` leaf names one host terminal,
    and a `split` holds two children, `vertical` (side by side, ⌘D) or
    `horizontal` (stacked, ⇧⌘D), with the `share` of the first. A split
    terminal keeps its `focused` pane. An unsplit terminal is written exactly
    as 4.1 wrote it, under its one pane's id even when that is not the pane
    it was started with, and the document stays version 1.
  - **A pre-5.1 build moves a store holding a split aside.** It does not know
    the `split` kind, so it renames `terminals.json` to
    `terminals.invalid.json` and starts with no stored terminals; the shells
    keep running in the host, unlisted. A store with no split reads as before.
  - **Every new shell is numbered above the ids the app names** (5.1). A row
    and a pane are named for host ids (`t<n>`), a split row keeps its id once
    its panes are replaced, and a host that adopted nothing (after a logout,
    a reboot or a crash) counts from `t1` again. So each `create` carries a
    `floor`, the highest id number any row or pane names (protocol 7), and the
    host numbers the new shell above it and above its own count. The store's
    format does not change.
- **The agent hook installer (new, in the app's Rust side).** It has one adapter
  per agent: the settings file, the key the hook goes under, and how the agent's
  events map to _working_, _done_, _needs you_ and a session id. Install, the
  launch check, repair on file change and removal are shared by all adapters.
- **A `longclaw terminal agent-event` CLI command (new).** It is the hook's
  command, written into each agent's settings by its absolute path:

  ```sh
  <absolute path>/longclaw terminal agent-event --agent claude|codex|grok|gemini|antigravity
  ```

  - It reads the hook JSON on stdin (the session id, `cwd`, the session's
    `source` and the event's name, under the field names its agent uses: see
    _Agents_) and `LONGCLAW_TERMINAL_ID` and `LONGCLAW_TERMINAL_SOCKET` from
    its environment.
  - It writes one message to the host's socket.
  - Outside a LongClaw terminal it exits 0 silently.

- **Frontend.** The new pieces are:
  - the rail;
  - the project column: today's identity header (name, gear, path, disk line),
    then Board and Terminals;
  - the tab model and its keys;
  - the terminal tab: an xterm.js view with the WebGL, fit, search, Unicode 11
    and web-links add-ons, bundled so the CSP is unchanged;
  - the terminal header, the menus, inline rename;
  - the ⌘W and Quit and Stop dialogs;
  - the docked ticket panel;
  - Settings → Agents;
  - the rebuilt card rows.

  Frontend state stays a thin cache over Rust (ADR 0006).

- **Design tokens.** The terminal gets one fixed dark palette as tokens (its
  background, ink, selection and 16 colours), the same in every theme and
  appearance, and type of its own (LC-309v). The card's properties-row
  heights are removed from the tokens. Prompt icons come from a bundled
  symbols-only font, last in the terminal's font list, so they draw with no
  font to install.
- **The terminal's font settings** (LC-309v). Settings → Terminal → _Font_ takes
  the name of one installed font, and _Font size_ a whole number from 8 to 32 px;
  _Reset font and size_ goes back to the tokens. Both are kept in the device
  preferences. The chosen font goes before the default list, so prompt icons
  still draw, and one that is missing or not monospaced leaves the default in
  use, which the pane says. Open terminals take a change 150 ms after the last
  one, so a program is resized once. A hidden one is resized as it is shown.
  App zoom multiplies the size: 14 px at 150% draws as 21, zoom never changes
  the setting, and ⌘0 goes back to the size as set.

### The host

- **One host per user, launched by launchd.** It is a per-user LaunchAgent in
  the `gui/<uid>` domain, loaded with `launchctl bootstrap` from a plist the app
  writes, so it is not the app's child and dies at logout. Not `SMAppService`:
  that ties the job's approval to the code signature, and LongClaw is signed ad
  hoc (2.4). The job runs a copy of the host kept under a content-hash folder in
  Application Support, so an update never moves the binary from under it, and
  always starts it with `--receive`. Its folder (lock and socket) is
  `longclaw-terminals` in the user's own temporary folder, short enough for a
  socket path. _Quit and Stop All Terminals_ boots the job out. `KeepAlive` is
  `SuccessfulExit = false`: launchd restarts a crashed host with throttling, and
  leaves down one that exited 0 after a handover or because another host had
  its place.
- **Exactly one host.** The host holds a locked file and one well-known Unix
  socket in a `0700` directory, and checks the peer uid on every connection. It
  claims the socket like this:
  1. bind a private name;
  2. exclusive-link it into place;
  3. on `EEXIST`, prove the incumbent dead by connecting;
  4. re-check the entry, then rename into place.

  It never unlinks and relinks, and never deletes the endpoint on shutdown.

- **"Can't tell" is never "dead".** Only a refused or missing connection proves a
  host is gone. A timeout or `EPERM` proves nothing. An unreachable host whose
  lock is held means _reconnecting_, never _resume_.
- **Repaint by snapshot.** On reattach the host sends:
  - the current screen, including the alternate screen;
  - the cursor and modes;
  - the last N lines of scrollback;
  - then the live stream.

  Raw byte replay is rejected, because it draws garbage when the saved bytes
  start after a switch to the alternate screen.

- **Updates hand the PTYs over.**
  - The handshake (`hello`, with `protocolVersion` and `handoff`) never changes
    shape. When the protocol matches, the new app attaches.
  - When the host is older, the new host starts in receive mode. The old host
    sends each PTY master fd over `SCM_RIGHTS`, each followed by length-prefixed
    JSON: the snapshot, the shell's pid and start time, and its records. A
    zero-fd end marker closes the stream.
  - The new host acknowledges each session. The old host then releases the lock
    and exits, and the new one claims the socket.
  - Adopted shells are tracked by EOF on the master, as the host's own are:
    macOS revokes the terminal when the shell exits, so EOF cannot be held off
    by a leftover job. Their exit status belongs to launchd, so their exit
    carries none. (2.3 found `kqueue` adds nothing to this.)
  - A process's start time is verified before it is ever signalled, so a
    recycled PID is never killed.
  - If the handover fails, the old host and its shells keep running, and the app
    says so once. A shell is never killed to finish an update.

  As built in 7.1: `hello` is read through a shape of its own
  (`terminal-host/src/hello.rs`), never through the rest of the protocol, and
  its bytes are pinned by a test, as are the handoff's `handoff`, `adopted`,
  `received` and `Session` frames. The app says `hello` first. A host with an
  older `protocolVersion` gets a handover, at most once a session: the app
  loads this build's host as the job's other label, in receive mode, and the
  two labels (`io.longclaw.terminal-host` and `….alternate`) take turns across
  updates, because launchd loads one job per label and unloading the old one
  would end its shells. The old host exits 0 after handing over, its job is
  unloaded, and the copies of the host no job runs are removed. A receiver
  whose handoff fails exits 0 as well, so launchd does not retry it each
  throttle interval, and the app unloads its job once launchd says it has
  ended. One still running is never unloaded, since it may yet take over.

  After a failed handover the app does not use the previous version's host:
  it speaks no older protocol than its own, beyond `hello` (decided in 7.1).
  The shells keep running unseen, the stored panes stay at _Reconnecting_, and
  every request is refused with the `handover: failed` error, which the app
  says once, under the project column (`life.handover`). _Restart Terminals_
  asks first. Its warning can list nothing, because only the old host knows
  what is running. It then unloads every job, which ends the old host and
  hangs up its shells, and starts each terminal again as a new shell in its
  place on this version's host, with no note (decided in 7.1). An agent with
  a live record is resumed in it, as after a reboot.
- **No loopback HTTP anywhere.** Only Unix sockets.

### The shell and its environment

- **Which shell.** The account's login shell from the user database (not
  `$SHELL`), started as a login shell so the user's profile builds `PATH`.
- **The environment:**
  - `TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM=LongClaw`,
    `TERM_PROGRAM_VERSION`;
  - `LANG` from the macOS locale, falling back to `en_US.UTF-8`;
  - `LONGCLAW_PROJECT_ROOT` and `LONGCLAW_TERMINAL_ID`;
  - `LONGCLAW_TERMINAL_SOCKET`;
  - `LONGCLAW_TICKET`, on ticket terminals.
- **`PATH`.** The bundle's `longclaw` folder is appended, so an installed copy
  still wins.
- **No edits to shell rc files.** The working folder comes from the foreground
  process's info and the name from the title escape sequence.

### Status

- **Agent marks.** A known agent is recognised from the foreground process's name, or its script's under `node`, `bun` or `python` (`node …/codex.js`),
  so its mark shows even without a hook. One table holds them (19.1, `agents.tsx`).
- **Agent states come only from hook events.** The event map, with each adapter
  translating its agent's own event names into it:
  - `SessionStart` (any source) records a session, and `SessionEnd` retires it;
  - `UserPromptSubmit` means _working_;
  - `Stop` means _done_ (Codex: its turn-complete `notify`);
  - `Notification` means _needs you_.

  The host stores these records, written atomically, so they survive the app
  being closed and a reboot.

  As built in 6.1: one record per terminal (agent, session id, the session's
  folder, the shell it ran under, and the status), in `agents.json` in the
  host's state folder, the job's `~/Library/Application
Support/io.longclaw.desktop/terminal-host`. `terminals` lists each
  terminal's agent and status. A status event with no record before it
  records the agent, so a hook added mid-session catches up. A record is
  retired by its session's end, by closing its terminal (even one the host
  no longer holds, which is how the app forgets a dead one's), and by a new
  shell given its id; never because its shell ended, since that is what a
  resume is decided from. Antigravity's records keep no session id.

- **Resume after a reboot.** A resume happens only when the host reports the PTY
  gone with a live record. It runs the agent's resume command in the saved
  working folder and sends the agent nothing. After a crash, resume is offered,
  not automatic.

  As built in 6.3: a new shell taking a lost one's place names it to the host
  (`create`'s `replaces`), asking it to `resume`. A live record is one with a
  session id, for an agent that can be resumed by id, whose shell is no longer
  running (its pid and start time); the host never resumes one it still holds.
  For a live record the host starts the login shell in the session's folder
  (the project's root if that folder is gone), types the agent's resume
  command into it as a person would, so the profile has built `PATH` first,
  and carries the record to the new terminal, so a second reboot resumes it
  again. The line is typed before the shell has read its profile and waits in
  the tty until something reads it, so a profile that reads standard input
  itself (an update prompt, a `read`) takes the line as its answer and the
  agent is not resumed; this is known and not guarded against
  (`terminal-host/src/host.rs`, `replace`). The session id is never put into a
  command line unchecked: it must be ASCII letters, digits, `-`, `_`, `.` or
  `:`, start with a letter or digit, and be at most 256 characters, and it is
  single-quoted besides. Otherwise the old record is retired, unless its shell
  is still running. The app asks to resume every stopped terminal it
  relaunches at launch, and offers _Resume {agent}_ on a crash banner for each
  terminal `terminals`' `resumable` names, first, before _Restart Shell_.
  _Restart Shell_ and Return start a plain shell and retire the record, and
  closing a terminal the host no longer holds now still asks the host to close
  it, which retires its record. The app cannot tell a logout or a crash it did
  not see from a restart of the Mac, so a crash while the app was closed is
  resumed automatically too, and the note says only that the shell stopped
  while LongClaw was closed (`life.reboot.agent`, changed in 6.3 and approved
  2026-12-17 in 6.3a). A crash the app did see is another matter (10.10): the
  store keeps each project's `stopped` panes, so a quit before choosing
  brings them back at the next launch as they were left, stopped and
  offering _Resume {agent}_, and only the rest are started again.
  _Restart Terminals_ (7.1) still starts every one again, as asked.
- **Without a hook** (Cursor, or a switched-off hook), a known agent gets its mark
  and a still dotted circle while it runs, and nothing else. After a logout or
  reboot it comes back as a plain shell; LongClaw never picks a session id.
- **Commands get no agent state.** A running command shows no mark. An exited
  shell shows `exited N`, and Return starts a new shell.

### Agents

- **The hooks install automatically**, with no notice and no prompt, for every
  installed agent that has an adapter:

  | Agent       | Command        | Settings file                                         | Reports                           | Resumed after a reboot                                                                 |
  | ----------- | -------------- | ----------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------- |
  | Claude Code | `claude`       | `~/.claude/settings.json`                             | working, done, needs you, session | yes, with `claude --resume <id>`                                                       |
  | Codex       | `codex`        | `~/.codex/hooks.json`                                 | working, done, needs you, session | yes, with `codex resume <id>`                                                          |
  | Grok        | `grok`         | `~/.grok/hooks/longclaw.json`, a file of its own      | working, done, needs you, session | yes, with `grok --resume <id>`                                                         |
  | Gemini CLI  | `gemini`       | `~/.gemini/settings.json`                             | working, done, needs you, session | yes, with `gemini --resume <id>`, in the session's project folder                      |
  | Antigravity | `agy`          | `~/.gemini/config/hooks.json`, under a key of its own | working, done                     | no: no needs-you event, and `agy --continue` resumes only the most recent conversation |
  | Cursor      | `cursor-agent` | none until confirmed                                  | only that it is running           | no                                                                                     |

  The host spike (checklist 2.1) confirmed the Grok and Gemini CLI cells
  against each agent's own documentation on 2026-12-13; the Claude Code and
  Codex rows were already settled. What the adapters (6.2) must carry from it:

  - **Gemini CLI's events** are `SessionStart` (`source` is `startup`,
    `resume` or `clear`), `SessionEnd`, `BeforeAgent` (_working_),
    `AfterAgent` (_done_) and `Notification` (_needs you_), whose
    `notification_type` is `ToolPermission`, the only type documented. The
    payload is snake_case (`session_id`, `cwd`, `hook_event_name`), as Claude
    Code's is. A hook's `timeout` is in milliseconds. Sessions belong to a
    project, so the resume runs in the saved working folder, which the host
    already does.
  - **Grok's events** are named twice (its hooks guide, Grok 1.0.116): Claude
    Code's name in `hook_event_name` (`SessionStart`, `Stop`) and its own in
    `hookEventName` (`session_start`, `stop`). The payload is camelCase
    (`sessionId`, `hookEventName`, `cwd`, `workspaceRoot`), with Claude Code's
    snake_case keys beside them (11.5), and the session id is also in
    `GROK_SESSION_ID`. A hook's `timeout` is in seconds.
    `Notification` has a `notificationType`: `permission_prompt` means _needs
    you_, and `task_complete` is ignored. `idle_prompt` comes about a
    minute after any turn ends, and ends one that sent no `Stop` because it was
    interrupted or failed (LC-299b 3): it means _done_ only while the record
    names the same session and says _working_. It leaves _needs you_ alone,
    since a background subagent may be the one asking, so a declined permission
    keeps its bell until the next event.
    A subagent's events carry a `subagentType` and a session of their own.
  - **So an adapter maps field names as well as event names.** The
    `agent-event` command reads the fields its `--agent` names, not one fixed
    set.
  - **Grok also reads Claude Code's hook files,** the user-level
    `~/.claude/settings.json` included: on Grok 1.0.112, `grok inspect` lists
    them as `user [claude]` hooks, under _Harness Compatibility_ → `claude` →
    `hooks on (default)` (checked 2026-12-18, 10.5). So LongClaw's Claude Code
    hook also fires inside Grok, as `--agent claude`. That copy is dropped by
    its keys, and by a foreground that names another agent (below). Grok is a
    native binary whose TUI leads the terminal's foreground group with argv
    `grok`, so that foreground names it.

  Sources: [Gemini CLI hooks](https://geminicli.com/docs/hooks/) and its
  [reference](https://geminicli.com/docs/hooks/reference/), [Gemini CLI
  session management](https://geminicli.com/docs/cli/session-management/),
  [Grok Build hooks](https://docs.grok.com/build/features/hooks) and its
  [CLI reference](https://docs.grok.com/build/cli/reference).

- **Merge, never replace.** The installer:
  - keeps everything else in the file, including other tools' hooks;
  - saves a backup before each write;
  - leaves an entry that is already correct untouched.
- **Checked and repaired** on every launch and whenever the file changes while the
  app is open. A check:
  - restores a missing or edited hook;
  - removes duplicates;
  - rewrites a path that points at an old copy of the app.

  A file that is not valid JSON is never rewritten. A switch that is off is never
  undone. Only the app edits agents' settings, never the host.

- **LongClaw's entries are found by the absolute path of its `longclaw` command.**

As built in 6.2 (`src-tauri/src/terminal/hooks.rs`):

- **The adapters.** Claude Code, Codex, Grok and Gemini CLI share one shape: a
  top-level `hooks` object from event name to groups of commands, LongClaw's a
  group of its own with no matcher. Codex has no `Notification` hook, so its
  _needs you_ is `PermissionRequest`. Antigravity's file maps a hook set's name
  to its events, and LongClaw's set is `longclaw`; its events, checked against
  [its hooks reference](https://antigravity.google/docs/hooks), are
  `SessionStart`, `PreInvocation` (_working_) and `Stop` (_done_), with a
  camelCase payload and no session end. No hook is given a timeout: each
  agent's default is longer than the command's one second.
- **Installed** means the agent's folder exists (`~/.claude`, `~/.codex`,
  `~/.grok`), or for Gemini CLI its `settings.json` and for Antigravity
  `~/.gemini/antigravity-cli` or `~/.gemini/config`, since both share
  `~/.gemini`. Cursor is listed by `~/.cursor`. A folder that appears while the
  app runs is hooked at the next launch.
- **The file** keeps its keys in their order and its indentation. The bytes it
  held are saved beside it as `<file>.longclaw-backup` (mode 0600) before
  LongClaw's first write; a later write replaces the backup only when the file
  held no LongClaw hook, so it stays the user's own file. A symlinked file is
  written through its link. A file whose `hooks` is not an object is treated
  as unreadable. Gemini CLI accepts comments in its settings, which plain JSON
  does not, so a commented file is left alone and said to be unreadable.
- **Two copies of the app.** A launch points the hooks at its own `longclaw`.
  While a copy runs, its checks (a file change, the pane opening) leave another
  copy's hook alone while that copy's `longclaw` is still there, so two copies
  open at once do not rewrite each other's hook in turn.
- **A debug build installs the hooks too** (19.2, reversing 10.4's default),
  so the statuses can be seen in `npm run dev`. It runs against the
  developer's real home, so its hooks point every agent at a worktree's
  `target/debug/longclaw`, which goes when the worktree does, until the next
  launch of any copy points them at its own. `LONGCLAW_DEV_AGENT_HOOKS=0`
  points them at nothing — it adds no hook and moves none. Its switches still
  work, so turning one off still removes LongClaw's hook.
- **The switches** are kept in `agent-hooks.json` in Application Support.
  Turning a switch off drops a group, an event or `hooks` that held only
  LongClaw's command; Grok's `longclaw.json` is deleted.
- **A tool that ran means working again** (10.6). _Needs you_ is a tool waiting
  on the person's approval, and no other event says the approval was given, so
  the bell would stay until the turn ended. So each agent with a _needs you_
  also registers the event after a tool runs: `PostToolUse` for Claude Code,
  Codex and Grok, `PostToolUseFailure` for Claude Code and Grok (Codex's
  `PostToolUse` follows a failed command too), and Gemini CLI's `AfterTool`.
  The event before a tool runs (`PreToolUse`, Gemini CLI's `BeforeTool`) is not
  used: it comes before the permission prompt, so it cannot clear it. Only the
  main thread's tools count (11.3): a Claude Code subagent's tool events carry
  an `agent_id` and are ignored, because a background subagent keeps running
  while the main thread waits on a prompt. Sources:
  [Claude Code hooks](https://code.claude.com/docs/en/hooks),
  [Codex hooks](https://learn.chatgpt.com/docs/hooks), and the Grok and Gemini
  CLI references above.
- **Another agent's hook is ignored.** The host believes an event unless the
  foreground process is a different agent's command, so LongClaw's Claude Code
  hook firing inside Grok is not taken as Claude Code. A foreground it cannot
  name (a shell, `node`) says nothing against the hook.
- **A Grok event through Claude Code's hook is dropped** (LC-299b 3). Grok's
  payload also carries Claude Code's `hook_event_name` and `session_id`, so
  when the foreground could not be named the copy replaced Grok's record, and
  its session end could then delete it. `agent-event --agent claude` therefore
  ignores a payload with a top-level `hookEventName` or `sessionId`, which
  Claude Code never sends. For a payload cut before those keys, it ignores one
  with `GROK_SESSION_ID` set whose session is that one or was cut away too.
  The same keys inside a tool's input or output do not count.
- **A Grok subagent's events are not the session's** (LC-299b 3). They are
  ignored, so a child's session never becomes the one a resume names. Only its
  permission prompt counts, as _needs you_, and it changes no session.
- **A status ends when the shell is back in front.** The host drops a record's
  status once its terminal's shell is the foreground again, so an agent that
  quit without a session end (Codex's `exit`, Antigravity) marks neither the
  prompt nor the next command. The record and its session stay for 6.3. A split terminal's row
  shows the bell when any of its panes needs you, and the rail counts panes.
- **Only a notification that waits on the person needs you** (10.3). Claude
  Code's `Notification` rings for a `notification_type` of `permission_prompt`,
  `elicitation_dialog`, `elicitation_url_dialog`, `agent_needs_input` or
  `quota_auto_resume_stale`, or for none (a Claude Code from before the
  field). The others in [its matcher table](https://code.claude.com/docs/en/hooks)
  say that something happened and wait on nothing — `idle_prompt`, the
  reminder a minute after a turn ends, would flip a finished turn back to
  _needs you_ — and a type it adds later is ignored until it is listed.
- **A session that ended for no reason of its own keeps its record** (10.3).
  A `SessionEnd` whose `reason` is `other` retires nothing, so that a shell
  hung up at a logout leaves the record its reboot resumes from; `clear`,
  `resume`, `logout`, `prompt_input_exit` (a quit at the prompt) or no reason
  still retire it. Nothing when the hook runs tells a hangup from a quit: the
  agent and its shell are both alive, waiting on the hook, and the terminal
  is not hung up while the host can still hear it. So this is a trade: a quit
  that says `other` keeps a record that a later reboot resumes, as a Codex
  `exit`, which sends no session end, already does. Checklist 11.5 checks on
  a real install what each agent sends on a hangup and on `/exit`, Ctrl+D
  and Ctrl+C.
- **Grok's `SessionEnd` retires nothing** (LC-299b 1). 11.5 found that Grok
  1.0.116 gives the reason `shutdown` for every quit and for a logout alike,
  so its record stays, whatever the reason, until the terminal is closed or
  another session starts there. A Grok that was quit is therefore resumed by a
  later reboot, as a Codex `exit` is.
- **An idle Claude Code session is not resumed** (LC-299b 5). Claude Code
  writes a session's transcript only once a prompt has been sent, and
  `claude --resume` of a session without one exits at once. A `SessionStart`
  whose `transcript_path` is not on disk is therefore recorded without its
  session id, which the first prompt's event supplies, so a terminal left idle
  gets a plain shell after a logout and the note that says so.
- **An unreadable records file is never saved over** (10.2). Only a missing
  `agents.json` is "no records yet". One that exists but cannot be read is
  moved aside to `agents.invalid.json`, as one that does not parse is, or to
  the first free `agents.invalid.<n>.json` when an earlier one is there; if it
  cannot be moved either, the host keeps its records in memory and saves none.
- **An oversized hook payload is still read** (11.1). The command keeps the
  first 1 MiB of a hook's JSON, reads the rest to nothing so the agent never
  writes into a closed pipe (outside a LongClaw terminal too), and reads the
  top-level string fields before the cut. Claude Code writes the event's
  name, session and folder before a tool's input and output.

### Layout and interaction

- **The rail.**
  - One flat list of square initial tiles in the registry's stored `order`,
    each coloured from its project's theme. Drag reorders it, and ⌘1–9 counts
    its positions.
  - The active project's tile has an edge bar and a filled tile.
  - An unreachable project's tile keeps the ⚠ state.
  - **A tile has no right-click menu.** Today's project-row menu goes: Star
    with Starred, and _Rename_ and _Remove from app_ to the project's Settings
    (its Name field and its danger zone).
  - The name is the tile's tooltip and part of its accessible name, and the rail
    uses roving focus.
  - The only badge is the count of the project's agents that need you, on every
    tile including the current project's.
  - **Starred is removed as a concept:** no Star or Unstar. The `starred` field
    in the registry is ignored, not deleted.
  - The **+** tile at the bottom offers _Create Project_ and _Open Folder_,
    replacing the sidebar footer's pair. _Create Project_ opens today's create
    form in the project column.
- **Docking.** The ticket panel docks beside a terminal at 340px, and the PTY is
  resized to the columns left. Below a 60-column floor the ticket chip is hidden,
  and a docked panel closes when the window narrows past the floor.
- **Keys.** These are recorded in the design docs' keyboard and focus map, in the
  section on terminals, the rail and tabs:
  - **In a pane, only these app keys are kept:** ⌘K, ⌘T, ⌘W, ⌘D, ⇧⌘D, ⌘1–9,
    ⇧⌘[ / ⇧⌘], ⌃Tab / ⌃⇧Tab, ⌘Q, ⌥⌘Q, ⌘C / ⌘V / ⌘A, ⌘+ / ⌘− / ⌘0,
    ⌥⌘ + arrows and ⌘F. Every other key goes to the shell.
  - The Ctrl-as-⌘ rule is off inside a terminal.
  - ⌥ is Alt or types the macOS characters, as Settings → Terminal → _Option as
    Alt_ says: Auto, On, Off, Left only or Right only (LC-309v). Auto is Alt when
    the input source is U.S. or ABC, and characters for any other. It is kept in
    the device preferences and applies to open terminals at once.
  - ⇧Return sends Esc+Return, so it adds a line in an agent's prompt instead of
    submitting (LC-309v). An ended shell restarts only on plain Return.
  - ⌘← and ⌘→ go to the start and end of the line, and ⌘Delete deletes back to its
    start (LC-309v). They send ⌃A, ⌃E and ⌃U. A program that draws the whole
    screen gets Home and End for the arrows, since ⌃A changes a number in vim and
    can be tmux's prefix; so does one that asked for application cursor keys, in
    that form. ⌘ alone: ⇧⌘← and ⇧⌘→ send nothing.
    - zsh's ⌃U deletes the whole line, wherever the cursor is; ⌃Y brings it back.
      In its vi mode it deletes back to where inserting began.
    - A shell in vi mode without application cursor keys has no key for the line's
      start that also works in the others: ⌃A and ⌃E type themselves there.
      A zsh in vi mode that asks for them but binds no Home there gets a new line
      and an `H`.
    - ⌃U means something else in some full-screen programs: nano pastes the last
      cut text, and vim's normal mode and less scroll up half a page.
  - _Close Window_ loses ⌘W and gets no shortcut. The menu item and the red
    traffic-light button stay, and both quit the app.
- **The terminal row's menu** opens on right-click, ⇧F10 or the context-menu key:
  _Rename_, _Split Vertically_ (⌘D), _Split Horizontally_ (⇧⌘D), _Open Ticket
  KEY_ (ticket terminals only), _Restart Shell_ (exited terminals only), a
  separator, then _Close Terminal_ (⌘W, shown only while the terminal has one
  pane).
- **A pane that cannot be drawn** (LC-300i): when the terminal's code fails to
  load, or throws as it opens or draws, only that pane is lost. It says so, says
  the shell is still running where it is, and offers _Try Again_ and _Close
  Terminal_ (_Close Pane_ in a split). The board and the other terminals stay.
  _Try Again_ takes the keyboard wherever the shell would have, so nothing typed
  at a failed pane goes to the one beside it.
- **The pane's menu:** _Copy_, _Paste_, _Select All_, _Clear terminal_, a
  separator, then _Split Vertically_, _Split Horizontally_ and _Close Pane_ (⌘W).
- **Files dropped on a pane, and pasted images** (LC-309v), arrive as paths:
  absolute, escaped so that nothing in a name can run or press Return, each with
  a space after it, and never with Return.
  - WebKit gives the page no path, so Rust notes a drop's paths as macOS hands
    the drop to the webview, and answers once, for that drop, when a pane asks.
    The window's `dragDropEnabled` stays off: on, it takes the board's drags.
  - ⌘V and _Paste_ paste text whenever the clipboard has any of its own. An
    image's web address, copied with it, is not: it is text that matches the
    clipboard's URL, or the lone `<img>` in its HTML. Otherwise files
    copied in Finder paste as their paths, and an image as the path of a PNG
    saved in the user's cache folder (`pasted-images`, readable by them alone).
    An image is kept for a week, or less if they come to 1 GB together.
  - A drop or copy with a file that is gone, or whose name cannot be read, adds none of its files,
    and says so.
  - A file or link dropped where nothing takes one is refused, so it never
    replaces the app.
  - In a program that asked for bracketed paste, pasted text cannot end its own
    paste and run (LC-313c), whichever way it was pasted. Control characters
    but tab and the line ends go in as pictures, such as ␛ for ESC, and the C1
    ones as `�`. Without bracketed paste, a line that ends in Return still runs.
- **A program copying text** (OSC 52, LC-309v): vim, tmux or a program over SSH
  can put text on the Mac clipboard, and none can read it.
  - The pane acts on it, and nothing else does: the host's model ignores the
    sequence, copy or read. A read gets no answer, and no reply or environment
    says there is one to be had.
  - Only a pane its window is showing copies: one in the open tab, any pane of a
    split. A program in another tab, or in a terminal no pane is attached to,
    copies nothing. The window itself is not checked, so that a copy followed at
    once by ⌘Tab still lands: a minimised or covered window, or one on another
    Space, can copy for as long as WebKit keeps running the page.
  - An old copy is never made again: none is taken from a snapshot, nor from
    output more than 5 seconds old, which a window that was out of sight draws
    when it is next shown. The host also leaves control characters out of the
    title it puts in a snapshot, since they could spell one.
  - What counts is UTF-8 text in strict base64, up to 1.4 million characters of
    it, for the selections `c`, `s` or none named. `p` and the rest are not the
    clipboard. An empty copy clears nothing, and text holding the end-of-paste
    marker is refused.
  - The clipboard is written at most four times a second, with the latest copy.
  - Nothing is said on screen, for a copy or a refusal.
- **File paths** (LC-309v): ⌘-click on a path such as `src/App.tsx:42` opens the
  file in a code editor, at its line, or shows it in Finder. It never runs one.
  - **What is a link:** text that names a file or folder on this Mac, checked as
    the pointer rests on its line. A path is full, from `~/`, or from the folder
    of the program in front (the shell's, at a prompt) as it is now, not as it
    was when the text was printed. `:42`, `:42:7`, `:42-50`, `(42)` and `(42,7)`
    are positions. git's `a/` and `b/` are tried with and without. A name with
    spaces needs quotes or backslashes. A path is followed over rows the
    terminal wrapped, not over line breaks a program put in. A word alone, such
    as `src`, is not asked about; up to 64 paths on a line are.
  - **Which editor:** the app macOS opens that file with, if it is VS Code,
    Cursor, Zed or VSCodium, and otherwise the first of those, in that order,
    that is installed. With none, Finder. There is no setting. An editor is
    added once its own source or public pages say how it opens a file at a line.
  - **What goes to Finder anyway:** a folder, an app and a `.code-workspace`
    file, since an editor could run what a folder holds. A script or a program
    opens in the editor as text. The editor is started by its bundle id, never
    by the file's own type, and no shell is involved. Someone who can write to
    the disk could put a folder in a file's place between LongClaw's check and
    the editor's own. The editor could then open it as a folder, and only its
    own trust question stands in the way of what the folder holds.
  - The line travels in the editor's own address, such as `vscode://file/…:42:1`.
    VS Code and its relatives ask before they open one, until told not to. A path
    with a `:` in it opens without its line, since they would misread it.
  - **On another machine:** while `ssh`, `mosh`, `docker` and the like are in
    front there are no file links, since the paths are not this Mac's. After they
    end, a path left on screen is a link if this Mac has the same one.
  - Only the program in front is known. When something else runs the session,
    such as `tmux`, `screen`, `sudo ssh` or `gh codespace ssh`, the other
    machine's paths, full ones included, are links to this Mac's files of the
    same name, where it has them. Inside `tmux`, a relative path is read from
    where `tmux` was started.
  - **Hovering contacts nobody:** a path that reaches a network or automounted
    volume, even through a link, is not a link, and neither is one inside a cloud
    folder that is not downloaded. So a project on a network volume has no file
    links. A pipe, a socket or a device is not one either.
    Where a volume is mounted is told by the folder it is in, not by spelling:
    beside a network volume, a name with letters past ASCII is a link only when
    it is spelled as it is on disk.
  - A lookup is given one second, and one runs at a time in the whole app. While
    a disk hangs, no pane finds file links, and a click on one already shown says
    the file could not be found. Web links and the rest of the app carry on.
  - A click opens the file only if the row still says the same.
  - The page learns only whether each path is there, and needs an open terminal to
    ask. A page with a terminal could type `ls` into it, so this adds nothing.
  - A `file://` hyperlink (OSC 8) is not a link: it can point somewhere its text
    does not say. If its text is a path, that is a link by the rules above.
- **Scrollback.** 10,000 lines per pane in the app.
- **The card.** The properties row is removed, along with its height tokens.
  Under the title:
  - **Row 1, status**, in this order:
    - **The type as an icon** in the type's own label colour: a bug, a star for
      a feature, a check for a task, a wrench for a chore, an arrow for an
      improvement, a page for docs, and a diamond for any type a project names
      itself. Its name is the tooltip and is read out as `Type: {name}`.
    - **The points as `3pt`.** A t-shirt size or a duration is shown as written.
    - **The checklist fraction and a pie.** The pie is 12px, filled exactly to
      the share rather than in steps, and in the acknowledgement colour as the
      meter was. A finished checklist has no pie: `31/31` stands alone.

    Every mark in the row has a fixed width, so nothing shortens. The fullest
    row (a project's own type, 13pt, 12/31) fits the row's 224px. Later status
    marks are added at the end.

  - **Row 2, labels.** Up to three, each shortening with an ellipsis rather than
    wrapping.
  - **Then the acknowledged line** an agent's write adds, for two minutes or until
    the ticket is opened.
  - **A row is drawn only when it has content.** Labels with no status take row
    1's place. A card with neither keeps today's empty 20px row.
  - **The height stays arithmetic** from the ticket's data, never measured:
    108px, plus 24px with both a status and labels, plus 28px while
    acknowledged. `card-height-guard` learns these rows.
- **Removing a project** stops its shells and deletes its terminal state and
  resume records. Files are never touched.
- **An unreachable project** keeps its live shells running and visible, and
  refuses new terminals. After _Locate…_, existing shells stay where they are and
  new ones use the new root. A shell that ends while the project is unreachable
  is dead: it never restarts somewhere else, and its banner offers _Close
  Pane_ while the terminal is split, closing that pane alone so its live
  siblings stay (as ⌘W does), and _Close Terminal_ otherwise.

### IPC (ADR 0007)

- **Commands** cover request and response: create, close, rename, split, resize
  and input; the `TerminalStore`; and the hook installer's state.
- **A per-pane `Channel`** carries the output stream: a snapshot frame, then data
  frames, then an exit frame. The global project-event topic is never used for
  output. Data frames cross as raw bytes, joined for up to 4 ms when they come
  close together, and the others as JSON (LC-309v 12).
- **Errors** cross as the closed tagged shape (ADR 0010).

## Testing Decisions

A good test here drives a real boundary and checks what a user or another
process would see. It does not check how a module arrived at the answer. Three
seams were agreed for this work.

1. **The host's socket protocol (new; the main seam).** Integration tests start a
   real host process and talk to it only through its Unix socket, as the app
   will. They cover:
   - start a shell, write input, resize, and read the stream;
   - reattach, getting a snapshot then the live stream;
   - the exited and stopped rules;
   - agent events and resume records;
   - the handover between two hosts, with the shell surviving;
   - the one-host claim, including that an unreachable host is never treated as
     dead.

   Plain unit tests sit underneath for the claim, the handover framing and end
   marker, the start-time check before signalling, the "running" rule and the
   snapshot round trip (vim, alternate screen). All of these run in
   `test:rust` with the feature on in `verify`.

2. **The app's IPC boundary (exists already).** Every new command result, error and
   stream frame is added to the shared JSON fixture. Rust asserts the fixture
   and the frontend replays it, as ADR 0007 set up for the architecture probe's
   stream. All UI behaviour is tested above this line, against a stub terminal
   service in vitest and in WebKit, the same way `a11y:audit` and the probes
   already drive the real `App` over stubs. That covers:
   - the rail, tabs and their keys;
   - the terminal list, inline rename, the menus;
   - the ⌘W and Quit and Stop dialogs;
   - the docked panel and the card rows.
3. **Agent hooks, as two small surfaces over files.**
   - The `longclaw terminal agent-event` command is tested like the existing CLI
     commands: hook JSON on stdin must produce one message at a stub socket, and
     nothing outside a LongClaw terminal.
   - The installer is tested on fixture settings files in a temporary home
     folder: merge alongside other tools' hooks, backup, repair of a missing,
     edited or duplicated entry and of a stale path, a file that is not valid JSON
     left alone, and a switch turned off staying off.

There is deliberately no seam between the app and xterm.js. The renderer is a
library, and it is checked in a real WebKit by the gates below.

**Gates, new and extended:**

- **`probe:terminal` (new, run locally, each run quoted in the PR).** Its cases:
  - restart reattach: same PID, the counter kept going, the screen matches;
  - a handover between two host builds;
  - agent resume through a fake agent, never while the original is alive;
  - the ⌘W rule for an idle shell, a foreground job and a background job.

  Its `--self-test` closes each PTY before sending and must see the shell
  lost.

- **`perf:terminal` (new).** Throughput, and reattaching 20 terminals.
- **`a11y:audit`.** New rows for the rail, tabs, terminal list, menus and dialogs,
  keyboard-only.
- **`probe:header`.** The terminal header stays one row at every window width.
- **`npm run matrix`.** The terminal palette, unchanged across theme × appearance,
  the prompt icons, with their font loaded, blocked and late, and the font
  settings on an open, a hidden and a restarted pane (LC-309v).
- **`audit:network`.** The host adds no peer.

  As built in 7.2: no release has shipped a terminal host, so `probe:terminal`
  hands over from a pinned commit's host instead, 7.1's merge (`5ef6410`, the
  first with the frozen `hello`), built in a temporary git worktree and never
  downloaded. Its `handover-from-baseline` and `launchd-from-baseline` cases
  are the handover and launchd cases with that host as the old build, and every
  handover checks the old host answers `hello` from a version that can hand
  over, no newer than the receiver's. The pin moves to a release tag once a
  release ships terminals, and with each release after that changes the host.
  `audit:network` audits the release bundle and, since 8.3, the host it
  carries, found by its two launchd
  labels, since it is not the app's child: any inet socket of the host's is a
  finding, loopback included, and control C8 fails a run that never saw a
  host. `--self-test-host` loads a debug host under a label of its own, clean
  and then with an `open-peer` sabotage, and must see the first clean and the
  second reported. The release pass itself is a person's, on a quiet machine.

- **`card-height-guard`.** It learns the new card rows. `perf:board` and
  `perf:list` are quoted when the card changes.
- **`tab-order-guard`.** It holds for every new button.

**Prior art.**

- The Rust integration tests that drive the engine end to end, including the
  agent round trip.
- The CLI tests.
- The `bundle_replace` and update probes. Like `probe:terminal`, they work on
  real processes and real files, refuse to report on what they can't drive, and
  carry a `--self-test` inversion.
- `probe:drag`, `probe:checklist` and `a11y:audit` for driving the real UI over
  stubs in WebKit.

## Out of Scope

- macOS notifications and a Dock badge for agents that need you (LC-293w).
- Custom project icons and colours in the rail (LC-292j).
- Terminal marks on board cards and list rows: decided against, not deferred.
- Starting an agent from LongClaw, and per-project agent commands.
- Prompt marks and other shell integration that edits rc files: a later, opt-in
  feature.
- An "unread output" state.
- Hooks for Cursor's terminal agent until it is confirmed to run them. Resume for
  Antigravity until it can resume a chosen session.
- Any right-click menu on a rail tile: renaming and removing a project stay in
  its Settings.
- Windows, Linux, Intel and remote terminals. Sharing terminal state with a team.
- Bringing the shipped app's copy in line with the copy guidelines (LC-294y).

## Further Notes

- **Prototype.** `docs/ux/prototypes/LC-291a-Terminals-And-Project-Rail.html`
  drew every state in twelve approved scenes. Checklist item 8.4 deleted it once
  this spec and every slice had landed; it is in the history at `7511358`.
- **Copy.** The settled copy deck is in the ticket, under _Copy deck_. A string
  changed during the build goes through the deck and
  `docs/design/copy-guidelines.md` first.
- **What the spike checked first.** The host spike (checklist 2.1) confirmed
  Grok's and Gemini CLI's hook events and resume commands against their
  documentation; the findings are under _Agents_. Whether Grok runs hooks
  from the user-level Claude Code settings was settled on a real install: it does (10.5).
- **Launch.** The last slice lifts the "no terminals" rule on the website, in the
  README and in the release notes, and adds the changelog entry, a blog post, the
  landing-page changes and a terminals docs page that explains the agent hooks.
