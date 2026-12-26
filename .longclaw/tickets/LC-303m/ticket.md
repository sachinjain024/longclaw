---
format: longclaw.ticket/v1
id: de24f5f4-798f-4a42-9697-80d1c09c440e
key: LC-303m
title: "Terminals fast-follow: the v0.5.0 changelog, blog post, landing page and terminals docs page"
status: todo
priority: p2
labels:
  - product
  - frontend
created_at: 2026-12-20T02:40:47.369Z
updated_at: 2026-12-26T17:22:53.160Z
---

Fast follow-up to LC-291a (terminals), moved out of its checklist item 8.2 so that terminals can launch with 8.1 and 8.4 and without waiting on the public write-up.

Terminals are shipped in v0.5.0 as of LC-291a 8.3: the flag is deleted and the host is signed into the bundle. 8.1 lifts the no-terminals rule from the content brief §6, the website README, `AGENTS.md` and the `website-change` skill. It leaves the "What is not here" bullet in the release notes up to v0.4.0 alone, because it is true of those releases, so the v0.5.0 release notes still have to drop it. That leaves longclaw.io with nothing that tells a reader what the release brings. There is no changelog entry, no blog post, no landing-page change, and no docs page that explains terminals or the agent hooks.

The copy may claim only what v0.5.0 ships. The Grok and Codex hooks are not installed properly (LC-299b), and the user has decided to leave them for later. Everything here lists them as a known limitation and does not promise them.

## Checklist intent

Write the v0.5.0 release up on longclaw.io with the website's own skills (`changelog-entry`, `product-docs`, `website-change`), check it against `docs/design/website-content-brief.md`, and run `npm run site:verify` before each commit.

## Checklist

- [x] Changelog entry for v0.5.0 (changelog-entry skill), listing the Grok and Codex hooks as a known limitation (LC-299b) <!-- longclaw:item=ck_623ae793 -->
- [ ] Blog post announcing terminals in v0.5.0 <!-- longclaw:item=ck_8d16636c -->
- [ ] Landing-page changes for terminals and the project rail, with token-driven HTML and CSS and no screenshots (website-change skill) <!-- longclaw:item=ck_934faf58 -->
- [ ] Terminals docs page explaining the agent hooks: what each agent's hook reports and how to switch it, with Grok and Codex marked as not yet supported (product-docs skill, one DOCS_NAV line) <!-- longclaw:item=ck_0ce522ff -->
- [x] v0.5.0 release notes: drop the Phase 2 terminals bullet from What is not here (it opens with Unchanged in v0.4.0), and say that ⌘-click opens a terminal's http or https link in the browser <!-- longclaw:item=ck_dc8e1f4c -->

## Activity

<!-- longclaw:event
id: evt_0fe80126
kind: create
occurred_at: 2026-12-20T02:40:47.369Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bceccfd2
kind: update
occurred_at: 2026-12-20T03:36:11.680Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2e834cbd
kind: update
occurred_at: 2026-12-20T03:36:11.704Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dc8e1f4c.added
    to: "v0.5.0 release notes: drop the Phase 2 terminals bullet from What is not here (it opens with Unchanged in v0.4.0), and say that ⌘-click opens a terminal's http or https link in the browser"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_564adcc4
kind: update
occurred_at: 2026-12-26T17:22:53.160Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_623ae793.checked
    from: "false"
    to: "true"
  - field: checklist.ck_dc8e1f4c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

The changelog entry and release notes shipped with 0.5.0 (LC-330w, #247). The blog post, landing page and terminals docs page are left.
<!-- /longclaw:event -->
