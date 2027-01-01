# @longshell/updater

The window's half of updates for a desktop app. The other half is the Tauri
plugin `tauri-plugin-longshell-updater`, which asks the update server, checks
the signature and installs. There are three parts here, and an app takes the
ones it wants:

- **Typed calls** to the plugin's commands.
- **The schedule** for automatic checks.
- **An update pane** for React, with its styles.

No call takes an address, a key or a file. The app sets those in Rust.

## Set up the plugin

```rust
tauri_plugin_longshell_updater::Builder::new(APP, &["updates.example.com"])
    .update_address("https://updates.example.com/latest.json")
    .public_key("…")
    .automatic_checks(true)
    .download_page("https://example.com/download")
    .add_to(tauri::Builder::default())
```

The hosts given to `new` are every host an update may be asked of or
downloaded from. `add_to` adds Tauri's own updater as well, so do not add that
yourself. `download_page` is where a person downloads the app from. On Windows the pane
shows it beside _Restart to update_, for the reason under
[Limits on Windows](#limits-on-windows). `allowed_hosts()` and
`leftover_names()` read back what the builder was given, for a test in the app
that holds them. Then grant the commands the window calls, each by name, in the
app's capability: `longshell-updater:allow-status`, `allow-check`,
`allow-next-check`, `allow-download`, `allow-install`,
`allow-open-download-page` and `allow-open-release-notes`.

## Call it

```js
import { Channel, invoke } from "@tauri-apps/api/core";
import { createUpdater } from "@longshell/updater";

const updater = createUpdater({ invoke, Channel });

const status = await updater.status(); // makes no request
const checked = await updater.checkNow(); // always makes one
await updater.download((frame) => {}); // the first press: fetch and verify
await updater.install(); // the second press: install and restart
```

A call that fails rejects with the plugin's error. `failureReason(error)` gives
one of `UPDATE_FAILURE_REASONS`, and `isUnsupported(error)` is true for a copy
of the app that cannot install an update: on Windows a copy that does not run
from the folder its own installer put it in, on Linux a copy that does not run
out of an AppImage, and a development build on every system. Such a copy also
reports its state as `unavailable` and makes no request.

If the app refuses a restart, from the check it gave the plugin with
`restart_check`, `refusedByApp(error)` gives the reason the app wrote. The
pane shows it.

## Check automatically

Automatic checks are off unless the app turned them on in Rust. When it has,
a person can still turn them off, and the app stores that choice and the time
of the last successful check wherever it stores its settings:

```js
import { createSchedule } from "@longshell/updater";

const store = {
  readAutomatic: () => settings.automatic,
  writeAutomatic: (on) => (settings.automatic = on),
  readLastSuccess: () => settings.lastSuccess, // milliseconds, or undefined
  writeLastSuccess: (at) => (settings.lastSuccess = at),
};

const schedule = createSchedule({ updater, store, onStatus: show });
schedule.start();
```

`start()` waits for the first paint and then the first idle moment before it
asks the plugin anything. The plugin decides whether a check is due: a day
after the later of the last success and the last attempt since the app
opened. The schedule sets a timer for that moment. A check that fails is quiet.
Call `schedule.reschedule()` when the person changes their choice.

The schedule also asks the plugin again each time the window is shown again
or takes the keyboard, since a timer may not count the time a machine was
asleep. Asking makes no request. A check is made only if one is due.

## The pane

```js
import "@longshell/updater/styles.css";
import { UpdatePane } from "@longshell/updater/react";

<UpdatePane
  updater={updater}
  status={status}
  onStatus={setStatus}
  store={store}
  onScheduleChange={schedule.reschedule}
/>;
```

The styles read the tokens of `@longshell/theme`, so import them after it.
Every rule is one class that starts with `ls-updater-`.

The pane's words are English by default. Pass `wording` to change them,
`classes` to draw its buttons as the app's own, and `renderNotes` to draw the
release notes, as Markdown for example. Pass `savesRunning` and the pane holds
_Restart to update_ while a save is running, and says why. The plugin refuses
that restart whatever the pane is told.

The pane does one thing at a time. While a check, a download or a restart
runs, its other buttons are held: they keep their place in the Tab order, and a
press does nothing. A held button carries the class `ls-updater-held`, for an
app that draws the buttons as its own. An automatic check that ends during a
download or a restart changes nothing the pane shows until that work ends. The
version the person pressed for is the one that is kept, under its own name, and
the next check offers the newer one.

The checkbox for automatic checks is shown only when the app turned them on.

## Limits on Windows

**The app closes while it updates.** Windows cannot replace a program that is
running, so the update is an installer. It starts, the app ends, the installer
replaces the files and opens the new version. If the installer then fails, the
app is not there to say so, and the old version does not always survive. This
is less than the plugin does on macOS and Linux.

What is there after an update that failed, for each installer type. Each row
is what the demo app's tests see on Windows with real installers:

| What happened                                                                              | NSIS (`-setup.exe`)                                          | MSI                                                                                                     |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Windows did not start the installer                                                        | The app is still open, and saves                             | The same                                                                                                |
| The installer stopped before it changed anything, as when it is cancelled                  | The old version is there, and opens when the person opens it | The same                                                                                                |
| The installer failed with some files replaced                                              | **No version opens.** Install the app again                  | The old version is there, and opens when the person opens it: Windows Installer puts the old files back |
| The same, on a computer whose administrator turned that off (the `DisableRollback` policy) | Does not arise                                               | **No version may be left.** Install the app again                                                       |

**The app does not come back by itself after a failure.** The tests open it by
hand, and the pane says to try that before installing again.

Everything that was saved before the restart is on disk in every row, and is
there when the app is installed again.

**Nothing else is promised.** These were not tested:

- a power cut, or an installer that somebody ends. Either type may leave no
  version that opens;
- any other failure of an MSI;
- what Windows' permission prompt does when a person says no. With an NSIS
  installer that needs an administrator the app is expected to stay open, and
  with an MSI it is expected to have closed already. The tests run where
  Windows never asks.

**To recover, install the app again from its download page.** Set
`download_page`, and the pane shows the address before _Restart to update_ is
pressed, since the app may not be there afterwards. The installer that was
downloaded is not the way back: it stays in a new folder in the person's
temporary files, where Windows may clear it. The plugin neither moves it nor
removes it.

An update can also be refused before anything is installed:

- **The installer must be of the type the app was installed with.** An update
  server can offer the other one. It is thrown away after the download, and
  the restart is not offered. List both types in the manifest, as
  `windows-x86_64-nsis` and `windows-x86_64-msi`, if the app is given to
  people as both. An installer inside a `.zip` is refused too.
- **The person's folder for temporary files must be inside their own
  folder,** as it is unless somebody moved it. The installer is written there
  after its signature is checked and before Windows runs it, and in a folder
  that other people can write to, one of them could change it in between.
- **A save that is running refuses the restart,** and so does the app if it
  says no. New saves are refused from then until the app ends, so a save made
  while Windows asks for permission is refused.

**A program that already runs as the same person can still change the
installer** after its signature is checked and before Windows runs it. For an
app installed for one person this gives it nothing new, since it could change
the app itself. For an app installed for everybody, such as one from an MSI, it
could not: that app is in `Program Files`. There it could put its own installer
in the place of the real one, and if the person says yes to Windows' permission
prompt, that installer runs with an administrator's rights.

The plugin accepts this limit. It could hold the file open so that nothing else
can write to it, but that would not stop such a program, which can usually
change the running app instead, or ask for the permission itself at any time.
If your app is installed for everybody, sign its Windows installers with a
code-signing certificate (Authenticode). Windows' prompt then names you as the
verified publisher, and an unsigned file put in the installer's place does not
show that name. This helps only a person who reads the prompt.

A window that is moved while Windows asks for permission may come back at its
earlier place.

A copy of the program in any folder but the one its installer put it in reports
its updates as unavailable, because the update would replace the installed copy
and not that one.

## Limits on Linux

An installed app on Linux is one AppImage file, and an update replaces that
file with one rename. Nothing asks for a password. The install fails, and the
old version stays as it was, when:

- the AppImage's folder cannot be written to, or its volume is read-only or
  has no room for a second copy;
- the AppImage belongs to someone else, even in a folder both may write to. A
  new file belongs to whoever makes it, so replacing it would change its
  owner. This holds for the administrator too;
- the AppImage has an access list (`setfacl`). With one, the permissions the
  file shows for its group are the most the list may give, and a new file
  with those permissions and no list would give them to the group itself;
- the AppImage's folder gives every new file an access list (`setfacl -d`)
  that has more in it than the owner, the group and everyone else. The new
  file would have that list, which may let in people the old file did not.
  Moving the AppImage to a folder without such a list lets it update;
- the file is no longer at its path, or is no longer an AppImage.

A read-only AppImage that the person owns is replaced, and the new one is
read-only too: its write permission guards what is in the file, and the update
puts a new file at the name without writing into the old one.

The new file has the old one's owner, its group, and its permissions for the
owner, the group and everyone else. Where the person is not in the old file's
group, the new file is in another group. That group is given no permission at
all, and everyone else keeps only what the old group had as well, so nobody
but the owner can do to the new file what they could not do to the old one.
Extended attributes and the set-user, set-group and sticky marks are not
carried over.

## Tests

```sh
npm test                 # the calls, the schedule and the words
```

The pane's tests need React and a page. They are in `tests/dom`, and an app
that has both runs them with Vitest.
