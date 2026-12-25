---
format: longclaw.ticket/v1
id: a82dac44-8e6b-4bd6-b0cb-e78837a7647c
key: LC-320y
title: Add session recorder with review, redaction, and GitHub issue filing in dev and production builds
status: todo
priority: none
labels:
  - frontend
  - platform
  - design
  - product
type: feature
created_at: 2026-12-25T09:23:42.403Z
updated_at: 2026-12-25T09:23:42.403Z
---

## The idea

Add a built-in **Record** capability available in **both developer and production builds**. Clicking the record button captures the app window video, logs, and build/environment metadata. When stopped, the user opens a review screen where they can inspect what was captured, **redact** sensitive details, and **file a GitHub issue** directly with the reviewed bundle.

## Why

Reporting bugs from inside LongClaw takes too much manual work — people have to reproduce the issue, record separately, hunt down logs, scrub private project details, and copy everything into GitHub. Putting capture, redaction, and issue filing in one flow makes bug reports complete and faster to file in both development and shipped releases.

## Scope

- Record toggle button available in both dev and production builds, with visible recording state and elapsed time.
- Captures window visuals/video, frontend + Rust host logs, and build metadata (version, commit, macOS version, theme/appearance).
- Review screen before anything is sent or saved: inspect logs/metadata/media and redact sensitive strings, paths, titles, or frames.
- Action to file a GitHub issue with the reviewed details (and option to export locally).

## Open questions

- **Local-only guarantee (ADR 0014):** filing a GitHub issue requires network access, whereas `LC-295r` specified local-only export and no network. Should GitHub issue filing be strictly opt-in behind an explicit user click (or open a pre-filled browser URL / `gh` flow), and how does that affect `audit:network`?
- **Relationship with LC-295r:** should this ticket supersede/absorb `LC-295r`'s recorder portion, or build on top of `LC-295r`'s local archive export as phase 2?
- **Video capture permissions:** how to prompt gracefully for macOS Screen Recording permission (or offer a no-permission DOM/event replay fallback).
- **Redaction defaults:** what should be auto-redacted by default (file paths, ticket titles/descriptions, tokens/secrets, usernames)?
- **Attachment size limits:** how to compress or trim video so it fits GitHub issue attachment limits and LongClaw's own attachment limit.

## Related tickets

- LC-295r — dev-build indicator and local-only session recorder for bug reports.
- LC-278f — tell a dev build apart from the release build.

## Activity

<!-- longclaw:event
id: evt_308b9aa2
kind: create
occurred_at: 2026-12-25T09:23:42.403Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
