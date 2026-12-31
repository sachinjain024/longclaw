---
format: longclaw.ticket/v1
id: de24f5f4-798f-4a42-9697-80d1c09c440e
key: LC-303m
title: "Terminals fast-follow: the v0.5.0 changelog, blog post, landing page and terminals docs page"
status: done
priority: p2
labels:
  - product
  - frontend
created_at: 2026-12-20T02:40:47.369Z
updated_at: 2026-12-30T11:54:23.154Z
---

Fast follow-up to LC-291a (terminals), moved out of its checklist item 8.2 so that terminals can launch with 8.1 and 8.4 and without waiting on the public write-up.

Terminals are shipped in v0.5.0 as of LC-291a 8.3: the flag is deleted and the host is signed into the bundle. 8.1 lifts the no-terminals rule from the content brief §6, the website README, `AGENTS.md` and the `website-change` skill. It leaves the "What is not here" bullet in the release notes up to v0.4.0 alone, because it is true of those releases, so the v0.5.0 release notes still have to drop it. That leaves longclaw.io with nothing that tells a reader what the release brings. There is no changelog entry, no blog post, no landing-page change, and no docs page that explains terminals or the agent hooks.

The copy may claim only what v0.5.0 ships. The Grok and Codex hooks are not installed properly (LC-299b), and the user has decided to leave them for later. Everything here lists them as a known limitation and does not promise them.

## Checklist intent

Write the v0.5.0 release up on longclaw.io with the website's own skills (`changelog-entry`, `product-docs`, `website-change`), check it against `docs/design/website-content-brief.md`, and run `npm run site:verify` before each commit.

## Checklist

- [x] Changelog entry for v0.5.0 (changelog-entry skill), listing the Grok and Codex hooks as a known limitation (LC-299b) <!-- longclaw:item=ck_623ae793 -->
- [x] v0.5.0 release notes: drop the Phase 2 terminals bullet from What is not here (it opens with Unchanged in v0.4.0), and say that ⌘-click opens a terminal's http or https link in the browser <!-- longclaw:item=ck_dc8e1f4c -->
- [x] 1.1 Docs page /docs/terminals (product-docs skill, one DOCS_NAV line after Working with agents): open a terminal, start one from a ticket, split and move between panes, links, dropped files and pasted images, and what quitting, updating and a reboot each do to a shell. Done when every claim traces to docs/user-guide.md or the v0.5.0 release notes, Working with agents links to the page, and site:verify passes <!-- longclaw:item=ck_0ce522ff -->
- [x] 1.2 Agent hooks section on that page: what a hook is, what each agent reports (working, done, waiting for you, resume after a reboot) in one table, the file it is added to, the backup, and how Settings → Agents switches it off. Done when Codex is marked as not reaching LongClaw, Grok as not resuming, Antigravity as status only and Cursor as having no hook, matching /docs/known-limitations word for sense, and the project-folder and backups pages link here <!-- longclaw:item=ck_6f177c8b -->
- [x] 2.0 Phone menu and footer, from the landing page review: at 720px and below the header links sit behind a three-bar menu on every page, and at 520px and below Download joins them. The Proudly built with line leaves the footer, and the docs header gets the side padding the docs body has. Done when the menu opens and closes by keyboard and pointer from 320px to 720px with nothing wider than the screen <!-- longclaw:item=ck_6a98381b -->
- [x] 2.1 Landing page, the recreated window (website-change skill): replace the Starred and Local project list in AppWindow with the v0.5.0 rail of project tiles and the sidebar that lists Board and the terminals, and bring the cards to v0.5.0 (type icon, 3pt, checklist pie). Update the Projects caption, which still says to star projects. Done when no stage shows UI that v0.5.0 removed, checked in light, dark and at phone width <!-- longclaw:item=ck_934faf58 -->
- [x] 2.2 Landing page, a Terminals stage in the hero tour: a split terminal with its ticket docked beside it and a row that shows its agent is waiting for you, built from the existing --terminal-* tokens, with no raw colour and no screenshot. Done when the stage works by keyboard and with reduced motion, checked in light, dark and at phone width <!-- longclaw:item=ck_95347385 -->
- [x] 2.3 Landing page, the terminals section: heading and copy for starting a terminal from a ticket and seeing which agent needs you, with a link to /docs/terminals. Shells that survive a quit were left out when the user settled the copy; the docs page and the blog post cover them. Done when it claims nothing the known limitations contradict, and names no agent for a feature that agent lacks <!-- longclaw:item=ck_e90b3e6c -->
- [x] 2.4 README hero image: assets/readme/hero.png is made from the landing page window and still shows the old sidebar. Run npm run readme:hero after 2.1 and rewrite its alt text. Done when the README shows the 0.5.0 window <!-- longclaw:item=ck_ee0c1f48 -->
- [x] 3.1 Blog post announcing terminals in v0.5.0: why agents belong beside the board, what shipped, and that LongClaw adds a hook to agent settings without asking and how to turn it off. The limits of each agent, Codex and Grok included, are in the /docs/terminals table the post links to, because the user took them out of the post. Links to /docs/terminals and the changelog. Done when the user has approved the text, and the post, its social card and the RSS entry all render <!-- longclaw:item=ck_8d16636c -->
- [x] 3.2 Stale mentions: the 0.1.0 announcement post says terminals are Phase 2, so add a dated since-0.5.0 line as it has for 0.2.0, and the unpublished /roadmap lists integrated terminals as Next, so move them to Shipped (roadmap-update skill) without linking the page. Done when a search of apps/website for terminals and Phase 2 finds no claim that they are still to come <!-- longclaw:item=ck_66323873 -->
- [x] 3.3 Live check after the last deploy: open the landing page, /docs/terminals and the blog post on longclaw.io, and check the canonical tags, the sitemap, the social card, both appearances and phone width. No PR unless something fails <!-- longclaw:item=ck_408fa934 -->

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

<!-- longclaw:event
id: evt_aa2f25f4
kind: update
occurred_at: 2026-12-28T23:18:51.163Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0ce522ff.text
    from: "Terminals docs page explaining the agent hooks: what each agent's hook reports and how to switch it, with Grok and Codex marked as not yet supported (product-docs skill, one DOCS_NAV line)"
    to: "1.1 Docs page /docs/terminals (product-docs skill, one DOCS_NAV line after Working with agents): open a terminal, start one from a ticket, split and move between panes, links, dropped files and pasted images, and what quitting, updating and a reboot each do to a shell. Done when every claim traces to docs/user-guide.md or the v0.5.0 release notes, Working with agents links to the page, and site:verify passes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2de08bc2
kind: update
occurred_at: 2026-12-28T23:18:51.184Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6f177c8b.added
    to: "1.2 Agent hooks section on that page: what a hook is, what each agent reports (working, done, waiting for you, resume after a reboot) in one table, the file it is added to, the backup, and how Settings → Agents switches it off. Done when Codex is marked as not reaching LongClaw, Grok as not resuming, Antigravity as status only and Cursor as having no hook, matching /docs/known-limitations word for sense, and the project-folder and backups pages link here"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e895c07e
kind: update
occurred_at: 2026-12-28T23:18:51.204Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_934faf58.text
    from: Landing-page changes for terminals and the project rail, with token-driven HTML and CSS and no screenshots (website-change skill)
    to: "2.1 Landing page, the recreated window (website-change skill): replace the Starred and Local project list in AppWindow with the v0.5.0 rail of project tiles and the sidebar that lists Board and the terminals, and bring the cards to v0.5.0 (type icon, 3pt, checklist pie). Update the Projects caption, which still says to star projects. Done when no stage shows UI that v0.5.0 removed, checked in light, dark and at phone width"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5f7a432a
kind: update
occurred_at: 2026-12-28T23:18:51.222Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_95347385.added
    to: "2.2 Landing page, a Terminals stage in the hero tour: a split terminal with its ticket docked beside it and a row that shows its agent is waiting for you, built from the existing --terminal-* tokens, with no raw colour and no screenshot. Done when the stage works by keyboard and with reduced motion, checked in light, dark and at phone width"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_07c5d2db
kind: update
occurred_at: 2026-12-28T23:18:51.240Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e90b3e6c.added
    to: "2.3 Landing page, the terminals section: heading and copy for terminals beside the board, start from a ticket, see which agent needs you, and shells that survive a quit, with a link to /docs/terminals. The user settles the copy before it is built. Done when it claims nothing the known limitations contradict, and names no agent for a feature that agent lacks"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_30a44480
kind: update
occurred_at: 2026-12-28T23:18:51.259Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_8d16636c.text
    from: Blog post announcing terminals in v0.5.0
    to: "3.1 Blog post announcing terminals in v0.5.0: why agents belong beside the board, what shipped, that LongClaw adds a hook to agent settings without asking and how to turn it off, and the known limitations including Codex and Grok (LC-299b). Links to /docs/terminals and the changelog. Done when the user has approved the text, and the post, its social card and the RSS entry all render"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ac28ce23
kind: update
occurred_at: 2026-12-28T23:18:51.280Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_66323873.added
    to: "3.2 Stale mentions: the 0.1.0 announcement post says terminals are Phase 2, so add a dated since-0.5.0 line as it has for 0.2.0, and the unpublished /roadmap lists integrated terminals as Next, so move them to Shipped (roadmap-update skill) without linking the page. Done when a search of apps/website for terminals and Phase 2 finds no claim that they are still to come"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f6a2c34b
kind: update
occurred_at: 2026-12-28T23:18:51.299Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_408fa934.added
    to: "3.3 Live check after the last deploy: open the landing page, /docs/terminals and the blog post on longclaw.io, and check the canonical tags, the sitemap, the social card, both appearances and phone width. No PR unless something fails"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_388cbfd2
kind: update
occurred_at: 2026-12-28T23:18:51.318Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_dc8e1f4c.moved
    from: "5"
    to: "2"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_878e88e9
kind: update
occurred_at: 2026-12-28T23:18:51.370Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0ce522ff.moved
    from: "5"
    to: "3"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5225285c
kind: update
occurred_at: 2026-12-28T23:18:51.414Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6f177c8b.moved
    from: "6"
    to: "4"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c3b29bad
kind: update
occurred_at: 2026-12-28T23:18:51.456Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_934faf58.moved
    from: "6"
    to: "5"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_67706cea
kind: update
occurred_at: 2026-12-28T23:18:51.497Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_95347385.moved
    from: "7"
    to: "6"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_915c2eb3
kind: update
occurred_at: 2026-12-28T23:18:51.539Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e90b3e6c.moved
    from: "8"
    to: "7"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1c8c5eba
kind: comment
occurred_at: 2026-12-28T23:18:51.658Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Broke the remaining work into one-PR steps. The docs page goes first because the landing page and the blog post link to it. The hook copy follows the v0.5.0 known limitations rather than calling Grok unsupported: Grok has a hook, and what it lacks is the resume after a logout or reboot. If a release with an LC-299b fix goes behind Download first, the copy changes with it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9e9b4c83
kind: update
occurred_at: 2026-12-30T08:41:40.714Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6a98381b.added
    to: "2.0 Phone menu and footer, from the landing page review: at 720px and below the header links sit behind a three-bar menu on every page, and at 520px and below Download joins them. The Proudly built with line leaves the footer, and the docs header gets the side padding the docs body has. Done when the menu opens and closes by keyboard and pointer from 320px to 720px with nothing wider than the screen"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_565a89ed
kind: update
occurred_at: 2026-12-30T08:41:40.770Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_6a98381b.moved
    from: "11"
    to: "5"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bf26de5e
kind: update
occurred_at: 2026-12-30T08:41:40.790Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ee0c1f48.added
    to: "2.4 README hero image: assets/readme/hero.png is made from the landing page window and still shows the old sidebar. Run npm run readme:hero after 2.1 and rewrite its alt text. Done when the README shows the 0.5.0 window"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_52b0a696
kind: update
occurred_at: 2026-12-30T08:41:40.842Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ee0c1f48.moved
    from: "12"
    to: "9"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fa7ff019
kind: comment
occurred_at: 2026-12-30T08:41:40.866Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

The user approved the landing page on 2026-12-30, after two review rounds on the running page. The settled copy:

- `hero.sub`: The Product Development Environment (PDE) your agents need to plan, build and execute the work.
- `seo.description`: A Markdown-based issue tracker and Product Development Environment (PDE) for macOS. Plan tickets and run coding agents in one app. No account, open source.
- `tour.projects`: Work on multiple projects and run a fleet of coding agents together.
- `tour.board`: Your tickets board.
- `tour.panel`: The ticket panel edits in place.
- `tour.terminals`: Terminals for your coding agents, alongside your board and ticket.
- `tour.search`: ⌘K opens a palette over every action.
- `terminals.heading`: Run a fleet of coding agents across multiple projects
- `terminals.lead`: Open a terminal, start your agent and keep it next to the ticket it is working on.
- `terminals.ticket`: Start from a ticket. The terminal takes the ticket's name, and the ticket stays docked beside it.
- `terminals.status`: See which agents need your attention. A bell marks the terminal, and the project's tile counts the agents waiting.
- `terminals.link`: How terminals and agent hooks work
- `closing.heading`: Product Development Environment you & your Agents will love

Decisions: LongClaw is a PDE, a category name like IDE and ADE, so its capitals are deliberate. The list stage is out of the tour. Terminals sits between Your tickets are files and Built for agents. The status line does not say "get notified", because 0.5.0 sends no macOS notification (LC-293w). 2.3 links to /docs/terminals, so 1.1 merges before it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_242d02a8
kind: update
occurred_at: 2026-12-30T08:48:37.076Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
  - field: checklist.ck_6a98381b.checked
    from: "false"
    to: "true"
  - field: checklist.ck_934faf58.checked
    from: "false"
    to: "true"
  - field: checklist.ck_95347385.checked
    from: "false"
    to: "true"
  - field: checklist.ck_e90b3e6c.checked
    from: "false"
    to: "true"
  - field: checklist.ck_ee0c1f48.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

The landing page steps 2.0 to 2.4 ship as one PR, because the user reviewed and approved the page as a whole. It merges after 1.1, which adds the /docs/terminals page it links to.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_05bffc08
kind: update
occurred_at: 2026-12-30T08:55:51.364Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0ce522ff.checked
    from: "false"
    to: "true"
  - field: checklist.ck_6f177c8b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

1.1 and 1.2 ship in PR #265 with the landing page, as the user asked, so the page and the link to it go live together. The table of hook files moved from /docs/project-folder to /docs/terminals, and the project folder page links to it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_636bb9e5
kind: update
occurred_at: 2026-12-30T08:59:19.252Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_66323873.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.1 is drafted and 3.2 is done, both in PR #265. 3.1 stays open until the user approves the text. On /roadmap, terminals were the only item under Next, so that column is out until something is chosen for it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fa2a038f
kind: update
occurred_at: 2026-12-30T10:52:13.852Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e90b3e6c.text
    from: "2.3 Landing page, the terminals section: heading and copy for terminals beside the board, start from a ticket, see which agent needs you, and shells that survive a quit, with a link to /docs/terminals. The user settles the copy before it is built. Done when it claims nothing the known limitations contradict, and names no agent for a feature that agent lacks"
    to: "2.3 Landing page, the terminals section: heading and copy for starting a terminal from a ticket and seeing which agent needs you, with a link to /docs/terminals. Shells that survive a quit were left out when the user settled the copy; the docs page and the blog post cover them. Done when it claims nothing the known limitations contradict, and names no agent for a feature that agent lacks"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_89c75792
kind: comment
occurred_at: 2026-12-30T10:52:13.877Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

The compact Terminals stage is intentional. At 1180px and below the hero shows one terminal pane, because the second would cut off its command. At 1000px and below the project column goes too, and the waiting agent still shows as the bell in the terminal header and the count on the project tile. The docs table now says No for Codex, because its reports do not reach LongClaw in 0.5.0.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_41dd2cc5
kind: update
occurred_at: 2026-12-30T11:01:28.976Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_8d16636c.text
    from: "3.1 Blog post announcing terminals in v0.5.0: why agents belong beside the board, what shipped, that LongClaw adds a hook to agent settings without asking and how to turn it off, and the known limitations including Codex and Grok (LC-299b). Links to /docs/terminals and the changelog. Done when the user has approved the text, and the post, its social card and the RSS entry all render"
    to: "3.1 Blog post announcing terminals in v0.5.0: why agents belong beside the board, what shipped, and that LongClaw adds a hook to agent settings without asking and how to turn it off. The limits of each agent, Codex and Grok included, are in the /docs/terminals table the post links to, because the user took them out of the post. Links to /docs/terminals and the changelog. Done when the user has approved the text, and the post, its social card and the RSS entry all render"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d7dae381
kind: update
occurred_at: 2026-12-30T11:01:28.997Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: in_progress
    to: done
  - field: checklist.ck_8d16636c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Closed on the user's word, with PR #265 approved. The post's title and opening line follow the user's last review comments. 3.3 is left unticked because it can only run on longclaw.io after the merge deploys; a failure there gets its own ticket.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e51b8283
kind: update
occurred_at: 2026-12-30T11:54:23.154Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_408fa934.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

3.3 passed on longclaw.io on 2026-12-30, after PR #265 deployed. The landing page, /docs/terminals and the blog post load in light and dark at 390px and 1280px with no script errors and nothing wider than the screen. Their canonical tags, sitemap entries and social cards are right, the post is in /blog/rss.xml, and all 23 internal links resolve. The unpublished /roadmap has a Next column again: LC-293w and LC-237k.
<!-- /longclaw:event -->
