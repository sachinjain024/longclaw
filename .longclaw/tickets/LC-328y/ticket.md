---
format: longclaw.ticket/v1
id: 75507480-7d28-4cb0-9f2d-089062154e73
key: LC-328y
title: "The app's own fonts never load: the content security policy refuses them"
status: done
priority: none
labels:
  - frontend
  - design
type: bug
created_at: 2026-12-25T15:25:20.547Z
updated_at: 2026-12-26T13:50:50.636Z
---

The app never draws its own interface fonts. Familjen Grotesk, Geist and JetBrains Mono are embedded in `apps/desktop/src/fonts.css` as `data:` URLs, and the content security policy refuses those, so every title, label and code chip falls back to the system font.

## Steps

1. Build and open the app, on a Mac without these three fonts installed.
2. Look at any title or label, or read `document.fonts` in the webview.

**Expected:** titles in Familjen Grotesk, the interface in Geist, keys and code in JetBrains Mono.

**Actual:** all eight faces have the status `error`, and the text is in San Francisco and SF Mono.

## Why

The policy in `apps/desktop/src-tauri/tauri.conf.json` has `default-src 'self'` and no `font-src`, so fonts are held to `'self'`, which does not cover `data:`.

Checked at `03ee177` in two ways:

- In the app's real window, from a release build: all eight faces fail with a network error, and text set in Geist measures the same as text in a font that does not exist.
- In WebKit, with the same `fonts.css`: all eight load without the policy, all eight fail with it, and all eight load once `font-src 'self' data:` is added.

It is older than LC-309v. The matrix, the probes and the perf pages carry no policy, so they do load these fonts, and measure and draw a different app from the one people see. The terminal's icon font is not affected: it is a file (`terminalFont.css`).

## Done when

- The eight faces load in the built app: either as font files, as the terminal's icon font is, or by allowing `data:` in `font-src`. Files leave the policy as it is.
- Something checks it under the app's own policy, since no check does today.
- The app is looked at again in both appearances, since every width and title changes. If the system font is preferred now, remove the fonts and say so in the design docs instead.

## Activity

<!-- longclaw:event
id: evt_f2bdfe0b
kind: create
occurred_at: 2026-12-25T15:25:20.547Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d44a2f12
kind: update
occurred_at: 2026-12-26T13:23:59.114Z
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

Fixed on branch LC-328y-fonts: the eight faces ship as four .woff2 files, so the content security policy stays as it is.

- In the app's real window, from an isolated release build: all eight faces load, and text set in Geist no longer measures as the fallback.
- The matrix loads the app under its own policy and fails unless all eight load. With the old stylesheet it fails and names all eight.
- A test in npm test fails if a face is embedded again, or if the files differ from the design proof's copies.
- The fonts' licence now ships in the app.
- JetBrains Mono has ligatures, so code shows -> as an arrow. Files and copied text are unchanged.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4d67a4a6
kind: update
occurred_at: 2026-12-26T13:50:50.636Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: in_progress
    to: done
-->
### Claude Code updated this ticket

Reviewed and approved in #246, and closed with it. The matrix passes locally on the merged code; GitHub had no macOS runner for that job.
<!-- /longclaw:event -->
