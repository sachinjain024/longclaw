---
format: longclaw.ticket/v1
id: 8902614c-5d9f-4e05-a0bb-519165daa48d
key: LC-330w
title: "Release 0.5.0: terminals"
status: done
priority: none
labels:
  - product
type: chore
created_at: 2026-12-26T02:37:47.941Z
updated_at: 2026-12-26T17:22:53.185Z
---

The latest release is 0.4.0, from 2026-11-20. `main` has over 130 commits since then. This ticket ships them as **0.5.0**, the first release with terminals.

## What it brings

- **Terminals** (LC-291a): shells beside the board, splits, starting one from a ticket, marks for the agent running in each, and shells that survive a restart or an update.
- **Terminal defaults and keys** (LC-309v): font and Option as Alt settings, dropped files and pasted images, copying from programs, ⌘-click on file paths, and faster drawing.
- **The window and what was open come back** after a restart (LC-279b).
- **Grouped release notes** in _Settings → Updates_ (LC-271h).

## Decide before starting

These are open. Each one ships fixed, or as a known limitation.

- **LC-313c:** pasted text can break out of the paste and run a command. Reproduced with zsh on a pty, not yet in the app. Suggested: fix first, because this release is what exposes it.
- **LC-328y:** the app's own fonts never load. It is not new in 0.5.0, and fixing it changes how the whole app looks, so it needs a look over before release.
- **LC-299b (p1):** the Grok and Codex hooks have gaps. LC-303m already plans to list these as a known limitation.
- **LC-300i (p2):** a terminal surface that fails to load blanks the window.
- **LC-298t (urgent):** startup measurement. The fixes are merged; its step 3.1 still needs a fresh bundle and a person, and the release checks below can close it.
- **LC-279b:** its window checks by hand (move, zoom, full screen, unplugged display) have not been run.

## How to ship

Follow _Shipping a release_ in `docs/release-signing-runbook.md` and the order in the `changelog-entry` skill. Three things matter this time:

- **The signing certificate expires on 2027-02-02.** Sign 0.5.0 before then, or reissue the certificate first.
- **The bundle now carries the terminal host.** Check that it is signed, and that shells survive the update.
- **`audit:network` needs a quiet Mac and a person.** It refuses to start while a terminal host job is loaded, and ends the shells opened during the run. Its online phase was cut short for 0.3.0 (LC-264e), so let this one run to the end.

LC-303m holds the public write-up: changelog, blog post, landing page and terminals docs page. The site must not show 0.5.0 before it can be downloaded.

## Checklist

- [x] 1 Fix and merge LC-313c and LC-300i before 0.5.0; decide whether LC-328y is fixed too, and list what is left as known limitations <!-- longclaw:item=ck_56264d34 -->
- [x] 2 On a release branch, bump the version to 0.5.0 in both package.json files, the desktop package-lock.json, Cargo.toml, Cargo.lock and tauri.conf.json <!-- longclaw:item=ck_8dc11dcd -->
- [x] 3 Write docs/release-notes/v0.5.0.md as a draft, covering LC-303m's release-notes item; release-notes.mjs --check passes <!-- longclaw:item=ck_e0db604c -->
- [x] 4 Run the gate on the release branch: verify, matrix, a11y:audit, every probe and perf:rust, with the numbers quoted. perf:board, perf:list and perf:terminal skipped for 0.5.0 by the owner's decision on 2026-12-26: they ran only under Low Power Mode, where they give no verdict <!-- longclaw:item=ck_97d4cc02 -->
- [x] 5 On the built 0.5.0 bundle: probe:update. In the dev app, the same window code but not that bundle: LC-279b's five window checks by hand. perf:startup skipped for 0.5.0 by the owner's decision on 2026-12-26: its one run was over budget under Low Power Mode and was not repeated, so LC-298t 3.1 stays open <!-- longclaw:item=ck_487a804a -->
- [ ] 6 Skipped for 0.5.0 by the owner's decision on 2026-12-26: audit:network, offline, automatic-off and online. Not run, so nothing in this release claims it <!-- longclaw:item=ck_29b8ff30 -->
- [x] 7 Flip the notes to published, push, and run release:macos; then release:binary-audit and gatekeeper-check online, and open the copy it leaves. gatekeeper-check offline skipped for 0.5.0 by the owner's decision on 2026-12-26 <!-- longclaw:item=ck_b65e4823 -->
- [x] 8 Publish the GitHub release with the command release:macos prints, after the owner says yes <!-- longclaw:item=ck_6653b18d -->
- [x] 9 In the release PR, add the DMG to the site's downloads, move SITE.download, and make the docs and user guide match 0.5.0; site:verify passes <!-- longclaw:item=ck_ba497e1c -->
- [x] 10 Check that the published DMG matches the sha256 the site states, then merge the release PR <!-- longclaw:item=ck_c9069197 -->
- [ ] 11 Update an installed 0.4.0 to 0.5.0 with Restart to update, and check the app opens with its projects and settings kept <!-- longclaw:item=ck_576d45aa -->
- [ ] 12 Finish the rest of LC-303m: blog post, landing page and terminals docs page <!-- longclaw:item=ck_1544a038 -->
- [ ] 13 After the release, move probe:terminal's baseline host to the v0.5.0 tag (perf/terminal-probe.mjs, BASELINE) <!-- longclaw:item=ck_848d51e7 -->

## Activity

<!-- longclaw:event
id: evt_6fd1c2a3
kind: create
occurred_at: 2026-12-26T02:37:47.941Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7a53cce4
kind: update
occurred_at: 2026-12-26T02:56:20.890Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
  - field: checklist.ck_56264d34.text
    from: 1 Decide what is fixed before 0.5.0 and what ships as a known limitation, and merge the fixes
    to: 1 Fix and merge LC-313c and LC-300i before 0.5.0; decide whether LC-328y is fixed too, and list what is left as known limitations
-->
### Claude Code updated this ticket

Decided by the owner on 2026-12-26: LC-313c (a paste that runs a command) and LC-300i (a terminal that fails to load blanks the window) are fixed before the release. LC-328y, the fonts, is not decided yet.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f3485b8e
kind: comment
occurred_at: 2026-12-26T12:44:16.852Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Both fixes the owner wanted before 0.5.0 are merged: LC-313c in #243 and LC-300i in #244. Step 1 stays open for LC-328y, the fonts.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8882a7f7
kind: update
occurred_at: 2026-12-26T14:01:04.275Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_56264d34.checked
    from: "false"
    to: "true"
  - field: checklist.ck_8dc11dcd.checked
    from: "false"
    to: "true"
  - field: checklist.ck_e0db604c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Steps 1 to 3, on branch release-0.5.0. LC-313c, LC-300i and LC-328y are merged. What is left ships as known limitations in docs/release-notes/v0.5.0.md: the agent hook gaps (LC-299b), hyperlinks a program marks (LC-325q), a flooded terminal (LC-326n) and more than 16 terminals (LC-327h). The terminal host's own Cargo.toml moves to 0.5.0 too, since shells see it as TERM_PROGRAM_VERSION. The notes are a draft and their date is set when they are published.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9a2e8169
kind: update
occurred_at: 2026-12-26T14:01:04.306Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_848d51e7.added
    to: 13 After the release, move probe:terminal's baseline host to the v0.5.0 tag (perf/terminal-probe.mjs, BASELINE)
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_91ab57c2
kind: update
occurred_at: 2026-12-26T14:11:29.100Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_29b8ff30.text
    from: 6 A person runs audit:network on a quiet Mac, offline, automatic-off and online, with a terminal opened during each run
    to: "6 Skipped for 0.5.0 by the owner's decision on 2026-12-26: audit:network, offline, automatic-off and online. Not run, so nothing in this release claims it"
-->
### Claude Code updated this ticket

The owner named the release Terminals support, and decided to ship 0.5.0 without audit:network, in every phase. It has not been run on a build with terminals.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_304a9030
kind: comment
occurred_at: 2026-12-26T15:59:02.103Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Checks on release-0.5.0 so far. Passed: every part of npm run check, 2,274 frontend and 843 Rust tests, test:watcher, site:verify, matrix, a11y:audit, probe:header 147/147, probe:checklist 60/60, probe:labels 20/20, probe:terminal, probe:update 4/4 and its self-test, perf:rust, and LC-279b's five window checks by hand (in the dev app, not the built bundle). probe:drag is 79/82, the same three as main (LC-312m). Steps 4 and 5 stay open for four timings to rerun on mains power: perf:board, perf:list and perf:terminal were refused as not comparable under Low Power Mode, and perf:startup was over budget in the same conditions (first 2,041 ms, warm p95 903 ms).
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d36ce3b2
kind: update
occurred_at: 2026-12-26T16:01:30.588Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_487a804a.text
    from: "5 On a built bundle: perf:startup (closes LC-298t 3.1 with step 6), probe:update, and LC-279b's window checks by hand"
    to: "5 On a built bundle: probe:update, and LC-279b's window checks by hand. perf:startup skipped for 0.5.0 by the owner's decision on 2026-12-26: its one run was over budget under Low Power Mode and was not repeated, so LC-298t 3.1 stays open"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6a6e91a1
kind: update
occurred_at: 2026-12-26T16:01:30.612Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_487a804a.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 5 done as reworded: probe:update passes 4/4 on the built 0.5.0 bundle, and the window checks passed by hand in the dev app rather than that bundle. The owner skipped the perf:startup rerun. The only numbers for 0.5.0 are first 2,041 ms (budget 1,500) and warm p95 903 ms (budget 750), taken on battery in Low Power Mode.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6bf142a1
kind: update
occurred_at: 2026-12-26T16:05:38.905Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_97d4cc02.text
    from: "4 Run the gate on the release commit: verify, matrix, a11y:audit, every probe, and perf:rust, perf:board, perf:list and perf:terminal, with the numbers quoted"
    to: "4 Run the gate on the release branch: verify, matrix, a11y:audit, every probe and perf:rust, with the numbers quoted. perf:board, perf:list and perf:terminal skipped for 0.5.0 by the owner's decision on 2026-12-26: they ran only under Low Power Mode, where they give no verdict"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e341f97c
kind: update
occurred_at: 2026-12-26T16:05:38.930Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_97d4cc02.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 4 done as reworded. The owner skipped rerunning perf:board, perf:list and perf:terminal, as no charger was at hand. In the Low Power Mode runs every terminal value was within its budget, and board and list frames were at p95 32 to 46 ms against 50 ms, but the harness refused all three as not comparable, so 0.5.0 claims no pass for them.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_daeeaa64
kind: update
occurred_at: 2026-12-26T16:21:43.649Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b65e4823.text
    from: 7 Flip the notes to published, push, and run release:macos; then release:binary-audit and gatekeeper-check, online and offline, and open the copy it leaves
    to: 7 Flip the notes to published, push, and run release:macos; then release:binary-audit and gatekeeper-check online, and open the copy it leaves. gatekeeper-check offline skipped for 0.5.0 by the owner's decision on 2026-12-26
-->
### Claude Code updated this ticket

Signed build made from 0f79d2b: Apple accepted the app and the DMG, and both are stapled. release:binary-audit passes, gatekeeper-check --phase online passes, and probe:update passes 4/4 on the signed bundle. DMG sha256 b189580e3e67b4e935f2f65df7b3d8e9fa59f1e6891b4c1c5f7587cb8a0d12c6. The offline phase was not run, by the owner's decision; the online run did read the stapled ticket from the DMG and from the copied app. Step 7 stays open until a person has opened the signed copy.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_14d38ea1
kind: update
occurred_at: 2026-12-26T16:26:19.515Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b65e4823.checked
    from: "false"
    to: "true"
  - field: checklist.ck_6653b18d.checked
    from: "false"
    to: "true"
  - field: checklist.ck_ba497e1c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

0.5.0 is published: https://github.com/sachinjain024/longclaw/releases/tag/v0.5.0, tagged at 0f79d2b, after the owner opened the signed copy and said yes. The DMG and update archive downloaded back from GitHub match the tested files, and latest.json says 0.5.0. The release PR now carries the DMG and the site's download points at it, with the same sha256; site:verify passes.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d1e5d1c7
kind: update
occurred_at: 2026-12-26T16:52:12.017Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_487a804a.text
    from: "5 On a built bundle: probe:update, and LC-279b's window checks by hand. perf:startup skipped for 0.5.0 by the owner's decision on 2026-12-26: its one run was over budget under Low Power Mode and was not repeated, so LC-298t 3.1 stays open"
    to: "5 On the built 0.5.0 bundle: probe:update. In the dev app, the same window code but not that bundle: LC-279b's five window checks by hand. perf:startup skipped for 0.5.0 by the owner's decision on 2026-12-26: its one run was over budget under Low Power Mode and was not repeated, so LC-298t 3.1 stays open"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f4e9bc80
kind: update
occurred_at: 2026-12-26T17:22:53.185Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: in_progress
    to: done
  - field: checklist.ck_c9069197.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Closed with 0.5.0 published and the release PR (#247) approved at 9e8f2e7. The published DMG, the one in the PR and the site's stated sha256 all match. Left unticked and carried on elsewhere: 6, 11 and 13 in LC-331s, and 12 in LC-303m.
<!-- /longclaw:event -->
