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
    .add_to(tauri::Builder::default())
```

The hosts given to `new` are every host an update may be asked of or
downloaded from. `add_to` adds Tauri's own updater as well, so do not add that
yourself. Then grant the commands the window calls, each by name, in the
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
of the app that cannot install an update: on Windows so far, on Linux a copy
that does not run out of an AppImage, and a development build on every system.
Those last two also report their state as `unavailable` and make no request.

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

The checkbox for automatic checks is shown only when the app turned them on.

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
