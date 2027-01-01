# LongClaw v0 — keyboard & focus map

> Phase 0, Step 2 deliverable. The complete keyboard surface of v0 and the
> focus rules that make it predictable. The shortcut set is D8
> (`../foundations/decisions.md`); this document maps it onto every context
> and specifies entry/exit focus for each surface. Live reference:
> `prototype.html`.

## Rules

1. **Every pointer action has a keyboard path.** Anything clickable is
   reachable via focus + Enter, a single-key action, or a palette command. The shell's order follows the DOM: the side panel's gear, its project rows, its footer pair (LC-239w), then the header's controls, and last the status bar's — the `Update` link where one is waiting, then the GitHub star control, which is the final stop in the shell (LC-256a, LC-257s).
2. **Single-key shortcuts suspend while any input has focus.** Chords
   (`⌘K`, `⌘F`, `⌘Z`, `⌘↵`, `⌘1`…`⌘9`, `⌘=` `⌘-` `⌘0`) stay live everywhere except where the
   OS owns them (e.g. `⌘Z` in a focused text field is the field's undo).
3. **Focus is visible, human-accent, and never lost.** Keyboard focus =
   `--lc-focus-ring` + 1px `accent-human` border (focus is a planning act).
   Closing any layer returns focus to the element that opened it.
4. **`Esc` walks the ladder one rung at a time:** menu → overlay/modal
   (palette sub-mode steps back to root first) → description or comment edit (cancel)
   → ticket panel → active filter → nothing.
5. **Focus is roving, not trapped, on the board/list**: one ticket carries
   focus; arrows/`J K H L` move it. Modals hold focus until dismissed.

## Global (any context, no input focused)

| Key | Action |
|---|---|
| `⌘K` | Open command palette |
| `⌘Z` | Undo last mutation (paired with the toast) |
| `⌘F` | Focus the filter field (selects existing query) |
| `C` | Quick create (in the current project) |
| `⌘,` | Open project settings on General; a no-op while it is already open |
| `⌘1`…`⌘9` | Switch to the nth project of the sidebar's Local list |
| `Esc` | Ladder rule 4 |
| `⌘=` or `⌘+` | Zoom in one step, to at most 200% (LC-258c); also View ▸ Zoom In |
| `⌘-` | Zoom out one step, to at least 50%; also View ▸ Zoom Out |
| `⌘0` | Actual size; also View ▸ Actual Size |
## Board

| Key | Action |
|---|---|
| `↑` / `K`, `↓` / `J` | Move focus within the column |
| `←` / `H`, `→` / `L` | Move focus across columns (row index clamps) |
| `Enter` | Open focused ticket in the panel |
| `S` | Status menu, anchored to the focused card |
| `P` | Priority menu, anchored to the focused card |
| `C` | Quick create (column `+` buttons preseed that column's status) |

Focus entry: the first card of the first non-empty column on first arrow
press. A degraded card accepts focus; `Enter` opens the raw file view; the
`S`/`P` actions are inert on it. Focus order always matches the visual
order, including the board-ordering preference (ADR 0003). `⇧F10` or `ContextMenu` opens the focused card's own menu (LC-222).

## Issue list

Same as board, but `↑↓`/`J K` traverse the flat visual order across
groups; `←→`/`H L` are unbound. Group headers are not focus stops.

## Ticket panel (view mode)

| Key | Action |
|---|---|
| `Esc` | Close panel → focus returns to the originating card/row; when the filter hides that card, to the first drawn card, or to the filter field when it leaves none drawn (LC-279b) |
| `Tab` | Natural order: resize handle (LC-238s) → ID chip → archive → close → title → status → priority → the opt-in properties the project enabled (type → estimate → start → due, LC-227) → labels → description → checklist rows (box → edit → remove, LC-215) → add-item → record tabs (one stop, `←`/`→` between Activity and Comments, LC-211) → under Comments, each of your own comments (edit → delete, LC-241q) → composer → comment¹ |
| `Enter` / `Space` · `⌥↑` / `⌥↓` on a checklist row | Toggle the item · move it one place (LC-185) |
| `Enter` in add-item field · on a meta trigger | Append item, keep focus in the field · open that menu |
| `←` / `→` on the resize handle | Widen · narrow the panel, 16px a press and 64px with `⇧` (LC-238s) |

¹ The `comment` stop exists only once the composer has text (LC-107). While it
is empty there is nothing to post, so the last stop in the panel is the
composer itself and `⌘↵` is the whole of the action — a stop that could only
ever be tabbed to and not used is not a stop worth having.

The panel does not steal `↑↓` from the page scroll. `S`/`P` still work
(they target the open ticket) because the panel's ticket is the focused
ticket. There is no `A` shortcut in v0 — assignment does not exist in
local mode (ADR 0001); the key returns with team projects. A panel a launch restores (LC-279b) is opened as from its card: with Board showing, focus is in the panel and `Esc` behaves as above. Behind a restored terminal tab, Board's panel comes back without taking focus, as does a ticket docked beside the terminal, and focus is the terminal's.

## Title editing (panel)

| Key | Action |
|---|---|
| `Enter` | Commit title (no newline) |
| `Esc` | Revert to the on-disk title, blur |

## Description editor

| Key | Action |
|---|---|
| `⌘↵` | Save → writes ticket.md, exits edit mode |
| `Esc` | Cancel edit (draft discarded; conflict banner cleared) |
| Toolbar buttons | Wrap/prefix selection (`**` `*` `` ` `` `- ` `- [ ] ` link) |

Entering edit focuses the textarea with the caret at the end. Saving or
canceling returns focus to the description block.

## Comment composer, and a comment being rewritten

| Key | Action |
|---|---|
| `⌘↵` | Post the composer's comment (optimistic) · save a comment being rewritten in place (LC-241q) |
| `Esc` | Blur composer (draft kept until panel closes) · cancel a rewrite, leaving the words as the file has them |

The field names `⌘↵` in its own placeholder, because the `Comment` button that
would otherwise stand for the action is not on screen until there is text. A comment being rewritten names both ways out as buttons instead — **Save** and **Cancel** — because `Enter` in it has to make a newline.

## Command palette

| Key | Action |
|---|---|
| Typing | Filters the current mode's rows |
| Typing a key at the root | Offers that ticket as the first row |
| `↑↓` | Move selection (wraps) |
| `Enter` | Run selection |
| `Esc` | Sub-mode → back to root; root → close |

A root query shaped like a ticket key — `LC-60`, or the bare `60`, in any
case — names that ticket in the project's own rows and offers it above the
commands, opening on the path a search-mode row opens on (LC-171). A prefix
that is not this project's is not a key here, because no ticket of this
project carries one, so it filters commands as any other text does.

Focus enters the input on open and returns to the pre-palette focus on
close. Disabled rows (no target ticket; `New terminal` until Phase 2) are
skipped by `Enter` but remain visible with their reason. Archive/
unarchive and board ordering have no single-key binding — the palette is
their keyboard path (per the "every pointer action has a keyboard path"
rule; the list's Archived show/hide toggle is a focusable header button).

## Quick create

| Key | Action |
|---|---|
| `Enter` · `⌘↵` | Create ticket → toast + Undo; focus moves to the new card. `Enter` from the title, `⌘↵` from anywhere (a description needs its newlines) |
| `Esc` | Cancel, focus returns — as does the `esc` control at the top right, which is a button but never a tab stop |
| `Tab` | Title → description → status → priority → labels → the opt-in properties the project enabled, in the panel's order → Open full editor → Create more → Create |

## Menus (status / priority / ordering / labels / settings / project row)
| Key | Action |
|---|---|
| `↑↓` | Cycle rows, and the define row where a menu has one (wraps). Inside its name field they are the caret's, as are `j` and `k` |
| `→` `←` | Open a submenu; step back out to the row it hangs off |
| `Enter` | Pick → apply optimistically → close → focus returns to trigger/card. In the define row's field: define the label and tick it onto the draft |
| `Esc` | Close without change → focus returns. One rung a press where a define row is open: colour strip → row → menu |

## Modals (waitlist · confirm · raw file · folder picker) · settings panel

`Esc` closes (confirm dialogs cancel). `Enter` in the waitlist email field
submits. Focus enters the first meaningful control (email field, first
folder row, primary button, the asked-for settings section) and returns to
the opener on close. The settings panel sits beside a live board with no Tab
trap; the raw file view scrolls with page keys; `Retry parse` is default-focused.

## First launch

Welcome: `Tab` between the two buttons, `Enter` activates. Folder picker
rows: `Tab`/arrows + `Enter`. Create form: `Tab` order name → key → theme
swatches (radio group, arrows move, space selects) → Create → Back — `Cancel` in the side panel, whose form *is* the panel while it is open and has no step one behind it to go back to (LC-239w).

## Property controls (panel · both create surfaces)

The four opt-in properties (LC-227). `type` is a menu and answers § Menus;
`estimate` under a scale is the appearance row's segment, every cell a tab stop;
`estimate` under duration is a number field beside a unit menu, and the number
commits the way a date does.

| Key | Action |
|---|---|
| Typing | Nothing: the date grammar runs on commit and never per keystroke, so no date is refused mid-word |
| `Enter` | Commit. A refusal keeps the text, names the rule it broke, and writes nothing |
| `⌘↵` | Commit first and stop there; a second press creates. A date typed and not yet committed would otherwise be dropped by the gesture meant to keep everything |
| Blur | Commit, on the same terms |
| `↓` | Open the calendar — the trigger beside the field is a button but never a tab stop, so this is its keyboard path |

Committing hands `⌘Z` back to the toast the write raises. The caret does not
move and the text stays put, so rule 2 read alone would leave the field holding
a key the offer on screen needs (LC-220, `fieldUndo.ts`).

## The date picker (a calendar popover)

| Key | Action |
|---|---|
| `←` `→` | A day |
| `↑` `↓` | A **week** — the one thing here that no menu in the app does, and what makes this its first two-dimensional layer |
| `PageUp` `PageDown` | A month, without touching the value — and a **year** with `⇧`, clamped, so a step off 29 February lands on the 28th |
| `Home` `End` | The Monday and the Sunday of the row the cursor is on, from the same rule that lays the grid's rows out |
| `Enter` `Space` | Pick the day under the cursor → close → focus returns to the field or context-menu ticket |
| `Esc` | Close without writing → focus returns to the field or context-menu ticket. An open panel stays open |

Focus enters on the day the field resolves to, or today where it holds nothing,
and follows the cursor. The grid is 42 cells and one tab stop, roving the way a
board column does. The month steppers and **Clear** are tab stops, so the
context-menu calendar can be operated without a date field.

## Updates (the settings pane, and the status bar)

| Key | Action |
|---|---|
| `Tab` | The status bar's `Update` link, after the header's controls and before the star control. It is on screen only while an update is waiting; it stood in the side panel's footer until LC-257s |
| `Enter` on it | Opens the settings panel on `Updates`, and focus enters the pane's first control — `Check now` |
| `Tab` in the pane | `Check now` → the update's own press, at the right of the release's title row: `Update` before the download, none while it downloads, `Restart to update` after it, `Try again` after a failure — then `Open the download page`, beside the failure under the title → the release notes, a region (`Release notes for {version}`) that the arrow keys and Page Up / Page Down scroll inside itself → `Full release notes` → `Check for updates automatically` (LC-271h) |
| `Enter` / `Space` on a held `Restart to update` | Says why it is held rather than doing nothing. It is `aria-disabled` and not `disabled`, so it keeps its stop and the reason is announced. While a check, a download or a restart runs, `Check now` and the title row's press are held the same way: each keeps its stop and focus, and a press does nothing |
| `Esc` | Closes the panel → focus returns to the control that opened it: the status bar's link, or the gear |

The dot beside the link, and the one on the nav's `Updates` row, are
decorative — the link's own `aria-label` and a visually-hidden line on the nav
row carry the words, because colour is never the only channel. A build with no
updater (`npm run dev`, the perf harness) hides `Check now` and the toggle
rather than disabling them, so the pane's scroll container is the only stop
inside it and one sentence says why (LC-256a, ADR 0014).

## The status bar (LC-257s)

| Key | Action |
|---|---|
| `Tab` | The `Update` link where one is waiting, then the **GitHub star control**. Both come after the header's controls, and the star is the last stop in the shell |
| `Enter` / `Space` on the star | Opens the repository in the default browser. Focus stays on the control: nothing in the window changed, so there is nowhere to send it |

**The star control has no visible label**, which is unusual enough here to be
worth stating: it draws GitHub's mark and, at or above the floor, a count. So
its `aria-label` is the whole offer — *Star LongClaw on GitHub* — and the only
warning that a press leaves the app, which a local-first app owes a reader. The
mark is `aria-hidden`; a decorative glyph that repeated the label would say it
twice. When the browser cannot be opened the toast says so and claims nothing
about why.

## The sidebar's project rows

| Key | Action |
|---|---|
| `⌘1`…`⌘9` | Switch to the nth row of **Local**, as § Global says |
| `⌥↑` / `⌥↓` on a row | Move it one place within **its own section** (LC-260j) |
| `Enter` on a row · on its `⋮` | Open that project · open the row's menu |

A row is moved inside the section it is focused in, and Starred is the same rows
pinned to the top rather than a second list — so a starred row steps past the
starred row above it and lands beside it in **Local**, which is where its number
comes from. Crossing the ninth place is a badge lost and another gained, and the
move is announced with the place it landed on and the chord that now reaches it:
the toast is a live region and the only thing that says either out loud. Focus
stays on the row that moved, so the next press moves the same project.

There is no drag handle and no menu row for this — the row itself is what a
pointer picks up, at 28px inside a 216px panel — so the two keys are advertised
in the row's own `aria-keyshortcuts` beside its `⌘n`. A refused write puts the
order back, because the numbers on the rows *are* the order.

## Focus-return table

| Layer closed | Focus lands on |
|---|---|
| Ticket panel | The card/row that opened it (survives re-render) |
| Menu | Its trigger (meta row) or the focused card (single-key path); `Pick a date…` opens the calendar at the context menu (LC-227) |
| Date picker | The date field it hangs off, or the ticket that opened the context menu (LC-227) |
| Palette | Whatever held focus before `⌘K` |
| Quick create (created) | The new ticket's card — or, with **Create more** ticked, the emptied title field, and focus never follows the card even when the write returns (LC-201) |
| Quick create (canceled) | Prior focus |
| Settings / waitlist / confirm / raw view | The opener (the side panel's gear since LC-239w, footer button, degraded card) |
| Folder picker (create flow) | The create form's name field |

## Not bound in v0 (deliberate)

- No chords beyond the `⌘` basics in § Global (D8: "no chords in v0").
- No `A` (assign) — D8 listed it, but v0 local mode has no assignee
  (ADR 0001); the binding is reserved for team mode.
- No drag-and-drop keyboard equivalent **for a ticket** — reordering within
  a column, and within a list group (LC-60), is post-v0 (LC-136 canceled);
  status moves *are* the keyboard path between columns and between groups
  (`S`), on both surfaces. So the pointer reaches no *status* the keyboard
  cannot; what it reaches that the keyboard does not is a ticket's place
  inside one, which is the thing v0 deliberately left unbound. The two
  lists that are *not* a board — the panel's checklist (LC-185) and the
  sidebar (LC-260j) — each bind `⌥↑`/`⌥↓` on the focused row.
- `New terminal` command exists but is disabled until Phase 2.

## Attachments and References (LC-206)

Settled in LC-206's prototype review (2026-10-15); built in its slices 4–7. The decisions
and copy are in `.longclaw/tickets/LC-206/ticket.md`.

- **Attach** is the seventh button of the formatting toolbar, after a hairline,
  inside the group's one roving tab stop (`←`/`→` reach it), in the description
  editor, the composer and the create panel. `Enter`/`Space` raise the picker.
- **⌘V** in the description, the composer or quick create attaches a copied
  file; with plain text on the clipboard it pastes text, as today.
- **References** heading is a toggle button (`aria-expanded`), its own Tab
  stop; **Add** after it is a menu button (_Attach a file…_, _Add a
  reference…_).
- Each References row is one Tab stop: its **⋮** menu button, which opens the
  row's menu with the app's menu keys. _Added in a comment_ is a second stop on
  rows that have it; it moves focus to that comment. _View all_ follows the
  fifth row.
- **⌘Z** after Remove restores the row, as for any ticket edit; the toast's
  Undo is the pointer path.
- The image **viewer** closes on `Esc` and returns focus to the image (or the
  row's ⋮) that opened it.

## Terminals, the rail and tabs (LC-291a)

Settled in LC-291a's prototype review (2026-12-03), and landing behind the
`terminals` flag slice by slice: what is built says so below. The decisions and copy are in
`.longclaw/tickets/LC-291a/ticket.md` (§ Keyboard, § Tabs, § Review decisions).
This section is appended so that no cited line above it moves.

- **The project rail** (1.1, built behind the flag) is one Tab stop with the
  `Projects` landmark's name, and with the flag on it is the window's first,
  ahead of the gear; the project rows and footer pair of rule 1 are gone. The
  stop is the active project's tile, and goes back to it whenever focus leaves
  the rail. `↑` / `↓` move between tiles, `Home`
  / `End` go to the ends, and the ends hold rather than wrap. `Return` or `Space`
  opens the project. `⌥↑` / `⌥↓` move the focused tile, as the sidebar's rows
  do (LC-260j), and focus stays on it. A tile has no menu, so `⇧F10` and the
  context-menu key do nothing there. The **+** tile (1.2) is the last stop:
  `Return` or `Space` opens its menu (_Create Project_, _Open Folder_) with the
  app's menu keys, and the menu hands focus back to the + when it closes. The
  create form's _Cancel_ puts focus on the + too.
- **The project column** (1.3, built behind the flag) follows the identity
  header as a landmark named for the project. Its tabs are rows: _Board_ first,
  then the Terminals section. Tab reaches Board, then the heading's +, then
  _New Terminal_ while the list is empty, or the terminal list as one stop.
  Return or Space on either create button starts a shell, as does ⌘T. The
  new terminal becomes current and its pane takes keyboard focus.
- **Inside a terminal pane every key goes to the shell** (3.5, built behind the
  flag) except ⌘K, ⌘T, ⌘W, ⌘D, ⇧⌘D, ⌘1–9, ⇧⌘[ / ⇧⌘], ⌃Tab / ⌃⇧Tab, ⌘Q, ⌥⌘Q,
  ⌘C / ⌘V / ⌘A, ⌘+ / ⌘− / ⌘0, ⌥⌘ + arrows, ⌘F (scrollback search) and ⌘L.
  Every ⌃+letter goes to the shell, so the Ctrl-as-⌘ rule is off there. `Esc`
  goes to the shell and never closes or clears app UI. ⌥+key is Alt+key or types a character, as Settings → Terminal says; Auto goes by the keyboard layout, and is
  Alt on U.S. and ABC (LC-309v). ⇧Return sends Esc+Return: a new line in an agent's prompt (LC-309v). ⌘← and ⌘→ go to the start and end of the line: ⌃A and ⌃E, or Home and End to a program that draws the whole screen or asked for application cursor keys. ⌘Delete sends ⌃U, which deletes back to the start; zsh's deletes the whole line (LC-309v). With ⇧ they are not line keys, and in the search field they edit its text. ⌘V with no text to paste types the path of the clipboard's image or of copied files, and never Return (LC-309v).
- **⌘F in a pane** opens the scrollback search over the pane's top right, its
  field focused; ⌘F again selects the query. Typing finds as it goes, `Return`
  and `⇧Return` step to the next and previous match, and its buttons are Tab
  stops. Nothing in it is the shell, so `Esc` in it closes the search and
  focus goes back to the shell.
- **⌘T** opens a terminal in the current project and selects it; so does the
  **+** on the Terminals heading (scene K, variant A), a Tab stop with an
  explicit `tabIndex`.
- **Tabs** (3.4, built behind the flag): Board, then the terminals, in order.
  ⌃Tab / ⌃⇧Tab and ⇧⌘] / ⇧⌘[ cycle them, wrapping; ⌘K lists a _Tabs_ group.
  Board cannot be closed, and each project remembers the tab it was on.
- **⌘D** splits the focused pane side by side, **⇧⌘D** stacked (5.1); the new
  pane takes focus, ⌥⌘ + arrows move between panes, and a divider drags (no key).
  The header's splits and Close are Tab stops (3.4); Close closes every pane (3.6).
- **⌘W** closes the focused pane, and the terminal with its last pane. With a
  process running it asks first (_Close_ / _Cancel_, focus on Cancel). On Board
  it does nothing. _Close Window_ has no shortcut.
- **⌘Q** quits without asking and leaves the terminals running; **⌥⌘Q**
  (_Quit and Stop All Terminals_) asks first, listing what will stop.
- **The terminal list** (3.3, built behind the flag) is one Tab stop, held by
  the open terminal's row (the first while Board is open) and handed back to it
  when focus leaves, as the rail's is. `↑` / `↓` move between rows, `Home` /
  `End` go to the ends, and the ends hold. `Space` or a click opens the
  terminal and its pane takes focus. `⌥↑` / `⌥↓` move the focused row, and
  focus stays on it; a drag does the same.
- **A terminal row** opens its menu on right-click, `⇧F10` or the context-menu
  key: Rename, Split Vertically, Split Horizontally, Open Ticket (ticket
  terminals), Restart Shell (exited terminals, 3.8), Close Terminal. `Return` in
  an ended shell's pane starts a new shell in its place (3.8). `Return` on a focused row,
  a double-click on the row or on the header name, or _Rename_ starts an inline
  rename: `Return` saves, `Esc` cancels (focus is in the sidebar, so `Esc` is
  the app's), emptying the field restores the automatic name, and focus returns
  to the row. Leaving the field saves, and focus stays where it went.
- **A pane's menu** opens on right-click: Copy, Paste, Select All and Clear
  Terminal (3.3), then the splits (5.1) and Close Pane (3.6). Clear
  Terminal is in ⌘K too, at the root, while a terminal is the open tab.
- **The ticket's Terminal button** opens one menu (_New Terminal_, a rule, the
  ticket's open terminals) with the app's menu keys; the card's menu and ⌘K
  follow the same shape. Choosing a terminal focuses its pane, with the ticket
  panel docked beside it where the window allows.
- **A dead shell in an unreachable project** (3.9) has one control in its banner,
  _Close Terminal_, or _Close Pane_ in a split (5.1); `Return` starts nothing and `⇧Tab` reaches it.
- **A docked ticket panel** (3.4) never closes on `Esc`: beside a terminal,
  `Esc` is the shell's and the panel's own fields'. **⌘L** closes it, from the
  panel or from the pane beside it, so ⌘L joins the keys a pane keeps. The
  panel's ✕ carries the chord. Neither ⌘L nor a tab switch acts while a
  dialog or a menu is up, the panel's portalled ones included (its attachment
  viewer, a confirm, the links menu): either would strand it over a tab
  nobody can see. A hidden panel draws no raw file view; docked, ⌘L closes
  the raw file view too, since it is the panel.
- **A stopped shell** (4.2), whose shell went with a crashed terminal host,
  keeps its screen and takes no keys. Its banner has _Restart Shell_ and _Show
  Log_, and `⇧Tab` from the pane reaches them, _Show Log_ first; _Restart
  Shell_ puts a new shell in its place and focus in its pane.
- **A stopped shell whose agent the host can resume** (6.3) has _Resume {agent}_ first in
  its banner, before _Restart Shell_ and _Show Log_; `⇧Tab` from the pane reaches it third,
  and it puts a new shell, with the agent resumed, in its place and focus in its pane.
- **A failed handover's notice** (7.1) sits under the project column, after its
  controls, and Tab reaches its _Restart Terminals_. It asks first (focus on
  Cancel; `Esc` cancels and focus goes back to the notice). The confirm takes
  the notice away, so once every terminal has started again focus lands on the
  column's terminal list, on the heading's + while there are none, or on Board
  where the project's folder is missing (12.3). A failed restart keeps the
  notice and focus on it.
