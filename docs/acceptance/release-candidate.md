---
title: "Release-candidate build"
product: LongClaw
status: active
milestone: "M6 — Release candidate"
---

# Release-candidate build

Step 16b promotes the pilot-build checklist into the release-candidate gate. A
release candidate is the exact source revision, app bundle, DMG, reports, and
known-issues list that Step 17 accepts or rejects.

This document is the gate: what every candidate must record and prove. What a
particular candidate actually measured goes in its own dated record beside this
file, so the checklist and the evidence stop changing for each other's reasons.

| Candidate                                                                                                             | Record                                                             |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 2026-08-04, `implement/step-16b-release-hardening`                                                                    | [release-candidate-2026-08-04.md](release-candidate-2026-08-04.md) |
| 2026-08-04, `implement/step-17-final-acceptance` — the Step 17 pass over the same gate                                | [final-acceptance-2026-08-04.md](final-acceptance-2026-08-04.md)   |
| 2026-08-05, the same branch rebuilt at the final commit — DMG produced, startup measured, the network audit harnessed | [final-acceptance-2026-08-05.md](final-acceptance-2026-08-05.md)   |
| 2026-08-05, the packaged-install pass against that build — the last blocker, and the signing defect it found          | [clean-machine-2026-08-05.md](clean-machine-2026-08-05.md)         |
| 2026-09-11, the signed and notarized first-launch pass (LC-47)                                                       | [signed-notarized-2026-09-11.md](signed-notarized-2026-09-11.md)   |
| 2026-09-14, **the 0.1.0 release** — the artefact published to longclaw.io and GitHub (LC-234i)                       | [release-2026-09-14.md](release-2026-09-14.md)                     |

The § Accessibility report below is no longer entirely a manual pass. Its first,
second, third, seventh and eighth rows are automated by `npm run a11y:audit`
against the real `App` in WebKit — see
[plan 41](../plans/completed/41-accessibility-audit.md) for what that does and
does not prove. The two VoiceOver rows stay manual, because they are about what a
screen reader says.

## Build identity

Record these before any manual checks:

| Field                     | Value                                                                        |
| ------------------------- | ---------------------------------------------------------------------------- |
| Source revision           |                                                                              |
| Branch                    |                                                                              |
| Build command             | `npm run build:app`                                                          |
| App bundle                | `apps/desktop/src-tauri/target/release/bundle/macos/LongClaw.app`            |
| DMG                       | `apps/desktop/src-tauri/target/release/bundle/dmg/LongClaw_0.1.0_<arch>.dmg` |
| macOS build machine       |                                                                              |
| Oldest supported test Mac |                                                                              |

The release build is not valid unless `npm run verify` and
`npm run build:app` both pass from a clean checkout at the recorded revision.
When a surface, comparator, selector, row, lane, or theme token changed since the
last candidate, also run the relevant interaction trace and quote the p95
numbers.

## Automated gate

Run from the repository root:

```sh
npm run verify
npm run build:app
npm run release:binary-audit
npm run matrix
npm run a11y:audit
npm run perf:rust
npm run perf:board
npm run perf:list
npm run perf:startup
npm run audit:network -- -- --phase=offline   # then again with --phase=online
```

`audit:network` is in this list but is not unattended: it samples while a person
drives the app through § Security, privacy, and filesystem's step list, and it
records which steps were actually driven rather than assuming the list. A run
given `--duration` instead says in its own output that it covers launch and idle
only and is not the release pass.

`npm run verify` includes `npm --prefix apps/desktop run release:audit`, which
checks the part of the v0 privacy and filesystem boundary that automation can
hold:

- the shipped frontend source does not call browser network APIs;
- the shipped Rust source does not use direct HTTP clients or process launch;
- the app has no direct HTTP, filesystem, shell, analytics, or crash reporting
  dependency;
- **the update path is reached from two of LongClaw's files and no others** —
  `update.rs` gives the Longshell updater plugin LongClaw's names, hosts and
  pages, `lib.rs` adds it, and nothing else in the shipped source may name any
  of it. The path itself is that plugin's since LC-319p 1.4c
  (`packages/tauri-plugin-longshell-updater`): it decides, carries the decision
  out and replaces the bundle, and it is the one package that may name the
  path. It is held to the other lines here all the same — no HTTP client of its
  own, no process, no script executor;
- **the hosts the plugin is given are the sanctioned ones** — `ALLOWED_HOSTS` in
  `update.rs`, which the plugin refuses to ask or download outside of;
- **one file may name an HTTP client** — `github_client.rs`, which makes the star
  count's request (ADR 0015). The rule became narrower rather than wider: it used
  to say *no shipped Rust file*, and it now names the one that may, with every
  *decision* about the request in a file that may not;
- **the updater's configured endpoints name only the sanctioned hosts**, over
  `https`, and so do the star count's two constants in `github.rs`, which are
  read out of the source because the webview names no URL and there is no
  configuration entry to read;
- the single Tauri capability remains `main`;
- the explicit permissions are exactly `core:default`, `core:event:default`,
  `dialog:allow-open`, the window plugin's `longshell-window:allow-zoom` and
  `allow-restore-zoom`, and the updater plugin's seven, each by name:
  `longshell-updater:allow-status`, `allow-check`, `allow-next-check`,
  `allow-download`, `allow-install`, `allow-open-download-page` and
  `allow-open-release-notes`. A plugin's default set is refused, since it can
  grow in a later version — **and the commands of Tauri's own updater plugin
  are never granted and its npm package is never installed**;
- the CSP limits `connect-src` to Tauri IPC, and `img-src` and `media-src` to an allow-list that names no network host — the attachment scheme (LC-206), the asset protocol and `'self'`;
- the macOS bundle metadata and v0 support floor are present.

It also reads the **macOS host dependency graph** via `cargo tree`, so a
network-capable crate arriving transitively fails the gate. `Cargo.lock` is not
the right file for this: it is target-agnostic and lists crates macOS never
compiles.

**What the amendment changed here** ([ADR 0014](../adr/0014-one-optional-check-for-a-newer-longclaw.md),
LC-256a). The app now makes one optional update check, so a gate asserting *no
network at all* could only be deleted to go green — which is how a gate stops
watching. The forbidden-crate list became an **allowlist** instead, and it is a
stricter claim than the old one: every network-capable crate in the host graph
must arrive under `tauri-plugin-updater` and under nothing else — which itself
arrives under the Longshell updater plugin and nowhere else since LC-319p 1.4c,
so LongClaw no longer declares it and a second way to it is a finding. Two crates
predate the amendment — `tokio` and `socket2`, which arrive under `tauri`
itself — and are pinned to `tauri` rather than dropped, so the same crate
arriving under anything else is still a finding.

**What the second amendment changed** ([ADR 0015](../adr/0015-the-star-count-rides-the-update-path.md),
LC-257s). The star count is a second *caller*, not a second road: it uses the
`reqwest` the updater already compiles in, declared directly so the dependency
is visible rather than borrowed in silence. That moves one arrival of that crate
from under `tauri-plugin-updater` to under the app, which the ancestry rule would
otherwise read as a client arriving on its own. The rule was widened by exactly
one crate at exactly one place, and three controls were added to pay for it:
`reqwest` may only be declared with `default-features = false` and the updater's
own features; the **set** of network-capable crates in the graph must be exactly
the set that was there before, in both directions; and the app root admits a
crate only as a **direct** dependency, since it is the root of every ancestry and
"somewhere above" there would permit any depth.

`node scripts/release-audit.mjs --self-test` is the inversion: the allowlist must
go red on a graph in the pre-amendment shape, on one where a second
network-capable crate arrives on its own, on the client arriving under neither
root, and on its stack loose under the app rather than under the client — and the
frozen set must go red both on a crate it does not name and on one it names that
the graph no longer has.

`npm run release:binary-audit` is the other half and needs a bundle, so it runs
after `build:app` rather than in `verify`. It reads the shipped binaries'
symbols and linked libraries, and asserts controls — symbols that must be
_present_ — before believing any absence, so a probe that reads the wrong file
fails instead of passing.

**Binaries, plural: the bundle carries two.** `Contents/MacOS/` holds the window
and the `longclaw` CLI, because `tauri build` compiles every `[[bin]]` in the
crate and the bundler seals each one into the app — which is how installing the
app installs the command (LC-233). The CLI is a separate process and this audit
never once looked at it, so the no-network claim covered half of what shipped.
It is audited on the same terms now, with its own controls: no
`_FSEventStreamCreate`, because it starts no watcher, and a positive read of its
own `longclaw_desktop_lib::cli` symbols in place of it. Its presence and its
architecture are asserted too — an arm64 app beside an x86_64 command is a
command that will not run on the machine that just installed it — and
`codesign --verify --deep --strict` covers it as nested code, which is the
second reason it must be in `MacOS/` and not `Resources/`.

Neither can see the **webview**, which is network-capable by construction. The
CSP bounds it and the runtime network audit below verifies it, and a green audit
here is not a substitute for that one.

**That audit is now a run rather than a memory: `npm run audit:network`.** It
exists because the naive version of it is worthless — on macOS a WKWebView's
traffic belongs to WebKit XPC services that are reparented to launchd, so
`lsof -i -p <app-pid>` watches the one process that was never going to make the
call, finds nothing, and passes. The harness attributes those helpers by launch
window, proves the attribution by requiring them to die with the app, and reads
two probes whose blind spots differ: `lsof` names peers but can miss a connection
between samples, and `nettop` byte counters cannot miss traffic but never name a
peer. Counters that moved with no peer sampled fail the run rather than passing
it. Seven controls decide whether a silent result is evidence at all, and
`--self-test` injects a peer the run is required to catch.

**Three phases now, not two** (ADR 0014). The question is no longer "did
anything connect" but "did anything *else*":

- `--phase=offline` — the machine has no network. Nothing may connect, exactly
  as before.
- `--phase=automatic-off` — online, with *Check for updates automatically*
  turned off. Nothing may connect either, which is what records that the
  preference is honoured **before** the first request rather than after one.
- `--phase=online` — online, the check on. Exactly the update check may
  connect, and control **C6 requires that it did**: a silent online run is a
  run that watched nothing, and mistaking it for a clean one is precisely what
  this harness exists to prevent. Control C7 refuses a run that is not labelled
  with one of the three.

A peer counts as the sanctioned check only when all of three are true: it comes
from the **app's own process** rather than a WebKit helper, it is on 443, and
its address is one the allowlisted hosts resolve to. The process test is the one
that matters — ADR 0014 puts the request in Rust precisely so the webview never
gains a network capability, so the same peer from a helper is a finding.
`--self-test-classify` asserts that in both directions and needs no bundle.

What stays with a person: driving the app, and the offline half. The harness
samples; it does not click, and it says which steps it was actually driven
through.

One command deserves naming: **`open_ticket_file`**, behind the raw-file view's
`Open in editor` (D-54). It is not a shell: there is no `$EDITOR`, no argument
string, and no process launched from this app — it hands one file URL to
`NSWorkspace`, the same AppKit surface the watcher's wake observer uses, and
LaunchServices decides what opens it. Two things keep it inside the boundary the
list above draws. The webview sends a **ticket key**, never a path, and Rust
resolves it against the project already open and canonicalizes it inside the
tickets root (`storage::resolve_ticket_path`), so a surface with no filesystem
capability cannot acquire one by asking. And it grants no new Tauri permission,
which is why the pinned set is unchanged.

Two more do name a path: **`terminal_find_files`** and **`terminal_open_file`**,
behind ⌘-click on a file path in a terminal (LC-309v). The first answers only
whether each path is on this Mac, for a terminal the host holds; a page with one
can already type into its shell. The second hands a file to one of four code
editors by bundle id, through `NSWorkspace`, or shows it in Finder. It never
uses the app macOS would open the file with, so a script is text and not run.

One dependency deserves naming: **`tauri-plugin-fs` is compiled into the binary**
and cannot be removed, because `tauri-plugin-dialog` — the native folder picker —
depends on it. Nothing grants it a permission, so no `fs:` command is reachable
from the webview. The capability set below is therefore the filesystem boundary,
not the dependency list, which is why it is pinned exactly rather than loosely.

## Performance report

| Area                             | Budget / expectation                                                            | Evidence                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Startup                          | cold ≤ 1,500 ms, warm ≤ 750 ms, process start → first painted board             | `npm run perf:startup`, plus a clean-machine cold launch                      |
| Folder open                      | Step 4 folder-open budget                                                       | `npm run perf:rust`                                                           |
| Index build, 1,000 tickets       | ≤ 750 ms                                                                        | `LONGCLAW_PERF_TICKETS=1000 npm run perf:rust`                                |
| Index build, 5,000 tickets       | ≤ 2,500 ms                                                                      | `npm run perf:rust`                                                           |
| Board interaction, 5,000 tickets | p95 ≤ 50 ms **and** p50 ≤ 16 ms, and median within 4 ms of the 600-ticket floor | `npm run perf:board`                                                          |
| List interaction, 5,000 tickets  | p95 ≤ 50 ms **and** p50 ≤ 16 ms, and median within 4 ms of the 600-ticket floor | `npm run perf:list`                                                           |
| Search/filter                    | p95 ≤ 50 ms during the WebKit trace                                             | `npm run perf:board`, `npm run perf:list`, `npm run perf:rust`                |
| External-change visibility       | Step 4 external write → visible paint budget                                    | `npm run verify`, `npm --prefix apps/desktop run test:watcher`, WebKit traces |

Record **p50 as well as p95**. The p50 line is a Step 4 budget in its own right
(`docs/architecture-spike-report.md:80`) and it is the one that says whether an
interaction costs more than a frame; a candidate that quotes only p95 has not
reported against the budget.

**Quote `frame_ms` with any WebKit trace.** Both traces end in a timer scheduled
inside a `requestAnimationFrame` callback, so every number is quantized to the
animation-frame interval, and the budgets assume 16.7 ms at 60 Hz. A machine
that throttles the cadence — macOS Low Power Mode halves it — doubles every
number without a line of product code changing, and the 600-ticket floor
comparison will not catch it, because the floor moves with it. The harness
refuses to certify such a run, but read the number rather than trusting the
exit code.

Test at least one small project, one medium real project, and one 5,000-ticket
fixture. If a number is not collected, the candidate must name why it is not a
release blocker.

Every harness takes the size, so all three are one flag rather than a new
fixture: `LONGCLAW_PERF_TICKETS=<n> npm run perf:rust`,
`npm run perf:board -- --tickets=<n>` (and `perf:list`), and
`npm run perf:startup -- --project=<path>`. **State for each size whether the
project was real or generated.** A generated fixture has uniform titles, one
label and no history; it proves the app survives the size, not that it survives
what a real project of that size looks like.

## Accessibility report

Use [the accessibility foundations](../design/foundations/accessibility.md) for
the generated color and contrast baseline, then complete this manual pass against
the release app in light and dark appearance:

| Check                                                                                                      |
| ---------------------------------------------------------------------------------------------------------- |
| Keyboard-only create, select, edit, move, search, archive, undo, and retry                                 |
| Focus order matches visible reading order in board, list, panel, menus, palette, settings, and toasts      |
| Visible focus is present and not hidden by panels, overlays, or scroll containers                          |
| Buttons, menus, form fields, tabs, alerts, and status regions have useful accessible names                 |
| VoiceOver can identify the active row, ticket state, write status, conflict state, and degraded-file state |
| Contrast report has no failures                                                                            |
| Reduced motion preserves state changes without long or masking animation                                   |
| 200% zoom and larger text do not overlap or hide primary controls                                          |

Meaningful motion should remain short: it may call attention to a write,
selection, or freshness change, but it must not delay the user's next action or
be the only carrier of state.

## Install, upgrade, restart, and offline

Run on a clean macOS user profile or machine:

| Scenario                                           | Expected result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fresh install from DMG                             | App launches and reaches project selection without an account, key, or network                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| First project creation                             | Selected folder receives only `.longclaw/longclaw.yaml`, `.longclaw/AGENTS.md`, `.longclaw/CLAUDE.md`, `.longclaw/PROJECT.md`, and `.longclaw/tickets/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Upgrade over the previous candidate or pilot build | Known projects, star state, theme, and appearance preference survive                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Update through _Restart to update_                 | Install the previous release, then publish the candidate as the latest release, let the previous one find it and press _Restart to update_: the candidate relaunches with its window open, _Settings_ names the candidate's version, the last project reloads, `codesign --verify --deep --strict /Applications/LongClaw.app` passes, and `ls -a /Applications` shows no `.LongClaw.app.lc-update-*` or `.LongClaw.app.lc-previous-*` folder. This install is carried out by the **previous** release's code, so the candidate's own replacement (LC-267r) is first exercised by the next candidate's run of this row; record both versions. If it fails, mark the previous release latest again before anyone else updates |
| App restart                                        | Last project state reloads from disk and the registry remains valid                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Sleep/wake with the window focused                 | External edits appear without refresh or restart                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Folder move                                        | Project is marked unreachable, can be located again, and no unrelated folder is scanned                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Offline launch and edit                            | Local use works with Wi-Fi disabled and no account prompt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Command install on a clean Apple Silicon Mac       | On a Mac with no `/usr/local/bin`, from the first-launch dialog: press _Install_, check the macOS sheet reads "LongClaw wants to add the longclaw command to /usr/local/bin.", approve it, then, in a new terminal inside a project folder, run `longclaw ticket list` and see that project's tickets. Remove the link (`sudo rm /usr/local/bin/longclaw`) so the next two paths have something to install, and drive them from _Settings › Command line_. Press _Cancel_ on the sheet: "Nothing was installed.", _Install_ still offered and no `sudo` line; press _Install_ again and the sheet comes back. (From the first-launch dialog, closing it after a cancel raises the skipped toast.) Enter a wrong password until macOS gives up: "macOS did not accept an administrator password, so nothing was installed. …", the `sudo` line and _Try again_; press _Try again_ and the sheet comes back. If the wrong password shows anything else, the refusal code is not the one `longshell-core`'s `privileged.rs` assumes (-60005/-60007, checklist 3.3): "Nothing was installed." means macOS reported it as a cancel, and "LongClaw could not install the command, even as an administrator:" ends with the real code in brackets. Record which on LC-285r |

## Security, privacy, and filesystem checklist

| Check                  | Expected result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime network audit  | Offline and `automatic-off`: no connection at all during launch, project open, create/edit/archive/search or restart. Online: exactly the sanctioned update check to `github.com` or `objects.githubusercontent.com`, and at most one star-count request to `api.github.com` (ADR 0015), from the app's own process, and no other peer — and the check must be **observed**, not merely absent. `npm run audit:network` in all three phases, driven by a person                                                                                                                                                                                                         |
| Binary/package audit   | No analytics, telemetry, crash-reporting, shell, HTTP or filesystem plugin is directly configured. The updater is configured, and its client is the only network-capable dependency — the star count declares that same client and adds no feature to it (ADR 0015): the window imports exactly the socket API and the two network frameworks that path needs and no others, and **the CLI imports no socket call at all**. The bundle carries a non-empty updater public key, and the published manifest is signed by that key                                                                                                                                         |
| Tauri capability audit | Webview can use typed IPC/events and one native folder picker only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Filesystem scope       | App writes project data only under the user-selected `.longclaw/` tree and app state only in OS application support. One exception, and only when the user presses for it: `install_command_line` symlinks `/usr/local/bin/longclaw` at the app's own bundled CLI (LC-233). When that write is refused for want of rights, `install_command_line_as_admin` makes the same link through one macOS administrator prompt, running the fixed link script in `longshell-core`'s `privileged.rs` (LC-285r, ADR 0018 as amended): it may create `/usr/local/bin`, makes the link under a temporary `.longclaw.longclaw-*.tmp` name beside it and renames it in, and runs nothing else as root. Nothing else is written there, nothing is written there unasked, and a file the app did not create is never replaced, re-checked as root after the password. A second, when the user presses _Restart to update_: the new bundle is unpacked and the old one kept beside the installed app, under `.LongClaw.app.lc-update-*` and `.LongClaw.app.lc-previous-*`, and both are gone after the swap or at the next launch (ADR 0018) |
| Crash diagnostics      | No automatic crash upload; user-facing guidance names local stdout diagnostics and manual issue reporting                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Account boundary       | No local feature requires signup, network, cloud sync, or waitlist state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

For runtime network auditing, run the app with the machine offline first, then
repeat online — twice, once with the automatic check off and once with it on.
Tauri IPC over `ipc:` and `http://ipc.localhost` is expected. The only external
host expected anywhere is the update check, and only in the `online` phase.

```sh
npm run audit:network -- -- --phase=offline          # Wi-Fi disabled, then
npm run audit:network -- -- --phase=automatic-off    # online, the toggle off
npm run audit:network -- -- --phase=online           # online, the toggle on
```

**The doubled `--` is not a typo.** These wrappers delegate with
`npm --prefix apps/desktop`, which eats the first one, and a `--phase` that never
arrives is not an error: the run labels itself `unlabelled`, and the second run
overwrites the first one's record. `startup-trace.mjs` carries the same warning
for the same reason.

Each run prints its controls, its findings, and the steps it was actually driven
through, and writes the same as JSON under `apps/desktop/dist-network-audit/`.
Drive the app through the step list above while it samples; it does not click.
Run it on a quiet machine — it attributes WebKit processes by launch window, so
a browser started alongside it lands in the record.

Little Snitch or LuLu remain a legitimate second opinion, and a bare
`lsof -i -n -P` is the manual form. Neither is required if the harness run is
recorded, and the harness is preferred for one reason: run by hand against the
app's own PID, `lsof` reports nothing, because the webview's traffic belongs to
WebKit XPC services reparented to launchd rather than to the app.

## macOS signing and packaging

**The release is signed and notarized (LC-47).** The recorded pass is
[the 2026-09-11 record](signed-notarized-2026-09-11.md); the unsigned branch
below is kept because it is what every candidate through Step 17 shipped, and
because it is still what a build on a machine holding no certificate produces.

| Choice               | Release condition                                                                                                                   | Standing                                                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signed and notarized | A Developer ID identity and a notarization request are recorded                                                                     | **Taken.** `Developer ID Application: Sachin Jain (97864HG7U4)`, Team ID `97864HG7U4`; submissions `624c49b7-…` (app) and `84a73512-…` (DMG), both Accepted and stapled |
| Unsigned             | Release notes must state the Gatekeeper warning, why it is accepted, and how to open the app without weakening system-wide security | Retired. § _Opening the app the first time_ is deleted from the release notes rather than softened                                                                      |

**The committed `signingIdentity` stays `"-"`, and that is not a leftover.**
`npm run build:app` runs on every pull request that can affect the app, and on
`main` (`.github/workflows/ci.yml`), on a runner holding no certificate, and it
has to keep producing an _openable_ ad-hoc bundle. The release build overrides it
from the environment — `APPLE_SIGNING_IDENTITY`, which the bundler prefers over
the configured value — so nothing in the repository names an identity only one
machine holds. The release path is `npm run release:macos`; see the
[signing runbook](../release-signing-runbook.md).

**"Unsigned" means unnotarized, not unsealed, and the difference is still the
whole release.** An ad-hoc signature is what seals the bundle. Without it Tauri
leaves the bundle unsigned and only the linker's signature on the Mach-O, `Sealed
Resources` reads `none`, and macOS on Apple Silicon calls a quarantined copy
**"damaged"** and offers only _Move to Bin_ — unopenable by the person following
the instructions.

`npm run release:binary-audit` now fails on every state this section retires: a
signature that does not verify, a bundle that seals no resources, an authority
chain that is not Developer ID, a missing Hardened Runtime flag, a Gatekeeper
rejection, or a missing stapled ticket — on the DMG as well as the `.app`. Its
`--self-test` fails if an ad-hoc bundle passes any of them.

This is invisible on a build machine. A locally built app has never been
downloaded, so it carries no `com.apple.quarantine` attribute and Gatekeeper
never runs. `npm run release:gatekeeper-check -- --phase online|offline` writes
the attribute a browser would, follows the path a person takes — mount, drag the
app out, ask about **the copy** — and refuses to record a phase the machine
contradicts. The manual form of the attribute is:

```sh
xattr -w com.apple.quarantine "0081;$(printf '%x' $(date +%s));Safari;$(uuidgen)" <dmg>
```

**Expect one dialog, not none.** A downloaded app is quarantined and earns a
one-time confirmation however impeccable its signature. Notarization changes
which one: _"…downloaded from the internet. Are you sure you want to open it?"_
with _"Apple checked it for malicious software and none was detected"_ and a
highlighted **Open**, rather than _"Apple could not verify…"_ with **Move to
Bin** and a trip through System Settings.

The v0 bundle metadata lives in
`apps/desktop/src-tauri/tauri.conf.json`: product name, identifier, category,
copyright, minimum macOS version, icon, and short/long descriptions.

Sandboxing is not enabled for the v0 direct-distribution candidate. If the
distribution channel changes to require sandboxing, Step 16b is not complete
until a dedicated adapter proves security-scoped bookmark creation, resolution,
and stale-bookmark refresh for user-selected project folders.

## User documentation

The release candidate must ship or link the following user-facing material:

[**The user guide**](../user-guide.md) is the user-facing document and covers all
five topics. The rows below name where each is specified in full, for a reader
who needs the detail behind it.

| Topic                                                                              | User-facing                                                                 | Specified in                                                      |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Project folder layout and owned files                                              | [User guide § 1](../user-guide.md)                                          | [File format](../file_format.md)                                  |
| The ticket file                                                                    | [User guide § 2](../user-guide.md)                                          | [File format](../file_format.md)                                  |
| Backups and version control                                                        | [User guide § 3](../user-guide.md)                                          | `apps/desktop/README.md` registry recovery                        |
| Agent editing contract                                                             | [User guide § 4](../user-guide.md)                                          | [Agent context example](../../examples/agent-context/README.md)   |
| Recovery from degraded files, conflicts, unavailable folders, and corrupt registry | [User guide § 5](../user-guide.md)                                          | `apps/desktop/README.md`, [agent round trip](agent-round-trip.md) |
| Privacy boundary and local diagnostics                                             | [User guide](../user-guide.md), [release notes](../release-notes/v0.1.0.md) | `apps/desktop/README.md`, this checklist                          |

The release notes carry the local-only boundary, the Phase 2 / Phase 3
separation, and the Gatekeeper rationale the unsigned branch below requires.
**A user-facing document is prose addressed to someone who installed the DMG.**
A link table pointing at specifications does not satisfy this row, which is what
the first Step 16b pass shipped.

## Known issues

Every known issue must have a severity, user impact, workaround, and release
decision, recorded in the candidate's own file.

Release blockers include data-integrity failure, silent overwrite, watcher loop,
incorrect actor attribution, account or network dependency for local use,
overbroad filesystem access, and an accessibility failure that prevents keyboard
completion of the core ticket lifecycle.
