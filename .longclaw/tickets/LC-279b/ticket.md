---
format: longclaw.ticket/v1
id: 2726afe0-4103-4d5f-9ed4-ea8a692a21dc
key: LC-279b
title: Restore the window and what was open when the app restarts
status: todo
priority: none
labels:
  - frontend
  - platform
  - ready-for-agent
created_at: 2026-10-16T22:54:43.305Z
updated_at: 2026-12-26T15:59:02.054Z
---

A restart loses where the person was. LongClaw always opens at a fixed 1180×780 window (`tauri.conf.json`), wherever macOS puts it, so on a large display it starts small and has to be dragged out on every launch, and a move or resize is forgotten on quit. It also forgets what was open: LC-49 brings back the last project, board or list, the ordering and the filter, but not the ticket panel or terminal that was open on top of them.

The spec is `docs/specs/LC-279b-restore-the-window-and-what-was-open.md`, recorded as this ticket's reference. It covers both halves, the acceptance criteria, the edge cases, where the state lives (Application Support, never `.longclaw/`) and the testing approach. The plan steps are added once the spec is reviewed.

## Reported 2026-12-18: what was open is lost

1. Open a project and open a ticket, so the ticket panel shows, or open a terminal.
2. Quit LongClaw and launch it again.
3. The board shows, and the panel or terminal is closed.

**Expected:** the panel or terminal that was open at quit, on the board or list it was opened from. **How often:** not yet confirmed. **Environment:** macOS 15.3.1; build (installed or development, terminals flag) unknown. No screenshot or recording.

## Checklist

- [x] 0.1 Spec: docs/specs/LC-279b-restore-the-window-and-what-was-open.md, reviewed over five rounds and recorded as this ticket's reference (PR #181) <!-- longclaw:item=ck_0f7b2b6d -->
- [x] 0.2 Plan: numbered steps (this PR) <!-- longclaw:item=ck_0391376c -->
- [x] 0.3 Spec cleanup, before any code: settle the review follow-ups in the spec and check them off. 9.1 the exit write (name the run-event callback; write from CloseRequested/ExitRequested or the last recorded frame, since the window may be gone by RunEvent::Exit); 9.2 the report's questions the spec cites; 9.3 which display a window spanning two is saved against; 9.5 the user's decision of 2026-12-18 (a restart reopens Board's panel even when the restored filter hides its card; archived still does not): D8, the criteria, the stories, the decisions list and the App cases drop the filter exclusion, and say where Esc puts focus when the card is not drawn; 9.6 the Solution's fallback sentence; 9.8 whether the stored frame is the outer frame or the content size, and what the builder is given, with a launch_frame/store row that round-trips twice without drift; 9.9 WebviewWindowBuilder::from_config(app, &app.config().app.windows[0]) overriding only position, inner_size and visible(false), so dragDropEnabled:false, the title and the minimum survive; 9.10 the first-launch 1180x780 frame goes through D4.3's clamp and move-inside before zooming, with its launch_frame row; 9.4, 9.7 and 9.11 re-wrapped at 80. Spec and ticket only; citations:check <!-- longclaw:item=ck_c205c1bc -->
- [x] 1.1 Window: the pure decision and the store, no wiring. launch_frame(saved, displays, minimum) -> Launch and the window-state.json store (app data folder, atomic_write, an unparsable file moved aside, never fails to load) in a desktop-crate module whose header carries D2's paragraph; done when cargo test passes the spec's launch_frame table as 0.3 leaves it (including 9.3's spanning row, 9.8's two-round-trip row and 9.10's small-main-display row) and the store cases preferences.rs has (second load is a relaunch, moved aside, a failed write does not panic) <!-- longclaw:item=ck_030d7443 -->
- [x] 1.2 Window: launch from the record (D4, D6). main gets create:false and is built in setup by from_config (0.3, 9.9) hidden at the decided frame, maximize() if zoomed, then shown and focused from one block queued on the main dispatch queue; D6's failure paths (no monitors or a refused frame -> visible 1180x780 with no position, a failed build rebuilt from defaults, a show not run within 1s shown by a timer); the LONGCLAW_LOCAL_DIAGNOSTIC window_shown line. Done when the packaged relaunch matrix (build:app, throwaway HOME, seeded window-state.json) is quoted for first launch filling the main display zoomed, a seeded plain and zoomed restore, a missing display falling back, and no flash (screencapture -v stepped frame by frame, window_shown frame equal to the decided one), with D6 step 4's two zoom checks and its fallback if needed; probe:drag and perf:startup quoted <!-- longclaw:item=ck_599aaa77 -->
- [x] 1.3 Window: write the record (D5). Debounced 500ms on move and resize, never while zoomed or full screen; at once on zoom, un-zoom and entering full screen (saved as zoomed); on quit through the run-event path 0.3 names (9.1); a failed write logged and dropped, never in the UI. Done when unit tests cover the debounce (fake clock if it is more than a timer) and the zoomed skip, and the packaged matrix is quoted for move and resize, relaunch twice -> same frame both times (9.13), zoom -> zoomed with the green button returning to the saved frame, full screen -> zoomed and not in a Space, external display unplugged while quit -> main display filled, and kill -9 after a move -> the moved frame <!-- longclaw:item=ck_984f6d9c -->
- [x] 2.1 What was open: the record (D7). ProjectWorkspace gains openTicketId and dockedTicketId, adopt() keeping each only as a non-empty string; Board's panel opening and closing writes and clears openTicketId through updateWorkspace (never for a degraded row). Done when devicePreferences.test.ts covers the two fields kept and dropped, and an App case sees opening and closing a panel write and clear openTicketId in the document handed to writePreferences <!-- longclaw:item=ck_73d95c31 -->
- [x] 2.2 What was open: a restart reopens Board's panel that was open at quit, over the board or list it was on (D8 as 0.3 settles it). Once, for the project the launch opens, when its first snapshot arrives, through openTicket; the id resolves a renumbered ticket under its new key; a ticket the restored filter hides still reopens (9.5, decided 2026-12-18); a deleted, archived or degraded one opens nothing, says nothing and clears the field; an unreachable project opens nothing and keeps the record. The launch goes through loadProject, which calls closeTicket(): that is not the person's first action, so it must neither cancel the restore nor clear openTicketId at launch; only the person's own actions (a panel, a create surface, the palette, a dialog, a project or tab change) cancel it. Done when the spec's App.test.tsx cases pass through the real launch path (launch with openTicketId set -> panel open and focused, Esc to its card; list view; deleted; archived; filter hides the card; renumbered; degraded; the person acts first; an unreachable project with openTicketId set -> no panel over its unreachable state, and the id still in the next document handed to writePreferences) and a11y:audit is quoted <!-- longclaw:item=ck_a5ab80dd -->
- [x] 3.1 Terminals: reproduce first (D9). On an npm run dev build, open a terminal tab, Cmd-Q, relaunch, and record whether the tab comes back (the 2026-12-18 report's loss; LC-291a's store already keeps it). If it comes back, add App cases with features mocked on that hold it: the selected tab showing after reattach, a closed terminal leaving Board, an ended shell showing LC-291a's ended state, and TERMINALS off opening on Board. If it does not, record the diagnosis on this ticket and add the fix as 3.1a before it is planned <!-- longclaw:item=ck_83b4f0ba -->
- [x] 3.2 Terminals: Board's panel behind a restored terminal tab (D8, D9). useTerminalLifecycle exposes storeRead (or a derived store-read flag); in a terminals build the restore waits for the first snapshot and the store read, sets Board's panel with setSelectedKey and reviewTicket and no selectTab, and leaves focus with the terminal pane; the store's tab restore landing before the snapshot does not cancel it. Done when App cases with features mocked on show the terminal tab showing and focused, selectTab not called, and Board showing the panel once switched to; a11y:audit and a11y:audit:terminals quoted <!-- longclaw:item=ck_b23394d4 -->
- [x] 3.3 Terminals: the dock (D7, D9). dockedTicketId written as a ticket is docked and undocked; restored after the tab when a terminal is showing and canDock holds, dropped below that width; if it names the same ticket as Board's panel the dock wins and Board's panel stays closed; a build without terminals never consults it. Done when App cases cover a wide window, a narrow one, the same-ticket clash and TERMINALS off; a11y:audit and a11y:audit:terminals quoted <!-- longclaw:item=ck_72703806 -->
- [x] 4.1 Design docs (D10): keyboard-focus-map.md says a panel restored at launch takes focus as if opened from its card, Esc returns to the card (or where 0.3 settles for a card the filter hides), and behind a restored terminal tab focus is the terminal's; states.md says nothing is restored over an unreachable project. Lines replaced in place, citations re-pointed, then citations:update; done when citations:check is clean and verify passes <!-- longclaw:item=ck_b53f1144 -->
- [x] Covered by 2.2 (a deleted, archived or unreadable ticket opens nothing), 3.1 (a closed terminal leaves Board; an ended shell is not gone) and 3.3 (a dock below canDock is dropped): If the ticket or terminal is gone, the restart falls back to the board or list with nothing open <!-- longclaw:item=ck_17ab4a90 -->
- [x] 9.1 #181 Optional: D5's exit write needs a run-event callback; lib.rs:1272 uses .run(generate_context!()) with none, and the window may be gone by RunEvent::Exit; write from CloseRequested/ExitRequested or the last recorded frame and name the run callback in the wiring (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:203, :271) <!-- longclaw:item=ck_3dd46304 -->
- [x] 9.2 #181 Optional: the spec cites report questions the ticket rewrite dropped ('per project?', ended shell, archived fallback); restore them in the ticket's 2026-12-18 section or quote them in the spec (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:12, :364-365, :476-479, :486) <!-- longclaw:item=ck_cfb0d90b -->
- [x] 9.3 #181 Consider: say which display a window spanning two is saved against (e.g. largest overlap) and that it comes back on that one; add the case to the launch_frame table (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:225, :257-261) <!-- longclaw:item=ck_ad3ac5a0 -->
- [x] 9.4 #181 Nit: a 137-character line in D6 in a spec otherwise wrapped at 80 (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:282) <!-- longclaw:item=ck_ad3fe036 -->
- [x] 9.5 #181 Consider: D8 excludes a ticket whose card the restored filter hides, but today a panel stays open when a filter hides its card (openRow is found in the unfiltered tickets, App.tsx:657), so 'filter on, panel open, quit' does not come back, short of the criterion 'reopens the ticket panel that was open at quit'; keep the rule and say so in the decisions, or restore it anyway with Esc doing what focusCard does today for an undrawn card. Owner's call (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:340-346, :429) <!-- longclaw:item=ck_0ef2de62 -->
- [x] 9.6 #181 Optional: the Solution's 'A saved frame that can no longer be reached falls back to the first-launch frame' contradicts D4 since c77fb35 (only a missing display or record falls back); reword to 'A saved display that is gone falls back to the first-launch frame' (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:42-43) <!-- longclaw:item=ck_392ece14 -->
- [x] 9.7 #181 Nit: a 93-character line left in D3 by the round 1 fix, and the launch_frame paragraph breaks mid-sentence ('Larger than the / display. Smaller than the / minimum.'); re-wrap both at 80 with 9.4 (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:246, :466-468) <!-- longclaw:item=ck_e905de43 -->
- [x] 9.8 #181 Optional: D3's frame does not say whether width/height are the outer frame or the content size; the builder's inner_size is content size while D4's 'title bar included' needs the outer height, so a mix-up grows the window by a title bar per relaunch or overflows the usable area; say which (e.g. outer frame stored, builder given outer minus the title bar) and add a launch_frame/store row that round-trips twice without drift (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:229, :271-272, :314-315) <!-- longclaw:item=ck_6a10b181 -->
- [x] 9.9 #181 Optional: building main with create:false and a hand-made WebviewWindowBuilder drops dragDropEnabled:false (tauri.conf.json:27), the title and the minimum; name WebviewWindowBuilder::from_config(app, &app.config().app.windows[0]) overriding only position, inner_size and visible(false), and quote probe:drag with the relaunch matrix (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:312-316) <!-- longclaw:item=ck_43380daa -->
- [x] 9.10 #181 Consider: D4.1's first-launch 1180×780 frame is never clamped, since D4.3's clamp only applies to a restored frame; on a small main display (e.g. 1280×800 with the Dock, ~705pt usable height) the un-zoomed frame the green button returns to and D5 records does not fit the usable area; put it through D4.3 steps 2-3 (clamp, move inside) before zooming and add a launch_frame row 'no record, small main display → clamped, zoomed' (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:256-260, :68-69) <!-- longclaw:item=ck_78e89308 -->
- [x] 9.11 #181 Nit: a 111-character line and two mid-sentence breaks left by the round 3 and 4 edits; fold into 9.7's re-wrap (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:611, :367-369, :545-547) <!-- longclaw:item=ck_7cbbc1e0 -->
- [x] 9.12 #184 Optional: 3.1's not-reproduced branch ends with a diagnosis and a 3.1a fix row, but never adds the App cases the other branch requires (a closed terminal leaves Board, an ended shell shows LC-291a's ended state, TERMINALS off opens on Board), the only proof of spec :96-99; say 3.1a carries the same cases and 3.2 and 3.3 wait for it (.longclaw/tickets/LC-279b/ticket.md:38) <!-- longclaw:item=ck_84892334 -->
- [x] 9.13 #184 Optional: nothing on a real window checks 9.8's failure, a window that grows by a title bar per relaunch; 1.1's round-trip row covers only the pure function and store; change 1.3's matrix row to 'move and resize, relaunch twice -> same frame both times', and have 1.2 say the builder is given the size 0.3 settles for 9.8, not only 9.9's from_config (.longclaw/tickets/LC-279b/ticket.md:34-35) <!-- longclaw:item=ck_564fe8ed -->
- [x] 9.14 #184 Optional: 3.3 does not say what happens when dockedTicketId names a deleted, archived or degraded ticket (D9 restores the dock by Board's panel's rule), and its done list has no such case; add 'a deleted or archived docked ticket is not docked and the field is cleared' with an App case (.longclaw/tickets/LC-279b/ticket.md:40) <!-- longclaw:item=ck_de3d0ddb -->
- [ ] 9.15 #184 Consider: D10 puts the doc lines in the implementing steps, but 4.1 ships them last, so keyboard-focus-map.md trails 2.2's and 3.2's behaviour by four PRs; either say in 4.1 that it is one citations:update pass on purpose, or fold the focus-map line into 2.2/3.2 and the states.md line into 2.2 (.longclaw/tickets/LC-279b/ticket.md:41) <!-- longclaw:item=ck_56b1ac50 -->
- [x] 9.16 #184 Consider: the superseded ck_17ab4a90 row is unnumbered and unchecked and no step checks it off, so the ticket can never be fully checked; add 'checked when 2.2, 3.1 and 3.3 are' to its text, or make it 3.3's last act (.longclaw/tickets/LC-279b/ticket.md:42) <!-- longclaw:item=ck_a2b5e581 -->
- [ ] 9.17 #184 Nit: '0.2 Plan: numbered steps (this PR)' will be ambiguous after the merge; name PR #184 as 0.1 names #181 (.longclaw/tickets/LC-279b/ticket.md:31) <!-- longclaw:item=ck_abc4b9fe -->
- [ ] 9.18 #184 Nit: the description's 'The plan steps are added once the spec is reviewed.' is out of date now they are; e.g. 'The plan is the numbered checklist below.' (.longclaw/tickets/LC-279b/ticket.md:18) <!-- longclaw:item=ck_2d2fe926 -->
- [ ] 9.19 #184 Optional: no row owns 9.12–9.18; 0.3 settles 9.1–9.11 by name only, yet 9.12 (3.1's not-reproduced App cases) and 9.14 (a deleted or archived docked ticket) change what a step must prove; 0.3 should settle them too, before 1.1 (.longclaw/tickets/LC-279b/ticket.md:32) <!-- longclaw:item=ck_bff68fbb -->
- [x] 9.20 #184 Optional: 3.2 changes useTerminalLifecycle in terminalLifecycle.ts, which also holds the client's reattach path; 3.2 (and 3.1a if added) should quote perf:terminal if the change reaches that reattach path (.longclaw/tickets/LC-279b/ticket.md:39) <!-- longclaw:item=ck_2ae84257 -->
- [ ] 9.21 #184 Nit: the PR description's row list predates round 1 (2.2's unreachable-project case, a11y:audit:terminals on 3.2 and 3.3, rows 9.12–9.18), and the squash merge takes it as its message <!-- longclaw:item=ck_a6d23d94 -->
- [x] 9.22 #185 Optional: title_bar is read whenever a record is taken, including on entering full screen, where outer−inner height is likely 0, so the next launch grows by one title bar; measure title_bar only with a normal-window frame, or print it in the packaged full-screen row; 1.3 carries it (spec :274-275, :354) <!-- longclaw:item=ck_1b88f301 -->
- [ ] 9.23 #185 Nit: story 11 still says Esc returns to its card without the filter case (spec :156-158) <!-- longclaw:item=ck_53193e83 -->
- [x] 9.24 #187 Optional: with no display connected launch_frame returns a frame at (0,0), so position() hands 1.2 a position where D6 builds from defaults with no position; return Option<Launch> or have 1.2 take D6's default path (window_state.rs:201-211) <!-- longclaw:item=ck_e5acbe33 -->
- [ ] 9.25 #187 Nit: a saved title_bar is floored at 0 but never capped, so a corrupt/hand-edited file can make the minimum frame taller than the display (window_state.rs:170-172) <!-- longclaw:item=ck_ee71a4ef -->
- [ ] 9.26 #192 Required: 1.2's screencapture -v no-flash recording not run (Screen Recording not granted); rerun when granted <!-- longclaw:item=ck_e8433a31 -->
- [x] 9.27 #192 Required: 1.2's D6 step 4 check 2 (green button after a zoomed launch) not run (Accessibility refused); needs a person to press it once <!-- longclaw:item=ck_c366f60b -->
- [ ] 9.28 #192 Required: 1.2's perf:startup figures not quoted; perf:startup is broken on main — blocked by LC-298t <!-- longclaw:item=ck_4a3f4b80 -->
- [ ] 9.29 #192 Optional: D3 still says a first launch's title_bar is 28 points, but FIRST_LAUNCH_TITLE_BAR is 0 (full-size content view); correct the sentence in place and re-read 9.22, whose premise (a full-screen read of ~0 grows the next launch) looks moot when title_bar is 0 in both (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:276, apps/desktop/src-tauri/src/window_state.rs:62) <!-- longclaw:item=ck_4a94cffb -->
- [ ] 9.30 #192 Optional: D6's refused-frame path has no test; is_a_frame is pure, so add unit rows for a NaN position, a zero width and a negative content height (title_bar larger than the frame, cf. 9.25) (apps/desktop/src-tauri/src/window_launch.rs:124) <!-- longclaw:item=ck_0d33134c -->
- [ ] 9.31 #192 Nit: 9.13's 1.2 half asked the 1.2 row to say the builder gets 9.8's size, not only from_config; the row text is unchanged though the code does it (window_launch.rs:67, Launch::inner_size); note on 9.13 that its 1.2 half is settled in code (.longclaw/tickets/LC-279b/ticket.md:55) <!-- longclaw:item=ck_a15cc3a4 -->
- [ ] 9.32 #192 Optional: LC-298t exists only on the unpushed local branch lc-perf-startup-bug; push it and merge its PR so the key 9.28 names resolves on main <!-- longclaw:item=ck_b186f2ec -->
- [ ] 9.33 #192 Nit: the PR body predated rows 9.26–9.31 and said 9.13 stays open for its 1.2 half <!-- longclaw:item=ck_a63c5be3 -->
- [ ] 9.34 #192 Nit: no row names D6 step 4's first zoom check (does zoom: animate visibly); the 9.26 recording should close it too <!-- longclaw:item=ck_b8ddfa4d -->
- [ ] 9.35 #195 Required: 1.3's move and resize row not run (Accessibility refused, no drag or resize possible over the remote shell) — to be driven by hand: drag and resize the window, ⌘Q, relaunch twice; the frame is the same both times and window-state.json holds it with title_bar 0 <!-- longclaw:item=ck_9d6a3deb -->
- [ ] 9.36 #195 Required: 1.3's zoom row not run (Accessibility refused) — to be driven by hand: press the green button (zoom, not full screen), ⌘Q, relaunch; it opens zoomed, and the green button returns it to the frame it had before zooming <!-- longclaw:item=ck_53940e12 -->
- [ ] 9.37 #195 Required: 1.3's full-screen row not run (Accessibility refused) — to be driven by hand: enter full screen, ⌘Q, relaunch; it opens zoomed and not in a new Space, and window-state.json has zoomed true with the pre-full-screen frame and title_bar unchanged (9.22: never measured in full screen) <!-- longclaw:item=ck_ab2a22e1 -->
- [ ] 9.38 #195 Required: 1.3's unplugged-display row not run (one display; only simulated by seeding a record naming a missing display) — to be driven by hand: move the window onto an external display, ⌘Q, unplug it, relaunch; it fills the main display <!-- longclaw:item=ck_c2902051 -->
- [ ] 9.39 #195 Required: 1.3's kill -9 after a move row not run (no move possible without Accessibility; the launch's own placement emits no Moved) — to be driven by hand: move the window, wait 1s, kill -9 the app, relaunch; it opens at the moved frame <!-- longclaw:item=ck_dbc58265 -->
- [ ] 9.40 #195 Optional: 9.36 as worded can't be run reliably — have the person move the window, wait over half a second, then zoom, and also cover un-zoom; until reworded, a drag then zoom inside 500ms looks like a regression (use the reviewer's suggested wording) <!-- longclaw:item=ck_294d868b -->
- [ ] 9.41 #195 Optional: an immediate un-zoom write also becomes the settled frame (the first frame of the un-zoom animation), so a second zoom within 500ms saves a frame the window never rested at; update settled only on debounced writes (window_state.rs:445) <!-- longclaw:item=ck_d1f80ee5 -->
- [ ] 9.42 #195 Optional: the decision that a move <500ms before a zoom is lost contradicts spec D3 (:286-288) and lives only in a code comment and the PR body; put it in the spec <!-- longclaw:item=ck_61bd45bc -->
- [ ] 9.43 #195 Consider: a window built at the defaults (D6 fallback) and zoomed within 500ms of its first move saves a near-full-size frame as not zoomed (window_state.rs:405) <!-- longclaw:item=ck_8d7235ec -->
- [x] 9.44 #196 Optional: openDockedTicket and dockBeside close Board's panel without clearing openTicketId, so (TERMINALS on) docking X then closing the dock, or relaunching too narrow to dock, makes 3.2 reopen X though nothing was open at quit; clear it there or add the clause and a test to 3.3 (App.tsx:893, :909) <!-- longclaw:item=ck_31fcc6e5 -->
- [x] 9.45 #196 Nit: a provisional row (still being created) is indexed with id "" and its card is clickable, so openTicketId "" can be written against D7's non-empty rule; require a non-empty id or reuse isTicketId (App.tsx:981) <!-- longclaw:item=ck_90ecc297 -->
- [x] 9.46 #196 FYI for 2.2: closeTicket clears the record even with no panel open; with no reachable project, projects[0] becomes active without loadProject and ⌘, or a settings section then clears its record — 2.2 decides whether that is the person acting first <!-- longclaw:item=ck_69a66ddf -->
- [x] 9.47 #198 Optional: typing in the filter when the snapshot arrives has the restore take focus mid-word; the cancel list doesn't cover it — owner may decide <!-- longclaw:item=ck_155754ee -->
- [x] 9.48 #198 Optional (TERMINALS): starting a new terminal before the snapshot switches tabs without cancelling the restore; it then stops at the terminal guard and keeps openTicketId, so the next launch reopens a panel not open this session (terminalLifecycle.ts:779/757) <!-- longclaw:item=ck_ca0b4a16 -->
- [ ] 9.49 #198 Consider: a project that fails to open for a reason other than unreachable leaves the restore armed to fire on a much later snapshot (App.tsx:1170) <!-- longclaw:item=ck_15b31e67 -->
- [x] 9.50 #198 FYI for 3.2: if the terminal store is read after the snapshot, the stored tab is selected over the just-opened panel and focus is stranded <!-- longclaw:item=ck_59579cbd -->
- [x] 9.51 #198 Optional (TERMINALS): personActed leaves out quitStop, restartingHost and closing, so ⌥⌘Q (or a terminal close/restart confirm) before the first snapshot lets the restored panel open and take focus under that dialog, against focus-map rule 5 and D8's 'a dialog cancels' (spec :506-508); add the three to personActed with a rail test, in 3.2 at the latest (App.tsx:1452-1457) <!-- longclaw:item=ck_9e727413 -->
- [ ] 3.1 by hand, at a Mac (not drivable over a remote shell): on an npm run dev build, open a project, open two terminals with ⌘T, click the first one's row, ⌘Q (not ⌥⌘Q), relaunch. Expected: the first terminal's tab is showing, its shell still running with its screen, Board not selected, and typing goes to it. Then close every terminal with ⌘W, ⌘Q, relaunch: the project opens on Board. Then open one, type exit, ⌘Q, relaunch: its tab shows LC-291a's ended state (dimmed row, Return starts a new shell), not Board. If any of these fails, record it here and add 3.1a before 3.2 <!-- longclaw:item=ck_48ee947b -->
- [x] 9.52 #200 Consider: relaunch cases cover only the store read landing before the first snapshot; add a deferred-store-read variant of the reattach case (9.50's order), in 3.2 at the latest <!-- longclaw:item=ck_7dc30a0b -->
- [ ] 9.53 #200 Optional: the hand-run row says add 3.1a before 3.2 but 3.2's row never says to wait for it (ticket.md:39, :94) <!-- longclaw:item=ck_158b1021 -->
- [ ] 9.54 #200 Nit: the hand-run row is labelled '3.1 by hand' (clashes with 3.1; others are 9.35–9.39) and should say to rerun npm run dev with the tree unchanged, since a rebuilt host takes the 7.1 handover path <!-- longclaw:item=ck_06bfef08 -->
- [ ] 9.55 #200 FYI: 9.12 is checked because its branch was not taken; if the hand run fails, 3.1a needs a case that fails the way the app does <!-- longclaw:item=ck_a4aa1df7 -->
- [x] 9.56 #204 Optional: closing an idle shell before the first snapshot changes the tab without cancelling the restore (no warning, so closing is never set); the selection falls to Board and the restore opens the panel and keeps the record, against D8; send that close through cancelRestore (App.tsx:1301, pane close buttons :3652, :3690) <!-- longclaw:item=ck_a17f332f -->
- [ ] 9.57 #204 Consider: 3.2's done-when says the terminal tab is "showing and focused", but the restore cases assert only that focus is not in the panel and the pane's data-active; assert focus is in the pane <!-- longclaw:item=ck_8dcdb9ac -->
- [ ] 9.58 #204 Nit: 9.48 has a case only for ⌘T; the column's + and the palette's New Terminal also go through newTerminalByPerson with no case <!-- longclaw:item=ck_ad84d611 -->
- [ ] 9.59 #206 Optional: six of the eight paths that now go through undock() have no test that the record is cleared: opening the docked ticket on Board, a project switch, ⌘,, archiving the docked ticket, and both settings-section paths (App.tsx:1086, :1244, :1439, :2913, :3214, :3946) <!-- longclaw:item=ck_b29f8b38 -->
- [ ] 9.60 #206 Optional: of the five close paths 9.56 sends through cancelRestore, only ⌘W has a case (column close, header close, banner close, pane close untested) <!-- longclaw:item=ck_b667dbd6 -->
- [ ] 9.61 #206 Nit: the 'unreadable' 9.14 case cannot fail differently from 'deleted', because the degraded row has no id (App.rail.test.tsx:4444) <!-- longclaw:item=ck_a7ca4410 -->
- [ ] 9.62 #206 Consider: the restored dock's focus is checked only negatively (not in the dock); assert focus is in the terminal pane, as 9.57 asks for 3.2 (App.rail.test.tsx:4342) <!-- longclaw:item=ck_4a65feac -->
- [ ] 9.63 #207 Nit: keyboard-focus-map.md:64 says 'first drawn card', but on the list surface it is the first row; say 'card/row' and re-pin <!-- longclaw:item=ck_d3180085 -->
- [ ] 9.64 #207 Nit: the states.md:85 'Never' sentence chains two 'or's; split or reword <!-- longclaw:item=ck_468d6712 -->
- [ ] 9.65 #207 Nit: 9.15 is now moot and could be checked off as overtaken, as 9.16 was <!-- longclaw:item=ck_e3d6aedc -->

## Ticket References

<!-- longclaw:reference
id: ref_92ab336a
path: docs/specs/LC-279b-restore-the-window-and-what-was-open.md
added_at: 2026-12-18T11:46:27.410Z
added_by:
  type: agent
  id: claude-code
  name: Claude Code
-->
[LC-279b-restore-the-window-and-what-was-open.md](../../../docs/specs/LC-279b-restore-the-window-and-what-was-open.md)
<!-- /longclaw:reference -->

## Activity

<!-- longclaw:event
id: evt_7da1a3c2
kind: create
occurred_at: 2026-10-16T22:54:43.305Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_555ccff6
kind: update
occurred_at: 2026-12-18T11:36:18.294Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_a5ab80dd.added
    to: A restart reopens the ticket panel that was open at quit, on the board or list it was opened from
  - field: checklist.ck_83b4f0ba.added
    to: A restart reopens the terminal that was open at quit
  - field: checklist.ck_17ab4a90.added
    to: If the ticket or terminal is gone, the restart falls back to the board or list with nothing open
-->
### Claude Code updated this ticket

Reported again while testing on 2026-12-18: the window still opens at its default size and position after a restart. The same report also found that a restart always lands on the board, even when a ticket panel or a terminal was open at quit. That has been added here as the section 'Also: reopen what was open', with three checklist items, so both restart problems are tracked in one ticket.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_42ae90b6
kind: update
occurred_at: 2026-12-18T11:37:14.785Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: title
    from: Open full-screen on first launch, then remember the window's position and size
    to: Restore the window and what was open when the app restarts
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4a4ae23c
kind: update
occurred_at: 2026-12-18T11:46:27.386Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: frontend, platform
    to: frontend, platform, ready-for-agent
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_eb63dad6
kind: update
occurred_at: 2026-12-18T11:46:27.410Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: references.ref_92ab336a.added
    to: LC-279b-restore-the-window-and-what-was-open.md
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_879af6df
kind: update
occurred_at: 2026-12-18T11:59:51.447Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3dd46304.added
    to: "9.1 #181 Optional: D5's exit write needs a run-event callback; lib.rs:1272 uses .run(generate_context!()) with none, and the window may be gone by RunEvent::Exit; write from CloseRequested/ExitRequested or the last recorded frame and name the run callback in the wiring (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:203, :271)"
  - field: checklist.ck_cfb0d90b.added
    to: "9.2 #181 Optional: the spec cites report questions the ticket rewrite dropped ('per project?', ended shell, archived fallback); restore them in the ticket's 2026-12-18 section or quote them in the spec (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:12, :364-365, :476-479, :486)"
  - field: checklist.ck_ad3ac5a0.added
    to: "9.3 #181 Consider: say which display a window spanning two is saved against (e.g. largest overlap) and that it comes back on that one; add the case to the launch_frame table (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:225, :257-261)"
  - field: checklist.ck_ad3fe036.added
    to: "9.4 #181 Nit: a 137-character line in D6 in a spec otherwise wrapped at 80 (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:282)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9177de20
kind: update
occurred_at: 2026-12-18T12:07:58.157Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0ef2de62.added
    to: "9.5 #181 Consider: D8 excludes a ticket whose card the restored filter hides, but today a panel stays open when a filter hides its card (openRow is found in the unfiltered tickets, App.tsx:657), so 'filter on, panel open, quit' does not come back, short of the criterion 'reopens the ticket panel that was open at quit'; keep the rule and say so in the decisions, or restore it anyway with Esc doing what focusCard does today for an undrawn card. Owner's call (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:340-346, :429)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bd819d8f
kind: update
occurred_at: 2026-12-18T12:16:42.034Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_392ece14.added
    to: "9.6 #181 Optional: the Solution's 'A saved frame that can no longer be reached falls back to the first-launch frame' contradicts D4 since c77fb35 (only a missing display or record falls back); reword to 'A saved display that is gone falls back to the first-launch frame' (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:42-43)"
  - field: checklist.ck_e905de43.added
    to: "9.7 #181 Nit: a 93-character line left in D3 by the round 1 fix, and the launch_frame paragraph breaks mid-sentence ('Larger than the / display. Smaller than the / minimum.'); re-wrap both at 80 with 9.4 (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:246, :466-468)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d1e92666
kind: update
occurred_at: 2026-12-18T12:25:59.926Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6a10b181.added
    to: "9.8 #181 Optional: D3's frame does not say whether width/height are the outer frame or the content size; the builder's inner_size is content size while D4's 'title bar included' needs the outer height, so a mix-up grows the window by a title bar per relaunch or overflows the usable area; say which (e.g. outer frame stored, builder given outer minus the title bar) and add a launch_frame/store row that round-trips twice without drift (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:229, :271-272, :314-315)"
  - field: checklist.ck_43380daa.added
    to: "9.9 #181 Optional: building main with create:false and a hand-made WebviewWindowBuilder drops dragDropEnabled:false (tauri.conf.json:27), the title and the minimum; name WebviewWindowBuilder::from_config(app, &app.config().app.windows[0]) overriding only position, inner_size and visible(false), and quote probe:drag with the relaunch matrix (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:312-316)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d7f74d35
kind: update
occurred_at: 2026-12-18T12:34:29.002Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_78e89308.added
    to: "9.10 #181 Consider: D4.1's first-launch 1180×780 frame is never clamped, since D4.3's clamp only applies to a restored frame; on a small main display (e.g. 1280×800 with the Dock, ~705pt usable height) the un-zoomed frame the green button returns to and D5 records does not fit the usable area; put it through D4.3 steps 2-3 (clamp, move inside) before zooming and add a launch_frame row 'no record, small main display → clamped, zoomed' (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:256-260, :68-69)"
  - field: checklist.ck_7cbbc1e0.added
    to: "9.11 #181 Nit: a 111-character line and two mid-sentence breaks left by the round 3 and 4 edits; fold into 9.7's re-wrap (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:611, :367-369, :545-547)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f2c12d5c
kind: comment
occurred_at: 2026-12-18T12:57:56.696Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Decision on 9.5 (user, 2026-12-18): a restart reopens the panel even when the restored filter hides its ticket's card; archived tickets still do not reopen. Settled in the spec by 0.3.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_22f1deb7
kind: update
occurred_at: 2026-12-18T12:57:56.717Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0f7b2b6d.added
    to: "0.1 Spec: docs/specs/LC-279b-restore-the-window-and-what-was-open.md, reviewed over five rounds and recorded as this ticket's reference (PR #181)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_cd54aa93
kind: update
occurred_at: 2026-12-18T12:58:14.707Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0391376c.added
    to: "0.2 Plan: numbered steps (this PR)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_89db92d0
kind: update
occurred_at: 2026-12-18T12:58:14.730Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c205c1bc.added
    to: "0.3 Spec cleanup, before any code: settle the review follow-ups in the spec and check them off. 9.1 the exit write (name the run-event callback; write from CloseRequested/ExitRequested or the last recorded frame, since the window may be gone by RunEvent::Exit); 9.2 the report's questions the spec cites; 9.3 which display a window spanning two is saved against; 9.5 the user's decision of 2026-12-18 (a restart reopens Board's panel even when the restored filter hides its card; archived still does not): D8, the criteria, the stories, the decisions list and the App cases drop the filter exclusion, and say where Esc puts focus when the card is not drawn; 9.6 the Solution's fallback sentence; 9.8 whether the stored frame is the outer frame or the content size, and what the builder is given, with a launch_frame/store row that round-trips twice without drift; 9.9 WebviewWindowBuilder::from_config(app, &app.config().app.windows[0]) overriding only position, inner_size and visible(false), so dragDropEnabled:false, the title and the minimum survive; 9.10 the first-launch 1180x780 frame goes through D4.3's clamp and move-inside before zooming, with its launch_frame row; 9.4, 9.7 and 9.11 re-wrapped at 80. Spec and ticket only; citations:check"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_923d5748
kind: update
occurred_at: 2026-12-18T12:58:14.750Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_030d7443.added
    to: "1.1 Window: the pure decision and the store, no wiring. launch_frame(saved, displays, minimum) -> Launch and the window-state.json store (app data folder, atomic_write, an unparsable file moved aside, never fails to load) in a desktop-crate module whose header carries D2's paragraph; done when cargo test passes the spec's launch_frame table as 0.3 leaves it (including 9.3's spanning row, 9.8's two-round-trip row and 9.10's small-main-display row) and the store cases preferences.rs has (second load is a relaunch, moved aside, a failed write does not panic)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ae40f275
kind: update
occurred_at: 2026-12-18T12:58:14.771Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_599aaa77.added
    to: "1.2 Window: launch from the record (D4, D6). main gets create:false and is built in setup by from_config (0.3, 9.9) hidden at the decided frame, maximize() if zoomed, then shown and focused from one block queued on the main dispatch queue; D6's failure paths (no monitors or a refused frame -> visible 1180x780 with no position, a failed build rebuilt from defaults, a show not run within 1s shown by a timer); the LONGCLAW_LOCAL_DIAGNOSTIC window_shown line. Done when the packaged relaunch matrix (build:app, throwaway HOME, seeded window-state.json) is quoted for first launch filling the main display zoomed, a seeded plain and zoomed restore, a missing display falling back, and no flash (screencapture -v stepped frame by frame, window_shown frame equal to the decided one), with D6 step 4's two zoom checks and its fallback if needed; probe:drag and perf:startup quoted"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8e4cde6d
kind: update
occurred_at: 2026-12-18T12:58:14.792Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_984f6d9c.added
    to: "1.3 Window: write the record (D5). Debounced 500ms on move and resize, never while zoomed or full screen; at once on zoom, un-zoom and entering full screen (saved as zoomed); on quit through the run-event path 0.3 names (9.1); a failed write logged and dropped, never in the UI. Done when unit tests cover the debounce (fake clock if it is more than a timer) and the zoomed skip, and the packaged matrix is quoted for move and resize -> same frame, zoom -> zoomed with the green button returning to the saved frame, full screen -> zoomed and not in a Space, external display unplugged while quit -> main display filled, and kill -9 after a move -> the moved frame"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c557ec35
kind: update
occurred_at: 2026-12-18T12:58:14.814Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_73d95c31.added
    to: "2.1 What was open: the record (D7). ProjectWorkspace gains openTicketId and dockedTicketId, adopt() keeping each only as a non-empty string; Board's panel opening and closing writes and clears openTicketId through updateWorkspace (never for a degraded row). Done when devicePreferences.test.ts covers the two fields kept and dropped, and an App case sees opening and closing a panel write and clear openTicketId in the document handed to writePreferences"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a1e33774
kind: update
occurred_at: 2026-12-18T12:58:14.834Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b23394d4.added
    to: "3.2 Terminals: Board's panel behind a restored terminal tab (D8, D9). useTerminalLifecycle exposes storeRead (or a derived store-read flag); in a terminals build the restore waits for the first snapshot and the store read, sets Board's panel with setSelectedKey and reviewTicket and no selectTab, and leaves focus with the terminal pane; the store's tab restore landing before the snapshot does not cancel it. Done when App cases with features mocked on show the terminal tab showing and focused, selectTab not called, and Board showing the panel once switched to"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ebfb684e
kind: update
occurred_at: 2026-12-18T12:58:14.855Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_72703806.added
    to: "3.3 Terminals: the dock (D7, D9). dockedTicketId written as a ticket is docked and undocked; restored after the tab when a terminal is showing and canDock holds, dropped below that width; if it names the same ticket as Board's panel the dock wins and Board's panel stays closed; a build without terminals never consults it. Done when App cases cover a wide window, a narrow one, the same-ticket clash and TERMINALS off"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_02984553
kind: update
occurred_at: 2026-12-18T12:58:14.875Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b53f1144.added
    to: "4.1 Design docs (D10): keyboard-focus-map.md says a panel restored at launch takes focus as if opened from its card, Esc returns to the card (or where 0.3 settles for a card the filter hides), and behind a restored terminal tab focus is the terminal's; states.md says nothing is restored over an unreachable project. Lines replaced in place, citations re-pointed, then citations:update; done when citations:check is clean and verify passes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2fbed848
kind: update
occurred_at: 2026-12-18T12:58:26.297Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a5ab80dd.text
    from: A restart reopens the ticket panel that was open at quit, on the board or list it was opened from
    to: "2.2 What was open: a restart reopens Board's panel that was open at quit, over the board or list it was on (D8 as 0.3 settles it). Once, for the project the launch opens, when its first snapshot arrives, through openTicket; the id resolves a renumbered ticket under its new key; a ticket the restored filter hides still reopens (9.5, decided 2026-12-18); a deleted, archived or degraded one opens nothing, says nothing and clears the field; an unreachable project opens nothing and keeps the record. The launch goes through loadProject, which calls closeTicket(): that is not the person's first action, so it must neither cancel the restore nor clear openTicketId at launch; only the person's own actions (a panel, a create surface, the palette, a dialog, a project or tab change) cancel it. Done when the spec's App.test.tsx cases pass through the real launch path (launch with openTicketId set -> panel open and focused, Esc to its card; list view; deleted; archived; filter hides the card; renumbered; degraded; the person acts first) and a11y:audit is quoted"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_302efdd0
kind: update
occurred_at: 2026-12-18T12:58:26.319Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_83b4f0ba.text
    from: A restart reopens the terminal that was open at quit
    to: "3.1 Terminals: reproduce first (D9). On an npm run dev build, open a terminal tab, Cmd-Q, relaunch, and record whether the tab comes back (the 2026-12-18 report's loss; LC-291a's store already keeps it). If it comes back, add App cases with features mocked on that hold it: the selected tab showing after reattach, a closed terminal leaving Board, an ended shell showing LC-291a's ended state, and TERMINALS off opening on Board. If it does not, record the diagnosis on this ticket and add the fix as 3.1a before it is planned"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ba9779c1
kind: update
occurred_at: 2026-12-18T12:58:26.341Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_17ab4a90.text
    from: If the ticket or terminal is gone, the restart falls back to the board or list with nothing open
    to: "Covered by 2.2 (a deleted, archived or unreadable ticket opens nothing), 3.1 (a closed terminal leaves Board; an ended shell is not gone) and 3.3 (a dock below canDock is dropped): If the ticket or terminal is gone, the restart falls back to the board or list with nothing open"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_39fbb520
kind: update
occurred_at: 2026-12-18T12:58:26.364Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0f7b2b6d.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_39bcb6b7
kind: update
occurred_at: 2026-12-18T12:58:26.383Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0391376c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5388c07c
kind: update
occurred_at: 2026-12-18T12:58:26.403Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0f7b2b6d.moved
    from: "15"
    to: "1"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bca0b994
kind: update
occurred_at: 2026-12-18T12:58:26.427Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0391376c.moved
    from: "16"
    to: "2"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4c7a6ca2
kind: update
occurred_at: 2026-12-18T12:58:26.448Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c205c1bc.moved
    from: "17"
    to: "3"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_30c725a4
kind: update
occurred_at: 2026-12-18T12:58:26.469Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_030d7443.moved
    from: "18"
    to: "4"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8ac2b089
kind: update
occurred_at: 2026-12-18T12:58:26.489Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_599aaa77.moved
    from: "19"
    to: "5"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ee308a58
kind: update
occurred_at: 2026-12-18T12:58:26.509Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_984f6d9c.moved
    from: "20"
    to: "6"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a10b4182
kind: update
occurred_at: 2026-12-18T12:58:26.531Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_73d95c31.moved
    from: "21"
    to: "7"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_215cc641
kind: update
occurred_at: 2026-12-18T12:58:26.575Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b23394d4.moved
    from: "22"
    to: "10"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_32f3c9bc
kind: update
occurred_at: 2026-12-18T12:58:26.596Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_72703806.moved
    from: "23"
    to: "11"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_415c04bd
kind: update
occurred_at: 2026-12-18T12:58:26.618Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b53f1144.moved
    from: "24"
    to: "12"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_327c1530
kind: update
occurred_at: 2026-12-18T13:02:03.889Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a5ab80dd.text
    from: "2.2 What was open: a restart reopens Board's panel that was open at quit, over the board or list it was on (D8 as 0.3 settles it). Once, for the project the launch opens, when its first snapshot arrives, through openTicket; the id resolves a renumbered ticket under its new key; a ticket the restored filter hides still reopens (9.5, decided 2026-12-18); a deleted, archived or degraded one opens nothing, says nothing and clears the field; an unreachable project opens nothing and keeps the record. The launch goes through loadProject, which calls closeTicket(): that is not the person's first action, so it must neither cancel the restore nor clear openTicketId at launch; only the person's own actions (a panel, a create surface, the palette, a dialog, a project or tab change) cancel it. Done when the spec's App.test.tsx cases pass through the real launch path (launch with openTicketId set -> panel open and focused, Esc to its card; list view; deleted; archived; filter hides the card; renumbered; degraded; the person acts first) and a11y:audit is quoted"
    to: "2.2 What was open: a restart reopens Board's panel that was open at quit, over the board or list it was on (D8 as 0.3 settles it). Once, for the project the launch opens, when its first snapshot arrives, through openTicket; the id resolves a renumbered ticket under its new key; a ticket the restored filter hides still reopens (9.5, decided 2026-12-18); a deleted, archived or degraded one opens nothing, says nothing and clears the field; an unreachable project opens nothing and keeps the record. The launch goes through loadProject, which calls closeTicket(): that is not the person's first action, so it must neither cancel the restore nor clear openTicketId at launch; only the person's own actions (a panel, a create surface, the palette, a dialog, a project or tab change) cancel it. Done when the spec's App.test.tsx cases pass through the real launch path (launch with openTicketId set -> panel open and focused, Esc to its card; list view; deleted; archived; filter hides the card; renumbered; degraded; the person acts first; an unreachable project with openTicketId set -> no panel over its unreachable state, and the id still in the next document handed to writePreferences) and a11y:audit is quoted"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d137fc1d
kind: update
occurred_at: 2026-12-18T13:02:03.926Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b23394d4.text
    from: "3.2 Terminals: Board's panel behind a restored terminal tab (D8, D9). useTerminalLifecycle exposes storeRead (or a derived store-read flag); in a terminals build the restore waits for the first snapshot and the store read, sets Board's panel with setSelectedKey and reviewTicket and no selectTab, and leaves focus with the terminal pane; the store's tab restore landing before the snapshot does not cancel it. Done when App cases with features mocked on show the terminal tab showing and focused, selectTab not called, and Board showing the panel once switched to"
    to: "3.2 Terminals: Board's panel behind a restored terminal tab (D8, D9). useTerminalLifecycle exposes storeRead (or a derived store-read flag); in a terminals build the restore waits for the first snapshot and the store read, sets Board's panel with setSelectedKey and reviewTicket and no selectTab, and leaves focus with the terminal pane; the store's tab restore landing before the snapshot does not cancel it. Done when App cases with features mocked on show the terminal tab showing and focused, selectTab not called, and Board showing the panel once switched to; a11y:audit and a11y:audit:terminals quoted"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_db674932
kind: update
occurred_at: 2026-12-18T13:02:03.960Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_72703806.text
    from: "3.3 Terminals: the dock (D7, D9). dockedTicketId written as a ticket is docked and undocked; restored after the tab when a terminal is showing and canDock holds, dropped below that width; if it names the same ticket as Board's panel the dock wins and Board's panel stays closed; a build without terminals never consults it. Done when App cases cover a wide window, a narrow one, the same-ticket clash and TERMINALS off"
    to: "3.3 Terminals: the dock (D7, D9). dockedTicketId written as a ticket is docked and undocked; restored after the tab when a terminal is showing and canDock holds, dropped below that width; if it names the same ticket as Board's panel the dock wins and Board's panel stays closed; a build without terminals never consults it. Done when App cases cover a wide window, a narrow one, the same-ticket clash and TERMINALS off; a11y:audit and a11y:audit:terminals quoted"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_40b0f3af
kind: update
occurred_at: 2026-12-18T13:02:15.660Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_84892334.added
    to: "9.12 #184 Optional: 3.1's not-reproduced branch ends with a diagnosis and a 3.1a fix row, but never adds the App cases the other branch requires (a closed terminal leaves Board, an ended shell shows LC-291a's ended state, TERMINALS off opens on Board), the only proof of spec :96-99; say 3.1a carries the same cases and 3.2 and 3.3 wait for it (.longclaw/tickets/LC-279b/ticket.md:38)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d68d5760
kind: update
occurred_at: 2026-12-18T13:02:15.734Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_564fe8ed.added
    to: "9.13 #184 Optional: nothing on a real window checks 9.8's failure, a window that grows by a title bar per relaunch; 1.1's round-trip row covers only the pure function and store; change 1.3's matrix row to 'move and resize, relaunch twice -> same frame both times', and have 1.2 say the builder is given the size 0.3 settles for 9.8, not only 9.9's from_config (.longclaw/tickets/LC-279b/ticket.md:34-35)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5343475c
kind: update
occurred_at: 2026-12-18T13:02:15.802Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_de3d0ddb.added
    to: "9.14 #184 Optional: 3.3 does not say what happens when dockedTicketId names a deleted, archived or degraded ticket (D9 restores the dock by Board's panel's rule), and its done list has no such case; add 'a deleted or archived docked ticket is not docked and the field is cleared' with an App case (.longclaw/tickets/LC-279b/ticket.md:40)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_13ef2917
kind: update
occurred_at: 2026-12-18T13:02:15.868Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_56b1ac50.added
    to: "9.15 #184 Consider: D10 puts the doc lines in the implementing steps, but 4.1 ships them last, so keyboard-focus-map.md trails 2.2's and 3.2's behaviour by four PRs; either say in 4.1 that it is one citations:update pass on purpose, or fold the focus-map line into 2.2/3.2 and the states.md line into 2.2 (.longclaw/tickets/LC-279b/ticket.md:41)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0d05a21f
kind: update
occurred_at: 2026-12-18T13:02:15.934Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a2b5e581.added
    to: "9.16 #184 Consider: the superseded ck_17ab4a90 row is unnumbered and unchecked and no step checks it off, so the ticket can never be fully checked; add 'checked when 2.2, 3.1 and 3.3 are' to its text, or make it 3.3's last act (.longclaw/tickets/LC-279b/ticket.md:42)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_20d3e180
kind: update
occurred_at: 2026-12-18T13:02:15.998Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_abc4b9fe.added
    to: "9.17 #184 Nit: '0.2 Plan: numbered steps (this PR)' will be ambiguous after the merge; name PR #184 as 0.1 names #181 (.longclaw/tickets/LC-279b/ticket.md:31)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4812d0ec
kind: update
occurred_at: 2026-12-18T13:02:16.062Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2d2fe926.added
    to: "9.18 #184 Nit: the description's 'The plan steps are added once the spec is reviewed.' is out of date now they are; e.g. 'The plan is the numbered checklist below.' (.longclaw/tickets/LC-279b/ticket.md:18)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_16165fd8
kind: update
occurred_at: 2026-12-18T13:05:16.041Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_bff68fbb.added
    to: "9.19 #184 Optional: no row owns 9.12–9.18; 0.3 settles 9.1–9.11 by name only, yet 9.12 (3.1's not-reproduced App cases) and 9.14 (a deleted or archived docked ticket) change what a step must prove; 0.3 should settle them too, before 1.1 (.longclaw/tickets/LC-279b/ticket.md:32)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d485e4a1
kind: update
occurred_at: 2026-12-18T13:05:16.113Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2ae84257.added
    to: "9.20 #184 Optional: 3.2 changes useTerminalLifecycle in terminalLifecycle.ts, which also holds the client's reattach path; 3.2 (and 3.1a if added) should quote perf:terminal if the change reaches that reattach path (.longclaw/tickets/LC-279b/ticket.md:39)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_324ad352
kind: update
occurred_at: 2026-12-18T13:05:16.184Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a6d23d94.added
    to: "9.21 #184 Nit: the PR description's row list predates round 1 (2.2's unreachable-project case, a11y:audit:terminals on 3.2 and 3.3, rows 9.12–9.18), and the squash merge takes it as its message"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3ae48864
kind: update
occurred_at: 2026-12-18T13:13:20.282Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3dd46304.checked
    from: "false"
    to: "true"
  - field: checklist.ck_cfb0d90b.checked
    from: "false"
    to: "true"
  - field: checklist.ck_ad3ac5a0.checked
    from: "false"
    to: "true"
  - field: checklist.ck_ad3fe036.checked
    from: "false"
    to: "true"
  - field: checklist.ck_0ef2de62.checked
    from: "false"
    to: "true"
  - field: checklist.ck_392ece14.checked
    from: "false"
    to: "true"
  - field: checklist.ck_e905de43.checked
    from: "false"
    to: "true"
  - field: checklist.ck_6a10b181.checked
    from: "false"
    to: "true"
  - field: checklist.ck_43380daa.checked
    from: "false"
    to: "true"
  - field: checklist.ck_78e89308.checked
    from: "false"
    to: "true"
  - field: checklist.ck_7cbbc1e0.checked
    from: "false"
    to: "true"
  - field: checklist.ck_c205c1bc.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_eff8cc01
kind: update
occurred_at: 2026-12-18T13:22:58.965Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1b88f301.added
    to: "9.22 #185 Optional: title_bar is read whenever a record is taken, including on entering full screen, where outer−inner height is likely 0, so the next launch grows by one title bar; measure title_bar only with a normal-window frame, or print it in the packaged full-screen row; 1.3 carries it (spec :274-275, :354)"
  - field: checklist.ck_53193e83.added
    to: "9.23 #185 Nit: story 11 still says Esc returns to its card without the filter case (spec :156-158)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_78d4f4f5
kind: update
occurred_at: 2026-12-18T13:27:05.922Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_030d7443.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3bdd857f
kind: update
occurred_at: 2026-12-18T13:36:59.830Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e5acbe33.added
    to: "9.24 #187 Optional: with no display connected launch_frame returns a frame at (0,0), so position() hands 1.2 a position where D6 builds from defaults with no position; return Option<Launch> or have 1.2 take D6's default path (window_state.rs:201-211)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_81686b2c
kind: update
occurred_at: 2026-12-18T13:36:59.855Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ee71a4ef.added
    to: "9.25 #187 Nit: a saved title_bar is floored at 0 but never capped, so a corrupt/hand-edited file can make the minimum frame taller than the display (window_state.rs:170-172)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a1e805bf
kind: update
occurred_at: 2026-12-18T14:04:45.351Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_599aaa77.checked
    from: "false"
    to: "true"
  - field: checklist.ck_e5acbe33.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a801d1b3
kind: update
occurred_at: 2026-12-18T14:20:51.658Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e8433a31.added
    to: "9.26 #192 Required: 1.2's screencapture -v no-flash recording not run (Screen Recording not granted); rerun when granted"
  - field: checklist.ck_c366f60b.added
    to: "9.27 #192 Required: 1.2's D6 step 4 check 2 (green button after a zoomed launch) not run (Accessibility refused); needs a person to press it once"
  - field: checklist.ck_4a3f4b80.added
    to: "9.28 #192 Required: 1.2's perf:startup figures not quoted; perf:startup is broken on main — blocked by LC-298t"
  - field: checklist.ck_4a94cffb.added
    to: "9.29 #192 Optional: D3 still says a first launch's title_bar is 28 points, but FIRST_LAUNCH_TITLE_BAR is 0 (full-size content view); correct the sentence in place and re-read 9.22, whose premise (a full-screen read of ~0 grows the next launch) looks moot when title_bar is 0 in both (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:276, apps/desktop/src-tauri/src/window_state.rs:62)"
  - field: checklist.ck_0d33134c.added
    to: "9.30 #192 Optional: D6's refused-frame path has no test; is_a_frame is pure, so add unit rows for a NaN position, a zero width and a negative content height (title_bar larger than the frame, cf. 9.25) (apps/desktop/src-tauri/src/window_launch.rs:124)"
  - field: checklist.ck_a15cc3a4.added
    to: "9.31 #192 Nit: 9.13's 1.2 half asked the 1.2 row to say the builder gets 9.8's size, not only from_config; the row text is unchanged though the code does it (window_launch.rs:67, Launch::inner_size); note on 9.13 that its 1.2 half is settled in code (.longclaw/tickets/LC-279b/ticket.md:55)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e78af26f
kind: update
occurred_at: 2026-12-18T14:23:48.565Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b186f2ec.added
    to: "9.32 #192 Optional: LC-298t exists only on the unpushed local branch lc-perf-startup-bug; push it and merge its PR so the key 9.28 names resolves on main"
  - field: checklist.ck_a63c5be3.added
    to: "9.33 #192 Nit: the PR body predated rows 9.26–9.31 and said 9.13 stays open for its 1.2 half"
  - field: checklist.ck_b8ddfa4d.added
    to: "9.34 #192 Nit: no row names D6 step 4's first zoom check (does zoom: animate visibly); the 9.26 recording should close it too"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_11c130ab
kind: update
occurred_at: 2026-12-18T14:46:28.887Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_984f6d9c.checked
    from: "false"
    to: "true"
  - field: checklist.ck_564fe8ed.checked
    from: "false"
    to: "true"
  - field: checklist.ck_1b88f301.checked
    from: "false"
    to: "true"
  - field: checklist.ck_984f6d9c.text
    from: "1.3 Window: write the record (D5). Debounced 500ms on move and resize, never while zoomed or full screen; at once on zoom, un-zoom and entering full screen (saved as zoomed); on quit through the run-event path 0.3 names (9.1); a failed write logged and dropped, never in the UI. Done when unit tests cover the debounce (fake clock if it is more than a timer) and the zoomed skip, and the packaged matrix is quoted for move and resize -> same frame, zoom -> zoomed with the green button returning to the saved frame, full screen -> zoomed and not in a Space, external display unplugged while quit -> main display filled, and kill -9 after a move -> the moved frame"
    to: "1.3 Window: write the record (D5). Debounced 500ms on move and resize, never while zoomed or full screen; at once on zoom, un-zoom and entering full screen (saved as zoomed); on quit through the run-event path 0.3 names (9.1); a failed write logged and dropped, never in the UI. Done when unit tests cover the debounce (fake clock if it is more than a timer) and the zoomed skip, and the packaged matrix is quoted for move and resize, relaunch twice -> same frame both times (9.13), zoom -> zoomed with the green button returning to the saved frame, full screen -> zoomed and not in a Space, external display unplugged while quit -> main display filled, and kill -9 after a move -> the moved frame"
  - field: checklist.ck_9d6a3deb.added
    to: "9.35 #195 Required: 1.3's move and resize row not run (Accessibility refused, no drag or resize possible over the remote shell) — to be driven by hand: drag and resize the window, ⌘Q, relaunch twice; the frame is the same both times and window-state.json holds it with title_bar 0"
  - field: checklist.ck_53940e12.added
    to: "9.36 #195 Required: 1.3's zoom row not run (Accessibility refused) — to be driven by hand: press the green button (zoom, not full screen), ⌘Q, relaunch; it opens zoomed, and the green button returns it to the frame it had before zooming"
  - field: checklist.ck_ab2a22e1.added
    to: "9.37 #195 Required: 1.3's full-screen row not run (Accessibility refused) — to be driven by hand: enter full screen, ⌘Q, relaunch; it opens zoomed and not in a new Space, and window-state.json has zoomed true with the pre-full-screen frame and title_bar unchanged (9.22: never measured in full screen)"
  - field: checklist.ck_c2902051.added
    to: "9.38 #195 Required: 1.3's unplugged-display row not run (one display; only simulated by seeding a record naming a missing display) — to be driven by hand: move the window onto an external display, ⌘Q, unplug it, relaunch; it fills the main display"
  - field: checklist.ck_dbc58265.added
    to: "9.39 #195 Required: 1.3's kill -9 after a move row not run (no move possible without Accessibility; the launch's own placement emits no Moved) — to be driven by hand: move the window, wait 1s, kill -9 the app, relaunch; it opens at the moved frame"
-->
### Claude Code updated this ticket

1.3 shipped in PR #195: the record is written debounced on move and resize, at once on zoom, un-zoom and full screen, and at RunEvent::Exit. 9.13's 1.3 half: the matrix row is now 'relaunch twice -> same frame both times' (its 1.2 half was settled in code, Launch::inner_size). 9.22: settled by construction, the recorder records nothing while zoomed or in full screen, so title_bar is only measured on a normal window (unit test full_screen_is_written_at_once_as_zoomed_and_never_measured); what full screen itself measures was not observed (9.37). Undriven matrix rows are 9.35-9.39, to be driven by hand.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1c3219f5
kind: update
occurred_at: 2026-12-18T15:00:24.240Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_294d868b.added
    to: "9.40 #195 Optional: 9.36 as worded can't be run reliably — have the person move the window, wait over half a second, then zoom, and also cover un-zoom; until reworded, a drag then zoom inside 500ms looks like a regression (use the reviewer's suggested wording)"
  - field: checklist.ck_d1f80ee5.added
    to: "9.41 #195 Optional: an immediate un-zoom write also becomes the settled frame (the first frame of the un-zoom animation), so a second zoom within 500ms saves a frame the window never rested at; update settled only on debounced writes (window_state.rs:445)"
  - field: checklist.ck_61bd45bc.added
    to: "9.42 #195 Optional: the decision that a move <500ms before a zoom is lost contradicts spec D3 (:286-288) and lives only in a code comment and the PR body; put it in the spec"
  - field: checklist.ck_8d7235ec.added
    to: "9.43 #195 Consider: a window built at the defaults (D6 fallback) and zoomed within 500ms of its first move saves a near-full-size frame as not zoomed (window_state.rs:405)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9da60e30
kind: update
occurred_at: 2026-12-18T15:11:48.263Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_73d95c31.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_65d317c1
kind: update
occurred_at: 2026-12-18T15:16:49.147Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_31fcc6e5.added
    to: "9.44 #196 Optional: openDockedTicket and dockBeside close Board's panel without clearing openTicketId, so (TERMINALS on) docking X then closing the dock, or relaunching too narrow to dock, makes 3.2 reopen X though nothing was open at quit; clear it there or add the clause and a test to 3.3 (App.tsx:893, :909)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7f98d1c4
kind: update
occurred_at: 2026-12-18T15:16:49.174Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_90ecc297.added
    to: "9.45 #196 Nit: a provisional row (still being created) is indexed with id \"\" and its card is clickable, so openTicketId \"\" can be written against D7's non-empty rule; require a non-empty id or reuse isTicketId (App.tsx:981)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d8244d6c
kind: update
occurred_at: 2026-12-18T15:16:49.201Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_69a66ddf.added
    to: "9.46 #196 FYI for 2.2: closeTicket clears the record even with no panel open; with no reachable project, projects[0] becomes active without loadProject and ⌘, or a settings section then clears its record — 2.2 decides whether that is the person acting first"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4f8e8e05
kind: update
occurred_at: 2026-12-18T15:33:31.007Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a5ab80dd.checked
    from: "false"
    to: "true"
  - field: checklist.ck_69a66ddf.checked
    from: "false"
    to: "true"
  - field: checklist.ck_90ecc297.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

2.2 (reopen Board's panel at launch). Decision on 9.46: closeTicket clears openTicketId only when a panel was open to close. With no reachable project nothing is armed, so ⌘, or a settings section over the unreachable state is not the person acting first: there is no restore to cancel, and the record is kept for a launch that finds the folder. The restore is armed only by the launch, for the project it opens, and the person's own actions before its first snapshot (a panel, a create surface, the palette, a menu or dialog, a project switch, a tab they pick) cancel it and clear the record, since nothing was open when they took over. 9.45: a provisional row's id "" is recorded as nothing open. In a TERMINALS build with a terminal tab showing at restore time, the restore leaves the record for 3.2 and opens nothing.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1019abe4
kind: update
occurred_at: 2026-12-18T15:44:14.260Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_155754ee.added
    to: "9.47 #198 Optional: typing in the filter when the snapshot arrives has the restore take focus mid-word; the cancel list doesn't cover it — owner may decide"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a2a2a5b2
kind: update
occurred_at: 2026-12-18T15:44:18.401Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ca0b4a16.added
    to: "9.48 #198 Optional (TERMINALS): starting a new terminal before the snapshot switches tabs without cancelling the restore; it then stops at the terminal guard and keeps openTicketId, so the next launch reopens a panel not open this session (terminalLifecycle.ts:779/757)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fd795e7e
kind: update
occurred_at: 2026-12-18T15:44:18.426Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_15b31e67.added
    to: "9.49 #198 Consider: a project that fails to open for a reason other than unreachable leaves the restore armed to fire on a much later snapshot (App.tsx:1170)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ab2ebf4f
kind: update
occurred_at: 2026-12-18T15:44:18.453Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_59579cbd.added
    to: "9.50 #198 FYI for 3.2: if the terminal store is read after the snapshot, the stored tab is selected over the just-opened panel and focus is stranded"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1b724425
kind: update
occurred_at: 2026-12-18T15:59:40.065Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9e727413.added
    to: "9.51 #198 Optional (TERMINALS): personActed leaves out quitStop, restartingHost and closing, so ⌥⌘Q (or a terminal close/restart confirm) before the first snapshot lets the restored panel open and take focus under that dialog, against focus-map rule 5 and D8's 'a dialog cancels' (spec :506-508); add the three to personActed with a rail test, in 3.2 at the latest (App.tsx:1452-1457)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f0bf478d
kind: update
occurred_at: 2026-12-18T16:07:15.651Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_83b4f0ba.checked
    from: "false"
    to: "true"
  - field: checklist.ck_84892334.checked
    from: "false"
    to: "true"
  - field: checklist.ck_48ee947b.added
    to: "3.1 by hand, at a Mac (not drivable over a remote shell): on an npm run dev build, open a project, open two terminals with ⌘T, click the first one's row, ⌘Q (not ⌥⌘Q), relaunch. Expected: the first terminal's tab is showing, its shell still running with its screen, Board not selected, and typing goes to it. Then close every terminal with ⌘W, ⌘Q, relaunch: the project opens on Board. Then open one, type exit, ⌘Q, relaunch: its tab shows LC-291a's ended state (dimmed row, Return starts a new shell), not Board. If any of these fails, record it here and add 3.1a before 3.2"
-->
### Claude Code updated this ticket

3.1, reproduction (D9). The real gesture — open a terminal tab on an `npm run dev` build, ⌘Q, relaunch — could not be driven here: this run was on a machine reached over a remote shell, with no screen, no Accessibility and no Screen Recording, so no tab was opened, no ⌘Q pressed and no window looked at. What was driven instead, link by link:

- **The host keeps the shell across the app's quit.** `npm run probe:terminal` passed, 7 cases, among them `probe_restart`: "the shell survived the app quitting", "the terminal is still running", the screen and stream carrying on. ⌘Q is the platform quit (`terminal/menu.rs` leaves _Quit LongClaw_ alone; only ⌥⌘Q stops terminals), so this is the host half of the gesture.
- **The app writes the tab and reads it back at launch.** New `App` cases with terminals mocked on (`App.rail.test.tsx`, "a restart puts back the terminal tab it was on"): each opens terminals with ⌘T, picks a tab, closes or ends one through the app, then "quits" by unmounting and relaunches a fresh `App` on nothing but the `terminals.json` document the first run wrote, against a host still holding its shells. Alpha opens through the launch path, with no click. The picked tab comes back selected, its pane mounted active, Board not current, and nothing is started again.
- **Release shape.** An `App.test.tsx` case (terminals off) opens on Board with a remembered terminal tab in the store, and never reads the store or asks the host.

Result: **the tab comes back** at every seam that could be driven, so 3.1 takes the "comes back" branch and adds the App cases; no 3.1a. The cases were checked against mutations: dropping the stored `selected` on read fails the reattach and ended-shell cases, and removing the store read's `TERMINALS` guard fails the release case.

Not observed: the tab on screen in a real window after a real ⌘Q. That is the hand-run row added below 9.51, for a person at a Mac. The report's own build is unknown; a release build has no terminals at all, so its loss there is D9's "ignored", not a bug.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f2a4297d
kind: update
occurred_at: 2026-12-18T16:32:53.113Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7dc30a0b.added
    to: "9.52 #200 Consider: relaunch cases cover only the store read landing before the first snapshot; add a deferred-store-read variant of the reattach case (9.50's order), in 3.2 at the latest"
  - field: checklist.ck_158b1021.added
    to: "9.53 #200 Optional: the hand-run row says add 3.1a before 3.2 but 3.2's row never says to wait for it (ticket.md:39, :94)"
  - field: checklist.ck_06bfef08.added
    to: "9.54 #200 Nit: the hand-run row is labelled '3.1 by hand' (clashes with 3.1; others are 9.35–9.39) and should say to rerun npm run dev with the tree unchanged, since a rebuilt host takes the 7.1 handover path"
  - field: checklist.ck_a4aa1df7.added
    to: "9.55 #200 FYI: 9.12 is checked because its branch was not taken; if the hand run fails, 3.1a needs a case that fails the way the app does"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_beec2d92
kind: comment
occurred_at: 2026-12-18T17:00:16.722Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Decision on 9.47 (user, 2026-12-18): a keystroke in the filter field before the first snapshot cancels the restore and clears the record; focus merely landing there does not. Folded into 3.2: Tab and a bare modifier key in the field are not keystrokes for this; any other key is.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e81e2b43
kind: update
occurred_at: 2026-12-18T17:00:16.766Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b23394d4.checked
    from: "false"
    to: "true"
  - field: checklist.ck_155754ee.checked
    from: "false"
    to: "true"
  - field: checklist.ck_ca0b4a16.checked
    from: "false"
    to: "true"
  - field: checklist.ck_59579cbd.checked
    from: "false"
    to: "true"
  - field: checklist.ck_9e727413.checked
    from: "false"
    to: "true"
  - field: checklist.ck_7dc30a0b.checked
    from: "false"
    to: "true"
  - field: checklist.ck_2ae84257.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a88e972b
kind: update
occurred_at: 2026-12-18T17:20:26.531Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a17f332f.added
    to: "9.56 #204 Optional: closing an idle shell before the first snapshot changes the tab without cancelling the restore (no warning, so closing is never set); the selection falls to Board and the restore opens the panel and keeps the record, against D8; send that close through cancelRestore (App.tsx:1301, pane close buttons :3652, :3690)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_34bd3f3e
kind: update
occurred_at: 2026-12-18T17:20:32.417Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_8dcdb9ac.added
    to: "9.57 #204 Consider: 3.2's done-when says the terminal tab is \"showing and focused\", but the restore cases assert only that focus is not in the panel and the pane's data-active; assert focus is in the pane"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c0bb6f39
kind: update
occurred_at: 2026-12-18T17:20:32.443Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ad84d611.added
    to: "9.58 #204 Nit: 9.48 has a case only for ⌘T; the column's + and the palette's New Terminal also go through newTerminalByPerson with no case"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ca53c80c
kind: update
occurred_at: 2026-12-18T17:36:46.225Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_72703806.checked
    from: "false"
    to: "true"
  - field: checklist.ck_de3d0ddb.checked
    from: "false"
    to: "true"
  - field: checklist.ck_31fcc6e5.checked
    from: "false"
    to: "true"
  - field: checklist.ck_a17f332f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_48786ed8
kind: update
occurred_at: 2026-12-18T17:55:06.269Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b29f8b38.added
    to: "9.59 #206 Optional: six of the eight paths that now go through undock() have no test that the record is cleared: opening the docked ticket on Board, a project switch, ⌘,, archiving the docked ticket, and both settings-section paths (App.tsx:1086, :1244, :1439, :2913, :3214, :3946)"
  - field: checklist.ck_b667dbd6.added
    to: "9.60 #206 Optional: of the five close paths 9.56 sends through cancelRestore, only ⌘W has a case (column close, header close, banner close, pane close untested)"
  - field: checklist.ck_a7ca4410.added
    to: "9.61 #206 Nit: the 'unreadable' 9.14 case cannot fail differently from 'deleted', because the degraded row has no id (App.rail.test.tsx:4444)"
  - field: checklist.ck_4a65feac.added
    to: "9.62 #206 Consider: the restored dock's focus is checked only negatively (not in the dock); assert focus is in the terminal pane, as 9.57 asks for 3.2 (App.rail.test.tsx:4342)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6ced2cc5
kind: update
occurred_at: 2026-12-18T17:58:00.701Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b53f1144.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_19d7c5fc
kind: update
occurred_at: 2026-12-18T17:58:00.731Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_17ab4a90.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_25be160b
kind: update
occurred_at: 2026-12-18T17:58:00.757Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a2b5e581.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1dc7ad30
kind: update
occurred_at: 2026-12-18T18:09:49.347Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d3180085.added
    to: "9.63 #207 Nit: keyboard-focus-map.md:64 says 'first drawn card', but on the list surface it is the first row; say 'card/row' and re-pin"
  - field: checklist.ck_468d6712.added
    to: "9.64 #207 Nit: the states.md:85 'Never' sentence chains two 'or's; split or reword"
  - field: checklist.ck_e3d6aedc.added
    to: "9.65 #207 Nit: 9.15 is now moot and could be checked off as overtaken, as 9.16 was"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d558df51
kind: update
occurred_at: 2026-12-26T15:59:02.054Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c366f60b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

9.27 done: on 2026-12-26 the owner checked the window by hand in the dev app (main at c6ae0af, the same window code as release-0.5.0) and all five passed: move and resize across two relaunches; zoom, relaunch zoomed, and the green button returning to the earlier size; full screen reopening as a zoomed window; a window left on a second display that was then unplugged; and the open ticket or terminal coming back. 9.26 stays open: no recording was made, and the check list did not ask about a flash at launch.
<!-- /longclaw:event -->
