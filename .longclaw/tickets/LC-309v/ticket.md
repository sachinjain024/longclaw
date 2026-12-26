---
format: longclaw.ticket/v1
id: b0f2cab6-63f4-43d7-b442-7463ccb349a9
key: LC-309v
title: "Terminals: fix the default font, colours, cursor and keys"
status: done
priority: none
labels:
  - frontend
  - design
type: bug
created_at: 2026-12-24T11:48:15.487Z
updated_at: 2026-12-25T18:13:47.262Z
---

A LongClaw terminal is harder to read and type in than it should be with its defaults. Text is 12px at a 1.5 line height, so it is small and rows are far apart; the cursor does not blink; the palette needs a retune; and prompt icons depend on a Nerd Font the font list does not name. Two keys also get in the way of shells and agents: Shift+Enter reaches the program as a plain Return, and ⌥ always types the macOS character, so ⌥B and ⌥F cannot move by word.

This ticket fixes those defaults, adds settings for the font and for Option as Alt, and fills the gaps around them: dropped files and pasted images, clipboard access for programs, line-editing keys, clickable file paths, and typing speed.

## Where it lives

- `apps/desktop/src/TerminalView.tsx`: the xterm.js options. `terminalCursor.ts` beside it drives the cursor.
- `apps/desktop/src/tokens/`: the `terminal` palette, and the terminal's own type, `type-terminal-*`. `type-code-*` is for the rest of the app.
- `apps/desktop/src/terminalKeys.ts`: which keys the app keeps and which go to the shell.
- `apps/desktop/src/terminalSession.ts` and `apps/desktop/src-tauri/src/terminal/commands.rs`: input and output between the pane and the host.

## Decisions

- The terminal stays dark in every appearance, as spec story 97 of `docs/specs/LC-291a-terminals.md` says. There is no light palette.
- The same spec lists an "Option sends Esc+" setting as out of scope. Item 6 brings it in.

## Not in this ticket

Installing or choosing colour themes is LC-301h.

## Checklist

- [x] 1 Font and line height: the terminal has its own type tokens instead of the shared code ones: SF Mono where installed, then Menlo, at 14px, line height 1.0, weight 500 and bold 700. Box-drawing lines join and descenders are not clipped. Other code text in the app does not change size <!-- longclaw:item=ck_74efc60b -->
- [x] 2 Cursor: a blinking block in the focused pane and a steady outline in an unfocused one, in the colour of the text. No blinking under Reduce Motion, and a program that sets its own cursor shape still gets it. The host's snapshot leaves an unset cursor to the pane, so blinking survives a reattach <!-- longclaw:item=ck_3ee9fecf -->
- [x] 3 Colours: one dark palette, the same in every theme and appearance, on #282C34 with white text. Text clears 4.5:1 and the ANSI colours 3:1; black and bright black sit under that as declared and are lifted to 3:1 when drawn as text. The matrix checks the drawn colours and the lift <!-- longclaw:item=ck_c3e87508 -->
- [x] 4 Prompt icons: Powerline and Nerd Font symbols draw in a default install with no font to add. Bundle a symbols-only font as the fallback, check its licence and size, and load it before the pane opens so cells measure right. Check a Powerlevel10k or Starship prompt for missing glyphs, clipping and misaligned cells <!-- longclaw:item=ck_3585f767 -->
- [x] 5 Shift+Enter: adds a new line in Claude Code, Codex, Gemini CLI and Grok instead of submitting, with no setup by the user. Plain Return still submits, and an ended shell still restarts only on Return. Choose between sending Esc+Return and supporting the Kitty keyboard protocol, and record why; the protocol's state would also have to survive a reattach. Shift+Enter in plain zsh and bash must not print stray characters. Unit tests in terminalKeys <!-- longclaw:item=ck_7487b523 -->
- [x] 6 Option as Alt: a setting with Auto, On, Off, Left only and Right only, Auto by default. Auto reads the macOS keyboard layout natively, since WebKit cannot: ⌥ is Alt on a US layout, and types characters on a layout that needs it or one we do not recognise. It follows a layout change, applies to open terminals at once and is kept across restarts. As Alt, ⌥B, ⌥F, ⌥D and ⌥Delete work by word in zsh; ⌥⌘ arrows and ⌥⌘Q stay the app's in every mode. Copy follows the copy guidelines, and the control is reachable by keyboard <!-- longclaw:item=ck_dcb5f946 -->
- [x] 7 Font settings: choose the terminal's font family and size, with a reset to the default. A change applies to open terminals at once, refits them without losing the screen, and is kept across restarts. A font that is not installed falls back to the default, and prompt icons still draw with any choice. Settle how size combines with app zoom <!-- longclaw:item=ck_9f03e785 -->
- [x] 8 Dropped files and pasted images: dropping files on a pane inserts their full paths, escaped for the shell, without pressing Return, and never navigates the window. ⌘V with an image on the clipboard gets it to the agent, by a temporary file's path or the agent's own paste key; choose one and record why. Dragging tickets and terminals still works, so run probe:drag. WebKit hides a dropped file's path, so this needs native help <!-- longclaw:item=ck_ac769e1e -->
- [x] 9 Clipboard access for programs (OSC 52): a program in the terminal, such as vim, tmux or an SSH session, can copy text to the Mac clipboard. Write only: a request to read the clipboard is never answered. Cap the size, and never replay an old copy when a terminal is reattached. Tests cover the read refusal, the cap and the reattach <!-- longclaw:item=ck_293b34a2 -->
- [x] 10 Line-editing keys: ⌘← and ⌘→ go to the start and end of the line, and ⌘Delete deletes back to the start, in zsh, bash and the agents' prompts. Record what each key does today first. The app's own chords do not change; add the keys to the keyboard map and the unit tests <!-- longclaw:item=ck_9a3e46b1 -->
- [x] 11 Clickable file paths: ⌘-click on a path such as src/App.tsx:42 or an absolute path opens the file, at its line where the editor allows. Relative paths resolve from the shell's current folder, and only a file that exists becomes a link. Clicking never runs a file: open it in an editor or reveal it in Finder. Decide how the editor is chosen <!-- longclaw:item=ck_86b184f1 -->
- [x] 12 Typing speed: measure key-to-screen delay before changing anything, idle and under heavy output, with perf:terminal extended if it does not cover it. Keys are sent one at a time, each waiting for the last, and output crosses to the window as arrays of numbers. Batch input or send raw bytes only if the numbers call for it, keep the order of input, and quote before and after <!-- longclaw:item=ck_005e8b0a -->
- [x] 13 Verify together: npm run verify, matrix, a11y:audit, probe:terminal and perf:terminal, with the numbers quoted. By hand in a built app: an agent session, vim, a split, a restart with terminals open, both appearances and app zoom <!-- longclaw:item=ck_1785aaf7 -->
- [ ] 14.1 #228 Optional: the ESC[?1047l write is redundant in the app, since the host's snapshot already starts with ESC[?1049l; give the matrix's test card that prologue and drop the write, or correct its comment (TerminalView.tsx:224) <!-- longclaw:item=ck_a69229bd -->
- [x] 14.2 #228 Consider: xterm halves the contrast floor for faint text (SGR 2), so faint bright black is about 1.55:1 and faint red 1.93:1; judge it in step 13's agent session (TerminalView.tsx:176) <!-- longclaw:item=ck_45a25a57 -->
- [ ] 14.3 #235 Optional: one more TicketPanel test reads the checklist order before the second read is drawn, "drops a second press made while the first write is still out"; wait for the order instead (TicketPanel.test.tsx:711) <!-- longclaw:item=ck_bbeb6686 -->
- [ ] 14.4 #237 Optional: a file link still drops out beside a spinner whose text looks like a path, such as (1.2s) or [3/40], and a ⌘-click then does nothing; keep answers per path, not per set of paths on the row (terminalPaths.ts:329 and :308) <!-- longclaw:item=ck_197006ad -->

## Activity

<!-- longclaw:event
id: evt_953f86f2
kind: create
occurred_at: 2026-12-24T11:48:15.487Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_42a2df55
kind: update
occurred_at: 2026-12-24T11:58:02.992Z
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
id: evt_adb0f586
kind: update
occurred_at: 2026-12-24T11:58:03.014Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3ee9fecf.text
    from: "2 Cursor: a blinking block in the focused pane and a steady outline in an unfocused one, in a colour that shows on both palettes. No blinking under Reduce Motion, and a program that sets its own cursor shape still gets it"
    to: "2 Cursor: a blinking block in the focused pane and a steady outline in an unfocused one, in a colour that stands out on the terminal background. No blinking under Reduce Motion, and a program that sets its own cursor shape still gets it"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_78402752
kind: update
occurred_at: 2026-12-24T11:58:03.036Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c3e87508.text
    from: "3 Colours: retune the dark palette and add a light one that follows the app's appearance, switching live in an open terminal without losing its screen or scrollback. All 16 ANSI colours, the text, the cursor and the selection are readable on their background, with contrast measured. Update spec story 97 and the matrix assertion"
    to: "3 Colours: retune the one dark palette, which stays the same in every theme and appearance. All 16 ANSI colours, the text, the cursor and the selection are readable on the background, with contrast measured, except black, which programs use as a background. Check an agent session, a coloured diff and ls output"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_97335337
kind: update
occurred_at: 2026-12-24T11:58:03.054Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dcb5f946.text
    from: "6 Option as Alt: a setting for whether ⌥ types macOS characters or acts as Alt, applied to open terminals at once and kept across restarts. With it on, ⌥B, ⌥F, ⌥D and ⌥Delete work by word in zsh; with it off, ⌥ types as it does today. ⌥⌘ arrows and ⌥⌘Q stay the app's either way. Decide the default and whether left and right ⌥ can differ. Copy follows the copy guidelines, and the control is reachable by keyboard"
    to: "6 Option as Alt: a setting with Auto, On, Off, Left only and Right only, Auto by default. Auto reads the macOS keyboard layout natively, since WebKit cannot: ⌥ is Alt on a US layout, and types characters on a layout that needs it or one we do not recognise. It follows a layout change, applies to open terminals at once and is kept across restarts. As Alt, ⌥B, ⌥F, ⌥D and ⌥Delete work by word in zsh; ⌥⌘ arrows and ⌥⌘Q stay the app's in every mode. Copy follows the copy guidelines, and the control is reachable by keyboard"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e706fd03
kind: update
occurred_at: 2026-12-24T11:58:03.074Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1785aaf7.text
    from: "7 Verify together: npm run verify, matrix, a11y:audit, probe:terminal and perf:terminal, with the numbers quoted. By hand in a built app: an agent session, vim, a split, a restart with terminals open, both appearances and app zoom"
    to: "13 Verify together: npm run verify, matrix, a11y:audit, probe:terminal and perf:terminal, with the numbers quoted. By hand in a built app: an agent session, vim, a split, a restart with terminals open, both appearances and app zoom"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_28b96fac
kind: update
occurred_at: 2026-12-24T11:58:03.092Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9f03e785.added
    to: "7 Font settings: choose the terminal's font family and size, with a reset to the default. A change applies to open terminals at once, refits them without losing the screen, and is kept across restarts. A font that is not installed falls back to the default, and prompt icons still draw with any choice. Settle how size combines with app zoom"
  - field: checklist.ck_ac769e1e.added
    to: "8 Dropped files and pasted images: dropping files on a pane inserts their full paths, escaped for the shell, without pressing Return, and never navigates the window. ⌘V with an image on the clipboard gets it to the agent, by a temporary file's path or the agent's own paste key; choose one and record why. Dragging tickets and terminals still works, so run probe:drag. WebKit hides a dropped file's path, so this needs native help"
  - field: checklist.ck_293b34a2.added
    to: "9 Clipboard access for programs (OSC 52): a program in the terminal, such as vim, tmux or an SSH session, can copy text to the Mac clipboard. Write only: a request to read the clipboard is never answered. Cap the size, and never replay an old copy when a terminal is reattached. Tests cover the read refusal, the cap and the reattach"
  - field: checklist.ck_9a3e46b1.added
    to: "10 Line-editing keys: ⌘← and ⌘→ go to the start and end of the line, and ⌘Delete deletes back to the start, in zsh, bash and the agents' prompts. Record what each key does today first. The app's own chords do not change; add the keys to the keyboard map and the unit tests"
  - field: checklist.ck_86b184f1.added
    to: "11 Clickable file paths: ⌘-click on a path such as src/App.tsx:42 or an absolute path opens the file, at its line where the editor allows. Relative paths resolve from the shell's current folder, and only a file that exists becomes a link. Clicking never runs a file: open it in an editor or reveal it in Finder. Decide how the editor is chosen"
  - field: checklist.ck_005e8b0a.added
    to: "12 Typing speed: measure key-to-screen delay before changing anything, idle and under heavy output, with perf:terminal extended if it does not cover it. Keys are sent one at a time, each waiting for the last, and output crosses to the window as arrays of numbers. Batch input or send raw bytes only if the numbers call for it, keep the order of input, and quote before and after"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8d09cbde
kind: update
occurred_at: 2026-12-24T11:58:03.141Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1785aaf7.moved
    from: "7"
    to: "13"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_cbfb169c
kind: update
occurred_at: 2026-12-24T12:05:43.749Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_74efc60b.text
    from: "1 Font and line height: give the terminal its own type tokens instead of the shared code ones. Start from 14px at a line height of 1.2, and set the normal and bold weights on purpose. Compare 1.0, 1.1 and 1.2 in WebKit with an agent's boxes and a prompt on screen, and keep the one where box-drawing lines join and descenders are not clipped. Other code text in the app does not change size"
    to: "1 Font and line height: the terminal has its own type tokens instead of the shared code ones: SF Mono where installed, then Menlo, at 14px, line height 1.0, weight 500 and bold 700. Box-drawing lines join and descenders are not clipped. Other code text in the app does not change size"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_434f04b9
kind: update
occurred_at: 2026-12-24T12:05:43.772Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3ee9fecf.text
    from: "2 Cursor: a blinking block in the focused pane and a steady outline in an unfocused one, in a colour that stands out on the terminal background. No blinking under Reduce Motion, and a program that sets its own cursor shape still gets it"
    to: "2 Cursor: a blinking block in the focused pane and a steady outline in an unfocused one, in the colour of the text. No blinking under Reduce Motion, and a program that sets its own cursor shape still gets it. The host's snapshot leaves an unset cursor to the pane, so blinking survives a reattach"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ca5ccc4c
kind: update
occurred_at: 2026-12-24T12:05:43.797Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c3e87508.text
    from: "3 Colours: retune the one dark palette, which stays the same in every theme and appearance. All 16 ANSI colours, the text, the cursor and the selection are readable on the background, with contrast measured, except black, which programs use as a background. Check an agent session, a coloured diff and ls output"
    to: "3 Colours: one dark palette, the same in every theme and appearance, on #282C34 with white text. Text clears 4.5:1 and the ANSI colours 3:1; black and bright black sit under that as declared and are lifted to 3:1 when drawn as text. The matrix checks the drawn colours and the lift"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6252d999
kind: update
occurred_at: 2026-12-24T12:12:05.962Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
  - field: checklist.ck_74efc60b.checked
    from: "false"
    to: "true"
  - field: checklist.ck_3ee9fecf.checked
    from: "false"
    to: "true"
  - field: checklist.ck_c3e87508.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Items 1 to 3 are built. verify passes in full, matrix is clean on all 8 axes and fails when the contrast lift is removed, probe:terminal passes 7 of 7. perf:terminal is within every budget (keydown to echo p95 37 ms, shown pane 392 ms, 18.9 MB/s) but called itself not comparable, because the Mac was drawing at 30 Hz; run it again at 60 Hz. Not yet seen in a built app. A shell already open when the app updates keeps a steady cursor until a program resets it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3d2db4bf
kind: comment
occurred_at: 2026-12-24T12:36:26.337Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Review of #228 by Codex: unfocused split panes are no longer dimmed, so dim text keeps its 3:1 contrast there, and the focused pane has a 2px outline in the terminal's own ink. The matrix checks an unfocused split. The accessibility report lists the ANSI colours apart, at the 3:1 they are held to.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2da85d3c
kind: comment
occurred_at: 2026-12-24T12:44:53.021Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Independent review of #228: a curses program such as vim turned the pane's own blinking off as it exited. Mode 12 now changes only a cursor a program has set, in the pane and in the host's snapshot.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6ca44b42
kind: comment
occurred_at: 2026-12-24T13:02:41.156Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Second independent review of #228: a pane that had never had focus, such as the others in a restored split, showed no cursor. It now shows the outline from the start, and the matrix checks it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c40862ea
kind: update
occurred_at: 2026-12-24T13:13:42.774Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a69229bd.added
    to: "14.1 #228 Optional: the ESC[?1047l write is redundant in the app, since the host's snapshot already starts with ESC[?1049l; give the matrix's test card that prologue and drop the write, or correct its comment (TerminalView.tsx:224)"
  - field: checklist.ck_45a25a57.added
    to: "14.2 #228 Consider: xterm halves the contrast floor for faint text (SGR 2), so faint bright black is about 1.55:1 and faint red 1.93:1; judge it in step 13's agent session (TerminalView.tsx:176)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8388ab4b
kind: update
occurred_at: 2026-12-24T13:26:18.101Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3585f767.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Item 4 is built. The terminal's font list ends with a bundled Symbols Nerd Font Mono 3.5.1, a 1.4 MB file in the app, whose licences ship with it. It is asked only for icon code points, so ordinary text, box drawing and the size of a cell do not change. xterm still draws Powerline's own arrows and branch itself. A pane waits up to 500 ms for the font; if it fails or is late the pane opens anyway, and a late font is drawn when it comes. Icons keep their full width, about 1.75 cells, and use the space a prompt puts after them, rather than being shrunk to one cell of 8 px. The matrix checks 283 symbols from the documented Powerlevel10k and Starship lists; neither theme is installed here, so no real prompt was run. LC-310t files two flaky tests seen on #228.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8108c1cf
kind: update
occurred_at: 2026-12-24T14:16:26.493Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7487b523.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Item 5 is built. ⇧Return in a pane sends Esc+Return, the bytes ⌥Return already sends. It is chosen over the Kitty keyboard protocol because the agents take it with nothing to negotiate, no state has to survive a reattach, and a shell that never asked for the protocol prints stray characters for its sequence (3;2u in zsh and bash).

Checked in a real pty: zsh in emacs mode adds a line; macOS bash 3.2 in emacs mode rings the bell and leaves the line as it was; both in vi mode submit, as they do today. None prints stray characters. Codex 0.180.0 adds a line. Claude Code and Grok were not run past their folder trust question, and Gemini CLI is not installed; their documentation or source takes Alt+Enter as a new line.

⇧Return with ⌘ or ⌃ still sends a plain Return. An input method that is composing keeps the key, and an ended shell restarts only on plain Return. One cost: in vim insert mode ⇧Return used to add a line and now leaves insert mode, as Esc and then Return would. The Kitty protocol would avoid that only for programs that ask for it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e43bd9b9
kind: comment
occurred_at: 2026-12-24T14:34:11.982Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Review of #230: ⇧Return has a second cost beside vim. A program that uses GNU readline with its default keys reads Esc+Return as a switch to vi editing, and stays in it for the session; Homebrew's Python 3.8 does. Nothing is submitted. bash is not affected, and a program built on libedit, such as the system Python, only rings the bell. All of them took a plain Return before. The choice stands, since ⌥Return already sends the same bytes.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0d7481c8
kind: update
occurred_at: 2026-12-24T15:04:43.840Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dcb5f946.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Built: Settings → Terminal → Option (⌥) as Alt, with Auto, On, Off, Left only and Right only. Kept in the device preferences; an unknown stored value is Auto. It is read at each press, so open terminals follow at once.

Auto: Rust reads the input source with Text Input Sources, in the Carbon framework the window layer already links, and follows macOS's own notification. Alt on com.apple.keylayout.US and .ABC only; characters for any other source, an input method, or a failed read.

Decided:
- With both ⌥ held, Left only and Right only type characters.
- As Alt, a letter goes by the layout's own key where WebKit gives it, so ⌥ with the key marked B is Alt+B on Dvorak; dead keys, digits and punctuation go by their place on a US keyboard.
- An input method's composition is left alone: only a composition the ⌥ press itself began is undone.

A dead key as Alt needed more than preventing the key: macOS kept the accent and joined it to the next letter (⌥E then a sent á). Emptying xterm's textarea ends the composition and clears it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bc3549db
kind: update
occurred_at: 2026-12-25T03:18:06.019Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9f03e785.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Built: Settings → Terminal → Font and Font size, with Reset font and size. Kept in the device preferences; a bad stored value is the default.

Decided:
- The font is a name typed into a field, not a list. WebKit cannot list installed fonts, so a list would need native code or would leave out most fonts. The name is quoted and escaped, and goes before the default list, so prompt icons still draw.
- A font that is not installed, or not monospaced, leaves the default in use, and the pane says so by name. WebKit cannot be asked whether a font exists, so its text is measured over two different fallbacks.
- Size is a whole number from 8 to 32 px, in steps of one.
- App zoom multiplies the size and never changes the setting: 14 px at 150% draws as 21, and ⌘0 goes back to the size as set. In a real WKWebView, each zoom step up, down and back refitted the pane once, at 20 px and at the default.
- Open terminals take a change 150 ms after the last one, so stepping through sizes resizes a program once, and a change taken back does not resize it. A hidden terminal is resized as it is shown.

macOS keeps its own SF Mono from web views, so on a Mac without it installed the default is Menlo, and the field says so.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a83f0e4c
kind: comment
occurred_at: 2026-12-25T03:39:38.950Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Review of #232: a click on −, + or the reset was lost when it also committed the typed font name, because a note then moved the button. The field's notes now take turns in room kept for the tallest, so nothing below them moves, and the matrix presses the controls with a real mouse. The note no longer repeats the name, which the field above it shows. Invisible characters are dropped from a pasted name, and a paste of nothing else leaves the saved font.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3af1ac55
kind: comment
occurred_at: 2026-12-25T03:59:46.830Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Second review of #232: the size control's + was cut off in a window under about 890 px. The control keeps its width and the reset moves to a second line, and the matrix now checks every control in the pane is whole at 760, 980 and 1440 px. The Font field is described to a screen reader by the note that shows.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e97f36a0
kind: update
occurred_at: 2026-12-25T04:35:53.442Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ac769e1e.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Built: files dropped on a pane, and an image pasted into one, arrive as paths at the cursor, escaped for the shell, with a space after each and never Return.

Decided:
- A drop's paths are noted in Rust as macOS hands the drop to the webview, and given once, for that drop, when a pane asks. `dragDropEnabled` stays off, since on it takes the board's drags. The drag pasteboard is not read on request: between drops it holds whatever was last dragged anywhere on the Mac.
- ⌘V gives an image as the path of a file, not by pressing the agent's own ⌃V. A path works in every agent and in a plain shell, where ⌃V means something else, and needs no guess about what is in front.
- The file is a PNG in the user's cache folder, `pasted-images`, readable by them alone. It is kept for a week, so a resumed session can still read it, or less if the images come to 1 GB together.
- Text wins: a clipboard with any text pastes as before. Files copied in Finder, which pasted nothing, now paste their paths.
- Names are escaped with backslashes, which the agents' prompts undo too. A name with a control character is written `$'…'` with that character spelled out, so no newline is ever sent. Checked in a real zsh and bash on a PTY.
- A drop takes up to 100 files, and an image up to 50 MB.

A file dropped on the board or the sidebar used to replace the app with that file. Drops of files and links that nothing takes are now refused across the window.

LC-311d files a fault found during step 7: Settings is wider than its window at 200% zoom.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_87d5bc1d
kind: comment
occurred_at: 2026-12-25T05:05:30.258Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Review of #233: an image copied with its own web address now pastes as an image. The address gives way only when it matches the clipboard's URL, or the lone image in its HTML; any other text still wins. A drop or copy with a file whose name cannot be read adds none of them and says so, rather than leaving one out. If the webview's drops cannot be followed, that is logged and the message says to copy the file in Finder and paste it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3e4104fe
kind: update
occurred_at: 2026-12-25T05:55:21.169Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_293b34a2.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Built: a program in a terminal copies text to the Mac clipboard with OSC 52, over SSH too. Nothing answers a read, and nothing tells a program it could.

Decided:
- The pane acts on a copy and nothing else does. The host's model now ignores the sequence, so an app update works with an older host and the reverse.
- Only a pane on screen copies, whether or not the app is in front, so yanking in vim and pressing ⌘Tab works. A program in a hidden tab, or in a terminal no pane shows, copies nothing: nobody is looking at it.
- An old copy is never made again. None is taken from a snapshot, nor from output more than 5 seconds old: WebKit pauses a window that is out of sight and draws its output when it is next shown. A program's title could also carry a hidden copy into a snapshot, so the host leaves control characters out of it.
- Up to 1.4 million base64 characters, about 1 MB of text, in strict base64 and UTF-8. Text with the end-of-paste marker is refused, since pasting it back would run what follows.
- Selections c, s and none named count, which is what vim and tmux send. p and the rest are not the clipboard. An empty copy, which clears it elsewhere, does nothing.
- The clipboard is written at most four times a second, always ending with the latest copy.
- Rust writes it, since WebKit lets the page do so only during a click or a key press. Nothing is said on screen.

Setup, tried here on a private socket and config: tmux 3.7b copies with its defaults; a program inside tmux also needs `set -g set-clipboard on`. The Mac's own vim 9.1 already uses the clipboard on this Mac; over SSH it needs a TextYankPost autocmd that sends OSC 52, or the osc52 package of a newer vim. Neovim 0.10 and later has `vim.g.clipboard = "osc52"`, not run here; its paste side gets no answer.

LC-313c files a fault found on the way: any pasted text with the end-of-paste marker breaks out of a paste.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c696b650
kind: comment
occurred_at: 2026-12-25T06:07:16.060Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Review of #234: "on screen" in item 9 means the pane is one its window is showing, in the open tab. The window itself is not checked, so a minimised or covered window, or one on another Space, can copy while WebKit keeps running the page. That is kept on purpose: a copy followed at once by ⌘Tab must still land. The spec now says so. LC-313c was reproduced in zsh on a pty. A new ticket files a fault already on main: the host keeps the whole of an OSC sequence that never ends.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f2839767
kind: comment
occurred_at: 2026-12-25T08:38:08.953Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

The new ticket that the review of #234 speaks of, for an OSC sequence that never ends, is LC-314w.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2d322008
kind: update
occurred_at: 2026-12-25T08:38:08.977Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_9a3e46b1.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Built: ⌘← and ⌘→ go to the start and end of the line, and ⌘Delete deletes back to its start. ⌘ alone, one sequence for each press.

Before: ⌘←, ⌘→ and both with ⇧ sent nothing. ⌘Delete, with or without ⇧, deleted one character, as Delete does. None of them is an app chord inside a pane. In the search field they edit its text, and still do.

Decided:
- At a prompt they send ⌃A, ⌃E and ⌃U. A plain zsh does not know Home and End, so those did nothing there, and in its vi mode they left insert mode.
- A program that draws the whole screen gets Home and End for the arrows: in vim ⌃A adds one to a number in the file, and a tmux whose prefix is ⌃A swallows the next key. A program that asked for application cursor keys gets them too, in that form. Oh My Zsh asks for them.
- ⌘Delete is ⌃U everywhere.
- With ⇧ they do what they did before, since a shell has no selection to extend. An input method that is composing keeps the key, and an ended pane sends nothing.

Limits:
- zsh in its default emacs mode deletes the whole line on ⌘Delete, wherever the cursor is; ⌃Y brings it back. Esc, -, ⌃K does delete back to the start in zsh and bash, but in vi mode it leaves insert mode and walks the history, and an agent would delete to the end instead.
- zsh and bash in vi mode, where nothing asked for application cursor keys, type a visible ^A or ^E on ⌘← and ⌘→. bash knows Home and End there, but zsh does not, and the pane cannot tell which mode a shell is in. ⌘Delete works, in zsh back to where inserting began.
- In tmux, a zsh started with no key bindings for Home types a ~ for ⌘← and ⌘→. macOS has them in /etc/zshrc.
- In less, ⌘← and ⌘→ go to the top and the bottom.

Tried on a pty: zsh and bash 3.2, in emacs and vi mode, with the cursor mid-line and on the second line of a command; Oh My Zsh in both modes; vim, less, tmux 3.7b, and the prompt of Codex 0.180.0, where all three are right. Claude Code and Grok document ⌃A, ⌃E and ⌃U, and Gemini CLI has them in its source; none of the three was run.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3ee67895
kind: comment
occurred_at: 2026-12-25T08:59:07.607Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Review of #235, on the words of item 10; no key changes what it sends.

- One more limit: ⌘Delete sends ⌃U, which means something else in some full-screen programs. nano pastes the last cut text, and vim in normal mode and less scroll up half a page. It deleted one character in all of them before.
- A correction: a plain zsh on macOS does know Home in its application form, Esc O H, which /etc/zshrc binds. It is Esc [ H that does nothing there. ⌃A is still the choice, because in vi mode Esc O H opens a new line and types an H.
- So a zsh in vi mode that asks for application cursor keys but binds no Home gets that new line and H from ⌘←. The Home key does the same.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ed1b5667
kind: update
occurred_at: 2026-12-25T10:20:33.403Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_86b184f1.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Item 11 is built. ⌘-click on a path in a pane opens the file in a code editor, at its line, or shows it in Finder. The pane finds text that could be a path as the pointer rests on its line; Rust says which are there, and opens them.

Decided:
- The editor is the app macOS opens that file with, if it is VS Code, Cursor, Zed, Windsurf or VSCodium, and otherwise the first of those installed, in that order. So with several installed, Finder's Get Info chooses, and there is no setting. Sublime Text is left out: it has no address for a line.
- A folder, an app or a .code-workspace file goes to Finder, since an editor could run what a folder holds. A script opens as text. The editor is started by bundle id, and no shell is involved.
- The line travels in the editor's own address, strictly encoded. VS Code and Cursor ask before opening one, until told not to. A path with a colon in it opens without its line.
- Hovering reaches no server: a path is followed one step at a time and given up before a network or automounted volume, or a cloud folder not downloaded. So a project on a network volume has no file links.
- Relative paths are read from the folder of the program in front, as the host already reports it; its protocol is unchanged. While ssh, mosh, docker and the like are in front there are no file links.
- A file:// hyperlink (OSC 8) stays plain text; if its text is a path, that is a link by the same rules.
- The page learns only whether a path is there, and needs an open terminal to ask.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_905941a4
kind: update
occurred_at: 2026-12-25T10:20:33.427Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_bbeb6686.added
    to: "14.3 #235 Optional: one more TicketPanel test reads the checklist order before the second read is drawn, \"drops a second press made while the first write is still out\"; wait for the order instead (TicketPanel.test.tsx:711)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2d255855
kind: comment
occurred_at: 2026-12-25T10:49:44.680Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Review of #237, first round:
- A path never holds up a web link beside it: text not looked up yet gets a link that shows and does nothing, and the pane is drawn again when the disk has answered. This also gives a link to a pointer that stopped before the answer came.
- A link opens only what its row says when it is clicked.
- Whether a step would leave this Mac is told by the folder a volume is mounted in and that folder's own list of names, not by comparing spellings, since macOS takes ſhare for share and straße for strasse.
- A lookup is given one second, one at a time.
- Windsurf is no longer in the editor list. It is now Devin Desktop, and its own pages do not say how a link opens a file at a line. The list is VS Code, Cursor, Zed and VSCodium.

LC-324k and LC-325q were filed: a watcher test that failed once in CI, and OSC 8 links ignoring ⌘.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a9e8cb47
kind: update
occurred_at: 2026-12-25T12:18:23.002Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_197006ad.added
    to: "14.4 #237 Optional: a file link still drops out beside a spinner whose text looks like a path, such as (1.2s) or [3/40], and a ⌘-click then does nothing; keep answers per path, not per set of paths on the row (terminalPaths.ts:329 and :308)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2885e82d
kind: update
occurred_at: 2026-12-25T12:18:35.554Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_005e8b0a.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Item 12 is built. Input is not batched; output is joined and sent as raw bytes.

Measured first in a throwaway Tauri window with the real pane, session, IPC and host, on an M1 Pro in Low Power Mode, which draws at 30 Hz. What would call for a change was set before: keys waiting over 16.7 ms behind each other (p95), output under 10 MB/s to the screen, or a key over 33 ms to where xterm has parsed its echo.

- Input stays as it is. Idle, on key repeat, at 100 keys a second and beside 1 MB/s of output, a key waits 1 ms at most (p95) behind the last, and its echo is parsed within 9 ms (p95). The drawn frame adds up to 33 ms at 30 Hz. A 1 MB paste reaches the shell in about 120 ms.
- Output did need it. 30 MB took 5.5 s to draw (5.5 MB/s), because it crossed as about 48,000 messages. Output within 4 ms of the last message is now sent with it, as bytes: 2.1 s (14 MB/s), about 200 messages. The first output after a rest, such as an echoed key, still goes at once.
- Raw bytes alone changed nothing, and joined arrays of numbers held keys up for a second, so it takes both.
- An echo in a pane that is also printing can wait up to 4 ms more: 6 to 8 ms parsed (p95), from 3 to 4.

Also fixed, because faster output would have reached it sooner: xterm drops output once it is 50 MB behind, and the error stopped the pane for good. After 4 seconds of `yes` the pane never drew again. The pane now holds the rest and gives it as xterm catches up.

Not fixed: a key typed in a pane that is flooded still shows about 1.3 s late, and the pane draws on after ⌃C. That needs the host to slow the program down, filed as LC-326n.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4e5c7d6d
kind: comment
occurred_at: 2026-12-25T13:06:17.320Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Review of #238. The numbers in the item 12 comment were taken at 30 Hz, in Low Power Mode, and have not been taken again at 60 Hz. At 60 Hz the reviewer ran perf:terminal on the first version and it failed one new row, typing beside output in another pane. The keys were not queueing: the page had 20 panes, WebKit keeps 16 on WebGL, and a pane that lost its own redraws every row as it scrolls. The cost was there before item 12 and is filed as LC-327h. The harness now types on 16 panes, fails if one of them lost WebGL, and says whether late keys queued or the page was busy. A run at 60 Hz with that change is still to do.

Two more fixes: output is drawn when Tauri falls back to sending it as an array of numbers, and a pane that lets go drops the output it held.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_56a1fa78
kind: comment
occurred_at: 2026-12-25T14:33:26.320Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Item 12 at 60 Hz, on AC power with Low Power Mode off, on an M1 Pro. These replace the 30 Hz numbers in the two comments above.

perf:terminal exits 0. Key to echo, painted and parsed (p95): 7 and 4 ms one at a time, 16 and 1 ms at 100 keys a second, 21 and 7 ms beside 1 MB/s in the same pane, 17 and 2 ms beside 1 MB/s in another. Keys are sent within 3 ms. Two earlier runs failed and were discarded: the Mac slept inside one, and had woken moments before the other, with a load average over 100 by its end.

In the real window, before and after interleaved: 30 MB is drawn in 1.2 s, from 3.8 to 4.1 s (24 MB/s, from under 8). A key waits 1 ms at most behind the last (p95), before and after. An echo in a pane that is also printing is parsed within 6 to 7 ms (p95), from 3 to 4. A key typed in a flooded pane shows after 0.6 s, from 0.7 to 0.9 s, still over the 100 ms aimed for: LC-326n.

The decisions stand: at 60 Hz too, the old output was under the 10 MB/s that called for a change, and input was not.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_680b7054
kind: comment
occurred_at: 2026-12-25T14:49:25.491Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Second review of #238: perf:terminal now takes "painted" after the frame is drawn, as it did before item 12, not as the frame begins. The 50 ms budget is unchanged. Again at 60 Hz on AC power it exits 0, painted and parsed (p95): 7 and 4 ms one at a time, 17 and 1 ms at 100 keys a second, 20 and 8 ms beside 1 MB/s in the same pane, 18 and 2 ms beside 1 MB/s in another. These replace the perf:terminal numbers in the comment above; the real-window numbers there stand.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a93786d9
kind: comment
occurred_at: 2026-12-25T15:25:58.496Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Item 13, on main at 03ee177, with items 1 to 12 merged. It stays unchecked: part of the by-hand half needs a person. Nothing here showed a defect in this ticket's work.

**Checks.** M1 Pro, AC power, Low Power Mode off.

- npm run verify: exit 0. 2265 frontend tests in 90 files, 845 Rust tests with the native watcher among them.
- npm run a11y:audit: exit 0, 22 of 22 rows pass. With --self-test: exit 0, every row went red against its break.
- npm run probe:terminal: exit 0, 7 of 7, the pinned baseline host included.
- npm run matrix: exit 0, 8 axes × 12 states and the terminal palette clean.
- npm run probe:drag: exit 1, 79 of 82. The three are the sidebar cases LC-312m records on main.
- npm run build:app: exit 0. App and disk image built, signed ad hoc, and the signature verifies. Not notarised: there are no Apple credentials here.
- npm run perf:terminal: exit 0, every row in budget, load average 5.0 at the start.

perf:terminal, in ms:

| host | p50 | p95 | max |
| --- | --- | --- | --- |
| reattach: all 20 snapshots | 34.2 | 74.49 | 74.49 |
| reattach: each snapshot | 29.37 | 57.21 | 74.49 |
| input command, sent to answered | 0.06 | 0.13 | 5.38 |
| echo, one at a time | 0.52 | 3.46 | 17.74 |
| echo, 100 keys/s | 3.46 | 6.39 | 17.1 |
| wait behind the key before, 100 keys/s | 0 | 0 | 6.9 |
| echo, beside 1 MB/s | 1.53 | 6.76 | 14.6 |
| echo, another terminal flat out | 0.1 | 0.13 | 0.2 |

Throughput 53.21 MB/s (27.6 MB in 0.52 s). Snapshot 783,077 bytes.

| webview | p50 | p95 | max |
| --- | --- | --- | --- |
| reattach: each of 20 panes drew | 701 | 1035 | 1069 |
| one at a time: painted | 6 | 12 | 24 |
| one at a time: parsed | 2 | 5 | 11 |
| one at a time: sent | 1 | 3 | 9 |
| 100 keys/s: painted | 10 | 16 | 18 |
| 100 keys/s: parsed | 1 | 1 | 2 |
| 100 keys/s: sent | 0 | 1 | 1 |
| beside 1 MB/s: painted | 12 | 17 | 20 |
| beside 1 MB/s: parsed | 1 | 8 | 9 |
| beside 1 MB/s: sent | 0 | 2 | 5 |
| 1 MB/s in another pane: painted | 9 | 17 | 19 |
| 1 MB/s in another pane: parsed | 1 | 3 | 4 |
| 1 MB/s in another pane: sent | 0 | 1 | 2 |

Shown pane painted in 336 ms, all 20 in 1069 ms. A 1 MB paste is sent in 84 ms, and the key behind it echoes after 85 ms. Throughput 62.85 MB/s (25.01 MB in 0.4 s).

**In a real window.** The bundle itself was not opened. The host's launchd labels and its folder are fixed in the code (agent.rs), so any copy would share the host, and the shells, of a LongClaw already running. A release build of the same code was opened instead, changed only to have its own identifier, home folder, host labels and host folder, and a driver. Keys were sent by script, not from a keyboard, and the window never had focus. Seen in it:

- vim: opens with colours, takes text and writes the file, and is redrawn at each new size.
- A split with ⌘D: two panes with their own shells, sized right.
- App zoom, two steps in, two steps out and back to actual size, sent as the View menu sends it: the panes refit (47, 89 and 68 columns), and the text stays sharp.
- Dark and Light: the app changes and the terminal stays dark.
- Quit and reopen with vim and a running counter in the split: both processes lived on, the split and both screens came back, and the counter had missed nothing.

**Found.** The app's own fonts, Geist among them, are refused by its content security policy, so the interface is drawn in the system font. It is older than this ticket, and filed as LC-328y. The terminal's icon font is not affected.

**Item 14.2, faint text.** Contrast on the terminal's background, by xterm's own code on the current palette, normal then faint:

| colour | normal | faint |
| --- | --- | --- |
| default text | 14.00 | 4.73 |
| black | 3.39 | 1.29 |
| red | 3.77 | 1.93 |
| green | 6.96 | 2.89 |
| yellow | 8.69 | 3.32 |
| blue | 5.23 | 2.40 |
| magenta | 5.23 | 2.40 |
| cyan | 6.75 | 2.82 |
| white | 8.30 | 3.24 |
| bright black | 3.08 | 1.55 |
| bright red | 3.36 | 1.77 |
| bright green | 7.74 | 3.07 |
| bright yellow | 8.32 | 3.23 |
| bright blue | 5.53 | 2.48 |
| bright magenta | 5.83 | 2.57 |
| bright cyan | 6.58 | 2.76 |
| bright white | 11.64 | 4.10 |

Recommendation: leave it as it is, unless an agent session shows something you need and cannot read. Plain faint text, the common case, clears 4.5:1. Faint grey does not read well, and the contrast floor cannot fix it: xterm lifts the colour first and then draws it at half strength, so a floor of 6 still gives 1.76:1. A fix would be a lighter bright black, which also makes ordinary grey text brighter.

**Still to check by hand**

- An agent session: typing, Shift+Enter, its colours, and whether its faint text is readable (14.2). None was started here.
- vim, a split, zoom and a restart in the built app itself, with a real keyboard. The restart is ⌘Q and reopen.
- The cursor's blink and focus with the window in front.
- Appearance on System, as macOS changes between light and dark.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9003af9c
kind: comment
occurred_at: 2026-12-25T15:32:03.889Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Correction to the item 13 comment above, in its part on item 14.2, faint text. Two things there are wrong:

- "The contrast floor cannot fix it … a floor of 6 still gives 1.76:1." It can. xterm holds faint text to half the floor, and a colour that has to be lifted to reach that is drawn at full strength. Only a colour that needs no lift is drawn at half strength (TextureAtlas.ts:317-355 in the WebGL add-on; the DOM renderer does the same).
- Faint black is 1.50:1 today, not 1.29:1.

The other figures in that table hold. All were read again from pixels, drawn by the installed xterm 6.0.0 and its WebGL add-on in WebKit. These are the colours a higher floor changes, normal / faint; the floor today is 3:

| colour | floor 3 | floor 4.5 | floor 5 | floor 6 |
| --- | --- | --- | --- | --- |
| bright black | 3.08 / 1.55 | 5.10 / 1.55 | 5.10 / 3.08 | 6.38 / 3.08 |
| black | 3.39 / 1.50 | 4.74 / 2.74 | 5.42 / 2.74 | 6.10 / 3.39 |
| red | 3.77 / 1.93 | 5.02 / 1.93 | 5.02 / 1.93 | 6.25 / 1.93 |
| bright red | 3.36 / 1.77 | 5.06 / 1.77 | 5.06 / 1.77 | 6.27 / 1.77 |

A floor of 6 also lifts ordinary blue, magenta and their bright forms.

The options for 14.2:

1. **Leave it.** Plain faint text is 4.73:1 and reads well. Faint grey, at 1.55:1, does not.
2. **Raise the floor to 5.** Faint grey goes to 3.08:1. Ordinary black, red, grey and bright red are drawn lighter too, and so is any colour of a program's own that is under 5:1. Faint red stays at 1.93:1. 4.5 is not enough for faint grey.
3. **A lighter bright black.** It changes only grey, but helps faint grey less: #999999 gives 4.91 / 2.33, and #A6A6A6 gives 5.75 / 2.55. Ordinary grey text then stands out more, when it is meant to recede.

Recommendation: leave it, unless an agent session shows faint grey you need to read. If it does, raise the floor to 5 rather than change bright black: it does more for faint grey, and the palette stays as chosen. Look at red and at the agent's own muted colours again after it.

14.2 stays unchecked.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4c2f1bb6
kind: update
occurred_at: 2026-12-25T18:13:47.210Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1785aaf7.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 13's by-hand half is done: the owner tried the built app and reported that all six groups look good (agent session, keys, settings, links and copying, windows, appearance). The automated half is in the comment of #239.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3e8c98d0
kind: update
occurred_at: 2026-12-25T18:13:47.234Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_45a25a57.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

14.2: left as it is. The owner's by-hand check covered faint text in an agent session and found nothing wrong, so the contrast floor and the palette do not change.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c07b1b8b
kind: update
occurred_at: 2026-12-25T18:13:47.262Z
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

Closed at the owner's request. 14.1, 14.3 and 14.4 are optional review follow-ups and stay unticked: they were not done.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_23a79063
kind: comment
occurred_at: 2026-12-26T02:34:16.521Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

14.1, 14.3 and 14.4 are carried on in LC-329i.
<!-- /longclaw:event -->
