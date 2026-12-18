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
updated_at: 2026-12-18T12:34:29.002Z
---

A restart loses where the person was. LongClaw always opens at a fixed 1180×780 window (`tauri.conf.json`), wherever macOS puts it, so on a large display it starts small and has to be dragged out on every launch, and a move or resize is forgotten on quit. It also forgets what was open: LC-49 brings back the last project, board or list, the ordering and the filter, but not the ticket panel or terminal that was open on top of them.

The spec is `docs/specs/LC-279b-restore-the-window-and-what-was-open.md`, recorded as this ticket's reference. It covers both halves, the acceptance criteria, the edge cases, where the state lives (Application Support, never `.longclaw/`) and the testing approach. The plan steps are added once the spec is reviewed.

## Reported 2026-12-18: what was open is lost

1. Open a project and open a ticket, so the ticket panel shows, or open a terminal.
2. Quit LongClaw and launch it again.
3. The board shows, and the panel or terminal is closed.

**Expected:** the panel or terminal that was open at quit, on the board or list it was opened from. **How often:** not yet confirmed. **Environment:** macOS 15.3.1; build (installed or development, terminals flag) unknown. No screenshot or recording.

## Checklist

- [ ] A restart reopens the ticket panel that was open at quit, on the board or list it was opened from <!-- longclaw:item=ck_a5ab80dd -->
- [ ] A restart reopens the terminal that was open at quit <!-- longclaw:item=ck_83b4f0ba -->
- [ ] If the ticket or terminal is gone, the restart falls back to the board or list with nothing open <!-- longclaw:item=ck_17ab4a90 -->
- [ ] 9.1 #181 Optional: D5's exit write needs a run-event callback; lib.rs:1272 uses .run(generate_context!()) with none, and the window may be gone by RunEvent::Exit; write from CloseRequested/ExitRequested or the last recorded frame and name the run callback in the wiring (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:203, :271) <!-- longclaw:item=ck_3dd46304 -->
- [ ] 9.2 #181 Optional: the spec cites report questions the ticket rewrite dropped ('per project?', ended shell, archived fallback); restore them in the ticket's 2026-12-18 section or quote them in the spec (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:12, :364-365, :476-479, :486) <!-- longclaw:item=ck_cfb0d90b -->
- [ ] 9.3 #181 Consider: say which display a window spanning two is saved against (e.g. largest overlap) and that it comes back on that one; add the case to the launch_frame table (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:225, :257-261) <!-- longclaw:item=ck_ad3ac5a0 -->
- [ ] 9.4 #181 Nit: a 137-character line in D6 in a spec otherwise wrapped at 80 (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:282) <!-- longclaw:item=ck_ad3fe036 -->
- [ ] 9.5 #181 Consider: D8 excludes a ticket whose card the restored filter hides, but today a panel stays open when a filter hides its card (openRow is found in the unfiltered tickets, App.tsx:657), so 'filter on, panel open, quit' does not come back, short of the criterion 'reopens the ticket panel that was open at quit'; keep the rule and say so in the decisions, or restore it anyway with Esc doing what focusCard does today for an undrawn card. Owner's call (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:340-346, :429) <!-- longclaw:item=ck_0ef2de62 -->
- [ ] 9.6 #181 Optional: the Solution's 'A saved frame that can no longer be reached falls back to the first-launch frame' contradicts D4 since c77fb35 (only a missing display or record falls back); reword to 'A saved display that is gone falls back to the first-launch frame' (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:42-43) <!-- longclaw:item=ck_392ece14 -->
- [ ] 9.7 #181 Nit: a 93-character line left in D3 by the round 1 fix, and the launch_frame paragraph breaks mid-sentence ('Larger than the / display. Smaller than the / minimum.'); re-wrap both at 80 with 9.4 (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:246, :466-468) <!-- longclaw:item=ck_e905de43 -->
- [ ] 9.8 #181 Optional: D3's frame does not say whether width/height are the outer frame or the content size; the builder's inner_size is content size while D4's 'title bar included' needs the outer height, so a mix-up grows the window by a title bar per relaunch or overflows the usable area; say which (e.g. outer frame stored, builder given outer minus the title bar) and add a launch_frame/store row that round-trips twice without drift (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:229, :271-272, :314-315) <!-- longclaw:item=ck_6a10b181 -->
- [ ] 9.9 #181 Optional: building main with create:false and a hand-made WebviewWindowBuilder drops dragDropEnabled:false (tauri.conf.json:27), the title and the minimum; name WebviewWindowBuilder::from_config(app, &app.config().app.windows[0]) overriding only position, inner_size and visible(false), and quote probe:drag with the relaunch matrix (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:312-316) <!-- longclaw:item=ck_43380daa -->
- [ ] 9.10 #181 Consider: D4.1's first-launch 1180×780 frame is never clamped, since D4.3's clamp only applies to a restored frame; on a small main display (e.g. 1280×800 with the Dock, ~705pt usable height) the un-zoomed frame the green button returns to and D5 records does not fit the usable area; put it through D4.3 steps 2-3 (clamp, move inside) before zooming and add a launch_frame row 'no record, small main display → clamped, zoomed' (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:256-260, :68-69) <!-- longclaw:item=ck_78e89308 -->
- [ ] 9.11 #181 Nit: a 111-character line and two mid-sentence breaks left by the round 3 and 4 edits; fold into 9.7's re-wrap (docs/specs/LC-279b-restore-the-window-and-what-was-open.md:611, :367-369, :545-547) <!-- longclaw:item=ck_7cbbc1e0 -->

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
