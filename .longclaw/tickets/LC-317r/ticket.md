---
format: longclaw.ticket/v1
id: 9ac563fc-a63f-44e3-bef4-9d16fc7c7572
key: LC-317r
title: Add directory browser, git status highlights, and VS Code-style file tabs in the right panel
status: todo
priority: none
labels:
  - frontend
  - platform
  - design
type: feature
created_at: 2026-12-25T08:57:45.918Z
updated_at: 2026-12-25T08:57:45.918Z
---

## The idea

Add a **Files / Directory** surface inside the right panel so users can browse the project's directory structure, find files, see git status at a glance, and open files in an in-app text editor with a VS Code–style tab experience:

- **Directory browser** showing the project folder hierarchy.
- **Search by file name** to quickly locate files.
- **Reload icon** to refresh the directory tree on demand.
- **Git status highlights**: visually highlight modified files and dim/distinguish gitignored files.
- **In-app text editor with VS Code–like preview vs pinned tabs**:
  - Single-clicking a file opens it in a **preview tab**; single-clicking another file replaces the content inside that same preview tab.
  - Double-clicking a tab (or editing the file) **pins** it so it stays open and subsequent file clicks open a new preview tab.

## Why

Opening project files, specs, and code without leaving LongClaw keeps context next to tickets and agent terminals. The preview-vs-pinned tab model avoids cluttering the tab strip when skimming through files.

## Blocked by

- Depends on LC-315d (collapsible right panel shell).

## Open questions

- Should the editor be read-only first or editable from the first slice (with disk-write safety and conflict detection for external edits by agents)?
- How should very large files, binary files, images, and non-UTF-8 files be handled?
- Should directory search respect `.gitignore` by default, with a toggle to include ignored files?
- Should git status update automatically via the watcher in addition to the manual Reload icon?
- Does double-clicking a file in the tree also pin the tab immediately (matching VS Code)?

## Related tickets

- LC-202 — minimal lightweight Markdown viewer & editor like Obsidian.
- LC-203 — comments on Markdown files.

## Activity

<!-- longclaw:event
id: evt_52dba0da
kind: create
occurred_at: 2026-12-25T08:57:45.918Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
