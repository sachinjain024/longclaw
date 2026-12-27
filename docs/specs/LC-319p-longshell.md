---
title: "Longshell: the desktop app framework extracted from LongClaw"
product: LongClaw
status: proposed
ticket: LC-319p
---

# Longshell: the desktop app framework extracted from LongClaw

The spec for [LC-319p](../../.longclaw/tickets/LC-319p/ticket.md). Written on
2026-12-27 from the grilling session of 2026-12-26 and 2026-12-27, a reading of
the write, window, zoom, theme and update code, and
[ADR 0019](../adr/0019-a-shell-plugin-is-a-tauri-plugin-and-a-react-package.md),
which defines a **plugin**. It covers everything up to Longshell's first public
release, with LongClaw running on it.

## Problem Statement

LongClaw has solved problems that every desktop app meets: saving a file without
losing somebody else's change, updating without losing the app, coming back
where the window was, and themes that stay readable. None of it can be reused.
The atomic writes sit in the same module as the ticket rules, the theme tokens
share a file with ticket statuses, and the updater knows LongClaw's website. A
developer starting another desktop app has to copy the code and untangle it, or
write it again.

It also only works on macOS, and part of that is built in rather than untested:
the replacement that detects another program's write refuses to run anywhere
else. That stands in the way of a LongClaw for Windows or Linux.

## Solution

Longshell, an open-source framework at `github.com/longpack/longshell`. A
developer adds the plugins they want to a Tauri app, grants each one's
permissions, and places its React components where they like. The first release
has a foundation crate and three plugins (window, theme and updater), working on
macOS, Windows and Linux, with a demo app that shows all three.

LongClaw becomes the first app built on it. A person using LongClaw notices
nothing: the same screens, words, files and shortcuts.

## User Stories

### A developer building an app with Longshell

1. As an app developer, I want to install only the plugins I need, so that my app carries no code or dependencies it does not use.
2. As an app developer, I want to add a plugin's Rust half in one line, so that I do not register its commands one by one.
3. As an app developer, I want to grant each plugin's permissions in my own capabilities file, so that I can see everything my webview may do.
4. As an app developer, I want to place a plugin's React components in my own layout, so that my app does not have to look like LongClaw.
5. As an app developer, I want every package to share one version, so that I know which ones work together.
6. As an app developer, I want a permissive license, so that I can use Longshell in a closed-source app.
7. As an app developer, I want a getting-started guide that ends in a running app, so that I can judge Longshell quickly.
8. As an app developer, I want a demo app that uses every plugin, so that I can copy working code.
9. As an app developer, I want each plugin's docs to say how well each system is supported, so that I know what I am relying on.
10. As an app developer, I want an unsupported operation to return a clear error, so that my app can explain it rather than fail silently.
11. As a plugin author, I want a guide to writing a plugin, so that mine fits with the others.

### Saving files

12. As an app developer, I want to write a file so that a reader sees the old version or the new one, so that a crash never leaves half a file.
13. As an app developer, I want to replace a file only if it is still the version I read, so that another program's change is never overwritten.
14. As an app developer, I want a conflict reported as its own kind of error, so that my app can offer the right choice.
15. As an app developer, I want a failed write to say why (read-only, disk full, file missing), so that I can tell the person something useful.
16. As an app developer, I want to know whether any write is still running, so that I do not quit in the middle of one.

### Window and zoom

17. As a person using an app, I want its window to come back at the same size and place, so that I do not arrange it every time.
18. As a person using an app, I want a window saved on a display that is now unplugged to open where I can see it, so that it is never lost off screen.
19. As a person using an app, I want a maximized window to come back maximized, and to un-maximize to its earlier size, so that both are remembered.
20. As a person using an app, I want to zoom in, out and back to actual size, so that I can read comfortably.
21. As an app developer, I want zoom menu items I can put in my own menu, so that the plugin does not take over my menu bar.

### Theme

22. As a person using an app, I want light, dark or system appearance, so that the app suits my surroundings.
23. As a person using an app, I want an open app to follow a system appearance change, so that I do not have to restart it.
24. As an app developer, I want ready-made theme presets, so that my app looks finished from the start.
25. As an app developer, I want to add my own presets and tokens, so that my app has its own colours without a fork.
26. As an app developer, I want the build to fail when a token is missing or a text colour is too faint, so that I do not ship an unreadable theme.
27. As a person who uses a keyboard, I want to pick a theme with the arrow keys, so that I do not need a mouse.

### Updates

28. As a person using an app, I want to choose when to download and when to restart, so that an update never interrupts me.
29. As a person using an app, I want a failed update to leave the app I had, so that I am never left without it.
30. As a person using an app, I want a failed check to say why, so that I know whether to try again.
31. As an app developer, I want to say when it is not safe to restart, so that an update never interrupts work in progress.
32. As an app developer, I want to supply my own update address, signing key and wording, so that the updater belongs to my app.
33. As an app developer, I want to turn off automatic checks, so that my app makes no request its user did not ask for.

### LongClaw

34. As a LongClaw user, I want everything to look and behave as it did, so that this work costs me nothing.
35. As a LongClaw user, I want my window position, zoom, theme and settings to survive the update that brings this in, so that I do not set them again.
36. As a LongClaw user, I want the app to make no new network request, so that its local-only promise still holds.
37. As a LongClaw maintainer, I want ticket and project rules to stay in LongClaw, so that Longshell never needs to know about them.
38. As a LongClaw maintainer, I want each plugin extracted in its own PR with the full gate green, so that a regression is easy to trace.
39. As a LongClaw maintainer, I want to use a local copy of Longshell while working on both, so that I can try a change before releasing it.

### Longshell's maintainer

40. As the maintainer, I want every PR tested on macOS, Windows and Linux without me, so that I can support systems I do not own.
41. As the maintainer, I want one action to release every package together, so that versions never drift apart.
42. As the maintainer, I want a bug report template that asks for the system and version, so that public feedback on Windows and Linux is usable.

## Implementation Decisions

### Packages

- **The foundation** is `longshell-core`, a plain Rust crate with no Tauri dependency. It holds the atomic write, the conditional replace, the count of writes in flight and the base error type. It is not a plugin.
- **The plugins** are `tauri-plugin-longshell-window`, `-theme` and `-updater`, with `@longshell/window`, `@longshell/theme` and `@longshell/updater`. A half with nothing in it is not published. The theme plugin is expected to need only its npm package.
- **All packages share one version** and are released together, on `0.x` until terminals and shell are extracted. Mixing versions is unsupported, and matters beyond tidiness: two copies of the foundation in one app would each keep their own count of writes in flight. The demo app and LongClaw fail their build if the foundation resolves twice.
- **Until the public repository exists**, the packages and the demo app live in a top-level packages folder in this repository. LongClaw points at them by local path and keeps its own lockfile. The root does not become an npm workspace.
- **Nothing in a package may name LongClaw, a ticket or a project.** A guard enforces this in the gate, over names, strings and imports.

### Foundation

- The write and replace guarantees are those LongClaw has today. A replace swaps the new file in, then checks what it displaced. If that was not the version the caller read, the displaced file is put back and the call returns a conflict.
- **The conflict is generic.** It carries the path and the expected and found hashes. LongClaw turns it into the ticket conflict people see now, reading the ticket itself.
- **Windows and Linux need new code,** because the swap exists only for macOS today. The expected means are the atomic exchange rename on Linux, and the replace call that keeps a backup of the displaced file on Windows. Step 1.1 has to prove both keep the guarantee. Where a volume cannot do it, the call is refused, as it is today; it never falls back to an unchecked overwrite.
- Making a directory entry durable has no direct equivalent on Windows. The docs state what durability each system gives.
- **The error type** keeps the shape LongClaw sends to its webview: a code, a message, whether it is recoverable, and context. The foundation has only generic codes. LongClaw's own closed set of codes ([ADR 0010](../adr/0010-errors-cross-ipc-as-a-closed-tagged-shape.md)) stays in LongClaw, which converts one to the other.
- The app supplies its name for error sentences and for the names of temporary files. LongClaw supplies the values it uses now, so its messages and files on disk do not change.

### Window plugin

- It restores size, position, display and maximized state before the window is shown, so nothing jumps. It keeps the current rules for a missing display and the current record format and file, so an existing LongClaw user's window comes back after the update.
- It applies zoom from a fixed ladder of levels. The app stores the chosen level, as LongClaw does in its device preferences ([ADR 0012](../adr/0012-device-preferences-are-a-file-rust-owns.md)).
- It offers zoom menu items and never sets the app's menu.
- Where a system does not let an app place its own window, as some Linux desktops do not, it restores the size and leaves the position to the system. The docs say so.

### Theme plugin

- **Base tokens** cover type, space, size, radius, border, motion, elevation, neutral colours, feedback colours and one accent per preset. They use the fixed prefix `--ls-`, so a plugin's own styles can rely on them.
- **An app adds its own token file** in the same format, under its own prefix. The build merges the two, and an app token may refer to a base token. Redefining a base token is an error unless the app marks it as an override. Missing values and contrast failures are build errors across the merged set.
- **What becomes LongClaw's own tokens:** status, priority, label and avatar colours, the terminal palette, board card sizes, and the agent accent, which is the same in every preset. LongClaw's human accent becomes the preset's accent.
- **LongClaw keeps its `--lc-` names.** Its build emits them as aliases of the base tokens, so its stylesheet does not have to be rewritten. The aliases must be emitted in every block that sets the base token, not only on the root: theme swatches and project theme dots switch theme on a nested element, and an alias resolved at the root would show the wrong colour there while looking correct everywhere else.
- The name of the attribute that selects a preset is a setting, so LongClaw keeps its own.
- Saving the choice is the app's job. LongClaw keeps appearance per device and theme per project.

### Updater plugin

- It keeps the two-step consent: one press downloads, a second restarts. Signature checking is always on.
- **The app supplies** the update address, the public key, the allowed hosts, the wording, how release notes are rendered, and where the last check is stored. English wording is included as a default. LongClaw supplies its current wording unchanged. Its star count and website links stay in LongClaw.
- **Is it safe to restart?** The app registers a check when it adds the plugin in Rust. The plugin calls it immediately before installing, and the app answers yes, or no with a reason. The foundation's count of writes in flight is always checked as well, so an app that registers nothing is still protected from interrupting its own saves. The answer comes from Rust because that is the guarantee; the pane can also be told to hold the button and show a reason, which is only the experience.
- **On macOS** it uses LongClaw's safe bundle replacement and administrator prompt ([ADR 0018](../adr/0018-the-app-replaces-its-own-bundle.md)). **On Windows and Linux** it installs through Tauri's own updater, behind the same interface. It does not claim LongClaw's macOS guarantee there until a test shows a refused install leaves a working app.
- A copy that cannot update itself, such as a development build or one owned by a system package manager, reports updates as unavailable rather than as an error.

### Styles

- Each npm package with components ships one plain CSS file, which the app imports itself. There is no CSS injected at run time, so an app's content security policy does not have to loosen.
- Class names start with `ls-` and rules use a single class, so an app overrides one by importing its own stylesheet afterwards. Rules use tokens only, never a raw colour.
- LongClaw's rules for the parts that move leave its stylesheet in the same PR, so no rule exists twice.

### Commands, permissions and events

- A command that moves is renamed to its plugin's form: LongClaw's update check becomes `plugin:longshell-updater|check`. Arguments and answers keep their shape. Events move to a Longshell name in the same way.
- Each plugin defines a default permission set. LongClaw's capabilities file grants them by name, and its description of what the webview may do is updated in the same PR.
- The npm package holds the typed calls. LongClaw's single API module re-exports them, so its components and the tests that replace that module are not touched. The stubs behind the probes and audits, which answer commands by name, change to the new names.

### The demo app

- A small window that is not LongClaw and uses every plugin. It starts with the window plugin and grows with each one. It is a showcase, a starting point to copy, and what the automated tests drive.
- Test-only parts, such as the WebDriver server and a local update address, are compiled only into test builds.

### The public repository

- It is created once LongClaw and the demo app both run on all three plugins. It starts with a fresh history whose first commit names the LongClaw commit it came from.
- It is licensed MIT OR Apache-2.0. LongClaw stays MPL-2.0. Bundled fonts are LongClaw's and do not move.
- After the first release LongClaw depends on exact released versions, and the packages folder is removed here. A documented local override points LongClaw at a checkout for work on both. A PR that raises the version runs LongClaw's full gate.

## Testing Decisions

A good test here checks what an app or a person can observe: the file on disk, the window's place, the colour drawn, the version that launches. It does not check which internal function ran.

**Who tests what.** A package tests only its own generic behaviour and public API. LongClaw tests what it builds on top. When code moves, each of its tests is sorted into one of three groups:

- **Generic:** it moves with the code, rewritten without tickets or projects.
- **LongClaw's own:** it stays, updated to run against the package's API.
- **Both:** it is split. If moving the generic half leaves LongClaw behaviour uncovered, LongClaw gets a new test in the same PR.

Each extraction PR lists where every moved test went, so coverage cannot disappear quietly.

| Area | The package tests | LongClaw tests |
| --- | --- | --- |
| Foundation | A write landing inside the replace is kept and reported as a conflict | That conflict becomes the ticket conflict and its banner |
| Window | A saved frame is restored, and moved when its display is gone | The existing window file is still read; zoom is saved in device preferences |
| Theme | Tokens merge, gaps and faint text fail the build, the picker works by keyboard | Status, priority and label colours; the theme follows the open project |
| Updater | Check, download, refuse, install, and the app's restart check is obeyed | A ticket being saved refuses the restart; LongClaw's wording and links |

**The three seams**, agreed on 2026-12-27:

1. **The demo app, driven as a person would use it**, on macOS, Windows and Linux. This is the only new seam. It moves and relaunches the window, zooms, switches theme, and updates itself from an older build to a newer one served locally and signed with a key made for the test. It also refuses an update and checks that the old version still launches. Tauri documents WebDriver testing for all three systems.
2. **LongClaw's own suite and gate**, including the update probe, header probe, keyboard audit, theme matrix, startup budgets and release audits. Command names, class names and imports in tests and stubs may change. What a test expects a person to see may not; if it has to, the extraction changed behaviour, and that is a finding rather than a test to update.
3. **Each package's public API**, for what a running app cannot trigger reliably: a write inside the replace, a full disk, a refused swap, a failed download, a day passing. The hooks for these exist today (the fake updater, the test clock, the hook before the swap) and move with the code.

**Where they run.** Package tests and the demo app run on all three systems for every PR that touches the packages, from the foundation step on. Linux means Ubuntu; other distributions are best effort. LongClaw's gate stays on macOS. Nothing on Windows or Linux waits for a person.

**What automation will not show:** how things look and feel, differences between Linux desktops, and the warnings Windows shows for unsigned apps. That is why both are labelled beta. A plugin leaves beta on a system once real users have confirmed it there and no serious bugs are open.

Prior art: the storage integration tests that write inside the save window, the bundle replacement tests and update probe, the fake updater suite, the token and contrast guards, and the probes' self-tests that break the build on purpose.

## Out of Scope

- Terminals (LC-332e), shell and layout (LC-333f), local-first file handling (LC-334u) and diagnostics (LC-335b).
- LongClaw on Windows and Linux (LC-336c).
- Notifications, file explorer, git and diff, rich editor and in-app browser.
- A shell that assembles the window from plugins, or loads plugins at run time.
- Any change to what LongClaw looks like or does.
- LongClaw's command-line install, preferences document and attachments.
- A documentation website, a project generator, and mobile.
- A stable `1.0`.

## Further Notes

- **Biggest risks,** in the order they arrive: proving the conditional replace on Windows, the nested theme aliases, and a real update test on three systems. Each belongs to a different step, so none hides behind another.
- **The foundation step is more than a move.** If proving Windows and Linux makes it too large for one review, step 0.4 should split it: extract on macOS first, then add the other two before the window plugin starts.
- **Needs the maintainer:** reserving the `longpack` GitHub organization and the `longshell` npm organization, and the publishing accounts for crates.io and npm. Trademarks have not been checked. Whether to buy a Windows signing certificate can wait for feedback.
- **LongClaw's website does not change.** It may not claim Windows or Linux because Longshell runs there.
