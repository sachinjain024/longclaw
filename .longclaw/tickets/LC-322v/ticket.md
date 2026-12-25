---
format: longclaw.ticket/v1
id: 4b01c60b-2df6-4377-8a5b-3de45acf29f9
key: LC-322v
title: Add git worktree support and switcher dropdown within a project
status: todo
priority: none
labels:
  - frontend
  - platform
  - storage
  - design
type: feature
created_at: 2026-12-25T09:23:50.658Z
updated_at: 2026-12-25T09:23:50.658Z
---

## The idea

Add **git worktree support** inside a project, with a **worktree switcher dropdown** so users can switch between the main checkout and any active worktrees of that project (for example, a worktree created by an agent). Switching updates the Board, List, and ticket views to show the tickets from the selected worktree.

## Why

When working with agents, each task or branch often gets its own git worktree. Today users have to open a worktree as a separate project in the rail, which clutters the rail and breaks the mental model that all worktrees belong to the same project.

## Scope

- Detect git worktrees associated with the active project folder.
- Display a worktree switcher dropdown inside the project header / sidebar (showing branch name and path/label).
- Switching the active worktree reloads the Board, List, and open views from that worktree's `.longclaw/` folder.
- Handle added, pruned, or removed worktrees gracefully (falling back to the primary project folder if the active worktree disappears).

## Open questions

- How does switching worktrees interact with open terminals (stay in their original worktree cwd, filter by worktree, or show a badge)?
- Does the project's sidebar order / rail tile stay singular (one project tile, many worktrees) rather than registering each worktree as a separate project?
- Should the app support creating or deleting worktrees from the UI, or start read/switch-only?
- How does file watching handle switching rapidly between worktrees (stopping the old watcher cleanly and updating the index per worktree)?
- Should the active worktree be remembered per project across app relaunches?

## Related tickets

- LC-311e — top bar and sidebar project header layout.
- LC-312t — project rail tiles.

## Activity

<!-- longclaw:event
id: evt_59e1ce0d
kind: create
occurred_at: 2026-12-25T09:23:50.658Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
