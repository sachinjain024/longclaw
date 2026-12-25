---
format: longclaw.ticket/v1
id: 712d2922-ffde-4193-b410-73c89b6b7896
key: LC-318b
title: Support rich editing and formatting for MDX, HTML, JSON, CSV, and other file types
status: todo
priority: none
labels:
  - frontend
  - design
type: feature
created_at: 2026-12-25T08:58:00.786Z
updated_at: 2026-12-25T08:58:00.786Z
---

## The idea

Add file-type-aware formatting, syntax highlighting, and rich viewing/editing in the in-app file editor for common structured and prose formats such as **Markdown / MDX**, **HTML**, **JSON**, **CSV**, and similar text formats.

## Why

A plain text box works for raw editing, but reading and editing structured files (tables in CSV, nested JSON, rendered Markdown/MDX, formatted HTML) is much easier and less error-prone with format-specific views, validation, and formatting controls.

## Scope

- Syntax highlighting and language detection by file extension.
- Pretty-print / format action (for example, JSON and HTML).
- Structured or rich views where appropriate (for example, table view for CSV, rendered/rich mode for Markdown and MDX).
- Toggle between raw source and formatted/rich view so the underlying file is never corrupted.

## Blocked by

- Depends on LC-317r (directory browser and in-app text editor).

## Open questions

- Should we adopt a mature rich/code editor engine rather than building custom editors per format?
- Which file types are in the first slice (`md`/`mdx`, `json`, `csv`, `html`, `yaml`, source code)?
- For MDX, should JSX expressions render safely as inert blocks rather than executing arbitrary code?
- How should this ticket coordinate with LC-202 (Obsidian-like Markdown viewer & editor)?

## Related tickets

- LC-202 — minimal lightweight Markdown viewer & editor like Obsidian.
- LC-203 — comments on Markdown files.

## Activity

<!-- longclaw:event
id: evt_c227bffc
kind: create
occurred_at: 2026-12-25T08:58:00.786Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
