---
format: longclaw.ticket/v1
id: 82fa21de-d43d-4541-a248-e20db7675141
key: LC-319p
title: Extract Longshell, a reusable plugin-based desktop app framework, from LongClaw
status: in_progress
priority: none
labels:
  - platform
  - frontend
  - design
  - product
  - longshell
  - ready-for-agent
type: feature
created_at: 2026-12-25T09:12:39.319Z
updated_at: 2027-01-01T06:43:27.175Z
---

## The idea

Extract the reusable desktop foundation out of LongClaw into **Longshell**, an open-source framework of opt-in plugins at `github.com/longpackai/longshell`. LongClaw is refactored to run on it, and other developers can build their own desktop apps with it.

## Why

LongClaw already solves hard desktop problems: safe file writes, updates that never lose the app, window restore, themes, terminals. Extracting them saves rewriting them for the next app, and keeps LongClaw's own code about tickets, projects and agents.

## Where this ticket ends

At Longshell's first public release, with LongClaw running on the released packages. LongClaw looks and behaves as it does today, apart from the four corrections the spec lists under _What changes in LongClaw_.

It covers the foundation crate, the window, theme and updater plugins, the demo app, the public repository, the first `0.x` release and getting-started docs.

## Decisions

Settled in the grilling session of 2026-12-26 and 2026-12-27. The comments below carry the detail.

1. **The framework is the product.** It is open source and meant for other developers. Only what exists today is extracted; notifications, file explorer, git and diff, rich editor and in-app browser come later. No second app has to be named.
2. **A plugin** is a Tauri plugin, a React package or both, and knows nothing about tickets or projects. The app does the composing (`docs/adr/0019-a-shell-plugin-is-a-tauri-plugin-and-a-react-package.md`).
3. **Extract here first.** The first three plugins are extracted in this repository. The public one is created once LongClaw and the demo app both run on all three.
4. **Order:** foundation, window, theme, updater. Terminals come next, in their own ticket.
5. **What stays in LongClaw:** ticket paths, keys and parsing; status, priority and label colours; the theme saved per project; update URLs, wording and the star count; linking a terminal to a ticket.
6. **Packages:** one per plugin plus the foundation, all sharing one version, on `0.x` until terminals and the app shell are extracted. They live in a top-level `packages/` folder until the move, and LongClaw points at them by local path. The root does not become an npm workspace.
7. **License:** MIT OR Apache-2.0. LongClaw stays MPL-2.0.
8. **Platforms:** macOS, Windows and Linux from the start. Nothing on Windows or Linux may depend on a manual step. This is new work, and the one exception to extracting only what exists.
9. **Done means** automated tests pass on all three systems before a plugin's PR merges. The demo app starts with the first plugin, so the tests have an app to drive. macOS is labelled supported; Windows and Linux are beta until real users confirm them.
10. **Names:** `longshell-core`, `tauri-plugin-longshell-<name>` and `@longshell/<name>`.
11. **No UX prototype.** There are no new screens. The theme matrix and keyboard audit check that LongClaw has not changed.
12. **Who tests what.** Packages test only their generic behaviour and public API. LongClaw keeps, updates or gains tests for what it builds on top, in the same PR that moves the code.

13. **Branching.** The extraction is built on a long-lived branch, `longshell`, not on `main`:
    - PR #248 (scope and spec) merges into `main` first, and `longshell` is cut from it.
    - Each step is its own PR into `longshell`, with the full gate green.
    - `main` is merged into `longshell` before every step, checking whether a new fix touched code that has already moved.
    - `longshell` returns to `main` after step 1.4, before the public repository is created.
    - That final PR is a merge commit, a one-time exception to squash merging that AGENTS.md (_Git workflow_) records, so each step stays traceable.

The spec in this ticket's references settles the rest: app tokens, the restart check, how styles ship and how commands are renamed.

## Follow-up tickets

All carry the `longshell` label.

- LC-332e: terminals plugin.
- LC-333f: app shell and layout plugin, after LC-311e, LC-315d and LC-316w.
- LC-334u: local-first file handling plugin.
- LC-335b: diagnostics plugin.
- LC-336c: LongClaw on Windows and Linux.

## Related tickets

- LC-293w, LC-317r, LC-318b: features that may later become plugins.
- LC-256a, LC-267r: the update path and safe bundle replacement, which the updater plugin extracts.

## Checklist

- [x] 0.1 Brainstorm & sharpen: decide repo shape, plugin boundaries, what stays LongClaw-specific, and extraction order <!-- longclaw:item=ck_51d96212 -->
- [x] 0.2 Spec: write docs/specs/LC-319p-longshell.md, settling the four points listed for the spec <!-- longclaw:item=ck_c1132e18 -->
- [x] 0.3 Spec review <!-- longclaw:item=ck_3c67c0de -->
- [x] 0.4 Plan: check the steps below against the spec, split any that is more than one PR, and review the plan <!-- longclaw:item=ck_b542699b -->
- [x] 1.1a Foundation on macOS, moved without changing behaviour: packages/ with longshell-core (atomic write, conditional replace, count of writes in flight, base error type, app-supplied names) and LongClaw running on it. A CI job tests packages/ on macOS, Windows and Linux, where the replace refuses for now. The release audit's source scans cover packages/, and a guard rejects LongClaw, ticket or project names there. Done when: LongClaw's storage suite passes with its expectations unchanged, and the PR lists where every moved test went <!-- longclaw:item=ck_6c81be9a -->
- [x] 1.1b Write safety: the unsupported error, the package's one list of systems that refuse a conditional replace, a replace refused on a volume that cannot exchange files, and recovered files, with the conflict message naming them (the spec's corrections 1 and 2; closes LC-283u). Done when: on macOS every row of the recovery table and the missing case pass, and a real FAT32 image is refused with unsupported and volume; the platform refusal, forced through the hook, passes on all three systems; each refusal leaves the file byte for byte unchanged and no temporary file; the tests read that list, which names Linux and Windows only as not built yet, until 1.1c and 1.1d settle each; and the banner test reads the first save from the path it names <!-- longclaw:item=ck_d7e44ec4 -->
- [x] 1.1c Conditional replace on Linux, by exchange rename. Done when, on the Linux runner: every row of the recovery table and the missing case pass, a volume that cannot exchange is refused with unsupported and volume (a mounted one, or the hook if the runner can mount none), and Linux is off the package's list. If the exchange cannot keep the guarantee, Linux stays on the list instead: the PR gives the evidence, and the native test shows unsupported and platform. Either way a refusal leaves the file unchanged and no temporary file <!-- longclaw:item=ck_203816eb -->
- [x] 1.1d Conditional replace on Windows, by the replace that keeps a backup, and the docs of what durability each system gives. Done when, on the Windows runner: the same as 1.1c, with Windows in place of Linux, and the docs state the durability of all three systems <!-- longclaw:item=ck_55e817ac -->
- [x] Decide, for the maintainer, from step 1.1d: whether to build the Windows conditional replace from two renames that do not replace (MoveFileExW with no flags), or leave Windows refusing. The evidence is the race test in PR #253: ReplaceFileW replaced every save that landed between its two steps and reported success, and two renames that do not replace kept every one. Building it has three costs: the path holds no file for a moment inside every exchange, a replace can end with two recovered files where the spec says at most one, and the new file does not take on the old one's access control list, attributes or alternate streams. Commit 02a8949c (reachable after the merge as part of refs/pull/253/head) holds a full replace on ReplaceFileW whose only failure was that race <!-- longclaw:item=ck_2b72a072 -->
- [x] 1.1e Conditional replace on Windows, by two renames that do not replace (the maintainer's decision from 1.1d, with its three costs accepted). Done when, on the Windows runner: every row of the recovery table and the missing case pass, a save that lands between the two renames is kept and not replaced, a volume that cannot do it is refused with unsupported and volume (a mounted one, or the hook if the runner can mount none), Windows is off the package's list, a refusal leaves the file unchanged and no temporary file, and the spec and the durability docs state the three accepted costs <!-- longclaw:item=ck_1bf3e032 -->
- [x] 1.2a Demo app: a small Tauri app in packages/ on the foundation, driven through WebDriver in CI on macOS, Windows and Linux. Done when: a test on each system launches it and reads its window, and the demo app and LongClaw both fail their build if the foundation resolves twice <!-- longclaw:item=ck_3ba1c480 -->
- [x] 1.2b Window plugin: restore size, place, display and maximized state; LongClaw runs on it. Done when: on all three systems the demo app's window comes back after a relaunch with its size, place, display and maximized state, a saved frame whose display is gone is moved onto one that is there, and with the system's answer faked as refusing to place a window, the size is restored, there is no error and the result says the position was not; an existing LongClaw window-state file still brings its window back; and the PR lists where every moved test went <!-- longclaw:item=ck_580f39c2 -->
- [x] 1.2c Zoom, in the window plugin: the ladder of levels and the menu items; LongClaw keeps storing the level. Done when: the demo app zooms on all three systems, LongClaw's zoom tests and probe:header pass, and the PR lists where every moved test went <!-- longclaw:item=ck_3a5a1e07 -->
- [x] 1.3a Token build: base --ls- tokens merged with an app's own file, with gaps, overrides and contrast failures as build errors; LongClaw's --lc- names become aliases in every block that sets the base token. Done when: a test for each shows that a missing value in the merged set, a base token redefined without being marked as an override, a contrast failure inside either file, and one that appears only once the two are merged, all fail the build, and that a marked override passes; npm run matrix is unchanged, including the nested theme swatches and project dots; and the PR lists where every moved test went <!-- longclaw:item=ck_f63bfb61 -->
- [x] 1.3b Theme package: presets, light, dark and system, and the picker with its styles; LongClaw runs on it. Done when: the demo app switches theme on all three systems, npm run matrix and a11y:audit pass, and the PR lists where every moved test went <!-- longclaw:item=ck_24e5dbf5 -->
- [x] 1.4a Administrator prompt: the privileged module moves into longshell-core behind a Cargo feature, and the bundle replacement and the command install both call it there (ADR 0018). Done when: the audit allows only the new file, its self-test rejects a second script executor in each place the spec lists, probe:update passes, LongClaw's tests show that the command install still works through the shared prompt, and the PR lists where every moved test went <!-- longclaw:item=ck_f21049f1 -->
- [x] 1.4b Restart hold in longshell-core, with one save of several writes, used by LongClaw's current updater (the spec's correction 4). Done when: every macOS row of the spec's save and restart table passes; the hold's own rows (a save after the hold, a save and the hold attempted at the same moment many times over, with never both and never half a save, and two writes of one marked save) pass in longshell-core on all three systems; and LongClaw's tests show that a ticket being saved refuses the restart, and that a ticket saved during the install is on disk after it <!-- longclaw:item=ck_f241b252 -->
- [x] 1.4c Updater plugin: check, download, verify, install on macOS and the update pane, with the rule for when a check is due (the spec's correction 3); LongClaw runs on it. Checks work on all three systems. Until 1.4d and 1.4f, download and install on Linux and Windows return unsupported and install, and change nothing. Done when: every automatic-check case passes on all three systems; a development build on each reports unavailable, the server sees no request, and calling download or install directly returns unsupported and install; LongClaw makes no check before both its first paint and its first idle moment; the demo app updates itself on macOS; every macOS row of the save and restart table, and 1.4b's two ticket-save tests, still pass through the plugin; probe:update and the release audit pass; and the PR lists where every moved test went <!-- longclaw:item=ck_be640ff8 -->
- [x] 1.4d Updating on Linux. Done when, on the Linux runner: the demo app, as an AppImage, updates itself, every Linux row of the save and restart table passes, and after a failed install the old version still launches <!-- longclaw:item=ck_ad2e1d08 -->
- [x] 1.4e Settle the Windows installer tests, before any are built: decide the three points in the comment "Deferred to step 1.4" and correct the spec. Done when: the spec gives a method for every case, for NSIS and for MSI, that a trial on the Windows runner, from a throwaway branch, has shown to work; the spec says where the app is asked the second time, and the trial shows that a no there starts no installer; the PR gives the evidence for both and changes only the spec and this ticket <!-- longclaw:item=ck_1ac26388 -->
- [x] 1.4f Updating on Windows, with the download page's address shown beside the restart button before it is pressed. Done when, on the Windows runner: the demo app updates itself from NSIS and MSI installers, every Windows row of the save and restart table passes, every case in the spec's table under "A Windows installer that fails late" passes for each installer type it applies to, an installer of the other type is refused in both directions, as the spec's "Updater plugin" says, a test reads the address in the pane before the button is pressed, and the docs state for each type and case whether the old version still opens <!-- longclaw:item=ck_c4bb6cd9 -->
- [x] 1.5 Merge longshell into main as AGENTS.md (Git workflow) says, once LongClaw and the demo app run on all three plugins <!-- longclaw:item=ck_d5f85cd7 -->
- [ ] 2.1 Human: reserve the longshell npm organisation (the longpackai GitHub organisation exists) <!-- longclaw:item=ck_4f47b3ba -->
- [ ] 2.2 Create longpackai/longshell with the packages, demo app, CI, licences, release setup and the bug report template with its check. Done when: CI passes there on macOS, Windows and Linux, and the template's check fails if any field the spec requires is missing or optional, including the distribution and desktop on Linux <!-- longclaw:item=ck_692ec4aa -->
- [ ] 2.3a Getting-started guide and plugin guide in the new repository. Done when, on all three systems: a job follows the first guide's own commands and code from an empty folder, with packages built from the repository, and the app it makes launches using all three plugins, with their permissions and styles; and the second guide's code is taken from an example plugin kept in the repository, which covers commands, permissions, the unsupported error and styles, and builds and passes its tests <!-- longclaw:item=ck_88f23de0 -->
- [ ] 2.3b Platform labels and the release action. Done when: the labels come from one file and repeat, as limits, the package's list of systems that refuse a conditional replace; the label check passes, and is shown to fail when a package has no label for a system or when a README or the docs disagree with the file; and a trial release to a local registry publishes every package at one version and, run again after a forced failure, publishes only what is missing <!-- longclaw:item=ck_7c78be3c -->
- [ ] 2.3c First 0.x release to crates.io and npm, on the maintainer's word. Done when: every row of the spec's "What the first release must include" passes against the published packages, which means running 2.3a's getting-started job again with them, and building and launching the demo app from them, on all three systems <!-- longclaw:item=ck_6fef2bd6 -->
- [ ] 2.4 LongClaw runs on the released packages, packages/ is removed here, and the full gate, audits and probes show no change beyond the spec's listed corrections <!-- longclaw:item=ck_a44a9160 -->
- [ ] 3.1 #250 Optional: packages/Cargo.lock is not in Dependabot's list; add a cargo entry for /packages before the packages are published (.github/dependabot.yml:12) <!-- longclaw:item=ck_14088e12 -->
- [ ] 4.1 #251 Consider: say which step carries the evidence, for macOS, that a volume which will not say whether it can exchange files (volume_declares_swap gives None, a network volume for example) answers the exchange honestly, or is refused by its type. The spec's decision order asks step 1.1 to show it for each system; 1.1b proves only the FAT32 case, and 1.1c and 1.1d cover Linux and Windows (packages/longshell-core/src/files.rs:231) <!-- longclaw:item=ck_ec40f867 -->
- [ ] 4.2 #251 Optional: the conflict message can now carry an absolute path, and .conflict-banner p has no overflow-wrap, where .failure-path and .raw-file-path set overflow-wrap: anywhere. A long path may run past the banner's edge. Not verified in WebKit: add it and check once in the app at the panel's narrowest width (apps/desktop/src-tauri/src/core/storage.rs:728, apps/desktop/src/styles.css:3201) <!-- longclaw:item=ck_0eca4fad -->
- [ ] 4.3 #251 Nit: a doc comment line added in review round 3 is over 100 characters where the rest of the comment wraps at 80; rustfmt does not wrap comments, so the gate does not catch it (packages/longshell-core/src/files.rs:174) <!-- longclaw:item=ck_94c0fbc4 -->
- [ ] 5.1 #252 Optional: the mounted-volume test passes and only prints a line when no kind mounts or none refuses, so a runner image without mkfs.exfat or passwordless sudo loses the mounted proof with a green job; have CI set a variable that makes it fail when nothing refused (packages/longshell-core/tests/files.rs, the refused.is_empty() branch at the end of on_linux::a_mounted_volume_answers_the_exchange_honestly_and_one_that_cannot_is_refused) <!-- longclaw:item=ck_97d1e4bc -->
- [ ] 5.2 #252 Consider: a plain cargo test on any Linux machine with passwordless sudo runs mkfs, sudo mount, sudo chown and sudo umount; the variable from 5.1 could make that opt-in outside CI (packages/longshell-core/tests/files.rs, on_linux::Mounted::mount and its Drop) <!-- longclaw:item=ck_16f4f9b7 -->
- [ ] 6.1 #254 Nit: the unit test a_refused_save_calls_a_kept_file_another_change_only_when_it_is_one (apps/desktop/src-tauri/src/core/storage.rs:1784-1841) reaches every sentence through the "file was removed" branch of refused_save, because its error has no foundHash and no pathHolds; the package returns a kept file that is the caller's own only with pathHolds: unknown (packages/longshell-core/src/files.rs:644-662), which takes the branch that reads the ticket (storage.rs:719-727). Add pathHolds: unknown and a real ticket file to one row, to pin the branch the real case takes <!-- longclaw:item=ck_93d21823 -->
- [ ] 6.2 #254 Nit: a kept file with no recoveredHash is called another change (apps/desktop/src-tauri/src/core/storage.rs:741-743), and the test's comment at storage.rs:1819-1820 says it is still what came off the path after another save; after a save that landed inside the first exchange it can be the version this save was built on (packages/longshell-core/src/files.rs:396-404, came_off_hash unread at files.rs:643). Use "The bytes this save displaced were kept at ...", which is true in every case, or correct the comment <!-- longclaw:item=ck_175e5fc2 -->
- [ ] 7.1 #257 Consider: the Demo app job builds Tauri from nothing on three runners for every pull request, whatever it touches, and lints and builds it more than once; it took about 4.5 minutes on Linux and 7.5 on Windows, and macOS runners were short. No job in the workflow has a Cargo cache or a paths rule, so decide for the whole workflow whether to add either (.github/workflows/ci.yml:70) <!-- longclaw:item=ck_365da3a5 -->
- [x] 7.2 #257 Optional: the demo's reload check can read the page that is about to be replaced. The WebDriver server's refresh answers before the new page has loaded, the old page's field already holds the typed words, and the status read next can still be "Saved.", so the test can fail when nothing is wrong. Wait for the status "This is the saved note." first, which only the new page shows, and then assert the field's value. Read from the code, not reproduced (packages/demo/tests/webdriver/window.test.mjs:91) <!-- longclaw:item=ck_5d386a22 -->
- [ ] 7.3 #257 Nit: the command list in AGENTS.md names test:packages and the other test commands and not test:demo, which is only in the paragraph about the demo app further down (AGENTS.md:239, AGENTS.md:395) <!-- longclaw:item=ck_dfddb4b7 -->
- [ ] 8.1 #259 Consider: on Windows with two displays at different scales, a window left on the second display can come back on the first. Each display's frame in pixels is divided by that display's own scale, and Windows lays its displays out in pixels, so the frames in points of a 100% display and a 150% display beside it overlap and one saved position names a place on both (packages/tauri-plugin-longshell-window/src/state.rs:346, src/launch.rs:167). Traced from source, not observed: CI has one display. One display, or displays at one scale, are not affected. A fix would compare the display the window is on after the build with the one decided, and move it by pixels when they differ <!-- longclaw:item=ck_cfbda386 -->
- [x] 9.1 #260 Optional: the window plugin has no npm package. The spec says the npm package holds the typed calls and LongClaw's API module re-exports them (docs/specs/LC-319p-longshell.md:311), and the two zoom calls are the first LongClaw makes of the plugin; they are spelled by hand in apps/desktop/src/api.ts:759. Build @longshell/window with restored, zoom, restore_zoom and the zoom event, have api.ts re-export them, and then remove the five tests in apps/desktop/src-tauri/src/zoom.rs that read the webview's source for the plugin's names. Deferred from step 1.2c because the spec asks for a package's tests on all three systems (docs/specs/LC-319p-longshell.md:382), the Packages job runs only Cargo, and that step could not change CI. It fits with step 1.3b, which brings the first package with components and its build <!-- longclaw:item=ck_6edb84d0 -->
- [x] 9.2 #260 Nit: content_to_fit and content_as_asked are exported from the window plugin (packages/tauri-plugin-longshell-window/src/lib.rs:98), and the only code that calls them is fit_to_decided, which is compiled on Windows alone (src/launch.rs:247, src/launch.rs:253). They are rules of the launch, not something an app calls. If the public surface is trimmed before a release, make them pub(crate), with an allow(dead_code) for the systems that do not fit <!-- longclaw:item=ck_decfc9aa -->
- [x] 9.3 #261 Optional: the theme package's tests run on macOS only. They are node --test inside test:packages, so they run in the Desktop quality gate and in no Packages job, while AGENTS.md:390 said the packages' tests also run on Windows and Linux. Running them on all three needs a job in .github/workflows/ci.yml, which step 1.3a could not add. Step 1.3b needs that job for the picker <!-- longclaw:item=ck_99280e8e -->
- [x] 9.4 #261 Nit: the token build drops an app value that is not a group, set where the base has nothing, with no message. A top-level number or list, a preset that is null and a colour group that is a string all build, and the token the developer wrote is not there (packages/longshell-theme/tokens/index.mjs:149, also :202, :230 and :261). The check from round 2 (notAGroup, index.mjs:387) names the value only where the base has a group. Make it the same format problem, with one test <!-- longclaw:item=ck_5a515bb6 -->
- [x] 9.5 #261 Nit: the token build tests $meta.presetAttribute against a pattern and not for being text, so true passes and the preset selectors become [true="indigo"], and null passes and falls back to data-ls-theme (packages/longshell-theme/tokens/index.mjs:323). Refuse a value that is not text beside the pattern, with one test <!-- longclaw:item=ck_8dadb626 -->
- [x] 9.6 #262 Nit: a comment in the theme matrix cites the two places App stamps the theme as App.tsx:745,782 (apps/desktop/perf/theme-matrix.mjs:1370). They are at apps/desktop/src/App.tsx:1653 and :1682. It was already wrong before 1.3b, which re-pointed the citation on the next line and left this one <!-- longclaw:item=ck_e2ec94db -->
- [x] 9.7 #264 Optional: no test notices whether LongClaw asks the app the second time under the restart hold (apps/desktop/src-tauri/src/update.rs:484-486). With the second ask moved above the take of the hold, all 10 tests of apps/desktop/src-tauri/tests/update_restart.rs stay green, and an app could then say yes, a save could begin, and the answer would be stale when the hold is granted. In the_app_saying_no_after_the_install_holds_the_restart_until_it_says_yes, on the second ask, assert that RestartHold::try_take() is None, or that a save begun there is refused with restarting <!-- longclaw:item=ck_70c6a948 -->
- [x] 9.8 #266 Consider: the release audit stays green in two cases where the built app's update address and public key would not be the ones it reads (apps/desktop/scripts/release-audit.mjs:1545 reads src-tauri/tauri.conf.json only; :307 fails only the names update_address and public_key in Rust). Case 1: a src-tauri/tauri.macos.conf.json that overrides plugins.updater. Case 2: config_mut() in lib.rs putting an address or a key into plugins.updater before the plugin starts. Found by reading in review; not confirmed with a built app. Older than step 1.4c <!-- longclaw:item=ck_dbcf133a -->
- [x] 9.9 #266 Optional: the release audit's one-builder rule (apps/desktop/scripts/release-audit.mjs:331, updaterBuilderFindings) stays green on four shapes where the plugin the app adds is not built from the audited hosts: update.rs:23 re-exporting the builder (pub use) so lib.rs:971 can call update::Builder::new with another list; <Builder>::new(…) in plugin(); (Builder::new)(…) in plugin(); and a const ALLOWED_HOSTS declared inside plugin() above the audited call. Not confirmed with a built app. Suggested fix: hold the value and not the text. Give the plugin's Builder a getter for its hosts, add a test in update.rs that plugin() holds exactly ALLOWED_HOSTS, and make the audit require one .add_to( in shipped Rust, following update::plugin(). May be done with 9.8 <!-- longclaw:item=ck_554c10a7 -->
- [x] 9.10 #266 Optional: no test holds that plugin() gives the plugin LongClaw's leftover names (apps/desktop/src-tauri/src/update.rs:154). With .leftovers(LEFTOVERS) deleted every test, clippy and the audit stay green, the builder falls back to the file tag for both names (packages/tauri-plugin-longshell-updater/src/lib.rs:196), and a launch would leave an older version's .LongClaw.app.lc-update-<token> where it is. Suggested fix: the getter of 9.9, for the leftover names too, and one assertion in a_launch_sweeps_what_an_older_version_left_beside_the_bundle that plugin() holds LEFTOVERS <!-- longclaw:item=ck_2ce25b29 -->
- [x] 9.11 #266 Nit: the release audit still says tauri.conf.json is the one place the update address and the public key come from: the comment at apps/desktop/scripts/release-audit.mjs:296 ("the one place for both") and the message at :309 ("set in tauri.conf.json alone"). Item 9.8 records why that is not held. Suggested fix: reword both when 9.8 is done <!-- longclaw:item=ck_84f581a5 -->
- [x] 9.12 #268 Optional: in a folder with a default access list the file made beside the AppImage inherits that list, so the permissions set on it for its group are the most the list may give and the list's named entries apply to the new AppImage (packages/tauri-plugin-longshell-updater/src/appimage_replace.rs:234, where the permissions are set, and :316, where the file is made). The module's docs at :46 and packages/longshell-updater/README.md:129-131 say nobody but the owner can do to the new file what they could not do to the old one, which does not hold there. ADR 0018 says the case is not looked at. Suggested fix, one of: ask has_access_list of the staged file after it is made, remove it and refuse; or add ADR 0018's sentence to the module's docs and the README. <!-- longclaw:item=ck_678758c7 -->
- [x] 9.13 #268 Nit: no test holds that the sticky mark is dropped from the new AppImage (packages/tauri-plugin-longshell-updater/src/appimage_replace.rs:879, the_set_user_and_set_group_marks_are_not_carried_over). With the mask widened to & 0o1777 every test passes. Suggested fix: a test of the mask alone, since macOS refuses the sticky mark on a file to anyone but the administrator. <!-- longclaw:item=ck_addd4ca2 -->
- [x] 9.14 (accepted limit, documented; no code change) #270 Optional: on Windows a program that already runs as the same person can change the verified installer between its write and its launch (packages/tauri-plugin-longshell-updater/src/adapter.rs, replace_bundle). For an app in Program Files that would run its own installer as an administrator once the person says yes to Windows' prompt. The write and the launch are Tauri's; closing it needs the plugin to do both itself, or a change in Tauri's updater <!-- longclaw:item=ck_bc2085a2 -->
- [x] 9.15 #270 Consider: after a refused press the pane says "Waiting for a save to finish." and reads out "Restart is waiting for a save to finish.", although nothing is waiting and the person has to press Try again (packages/longshell-updater/index.js:295, :308). LongClaw shows both too, from its own copy (apps/desktop/src/updates.ts:79, :104). The first sentence is also shown beside a restart button that is held back while a save runs, and there it is true, so the refusal needs a string of its own. Suggested wording: "A save was still running. Try again." <!-- longclaw:item=ck_b50644fa -->
- [x] 9.16 #270 Consider: during a second check the update pane keeps the first offer on the page with its Update button live (packages/longshell-updater/react.js, AvailableUpdate and useUpdateWork; LongClaw draws this pane). If Update is pressed while that check runs, the end of the check marks the pane idle although the download is still running: the progress goes, Update comes back, and pressing it starts a second download. The demo page does not do this, since it disables both buttons while anything runs. Seen by drawing the pane in jsdom with a slow check; not tried in LongClaw itself <!-- longclaw:item=ck_723f46e3 -->
- [x] 9.17 #270 Optional: findUpdate waits for both buttons, but the demo page leaves the hidden Update button disabled, so a second check that finds nothing fails after 30 s with "Timed out waiting for the check to end" although the check has ended; it cannot pass wrongly. Wait for #update-check alone (packages/demo/tests/webdriver/updates.mjs:186) <!-- longclaw:item=ck_0712667e -->
- [x] 9.18 #270 Consider: adds to 9.16. The same cause reaches the restart: if a check or a second download ends while Restart to update is working, the button comes back and can be pressed again; on macOS that press says "The download didn’t finish.", or starts a second replacement if a second download kept a file. Also, if a check finds a newer version during a download, the older signed one is still kept and offered. Nothing unverified can be installed and the restart hold is never left taken. Older than #270 (packages/longshell-updater/react.js) <!-- longclaw:item=ck_be5c397f -->
- [ ] 9.19 #261 To look at: step 1.3a changed where the agent accent is set, not its colours. Before, each of the five presets set it, on [data-theme][data-lc-theme] (themes.<preset>.agent, agent-text and on-agent in apps/desktop/src/tokens/design-tokens.json). Now it is one token set by appearance alone, on [data-theme] (color.agent, apps/desktop/src/tokens/design-tokens.json:102-116, written at design-tokens.css:438-440 and :547-549). The values are the same before and after: accent #12946A light and #66D4A1 dark, text #0B7D59 and #66D4A1, ink on the accent #FFFFFF and #101116. One case differs: an element with data-theme and no data-lc-theme. With data-theme="dark" inside a light page it inherited #12946A before and takes #66D4A1 now. The app draws no such element: index.html:2, ThemeSwatch.tsx:46 and ProjectRail.tsx:253 set both attributes. Decide whether that is right, or whether the accent should need both attributes again <!-- longclaw:item=ck_2c2a31a7 -->
- [ ] 9.20 #263 To look at: step 1.4a changed a phrase in ADR 0018 that nobody had asked it to change (docs/adr/0018-the-app-replaces-its-own-bundle.md:138-140, in the amendment of 2026-12-27). It says from when two statements of the earlier amendment are replaced. Before: "From the PR that extracts the updater, this replaces two statements in the amendment above:". After: "From the PR that moves the module (LC-319p step 1.4a, ahead of the updater's own extraction), this replaces two statements in the amendment above:". The reason given in #263 is that the plan moves the module in 1.4a, before the updater is extracted in 1.4c. Decide whether the new phrase stands <!-- longclaw:item=ck_c20c6df1 -->
- [x] 10.1 (moved to LC-342q) #282 Optional: with Settings closed and opened again during a download, the update pane forgets that work is running: Update is live, no progress shows and a press starts a second download; if the first download fails, nothing says so. The same during a restart (read, not tried), where a second press on macOS or Linux says "The download didn’t finish.". Nothing unverified can be installed. Keep the work state outside the component, or have the plugin refuse a second download or install (packages/longshell-updater/react.js, useUpdateWork). Having the plugin refuse also closes one more case: two downloads of different releases, with a check between them, that end together can leave the path offering one release as downloaded while the kept file is the other's (packages/tauri-plugin-longshell-updater/src/path.rs:509). The restart is then refused, which is right, but every Try again says "The download didn’t finish." until Check now is pressed <!-- longclaw:item=ck_72b45a3d -->
- [x] 10.2 (moved to LC-343w) #282 Optional: a check that ends during an install replaces the offer, although the installed version is already decided (packages/tauri-plugin-longshell-updater/src/path.rs:466). If the app's own restart check then says no, the older version is in place while the plugin offers the newer one as not downloaded. Try again still works while the pane stays open. A pane opened again (read, not tried) shows an Update button that does nothing until the app is closed. LongClaw sets no restart check, so it does not get stuck this way; another app can. When the install succeeds, set the offer to that release as downloaded, and have a check leave the offer alone from then on, both under the lock of the offer <!-- longclaw:item=ck_a590db82 -->
- [x] 10.3 (moved to LC-344w) #285 Optional: a type in packages/longshell-window/index.d.ts that is made looser still passes everything (apps/desktop/src/windowContract.test.ts:23). The test assigns a value to Required<Restored>, which removes the ? and accepts any wider type. Each of these, in index.d.ts alone, leaves the typecheck, Vitest and the package's tests green: maximized?: boolean; size: boolean | null; display: string, without the null the plugin can answer; saved: string; ZOOM_EVENT: string. Also, no test compares calls[].answers in packages/longshell-window/tests/contract.json with the types, so zoom's answer changed there from 110 to "110" is green on the TypeScript side. So AGENTS.md:426, which says the test holds the hand-written index.d.ts to the contract, says slightly too much. LongClaw does not call restored, so nothing breaks today. Suggested fix: add expectTypeOf<Restored>().toEqualTypeOf<…>() with the five fields written out, which the reviewer tried and which turns the typecheck red for the first four, and the same form for ZOOM_EVENT and the answers <!-- longclaw:item=ck_76dc0508 -->

## Ticket References

<!-- longclaw:reference
id: ref_37d8cc31
path: docs/specs/LC-319p-longshell.md
added_at: 2026-12-27T01:41:33.318Z
added_by:
  type: agent
  id: claude-code
  name: Claude Code
-->
[LC-319p-longshell.md](../../../docs/specs/LC-319p-longshell.md)
<!-- /longclaw:reference -->

## Activity

<!-- longclaw:event
id: evt_6f900659
kind: create
occurred_at: 2026-12-25T09:12:39.319Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_14fdd781
kind: update
occurred_at: 2026-12-26T14:13:37.738Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
-->
### Claude Code updated this ticket

Work started in a git worktree: `../longclaw-LC-319p` (beside the main checkout), on branch `LC-319p-app-shell`, cut from `origin/main` at c6ae0af. First stage is 0.1, a scope-grilling session (2026-12-26).
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6b9753f9
kind: comment
occurred_at: 2026-12-26T14:17:40.140Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 1 (scope), settled by the human:

- This ticket only extracts components that exist today, and refactors LongClaw to build on them. It builds nothing new: notifications, file explorer, git and diff, rich editor and in-app browser were listed to show the intended structure and come later, outside this ticket.
- No second app is named yet, and it does not block the work.
- The boundaries are drawn inside this repository first, as workspace packages that may not import ticket code. A separate repository waits until a second app starts.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_708f4478
kind: comment
occurred_at: 2026-12-26T14:18:03.122Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 1 revised by the human: the shell is the product, an open-source framework for other developers, so documentation, a demo app and stable APIs matter from the start.

This replaces two parts of the earlier decision 1: that the boundaries stay inside this repository until a second app starts, and that a second app is what triggers a separate repository. When the separate repository is created is open again.

Still standing: only components that exist today are extracted, LongClaw is refactored to build on them, missing components come later, and no second app has to be named.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bf3012c1
kind: comment
occurred_at: 2026-12-26T14:19:41.202Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 2, settled by the human: a plugin is a Tauri plugin, a React package or both, and knows nothing about tickets or projects. The app places the React half in its own layout; the shell does not assemble the window from plugins. Recorded in docs/adr/0019-a-shell-plugin-is-a-tauri-plugin-and-a-react-package.md and as **Plugin** in CONTEXT.md.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_769e1247
kind: comment
occurred_at: 2026-12-26T16:03:30.383Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 3, settled by the human: the first three plugins are extracted inside this repository. The public framework repository is created once LongClaw runs on all three and a small demo app, which is not LongClaw, uses all three.

Decision 4: terminals are a plugin and in scope. They come next, after the repository exists. Linking a terminal to a ticket stays in LongClaw.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_93eebc84
kind: comment
occurred_at: 2026-12-26T16:38:04.841Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 5, settled by the human: the order before the public repository exists.

0. Foundation, not a plugin: atomic write and replace, and the base error type, separated from the ticket rules in core/storage.rs.
1. Window plugin: restoring size, position and display, and zoom.
2. Theme plugin: token build, presets, light/dark/system, theme picker, contrast checks. Status, priority and label colours and the per-project theme stay in LongClaw, so an app needs a way to add its own tokens.
3. Updater plugin: check, download, verify, safe bundle replacement, update pane. URLs, wording and the star count stay in LongClaw, and the app answers a general check for whether it is safe to restart.

Shell and layout (rail, resizable panels, command palette, focus handling) comes after the repository exists. The first public version is a set of plugins and a simple demo window, not a full shell.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4b884ff0
kind: comment
occurred_at: 2026-12-26T16:42:04.337Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 6, settled by the human: one repository with one package per plugin (a Rust crate, an npm package or both) plus the foundation crate, all sharing one version and released together. It stays on 0.x until terminals and shell have been extracted. Until the public repository exists the packages live in a top-level packages/ folder here, and LongClaw points at them by local path; the root stays out of npm workspaces, so each app keeps its own lockfile.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c61dc62b
kind: comment
occurred_at: 2026-12-26T17:14:37.839Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 7, settled by the human: the framework is licensed MIT OR Apache-2.0. LongClaw stays MPL-2.0. The human confirmed that Sachin Jain and The Infin8y (theinfin8y) are both them, and those are the only human authors in the history, so code moving out of LongClaw can be relicensed. Bundled fonts keep their own licences.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_26c776c3
kind: comment
occurred_at: 2026-12-26T17:26:34.815Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 8, settled by the human: the framework supports macOS, Windows and Linux from the start, which also makes a later LongClaw port easier. The human has no Windows or Linux machine, so nothing on those two may depend on a manual step: they are covered by automation and public feedback only. This is new work, and so an exception to decision 1's rule that the ticket only extracts what exists.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_90219c36
kind: comment
occurred_at: 2026-12-26T17:30:29.713Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 9, settled by the human: what makes a plugin done.

1. Each plugin, and the foundation crate, passes automated tests on macOS, Windows and Linux (Ubuntu; other distributions are best effort) before its PR merges.
2. The demo app starts with the first plugin rather than after the third, because LongClaw does not run on Windows or Linux and the tests need an app to drive. This moves the demo app earlier than decision 3 had it; the trigger for creating the repository is unchanged.
3. macOS is labelled supported, Windows and Linux beta, meaning tested by automation only. A plugin leaves beta on a system once real users have confirmed it there and no serious bugs are open.
4. Running LongClaw itself on Windows and Linux is a separate ticket.

Checked: GitHub's standard runners for all three are free for public repositories, Tauri documents WebDriver testing on all three (macOS through the WebdriverIO service), and tauri-plugin-updater already installs on Windows and Linux.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2f02749e
kind: comment
occurred_at: 2026-12-26T17:37:19.156Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Grilling session, 2026-12-26. Decision 10, settled by the human: the framework is Longshell, at github.com/longpack/longshell. Crates are longshell-core and tauri-plugin-longshell-<name>; npm packages are @longshell/<name>. Tagline proposed: "Longshell: plugins for building desktop apps with Tauri". On 2026-12-26 longpack and longshell were unused as GitHub accounts, crates and npm packages, and neither npm scope had public packages; trademarks were not checked. The human reserves the longpack GitHub organisation and the longshell npm organisation. Longshell is defined in CONTEXT.md.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_46413c22
kind: update
occurred_at: 2026-12-27T01:06:24.119Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: title
    from: Extract a reusable, plugin-based desktop app shell repository from LongClaw
    to: Extract Longshell, a reusable plugin-based desktop app framework, from LongClaw
  - field: labels
    from: platform, frontend, design, product
    to: platform, frontend, design, product, longshell
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e1065682
kind: update
occurred_at: 2026-12-27T01:06:24.150Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_51d96212.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_cf5f98d1
kind: update
occurred_at: 2026-12-27T01:06:24.174Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c1132e18.text
    from: "0.2 Spec: write architecture & plugin contract spec"
    to: "0.2 Spec: write docs/specs/LC-319p-longshell.md, settling the four points listed for the spec"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d29279c9
kind: update
occurred_at: 2026-12-27T01:06:24.194Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3c67c0de.text
    from: "0.3 Spec review: review the spec and settle open questions"
    to: 0.3 Spec review
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9abca8c3
kind: update
occurred_at: 2026-12-27T01:06:24.216Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4bd9bb44.removed
    from: "0.4 UX prototype: build a showcase/shell prototype covering composable panels and plugins"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_201eba01
kind: update
occurred_at: 2026-12-27T01:06:24.236Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0b0db75c.removed
    from: "0.5 UX review: review prototype in light and dark appearances and settle API/copy expectations"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_96629e34
kind: update
occurred_at: 2026-12-27T01:06:24.256Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b542699b.text
    from: "0.6 Plan: break extraction into incremental steps (one plugin/package at a time)"
    to: "0.4 Plan: check the steps below against the spec, split any that is more than one PR, and review the plan"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_39ed82a4
kind: update
occurred_at: 2026-12-27T01:06:24.276Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7915308a.removed
    from: "0.7 Plan review: review extraction plan, versioning strategy, and migration risk"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_64e44143
kind: update
occurred_at: 2026-12-27T01:06:24.297Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6c81be9a.text
    from: "1.1 Bootstrap: create the new repository with core shell, build/release setup, and plugin template"
    to: "1.1 Foundation: longshell-core with atomic write and replace and the base error type, and CI that tests packages/ on macOS, Windows and Linux; LongClaw runs on it"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_443a4668
kind: update
occurred_at: 2026-12-27T01:06:24.318Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3ba1c480.text
    from: 1.2 Extract plugins incrementally (theme/tokens, updater/release, local-first sync, notifications, shell layout, file explorer, git diff, rich editor, in-app browser)
    to: 1.2 Window plugin (restore and zoom), and the demo app with automated window tests on all three systems; LongClaw runs on it
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d64c6459
kind: update
occurred_at: 2026-12-27T01:06:24.340Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f63bfb61.text
    from: "1.3 Documentation: write plugin authoring guides, component reference, and starter example app"
    to: "1.3 Theme plugin: token build, presets, light/dark/system, picker and contrast checks, with app-supplied tokens; LongClaw runs on it and the theme matrix is unchanged"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_71c8071a
kind: update
occurred_at: 2026-12-27T01:06:24.370Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f21049f1.text
    from: 1.4 Migrate LongClaw to consume the new core package and selected plugins as dependencies
    to: "1.4 Updater plugin: check, download, verify, install and update pane, with the app answering whether it is safe to restart; the demo app performs a real update on all three systems and probe:update passes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_30a23eb0
kind: update
occurred_at: 2026-12-27T01:06:24.394Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4f47b3ba.text
    from: "2.1 Code review: verify LongClaw parity, network/security guarantees, and full gate across both repos"
    to: "2.1 Human: reserve the longpack GitHub organisation and the longshell npm organisation"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_48ca8f2a
kind: update
occurred_at: 2026-12-27T01:06:24.416Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_692ec4aa.added
    to: 2.2 Create longpack/longshell with the packages, demo app, CI, licences and release setup
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2e6c78b7
kind: update
occurred_at: 2026-12-27T01:06:24.440Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_88f23de0.added
    to: 2.3 First 0.x release to crates.io and npm, with getting-started docs, a guide to writing a plugin and platform labels
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_52a7c4e2
kind: update
occurred_at: 2026-12-27T01:06:24.466Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a44a9160.added
    to: 2.4 LongClaw runs on the released packages, packages/ is removed here, and the full gate, audits and probes show nothing changed
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3f3fceaa
kind: update
occurred_at: 2026-12-27T01:41:33.318Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: references.ref_37d8cc31.added
    to: LC-319p-longshell.md
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f1d87254
kind: update
occurred_at: 2026-12-27T01:41:33.342Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: platform, frontend, design, product, longshell
    to: platform, frontend, design, product, longshell, ready-for-agent
  - field: description
  - field: checklist.ck_c1132e18.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f8c0a071
kind: update
occurred_at: 2026-12-27T01:57:56.293Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_d5f85cd7.added
    to: 1.5 Merge longshell into main with a merge commit, once LongClaw and the demo app run on all three plugins
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7c445670
kind: update
occurred_at: 2026-12-27T01:57:56.339Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d5f85cd7.moved
    from: "13"
    to: "9"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e6398073
kind: update
occurred_at: 2026-12-27T02:07:26.000Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_692ec4aa.text
    from: 2.2 Create longpack/longshell with the packages, demo app, CI, licences and release setup
    to: 2.2 Create longpack/longshell with the packages, demo app, CI, licences, release setup and the bug report template with its check
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b4343404
kind: update
occurred_at: 2026-12-27T02:07:26.038Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_88f23de0.text
    from: 2.3 First 0.x release to crates.io and npm, with getting-started docs, a guide to writing a plugin and platform labels
    to: 2.3 First 0.x release to crates.io and npm, with every row of the spec's "What the first release must include" passing its check
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fec6ce3e
kind: update
occurred_at: 2026-12-27T02:07:26.075Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6c81be9a.text
    from: "1.1 Foundation: longshell-core with atomic write and replace and the base error type, and CI that tests packages/ on macOS, Windows and Linux; LongClaw runs on it"
    to: "1.1 Foundation: longshell-core with atomic write and replace, the base error type and the unsupported error, and CI that tests packages/ on macOS, Windows and Linux; LongClaw runs on it, and LC-283u is fixed by it"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_68cb3994
kind: update
occurred_at: 2026-12-27T05:33:14.192Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6c81be9a.text
    from: "1.1 Foundation: longshell-core with atomic write and replace, the base error type and the unsupported error, and CI that tests packages/ on macOS, Windows and Linux; LongClaw runs on it, and LC-283u is fixed by it"
    to: "1.1 Foundation: longshell-core with atomic write and replace, the base error type and the unsupported error, and CI that tests packages/ on macOS, Windows and Linux; LongClaw runs on it, which fixes LC-283u and the second save lost while the first is put back; the release audit's source scans cover packages/"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7eae8473
kind: update
occurred_at: 2026-12-27T05:33:14.216Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d5f85cd7.text
    from: 1.5 Merge longshell into main with a merge commit, once LongClaw and the demo app run on all three plugins
    to: 1.5 Merge longshell into main with a merge commit (gh pr merge --merge), once LongClaw and the demo app run on all three plugins. By hand on the human's explicit word, never through proj-ship-step, which squashes
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3e6ca862
kind: update
occurred_at: 2026-12-27T05:35:52.392Z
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
id: evt_ca4574fd
kind: update
occurred_at: 2026-12-27T05:35:52.416Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d5f85cd7.text
    from: 1.5 Merge longshell into main with a merge commit (gh pr merge --merge), once LongClaw and the demo app run on all three plugins. By hand on the human's explicit word, never through proj-ship-step, which squashes
    to: 1.5 Merge longshell into main as AGENTS.md (Git workflow) says, once LongClaw and the demo app run on all three plugins
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_315ff573
kind: update
occurred_at: 2026-12-27T05:35:52.444Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6c81be9a.text
    from: "1.1 Foundation: longshell-core with atomic write and replace, the base error type and the unsupported error, and CI that tests packages/ on macOS, Windows and Linux; LongClaw runs on it, which fixes LC-283u and the second save lost while the first is put back; the release audit's source scans cover packages/"
    to: "1.1 Foundation: longshell-core with atomic write and replace, the base error type and the unsupported error, and CI that tests packages/ on macOS, Windows and Linux; LongClaw runs on it, with the spec's first two corrections (one closes LC-283u); the release audit's source scans cover packages/"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6a056c38
kind: update
occurred_at: 2026-12-27T05:35:52.464Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a44a9160.text
    from: 2.4 LongClaw runs on the released packages, packages/ is removed here, and the full gate, audits and probes show nothing changed
    to: 2.4 LongClaw runs on the released packages, packages/ is removed here, and the full gate, audits and probes show no change beyond the spec's listed corrections
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c270d0c7
kind: update
occurred_at: 2026-12-27T08:14:10.026Z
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
id: evt_ace5a236
kind: update
occurred_at: 2026-12-27T08:14:10.049Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f21049f1.text
    from: "1.4 Updater plugin: check, download, verify, install and update pane, with the app answering whether it is safe to restart; the demo app performs a real update on all three systems and probe:update passes"
    to: "Updater plugin: check, download, verify, install and update pane, with the app answering whether it is safe to restart; the restart hold, and the shared administrator prompt moved into longshell-core (ADR 0018), with the spec's last two corrections; the demo app performs a real update on all three systems and probe:update passes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_aecd58a1
kind: update
occurred_at: 2026-12-27T08:14:31.769Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f21049f1.text
    from: "Updater plugin: check, download, verify, install and update pane, with the app answering whether it is safe to restart; the restart hold, and the shared administrator prompt moved into longshell-core (ADR 0018), with the spec's last two corrections; the demo app performs a real update on all three systems and probe:update passes"
    to: "1.4 Updater plugin: check, download, verify, install and update pane, with the app answering whether it is safe to restart; the restart hold, and the shared administrator prompt moved into longshell-core (ADR 0018), with the spec's last two corrections; the demo app performs a real update on all three systems and probe:update passes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5e97f10d
kind: update
occurred_at: 2026-12-27T09:31:52.090Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f21049f1.text
    from: "1.4 Updater plugin: check, download, verify, install and update pane, with the app answering whether it is safe to restart; the restart hold, and the shared administrator prompt moved into longshell-core (ADR 0018), with the spec's last two corrections; the demo app performs a real update on all three systems and probe:update passes"
    to: "1.4 Updater plugin: check, download, verify, install and update pane, with the app answering whether it is safe to restart; the restart hold, and the shared administrator prompt moved into longshell-core (ADR 0018), with the spec's last two corrections; the demo app performs a real update on all three systems and probe:update passes; first settle the three Windows points in the comment \"Deferred to step 1.4\""
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4a7909fc
kind: comment
occurred_at: 2026-12-27T09:31:52.113Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Deferred to step 1.4**, from the sixth review of PR #248 (https://github.com/sachinjain024/longclaw/pull/248#issuecomment-8116975527). All three are about Windows installs. Settle them, and correct the spec, before building the tests.

1. **The MSI that stops early.** Schedule its immediate custom action in InstallExecuteSequence, before InstallInitialize. Tauri's default passive mode skips InstallUISequence, so an action there never runs and the install completes.
2. **The MSI that fails with some files replaced.** A deferred action that fails before InstallFinalize makes Windows Installer roll the files back, which leaves the old version. Either change the files outside the transaction, as the NSIS hook does, or turn rollback off, and say which. Keep the proof that a file had changed where rollback cannot remove it, and state what is there after msiexec exits.
3. **Where the second question is asked.** Tauri's step before exit returns nothing, so an app's "no" there cannot stop the installer. The plugin takes the hold and asks the app again before it calls Tauri's install. Only the last writes belong in the step before exit.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a89f7afe
kind: update
occurred_at: 2026-12-27T09:55:02.156Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6c81be9a.text
    from: "1.1 Foundation: longshell-core with atomic write and replace, the base error type and the unsupported error, and CI that tests packages/ on macOS, Windows and Linux; LongClaw runs on it, with the spec's first two corrections (one closes LC-283u); the release audit's source scans cover packages/"
    to: "1.1a Foundation on macOS, moved without changing behaviour: packages/ with longshell-core (atomic write, conditional replace, count of writes in flight, base error type, app-supplied names) and LongClaw running on it. A CI job tests packages/ on macOS, Windows and Linux, where the replace refuses for now. The release audit's source scans cover packages/, and a guard rejects LongClaw, ticket or project names there. Done when: LongClaw's storage suite passes with its expectations unchanged, and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b4ed4263
kind: update
occurred_at: 2026-12-27T09:55:02.191Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d7e44ec4.added
    to: "1.1b Write safety: the unsupported error, a replace refused on a volume that cannot exchange files, and recovered files, with the conflict message naming them (the spec's corrections 1 and 2; closes LC-283u). Done when: every row of the recovery table passes on macOS, a real FAT32 image is refused with the file unchanged, and the banner test reads the first save from the path it names"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d8a4680f
kind: update
occurred_at: 2026-12-27T09:55:02.223Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d7e44ec4.moved
    from: "14"
    to: "6"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2b2da230
kind: update
occurred_at: 2026-12-27T09:55:02.251Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_203816eb.added
    to: "1.1c Conditional replace on Linux, by exchange rename. Done when: the recovery table passes on the Linux runner, and a volume that cannot exchange is refused; or the refusal is shown to be necessary, with the evidence in the PR"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a77b34e9
kind: update
occurred_at: 2026-12-27T09:55:02.278Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_203816eb.moved
    from: "15"
    to: "7"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e50873e5
kind: update
occurred_at: 2026-12-27T09:55:02.306Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_55e817ac.added
    to: "1.1d Conditional replace on Windows, by the replace that keeps a backup, and the docs of what durability each system gives. Done when: the recovery table passes on the Windows runner; or the refusal is shown to be necessary, with the evidence in the PR"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1bf38cc0
kind: update
occurred_at: 2026-12-27T09:55:02.334Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_55e817ac.moved
    from: "16"
    to: "8"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2474f0ba
kind: update
occurred_at: 2026-12-27T09:55:02.361Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3ba1c480.text
    from: 1.2 Window plugin (restore and zoom), and the demo app with automated window tests on all three systems; LongClaw runs on it
    to: "1.2a Demo app: a small Tauri app in packages/ on the foundation, driven through WebDriver in CI on macOS, Windows and Linux. Done when: a test on each system launches it and reads its window, and the demo app and LongClaw both fail their build if the foundation resolves twice"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_cfa7848f
kind: update
occurred_at: 2026-12-27T09:55:02.387Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_580f39c2.added
    to: "1.2b Window plugin: restore size, place, display and maximized state; LongClaw runs on it. Done when: the demo app's window tests pass on all three systems, and an existing LongClaw window-state file still brings its window back"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_32955b57
kind: update
occurred_at: 2026-12-27T09:55:02.416Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_580f39c2.moved
    from: "17"
    to: "10"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_572ea004
kind: update
occurred_at: 2026-12-27T09:55:02.445Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3a5a1e07.added
    to: "1.2c Zoom, in the window plugin: the ladder of levels and the menu items; LongClaw keeps storing the level. Done when: the demo app zooms on all three systems, and LongClaw's zoom tests and probe:header pass"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_56801527
kind: update
occurred_at: 2026-12-27T09:55:02.473Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3a5a1e07.moved
    from: "18"
    to: "11"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9af6b537
kind: update
occurred_at: 2026-12-27T09:55:02.497Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f63bfb61.text
    from: "1.3 Theme plugin: token build, presets, light/dark/system, picker and contrast checks, with app-supplied tokens; LongClaw runs on it and the theme matrix is unchanged"
    to: "1.3a Token build: base --ls- tokens merged with an app's own file, with gaps, overrides and contrast failures as build errors; LongClaw's --lc- names become aliases in every block that sets the base token. Done when: npm run matrix is unchanged, including the nested theme swatches and project dots"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fb9e7965
kind: update
occurred_at: 2026-12-27T09:55:02.524Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_24e5dbf5.added
    to: "1.3b Theme package: presets, light, dark and system, and the picker with its styles; LongClaw runs on it. Done when: the demo app switches theme on all three systems, and npm run matrix and a11y:audit pass"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_adc1b2a6
kind: update
occurred_at: 2026-12-27T09:55:02.552Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_24e5dbf5.moved
    from: "19"
    to: "13"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4573a033
kind: update
occurred_at: 2026-12-27T09:55:02.581Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f21049f1.text
    from: "1.4 Updater plugin: check, download, verify, install and update pane, with the app answering whether it is safe to restart; the restart hold, and the shared administrator prompt moved into longshell-core (ADR 0018), with the spec's last two corrections; the demo app performs a real update on all three systems and probe:update passes; first settle the three Windows points in the comment \"Deferred to step 1.4\""
    to: "1.4a Administrator prompt: the privileged module moves into longshell-core behind a Cargo feature, and the bundle replacement and the command install both call it there (ADR 0018). Done when: the audit allows only the new file, its self-test rejects a second script executor in each place the spec lists, and probe:update passes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f21c3402
kind: update
occurred_at: 2026-12-27T09:55:02.608Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f241b252.added
    to: "1.4b Restart hold in longshell-core, with one save of several writes, used by LongClaw's current updater (the spec's correction 4). Done when: every macOS row of the spec's save and restart table passes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3c128bcf
kind: update
occurred_at: 2026-12-27T09:55:02.638Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f241b252.moved
    from: "20"
    to: "15"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_11723c26
kind: update
occurred_at: 2026-12-27T09:55:02.667Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_be640ff8.added
    to: "1.4c Updater plugin: check, download, verify, install on macOS and the update pane, with the rule for when a check is due (the spec's correction 3); LongClaw runs on it. Windows and Linux answer unavailable for now. Done when: the automatic-check cases pass on all three systems, the demo app updates itself on macOS, and probe:update and the release audit pass"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b6971698
kind: update
occurred_at: 2026-12-27T09:55:02.696Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_be640ff8.moved
    from: "21"
    to: "16"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_549ffec6
kind: update
occurred_at: 2026-12-27T09:55:02.724Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ad2e1d08.added
    to: "1.4d Updating on Linux. Done when: the demo app, as an AppImage, updates itself on the Linux runner, and a failed install leaves the old version working"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_67ad5e32
kind: update
occurred_at: 2026-12-27T09:55:02.755Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ad2e1d08.moved
    from: "22"
    to: "17"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8d806151
kind: update
occurred_at: 2026-12-27T09:55:02.784Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c4bb6cd9.added
    to: "1.4e Updating on Windows. First settle the three points in the comment \"Deferred to step 1.4\" and correct the spec. Done when: the demo app updates itself from NSIS and MSI installers on the Windows runner, and every row of the spec's table of Windows install failures passes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_84d22381
kind: update
occurred_at: 2026-12-27T09:55:02.813Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c4bb6cd9.moved
    from: "23"
    to: "18"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_56764b01
kind: update
occurred_at: 2026-12-27T09:55:02.842Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_88f23de0.text
    from: 2.3 First 0.x release to crates.io and npm, with every row of the spec's "What the first release must include" passing its check
    to: "2.3a Getting-started guide and plugin guide in the new repository. Done when: a job builds an app by following the first from an empty folder, using packages built from the repository, and the second's example plugin builds and passes, on all three systems"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ce55342c
kind: update
occurred_at: 2026-12-27T09:55:02.871Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7c78be3c.added
    to: "2.3b Platform labels and the release action. Done when: the label check passes, and a trial release to a local registry publishes every package at one version and, run again after a forced failure, publishes only what is missing"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e623dde3
kind: update
occurred_at: 2026-12-27T09:55:02.901Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7c78be3c.moved
    from: "24"
    to: "23"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ae926ebd
kind: update
occurred_at: 2026-12-27T09:55:02.929Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6fef2bd6.added
    to: "2.3c First 0.x release to crates.io and npm, on the maintainer's word. Done when: every row of the spec's \"What the first release must include\" passes against the published packages"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c7f5feea
kind: update
occurred_at: 2026-12-27T09:55:02.958Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6fef2bd6.moved
    from: "25"
    to: "24"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bd11f76f
kind: update
occurred_at: 2026-12-27T09:55:02.987Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3c67c0de.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6eaeeadb
kind: comment
occurred_at: 2026-12-27T09:55:03.015Z
edited_at: 2026-12-27T12:33:45.000Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Step 0.4: the plan.** Each step is now split so that one row is one PR. The letters keep the spec's step numbers true: its "step 1.4" is 1.4a to 1.4f together.

- **The foundation moves first and changes afterwards.** 1.1a changes nothing a person can see, so a failure there is a mistake in the move. The two write-safety corrections, Linux and Windows follow one at a time.
- **The demo app comes before the first plugin.** A plugin's PR has to pass on all three systems (decision 9), so the tests need an app to drive. This also shows early whether WebDriver works on all three.
- **The two pieces the updater shares with the rest of LongClaw go first.** The administrator prompt and the restart hold move while the updater is still in LongClaw, so each can be tested alone.
- **Updating on Windows comes last in step 1.** It has the most unknowns, and the three deferred points belong to 1.4e.
- **Until 1.4d and 1.4e merge,** the updater answers unavailable on Linux and Windows, as the spec allows for a copy that cannot update itself.
- **CI files change in 1.1a and 1.2a.** `/proj-ship-step` does not allow that by default, so the prompt that starts those steps has to.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1e9d7a0b
kind: update
occurred_at: 2026-12-27T09:55:16.539Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b542699b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d8a0f102
kind: update
occurred_at: 2026-12-27T10:19:42.988Z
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
id: evt_ca536a97
kind: update
occurred_at: 2026-12-27T10:19:43.017Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4f47b3ba.text
    from: "2.1 Human: reserve the longpack GitHub organisation and the longshell npm organisation"
    to: "2.1 Human: reserve the longshell npm organisation (the longpackai GitHub organisation exists)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_892c7d0a
kind: update
occurred_at: 2026-12-27T10:19:43.044Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_692ec4aa.text
    from: 2.2 Create longpack/longshell with the packages, demo app, CI, licences, release setup and the bug report template with its check
    to: 2.2 Create longpackai/longshell with the packages, demo app, CI, licences, release setup and the bug report template with its check
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_af07464a
kind: comment
occurred_at: 2026-12-27T10:19:43.069Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

The GitHub organization is **longpackai**, created by the human on 2026-12-27: https://github.com/longpackai. It replaces `longpack` in decision 10, so the repository will be longpackai/longshell. Crate and npm names do not change.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b7f06f15
kind: update
occurred_at: 2026-12-27T11:23:22.193Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d7e44ec4.text
    from: "1.1b Write safety: the unsupported error, a replace refused on a volume that cannot exchange files, and recovered files, with the conflict message naming them (the spec's corrections 1 and 2; closes LC-283u). Done when: every row of the recovery table passes on macOS, a real FAT32 image is refused with the file unchanged, and the banner test reads the first save from the path it names"
    to: "1.1b Write safety: the unsupported error, the package's one list of systems that refuse a conditional replace, a replace refused on a volume that cannot exchange files, and recovered files, with the conflict message naming them (the spec's corrections 1 and 2; closes LC-283u). Done when: on macOS every row of the recovery table and the missing case pass, and a real FAT32 image is refused with unsupported and volume; the platform refusal, forced through the hook, passes on all three systems; each refusal leaves the file byte for byte unchanged and no temporary file; the tests read that list, which names Linux and Windows until 1.1c and 1.1d; and the banner test reads the first save from the path it names"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_19999363
kind: update
occurred_at: 2026-12-27T11:23:22.229Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_203816eb.text
    from: "1.1c Conditional replace on Linux, by exchange rename. Done when: the recovery table passes on the Linux runner, and a volume that cannot exchange is refused; or the refusal is shown to be necessary, with the evidence in the PR"
    to: "1.1c Conditional replace on Linux, by exchange rename. Done when, on the Linux runner: every row of the recovery table and the missing case pass, a volume that cannot exchange is refused with unsupported and volume (a mounted one, or the hook if the runner can mount none), and Linux is off the package's list. If the exchange cannot keep the guarantee, Linux stays on the list instead: the PR gives the evidence, and the native test shows unsupported and platform. Either way a refusal leaves the file unchanged and no temporary file"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9eddedea
kind: update
occurred_at: 2026-12-27T11:23:22.260Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_55e817ac.text
    from: "1.1d Conditional replace on Windows, by the replace that keeps a backup, and the docs of what durability each system gives. Done when: the recovery table passes on the Windows runner; or the refusal is shown to be necessary, with the evidence in the PR"
    to: "1.1d Conditional replace on Windows, by the replace that keeps a backup, and the docs of what durability each system gives. Done when, on the Windows runner: the same as 1.1c, with Windows in place of Linux, and the docs state the durability of all three systems"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6f70261c
kind: update
occurred_at: 2026-12-27T11:23:22.294Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_580f39c2.text
    from: "1.2b Window plugin: restore size, place, display and maximized state; LongClaw runs on it. Done when: the demo app's window tests pass on all three systems, and an existing LongClaw window-state file still brings its window back"
    to: "1.2b Window plugin: restore size, place, display and maximized state; LongClaw runs on it. Done when: on all three systems the demo app's window comes back after a relaunch, a saved frame whose display is gone is moved onto one that is there, and with the system's answer faked as refusing to place a window, the size is restored, there is no error and the result says the position was not; an existing LongClaw window-state file still brings its window back; and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_76581263
kind: update
occurred_at: 2026-12-27T11:23:22.331Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3a5a1e07.text
    from: "1.2c Zoom, in the window plugin: the ladder of levels and the menu items; LongClaw keeps storing the level. Done when: the demo app zooms on all three systems, and LongClaw's zoom tests and probe:header pass"
    to: "1.2c Zoom, in the window plugin: the ladder of levels and the menu items; LongClaw keeps storing the level. Done when: the demo app zooms on all three systems, LongClaw's zoom tests and probe:header pass, and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8e90db0d
kind: update
occurred_at: 2026-12-27T11:23:22.362Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f63bfb61.text
    from: "1.3a Token build: base --ls- tokens merged with an app's own file, with gaps, overrides and contrast failures as build errors; LongClaw's --lc- names become aliases in every block that sets the base token. Done when: npm run matrix is unchanged, including the nested theme swatches and project dots"
    to: "1.3a Token build: base --ls- tokens merged with an app's own file, with gaps, overrides and contrast failures as build errors; LongClaw's --lc- names become aliases in every block that sets the base token. Done when: a test for each shows that a missing value, a base token redefined without being marked as an override, and a contrast failure in either file fail the build, and that a marked override passes; npm run matrix is unchanged, including the nested theme swatches and project dots; and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_030764ef
kind: update
occurred_at: 2026-12-27T11:23:22.395Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_24e5dbf5.text
    from: "1.3b Theme package: presets, light, dark and system, and the picker with its styles; LongClaw runs on it. Done when: the demo app switches theme on all three systems, and npm run matrix and a11y:audit pass"
    to: "1.3b Theme package: presets, light, dark and system, and the picker with its styles; LongClaw runs on it. Done when: the demo app switches theme on all three systems, npm run matrix and a11y:audit pass, and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c294f520
kind: update
occurred_at: 2026-12-27T11:23:22.427Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f21049f1.text
    from: "1.4a Administrator prompt: the privileged module moves into longshell-core behind a Cargo feature, and the bundle replacement and the command install both call it there (ADR 0018). Done when: the audit allows only the new file, its self-test rejects a second script executor in each place the spec lists, and probe:update passes"
    to: "1.4a Administrator prompt: the privileged module moves into longshell-core behind a Cargo feature, and the bundle replacement and the command install both call it there (ADR 0018). Done when: the audit allows only the new file, its self-test rejects a second script executor in each place the spec lists, probe:update passes, and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e366d81f
kind: update
occurred_at: 2026-12-27T11:23:22.459Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f241b252.text
    from: "1.4b Restart hold in longshell-core, with one save of several writes, used by LongClaw's current updater (the spec's correction 4). Done when: every macOS row of the spec's save and restart table passes"
    to: "1.4b Restart hold in longshell-core, with one save of several writes, used by LongClaw's current updater (the spec's correction 4). Done when: every macOS row of the spec's save and restart table passes in LongClaw; the hold's own rows (a save after the hold, a save and the hold at the same moment, and two writes of one marked save) pass in longshell-core on all three systems; and LongClaw's tests show that a ticket being saved refuses the restart, and that a ticket saved during the install is on disk after it"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6c6fa0cd
kind: update
occurred_at: 2026-12-27T11:23:22.491Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_be640ff8.text
    from: "1.4c Updater plugin: check, download, verify, install on macOS and the update pane, with the rule for when a check is due (the spec's correction 3); LongClaw runs on it. Windows and Linux answer unavailable for now. Done when: the automatic-check cases pass on all three systems, the demo app updates itself on macOS, and probe:update and the release audit pass"
    to: "1.4c Updater plugin: check, download, verify, install on macOS and the update pane, with the rule for when a check is due (the spec's correction 3); LongClaw runs on it. Checks work on all three systems. Until 1.4d and 1.4f, download and install on Linux and Windows return unsupported and install, and change nothing. Done when: every automatic-check case passes on all three systems; a development build on each reports unavailable, the server sees no request, and calling download or install directly returns unsupported and install; LongClaw makes no check before both its first paint and its first idle moment; the demo app updates itself on macOS; every macOS row of the save and restart table, and 1.4b's two ticket-save tests, still pass through the plugin; probe:update and the release audit pass; and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_46b19626
kind: update
occurred_at: 2026-12-27T11:23:22.522Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ad2e1d08.text
    from: "1.4d Updating on Linux. Done when: the demo app, as an AppImage, updates itself on the Linux runner, and a failed install leaves the old version working"
    to: "1.4d Updating on Linux. Done when, on the Linux runner: the demo app, as an AppImage, updates itself, every Linux row of the save and restart table passes, and after a failed install the old version still launches"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_93e706e3
kind: update
occurred_at: 2026-12-27T11:23:22.553Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c4bb6cd9.text
    from: "1.4e Updating on Windows. First settle the three points in the comment \"Deferred to step 1.4\" and correct the spec. Done when: the demo app updates itself from NSIS and MSI installers on the Windows runner, and every row of the spec's table of Windows install failures passes"
    to: "1.4f Updating on Windows, with the download page's address shown beside the restart button before it is pressed. Done when, on the Windows runner: the demo app updates itself from NSIS and MSI installers, every Windows row of the save and restart table passes, every case in the spec's table under \"A Windows installer that fails late\" passes for each installer type it applies to, a test reads the address in the pane before the button is pressed, and the docs state for each type and case whether the old version still opens"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ae336b6f
kind: update
occurred_at: 2026-12-27T11:23:22.586Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_88f23de0.text
    from: "2.3a Getting-started guide and plugin guide in the new repository. Done when: a job builds an app by following the first from an empty folder, using packages built from the repository, and the second's example plugin builds and passes, on all three systems"
    to: "2.3a Getting-started guide and plugin guide in the new repository. Done when, on all three systems: a job follows the first guide's own commands and code from an empty folder, with packages built from the repository, and the app it makes launches using all three plugins, with their permissions and styles; and the second guide's example plugin builds and passes its tests"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_664f4e69
kind: update
occurred_at: 2026-12-27T11:23:22.620Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1ac26388.added
    to: "1.4e Settle the Windows installer tests, before any are built: decide the three points in the comment \"Deferred to step 1.4\" and correct the spec. Done when: the spec gives a method for every case, for NSIS and for MSI, that a trial on the Windows runner has shown to work, with the evidence in the PR; and that PR changes no app or package code"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_74f6fa42
kind: update
occurred_at: 2026-12-27T11:23:22.655Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1ac26388.moved
    from: "26"
    to: "18"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_def16ad7
kind: comment
occurred_at: 2026-12-27T11:23:22.690Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**The plan, corrected after the review of PR #249** (https://github.com/sachinjain024/longclaw/pull/249#issuecomment-8117779428). This replaces two points of the comment "Step 0.4: the plan".

- **Until updating on Linux and Windows is built,** checking for updates works on both. Only download and install are refused, as `unsupported` / `install`. The earlier comment said the whole updater answers `unavailable` there, which was wrong: `unavailable` describes one copy, such as a development build, and makes no request, so the automatic-check cases could not have passed. No released app is in this state, because Longshell is first released after step 1.
- **Updating on Windows is now two rows.** 1.4e settles the three points deferred from PR #248 and corrects the spec. 1.4f, which was 1.4e, builds it. The spec change is then reviewed before any test depends on it.
- **Each row's _Done when_ now names the spec's own tests:** the save and restart rows for each system, what a refused replace must leave behind, and where moved tests went.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4106f47c
kind: update
occurred_at: 2026-12-27T11:23:37.404Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d7e44ec4.text
    from: "1.1b Write safety: the unsupported error, the package's one list of systems that refuse a conditional replace, a replace refused on a volume that cannot exchange files, and recovered files, with the conflict message naming them (the spec's corrections 1 and 2; closes LC-283u). Done when: on macOS every row of the recovery table and the missing case pass, and a real FAT32 image is refused with unsupported and volume; the platform refusal, forced through the hook, passes on all three systems; each refusal leaves the file byte for byte unchanged and no temporary file; the tests read that list, which names Linux and Windows until 1.1c and 1.1d; and the banner test reads the first save from the path it names"
    to: "1.1b Write safety: the unsupported error, the package's one list of systems that refuse a conditional replace, a replace refused on a volume that cannot exchange files, and recovered files, with the conflict message naming them (the spec's corrections 1 and 2; closes LC-283u). Done when: on macOS every row of the recovery table and the missing case pass, and a real FAT32 image is refused with unsupported and volume; the platform refusal, forced through the hook, passes on all three systems; each refusal leaves the file byte for byte unchanged and no temporary file; the tests read that list, which names Linux and Windows only as not built yet, until 1.1c and 1.1d settle each; and the banner test reads the first save from the path it names"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bfbcee32
kind: update
occurred_at: 2026-12-27T11:23:37.444Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_580f39c2.text
    from: "1.2b Window plugin: restore size, place, display and maximized state; LongClaw runs on it. Done when: on all three systems the demo app's window comes back after a relaunch, a saved frame whose display is gone is moved onto one that is there, and with the system's answer faked as refusing to place a window, the size is restored, there is no error and the result says the position was not; an existing LongClaw window-state file still brings its window back; and the PR lists where every moved test went"
    to: "1.2b Window plugin: restore size, place, display and maximized state; LongClaw runs on it. Done when: on all three systems the demo app's window comes back after a relaunch with its size, place, display and maximized state, a saved frame whose display is gone is moved onto one that is there, and with the system's answer faked as refusing to place a window, the size is restored, there is no error and the result says the position was not; an existing LongClaw window-state file still brings its window back; and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_17d4ba63
kind: update
occurred_at: 2026-12-27T11:23:37.477Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f241b252.text
    from: "1.4b Restart hold in longshell-core, with one save of several writes, used by LongClaw's current updater (the spec's correction 4). Done when: every macOS row of the spec's save and restart table passes in LongClaw; the hold's own rows (a save after the hold, a save and the hold at the same moment, and two writes of one marked save) pass in longshell-core on all three systems; and LongClaw's tests show that a ticket being saved refuses the restart, and that a ticket saved during the install is on disk after it"
    to: "1.4b Restart hold in longshell-core, with one save of several writes, used by LongClaw's current updater (the spec's correction 4). Done when: every macOS row of the spec's save and restart table passes; the hold's own rows (a save after the hold, a save and the hold at the same moment, and two writes of one marked save) pass in longshell-core on all three systems; and LongClaw's tests show that a ticket being saved refuses the restart, and that a ticket saved during the install is on disk after it"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4a5072d2
kind: update
occurred_at: 2026-12-27T11:23:37.510Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1ac26388.text
    from: "1.4e Settle the Windows installer tests, before any are built: decide the three points in the comment \"Deferred to step 1.4\" and correct the spec. Done when: the spec gives a method for every case, for NSIS and for MSI, that a trial on the Windows runner has shown to work, with the evidence in the PR; and that PR changes no app or package code"
    to: "1.4e Settle the Windows installer tests, before any are built: decide the three points in the comment \"Deferred to step 1.4\" and correct the spec. Done when: the spec gives a method for every case, for NSIS and for MSI, that a trial on the Windows runner, from a throwaway branch, has shown to work; the PR gives the evidence and changes only the spec and this ticket"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_86a363c2
kind: update
occurred_at: 2026-12-27T12:33:32.480Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f21049f1.text
    from: "1.4a Administrator prompt: the privileged module moves into longshell-core behind a Cargo feature, and the bundle replacement and the command install both call it there (ADR 0018). Done when: the audit allows only the new file, its self-test rejects a second script executor in each place the spec lists, probe:update passes, and the PR lists where every moved test went"
    to: "1.4a Administrator prompt: the privileged module moves into longshell-core behind a Cargo feature, and the bundle replacement and the command install both call it there (ADR 0018). Done when: the audit allows only the new file, its self-test rejects a second script executor in each place the spec lists, probe:update passes, LongClaw's tests show that the command install still works through the shared prompt, and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2d87180d
kind: update
occurred_at: 2026-12-27T12:33:32.516Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f241b252.text
    from: "1.4b Restart hold in longshell-core, with one save of several writes, used by LongClaw's current updater (the spec's correction 4). Done when: every macOS row of the spec's save and restart table passes; the hold's own rows (a save after the hold, a save and the hold at the same moment, and two writes of one marked save) pass in longshell-core on all three systems; and LongClaw's tests show that a ticket being saved refuses the restart, and that a ticket saved during the install is on disk after it"
    to: "1.4b Restart hold in longshell-core, with one save of several writes, used by LongClaw's current updater (the spec's correction 4). Done when: every macOS row of the spec's save and restart table passes; the hold's own rows (a save after the hold, a save and the hold attempted at the same moment many times over, with never both and never half a save, and two writes of one marked save) pass in longshell-core on all three systems; and LongClaw's tests show that a ticket being saved refuses the restart, and that a ticket saved during the install is on disk after it"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6c555ce7
kind: update
occurred_at: 2026-12-27T12:33:32.553Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1ac26388.text
    from: "1.4e Settle the Windows installer tests, before any are built: decide the three points in the comment \"Deferred to step 1.4\" and correct the spec. Done when: the spec gives a method for every case, for NSIS and for MSI, that a trial on the Windows runner, from a throwaway branch, has shown to work; the PR gives the evidence and changes only the spec and this ticket"
    to: "1.4e Settle the Windows installer tests, before any are built: decide the three points in the comment \"Deferred to step 1.4\" and correct the spec. Done when: the spec gives a method for every case, for NSIS and for MSI, that a trial on the Windows runner, from a throwaway branch, has shown to work; the spec says where the app is asked the second time, and the trial shows that a no there starts no installer; the PR gives the evidence for both and changes only the spec and this ticket"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_017fb2bc
kind: update
occurred_at: 2026-12-27T12:33:32.587Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f63bfb61.text
    from: "1.3a Token build: base --ls- tokens merged with an app's own file, with gaps, overrides and contrast failures as build errors; LongClaw's --lc- names become aliases in every block that sets the base token. Done when: a test for each shows that a missing value, a base token redefined without being marked as an override, and a contrast failure in either file fail the build, and that a marked override passes; npm run matrix is unchanged, including the nested theme swatches and project dots; and the PR lists where every moved test went"
    to: "1.3a Token build: base --ls- tokens merged with an app's own file, with gaps, overrides and contrast failures as build errors; LongClaw's --lc- names become aliases in every block that sets the base token. Done when: a test for each shows that a missing value in the merged set, a base token redefined without being marked as an override, a contrast failure inside either file, and one that appears only once the two are merged, all fail the build, and that a marked override passes; npm run matrix is unchanged, including the nested theme swatches and project dots; and the PR lists where every moved test went"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_30204c7b
kind: update
occurred_at: 2026-12-27T12:33:32.621Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_692ec4aa.text
    from: 2.2 Create longpackai/longshell with the packages, demo app, CI, licences, release setup and the bug report template with its check
    to: "2.2 Create longpackai/longshell with the packages, demo app, CI, licences, release setup and the bug report template with its check. Done when: CI passes there on macOS, Windows and Linux, and the template's check fails if any field the spec requires is missing or optional, including the distribution and desktop on Linux"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3f2400e7
kind: update
occurred_at: 2026-12-27T12:33:32.656Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_88f23de0.text
    from: "2.3a Getting-started guide and plugin guide in the new repository. Done when, on all three systems: a job follows the first guide's own commands and code from an empty folder, with packages built from the repository, and the app it makes launches using all three plugins, with their permissions and styles; and the second guide's example plugin builds and passes its tests"
    to: "2.3a Getting-started guide and plugin guide in the new repository. Done when, on all three systems: a job follows the first guide's own commands and code from an empty folder, with packages built from the repository, and the app it makes launches using all three plugins, with their permissions and styles; and the second guide's code is taken from an example plugin kept in the repository, which covers commands, permissions, the unsupported error and styles, and builds and passes its tests"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_92fc819b
kind: update
occurred_at: 2026-12-27T12:33:32.691Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7c78be3c.text
    from: "2.3b Platform labels and the release action. Done when: the label check passes, and a trial release to a local registry publishes every package at one version and, run again after a forced failure, publishes only what is missing"
    to: "2.3b Platform labels and the release action. Done when: the labels come from one file and repeat, as limits, the package's list of systems that refuse a conditional replace; the label check passes, and is shown to fail when a package has no label for a system or when a README or the docs disagree with the file; and a trial release to a local registry publishes every package at one version and, run again after a forced failure, publishes only what is missing"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f49e1fae
kind: update
occurred_at: 2026-12-27T12:33:32.725Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6fef2bd6.text
    from: "2.3c First 0.x release to crates.io and npm, on the maintainer's word. Done when: every row of the spec's \"What the first release must include\" passes against the published packages"
    to: "2.3c First 0.x release to crates.io and npm, on the maintainer's word. Done when: every row of the spec's \"What the first release must include\" passes against the published packages, which means running 2.3a's getting-started job again with them, and building and launching the demo app from them, on all three systems"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f03958ae
kind: comment
occurred_at: 2026-12-27T14:47:36.231Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Deferred from the third review of PR #249** (https://github.com/sachinjain024/longclaw/pull/249#issuecomment-8122989124). None of it affects step 1.1a. Each point adds to the _Done when_ of the step it names, so read this before starting that step.

- **1.4c, wording and links:** LongClaw's tests still show its current update wording, and its star count and other website links stay in LongClaw.
- **1.4c, release audit:** its self-test shows the audit still fails on an unlisted permission, on any plugin's default set, and on every permission of Tauri's own updater plugin. The spec asks this of every extraction, so 1.2b, the first plugin LongClaw grants, needs the first two as well.
- **2.3a:** the getting-started job uses the release candidate packages, not just packages built from the repository. 2.3c still runs it again with the published ones.
- **2.4:** the local override that points LongClaw at a Longshell checkout is written down.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_36762e00
kind: update
occurred_at: 2026-12-27T19:52:08.161Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6c81be9a.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5316abd2
kind: update
occurred_at: 2026-12-28T04:00:32.901Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_14088e12.added
    to: "3.1 #250 Optional: packages/Cargo.lock is not in Dependabot's list; add a cargo entry for /packages before the packages are published (.github/dependabot.yml:12)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_abfb4261
kind: update
occurred_at: 2026-12-28T06:20:40.830Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d7e44ec4.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1527312c
kind: update
occurred_at: 2026-12-28T06:35:38.608Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ec40f867.added
    to: "4.1 #251 Consider: say which step carries the evidence, for macOS, that a volume which will not say whether it can exchange files (volume_declares_swap gives None, a network volume for example) answers the exchange honestly, or is refused by its type. The spec's decision order asks step 1.1 to show it for each system; 1.1b proves only the FAT32 case, and 1.1c and 1.1d cover Linux and Windows (packages/longshell-core/src/files.rs:231)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8f1eca6f
kind: update
occurred_at: 2026-12-28T07:10:05.712Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0eca4fad.added
    to: "4.2 #251 Optional: the conflict message can now carry an absolute path, and .conflict-banner p has no overflow-wrap, where .failure-path and .raw-file-path set overflow-wrap: anywhere. A long path may run past the banner's edge. Not verified in WebKit: add it and check once in the app at the panel's narrowest width (apps/desktop/src-tauri/src/core/storage.rs:728, apps/desktop/src/styles.css:3201)"
  - field: checklist.ck_94c0fbc4.added
    to: "4.3 #251 Nit: a doc comment line added in review round 3 is over 100 characters where the rest of the comment wraps at 80; rustfmt does not wrap comments, so the gate does not catch it (packages/longshell-core/src/files.rs:174)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0fb0c9a5
kind: update
occurred_at: 2026-12-28T08:44:11.253Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_203816eb.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b04a62a9
kind: update
occurred_at: 2026-12-28T09:39:25.909Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_97d1e4bc.added
    to: "5.1 #252 Optional: the mounted-volume test passes and only prints a line when no kind mounts or none refuses, so a runner image without mkfs.exfat or passwordless sudo loses the mounted proof with a green job; have CI set a variable that makes it fail when nothing refused (packages/longshell-core/tests/files.rs:1081)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ebeb029e
kind: update
occurred_at: 2026-12-28T09:39:25.950Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_16f4f9b7.added
    to: "5.2 #252 Consider: a plain cargo test on any Linux machine with passwordless sudo runs mkfs, sudo mount, sudo chown and sudo umount; the variable from 5.1 could make that opt-in outside CI (packages/longshell-core/tests/files.rs:991)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1d1e56f7
kind: update
occurred_at: 2026-12-28T10:28:38.390Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_97d1e4bc.text
    from: "5.1 #252 Optional: the mounted-volume test passes and only prints a line when no kind mounts or none refuses, so a runner image without mkfs.exfat or passwordless sudo loses the mounted proof with a green job; have CI set a variable that makes it fail when nothing refused (packages/longshell-core/tests/files.rs:1081)"
    to: "5.1 #252 Optional: the mounted-volume test passes and only prints a line when no kind mounts or none refuses, so a runner image without mkfs.exfat or passwordless sudo loses the mounted proof with a green job; have CI set a variable that makes it fail when nothing refused (packages/longshell-core/tests/files.rs, the refused.is_empty() branch at the end of on_linux::a_mounted_volume_answers_the_exchange_honestly_and_one_that_cannot_is_refused)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2bdf3f89
kind: update
occurred_at: 2026-12-28T10:28:38.441Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_16f4f9b7.text
    from: "5.2 #252 Consider: a plain cargo test on any Linux machine with passwordless sudo runs mkfs, sudo mount, sudo chown and sudo umount; the variable from 5.1 could make that opt-in outside CI (packages/longshell-core/tests/files.rs:991)"
    to: "5.2 #252 Consider: a plain cargo test on any Linux machine with passwordless sudo runs mkfs, sudo mount, sudo chown and sudo umount; the variable from 5.1 could make that opt-in outside CI (packages/longshell-core/tests/files.rs, on_linux::Mounted::mount and its Drop)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4acc93e5
kind: update
occurred_at: 2026-12-28T11:37:01.649Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_55e817ac.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0e8fc6de
kind: update
occurred_at: 2026-12-28T11:48:40.100Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2b72a072.added
    to: "Decide, for the maintainer, from step 1.1d: whether to build the Windows conditional replace from two renames that do not replace (MoveFileExW with no flags), or leave Windows refusing. The evidence is the race test in PR #253: ReplaceFileW replaced every save that landed between its two steps and reported success, and two renames that do not replace kept every one. Building it has three costs: the path holds no file for a moment inside every exchange, a replace can end with two recovered files where the spec says at most one, and the new file does not take on the old one's access control list, attributes or alternate streams. Commit 02a8949c (reachable after the merge as part of refs/pull/253/head) holds a full replace on ReplaceFileW whose only failure was that race"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_49c318b4
kind: update
occurred_at: 2026-12-28T11:48:44.345Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2b72a072.moved
    from: "33"
    to: "9"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_06e7d756
kind: update
occurred_at: 2026-12-28T12:29:08.665Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1bf3e032.added
    to: "1.1e Conditional replace on Windows, by two renames that do not replace (the maintainer's decision from 1.1d, with its three costs accepted). Done when, on the Windows runner: every row of the recovery table and the missing case pass, a save that lands between the two renames is kept and not replaced, a volume that cannot do it is refused with unsupported and volume (a mounted one, or the hook if the runner can mount none), Windows is off the package's list, a refusal leaves the file unchanged and no temporary file, and the spec and the durability docs state the three accepted costs"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c24bef27
kind: update
occurred_at: 2026-12-28T12:29:08.759Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1bf3e032.moved
    from: "34"
    to: "10"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_84867479
kind: update
occurred_at: 2026-12-28T12:29:08.788Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2b72a072.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5ccccd72
kind: comment
occurred_at: 2026-12-28T12:29:08.815Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

The maintainer chose on 2026-12-28 to build the Windows conditional replace from two renames that do not replace, with the three costs listed in the decision item accepted. Step 1.1e builds it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_13f17792
kind: update
occurred_at: 2026-12-28T12:42:05.712Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1bf3e032.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_18944cea
kind: update
occurred_at: 2026-12-29T00:05:18.549Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_93d21823.added
    to: "6.1 #254 Nit: the unit test a_refused_save_calls_a_kept_file_another_change_only_when_it_is_one (apps/desktop/src-tauri/src/core/storage.rs:1784-1841) reaches every sentence through the \"file was removed\" branch of refused_save, because its error has no foundHash and no pathHolds; the package returns a kept file that is the caller's own only with pathHolds: unknown (packages/longshell-core/src/files.rs:644-662), which takes the branch that reads the ticket (storage.rs:719-727). Add pathHolds: unknown and a real ticket file to one row, to pin the branch the real case takes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_27eec828
kind: update
occurred_at: 2026-12-29T00:05:18.576Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_175e5fc2.added
    to: "6.2 #254 Nit: a kept file with no recoveredHash is called another change (apps/desktop/src-tauri/src/core/storage.rs:741-743), and the test's comment at storage.rs:1819-1820 says it is still what came off the path after another save; after a save that landed inside the first exchange it can be the version this save was built on (packages/longshell-core/src/files.rs:396-404, came_off_hash unread at files.rs:643). Use \"The bytes this save displaced were kept at ...\", which is true in every case, or correct the comment"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6d397d84
kind: update
occurred_at: 2026-12-29T07:37:23.484Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3ba1c480.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 1.2a: the demo app, and what was decided while building it.

- **Where it is.** `packages/demo`. It is an app, so it has its own lockfile and is not in the packages' workspace. It has one window with a note in it, saved through `longshell-core`.
- **How it is driven on macOS.** By the way Tauri documents: a WebDriver server inside the app, from `tauri-plugin-wdio-webdriver`, the server half of the WebdriverIO service. macOS has no driver for its webview, so nothing outside the app can do it. The same server is used on Windows and Linux, so one test runs on all three and no driver is installed.
- **Only the test build has the server.** It is behind the `webdriver` Cargo feature, with its permission. A test reads the dependency list both ways.
- **The client is plain Node, with nothing from npm.** The tests speak the WebDriver protocol over HTTP. The WebdriverIO runner was tried first: it adds about 300 packages, and `npm audit` reported 33 open advisories in them (27 on its newest line). The server answers standard WebDriver, so a later step can change the client without touching the app.
- **Resolves twice** means Cargo would put two `longshell-core` packages in one build, for example when two plugins ask for different versions. The crate now claims a `links` name, and Cargo allows one package per build to hold one. So every app on the foundation fails at the first step of any build, with no check of its own to keep. Tests show the refusal for the foundation, the demo app and LongClaw, each from its own manifest and lockfile, and each with the passing case beside it.
- **The demo's lockfile was seeded from LongClaw's.** A fresh resolve on 2026-12-29 took `tauri-macros` 2.8.1, which `tauri` 2.11.5 and 2.11.6 do not compile with. LongClaw's own lockfile holds 2.6.3 and is not affected.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5d49b322
kind: update
occurred_at: 2026-12-29T09:14:23.395Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_365da3a5.added
    to: "7.1 #257 Consider: the Demo app job builds Tauri from nothing on three runners for every pull request, whatever it touches, and lints and builds it more than once; it took about 4.5 minutes on Linux and 7.5 on Windows, and macOS runners were short. No job in the workflow has a Cargo cache or a paths rule, so decide for the whole workflow whether to add either (.github/workflows/ci.yml:70)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_51e49e9a
kind: update
occurred_at: 2026-12-29T10:25:53.764Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5d386a22.added
    to: "7.2 #257 Optional: the demo's reload check can read the page that is about to be replaced. The WebDriver server's refresh answers before the new page has loaded, the old page's field already holds the typed words, and the status read next can still be \"Saved.\", so the test can fail when nothing is wrong. Wait for the status \"This is the saved note.\" first, which only the new page shows, and then assert the field's value. Read from the code, not reproduced (packages/demo/tests/webdriver/window.test.mjs:91)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e53ce89c
kind: update
occurred_at: 2026-12-29T10:25:53.821Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dfddb4b7.added
    to: "7.3 #257 Nit: the command list in AGENTS.md names test:packages and the other test commands and not test:demo, which is only in the paragraph about the demo app further down (AGENTS.md:239, AGENTS.md:395)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ddc8debb
kind: update
occurred_at: 2026-12-29T11:22:08.621Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_580f39c2.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 1.2b: the window plugin, and what was decided while building it.

- **Where it is.** `packages/tauri-plugin-longshell-window`. LongClaw's three window modules moved there, and `src-tauri/src/window.rs` is what is left: LongClaw's names, that a first launch fills the display, and the `window_shown` diagnostic line.
- **It is built and tested in the demo's workspace, not the packages'.** A Tauri plugin needs what a Tauri app needs to build, and the Packages job's Linux runner does not have it. As a default member of the demo's workspace, its tests run in the Demo app job on all three systems with no workflow change. `test:packages` and `lint:packages` name it, so `verify` still runs the moved tests.
- **How an app uses it.** The window is `"create": false`, the app registers `Builder::new(names).build()`, and calls `open(app, label, folder)` from `setup`. The first launch's size and the minimum come from the window's entry in `tauri.conf.json`. Opening maximized the first time is the app's choice: LongClaw says yes, the demo does not.
- **The record is the same file in the same format.** One field is new, `side_borders` (outer width less content width), which Windows and Linux need and macOS measures as 0. A record that holds 0 is written without it, so the file a Mac writes is byte for byte the file 0.5.0 wrote. The flag is still `zoomed` in the file.
- **A display that is gone** keeps the current rule: the window opens on the main display as a first launch does.
- **A system that refuses to place a window.** The plugin does not ask for a position there, restores the size, and returns no error. `Restored` says `size: true, position: false`. Wayland is such a system, told from the session's variables. `Placing::Refused` fakes the answer for tests, and the demo's test build takes it from a variable.
- **One command, `restored`.** The demo grants `longshell-window:allow-restored` and shows the answer. LongClaw does not call it and grants nothing, so its permission list is unchanged. No command moved in this step.
- **The release audit's permission list is now a rule with a self-test.** It rejects an unlisted permission, a plugin's default set, and any permission of Tauri's own updater plugin, and `release:audit` runs the self-test first.
- **No npm package yet.** `@longshell/window` would hold one typed call that LongClaw does not use. It starts with the first call LongClaw makes.
- **One change for Linux.** Before a debounced write, the worker reads the window once more. GTK says a window is maximized after the resize that maximizing caused, and sends no event when it does, so the maximized frame would have been saved as the frame to return to.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5d3142ad
kind: comment
occurred_at: 2026-12-29T11:41:58.965Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Step 1.2b, two notes after the first CI run.

- **A correction to the note above.** It says GTK reports a window as maximized after the resize that maximizing caused. That was read from the windowing library's source and was not observed. The Linux job passes with the extra read in place, which does not show that it was needed.
- **The resolve test now asks Cargo for no colour.** A CI job asks Cargo for colour, and the mark of a repeated package then came in colour. Once the window plugin also depended on the foundation, the demo's test counted the foundation twice on Linux and Windows. The helper in `packages/longshell-core/tests/support` is shared by the foundation, the demo and LongClaw, and the failure was reproduced locally with `CARGO_TERM_COLOR=always` before the fix.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b983088e
kind: comment
occurred_at: 2026-12-29T13:25:41.014Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Step 1.2b, what the review added.

- **Nothing is recorded while the window is minimized.** Windows parks a minimized window far off every display and reports that as a move, and it would have been saved as where the window was left. The recorder takes nothing from a window that says it is minimized: not at the event, not at the read made as a write comes due, not at exit. A move made just before minimizing is still saved. The WebDriver test asks the window for a sign that it is minimized, fails on Windows without one, and is skipped with the reason on another system.
- **On Windows a saved frame may reach one border past the left, right and bottom edges of the usable area.** The outer frame there includes the invisible borders a window is resized by, so a window left against an edge would otherwise come back a border's width inside it. **This is not observed.** No test leaves a window against an edge on Windows. That the border is half the recorded `side_borders`, that the bottom border is as deep, and that the top has none are read from the windowing library, not measured. The rule is tested on every system through a parameter.
- **The border a frame may reach past is never more than 16 points**, whatever the record says. The record is a file, and a damaged one must not open a window mostly off its display.
- **A second `open` is an error and builds nothing.** One window in an app is restored. Neither that error nor the exit write as reached from the app's exit event has a test: both need a Tauri app in a test.
- **A record that cannot be turned into JSON is reported as `Io`.** It was `Internal` in LongClaw, and the foundation has no such code.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b3331de8
kind: update
occurred_at: 2026-12-29T14:01:18.172Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_cfbda386.added
    to: "8.1 #259 Consider: on Windows with two displays at different scales, a window left on the second display can come back on the first. Each display's frame in pixels is divided by that display's own scale, and Windows lays its displays out in pixels, so the frames in points of a 100% display and a 150% display beside it overlap and one saved position names a place on both (packages/tauri-plugin-longshell-window/src/state.rs:346, src/launch.rs:167). Traced from source, not observed: CI has one display. One display, or displays at one scale, are not affected. A fix would compare the display the window is on after the build with the one decided, and move it by pixels when they differ"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_17b0b7f7
kind: update
occurred_at: 2026-12-29T17:08:37.596Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_3a5a1e07.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 1.2c: zoom in the window plugin, and what was decided while building it.

- **Where it is.** `packages/tauri-plugin-longshell-window/src/zoom.rs`: the ladder of eleven levels from 50% to 200%, the step, the restore, two commands (`zoom` and `restore_zoom`), three menu items and one event. The ladder and its rules are LongClaw's, unchanged.
- **LongClaw keeps storing the level.** It is still a device preference, written and read by the webview. `zoom.ts`, `devicePreferences.ts` and their tests are unchanged apart from comments. Only the names in `api.ts` changed: `zoom_app` is now `plugin:longshell-window|zoom`, `restore_zoom` is `plugin:longshell-window|restore_zoom`, and the event `longclaw://zoom` is `longshell-window://zoom`.
- **The plugin makes the menu items and sets no menu.** `zoom_menu_items` gives the app _Actual Size_, _Zoom In_ and _Zoom Out_ with the same words and keys as before. The app puts them in its own menu and passes its menu events to the plugin's `on_menu_event`, which sends the window the intent. The plugin registers no menu listener of its own. LongClaw still puts the items at the top of View, on macOS only. The items' ids now start with `longshell-window-`, so they cannot match an app's own item.
- **LongClaw grants the two commands by name.** `longshell-window:allow-zoom` and `longshell-window:allow-restore-zoom` are in the capability and in the release audit's exact list. `restored` is still not granted. The capability's description says what the two do.
- **A webview that refuses to zoom** is reported with the foundation's `io` code. LongClaw's command used `internal`, which the foundation does not have. The webview ignores the failure and stays at the size it was, as before, so nothing a person sees has changed.
- **No npm package yet, which departs from the 1.2b note.** That note said `@longshell/window` would start with the first call LongClaw makes, and these two are the first. The typed calls stay in LongClaw's `api.ts` under the plugin's names. A package needs its own build, its own tests on three systems and a way for LongClaw to depend on it by path, and the tests would need a CI job, which this step may not add. Step 1.3b brings the first package with components and needs all of that anyway. A reviewer may want this decided differently.
- **Five new LongClaw tests replace what the compiler no longer checks.** The command names, the event name, the level that means actual size and the ladder the frontend tests walk are now spelled in two places, a package and LongClaw's webview. The tests in `src-tauri/src/zoom.rs` read the webview's source and the capability and compare them with the plugin's own values.
- **The demo zooms by buttons and by its menu.** Its page has _Zoom out_, _Actual size_ and _Zoom in_, and says what level it is drawn at. It stores the level in `zoom.txt`, through the foundation, and puts it back at the next launch. It puts the plugin's items in a View menu on all three systems. Tauri's usual menu has a View menu only on macOS, so the demo adds one elsewhere.
- **How the tests know the page zoomed.** They count the CSS pixels across the page, which is the window's width divided by the level. At 125% an 800 point window is 640 wide. The level stored is read from the file.
- **No test can press an item in a menu bar.** WebDriver cannot reach one. The demo's test build has a command, `choose_menu_item`, that finds the item in the app's menu by its id and hands the app's menu handler the event a press makes. So the tests show the items are in the menu and that the event reaches the page and zooms it. They do not show the system delivering a press.
- **The keys beside the menu items are shown, not relied on.** The demo's page handles no keys. Whether Control with `=`, `-` or `0` reaches the menu on Windows and Linux was not observed. LongClaw's page takes the keys itself, as before.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_52faddb1
kind: comment
occurred_at: 2026-12-29T17:34:15.253Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Step 1.2c, two findings from the first CI run. Both come from the demo now having a menu bar on Windows and Linux.

- **On Windows a restored window came back short by the depth of the menu bar**, 540 by 400 where it was left 540 by 420, and would have lost that much at every launch. The saved title bar is the outer height less the content height, so it holds the menu bar. The window is built at a content size, and Windows sizes it without counting a menu bar. The plugin now reads a restored window after it is built, while it is hidden, and sizes its content again if its outer size is not the saved one. This is for Windows alone: macOS and Linux build what they are asked for, so LongClaw's launch is unchanged. The rule is a pure function with tests on every system. The fix was compiled for Windows on a Mac and is shown only by the Windows job. Any app with a menu bar on Windows had this defect since 1.2b, which no test there could show because the demo had no menu.
- **On Linux the menu bar resizes the window as it opens**, so the app saves the window's record at once, where before it saved none until the window moved. The demo's note test expected the note to be the only file in its folder. It now allows the window's record beside it and still fails on a temporary file.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2c0fc56d
kind: update
occurred_at: 2026-12-29T18:01:59.025Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6edb84d0.added
    to: "9.1 #260 Optional: the window plugin has no npm package. The spec says the npm package holds the typed calls and LongClaw's API module re-exports them (docs/specs/LC-319p-longshell.md:311), and the two zoom calls are the first LongClaw makes of the plugin; they are spelled by hand in apps/desktop/src/api.ts:759. Build @longshell/window with restored, zoom, restore_zoom and the zoom event, have api.ts re-export them, and then remove the five tests in apps/desktop/src-tauri/src/zoom.rs that read the webview's source for the plugin's names. Deferred from step 1.2c because the spec asks for a package's tests on all three systems (docs/specs/LC-319p-longshell.md:382), the Packages job runs only Cargo, and that step could not change CI. It fits with step 1.3b, which brings the first package with components and its build"
-->
### Claude Code updated this ticket

Step 1.2c, what the review changed.

- **The npm package for the window plugin is now checklist item 9.1**, and no longer only a note. It was not built in this step: the spec asks for a package's tests on all three systems, the Packages job runs only Cargo, and this step could not change CI.
- **Zoom is for one window in an app**, as the restore is, and the plugin's docs now say so. One level is held for the app, a step is applied to the webview that asked, and a pressed menu item is sent to every window.
- **The Windows size fix also runs when the saved display is gone.** That frame is decided from the saved title bar too, which holds the menu bar. A first launch, with no record, is left at the content size the app configured. The demo's test for a display that is gone now checks the size on Windows.
- **The demo drops a stored level that is not on the ladder**, by storing actual size in its place, and puts the stored level back in the same line as the steps, so a step asked for meanwhile is not written over.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4139f500
kind: comment
occurred_at: 2026-12-29T18:35:33.416Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Step 1.2c, what the second review changed.

- **On Windows a first launch now opens with the content the app configured.** With a menu bar it opened 20 points short, because Windows takes the menu bar out of a window's content after sizing it. With no record the title bar is a guess, so the outer size is no test there: the plugin compares the built content with the configured content and sizes it again if they differ. The demo's first test reads the page's size on Windows. As with the fix for a restored window, this is for Windows alone and is shown only by the Windows job.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6bf2af8c
kind: update
occurred_at: 2026-12-29T19:10:42.776Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5d386a22.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 1.2c, what the third review changed.

- **Item 7.2 is done.** The demo's note test failed on the macOS runner on this branch, by the race the item describes: after the reload it waited for the field and then read the status once, and the status was still empty. It now waits for the status the new page writes last, and then reads the field.
- **On Windows the record kept for a window that never moves is the window as it was built.** It was the frame decided before the build, which on a first launch has a guessed title bar and no borders. Saved at exit, that guess would have been fitted at the next launch as if it had been measured, and the window would have come back smaller. On macOS and Linux the record is still the decided frame, as before.
- **A new test closes a first launch untouched and opens it again**, on all three systems. It closes the window through the driver, which ends the app the way its close button does, so the app saves the window as it ends. The other tests end the app by killing it, which saves nothing.
- **Only Windows gives a first launch the content the app configured.** The comments said the other systems build what they are asked for, which is true of the outer size from one launch to the next and not of the page: from a configured 800 by 600 the page is 800 by 575 on Linux, where the menu bar comes out of it, and 800 by 569 on macOS, where the configured size is the outer size. Nothing drifts on either. The comments now say this, and the behaviour there is unchanged.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1481c353
kind: update
occurred_at: 2026-12-29T19:38:59.683Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_decfc9aa.added
    to: "9.2 #260 Nit: content_to_fit and content_as_asked are exported from the window plugin (packages/tauri-plugin-longshell-window/src/lib.rs:98), and the only code that calls them is fit_to_decided, which is compiled on Windows alone (src/launch.rs:247, src/launch.rs:253). They are rules of the launch, not something an app calls. If the public surface is trimmed before a release, make them pub(crate), with an allow(dead_code) for the systems that do not fit"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6e604cf5
kind: update
occurred_at: 2026-12-29T20:47:31.487Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f63bfb61.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 1.3a: the token build, and what was decided while building it.

- **Where it is.** `packages/longshell-theme` is `@longshell/theme`, the first npm package. Its build is `tokens/index.mjs` (`buildTokens`, `mergeTokens`, `renderCss`) and its base tokens are `tokens/base.json`, under `--ls-`. LongClaw depends on it as a `file:` dev dependency, so `apps/desktop/package-lock.json` gained a link entry and nothing else.
- **The format is the one LongClaw's file already had,** with four additions: `derived` (a token worked out from others, written with `{name}` references), `contrast` (the pairs that must stay readable), `$meta.overrides` (the paths of the base tokens an app replaces on purpose) and `$prefix` on a colour group. An override is marked by its path in the file, such as `font.ui`, and a mark the base does not have, or the app does not use, also fails.
- **What moved to the base, and what stayed.** Base: the three font stacks, type, space, radius, border, the shared sizes (row, control, chip, checkbox, glyph), motion, elevation, the neutral and feedback colours, the shares for the accent's variants, the five presets' accent, and the accent's soft, wash, ring, hover, active, border and rail variants with the focus ring. LongClaw's file keeps status, priority, label and avatar colours, the tile, the agent accent, the terminal, the card and panel sizes, the layers, the pulse, and the acknowledgement.
- **The agent accent is set with the appearance, not with the preset.** It was repeated in each of the five presets and is now one token, as the spec says. One case differs: an element with `data-theme` and no `data-lc-theme` used to keep the agent accent it inherited, and now takes its own appearance's. The app never draws one, since the root, the swatches and the rail dots carry both attributes.
- **The base's fonts are the system's own, and LongClaw overrides all three.** So the marked override is used by the real build, not only by a test.
- **The aliases are LongClaw's, in `src/tokens/tokens.mjs`.** The build returns blocks whose lines say which file each token is from, and LongClaw adds `--lc-<name>: var(--ls-<name>)` after every base line, in the same block. The preset's accent keeps its old names: `accent` is `accent-human`, `on-accent` is `on-accent-human`.
- **Contrast pairs are declared in the token files and checked by the build.** `a11y-check.mjs` no longer has a list of its own. It prints the build's results and still checks the human and agent accents under colour-vision deficiency, which the build knows nothing of. `accessibility.md` was regenerated: 205 rows became 147, because the agent's pairs were listed once per preset, and all 129 distinct colour pairs of the old report are in the new one with the same ratio.
- **Everything that read `design-tokens.json` for a base value now reads the merged set** through `readTokens()`: the stacking, card-height and tile-contrast guards, the Claude Design emitter (its three files are unchanged) and the contrast report. The trust-line guard follows a font through `--ls-` names too.
- **The package's tests run on macOS only for now.** They are `node --test`, inside `test:packages`, so `verify` runs them in the Desktop quality gate. The Packages jobs run Cargo alone, and running these on Windows and Linux needs a workflow change, which this step may not make. The build is plain file reading and arithmetic. Step 1.3b needs that job for the picker anyway.
- **No linter reads the package's JavaScript.** Prettier formats it.
- **`npm run matrix` is unchanged.** It has no stored baseline, so the renders of the run before the change were kept and compared.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_58ce0a51
kind: update
occurred_at: 2026-12-29T21:19:50.229Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_99280e8e.added
    to: "9.3 #261 Optional: the theme package's tests run on macOS only. They are node --test inside test:packages, so they run in the Desktop quality gate and in no Packages job, while AGENTS.md:390 said the packages' tests also run on Windows and Linux. Running them on all three needs a job in .github/workflows/ci.yml, which step 1.3a could not add. Step 1.3b needs that job for the picker"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d4d0b87b
kind: update
occurred_at: 2026-12-29T22:32:41.043Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5a515bb6.added
    to: "9.4 #261 Nit: the token build drops an app value that is not a group, set where the base has nothing, with no message. A top-level number or list, a preset that is null and a colour group that is a string all build, and the token the developer wrote is not there (packages/longshell-theme/tokens/index.mjs:149, also :202, :230 and :261). The check from round 2 (notAGroup, index.mjs:387) names the value only where the base has a group. Make it the same format problem, with one test"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7547aa6e
kind: update
occurred_at: 2026-12-29T22:32:41.114Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_8dadb626.added
    to: "9.5 #261 Nit: the token build tests $meta.presetAttribute against a pattern and not for being text, so true passes and the preset selectors become [true=\"indigo\"], and null passes and falls back to data-ls-theme (packages/longshell-theme/tokens/index.mjs:323). Refuse a value that is not text beside the pattern, with one test"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f74b1b6c
kind: update
occurred_at: 2026-12-29T23:49:47.368Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_24e5dbf5.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 1.3b: the theme package, and what was decided while building it.

- **Where it is.** `@longshell/theme` (`packages/longshell-theme`) now has four parts. `index.js` is the plain half: the five presets (`PRESETS`), which appearance a choice of system, light or dark means (`resolveAppearance`), following the system while the app is open (`followAppearance`), and writing the appearance and the preset on an element (`setAppearance`, `setPreset`). `react.js` is the picker, its swatch and `useResolvedAppearance`. `styles.css` is their rules. `tokens.css` is the base tokens already built, for an app with none of its own.
- **The package is plain JavaScript with hand-written `.d.ts` files, and has no build.** The demo's page has no build step, so it loads the same files a bundler would. The React half is written with `createElement` for the same reason. LongClaw's typecheck reads the `.d.ts` files, and nothing checks them against the JavaScript beside them except the package's tests.
- **LongClaw runs on it.** `App.tsx` stamps the root through `followAppearance`, `setAppearance` and `setPreset`, and its list of themes is the package's `PRESETS`. `ThemePicker.tsx` and `ThemeSwatch.tsx` stay, as thin wrappers, so no component that uses them changed. They pass LongClaw's preset attribute, `data-lc-theme`, and the words `Theme`.
- **The agent third of the swatch is LongClaw's.** The package knows one accent for each preset, so its swatch draws that and then whatever the app puts after it. LongClaw puts the agent third there, with one rule of its own (`.swatch-agent`). The picker takes a `swatch` prop so LongClaw's cards show the pair as before.
- **The appearance control did not move.** The three-way System, Light, Dark control in settings is LongClaw's segmented control, which it shares with the view switch and the estimate scale under one set of rules. The package has the three choices and what they mean, and no control for them. The demo uses plain radio buttons.
- **Class names.** The moved rules are `ls-theme-*`, one class each, and read `--ls-` tokens. `.theme-swatch`, `.theme-picker`, `.theme-option` and their descendants are gone from LongClaw's `styles.css`. One rule there still names the package's class: `.menu-row .ls-theme-swatch`, which makes the swatch smaller in a menu row. The one rule of the package with more than a class is the card the keyboard is on, `.ls-theme-option:has(.ls-theme-option-input:focus-visible)`.
- **The package's stylesheet is imported from the four entry points** (`main.tsx` and the three perf pages), before LongClaw's. An `@import` at the top of `styles.css` was tried first and moved every line of that file down by three, which `panel-width-guard` caught.
- **One copy of React.** The package is linked from outside `apps/desktop` and has no `node_modules`, so both vite configs `dedupe` React, and `tsconfig.json` maps `react` to the app's types. Without the mapping the picker's types resolved to nothing and were silently `any`. `@longshell/theme` moved from `devDependencies` to `dependencies`, with React as an optional peer, and the lockfile changed by those lines only.
- **Where the package's tests run.** `tests/theme.test.mjs` needs no page and runs under `node --test`. `tests/dom/picker.test.js` needs React and a DOM, which the package does not install, so it runs from `apps/desktop` through `vitest.theme.config.ts` on LongClaw's copies. Both are in `test:theme`, so in `verify`. They still run on macOS only (item 9.3): running them on Windows and Linux needs a job in the workflow, which this step could not add.
- **The demo switches theme on all three systems.** Its page has an _Appearance_ group and the picker, and its own stylesheet now reads tokens only. `build.rs` copies five files of the package into `ui/theme/`, which git ignores, since the page cannot import a package by name. The picker's markup is written by hand in `ui/theme.js` with the package's class names, because the React picker cannot load without a build. So the demo shows the package's tokens, styles, presets and switch at work on each system, and does not run the React component. The demo stores the choice in `theme.txt`, through the foundation.
- **How the tests know the theme switched.** They read the colours the window drew, as the browser worked them out: the page's background, its words, the accent on the Save button and on each swatch. They compare those with the package's `base.json`. Each swatch has to show its own preset in the page's appearance, which is the nested case the aliases were built for.
- **The arrow keys in the demo's test are WebDriver's.** The test build's server gives the page key events and moves the choice along the radio group itself, as a browser does for a real key. So the test shows that the picker is one radio group and that a move switches and stores the theme. It does not show the system delivering a key. A system changing its appearance while the app is open is not shown in a window either: no test can change a runner's appearance. The package's tests show it with a stand-in for the system, and LongClaw's own test still does.
- **`npm run matrix` is unchanged.** It has no stored baseline, so the renders of two runs on the base commit were kept and compared with three runs on this branch. The matrix is not the same byte for byte from one run to the next on the same code: the two base runs differed from each other in 11 of 126 renders. 125 renders of this branch were identical to a base render in at least one pairing, among them all 8 of each state that draws a swatch or the picker (`settings`, `theme-submenu`, `settings-menu`, `menu`, `palette`). The one left, `error-slate-light`, differs in a box of 6 by 8 pixels: the count of seconds in a card's "file changed · 1s", which also differs between runs of the same code on the other axes.
- **Item 9.1, the window plugin's npm package, was left alone.** It is not a few lines: it needs the same wiring this package got, its own tests, and the five Rust tests removed.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fbec163c
kind: comment
occurred_at: 2026-12-30T00:31:26.848Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

1.3b, after the first review of PR 262. (1) The picker's radio buttons now carry a roving tab index: 0 on the chosen card, -1 on the rest, in the package's component and in the demo's hand-written picker. The first run of a new audit row (a11y:audit A25, Settings → Theme) walked from Dark straight past the picker: the audit's WebKit leaves a radio button with no tab index out of the Tab order, as it does a button. This changes the app for a person using the keyboard: Tab now stops on the picker, in Settings and in the create form (same component; the create form is not walked by the audit). Where the stored theme is not one of the presets, the first card is the stop. A25's self-test removes only the tab index and the row goes red. (2) The package's stylesheet is imported by the four entry points, not by styles.css; AGENTS.md said otherwise and is corrected, and themeStyles.test.ts fails on a script at the top of src or perf that imports styles.css without the package's file before it. (3) One change outside the step: App.rail.test.tsx waits for the focus on Try Again (LC-300i's test). It read the focus once, straight after the button was found, while the pane takes the focus in an effect; CI's quality gate failed on it once on this branch. Not reproduced here: 8 runs under heavy CPU load and every verify run passed. Test only; no terminal code changed. (4) The audit's stub now answers update_project_theme, which A25's arrow keys need.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b5cf5e57
kind: comment
occurred_at: 2026-12-30T01:05:55.610Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

1.3b, after the second review of PR 262: the roving tab index on the picker's radio buttons, the audit row A25 and the stub that row needed are taken out again. Tab stopping on the picker is a change a person can notice, and the spec lists four corrections as the only deliberate ones (docs/specs/LC-319p-longshell.md:112); a fifth is the maintainer's decision and is not made here. The picker behaves under the keyboard as it does on the longshell branch: its cards have no tab index. The package's comment and README now say that, and no longer say Tab reaches the group. The question is LC-337d. Kept from the first review: the wait in App.rail.test.tsx, the corrected AGENTS.md paragraph and themeStyles.test.ts.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fe8538d9
kind: update
occurred_at: 2026-12-30T02:15:54.656Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e2ec94db.added
    to: "9.6 #262 Nit: a comment in the theme matrix cites the two places App stamps the theme as App.tsx:745,782 (apps/desktop/perf/theme-matrix.mjs:1370). They are at apps/desktop/src/App.tsx:1653 and :1682. It was already wrong before 1.3b, which re-pointed the citation on the next line and left this one"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a596247f
kind: update
occurred_at: 2026-12-30T03:41:26.526Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f21049f1.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b75b8bf3
kind: comment
occurred_at: 2026-12-30T03:41:26.584Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Step 1.4a: the administrator prompt is the foundation's.** Decisions made while building it:

- **The feature is `administrator-prompt`, and the module is `longshell_core::privileged`.** It is compiled on macOS only and only with the feature. LongClaw asks for it; the demo app does not, and its lockfile holds no AppleScript crate at all.
- **Nothing about what runs as root changed.** The two scripts, the shell quoting, the AppleScript literal, the reading of the reply and the call into AppleScript moved as they were. The tests kept their assertions and now use an example app's names, because a package may not name LongClaw.
- **The caller supplies the main thread.** `MainThreadPrompt::new` takes a function that runs a job on the app's main thread. LongClaw's one copy of that hop is `src-tauri/src/administrator.rs`, which both the bundle replacement and the command install use.
- **The caller supplies the sentence, as an argument to `Privileged::run`.** The command install passes the sentence it has always shown, which now lives beside it in `platform/macos.rs`. The bundle replacement passes none. Because it is an argument, the fakes in `tests/command_install.rs` and `tests/bundle_replace.rs` see it and assert it. This is the one widening: the sentence was one of two fixed values inside the module and is now any text a caller gives, quoted by the module as before. The spec asks for it.
- **The audit's exemption is one whole path,** `packages/longshell-core/src/privileged.rs`. The old rule matched the end of a path, which would have let any package's `src/privileged.rs` through once packages were scanned by it. LongClaw, the terminal host and the packages all ask one function. The self-test also fails if the scan does not read that file.
- **The packages test the module without a CI change.** `longshell-core` lists itself as a dev-dependency with the feature on, so the Packages job's plain `cargo test` and `cargo clippy --all-targets` read the module on macOS. A build of the library alone still leaves it out. Check this again before publishing (2.3b), since a published crate cannot carry a path dev-dependency on itself.
- **ADR 0018 said its two replaced statements apply "from the PR that extracts the updater".** The plan moves the module first, so that phrase now names this step.
- **`probe:update` needs a release archive, and `build:app` leaves none on a machine without the updater key.** The run named one made with the release script's own `tar` command. Later steps that quote the probe will need the same.
- **A build folder with hundreds of thousands of stale files makes the first terminal a test opens take over five seconds,** which fails one of LC-306z's three tests every run, on the base commit too. Removing the stale files cleared it. Recorded here because it looks like a flake and is not one.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_be1f0fc0
kind: update
occurred_at: 2026-12-30T05:13:53.701Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f241b252.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

**Step 1.4b: the restart hold is the foundation's, and LongClaw's updater takes it.** Decisions made while building it:

- **The hold and the count are one lock.** `longshell_core::RestartHold` is granted under the lock that counts running saves, so "no save is running" and "the hold is granted" are one step. `try_take` answers once. `take_after_saves` waits, and is what the updater uses on macOS.
- **A save that begins while the hold waits is not refused.** It is waited for as well, and the hold comes at the first moment nothing is running. Refusing it would cut a save of several writes in half, and the spec says saves carry on as normal while the update installs.
- **A marked save is one more running save, and nothing else.** `begin_save` returns a guard, and the writes inside count as they always did. No write needs to know it is inside one: the hold cannot be held while the guard is alive, so nothing inside is ever refused. The writes may be on other threads.
- **LongClaw marks** attaching a file (the bytes, then the ticket), creating a ticket (the folder, then the file), creating a project, saving project settings (the settings, the agent instructions, the registry) and saving the registry (the backup, then the file). The command line is another process and takes no hold.
- **The last writes are `atomic_write_at_exit`,** which the hold does not refuse and the count does not see. The window plugin's exit write uses it, through `WindowStateStore::write_at_exit`. A debounced write the hold refuses is left for the exit write, and is not logged as a failure.
- **`restarting` is a new code in the foundation.** LongClaw shows it as `io`, recoverable, with `reason: restarting` in its context and the sentence "Your change was not saved because LongClaw is restarting to update." It is not a new code in LongClaw's closed set (ADR 0010), which would have changed what the webview is sent for a refusal a person can meet only in the instant the app exits. The package's `unsupported` is shown as `io` for the same reason.
- **The updater's port is four calls.** `install_and_restart` became `install` and `restart`, because what happens between them is the decision: wait for saves, take the hold, ask the app again. The update path remembers that the update is in place, so a press after a refused restart only tries the restart, and never reports a failed download.
- **The app's own answer has a seam and no user yet.** `UpdatePath::with_restart_check` is asked before the install and again under the hold. LongClaw registers nothing, since its only reason to refuse is a save. The seam is what the table's row "the app says no when asked again" is tested through, and what 1.4c makes the plugin's.
- **The restart tests are in their own test binary,** `tests/update_restart.rs`. The hold and the count belong to the process, and `update.rs`'s own tests share one with hundreds that write files. Two of them moved for that reason. The same holds in the packages: `tests/hold.rs` and the window plugin's `tests/restart.rs`.
- **The window row is shown in two halves, not with a real restart.** Under the hold the exit write lands and an ordinary write is refused, and the record on disk gives the next launch exactly those coordinates. A real window that restarts to update is the demo app's, in 1.4c.
- **The race test runs 256 rounds.** Two threads are let go by a barrier, one saves and one asks for the hold, and each side is set back by eight amounts in turn so the rounds do not all fall one way. Every outcome is checked for what it left on disk. It fails if every round fell the same way.
- **The release audit reads comments.** A comment in `core/storage.rs` that named the update path's type failed it, correctly by its rule. The comment was reworded.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0193b72a
kind: comment
occurred_at: 2026-12-30T05:48:01.456Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Step 1.4b, for 1.4c, from the first review of PR #264:** the update path's `installed` flag is never cleared and its status does not read it. Nobody can reach "installed, waiting to restart" today, because LongClaw registers no restart check and its restart never returns. Once 1.4c lets an app say no, a scheduled check in that state can set a new pending release while the next press still skips the install, so 1.4c settles what that state shows in the pane and what a newer release does to it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c882f62f
kind: comment
occurred_at: 2026-12-30T06:48:47.152Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Step 1.4b, a correction to its decision record, from the reviews of PR #264:** a debounced window write that the hold refuses is not only left for the exit write. Since the second review it is also due again one debounce later, so an app that lets the restart go and stays open still writes the window's place. The exit write is as the record says.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0c94ce1a
kind: update
occurred_at: 2026-12-30T07:16:40.472Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_70c6a948.added
    to: "9.7 #264 Optional: no test notices whether LongClaw asks the app the second time under the restart hold (apps/desktop/src-tauri/src/update.rs:484-486). With the second ask moved above the take of the hold, all 10 tests of apps/desktop/src-tauri/tests/update_restart.rs stay green, and an app could then say yes, a save could begin, and the answer would be stale when the hold is granted. In the_app_saying_no_after_the_install_holds_the_restart_until_it_says_yes, on the second ask, assert that RestartHold::try_take() is None, or that a save begun there is refused with restarting"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_019ccb85
kind: update
occurred_at: 2026-12-30T08:58:49.925Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_be640ff8.checked
    from: "false"
    to: "true"
  - field: checklist.ck_70c6a948.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 1.4c, as built. The update path is `packages/tauri-plugin-longshell-updater`, with `@longshell/updater` (`packages/longshell-updater`) as the window's half, and LongClaw and the demo both run on it.

Decisions made while building it:

- **The plugin adds Tauri's updater itself** (`Builder::add_to`). LongClaw no longer declares `tauri-plugin-updater`, and the release audit now fails a graph where it arrives anywhere but directly under the Longshell plugin, and a `Cargo.toml` that declares it beside the plugin.
- **The update address and the key stay in `tauri.conf.json`** for LongClaw; the plugin reads them from there. An app can also set them in Rust, which is what the demo's test build does.
- **The allowed hosts are enforced when the app runs**, which they were not before: an update address on another host turns updates off, and a file the manifest names on another host is refused as `blocked` before it is asked for. Redirects are followed by the HTTP client as before. This is the one place the path became stricter.
- **A development build** is one that does not run out of a `.app` on macOS, and one built with debug assertions on Windows and Linux. It reports `unavailable`, makes no request, and answers `unsupported` / `install` to a download or an install. A release build on Windows or Linux can check and answers the same way to those two, until 1.4d and 1.4f.
- **Correction 3**: a scheduled check that is not due answers with the current status and no error. It used to answer with the outcome of the last one, a failure included. A stored success time in the future is read as now.
- **Once an update is installed and waiting for its restart**, nothing is checked, downloaded or installed again, and the next press only restarts. This settles the note 1.4b left about `installed`.
- **Errors over IPC use the foundation's codes** (`io`, `conflict`, `unsupported`). A bad manifest and a bad signature were `parse_failed` and are `io`; `context.reason` is unchanged, and the pane reads only that.
- **`UpdateStatus` gained two fields**, `automatic` and `lastSuccessAt`. Nothing was removed.
- **Opening a page is the app's**, through `Links`, so no package launches a process. The names of what an interrupted install leaves are the app's too, and LongClaw gives `lc` and `longclaw`, so a launch still sweeps what an older version left.
- **The plugin reports a setup that failed** through `on_failure`, where an unusable updater was silent before.
- **The demo's self-update** runs out of two throwaway `.app` bundles in the real path of the temporary folder: Tauri's updater refuses a path with a link in it, and `/var` is one on macOS. The newer build is the same source built with `TAURI_CONFIG` setting the version, and the test puts the test build back afterwards.
- **9.7 (#264) is done here**: `the_app_saying_no_after_the_install_holds_the_restart_until_it_says_yes` now asserts, on each ask after the install, that `RestartHold::try_take()` is `None`. The plugin's own copy of that test asserts the same.

New strings, all in the packages: "This copy of {app} cannot update itself.", "This app has no page to open.", and the pane's default English wording, which LongClaw replaces with its own unchanged copy deck. Nothing a person reads in LongClaw changed.

Not done here, and not this step's: installing on Linux (1.4d) and Windows (1.4f).
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c07276d9
kind: update
occurred_at: 2026-12-30T11:06:41.305Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dbcf133a.added
    to: "9.8 #266 Consider: the release audit stays green in two cases where the built app's update address and public key would not be the ones it reads (apps/desktop/scripts/release-audit.mjs:1410 reads src-tauri/tauri.conf.json only; :309 fails only the names update_address and public_key in Rust). Case 1: a src-tauri/tauri.macos.conf.json that overrides plugins.updater. Case 2: config_mut() in lib.rs putting an address or a key into plugins.updater before the plugin starts. Found by reading in review; not confirmed with a built app. Older than step 1.4c"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fba190f7
kind: update
occurred_at: 2026-12-30T11:12:42.193Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dbcf133a.text
    from: "9.8 #266 Consider: the release audit stays green in two cases where the built app's update address and public key would not be the ones it reads (apps/desktop/scripts/release-audit.mjs:1410 reads src-tauri/tauri.conf.json only; :309 fails only the names update_address and public_key in Rust). Case 1: a src-tauri/tauri.macos.conf.json that overrides plugins.updater. Case 2: config_mut() in lib.rs putting an address or a key into plugins.updater before the plugin starts. Found by reading in review; not confirmed with a built app. Older than step 1.4c"
    to: "9.8 #266 Consider: the release audit stays green in two cases where the built app's update address and public key would not be the ones it reads (apps/desktop/scripts/release-audit.mjs:1545 reads src-tauri/tauri.conf.json only; :307 fails only the names update_address and public_key in Rust). Case 1: a src-tauri/tauri.macos.conf.json that overrides plugins.updater. Case 2: config_mut() in lib.rs putting an address or a key into plugins.updater before the plugin starts. Found by reading in review; not confirmed with a built app. Older than step 1.4c"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c2f8981a
kind: update
occurred_at: 2026-12-30T11:38:01.201Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_554c10a7.added
    to: "9.9 #266 Optional: the release audit's one-builder rule (apps/desktop/scripts/release-audit.mjs:331, updaterBuilderFindings) stays green on four shapes where the plugin the app adds is not built from the audited hosts: update.rs:23 re-exporting the builder (pub use) so lib.rs:971 can call update::Builder::new with another list; <Builder>::new(…) in plugin(); (Builder::new)(…) in plugin(); and a const ALLOWED_HOSTS declared inside plugin() above the audited call. Not confirmed with a built app. Suggested fix: hold the value and not the text. Give the plugin's Builder a getter for its hosts, add a test in update.rs that plugin() holds exactly ALLOWED_HOSTS, and make the audit require one .add_to( in shipped Rust, following update::plugin(). May be done with 9.8"
  - field: checklist.ck_2ce25b29.added
    to: "9.10 #266 Optional: no test holds that plugin() gives the plugin LongClaw's leftover names (apps/desktop/src-tauri/src/update.rs:154). With .leftovers(LEFTOVERS) deleted every test, clippy and the audit stay green, the builder falls back to the file tag for both names (packages/tauri-plugin-longshell-updater/src/lib.rs:196), and a launch would leave an older version's .LongClaw.app.lc-update-<token> where it is. Suggested fix: the getter of 9.9, for the leftover names too, and one assertion in a_launch_sweeps_what_an_older_version_left_beside_the_bundle that plugin() holds LEFTOVERS"
  - field: checklist.ck_84f581a5.added
    to: "9.11 #266 Nit: the release audit still says tauri.conf.json is the one place the update address and the public key come from: the comment at apps/desktop/scripts/release-audit.mjs:296 (\"the one place for both\") and the message at :309 (\"set in tauri.conf.json alone\"). Item 9.8 records why that is not held. Suggested fix: reword both when 9.8 is done"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ac235248
kind: update
occurred_at: 2026-12-30T14:01:14.241Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ad2e1d08.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

**Step 1.4d: updating on Linux.** An app that runs out of an AppImage updates itself, and the Linux runner shows it on the demo (PR #268). Decisions made while building it:

- **The plugin replaces the AppImage itself, and Tauri's own install is not used.** The spec said Linux installs through Tauri's updater. That install renames the AppImage into a temporary folder and then writes the new one at its path, so a write that is cut short leaves part of a file where the app was. `appimage_replace.rs` writes the verified file beside the old one, in the same folder, gives it the old one's permissions, makes it durable, and puts it at the path with one rename. The path never holds part of a file and never none. The spec's sentence and ADR 0018 and 0014 are amended.
- **Where it refuses,** leaving the old file byte for byte and nothing beside it: a download that is not an AppImage, an AppImage that is no longer at its path, a folder the person cannot write to, a read-only volume, no room for a second copy, and a volume that cannot hold the permissions. Linux has no administrator prompt here. So an AppImage in a folder owned by someone else finds the update, downloads it, and then says it could not be installed. Finding that out at launch, and saying `unavailable`, is possible and was not built.
- **Which copy is installed.** Only a process that `APPIMAGE` and `APPDIR` describe and that runs from inside `APPDIR`, with `APPIMAGE` naming a file that starts as an AppImage does. Both values are handed on to child processes, so a development build started from another app's AppImage is not taken for one.
- **Other package kinds cannot update themselves.** A copy from a `.deb`, an `.rpm` or a bare binary reports `unavailable` and makes no request, as the spec says of a copy a package manager owns. Before this step a release build on Linux could check and not install. That state is now Windows's alone.
- **The update a server holds for Linux is the new AppImage file, whole,** which is what Tauri makes with `createUpdaterArtifacts`. An archive with an AppImage inside it, Tauri's older form, is refused as not an AppImage.
- **The demo's AppImage is made by the test,** as its `.app` is on macOS: the test build and a start script, packed by `mksquashfs` behind AppImage's own runtime (type2-runtime, release 20251108). CI downloads that runtime and checks its SHA-256. It mounts through FUSE on the runner. It holds none of the program's libraries, so it runs only where it was built. An AppImage made by Tauri's bundler was not tried: the difference for an update is the start script and the libraries it carries, and whether a restart into a new one of those works is not shown.
- **The Linux rows of the save and restart table** run with the real replacement in `tests/appimage_restart.rs` (Linux only), beside `tests/restart.rs`, which runs them on every system with an install that does nothing. The module's own tests run on every Unix, macOS included, because it is plain file handling. LongClaw's build does not compile the module.
- **The window's place across a real restart to update** is now read in the demo's update test, on macOS and Linux: the window is moved, restart is pressed at once, and the newer app's window is read. Before, only the note was read.
- **Two workflow changes,** both in the Demo app job: `squashfs-tools` and `fuse3` are named in the install line (the runner already has both), and a step downloads the runtime. The update step on Linux went from about 30 seconds to about 3.5 minutes.
- **The driver now reports a program that could not be started.** Such a program never exits, and the tests waited on it without end.
- **Two CI rounds failed before the one that passed.** In the first the job spent 27 minutes downloading system packages from a slow mirror and was cancelled; nothing of this step had run. In the second the update test failed in its own setup, where a folder and a file were given one name.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d4973083
kind: comment
occurred_at: 2026-12-30T14:38:39.815Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Step 1.4d, after review round 1** (PR #268). Three things were added to the decisions above:

- **An AppImage that belongs to someone else is left alone,** even in a folder both people may write to, and the administrator is refused too. A new file belongs to whoever makes it, so replacing it would change its owner and drop its group, its access list and its extended attributes. The spec does not speak to this case, so the plugin refuses and changes nothing.
- **A file at the path that no longer starts as an AppImage does is left alone.** It was read once at launch, and is now read again at the install.
- **A read-only AppImage of the person's own is replaced, and the new one has the same permissions.** A file's write permission guards what is in it, and nothing is written into the old file.

Tests now hold that the file beside the AppImage is made only if its name is free and is its owner's alone until it is whole. The owner case is shown through the module's seam, since the runner cannot make a file owned by someone else without `sudo`.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2d7a70db
kind: comment
occurred_at: 2026-12-30T15:09:42.845Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Step 1.4d, after review round 2** (PR #268). One more decision:

- **The new AppImage is in the old one's group.** A new file is given the group of the process or of its folder, so the old file's permissions for its group would have landed on another group. The file beside the AppImage is given the old one's group while only its owner can read it. Where that is refused, which is when the person is not in that group, every permission of the group is taken off the new file, reading and running as well as writing: the group it then has is one the old file gave nothing to, and the owner is not held by the group's permissions. Access lists, extended attributes, and the set-user, set-group and sticky marks are not carried over.

The desktop gate failed once in CI on this PR, on a terminal host test that timed out on the runner. Nothing under `apps/desktop` is changed here. It is recorded on LC-338e, with the counts.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5014a4e3
kind: comment
occurred_at: 2026-12-30T15:45:06.591Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Step 1.4d, after review round 3** (PR #268). Three more decisions:

- **An AppImage with an access list is left alone.** With a list, the permissions a file shows for its group are the most the list may give, and a new file with those permissions and no list would give them to the group itself. The spec does not speak to it, the list is not carried over, and refusing is the simpler rule.
- **Where the old group cannot be given, everyone else keeps only what the old group had as well.** The old group's members are among everyone else on the new file. So nobody but the owner can do to the new file what they could not do to the old one.
- **The group is not changed when the new file already has it,** which is the usual case.

Tests now hold the order: the group first, then every byte, the permissions last, and the rename after that. The set-user and set-group marks are shown not to be carried over. The access list is shown through the module's seam everywhere, and with a real list on Linux.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a5b3996b
kind: update
occurred_at: 2026-12-30T16:16:14.140Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_678758c7.added
    to: "9.12 #268 Optional: in a folder with a default access list the file made beside the AppImage inherits that list, so the permissions set on it for its group are the most the list may give and the list's named entries apply to the new AppImage (packages/tauri-plugin-longshell-updater/src/appimage_replace.rs:234, where the permissions are set, and :316, where the file is made). The module's docs at :46 and packages/longshell-updater/README.md:129-131 say nobody but the owner can do to the new file what they could not do to the old one, which does not hold there. ADR 0018 says the case is not looked at. Suggested fix, one of: ask has_access_list of the staged file after it is made, remove it and refuse; or add ADR 0018's sentence to the module's docs and the README."
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f6210e56
kind: update
occurred_at: 2026-12-30T16:16:14.203Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_addd4ca2.added
    to: "9.13 #268 Nit: no test holds that the sticky mark is dropped from the new AppImage (packages/tauri-plugin-longshell-updater/src/appimage_replace.rs:879, the_set_user_and_set_group_marks_are_not_carried_over). With the mask widened to & 0o1777 every test passes. Suggested fix: a test of the mask alone, since macOS refuses the sticky mark on a file to anyone but the administrator."
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_52456d0a
kind: update
occurred_at: 2026-12-31T01:59:19.285Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1ac26388.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

**Step 1.4e: the Windows installer tests are settled.** The spec's section "A Windows installer that fails late" now gives a method for every case, and "When a save and a restart overlap" says where the app is asked the second time. This settles the comment "Deferred to step 1.4".

**The evidence** is a trial on GitHub's Windows machine, from the branch `throwaway/LC-319p-1.4e-windows-trial` (head `14d0215b836ba35432d7bdfeb5a582685cf5341f`), which is never merged. It has the demo app's own NSIS and MSI installers, made by Tauri's bundler and started by Tauri's updater. The last run checks 27 cases and all pass: https://github.com/sachinjain024/longclaw/actions/runs/52880828956/job/163708847277. The runs before it: 52875251112 and 52877491861 were for looking and checked nothing, and 52879235305 failed four cases, because the trial counted a message the machine had on its screen from its start.

**1. The MSI that stops early.** Its immediate custom action is in `InstallExecuteSequence`, before `InstallInitialize`, and a script in it reports a cancel. `msiexec` returned 1602, no file changed, and the old version opened. The same action in `InstallUISequence` never ran: the update installed and `msiexec` returned 0.

**2. The MSI that fails with some files replaced.** It is two cases.
- **Windows Installer puts the files back, which is what people have.** A deferred action just before `InstallFinalize` copies the app's program out of the folder and fails. The copy was the new version's, `msiexec` returned 1603, every old file was back, and the old version opened.
- **The machine's policy forbids it** (`DisableRollback`). A deferred action after `RemoveExistingProducts` notes that the program is gone and fails. No version was left, and a good installer brought the app back with its note.
- **Not chosen:** changing the files outside the transaction. It works, but the broken app it leaves is one no real MSI failure leaves. Turning rollback off with the `DISABLEROLLBACK` property, in the package or on the command line, or with the `DisableRollback` action, did not work: Windows Installer's log says rollback is off, and the old files came back.

**3. Where the second question is asked.** In the plugin, under the hold, before it calls Tauri's install. With a no there, Windows' record of started programs held no installer for 10 seconds, and showed a command the test ran as a control. Tauri's temporary folder was not made, and the app saved. The next press, answered yes, started the installer. With the no given in Tauri's step before exit instead, the installer ran and the update installed, for both types.

**Also seen:** a launch by a person who is not an administrator, on a machine set to refuse without asking, fails for an NSIS installer that needs an administrator (error 1260), and succeeds for an MSI, whose `msiexec` then returns 1625. This was the launch call alone and not the whole app. Nobody has said no to a real prompt.

**For 1.4f:**
- **The app an installer starts is not given the old app's environment.** It answered on the WebDriver server's own port and not on the test's. It is given the old app's arguments, for both types. So the test build has to take its port and data folder from its arguments on Windows.
- **The trial's prototype is on the branch:** the hold, the second question and the call to Tauri's install (`path.rs`, `adapter.rs`), and the harness (`packages/demo/trial/windows-installers.mjs`). It has no tests of its own and is not meant to be merged. A save still running when the hold is wanted, and the window's place, were not tried there.
- **An update signed for Windows is the installer itself,** and Tauri tells the two types apart by how the file begins.
- **The demo's pane shows "Couldn’t check for updates." when the app says no with a reason of its own.** The pane has to show the app's reason.
- **Clean up between the two types.** Read in Tauri's templates and not tried: Tauri's MSI installs into the folder an earlier NSIS copy wrote in the registry, and the NSIS uninstaller leaves that entry.
- **Compare the windows on the screen before and after,** since the machine may start with a message of its own.
- **No ADR needs a change for this step.** ADR 0014 already says that a late failure on Windows leaves what these tests record. `packages/longshell-updater/README.md` says Windows cannot install yet, which 1.4f changes.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f52cd06a
kind: comment
occurred_at: 2026-12-31T02:21:23.426Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Step 1.4e, after review round 1** (PR #269). Corrections and additions to the comment "Step 1.4e: the Windows installer tests are settled":

- **The trial's branch stays until the PR of step 1.4f has merged,** and not only until PR #269 has: `throwaway/LC-319p-1.4e-windows-trial`, head `14d0215b836ba35432d7bdfeb5a582685cf5341f`. What a method needs from it is now in the spec, under "How a test-only installer is made".
- **The trial told the plugin that its copy was installed.** Its installers hold debug builds, which `ThisCopy::detect()` calls development builds on Windows, so an environment variable (`TRIAL_INSTALLED`) set `ThisCopy::Installed`. Nothing about finding out which copy is running was tried.
- **Which Windows copies count as installed is now in the spec,** under "Updater plugin": one that runs from the folder its own installer recorded, for NSIS and for MSI, and no other. This follows what the spec already says of a copy that cannot update itself, and what macOS and Linux do. For 1.4f, read in Tauri's source and not tried: both installers write the folder as `InstallLocation` under Windows' `Uninstall` key, NSIS with quotes around it, and `tauri::utils::platform::bundle_type()` says which installer a program was put into.
- **Decided by the owner on 2026-12-31: the MSI promise stays, limited to what was tested.** The old version is promised to survive an MSI update that stopped before it changed anything, or that failed by itself with some files replaced. The exception is a machine whose administrator turned off putting files back (`DisableRollback`). An installer that is cut short, by a power cut or by somebody ending it, was not tested and is not promised, for either type. 1.4f's docs say exactly this.
- **The refused permission was the launch call alone, with no older version installed.** So the old version was not shown to open after an MSI is refused (1625).
- **A refused NSIS launch is in Windows' record of started programs,** although it failed with error 1260. An empty record proves that nothing was started, which is how the no at the second question is shown. An entry does not prove that an installer ran, so a test of a refused permission reads what the launch call returned.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ac5b627d
kind: comment
occurred_at: 2026-12-31T02:39:12.675Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

**Step 1.4e, after review round 2** (PR #269). Three things were added to the spec for 1.4f:

- **An installer of the other type is refused,** once it is downloaded and verified and before the restart is offered. Read in Tauri's updater 2.11.0 (`get_urls`): it asks for `windows-<arch>-msi` or `windows-<arch>-nsis`, then takes plain `windows-<arch>`, and runs what it gets by how the file begins. The trial did not show this, because its server gave one address with no type. 1.4f tests it in both directions.
- **An MSI that is refused permission is expected to leave the old version, and that is not promised** until a test in 1.4f shows the old version opening after a refusal. Only the two failures the trial showed are promised.
- **A test that expects no installer has a control.** It runs a harmless command of its own and must find it in what it read from Windows' record of started programs, as the trial did. Otherwise it would pass with the record turned off.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b4325d0b
kind: update
occurred_at: 2026-12-31T03:02:50.300Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c4bb6cd9.text
    from: "1.4f Updating on Windows, with the download page's address shown beside the restart button before it is pressed. Done when, on the Windows runner: the demo app updates itself from NSIS and MSI installers, every Windows row of the save and restart table passes, every case in the spec's table under \"A Windows installer that fails late\" passes for each installer type it applies to, a test reads the address in the pane before the button is pressed, and the docs state for each type and case whether the old version still opens"
    to: "1.4f Updating on Windows, with the download page's address shown beside the restart button before it is pressed. Done when, on the Windows runner: the demo app updates itself from NSIS and MSI installers, every Windows row of the save and restart table passes, every case in the spec's table under \"A Windows installer that fails late\" passes for each installer type it applies to, an installer of the other type is refused in both directions, as the spec's \"Updater plugin\" says, a test reads the address in the pane before the button is pressed, and the docs state for each type and case whether the old version still opens"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_261a25c9
kind: update
occurred_at: 2026-12-31T04:03:03.725Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c4bb6cd9.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

**Step 1.4f: the demo app updates itself on Windows, by NSIS and by MSI** (PR #270). What was decided, beyond what the spec already said:

- **The app's reason for refusing a restart reaches the pane.** The plugin marks the error with `refusedBy: "app"` in its context, and `refusedByApp(error)` gives the sentence. The closed set of failure reasons did not grow. LongClaw registers no check, so it never shows one.
- **The last writes on Windows are a list in the foundation** (`on_last_writes`, `make_last_writes`). The window plugin adds its own, and an app can add more. It is run only where the process ends with no exit event, which is an update on Windows. macOS and Linux still use the exit event.
- **The address is in the status as `downloadPage`, on Windows only** and only if the app set one (`Builder::download_page`). It is left out everywhere else, so LongClaw's status is what it was. The pane's new sentence is `closesNote`, and an app's wording may leave it out.
- **The installer is refused if the folder for temporary files is outside the person's own folder.** Tauri's updater writes it there under a random name, after the signature is checked. A program that runs as the same person could still change it.
- **An archive with an installer in it is refused,** as an installer of the other type is. Tauri's updater would unpack a `.zip`.
- **A copy of the installed program in another folder is unavailable** and asks nothing. This is tested on Windows too.
- **The tests that change the machine need one variable and one of GitHub's own Windows machines.** With the variable and any other machine they throw before they change anything (`runner-only.mjs`, with its own tests).
- **A refused permission was not tested,** which the spec leaves optional. The docs promise nothing about it, nor about a power cut or an installer that somebody ends.

On the runner every case came out as the trial in step 1.4e had it, so no promise in the spec changed.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b8e59345
kind: update
occurred_at: 2026-12-31T04:34:44.032Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_bc2085a2.added
    to: "9.14 #270 Optional: on Windows a program that already runs as the same person can change the verified installer between its write and its launch (packages/tauri-plugin-longshell-updater/src/adapter.rs, replace_bundle). For an app in Program Files that would run its own installer as an administrator once the person says yes to Windows' prompt. The write and the launch are Tauri's; closing it needs the plugin to do both itself, or a change in Tauri's updater"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1b0b2cd0
kind: comment
occurred_at: 2026-12-31T04:42:50.401Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Step 1.4f, review round 1 (PR #270).

**The app that did not end was not hanging.** One Windows run failed because the app was still open 60 seconds after the restart was pressed. Repeating that press on GitHub's Windows machine, before any change: 8 of 382 first presses did not end the app. In those that were read, the pane said "Waiting for a save to finish.", the app answered, and a second press ended it. The demo saves its window's place by itself about half a second after the window opens, and a press during a save is refused, as the first row of the save and restart table requires. So the fault was the test's: it pressed while that save could be running.

**What changed in the test.** It waits until the app has saved nothing for a second and a half, and then presses once. It never presses again. If the app answers with anything but a restart, or does not end, the error gives the click's own error, what the pane says, whether a save is refused, which installers started and the app's windows. With the wait, 200 of 200 first presses ended the app, 100 for each installer type.

**Other changes.**

- The window plugin can be told to save the window's place only as the app exits (`saves_only_at_exit`), so the Windows test shows that the last writes saved it. A test in the plugin fails if the plugin does not register that write.
- A wrongly signed installer is tested on Windows too, for both types, and so is a temporary folder outside the person's own.
- The pane's note now says to open the app yourself before installing it again. LongClaw does not show this note.
- The spec, the README and ADR 0018 now say what a program that already runs as the same person could do to an installer for an app in `Program Files`. Item 9.14 holds what is left to do.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7f5d783f
kind: comment
occurred_at: 2026-12-31T04:52:15.717Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Step 1.4f, review round 1: the full counts for the press that did not end the app, all from GitHub's Windows machine.

- **Pressed as the test used to:** 8 of 582 first presses did not end the app. The comment above says 8 of 382, from before the last 200 were run.
- **Pressed on purpose about half a second after a move,** when the window's place is being saved: 22 of 200 were refused, 16 for NSIS and 6 for MSI. Each time the pane said "Waiting for a save to finish.", a save made just after succeeded, and the next press ended the app. So no hold or count of saves was left behind.
- **Pressed once the app has saved nothing for a second and a half, as the test does now:** 0 of 400 failed.

The window plugin now registers its exit write where it starts recording the window, and not in the plugin's setup, so a test without a window covers it on every system.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_74f4e66b
kind: update
occurred_at: 2026-12-31T05:36:08.678Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b50644fa.added
    to: "9.15 #270 Consider: after a refused press the pane says \"Waiting for a save to finish.\" and reads out \"Restart is waiting for a save to finish.\", although nothing is waiting and the person has to press Try again (packages/longshell-updater/index.js:295, :308). LongClaw shows both too, from its own copy (apps/desktop/src/updates.ts:79, :104). The first sentence is also shown beside a restart button that is held back while a save runs, and there it is true, so the refusal needs a string of its own. Suggested wording: \"A save was still running. Try again.\""
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e7258dba
kind: comment
occurred_at: 2026-12-31T05:36:08.750Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Step 1.4f, review round 2 (PR #270, approved). The macOS and Linux update test now presses the restart as the Windows tests do, through one shared helper (`pressRestart` in `updates.mjs`): it waits for the app's own saves to end, presses once, stops at once if the pane shows a refusal, and says what the pane showed. It also saves the window's place only at exit, so it still shows that the last writes saved it. The wording after a refused press is left for item 9.15, because it is older than this step and LongClaw shows it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ff73be07
kind: update
occurred_at: 2026-12-31T06:05:44.005Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_723f46e3.added
    to: "9.16 #270 Consider: during a second check the update pane keeps the first offer on the page with its Update button live (packages/longshell-updater/react.js, AvailableUpdate and useUpdateWork; LongClaw draws this pane). If Update is pressed while that check runs, the end of the check marks the pane idle although the download is still running: the progress goes, Update comes back, and pressing it starts a second download. The demo page does not do this, since it disables both buttons while anything runs. Seen by drawing the pane in jsdom with a slow check; not tried in LongClaw itself"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ac05920f
kind: update
occurred_at: 2026-12-31T06:52:05.153Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0712667e.added
    to: "9.17 #270 Optional: findUpdate waits for both buttons, but the demo page leaves the hidden Update button disabled, so a second check that finds nothing fails after 30 s with \"Timed out waiting for the check to end\" although the check has ended; it cannot pass wrongly. Wait for #update-check alone (packages/demo/tests/webdriver/updates.mjs:186)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4ab6b399
kind: update
occurred_at: 2026-12-31T06:52:05.215Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_be5c397f.added
    to: "9.18 #270 Consider: adds to 9.16. The same cause reaches the restart: if a check or a second download ends while Restart to update is working, the button comes back and can be pressed again; on macOS that press says \"The download didn’t finish.\", or starts a second replacement if a second download kept a file. Also, if a check finds a newer version during a download, the older signed one is still kept and offered. Nothing unverified can be installed and the restart hold is never left taken. Older than #270 (packages/longshell-updater/react.js)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_92d8cabd
kind: update
occurred_at: 2026-12-31T11:39:58.568Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2c2a31a7.added
    to: "9.19 #261 To look at: step 1.3a changed where the agent accent is set, not its colours. Before, each of the five presets set it, on [data-theme][data-lc-theme] (themes.<preset>.agent, agent-text and on-agent in apps/desktop/src/tokens/design-tokens.json). Now it is one token set by appearance alone, on [data-theme] (color.agent, apps/desktop/src/tokens/design-tokens.json:102-116, written at design-tokens.css:438-440 and :547-549). The values are the same before and after: accent #12946A light and #66D4A1 dark, text #0B7D59 and #66D4A1, ink on the accent #FFFFFF and #101116. One case differs: an element with data-theme and no data-lc-theme. With data-theme=\"dark\" inside a light page it inherited #12946A before and takes #66D4A1 now. The app draws no such element: index.html:2, ThemeSwatch.tsx:46 and ProjectRail.tsx:253 set both attributes. Decide whether that is right, or whether the accent should need both attributes again"
  - field: checklist.ck_c20c6df1.added
    to: "9.20 #263 To look at: step 1.4a changed a phrase in ADR 0018 that nobody had asked it to change (docs/adr/0018-the-app-replaces-its-own-bundle.md:138-140, in the amendment of 2026-12-27). It says from when two statements of the earlier amendment are replaced. Before: \"From the PR that extracts the updater, this replaces two statements in the amendment above:\". After: \"From the PR that moves the module (LC-319p step 1.4a, ahead of the updater's own extraction), this replaces two statements in the amendment above:\". The reason given in #263 is that the plan moves the module in 1.4a, before the updater is extracted in 1.4c. Decide whether the new phrase stands"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2220cc2c
kind: update
occurred_at: 2026-12-31T11:39:58.640Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5a515bb6.checked
    from: "false"
    to: "true"
  - field: checklist.ck_8dadb626.checked
    from: "false"
    to: "true"
  - field: checklist.ck_e2ec94db.checked
    from: "false"
    to: "true"
  - field: checklist.ck_dbcf133a.checked
    from: "false"
    to: "true"
  - field: checklist.ck_554c10a7.checked
    from: "false"
    to: "true"
  - field: checklist.ck_2ce25b29.checked
    from: "false"
    to: "true"
  - field: checklist.ck_84f581a5.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a2a9c51c
kind: update
occurred_at: 2026-12-31T13:26:35.940Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b50644fa.checked
    from: "false"
    to: "true"
  - field: checklist.ck_723f46e3.checked
    from: "false"
    to: "true"
  - field: checklist.ck_0712667e.checked
    from: "false"
    to: "true"
  - field: checklist.ck_be5c397f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

9.15 to 9.18 are done in one PR.

**The settled strings.** A press that a save refused:

| Id | Where | Old | New |
| --- | --- | --- | --- |
| `updates.pane.restart.refused` (new; `restartRefused` in `@longshell/updater`) | Under the release's title, beside _Try again_ | Waiting for a save to finish. | A save was still running. Try again. |
| `updates.live.blocked` (`liveBlocked`) | Read out, not shown | Restart is waiting for a save to finish. | A save was still running. Try again. |
| `updates.pane.restart.blocked` (`restartBlocked`) | Beside _Restart to update_ while a save holds it | Waiting for a save to finish. | Unchanged |

LongClaw's own copy and the package's English say the same.

**One thing at a time.** While a check, a download or a restart runs, _Check now_ and the title row's button are held (`aria-disabled`), and a press on them does nothing. The spec does not say what happens when a check finds a newer version during a download. Decided: the version the person pressed for is kept and offered under its own name, and the next check offers the newer one. _Check now_ can no longer start during a download, so only an automatic check can find one then.

**The plugin had a naming fault there.** After such a check it kept the older file and gave it the newer version's name when it was next asked. It now keeps the file and its version together.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8761267a
kind: update
occurred_at: 2026-12-31T13:51:29.608Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_72b45a3d.added
    to: "10.1 #282 Optional: with Settings closed and opened again during a download, the update pane forgets that work is running: Update is live, no progress shows and a press starts a second download; if the first download fails, nothing says so. The same during a restart (read, not tried), where a second press on macOS or Linux says \"The download didn’t finish.\". Nothing unverified can be installed. Keep the work state outside the component, or have the plugin refuse a second download or install (packages/longshell-updater/react.js, useUpdateWork)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1d2a6ed9
kind: update
occurred_at: 2026-12-31T14:13:04.827Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_72b45a3d.text
    from: "10.1 #282 Optional: with Settings closed and opened again during a download, the update pane forgets that work is running: Update is live, no progress shows and a press starts a second download; if the first download fails, nothing says so. The same during a restart (read, not tried), where a second press on macOS or Linux says \"The download didn’t finish.\". Nothing unverified can be installed. Keep the work state outside the component, or have the plugin refuse a second download or install (packages/longshell-updater/react.js, useUpdateWork)"
    to: "10.1 #282 Optional: with Settings closed and opened again during a download, the update pane forgets that work is running: Update is live, no progress shows and a press starts a second download; if the first download fails, nothing says so. The same during a restart (read, not tried), where a second press on macOS or Linux says \"The download didn’t finish.\". Nothing unverified can be installed. Keep the work state outside the component, or have the plugin refuse a second download or install (packages/longshell-updater/react.js, useUpdateWork). Having the plugin refuse also closes one more case: two downloads of different releases, with a check between them, that end together can leave the path offering one release as downloaded while the kept file is the other's (packages/tauri-plugin-longshell-updater/src/path.rs:509). The restart is then refused, which is right, but every Try again says \"The download didn’t finish.\" until Check now is pressed"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_112aefc1
kind: update
occurred_at: 2026-12-31T14:13:04.899Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a590db82.added
    to: "10.2 #282 Optional: a check that ends during an install replaces the offer, although the installed version is already decided (packages/tauri-plugin-longshell-updater/src/path.rs:466). If the app's own restart check then says no, the older version is in place while the plugin offers the newer one as not downloaded. Try again still works while the pane stays open. A pane opened again (read, not tried) shows an Update button that does nothing until the app is closed. LongClaw sets no restart check, so it does not get stuck this way; another app can. When the install succeeds, set the offer to that release as downloaded, and have a check leave the offer alone from then on, both under the lock of the offer"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1a8ad14a
kind: update
occurred_at: 2026-12-31T14:47:54.693Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_678758c7.checked
    from: "false"
    to: "true"
  - field: checklist.ck_addd4ca2.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c438cafd
kind: update
occurred_at: 2026-12-31T15:47:44.469Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6edb84d0.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_cdd95f13
kind: update
occurred_at: 2026-12-31T15:47:44.520Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_decfc9aa.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4ae462b3
kind: update
occurred_at: 2026-12-31T15:47:44.571Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_99280e8e.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_160148f2
kind: update
occurred_at: 2026-12-31T16:53:38.337Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_76dc0508.added
    to: "10.3 #285 Optional: a type in packages/longshell-window/index.d.ts that is made looser still passes everything (apps/desktop/src/windowContract.test.ts:23). The test assigns a value to Required<Restored>, which removes the ? and accepts any wider type. Each of these, in index.d.ts alone, leaves the typecheck, Vitest and the package's tests green: maximized?: boolean; size: boolean | null; display: string, without the null the plugin can answer; saved: string; ZOOM_EVENT: string. Also, no test compares calls[].answers in packages/longshell-window/tests/contract.json with the types, so zoom's answer changed there from 110 to \"110\" is green on the TypeScript side. So AGENTS.md:426, which says the test holds the hand-written index.d.ts to the contract, says slightly too much. LongClaw does not call restored, so nothing breaks today. Suggested fix: add expectTypeOf<Restored>().toEqualTypeOf<…>() with the five fields written out, which the reviewer tried and which turns the typecheck red for the first four, and the same form for ZOOM_EVENT and the answers"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_40a68c14
kind: update
occurred_at: 2027-01-01T06:43:26.894Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_72b45a3d.checked
    from: "false"
    to: "true"
  - field: checklist.ck_72b45a3d.text
    from: "10.1 #282 Optional: with Settings closed and opened again during a download, the update pane forgets that work is running: Update is live, no progress shows and a press starts a second download; if the first download fails, nothing says so. The same during a restart (read, not tried), where a second press on macOS or Linux says \"The download didn’t finish.\". Nothing unverified can be installed. Keep the work state outside the component, or have the plugin refuse a second download or install (packages/longshell-updater/react.js, useUpdateWork). Having the plugin refuse also closes one more case: two downloads of different releases, with a check between them, that end together can leave the path offering one release as downloaded while the kept file is the other's (packages/tauri-plugin-longshell-updater/src/path.rs:509). The restart is then refused, which is right, but every Try again says \"The download didn’t finish.\" until Check now is pressed"
    to: "10.1 (moved to LC-342q) #282 Optional: with Settings closed and opened again during a download, the update pane forgets that work is running: Update is live, no progress shows and a press starts a second download; if the first download fails, nothing says so. The same during a restart (read, not tried), where a second press on macOS or Linux says \"The download didn’t finish.\". Nothing unverified can be installed. Keep the work state outside the component, or have the plugin refuse a second download or install (packages/longshell-updater/react.js, useUpdateWork). Having the plugin refuse also closes one more case: two downloads of different releases, with a check between them, that end together can leave the path offering one release as downloaded while the kept file is the other's (packages/tauri-plugin-longshell-updater/src/path.rs:509). The restart is then refused, which is right, but every Try again says \"The download didn’t finish.\" until Check now is pressed"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a851d327
kind: update
occurred_at: 2027-01-01T06:43:26.978Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a590db82.checked
    from: "false"
    to: "true"
  - field: checklist.ck_a590db82.text
    from: "10.2 #282 Optional: a check that ends during an install replaces the offer, although the installed version is already decided (packages/tauri-plugin-longshell-updater/src/path.rs:466). If the app's own restart check then says no, the older version is in place while the plugin offers the newer one as not downloaded. Try again still works while the pane stays open. A pane opened again (read, not tried) shows an Update button that does nothing until the app is closed. LongClaw sets no restart check, so it does not get stuck this way; another app can. When the install succeeds, set the offer to that release as downloaded, and have a check leave the offer alone from then on, both under the lock of the offer"
    to: "10.2 (moved to LC-343w) #282 Optional: a check that ends during an install replaces the offer, although the installed version is already decided (packages/tauri-plugin-longshell-updater/src/path.rs:466). If the app's own restart check then says no, the older version is in place while the plugin offers the newer one as not downloaded. Try again still works while the pane stays open. A pane opened again (read, not tried) shows an Update button that does nothing until the app is closed. LongClaw sets no restart check, so it does not get stuck this way; another app can. When the install succeeds, set the offer to that release as downloaded, and have a check leave the offer alone from then on, both under the lock of the offer"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8c069499
kind: update
occurred_at: 2027-01-01T06:43:27.056Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_76dc0508.checked
    from: "false"
    to: "true"
  - field: checklist.ck_76dc0508.text
    from: "10.3 #285 Optional: a type in packages/longshell-window/index.d.ts that is made looser still passes everything (apps/desktop/src/windowContract.test.ts:23). The test assigns a value to Required<Restored>, which removes the ? and accepts any wider type. Each of these, in index.d.ts alone, leaves the typecheck, Vitest and the package's tests green: maximized?: boolean; size: boolean | null; display: string, without the null the plugin can answer; saved: string; ZOOM_EVENT: string. Also, no test compares calls[].answers in packages/longshell-window/tests/contract.json with the types, so zoom's answer changed there from 110 to \"110\" is green on the TypeScript side. So AGENTS.md:426, which says the test holds the hand-written index.d.ts to the contract, says slightly too much. LongClaw does not call restored, so nothing breaks today. Suggested fix: add expectTypeOf<Restored>().toEqualTypeOf<…>() with the five fields written out, which the reviewer tried and which turns the typecheck red for the first four, and the same form for ZOOM_EVENT and the answers"
    to: "10.3 (moved to LC-344w) #285 Optional: a type in packages/longshell-window/index.d.ts that is made looser still passes everything (apps/desktop/src/windowContract.test.ts:23). The test assigns a value to Required<Restored>, which removes the ? and accepts any wider type. Each of these, in index.d.ts alone, leaves the typecheck, Vitest and the package's tests green: maximized?: boolean; size: boolean | null; display: string, without the null the plugin can answer; saved: string; ZOOM_EVENT: string. Also, no test compares calls[].answers in packages/longshell-window/tests/contract.json with the types, so zoom's answer changed there from 110 to \"110\" is green on the TypeScript side. So AGENTS.md:426, which says the test holds the hand-written index.d.ts to the contract, says slightly too much. LongClaw does not call restored, so nothing breaks today. Suggested fix: add expectTypeOf<Restored>().toEqualTypeOf<…>() with the five fields written out, which the reviewer tried and which turns the typecheck red for the first four, and the same form for ZOOM_EVENT and the answers"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6ccfd8bf
kind: update
occurred_at: 2027-01-01T06:43:27.143Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_bc2085a2.checked
    from: "false"
    to: "true"
  - field: checklist.ck_bc2085a2.text
    from: "9.14 #270 Optional: on Windows a program that already runs as the same person can change the verified installer between its write and its launch (packages/tauri-plugin-longshell-updater/src/adapter.rs, replace_bundle). For an app in Program Files that would run its own installer as an administrator once the person says yes to Windows' prompt. The write and the launch are Tauri's; closing it needs the plugin to do both itself, or a change in Tauri's updater"
    to: "9.14 (accepted limit, documented; no code change) #270 Optional: on Windows a program that already runs as the same person can change the verified installer between its write and its launch (packages/tauri-plugin-longshell-updater/src/adapter.rs, replace_bundle). For an app in Program Files that would run its own installer as an administrator once the person says yes to Windows' prompt. The write and the launch are Tauri's; closing it needs the plugin to do both itself, or a change in Tauri's updater"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a5a1aad1
kind: update
occurred_at: 2027-01-01T06:43:27.175Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_d5f85cd7.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
