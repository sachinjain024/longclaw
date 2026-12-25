---
format: longclaw.ticket/v1
id: 82fa21de-d43d-4541-a248-e20db7675141
key: LC-319p
title: Extract a reusable, plugin-based desktop app shell repository from LongClaw
status: todo
priority: none
labels:
  - platform
  - frontend
  - design
  - product
type: feature
created_at: 2026-12-25T09:12:39.319Z
updated_at: 2026-12-25T09:12:39.319Z
---

## The idea

Extract the reusable desktop app foundation out of LongClaw into a separate repository/package — a **modular, plugin-based desktop shell** — that LongClaw consumes as a dependency and that future desktop apps can be built on top of.

Each capability is offered as an opt-in, Lego-style plugin so an app includes only what it needs:

- **Local-first & two-way sync plugin** (file watching, atomic writes, conflict detection, recovery/rebuild)
- **Notifications plugin** (desktop notifications, Dock/app icon badge, permission handling, click routing)
- **File explorer plugin** (directory tree, filename search, reload, preview/pinned VS Code–style tabs)
- **Git & diff plugin** (modified/gitignored status highlights, inline or side-by-side diffs)
- **Rich editor plugin** (Markdown/MDX, HTML, JSON, CSV formatting and editing)
- **In-app browser plugin** (embedded web preview surface)
- **Theme & appearance plugin** (design tokens, presets, light/dark/system switching)
- **Shell & layout plugin** (project rail, collapsible/resizable left and right panels, overlay title bar, command palette, keyboard focus management)
- **Terminals plugin** (persistent shell host, split panes, status hooks)
- **Release & auto-update plugin** (signed build pipeline, release archive checks, safe bundle replacement, update prompt, CLI install helper)
- **Diagnostics & observability plugin** (local-only debug recorder, startup/interaction probes)

The package ships with reusable UI components, clear plugin APIs, starter documentation, and examples so new desktop apps can be bootstrapped quickly.

## Why

LongClaw already solves many hard desktop-app problems (safe local-first file I/O, macOS signing/updating, keyboard-first shell chrome, themes, watcher round trips, terminals). Extracting these into a versioned, documented core repository avoids rewriting them for every new desktop app while keeping LongClaw's own codebase focused on tickets, projects, and agent collaboration.

## Open questions

- **Repository & packaging shape:** monorepo of workspace packages (core shell + one package per plugin), or a single package with subpath exports?
- **Frontend & backend boundaries:** how are Tauri/Rust capabilities (permissions, commands, plugins) paired with their matching React/UI components and design tokens?
- **Extraction strategy:** extract incrementally (one plugin at a time, starting with the cleanest seams like updater, theme, or shell layout) vs. extracting a full shell upfront?
- **Versioning & local development:** how will LongClaw iterate on the shared package locally (path/workspace link during dev, tagged releases for CI)?
- **What stays LongClaw-specific:** tickets, `.longclaw/` format, project registry, agent attribution, and ticket-linked terminals should stay in LongClaw rather than leaking into the generic core.
- **License & visibility:** private internal package or open-source repository?
- **Documentation & showcase:** should the repo include a demo/playground app showing every plugin turned on, plus guides for authoring a custom plugin?
- **In-app browser security model:** sandboxing, permissions, and network-audit guarantees for apps that opt into the browser plugin (especially for apps with strict local-only defaults like LongClaw).

## Related tickets

- LC-311e — top bar and window chrome layout.
- LC-312t — two-letter project rail initials.
- LC-313a — terminal status indicators and notifications (coordinates with LC-293w).
- LC-315d — collapsible right panel shell.
- LC-316w — resizable left and right panels.
- LC-317r — directory browser, git status highlights, and VS Code-style file tabs.
- LC-318b — rich editing and formatting for MDX, HTML, JSON, CSV, and other file types.
- LC-256a / LC-267r — auto-update and safe bundle replacement.
- LC-285r — CLI installer with administrator prompt.

## Checklist

- [ ] 0.1 Brainstorm & sharpen: decide repo shape, plugin boundaries, what stays LongClaw-specific, and extraction order <!-- longclaw:item=ck_51d96212 -->
- [ ] 0.2 Spec: write architecture & plugin contract spec <!-- longclaw:item=ck_c1132e18 -->
- [ ] 0.3 Spec review: review the spec and settle open questions <!-- longclaw:item=ck_3c67c0de -->
- [ ] 0.4 UX prototype: build a showcase/shell prototype covering composable panels and plugins <!-- longclaw:item=ck_4bd9bb44 -->
- [ ] 0.5 UX review: review prototype in light and dark appearances and settle API/copy expectations <!-- longclaw:item=ck_0b0db75c -->
- [ ] 0.6 Plan: break extraction into incremental steps (one plugin/package at a time) <!-- longclaw:item=ck_b542699b -->
- [ ] 0.7 Plan review: review extraction plan, versioning strategy, and migration risk <!-- longclaw:item=ck_7915308a -->
- [ ] 1.1 Bootstrap: create the new repository with core shell, build/release setup, and plugin template <!-- longclaw:item=ck_6c81be9a -->
- [ ] 1.2 Extract plugins incrementally (theme/tokens, updater/release, local-first sync, notifications, shell layout, file explorer, git diff, rich editor, in-app browser) <!-- longclaw:item=ck_3ba1c480 -->
- [ ] 1.3 Documentation: write plugin authoring guides, component reference, and starter example app <!-- longclaw:item=ck_f63bfb61 -->
- [ ] 1.4 Migrate LongClaw to consume the new core package and selected plugins as dependencies <!-- longclaw:item=ck_f21049f1 -->
- [ ] 2.1 Code review: verify LongClaw parity, network/security guarantees, and full gate across both repos <!-- longclaw:item=ck_4f47b3ba -->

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
