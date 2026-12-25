---
format: longclaw.ticket/v1
id: b146ab1d-8f3d-4f07-b3e1-f9a3af9cf110
key: LC-321t
title: Implement App Settings and decouple app-level settings from Project Settings
status: todo
priority: none
labels:
  - frontend
  - design
  - product
type: feature
created_at: 2026-12-25T09:23:42.800Z
updated_at: 2026-12-25T09:23:42.800Z
---

## The idea

Introduce a dedicated **App Settings** surface for global, machine-level preferences, and decouple existing app-level settings out of **Project Settings** so Project Settings contains only settings that belong to the project folder.

## Why

Right now app-wide settings (things that apply across every project on this machine, like appearance, CLI installation, updates, terminal defaults, and global preferences) are mixed together with project-scoped settings (project name, key prefix, labels, properties, project theme, folder path). Separating them makes it clear what changes only the current project (`longclaw.yaml`) versus what applies to the whole app on this machine.

## Scope

- Create a clear **App Settings** entry point and surface (for example, in the bottom of the project rail or menu bar / `⌘,`).
- Audit every existing setting currently inside Project Settings and classify it as **app-level** (global/per-machine) or **project-level** (persisted in the project folder).
- Move app-level settings (appearance, updates, command-line install, terminal font/option-as-alt/themes, global behaviour) into App Settings.
- Keep Project Settings strictly scoped to the active project (project identity, key prefix, labels, enabled properties, project theme/logo, folder location/remove from list).
- Ensure Settings remains reachable even when no project is open or the active project is unreachable.

## Open questions

- Where should the App Settings trigger live (bottom of the project rail above/below `+`, macOS app menu `⌘,`, or both)?
- Should App Settings and Project Settings share one settings window with two tabs/sections, or be separate surfaces?
- Does project theme stay project-level while light/dark/system appearance stays app-level (as today)?
- How should keyboard focus order and `⌘,` map to the new surface?

## Related tickets

- LC-208 — improve the UI and UX of Project Settings.
- LC-292j — custom project icons and logo upload in Project Settings.
- LC-309v — terminal font and key settings.
- LC-311e — top bar and shell chrome layout.

## Activity

<!-- longclaw:event
id: evt_24064bb6
kind: create
occurred_at: 2026-12-25T09:23:42.800Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
