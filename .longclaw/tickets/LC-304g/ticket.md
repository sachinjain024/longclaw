---
format: longclaw.ticket/v1
id: 2f2184e2-66f9-4229-ba70-3de1a25a7911
key: LC-304g
title: "Delete the old sidebar's leftovers: ProjectMenu, the star write and the footer CSS"
status: todo
priority: p3
labels:
  - frontend
created_at: 2026-12-20T02:55:51.693Z
updated_at: 2026-12-20T02:55:51.693Z
---

Follow-up to LC-291a 8.3, raised in the review of #215 (finding 4). 8.3 deleted the old sidebar, and the review fixes removed App's unreachable `⋮` project menu along with its star toggle and its removal confirm. A few pieces of the old sidebar are still in the tree. Nothing renders them, but they are still compiled, tested or styled:

- the `ProjectMenu` component in `SettingsMenu.tsx`, with its tests in `SettingsMenu.test.tsx`;
- the star write: `setProjectStarred` in `api.ts`, `set_project_starred` in `lib.rs`/`app_state.rs`, and the `App.test.tsx` mock. The `starred` field stays in the registry, ignored rather than deleted (LC-291a 1.2). Whether the command goes too is part of this ticket's decision;
- the side panel's footer CSS: `.side-panel-footer`, `.project-actions` and their `.creating` variants in `styles.css`;
- `forgetProject`'s path for a project that is not the open one. It focuses `.project-nav .project-link`, which was the `⋮` menu's row, and nothing reaches that path now.

This is the same kind of cleanup as LC-302k (the old card shape).

## Checklist

- [ ] Delete ProjectMenu and its tests <!-- longclaw:item=ck_8680ee1c -->
- [ ] Decide whether set_project_starred goes, and delete what that leaves unused <!-- longclaw:item=ck_1c998847 -->
- [ ] Delete the side-panel footer and project-actions CSS <!-- longclaw:item=ck_0ee49c87 -->
- [ ] Drop or retarget forgetProject's path for a project that is not open <!-- longclaw:item=ck_a63006ed -->

## Activity

<!-- longclaw:event
id: evt_d79b7647
kind: create
occurred_at: 2026-12-20T02:55:51.693Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
