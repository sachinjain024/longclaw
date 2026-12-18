---
title: "Restore the window and what was open when the app restarts"
product: LongClaw
status: proposed
ticket: LC-279b
---

# Restore the window and what was open when the app restarts

The spec for [LC-279b](../../.longclaw/tickets/LC-279b/ticket.md). Written on
2026-12-18 from the ticket as filed and as extended by the same day's report
(_Also: reopen what was open_), the window setup in `tauri.conf.json` and
`lib.rs`, the device preferences LC-49 and ADR 0012 put in a file, LC-238s's
remembered panel width, the ticket panel and dock in `App.tsx`, and the
terminal store LC-291a 4.1 added. It is a product brief with the decisions an
implementer needs. It has no new screens, so there is no prototype step.

## Problem Statement

A restart loses where the person was, in two ways.

**The window.** LongClaw always opens at a fixed 1180×780 window
(`tauri.conf.json`), wherever macOS puts it. On a large display it starts as a
small window that has to be dragged out on every launch, and moving or resizing
it is forgotten on quit.

**What was open.** LC-49 brings back the last project, board or list, the
ordering and the filter. It does not bring back what was open on top of them.
Open a ticket so its panel shows, quit, relaunch: the board shows and the panel
is closed. The 2026-12-18 report says the same of a terminal. LC-291a promises
that a terminals build reopens on the terminal tab each project was last on
(its user stories 17 and 67), and the terminal store keeps that tab. The report
does not say which build it came from, so whether that promise fails in the app
is not yet known.

## Solution

A restart puts back the window and what was open in it.

- **The window** opens where it was left: same display, same frame, zoomed if it
  was zoomed. The first launch, with nothing saved, opens zoomed to fill the
  main display's usable area (inside the menu bar and the Dock). A saved frame
  that can no longer be reached falls back to the first-launch frame. The window
  is shown only after its frame is set, so it never flashes at the default size.
- **What was open** comes back once the project's tickets have loaded: the
  ticket panel on the board or list it was over, and in a terminals build the
  terminal tab and the ticket docked beside it. If the ticket or terminal is
  gone, the project opens with nothing on top, and nothing is said about it.

Neither half writes to a project. Both are device-local and live in Application
Support, never in `.longclaw/`.

## Acceptance Criteria

The window criteria are the ticket's as filed, with its _(Confirm.)_ answered
(D3) and "saved per display" made precise (D3, D4).

### The window

- [ ] With no saved state, the window opens zoomed to fill the usable area of
      the main display, never under the menu bar or the Dock (D4.1).
- [ ] Moving or resizing the window, then quitting and reopening, restores the
      same position and size on the same display.
- [ ] A window that was zoomed when quit reopens zoomed, and the green button
      returns it to the frame it had before zooming. A window in a full-screen
      Space when quit reopens zoomed, not in a new Space.
- [ ] If the saved display is gone, the window opens filling the main
      display. It never opens off screen: a restored frame always lands wholly
      inside its display's usable area, title bar included (D4).
- [ ] The restored size is never below 760×620. A saved size larger than the
      display's usable area is clamped to it, and the frame is moved inside it.
      This holds when the saved display is still connected at a new resolution
      or in a new place in the arrangement: the window comes back on that
      display, moved with it and clamped to it, not on the main display (D4).
- [ ] The state is written on a move or resize (debounced), on zoom, and on
      quit, so a crash or force-quit keeps the last known frame.
- [ ] Nothing shows at the default size before jumping to the saved frame: the
      window is shown only once its frame is set.
- [ ] Window state lives in `window-state.json` in Application Support, not in
      any project's `.longclaw/`. It is per machine and never shared through
      git. Nothing in it touches the network.

### What was open

- [ ] A restart reopens the ticket panel that was open at quit, over the board
      or list it was on. When Board is the tab showing, focus is in the panel
      and `Esc` returns focus to its card.
- [ ] A ticket renumbered while the app was closed reopens under its new key.
- [ ] A deleted, archived or unreadable ticket, or one whose card the restored
      filter hides, opens nothing, and says nothing.
- [ ] Anything the person does before the tickets load wins over the restore.
- [ ] In a terminals build, a restart reopens the terminal tab each project was
      on, with the ticket docked beside it if one was and the window is wide
      enough. Board's panel behind it is restored too, without leaving the
      terminal tab, and focus is the terminal's.
- [ ] A closed terminal leaves the project on Board. A terminal whose shell
      ended reopens in LC-291a's ended state, not on Board.
- [ ] A release build without terminals ignores any remembered terminal or
      dock.
- [ ] An unreachable project opens nothing over its unreachable state.

## User Stories

### The window

1. As someone on a large display, I want the first launch to fill the screen,
   so that I do not drag a small window out before I can see the board.
2. As someone who placed the window, I want it to reopen at the same place and
   size after a quit, so that the layout I chose is the one I get.
3. As someone who zoomed the window with the green button, I want it to reopen
   zoomed, and to un-zoom to the frame I had before, so that the green button
   still means what macOS says.
4. As someone who quit while the window was in a full-screen Space, I want it
   to reopen as a normal window filling the screen and not in a new Space, so
   that launching does not take over a Space I did not ask for.
5. As someone with an external display, I want the window to reopen on that
   display when it is connected, so that it stays where I work.
6. As someone who unplugged that display, I want the window to open filling the
   main display, so that it never opens off screen or with its title bar out of
   reach.
7. As someone whose display changed resolution, I want a saved frame larger
   than the display shrunk to fit it, so that every edge and the title bar are
   on screen.
8. As someone whose Mac crashed or who force-quit the app, I want the last place
   I moved the window to come back, so that a crash costs nothing.
9. As someone with a dev build beside the release (LC-278f), I want each to keep
   its own window frame once they have different app IDs, so that one does not
   move the other.

### What was open

10. As someone reading a ticket, I want a restart to reopen its panel over the
    board or list I was on, so that I carry on where I stopped.
11. As a keyboard user, I want focus to land in the reopened panel as if I had
    opened it, and `Esc` to close it back to its card, so that a restored panel
    behaves like any other. (When a terminal tab is showing, focus is the
    terminal's, as story 16 needs.)
12. As someone whose ticket was deleted while the app was closed, I want the
    project to open with nothing on top and no message, so that I am not told
    about a ticket I may have deleted myself.
13. As someone whose ticket was archived while the app was closed, I want the
    board or list to open with nothing on top, so that a restored panel is only
    ever over a surface that draws its ticket.
14. As someone whose ticket was renumbered (`longclaw ticket renumber`), I want
    the panel to reopen on the same ticket under its new key, so that a key
    change does not lose my place.
15. As someone who did something before the tickets loaded (opened a ticket,
    pressed `C`, switched project), I want what I did to win, so that a restore
    never takes the screen back from me.
16. As someone in a terminals build, I want a restart to reopen the terminal tab
    I was on, with the ticket docked beside it if one was, so that LC-291a's
    "reopen exactly where you left off" holds.
17. As someone whose terminal was closed, I want the project to open on Board,
    so that a closed terminal does not come back.
18. As someone whose shell ended while the app was closed, I want the terminal's
    own ended or crashed state (LC-291a), not Board, so that I can still choose
    _Resume_ or _Restart Shell_.
19. As someone in a release build without terminals, I want a terminal that a
    dev build remembered to be ignored, so that the release opens on Board.
20. As someone whose project folder cannot be found at launch, I want the
    project's unreachable state and nothing opened over it, so that nothing
    claims to show a ticket that cannot be read.

### The developer and reviewer

21. As a developer, I want the launch frame decided by one pure function over
    the saved record and the connected displays, so that every edge case is a
    unit test rather than a cable to unplug.
22. As a reviewer, I want the panel restore tested at the `App` seam with the
    preferences document, so that a relaunch is an assertion in the suite.

## Implementation Decisions

### D1. The window: a small module of our own, not `tauri-plugin-window-state`

The ticket asks whether `tauri-plugin-window-state` covers this. It does not
add anything that touches the network: it uses the filesystem and Tauri's window
API only. It does not cover enough of the ticket to rely on it. From its v2
source:

- **It writes to disk only on exit.** A move or resize updates an in-memory
  cache; the file is written on `RunEvent::Exit`. A crash or force-quit loses
  every change since launch, which fails story 8.
- **Its off-screen check is weak.** A saved position is applied if any of the
  window's four corners is inside any monitor. A window with one corner on
  screen and its title bar off the top or side is "on screen" by that test, and
  the size is applied whatever the position check said.
- **It never clamps.** No check against the display size or the minimum size.
- **It restores full screen** with the default flags, which story 4 rules out.
- **It has no first-launch rule.** With nothing saved it leaves the configured
  1180×780.
- **It knows nothing of displays.** No record of which display the frame was on.
- It stores `.window-state.json` in `app_config_dir`, apart from the files this
  app writes through `core::storage`.

Each could be worked around (`save_window_state` from a debounced handler,
flags without `FULLSCREEN`, our own checks before and after), and that leaves a
dependency we override at every point. So the decision is a window-frame module
in the desktop crate:

- **A pure decision.** `launch_frame(saved, displays, minimum) → Launch`, where
  `Launch` is a logical frame plus whether to zoom. No Tauri types in it, so it
  is unit-tested the way `zoom.rs`'s ladder is.
- **A store** for one record, `window-state.json` in the app data folder beside
  `device-preferences.json` and `project-registry.json`, written with
  `atomic_write`. Like `PreferencesStore` it never fails to load: a file that
  does not parse is moved aside and the launch is a first launch.
- **The wiring** in `setup` (which builds the window, D6) and
  `on_window_event`.

Tauri 2.11 has what it needs: `available_monitors`, `primary_monitor`,
`Monitor::work_area` (the usable area, inside the menu bar and the Dock),
`is_maximized`/`maximize` (on macOS, the zoomed state) and `is_fullscreen`.

### D2. Why a second file, and why Rust reads it

ADR 0012 says Rust keeps the preferences document and does not read it. The
window frame cannot follow that rule: it must be applied in `setup`, before the
window is shown and before the webview has loaded, so the webview never sees it.
Putting a Rust-read field in the webview's document would break ADR 0012's
"Rust does not read the document". So it gets its own file, which Rust owns and
reads. ADR 0012's reason for a file (durable and testable) applies unchanged. No
new ADR is proposed; a paragraph in the module's header says why.

### D3. The record

```text
{ version: 1,
  frame:   { x, y, width, height },          // logical points, the un-zoomed frame
  zoomed:  bool,
  display: { name, x, y, width, height } }   // the display the frame was on, logical
```

- **Logical points**, not physical pixels, so a display whose scale changes
  does not double or halve the window.
- **`frame` is always the un-zoomed frame.** While the window is zoomed or in
  full screen, move and resize events are not recorded, so zooming does not
  overwrite the frame the green button returns to. This is the plugin's
  `prev_x` idea, kept.
- **Full screen is saved as `zoomed: true`** (story 4). The app never restores
  a full-screen Space.
- **The display is identified by its name.** The saved frame of the display
  is used only to tell apart two connected displays that share a name (two
  identical monitors): the one whose current origin is nearest the saved
  origin is taken. It is never required to match. A display that changed
  resolution, scale or place in the arrangement is still the same display: D4
  moves the window with it and clamps it to what it is now. "Saved per display" in the ticket
  means this: the record says which display, and a missing display falls back
  (D4). One record per display arrangement was considered and left out: it adds
  a map and an eviction rule for a case the fallback already handles.

### D4. The launch rule

In order:

1. **No record, or one that did not parse:** fill the **main display** (the one
   with the menu bar, `primary_monitor`). Set the window to the configured
   1180×780 centred in that display's usable area, then zoom it. The window
   fills the usable area, and the green button returns it to a sensible size.
   It is a zoomed window, not a full-screen Space.
2. **The saved display is gone** (no connected display has its name): as 1.
   Otherwise the saved display is that one, or the nearest of the same-named
   ones (D3), at its **current** frame and usable area.
3. **Otherwise** restore the frame on the saved display, in this order:
   1. **move it with the display:** translate the saved frame by the display's
      current origin minus its saved origin (both in the record and the
      display set), so a display moved in the arrangement carries the window
      with it;
   2. **clamp its size** to no larger than the display's current usable area
      and no smaller than the minimum, 760×620 (`tauri.conf.json`);
   3. **move it inside** the current usable area, so every edge, the title bar
      included, is on that display. A frame that was on a part of the display
      that no longer exists (it got narrower or shorter) is pulled back in by
      this step.

   Then zoom it if `zoomed`.

There is no separate reachability test. A matched display always yields a
frame wholly inside its usable area, so the title bar is in reach by
construction, and the only fallback to the main display is a display that is
gone (2) or no record (1).

When a display is smaller than 760×620, the minimum wins and the frame is placed
at the usable area's top-left.

### D5. When the record is written

- **On move and resize, debounced**: 500ms after the last event, so a drag
  writes once. A crash loses at most that half second (story 8).
- **On zoom and un-zoom, and on entering full screen**, at once.
- **On exit** (`RunEvent::Exit`), from the window's state at that moment.

A write that fails is logged and dropped. It never surfaces in the UI: a
forgotten frame is a smaller fault than a toast about a file the person has
never heard of.

### D6. No flash

**Why the obvious order flashes.** "Apply the frame, zoom, then show" does not
run in that order on macOS with the `tao 0.35.3` this build pins (Cargo.lock).
`setup` runs on the main thread, and there `set_position`, `set_size` and
`maximize` do not change the frame: tao queues each on the main dispatch queue
(`set_frame_top_left_point_async`, `set_content_size_async`,
`set_maximized_async`, `tao/src/platform_impl/macos/util/async.rs`), while
`show` is synchronous (`make_key_and_order_front_sync`). The window would be
ordered front at 1180×780 and then move, resize and animate its zoom. Every
first launch zooms (D4.1), so every first launch would flash.

**The order this spec requires.** One rule for every launch: build hidden,
zoom if zoomed, then show from the main dispatch queue. Each step is settled
from the pinned source (`tauri-runtime-wry 2.11.4`, `tao 0.35.3`,
`dispatch2 0.3.1`, all in Cargo.lock) except where marked:

1. **The window is built in `setup`, hidden.** The `main` entry in
   `tauri.conf.json` gets `"create": false`, and `setup` builds it with
   `WebviewWindowBuilder`, giving the builder the decided frame (`position`,
   `inner_size`, the minimum) and `visible(false)`. The size is the window's
   from construction: tao passes the builder's size, and its position as the
   content origin, to `initWithContentRect:` (`tao/.../macos/window.rs`,
   `create_window`). **The position is not final at construction.** Because
   that origin is the content's and the title bar is added above it,
   `tauri-runtime-wry`'s `create_window` calls `set_outer_position` with the
   builder's position right after building (`tauri-runtime-wry/src/lib.rs`,
   "On macOS, `with_position` uses the content origin"), and tao queues that
   move on the main dispatch queue (`set_frame_top_left_point_async`,
   `util/async.rs`). Until it runs, the window sits about one title bar
   higher than decided. The builder's `maximized(true)` is not used either:
   tao applies it with `set_maximized` after ordering the window front
   (`window.rs`, `UnownedWindow::new`).
2. **Zoomed** (every first launch, and a zoomed restore): call `maximize()`.
   tao queues the native `zoom:` on the same main dispatch queue
   (`set_maximized_async`), behind the move.
3. **Then the show, queued, in every case.** `setup` enqueues one block with
   `dispatch2::DispatchQueue::main().exec_async`, behind the move and, if
   there is one, the zoom. The main queue is serial and first in, first out,
   so the block runs after both. The block calls Tauri's own `show()` and
   `set_focus()` on the window: it runs on the main thread, where
   `tauri-runtime-wry`'s `send_user_message` handles the message inline, and
   tao's `set_visible(true)` and `set_focus` are synchronous
   (`make_key_and_order_front_sync`). That keeps tao's show and activation
   path and needs no `unsafe` Objective-C. `dispatch2` is already in the build
   through tao; the step declares it directly. A show called straight after
   the build, even for a window that is not zoomed, would order the window
   front before the queued move and show it jump by a title bar. Tauri's
   `run_on_main_thread` is not used to queue the show: it goes through the
   event loop, and its order against the dispatch queue is not something the
   source promises.
4. **To verify on a packaged build, with a fallback.** Two things cannot be
   settled from the source: that `zoom:` on a window not yet ordered front
   takes the zoomed frame without an animation that shows, and that it records
   the pre-zoom frame so the green button returns to it. If either fails, the
   fallback for a zoomed launch is to build the window at the display's usable
   area (step 1's frame is the zoomed frame), skip `maximize()`, and show it by
   the same queued block as step 3, so it too lands after Tauri's queued move.
   For a titled, resizable window tao's `is_zoomed` asks AppKit's `isZoomed`
   (`window.rs`), so whether that window then reads as zoomed is part of the
   same packaged check. The un-zoomed frame stays in our record (D3), and the
   step says in its PR what the green button does then.

**It does not wait for the webview to paint.** Whatever the window shows before
React's first render today, it shows at the restored frame.

**Failure still shows a window.** If anything in the restore fails (no monitors
reported, the decided frame refused), the window is built visible at the
configured 1180×780 with no position, so `tauri-runtime-wry` queues no move.
If building the window fails, it is built again from those defaults. And a
launch whose queued show has not run within one second of `setup` is shown
then, from a timer, so a queued call
that never runs cannot leave the app with no window. Not showing the window is
the one failure worse than a wrong frame.

### D7. What was open: in the project's workspace record

Board's open ticket is recorded in the project's `ProjectWorkspace`, beside the
view, ordering and filter LC-49 already keeps there:

```ts
export type ProjectWorkspace = {
  view?: ViewMode;
  ordering?: OrderingMode;
  filterQuery?: string;
  /** The ticket Board's panel was open on, by id (LC-279b). */
  openTicketId?: string;
  /** The ticket docked beside a terminal, by id (LC-279b; terminals builds). */
  dockedTicketId?: string;
};
```

- **Per project**, as the report asked. The view and filter it sits on are
  already per project, and the record has to name a ticket of that project.
- **By ticket id, not key**, so a renumber (`file_format.md`, LC-232) does not
  lose it (story 14). The index row carries `id`. A degraded row has no
  trustworthy id, so a panel open on an unreadable ticket is not recorded.
- **Written as the panel opens and closes.** The workspace record already
  persists through `rememberProjectWorkspaces`, coalesced at 150ms and flushed
  on unmount, so this adds no new write path and a crash loses at most that.
- `adopt()` validates both as non-empty strings. A build older than this one
  drops them on its next write, as it drops any field it does not know.

The panel width (LC-238s) stays top-level and unchanged. It already comes back.

### D8. What was open: when and how it is restored

- **Launch only.** The record is consulted once, for the project the launch
  opens, when that project's first snapshot arrives. Switching projects within
  a session keeps today's behaviour. Whether a switch should also reopen is an
  open question (Q2).
- **After the snapshot, not before.** The restore needs the ticket rows to
  resolve the id and to decide what is still there. Until they arrive nothing
  is opened, so no panel is ever drawn empty.
- **The person's first action cancels it.** If the person opens a panel, a
  create surface, the palette or a dialog, or changes project or tab, before
  the snapshot arrives, the restore is dropped (story 15). The app's own
  restores are not the person's action: LC-49 bringing back the view and
  filter, and in a terminals build the terminal store bringing back the
  selected tab (D9), do not cancel it.
- **The rule for Board's panel:** reopen only over a surface that draws the
  row, so `Esc` always has a card to return to. The id must resolve to an
  indexed row that is **not archived** and that the **restored filter
  matches**. Otherwise nothing opens, the field is cleared, and nothing is
  said. Archived is excluded on the list too: its archived group is collapsed
  by default and its open state is not remembered (`IssueList.tsx`
  `archiveOpen`, `screen-specs.md:219-221`), so after a restart the list does
  not draw an archived row either. Expanding the group on restore was
  considered and left out: it would mean lifting and persisting `archiveOpen`
  for one case.
- **How it opens depends on the tab showing.** With Board showing (always, in a
  build without terminals), the restore calls the ordinary `openTicket`: focus
  goes where opening from the card puts it, `Esc` returns focus to the card,
  and the open counts as a review of the ticket's acknowledgement. A restored
  panel cannot be told from one opened by hand. With a terminal tab showing,
  `openTicket` must not be used, because in a terminals build it calls
  `selectTab()` and would take the person off the terminal. The restore sets
  Board's open ticket directly (`setSelectedKey` and `reviewTicket`, no
  `selectTab`) and leaves focus with the terminal (D9).
- **An unreachable project** (`states.md`, _project path unreachable at
  launch_) opens nothing and keeps the record. Once the folder is found, the
  next launch can restore it.

### D9. What was open: terminals (behind the `terminals` flag)

- **The tab is LC-291a's, and stays there.** The terminal store already keeps
  each project's selected tab (`TerminalStoreDocument.projects[id].selected`,
  read back by `fromStoreDocument`). This spec adds nothing to that document.
- **The first job is to reproduce.** On an `npm run dev` build, open a terminal
  tab, ⌘Q, relaunch, and see whether the tab comes back. The unit tests say the
  store keeps it. If the app does not bring it back, the fix is a step of its
  own, diagnosed before it is planned. If it does, the step is a test at the
  `App` seam that holds it.
- **The dock is new.** `dockedKey` is session state today. It is recorded as
  `dockedTicketId` (D7) and restored after the terminal tab is, by the same
  rule as Board's panel, and only if the window is wide enough to dock
  (`canDock`). Below that width it is dropped, as a narrowing window drops it.
- **Board's panel behind a terminal tab** is restored too. Board keeps its open
  ticket across tab switches (LC-291a story 15), so a restart puts Board back
  as it was, under the terminal tab that is showing.
- **The order, in a terminals build.** The restore waits for both the project's
  first snapshot and the terminal store's read (`storeRead`, local to
  `useTerminalLifecycle` today, so the terminal step exposes it), then:
  1. the selected tab is whatever the store brought back (Board if none);
  2. Board's panel is restored by D8's rule, through `openTicket` if Board is
     showing, or without `selectTab` if a terminal is;
  3. the dock is restored if a terminal is showing and `canDock` holds. If
     the dock and Board's panel name the same ticket, the dock wins and
     Board's panel stays closed, as `dockBeside` does (one ticket, one panel);
  4. focus goes to the panel if Board is showing, otherwise to the terminal
     pane, as LC-291a's reattach leaves it.
- **A closed terminal** has no row in the store, so its tab cannot be selected,
  and the project opens on Board (story 17).
- **An ended shell is not "gone".** A terminal whose shell ended, or whose host
  crashed, keeps its row and shows LC-291a's ended or crashed state with
  _Resume_ / _Restart Shell_. A restart reopens that tab in that state rather
  than falling back to Board (story 18). This refines the ticket's open
  question, which suggested falling back.
- **A release build** (`TERMINALS` false) never reads the terminal store, so a
  remembered tab is ignored and `dockedTicketId` is not consulted (story 19).

### D10. Design docs this will touch, in the implementing steps

- `keyboard-focus-map.md`: one line under _Ticket panel_ (or _First launch_),
  saying that a panel restored at launch takes focus as if it had been opened
  from its card, and `Esc` returns focus to that card; behind a restored
  terminal tab, focus is the terminal's. The line is replaced in
  place where possible, under `citation-guard`'s rules.
- `states.md`: under the unreachable-project state, that nothing is restored
  over it.
- `screen-specs.md`: nothing. The window's minimum is already cited at line 81
  and does not change.

None is edited in this spec's PR.

## Testing Decisions

A good test here asserts what a person sees after a relaunch: which frame,
which panel, which tab. It does not assert which Tauri calls were made.

### Seams, highest first

- **`App` with a restored preferences document** (vitest, the existing
  `App.test.tsx` harness, which awaits `restoreDevicePreferences` before
  mounting). This is where a relaunch becomes an assertion, which is ADR 0012's
  point. Cases:
  - `openTicketId` of an indexed ticket, board view → after the snapshot the
    panel is open on it and focused. `Esc` focuses its card.
  - The same, list view → the panel is open over the list.
  - Deleted (no row) → no panel, no toast, and the field is cleared on the next
    write.
  - Archived, board or list → no panel.
  - A restored filter that hides the card → no panel.
  - Renumbered: the id resolves to a row under a new key → the panel is open on
    the new key.
  - Degraded row → no panel.
  - The person acts before the snapshot → their action stands, no restore.
  - Opening and closing a panel writes and clears `openTicketId` in the
    document handed to `writePreferences`.
- **`App` with `features` mocked on** (as the terminal tests already do) and a
  stored terminal document: the selected tab is showing after reattach. The
  dock is restored at a wide window and dropped at a narrow one. A closed
  terminal leaves Board. An ended one shows its ended state. A terminal tab
  and Board's panel both restored → the terminal tab is showing and focused,
  `selectTab` was not called, and switching to Board shows the panel open. The
  store's tab restore landing before the snapshot does not cancel the panel
  restore.
- **`devicePreferences.ts`**: `adopt()` keeps the two new fields when valid and
  drops them otherwise, beside the existing field tests.
- **The window module in Rust**: `launch_frame` over a table of records and
  display sets, each row with its expected result. No record → main display,
  zoomed. Missing display → main display, zoomed. Two same-named displays →
  the nearest origin's. The same display moved in the arrangement (e.g. from
  origin (1512, 0) to (-2560, 0)) → the same display, the frame moved by the
  same delta. The same display at a new resolution (2560 to 1920 wide) → the
  same display, the frame clamped to it. A frame on the part of the display
  that disappeared (saved at x=3500 on a display now ending at x=3432) → the
  same display, pulled back inside. A frame saved with its title bar off the
  top or either side → the same display, moved inside. Larger than the
  display. Smaller than the
  minimum. A display smaller than the minimum. Zoomed. Saved from full screen.
  Scale-factor change. The store as `preferences.rs` is tested: a second `load`
  is a relaunch, an unparsable file is moved aside, a failed write does not
  panic. The debounce, if it is more than a timer, with a fake clock.

### What the suite cannot see, and a probe

No test in `verify` sees a real window on a real display. The setup wiring
(build hidden at the frame, zoom, queued show) and the event handling are
exercised by the
pure function's inputs only. The implementing step closes with a packaged
relaunch matrix, quoted in its PR, on a `build:app` bundle with a throwaway
`HOME` as ADR 0012's check did:

- first launch fills the main display's usable area, zoomed;
- move and resize, ⌘Q, relaunch → same frame;
- zoom, ⌘Q, relaunch → zoomed, and the green button returns to the saved frame;
- full screen, ⌘Q, relaunch → zoomed, not in a Space;
- on an external display, unplug while quit, relaunch → main display, filled;
- `kill -9` after a move → the moved frame;
- nothing visible at 1180×780 before the frame is applied. This is proved
  two ways for each of first launch, a plain restore and a zoomed restore: a
  screen recording of the launch (`screencapture -v`), stepped frame by frame,
  with no frame at any other size or place; and a diagnostic line the show
  prints (`LONGCLAW_LOCAL_DIAGNOSTIC window_shown`, as `report_visible_ui`
  prints its own) with the window's frame read at the moment of the show,
  which must equal the decided frame. The same rows record the two step-4
  checks of D6: whether `zoom:` animated visibly, and where the green button
  goes after a zoomed launch.

Whether this becomes `probe:window` is open (Q4). The panel and terminal halves
are covered by the `App` tests and need no probe. `probe:terminal` already
checks reattach after a restart and is not changed.

### Prior art

- `preferences.rs` tests: relaunch as a second `load`, and a file moved aside.
- `zoom.rs`: a pure decision unit-tested with no Tauri types.
- `devicePreferences.test.ts` and the LC-49 / LC-151 cases in `App.test.tsx`.
- `terminalLifecycle.test.ts`: the selected tab after a store read.

## Out of Scope

- **Remembering more than one window.** The app has one window, `main`.
- **Restoring a full-screen Space** (D3, story 4).
- **A create surface, the palette, a dialog or settings open at quit.** A
  half-typed draft surviving a restart is a different feature.
- **Scroll positions** of the board, list or panel.
- **Restoring on a project switch within a session** (D8, Q2).
- **Anything in `.longclaw/`.** No project file changes, and no format change.
- **Dev and release keeping separate frames.** That follows from LC-278f's app
  ID, not from this ticket.

## Decisions taken and open questions

Taken here, with the sensible default, for the reviewer to confirm or overturn:

- **Own module over `tauri-plugin-window-state`** (D1). The plugin writes only
  on exit, does not clamp, restores full screen, and has a corner-only
  off-screen test.
- **First launch is the main display**, the one with the menu bar, not the one
  under the pointer. The ticket's _What to build_ says "the screen it opens on"
  and its criteria say "the main display". The criteria win.
- **First launch zooms from 1180×780 centred**, so un-zooming goes somewhere
  sensible (D4).
- **Full screen at quit reopens zoomed, not in a Space.** This answers the
  ticket's first _(Confirm.)_.
- **One record, not one per display arrangement** (D3).
- **A matched display always gets the window back** (D4): the frame is moved
  by the display's origin change, clamped, and moved wholly inside its usable
  area, so there is no separate reachability test.
- **Window writes are debounced at 500ms and are silent on failure** (D5).
- **The window is built in `setup` at its frame, hidden, and always shown from
  the main dispatch queue, behind Tauri's queued move and any zoom** (D6),
  because Tauri and tao queue frame changes and show synchronously. Two parts are verified on a packaged build,
  with a fallback.
- **Board's open ticket and the dock are per project, by ticket id, restored at
  launch only** (D7, D8). This answers the report's "per project?" question.
- **Deleted, archived, or hidden by the restored filter → nothing open,
  silently** (D8). This is what the ticket suggested for archived. The rule is
  "only over a surface that draws the row", so `Esc` always has a card to
  return to. After a restart neither surface draws an archived row: the board
  never does, and the list's archived group starts collapsed.
- **A Board panel restored behind a terminal tab does not change the tab** (D8,
  D9): it is set without `selectTab`, and focus stays with the terminal.
- **The display is matched by name; its saved frame only breaks a tie** between
  same-named displays (D3), so a display at a new resolution is clamped against,
  not treated as gone.
- **An ended shell reopens its tab in LC-291a's ended state, not Board** (D9).
  This refines the report's open question about an ended shell.
- **The terminal half starts with a reproduction** (D9). LC-291a's store already
  keeps the tab, and the report's build is unknown.

Open:

- **Q1.** Should the restore also bring back the List/Board scroll position?
  Left out for now.
- **Q2.** Should switching to a project within a session also reopen its last
  panel? LC-291a story 17 does this for tabs, which argues yes. Left at launch
  only to keep the change to restarts.
- **Q3.** Is an ADR needed for a second Rust-read file in Application Support,
  or is D2's paragraph in the module header enough? Proposed: no ADR.
- **Q4.** Should the packaged matrix become `probe:window`? It would drive a
  built bundle with a throwaway `HOME` and a seeded `window-state.json`, and
  read the frame back through a diagnostic line, as `report_visible_ui` does.
  That avoids needing Accessibility permission for System Events. Proposed: not
  in the first pass; file it if the matrix finds a defect a unit test could not.

## Further Notes

- The ticket's notes call LC-238s prior art. It is, for where a device-local
  layout fact lives (top-level in the preferences document, stored unclamped,
  clamped where it is drawn). The window frame differs in one way: it has to be
  clamped before it is drawn, because an off-screen window is not something CSS
  can fix.
- `zoom` in this spec means the window's zoomed state (the green button). The
  app's drawing scale (LC-258c, View → Zoom In) is a separate preference and is
  not touched.
