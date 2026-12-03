---
format: longclaw.ticket/v1
id: 4a582878-c8b8-4476-a702-4828e29000d9
key: LC-295r
title: Dev-build indicator and a session recorder for bug reports
status: todo
priority: p3
labels:
  - product
  - frontend
  - platform
type: feature
created_at: 2026-12-03T12:58:35.318Z
updated_at: 2026-12-03T12:58:35.318Z
---

A bug report from inside LongClaw today is a sentence and maybe a screenshot. The person who hit it has to remember the steps, and the logs that would explain it are in a console nobody opened. This ticket adds two things: a clear mark that you are running a development build, and a record button that captures a session of the app (the screen, the app's logs and the actions taken) into one file that can be downloaded and attached to a LongClaw ticket with `longclaw ticket attach`.

## What it needs

- **A dev-build indicator.** A development build (`npm run dev`, and anything else not built for release) says so on screen, so a dev window is never mistaken for the shipped app in a recording, a screenshot or a review. A release build shows nothing.
- **A record control.** One icon starts a recording and the same icon stops it. While it runs, the app shows that it is recording, with the elapsed time.
- **What a recording holds:**
  - the app window's visuals over the session;
  - the app's logs, frontend console and the Rust host's, with timestamps;
  - the user's actions: clicks, key commands, navigation and the commands invoked (names and outcomes, not field contents);
  - the build: version, commit, macOS version, appearance and theme.
  All of it on one timeline, so a log line can be read beside the action that caused it.
- **One file out.** Stopping saves a single file through the save dialog, sized to attach to a ticket. Nothing leaves the machine: no upload, no network, in keeping with ADR 0014 and `release:audit`.

## Decisions to settle before a spec

- **Dev builds only, or shipped too?** Recording in a release build is the most useful (it is where users hit bugs) and the most sensitive. A dev-only first slice could ship behind a build flag, as LC-291a's `terminals` flag does.
- **Pixels or a replay.** A video needs macOS Screen Recording permission (ScreenCaptureKit) and is large. A DOM and event replay of the webview needs no permission and is small, but sees nothing outside the webview (native dialogs and menus).
- **Privacy.** Ticket titles, descriptions and file paths will appear in a recording. Decide what is masked, show the person what is in a file before they save it, and say so in the docs.
- **The file's shape.** One archive (for example a `.zip` holding a video or replay, a log file and a JSON timeline), and whether LongClaw opens such a file itself.
- **Where the icon lives**, and what screen reader users hear when a recording starts and stops.

A UX prototype with a copy deck comes before UI code, as `AGENTS.md` requires.

## Activity

<!-- longclaw:event
id: evt_a3f7b7b6
kind: create
occurred_at: 2026-12-03T12:58:35.318Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
