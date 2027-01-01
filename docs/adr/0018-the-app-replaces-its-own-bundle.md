# The app replaces its own bundle; the updater plugin only fetches and verifies

**Status:** accepted on 2026-10-29, amending D2 of
[the auto-update spec](../specs/LC-256a-auto-update.md), which gave
`tauri-plugin-updater` "the in-place install", and narrowing
[ADR 0014](0014-one-optional-check-for-a-newer-longclaw.md)'s description of
what the plugin does. Written for
[LC-267r](../../.longclaw/tickets/LC-267r/ticket.md); the design is
[its spec](../specs/LC-267r-update-never-deletes-the-app.md).
Amended on 2026-11-20 by
[LC-285r](../../.longclaw/tickets/LC-285r/ticket.md)
([its spec](../specs/LC-285r-install-the-command-with-an-administrator-prompt.md)):
the administrator prompt moves to a shared privileged module with a closed set
of fixed scripts, so installing the `longclaw` command can use it too. See
[_The amendment_](#the-amendment-one-privileged-module-not-one-privileged-script).

The updater plugin keeps the check, the download and the minisign
verification. **Putting the verified bytes where the bundle is becomes
LongClaw's**, under one rule: at every instant a launchable LongClaw is at the
path the person installed it to. The new version is unpacked beside the old one
on the same volume and the two exchange names in one atomic rename
(`renamex_np` with `RENAME_SWAP`); the old version is deleted only after the
exchange has succeeded.

## Why D2's reason does not cover the replacement

D2 kept the install in the plugin because minisign verification and bundle
replacement are a security-critical path, and a second implementation is what
[ADR 0011](0011-cli-is-the-creation-surface-agents-use.md) exists to avoid.
That reason holds for the half that decides **whether to trust the bytes**, and
this decision leaves it where it was: nothing here fetches, verifies or
re-verifies anything, and the replacement accepts only the bytes the plugin's
`download` returned after its own signature check.

It does not hold for the half that **moves directories**. That half has a
safety property the plugin's 2.11.0 macOS install does not have, and an
upstream fix to it would close one of the three ways it loses the bundle and
leave two:

1. the second rename fails after the first moved the bundle into a `TempDir`,
   which then drops and deletes it;
2. the administrator path runs `rm -rf <bundle> && mv -f <new> <bundle>`, so a
   cross-volume `mv` that fails partway leaves nothing;
3. the process dies between the two movements, leaving the old bundle orphaned
   in `TMPDIR`.

`Update::install` is the plugin's only entry point and its backup never escapes
it, so there is no seam to fix this from outside. Carrying a fork was
considered and refused: it is a second implementation of the *whole* plugin,
which is the thing D2 was avoiding. Owning the one movement is the smallest
implementation that has the property.

## What the replacement may do, exactly

- **One module.** The replacement and the launch-time sweep of its leftovers
  live in one backend module. It names no Tauri type and no plugin type; it is
  given bytes and a bundle path. The updater adapter is its only caller, and
  `lib.rs` its only other reference, to run the sweep after first paint.
- **Only the bundle's own folder.** It writes inside the bundle's parent, and
  only under staging and backup names derived from the bundle's own name. The
  sweep deletes those names and no others.
- **No network, and no new crate.** It reads bytes it is handed. The archive
  crates and the AppleScript crate it uses are the ones the plugin already
  compiles in, declared at the plugin's own features; a trial declaration on
  2026-10-29 left the resolved crate graph identical and the release audit
  clean.
- **No process launch.** The plugin `touch`es the bundle with a child process;
  the release audit forbids `Command::new` in shipped source, and the
  replacement sets the bundle's timestamp with a direct call instead.
- **One privileged script, and only when it must.** When the bundle's folder
  cannot be written without an administrator, one AppleScript prompt runs a
  fixed script that copies the new version beside the bundle before anything
  is moved, gives that copy the replaced bundle's owner and group, then
  renames, then deletes — never `rm` first. It is the only privileged
  execution in the app.

## The gates this changes

The release audit's source scan gains two rules, each with a `--self-test` case
that must go red:

- `osakit::` may appear in the replacement module and in no other shipped Rust
  file, in the shape the HTTP client is already held to one file. Today the
  AppleScript path is inside the plugin and no rule needs to see it; once it is
  in LongClaw's own source, a second caller would otherwise be invisible.
- The replacement module joins the update path's names: no file outside the
  update modules and `lib.rs` may name it, so ADR 0014's offline invariant —
  no existing code path reaches the update path — covers it.

No other gate changes. The network-capable crate allowlist, the frozen crate
set, the binary audit's symbol and framework sets and the runtime network audit
are unaffected, because nothing here can reach the network.

## The amendment: one privileged module, not one privileged script

LC-285r gave the app a second thing it cannot always do with the person's own
rights: link the bundled `longclaw` into `/usr/local/bin`, which a fresh Apple
Silicon Mac does not have or leaves owned by root. The choice was a second
prompt beside this one or one prompt shared by both. Two would be two sets of
quoting, two hops onto the main thread and two readings of what a cancel looks
like — exactly the drift a single rule exists to prevent — and a second caller
of `osakit` is what the rule above was written to make visible, not to permit.

So the rule **"one privileged script … the only privileged execution in the
app" becomes: every privileged execution is one of the fixed scripts in the
privileged module.**

- **One module owns the prompt** — `privileged.rs`, the file the release
  audit's rule is keyed on. It holds the AppleScript and shell quoting, the hop
  onto the main thread, and the scripts themselves. A caller names a script and
  the paths it acts on; it never hands over a shell string. Adding a script is
  a change to that one module, read in one place.
- **The scripts are a closed set.** Replacing the bundle (this ADR's script,
  moved unchanged) was the first; linking the command is the second, added by
  LC-285r. Anything else the app might want to do as root is a new decision,
  not a new call.
- **The prompt reports what happened.** Succeeded, cancelled, refused, or
  failed with the script's exit status and reason, so neither caller reads
  AppleScript's prose to tell a person's choice from a failure.
- **What the replacement may do is otherwise unchanged.** Its script, its
  order (copy beside, own, rename, delete last), its one folder and its sweep
  are as above. Only where its prompt comes from changes.

This supersedes two statements above, which are left as accepted: the last
sentence of _One privileged script, and only when it must_, and the first rule
under _The gates this changes_, whose `osakit` rule now names the privileged
module rather than the replacement module (and whose remark that the
AppleScript path is inside the plugin predates both). The release audit's rule
and its `--self-test` cases follow the module, and a module of that name in any
other folder is no way round it. The update-path naming rule is unaffected: the
command install is to name the privileged module, never the bundle replacement,
so ADR 0014's offline invariant still covers the update path alone.

**Amended 2026-12-27, for [LC-319p](../../.longclaw/tickets/LC-319p/ticket.md).**
The updater moves into a Longshell plugin and the command install stays in
LongClaw, so the module both call moves to the package both use: Longshell's
foundation crate. It is not in the updater plugin, because the command install
may not name the update path. From the PR that moves the module (LC-319p step
1.4a, ahead of the updater's own extraction), this replaces two statements in
the amendment above:

- that the module holds the hop onto the main thread. The caller supplies it,
  because the foundation does not depend on Tauri. The caller also supplies the
  password sheet's sentence, if it has one: the command install does, and the
  bundle replacement still has none.
- that the file the release audit's rule is keyed on is LongClaw's
  `privileged.rs`. It becomes the foundation's, and LongClaw's own path loses
  its exemption.

The rest stands: one module owns the prompt, its scripts are the same closed
set, and nobody hands it a shell string.

## Consequences

- A plugin bump no longer changes how the bundle is replaced, but must still be
  read: the replacement keeps the plugin's archive layout rule (the first path
  component is the bundle and is stripped), and a change to the archive format
  would need the replacement to follow.
- The administrator path keeps one residual window, a dead process between two
  renames in the same folder. It leaves the old version beside the bundle under
  a name the sweep collects, not an empty Applications folder.
- A pull request restoring the backup in the plugin's second rename is offered
  upstream as a courtesy. LongClaw does not wait for it.

**Amended 2026-12-30, for LC-319p step 1.4c.** `bundle_replace.rs` is the
Longshell updater plugin's file now (`packages/tauri-plugin-longshell-updater`),
with its tests. Its order and its rules did not change. The names of what an
interrupted install leaves are the app's to give, and LongClaw gives the ones it
has always used, so a launch still sweeps what an older version left.

**Amended 2026-12-30, for LC-319p step 1.4d.** The same rule holds on Linux,
where an installed app is one AppImage file: at every instant a launchable app
is at the path the person keeps it at. The plugin's `appimage_replace.rs` owns
that movement, for the reason this ADR gives for macOS. Tauri's own install
renames the running AppImage into a temporary folder and then writes the new
one at its path, so a write cut short leaves part of a file where the app was.

- **The order.** The verified bytes are refused unless they start as an
  AppImage does. They are written to a new file beside the old one, in the
  same folder and so on the same volume, under a name derived from the
  AppImage's own. That file is given the old one's permissions and made
  durable, and one `rename` puts it at the AppImage's path. Nothing is moved
  away first and nothing is written in place. The running app holds the old
  file open and is not disturbed.
- **Where it refuses,** leaving the old file as it was and nothing beside it:
  a folder the person cannot write to, a read-only volume, no room for a
  second copy, a volume that cannot hold the permissions, an AppImage that
  is no longer at its path, a file there that no longer starts as an AppImage
  does, an AppImage that belongs to someone else, one with an access list, or
  a folder that gives the new file one. There is no administrator
  prompt on Linux, and the privileged module is still compiled for macOS alone.
- **Someone else's AppImage is left alone** (added in review). A new file
  belongs to whoever makes it. In a folder two people may both write to,
  replacing the other's AppImage would make it this person's and drop its
  group, its access list and its extended attributes. The spec does not speak
  to this, so the plugin refuses, the administrator included. Carrying the
  owner over would need the rights of an administrator.
- **A read-only AppImage of the person's own is replaced, and the new one has
  the same permissions.** A file's write permission guards what is in it, and
  nothing is written into the old file. Which file the name leads to is the
  folder's to allow.
- **What the new file has of the old one's** (added in review). Its owner,
  since someone else's is refused. Its group, where the person belongs to it.
  Its permissions for the owner, the group and everyone else, without the
  set-user, set-group and sticky marks. A new file is given the group of the
  process or of its folder, so without this the group's permissions would
  land on another group. It is given before any byte is written, while only
  its owner can read the file, and the permissions are set last. Where the
  old group cannot be given, every permission of the group is taken off the
  new file, reading and running as well as writing: the group it has is one
  the old file gave nothing to. Everyone else then keeps only what the old
  group had as well, because the old group's members are now among everyone
  else. So nobody but the owner can do to the new file what they could not do
  to the old one. Extended attributes are not carried over.
- **An AppImage with an access list is left alone** (added in review). With a
  list, the permissions a file shows for its group are the most the list may
  give: a `0755` file on which one more user may write reads `0775`. A new
  file with those permissions and no list would let the group itself write
  to the program. The list is not carried over, and no smaller permission is
  certainly the group's own without reading the list, so the plugin refuses.
- **So is an AppImage in a folder that gives every new file an access list**
  (amended 2026-12-31; until then the case was not looked at). The old file
  may have no list, because it was moved in or the folder's list came later.
  The new file would have one, and its permissions would be the most that list
  may give, so a user the list names could write to a program they could not
  write to before. The new file is asked for a list once it is whole and has
  its permissions. If it has one, or cannot be asked, it is removed and the
  update refused, before anything is put at the AppImage's path. A folder's
  list of the owner, the group and everyone else alone gives a new file no
  list and stops nothing. Taking the list off the new file
  instead would set aside a rule the folder's owner made, so the plugin does
  not.
- **Which copy.** A process is an installed AppImage only if `APPIMAGE` names
  an AppImage file and the process is running from inside `APPDIR`. Both are
  handed on to child processes, so a development build started from another
  app's AppImage is not taken for one. A copy from a `.deb`, an `.rpm` or a
  bare binary cannot update itself: its updates are unavailable and it makes
  no request. Tauri's own `.deb` and `.rpm` installs start a package manager
  as an administrator, and none of that is reachable here.
- **The sweep** removes that one kind of file at launch, by the same naming
  rule as on macOS.

The release audit's rules are unchanged: the module launches no process, names
no network type, and is not compiled into LongClaw, which is built for macOS.

**Amended 2026-12-31, for LC-319p step 1.4f.** This rule does not hold on
Windows, and the plugin does not claim it there. Windows cannot replace a
program that is running, so the app has to end before its files are replaced,
and an installer does that. Tauri's own install starts it. The plugin owns what
is decided before that (`windows_install.rs`): that this copy is the one its
installer recorded, that the verified file is an installer of the same type,
and that it is written where no other person can write. A program that already
runs as the same person can still change the file before it is started. Where
the app is installed for everybody, that program could not change the app, and
a changed installer would run as an administrator once the person says yes to
Windows' prompt. The plugin does not prevent that, and from 2027-01-01 it is an
accepted limit: holding the file open would not stop a program that can usually
change the running app instead, or put up a prompt of its own, and it would
mean keeping a copy of Tauri's launch code. Signing the installers of an app
that is installed for everybody is what the README asks for, because the prompt
then shows who made the real one. The plugin also owns the order,
which is to hold saves off, ask the app again, make the last writes, and then
start the installer. What a failed installer leaves is in
[ADR 0014](0014-one-optional-check-for-a-newer-longclaw.md), amended the same
day, and for each type and case in the README of `@longshell/updater`.
