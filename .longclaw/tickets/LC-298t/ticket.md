---
format: longclaw.ticket/v1
id: 911a4404-ac94-4043-b8e3-7c37f2fffad7
key: LC-298t
title: perf:startup gets no startup rows, and the app panics at launch for want of a rustls crypto provider
status: in_progress
priority: urgent
labels:
  - platform
type: bug
created_at: 2026-12-18T14:20:11.104Z
updated_at: 2026-12-18T14:20:11.104Z
---

## What happened

`npm run perf:startup` cannot measure startup on `main`: it fails with "no probe reporting rows within 60s". The packaged app never reports its startup probe (`visible_ui_probe`), so there are no startup figures at all. At launch the app also logs a worker-thread panic: "No rustls crypto provider is configured", raised from reqwest 0.13.

The startup budgets are enforced locally and nowhere else, so while this is broken nothing checks startup time.

## What I expected

`perf:startup` launches the built app, collects its startup probe rows and reports the figures against the budgets, as it does on a healthy build. The app should launch with no panic.

## Steps to reproduce

1. Start from a clean checkout of `main` (seen at `37c40d5`).
2. Build the app: `CI=true npm --prefix apps/desktop run build:app`.
3. Run `npm run perf:startup`.
4. It fails after 60s with "no probe reporting rows". The app's output never shows `visible_ui_probe`, and it does show the rustls crypto-provider panic.

**How often:** every time, on two builds (`main` at `37c40d5`, and LC-279b step 1.2's branch built from it).

## Environment

Packaged release build (`build:app`), launched with a throwaway HOME. macOS 15.3.1, Apple silicon. Seen on 2026-12-18. When this broke is not known yet: the last `perf:startup` figures quoted in a PR would bracket it.

## Evidence

No screenshot or recording. The failure is the command's own output, described above.

## Additional context

- Found while shipping LC-279b step 1.2 (PR #192), which could not quote startup figures because of it.
- The panic means no TLS crypto provider is installed when reqwest first builds a client. That is likely the auto-update check (LC-256a), which uses reqwest with default features off. Whether the panic is also why the startup probe never arrives is not confirmed.
- Fixing this must not add any network traffic beyond what the app already makes; `audit:network` is the check.

## Activity

<!-- longclaw:event
id: evt_99403b27
kind: create
occurred_at: 2026-12-18T14:20:11.104Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
