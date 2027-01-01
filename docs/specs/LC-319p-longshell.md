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

Longshell, an open-source framework at `github.com/longpackai/longshell`. A
developer adds the plugins they want to a Tauri app, grants each one's
permissions, and places its React components where they like. The first release
has a foundation crate and three plugins (window, theme and updater), working on
macOS, Windows and Linux, with a demo app that shows all three.

LongClaw becomes the first app built on it. A person using LongClaw sees the same
screens, words, files and shortcuts, apart from the four corrections listed in
_What changes in LongClaw_.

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
29. As a person using an app, I want a failed update to leave the app I had, so that I am never left without it. (On Windows this covers a failure before the installer starts; _A Windows installer that fails late_ covers the rest.)
30. As a person using an app, I want a failed check to say why, so that I know whether to try again.
31. As an app developer, I want to say when it is not safe to restart, so that an update never interrupts work in progress.
32. As an app developer, I want to supply my own update address, signing key and wording, so that the updater belongs to my app.
33. As an app developer, I want to turn off automatic checks, so that my app makes no request its user did not ask for.

### LongClaw

34. As a LongClaw user, I want everything except the listed corrections to look and behave as it did, so that this work costs me nothing.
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

### What changes in LongClaw

These four corrections are the only deliberate changes. Each brings LongClaw in line with what it already promises, and anything else a person would notice is a defect in the extraction.

1. **A save on a volume that cannot exchange files is refused** (LC-283u). Today, on FAT32, it can lose another program's change.
2. **When a second save lands while the first is being put back, both are kept.** The second stays at the ticket's path. The first is kept beside it as a recovered file, and the conflict message names that file. Today the second is deleted.
3. **An app left open checks for updates every day,** as ADR 0014 says. Today the repeating timer starts just before the first check, so the next tick falls just short of a day and is skipped, and the check runs about every two days. Turning automatic checks on also schedules the next one, without reopening the app.
4. **A restart to update waits for a save that began while the update was installing.** Today the app checks for saves once, before it installs, so a save that starts while the password prompt is open can be cut off by the restart. A save in the instant of the restart itself is refused with a message instead of being cut off.

### Packages

- **The foundation** is `longshell-core`, a plain Rust crate with no Tauri dependency. It holds the atomic write, the conditional replace, the count of writes in flight with the restart hold, the base error type and, on macOS, the administrator prompt. It is not a plugin.
- **The plugins** are `tauri-plugin-longshell-window`, `-theme` and `-updater`, with `@longshell/window`, `@longshell/theme` and `@longshell/updater`. A half with nothing in it is not published. The theme plugin is expected to need only its npm package.
- **All packages share one version** and are released together, on `0.x` until terminals and the app shell are extracted. Mixing versions is unsupported, and matters beyond tidiness: two copies of the foundation in one app would each keep their own count of writes in flight. The demo app and LongClaw fail their build if the foundation resolves twice.
- **Until the public repository exists**, the packages and the demo app live in a top-level packages folder in this repository. LongClaw points at them by local path and keeps its own lockfile. The root does not become an npm workspace.
- **Nothing in a package may name LongClaw, a ticket or a project.** A guard enforces this in the gate, over names, strings and imports.

### Foundation

- The write guarantee is the one LongClaw has today. The conditional replace keeps LongClaw's approach and closes one gap in it: it swaps the new file in, checks what it displaced, and if that was not the version the caller read, puts the displaced file back as _When a replace finds another program's change_ describes.
- **The conflict is generic.** It carries the path, the expected and found hashes, and any recovered file. LongClaw turns it into the ticket conflict people see now, reading the ticket itself.
- **Windows and Linux need new code,** because the swap exists only for macOS today. The means are the atomic exchange rename on Linux and, on Windows, two renames that each fail where the name is taken. Windows's replace call that keeps a backup of the displaced file was the expected means, and step 1.1d showed that it does not keep the guarantee: it replaces a save that lands between its two steps and reports success. Building the replace from the two renames was the maintainer's decision from 1.1d, with the costs under _What the replace costs on Windows_ accepted. Step 1.1 has to prove both keep the guarantee. Where it cannot be done, the call is refused as _Operations that are not supported_ describes, and never falls back to an unchecked overwrite.
- Making a directory entry durable has no direct equivalent on Windows. The docs state what durability each system gives.
- **The error type** keeps the shape LongClaw sends to its webview: a code, a message, whether it is recoverable, and context. The foundation has only generic codes. LongClaw's own closed set of codes ([ADR 0010](../adr/0010-errors-cross-ipc-as-a-closed-tagged-shape.md)) stays in LongClaw, which converts one to the other.
- The app supplies its name for error sentences and for the names of temporary files. LongClaw supplies the values it uses now, so its messages and files on disk do not change.

### When a replace finds another program's change

The rule is that **a save by another program that is there when a displaced file is checked is never deleted**. LongClaw breaks it in one case today: if a second save lands while the first is being put back, the second one comes off the path and is deleted as though it were LongClaw's own file.

The rule has one limit, which the docs state. A program that already had the file open can keep writing to it after it was displaced and checked, and those bytes go when the file is deleted. No exchange of paths can prevent that. Programs that save by replacing the file are not affected.

Every exchange therefore checks what it displaced, including the ones that put a file back:

1. The new file goes in. If what came off is the version the caller read, the replace succeeded.
2. Otherwise what came off is another program's save, and it is put back. If the caller's own bytes come off, they are deleted and the call returns a conflict. This is the ordinary case, and it leaves no extra file.
3. If something else comes off, a second save landed in between. It is the newer one, so it is put back at the path in turn. Whatever comes off this time is kept beside the original as a **recovered file**. The replace stops here however many more saves arrive, so it always ends, with at most one recovered file. Windows is the exception, with at most two, as _What the replace costs on Windows_ describes.

| What happened | At the original path | Recovered file | What the caller gets |
| --- | --- | --- | --- |
| One other save | That save | None | `conflict` |
| A second save while the first was put back | The second save | The first save | `conflict`, with the recovered file's path |
| A third save during the last exchange | The second save | The third save | `conflict`, with the recovered file's path |
| The displaced file could not be read | Read again, see below | The displaced file, unidentified | An I/O error, with the recovered file's path |
| Putting the first save back failed | Read again, see below | The first save | An I/O error, with the recovered file's path |
| Putting the second save back failed | Read again, see below | The second save | `conflict`, with the recovered file's path |

**After a failure the path is read again rather than assumed,** because another program may have saved, renamed or deleted the file first, and that may be why the exchange failed. The error's context says what was found there: `caller` (the caller's new version), `other` (anything else), `missing`, or `unknown` when it could not be read. It also gives the recovered file's path, and its hash where it could be read. The path is where the bytes actually are: if renaming the recovered file fails too, that is its temporary name. The table describes the moment the call returns, since another program may write again after it.

**What the replace costs on Windows.** Windows has no exchange of two paths, so each exchange there is two renames: the file at the path is renamed away, and the next file is renamed in. Neither rename can replace a file. This was the maintainer's decision from step 1.1d, and it accepts three costs that macOS and Linux do not have:

- **For a moment inside every exchange the path holds no file.** A program that opens it then finds none. If the process stops or the power fails in that moment, the file that was at the path is beside it under its temporary name, and a person has to put it back. If the next file cannot go on and the one that came off cannot be moved back, nothing landed there, so the caller gets an I/O error and not a `conflict`, with the path reported as `missing` and the recovered file's path. If a save was on its way back at the time, that is a second kept file, the error gives both paths, and LongClaw's failure message names both.
- **A replace can end with two recovered files.** A save that lands in that moment is never replaced. It stays at the path as the newest, the replace stops, and the caller gets a `conflict`. The file that had come off the path is kept unless it is the version the caller read or the caller's own bytes and a file was read at the path afterwards: where nothing could be read there, it is kept whatever it is. A save that was on its way back to the path is kept as well. So three saves inside one replace, the last of them in that moment, leave two recovered files. The error gives the second one's path and hash beside the first's, and LongClaw's conflict message names both.
- **The new file does not take on the old one's access control list, its alternate streams, or any attribute but read-only.** It has what its folder gives a new file.

**Accepted when** tests with a hook before each exchange compare the bytes at the original path and at the reported path, as follows:

- **On a system with a working exchange,** on a volume that supports it, the tests produce every row and the `missing` case. macOS must be one of these systems. A hook between the two steps produces the saves that only Windows can meet, and makes every system's exchange two steps to do it, so those rows are tested on all three. On Windows a test also races the real calls.
- **On a system that refuses with `platform`,** the recovery rows cannot happen and are not required. Its native test instead shows that the call returns `unsupported`, the file is byte for byte what it was, and no temporary file is left.
- **Which systems are which** is one list in the package, which the tests read and the platform labels repeat as a limit. A system without a working exchange goes on it only with the evidence from step 1.1 in the PR, so a failing recovery test cannot be cleared by quietly refusing.

LongClaw tests that a recovered file reaches the person. In the two-save case, its conflict message names a path, and the file at that path holds the first save's bytes while the ticket holds the second's. Where two files were kept, the message names both paths, and a test driven through the hook reads each save from the path it names.

### Operations that are not supported

One contract covers every package, so an app handles it once.

- **The error** has the code `unsupported`, which is its own code and never an ordinary I/O failure. Its context names the `operation`, the `path` where there is one, and a `reason`: `platform` (this system has no way to do it), `volume` (this disk cannot do it) or `install` (this copy of the app cannot do it). The Rust and npm packages document the three reasons as a closed set.
- **Nothing has changed when it is returned.** The original file is byte for byte what it was, and no temporary file is left behind.
- **How a conditional replace decides,** in this order:
  1. If the package has no implementation for this system, it refuses with `platform` before writing anything.
  2. If the system can say whether the volume supports the exchange, it asks first, and refuses with `volume` before writing anything. This step matters because the call itself can lie: macOS's FAT32 driver reports success and does a plain rename, which loses the other program's change.
  3. If the system cannot say, it attempts the exchange, and an answer of "not supported" becomes `volume`. Step 1.1 must show, for each system, that such a volume answers honestly. One that does not is refused by its type.
- **LongClaw** turns the error into the code and sentence it shows today. Asking the volume first also fixes LC-283u.

| Operation | When it cannot be done | What the app gets | Acceptance test |
| --- | --- | --- | --- |
| Conditional replace | No implementation for the system | `unsupported`, `platform` | Forced through the existing hook, on all three systems |
| Conditional replace | The volume cannot exchange files | `unsupported`, `volume` | A real FAT32 disk image on macOS. On Windows and Linux, only where the system has a working exchange (elsewhere `platform` is the answer first): a mounted volume that step 1.1 finds lacks it, or the hook if the runner can mount none. The file is unchanged and no temporary file remains |
| Restoring a window's position | The system does not let an app place its window | No error: the size is restored, and the result says the position was not | The system's answer is faked, on all three systems |
| Checking for updates | This copy cannot replace itself | No error: the status is `unavailable`, and no request is made | A development build on each system, with the local update server seeing no request |
| Downloading or installing an update | The same | `unsupported`, `install` | The same build, calling each command directly |

### Window plugin

- It restores size, position, display and maximized state before the window is shown, so nothing jumps. It keeps the current rules for a missing display and the current record format and file, so an existing LongClaw user's window comes back after the update.
- It applies zoom from a fixed ladder of levels. The app stores the chosen level, as LongClaw does in its device preferences ([ADR 0012](../adr/0012-device-preferences-are-a-file-rust-owns.md)).
- It offers zoom menu items and never sets the app's menu.
- Where a system does not let an app place its own window, as some Linux desktops do not, it restores the size, leaves the position to the system, and says so in its result.

### Theme plugin

- **Base tokens** cover type, space, size, radius, border, motion, elevation, neutral colours, feedback colours and one accent per preset. They use the fixed prefix `--ls-`, so a plugin's own styles can rely on them.
- **An app adds its own token file** in the same format, under its own prefix. The build merges the two, and an app token may refer to a base token. Redefining a base token is an error unless the app marks it as an override. Missing values and contrast failures are build errors across the merged set.
- **What becomes LongClaw's own tokens:** status, priority, label and avatar colours, the terminal palette, board card sizes, and the agent accent, which is the same in every preset. LongClaw's human accent becomes the preset's accent.
- **LongClaw keeps its `--lc-` names.** Its build emits them as aliases of the base tokens, so its stylesheet does not have to be rewritten. The aliases must be emitted in every block that sets the base token, not only on the root: theme swatches and project theme dots switch theme on a nested element, and an alias resolved at the root would show the wrong colour there while looking correct everywhere else.
- The name of the attribute that selects a preset is a setting, so LongClaw keeps its own.
- Saving the choice is the app's job. LongClaw keeps appearance per device and theme per project.

### Updater plugin

- It keeps the two-step consent: one press downloads, a second restarts. Signature checking is always on.
- **The app supplies** the update address, the download page's address, the public key, the allowed hosts, the wording, how release notes are rendered, and where the last check is stored. English wording is included as a default. LongClaw supplies its current wording unchanged. Its star count and other website links stay in LongClaw.
- **Automatic checks are off unless the app turns them on.** An app that adds the plugin and configures nothing makes no request until a person presses _Check now_. This follows user story 33: a framework should not make requests a developer did not ask for.
  - **The app's setting** is given when the plugin is added in Rust: automatic checks on or off, off by default. While it is off, Rust refuses a scheduled check before any request is made, so a mistake in the webview cannot send one. _Check now_ still works.
  - **The person's choice** appears in the update pane only when the app has turned automatic checks on. The app stores it and passes it in, and it is read before a scheduled check, not after.
  - **When a check is due:** one day after the last success or the last attempt in this run of the app, whichever is later. With neither, it is due at once. _Check now_ counts as both an attempt and, if it works, a success. The app stores the time of the last success; attempts are remembered only while the app runs.
  - **On opening the app,** a check that is due runs after the first paint and the first idle moment.
  - **While the app stays open,** the next check is scheduled for the moment it is due, not counted from when the app opened, so it cannot fall just short of a day and be skipped. Turning automatic checks on schedules it by the same rule, so a check that is already overdue runs then.
  - **So a failure is retried on the next opening,** unless a check succeeded within the last day. LongClaw does this today, and it lets somebody who first opened the app offline get a check the next time they open it.
  - _Last checked_ shows only a check that succeeded. A failure never changes it.
  - **LongClaw** turns the setting on and passes its existing preference, which is on until a person turns it off, so its users keep the choice they made ([ADR 0014](../adr/0014-one-optional-check-for-a-newer-longclaw.md)).
- **Is it safe to restart?** The app registers a check when it adds the plugin in Rust, and answers yes, or no with a reason. The foundation's count of writes in flight is always checked as well, so an app that registers nothing is still protected from interrupting its own saves. The answer comes from Rust because that is the guarantee; the pane can also be told to hold the button and show a reason, which is only the experience. _When a save and a restart overlap_ says when each is asked, and what happens next.
- **On macOS** it uses LongClaw's safe bundle replacement, and the administrator prompt as _One administrator prompt_ describes ([ADR 0018](../adr/0018-the-app-replaces-its-own-bundle.md)). **On Linux** an app that runs out of an AppImage replaces that one file itself: the new file is written beside the old one and put at its path by one rename, so the path never holds part of a file and never none (step 1.4d). Tauri's own install moves the AppImage away and writes the new one in its place, which leaves part of a file there if it is cut short, so it is not used. Any other copy on Linux, such as one from a `.deb` or an `.rpm`, cannot update itself. **On Windows** it installs through Tauri's own updater, behind the same interface, and does not claim LongClaw's macOS guarantee: the tests in _A Windows installer that fails late_ show that a late failure can leave no version that opens.
- **On Windows the installer is written only inside the person's own folder.** Tauri's updater writes the verified file to a new folder in the person's temporary files and has Windows run it. If the setting for that folder points outside the person's own folder, where another person may be able to change the file in between, the plugin refuses, and the app carries on. **This does not stop a program that already runs as the same person.** It can still change the file between the write and the launch. For an app installed for one person that gives it nothing new, since it could change the app itself. An app installed for everybody, as an MSI installs it, is in `Program Files`, which that program cannot change. There a changed installer would run with an administrator's rights once the person says yes to Windows' prompt. The plugin cannot close this cheaply: the write and the launch are Tauri's, its step between them is not told where the file is, and an MSI is opened by `msiexec`, which may do so after the app that could have held the file has ended. **This is an accepted limit** (decided 2027-01-01). Holding the file open would not stop such a program, which can usually change the running app instead, or put up a prompt of its own at any time, and it would mean keeping a copy of Tauri's launch code. An app installed for everybody should have its Windows installers signed, so that a file put in their place does not show the publisher's name in the prompt. The docs say so.
- A copy that cannot update itself, such as a development build or one owned by a system package manager, reports updates as unavailable rather than as an error, as _Operations that are not supported_ describes.
- **On Windows an installed copy is one that runs from the folder its own installer recorded for it,** whether that was the NSIS installer or the MSI, and it is updated with an installer of the same type. Any other copy reports updates as unavailable and makes no request: a build run from where it was compiled, or the program copied somewhere else, since an update would replace the installed copy and not that one. As on macOS and Linux, where the copy runs from decides, and not whether it is a debug build. So the demo's test build, which is one, can update itself once it is installed. Step 1.4f shows both sides: the installed copy updates itself, and a copy of the same program in another folder is unavailable.
- **An installer of the other type is refused before anything is installed.** An update server can offer one: Tauri's updater asks for the running copy's own type first (`windows-x86_64-msi`), and then takes the entry with no type (`windows-x86_64`), whatever that holds. It would run the file by how it begins, and could leave a second copy of the app in another folder. So once the download is verified, the plugin reads how the file begins. If it is not an installer of the running copy's own type, the plugin discards it, reports that the update could not be installed, and never offers the restart. A file that is neither, such as an archive with an installer in it, is refused the same way. The trial did not show this. Step 1.4f tests it in both directions, an NSIS copy offered an MSI and an MSI copy offered an NSIS installer: no installer is started, the app's files are unchanged, and the app keeps running and saves.

### When a save and a restart overlap

**The save wins.** A restart never interrupts a save. New saves are stopped only while the app is ending, by a **restart hold** in the foundation:

- **Taking it.** The foundation grants the hold only when no save is running. Checking that and granting it are one step, so no save can start in between.
- **While it is held,** a new save is refused before it writes anything, with the code `restarting`, which is recoverable. It is not queued, because a queued save would vanish with the process. LongClaw converts it to a recoverable error in its own closed set, never to a ticket conflict, with a sentence saying that the change was not saved because LongClaw is restarting to update.
- **The app's last writes** go through a separate call that only shutdown code uses. LongClaw saves the window's place this way.
- **One save can be several writes.** An app can mark a whole operation as one save, and the hold is not granted until it ends. LongClaw does this where it writes more than one file, as when it attaches a file and then updates the ticket.

When the person presses restart, the plugin first checks for running saves and asks the app. If a save is running or the app says no, it refuses and installs nothing, as LongClaw does today. What follows depends on when the process can end:

| | macOS and Linux | Windows |
| --- | --- | --- |
| Who ends the process | The app, by restarting itself once the update is in place | Tauri's updater, as soon as it has started the installer, with no exit event |
| Order | Install, take the hold, ask the app again, make the last writes, restart | Take the hold, ask the app again, make the last writes, start the installer |
| Saves while it installs | Carry on as normal, even while the password prompt waits for a person | Refused, including while Windows asks for permission to start the installer |
| If a save is running when the hold is wanted | Wait for it, then take the hold | Refuse the restart, and install nothing |
| If the app now says no | Release the hold, and restart once it says yes | Release the hold, and install nothing |
| If the installer does not start, or on macOS and Linux the install fails | The hold was never taken, and the app carries on | Release the hold, and leave the app's windows as they were |
| If the installer starts, then fails or is cancelled | Does not arise, because the app is still running while it installs | The app has already closed. See _A Windows installer that fails late_ |

- **Waiting to restart is its own state.** On macOS and Linux the update is then already in place. Pressing restart again only tries the restart again, and never reports a failed download. Quitting and reopening opens the new version.
- **On Windows the plugin asks the app the second time itself, before it calls Tauri's install.** It takes the hold, asks, and calls the install only on a yes. On a no it releases the hold and returns the app's reason. No installer has been written to disk or started, the download is kept, and the next press asks again. The question cannot be asked any later: Tauri's step before exit returns nothing, so a no given there is lost and the installer runs.
- **On Windows the plugin replaces Tauri's step before exit.** The default one hides every window before the installer starts, so a declined installer would leave an app nobody can see. The plugin's own step only runs the last writes, through a callback the app and the window plugin register. It asks nothing and touches no window. A window moved while Windows is asking for permission may come back at its earlier place, which the docs state.

**Accepted when** tests with hooks at each step show:

| Order of events | Systems | Result |
| --- | --- | --- |
| A save is running when restart is pressed | All | Refused, and nothing is installed |
| A save starts while the update installs, and is still running afterwards | macOS, Linux | The save finishes, its bytes are on disk, then the app restarts once |
| The hold is taken, then a save starts | All | The save returns `restarting`, its file is unchanged and no temporary file is left |
| A save and the hold are attempted at the same moment, many times over | All | Either the save completes before the hold is granted, or it is refused. Never both, and never half a save |
| The hold is wanted between the two writes of one marked save | All | It is not granted until both are done |
| The install fails (on Linux, an AppImage that cannot be replaced), or on macOS the password prompt is declined | macOS, Linux | The old version keeps running with its window visible, and the next save succeeds |
| Windows does not start the installer | Windows | The old version keeps running with its window visible, and the next save succeeds |
| The installer starts, then fails or is cancelled | Windows | The app has closed, and every save that finished before the hold is on disk. The old version opens, or a fresh install from the download page gives a working app, whichever the docs state for that installer type and case |
| The app says no when asked again | macOS, Linux | Saves succeed, a second press does not fail, and the restart happens after the app says yes |
| The app says no when asked again | Windows | No installer is started, which Windows' own record of started programs shows, and saves succeed. The next press, answered yes, starts it |
| The window is moved before the last writes, then the app restarts to update | All | It opens at exactly those coordinates, where the system lets an app place its window. On Windows the test makes no move after the last writes, since a move during the permission prompt may be lost |

### A Windows installer that fails late

An installer has _started_ once Windows accepts Tauri's request to run it, and Tauri then closes the app at once. After that the app cannot show an error or keep its window, and what the person can open depends on how far the installer got.

**Which side a refused permission falls on** depends on the installer. With an NSIS installer that needs an administrator, the launch itself fails, so the old app is expected to stay open. With an MSI the launch succeeds and `msiexec` is refused afterwards, returning 1625, so the app is expected to have closed already. The trial below showed this for the launch call alone, not for the whole app. It made the call Tauri makes, as a person who is not an administrator, on a machine set to refuse without asking and with no older version installed. So it did not show the old version opening after a refused MSI. A person saying no to a real prompt is expected to do the same.

**What is promised.** The docs state, for each installer type and case, what the tests in step 1.4 saw: the old version still opens, or it has to be installed again. The docs and the update pane promise that the old version survives only for an installer type and a case whose test shows it. Step 1.4f's tests show:

- **NSIS:** the old version opens if the installer stopped before it changed anything. Once it has begun to replace files, nothing puts the old ones back, so the docs say to install again.
- **MSI:** the old version opens in two cases: the installer stopped before it changed anything, or it failed by itself with some files replaced, and Windows Installer put the old ones back. The docs promise that for those two and for no other failure (decided on 2026-12-31). The exception is a machine whose administrator has turned off putting files back, with the Windows policy `DisableRollback`. An update that fails there can leave no version at all, and the docs say so. An MSI that is refused permission is expected to leave the old version too, since it has changed nothing by then, but no test shows the old version opening after a refusal, so it is not promised.
- **Neither type, if the installer is cut short,** as by a power cut or by somebody ending it. The docs say that this was not tested and is not promised.

**How the person recovers.** They install again from the app's download page, whose address the app sets in Rust with its other update settings. The pane shows it, and opens it through a command that takes no address ([ADR 0014](../adr/0014-one-optional-check-for-a-newer-longclaw.md)). Because the app may not be there to say so afterwards, on Windows the update pane shows that address beside the restart button, before it is pressed, and the docs repeat it. The downloaded installer is not the recovery route: Tauri leaves it in a new folder in the person's temporary files, which is hard to find and which Windows may clear. The plugin neither moves it nor cleans it up, and the docs say so.

**How CI causes each case, with nobody present.** GitHub's Windows machines run as an administrator whom Windows never asks for permission, so a real prompt cannot appear there. The tests cause the same outcomes in other ways. Each way below was shown to work on GitHub's Windows machine in step 1.4e, with the demo app's own installers, made by Tauri's bundler and started by Tauri's updater. A comment on LC-319p gives the runs.

| Case | NSIS | MSI | What is there afterwards |
| --- | --- | --- | --- |
| Windows does not start the installer | The update served is a correctly signed file that begins as a program does and that Windows cannot run | The test build's last writes point the app's own `SYSTEMROOT` at an empty folder. Tauri finds `msiexec.exe` through it, so the launch fails | The app is still running with its window visible, and it saves |
| The installer stops before it changes anything, as when a person cancels it | A test-only installer whose pre-install hook sets an exit code and quits | A test-only installer with an immediate custom action, in `InstallExecuteSequence` before `InstallInitialize`, that reports a cancel. `msiexec` returns 1602 | Every file is as it was, and the old version opens |
| The installer fails with some files replaced | A test-only installer whose pre-install hook waits for the app to close, writes part of a program over the app's, and quits | A test-only installer with a deferred custom action, just before `InstallFinalize`, that keeps a copy of the app's program as it is then, and fails. `msiexec` returns 1603 | NSIS: the app does not open. MSI: every old file is back, and the old version opens |
| The same, where Windows may not put files back | Does not arise: NSIS never puts files back | The test sets the `DisableRollback` policy. Its deferred custom action comes straight after `RemoveExistingProducts`, notes that the app's program is gone, and fails | No version is there |
| Recovery, wherever no version opens | The test runs a good installer of the new version silently | The same | The new version opens, with what was saved before the restart |

- **Each test of replaced files proves that a file had changed when the failure came.** For NSIS the changed file is still there. For an MSI it is not, so the custom action leaves its proof outside the app's folder: a copy that matches the new version's program, or a note that the old program was gone.
- **The MSI's files are not changed behind Windows Installer's back.** Doing so leaves a broken app, but one that no real MSI failure leaves. The test shows what Windows Installer does when it fails.
- **Turning rollback off takes the machine's policy.** On GitHub's machine, asking for it inside the package or on the command line did not work: the old files came back all the same.
- **How a test-only installer is made.** Tauri's bundler takes the NSIS hook as `nsis.installerHooks`, and the MSI's actions as a WiX fragment in `wix.fragmentPaths`. The fragment holds an empty component group, and naming that group in `wix.componentGroupRefs` is what pulls the fragment in.
  - **The actions run only when the new version is installed** (the condition `NOT REMOVE`), so removing the test-only version still works.
  - **The cancel** is a JScript action whose function returns 2, which Windows Installer reads as a person cancelling. A program that fails would give 1603 instead.
  - **The two that fail** are deferred, run a command that leaves the proof and exits with 1, and are checked (`Return="check"`). They run with Windows Installer's own rights (`Impersonate="no"`). The one after `RemoveExistingProducts` starts in `TARGETDIR`, because the app's folder may be gone.
  - **The NSIS hook knows the app has closed** when it can open the app's program for writing. It tries every 200 milliseconds, for about 20 seconds.
- **An action in `InstallUISequence` is never run.** Tauri's default mode skips that sequence, and the update installs.
- **A broken MSI is not the first case.** `msiexec` itself starts, so the app closes, and it then returns 1620. The old version still opens.
- **An NSIS hook that stops must use `Quit`, not `Abort`.** After `Abort` the installer stays on the screen, saying that it did not finish, until somebody closes it. Tauri's own installer stops that way when it cannot close the app.
- **What an installer returned is read from Windows' record of processes,** which the test turns on, since the app that started the installer has ended. A launch that Windows refuses for want of permission can be in that record too, although it failed. So an entry does not show that an installer ran. An empty record shows that none was started, as after a no at the second question, but only if the record was working. Every test that expects no installer therefore runs a harmless command of its own in the same stretch of time, and fails unless it finds that command in what it read from the record. It also shows that its search finds a real installer, as when the next press starts one. A test of a refused permission reads a different thing for each type: for NSIS what the launch call returned, since the launch itself fails, and for an MSI the 1625 that `msiexec` returned, which is in the record. Such a test is optional in step 1.4. Without it the docs promise nothing about a refused permission.
- **These tests install software and change the machine's settings,** so they run only on a machine made for the run. They are skipped unless one variable is set, which only the CI step does, and with it set they still refuse to run anywhere but on a machine GitHub made for the run.

What a person sees and does at a real prompt stays an expectation until somebody using the beta reports it, and the docs say that too.

### One administrator prompt

LongClaw asks for an administrator password for two things: replacing its own bundle, and linking the `longclaw` command. [ADR 0018](../adr/0018-the-app-replaces-its-own-bundle.md) requires one module to own both, and that stays true.

- **The module moves whole into the foundation,** in step 1.4, on macOS only and behind a Cargo feature, so an app that does not need the prompt does not compile it. The updater plugin and LongClaw's command install both call it there. It is not in the updater plugin, because the command install would then have to name the update path, which [ADR 0014](../adr/0014-one-optional-check-for-a-newer-longclaw.md)'s offline rule forbids.
- **The scripts stay a closed set:** replace a bundle, and link a command. A caller picks one and gives its paths. No caller can pass shell text, and no command exposes the module to the webview.
- **The caller supplies two things the foundation cannot know:** a way to run on the main thread, which keeps the foundation free of Tauri, and an optional sentence for the password sheet, which the module quotes itself. LongClaw's command install passes the one it uses today. The bundle replacement passes none and keeps macOS's own wording, as today.
- **LongClaw's command install stays in LongClaw:** its settings row, its choice of paths and its messages. Only the script it asks for lives in the foundation.
- **The release audit keeps one allowed file.** The rule that pins it to LongClaw's privileged module is pointed at the foundation's in the same PR, and at the installed package after step 2.4. LongClaw's own old path loses its exemption. The self-test proves the audit rejects a second script executor in LongClaw, in the terminal host, in another package, and in a file that only shares the module's name.

### Styles

- Each npm package with components ships one plain CSS file, which the app imports itself. There is no CSS injected at run time, so an app's content security policy does not have to loosen.
- Class names start with `ls-` and rules use a single class, so an app overrides one by importing its own stylesheet afterwards. Rules use tokens only, never a raw colour.
- LongClaw's rules for the parts that move leave its stylesheet in the same PR, so no rule exists twice.

### Commands, permissions and events

- A command that moves is renamed to its plugin's form: LongClaw's update check becomes `plugin:longshell-updater|check`. Arguments and answers keep their shape. Events move to a Longshell name in the same way.
- Each plugin defines one permission per command, and a default set for convenience. **LongClaw grants each command by name, never a default set,** because a default set could grow in a later version without LongClaw's list changing. Its description of what the webview may do is updated in the same PR.
- **The release audit moves with each extraction.** It pins LongClaw's permission list exactly, so the first plugin grant would fail it. Each extraction PR adds that PR's commands to the exact list, and nothing else. The audit keeps failing on any unlisted permission, on any plugin's default set, and on every permission of Tauri's own updater plugin, and its self-test proves each one. [ADR 0014](../adr/0014-one-optional-check-for-a-newer-longclaw.md) is amended to say so.
- **The audit's source scans follow the code.** They read only LongClaw's own source folders today, so moved code would leave them. They cover the packages folder from step 1.1, and the installed Longshell packages after step 2.4.
- The npm package holds the typed calls. LongClaw's single API module re-exports them, so its components and the tests that replace that module are not touched. The stubs behind the probes and audits, which answer commands by name, change to the new names.

### The demo app

- A small window that is not LongClaw and uses every plugin. It starts with the window plugin and grows with each one. It is a showcase, a starting point to copy, and what the automated tests drive.
- Test-only parts, such as the WebDriver server and a local update address, are compiled only into test builds.

### The public repository

- It is created once LongClaw and the demo app both run on all three plugins. It starts with a fresh history whose first commit names the LongClaw commit it came from.
- It is licensed MIT OR Apache-2.0. LongClaw stays MPL-2.0. Bundled fonts are LongClaw's and do not move.
- After the first release LongClaw depends on exact released versions, and the packages folder is removed here. A documented local override points LongClaw at a checkout for work on both. A PR that raises the version runs LongClaw's full gate.

### What the first release must include

The repository is not announced, and step 2.3 is not done, until each of these exists and its check passes. Every check runs in CI on macOS, Windows and Linux unless it says otherwise.

| Deliverable | What it must contain | Done when |
| --- | --- | --- |
| Getting-started guide | Every step from an empty Tauri app to a running one that uses all three plugins, including permissions and styles | A job follows the guide's own commands and code from an empty folder, using the release candidate packages, and the resulting app launches |
| Plugin guide | How to write a plugin with a Rust half and a React half: commands, permissions, the `unsupported` error, styles, and tests on three systems | Its example plugin is kept in the repository, the guide's code is taken from it, and it builds and passes its tests |
| Platform labels | For each package, _supported_ or _beta_ on macOS, Windows and Linux, what beta means, and any limits | The labels come from one file. A check (on one system) fails if a package has no label for a system, or if its README or the docs disagree with that file |
| Bug report template | Required fields for the system and its version, the Longshell version, the package, what happened and the steps. On Linux it also asks for the distribution and desktop | A check (on one system) fails if a required field is missing or optional. It ships with the repository in step 2.2, so feedback has somewhere to go from the start |
| Packages | Every crate and npm package at one version, with the license and a README | One release action, given one version, publishes every package. Running it again after a partial failure publishes only what is missing. Then the demo app builds and launches from the published packages rather than local paths |

## Testing Decisions

A good test here checks what an app or a person can observe: the file on disk, the window's place, the colour drawn, the version that launches. It does not check which internal function ran.

**Who tests what.** A package tests only its own generic behaviour and public API. LongClaw tests what it builds on top. When code moves, each of its tests is sorted into one of three groups:

- **Generic:** it moves with the code, rewritten without tickets or projects.
- **LongClaw's own:** it stays, updated to run against the package's API.
- **Both:** it is split. If moving the generic half leaves LongClaw behaviour uncovered, LongClaw gets a new test in the same PR.

Each extraction PR lists where every moved test went, so coverage cannot disappear quietly.

| Area | The package tests | LongClaw tests |
| --- | --- | --- |
| Foundation | Writes landing inside the replace, one or several, are kept and reported as a conflict | That conflict becomes the ticket conflict and its banner, which names the recovered file that holds the first save |
| Window | A saved frame is restored, and moved when its display is gone | The existing window file is still read; zoom is saved in device preferences |
| Theme | Tokens merge, gaps and faint text fail the build, the picker works by keyboard | Status, priority and label colours; the theme follows the open project |
| Updater | Check, download, refuse, install, the app's restart check is obeyed, and saves and restarts overlap safely | A ticket being saved refuses the restart, and one saved during the install is on disk after it; the command install still works through the shared prompt; LongClaw's wording and links |

**Automatic checks, accepted when** the local update server, which records every request, shows:

| App's setting | Person's choice | The app opens having never checked, then a day passes on the test clock | _Check now_ |
| --- | --- | --- | --- |
| Not configured | Not shown | No request | One request |
| Off | Not shown | No request, even when the webview asks for a scheduled check | One request |
| On | Off | No request | One request |
| On | On | One request on opening and one after the day | One request |

With both on, five more cases are tested:

- **A failed check, then the same session:** no second request before a day has passed on the test clock, exactly one when it has, and _Last checked_ is unchanged until one succeeds.
- **A failed check, then a relaunch within the day:** one request.
- **A successful check, then a relaunch within the day:** no request, and _Last checked_ still shows the successful one.
- **A successful check at 09:00, a failed _Check now_ at 10:00, then a relaunch at 10:05:** no request on opening, _Last checked_ still shows 09:00, and one request at 09:00 the next day.
- **Automatic checks turned off by the person, the due time passes, then turned on again:** no request while off, and one when turned on.

**LongClaw's startup is tested separately.** Counting requests would not notice one sent too early, so a test holds the first paint and the first idle callback in turn and sees no check before both have happened, as ADR 0014 requires.

LongClaw also keeps its own network audit phase, which runs with automatic checks off and must stay silent.

**The three seams**, agreed on 2026-12-27:

1. **The demo app, driven as a person would use it**, on macOS, Windows and Linux. This is the only new seam. It moves and relaunches the window, zooms, switches theme, and updates itself from an older build to a newer one served locally and signed with a key made for the test. It also makes an update fail and checks what is left. On macOS and Linux, and on Windows when the installer never starts, the old version still launches. On Windows after the installer has started, the result is the one _A Windows installer that fails late_ describes. Tauri documents WebDriver testing for all three systems.
2. **LongClaw's own suite and gate**, including the update probe, header probe, keyboard audit, theme matrix, startup budgets and release audits. Command names, class names and imports in tests and stubs may change. What a test expects a person to see may not; if it has to, the extraction changed behaviour, and that is a finding rather than a test to update. The exceptions are the four in _What changes in LongClaw_.
3. **Each package's public API**, for what a running app cannot trigger reliably: a write inside the replace, a full disk, a refused swap, a failed download, a day passing. Most hooks for these exist today (the fake updater, the test clock, the hook before the swap) and move with the code. The hooks before a file is put back and around the restart hold are new.

**Where they run.** Package tests run on all three systems for every PR, from the foundation step (1.1) on. The one exception is the tests of an npm package's React components, which need LongClaw's `node_modules` and run in CI on Linux alone. The demo app's tests join them in step 1.2, which creates the demo app with the window plugin. Linux means Ubuntu; other distributions are best effort. LongClaw's gate stays on macOS. Nothing on Windows or Linux waits for a person.

**What automation will not show:** how things look and feel, differences between Linux desktops, and the permission prompts and unsigned-app warnings Windows shows. That is why both are labelled beta. A plugin leaves beta on a system once real users have confirmed it there and no serious bugs are open.

Prior art: the storage integration tests that write inside the save window, the bundle replacement tests and update probe, the fake updater suite, the token and contrast guards, and the probes' self-tests that break the build on purpose.

## Out of Scope

- Terminals (LC-332e), app shell and layout (LC-333f), local-first file handling (LC-334u) and diagnostics (LC-335b).
- LongClaw on Windows and Linux (LC-336c).
- Notifications, file explorer, git and diff, rich editor and in-app browser.
- An app shell that assembles the window from plugins, or loads plugins at run time.
- Any change to what LongClaw looks like or does, other than _What changes in LongClaw_.
- LongClaw's command-line install (other than the shared administrator script it runs), preferences document and attachments.
- A documentation website, a project generator, and mobile.
- A stable `1.0`.

## Further Notes

- **Biggest risks,** in the order they arrive: proving the conditional replace on Windows, the nested theme aliases, and a real update test on three systems. Each belongs to a different step, so none hides behind another.
- **The foundation step is more than a move.** If proving Windows and Linux makes it too large for one review, step 0.4 should split it: extract on macOS first, then add the other two before the window plugin starts.
- **Needs the maintainer:** reserving the `longshell` npm organization (the `longpackai` GitHub organization exists), and the publishing accounts for crates.io and npm. Trademarks have not been checked. Whether to buy a Windows signing certificate can wait for feedback.
- **LongClaw's website does not change.** It may not claim Windows or Linux because Longshell runs there.
