---
format: longclaw.ticket/v1
id: 77e5e99a-bab3-4b25-b990-0ff4bc01a4ce
key: LC-216
title: Explore daily app opens
status: done
priority: urgent
created_at: 2026-08-11T14:58:17.500Z
updated_at: 2026-12-24T12:46:02.016Z
---

We need to know how many users are using app on weekly/monthly basis.

Figure out if there’ a way without doing telemetry.


## Checklist

- [x] Stats branch + daily job: a scheduled GitHub Action reads every release's asset download counts (latest.json, .app.tar.gz, .dmg) and appends one dated row per release to stats/github.csv on an orphan 'stats' branch (built-in token, no new secret, nothing committed to main) <!-- longclaw:item=ck_a94440ef -->
- [x] Unlisted longclaw.io/stats dashboard reading stats/github.csv from the stats branch at runtime: App opens (daily delta of latest.json checks) and Updates actually taken (daily delta of .app.tar.gz downloads), with release markers. Out of both navs and the sitemap, noindex, no Umami, not in robots.txt <!-- longclaw:item=ck_753b39fa -->
- [x] Dashboard controls and look: date-range picker with presets (7d / 30d / 90d / all), per-version breakdown, summary stat tiles; styled with LongClaw's theme tokens so it reads as a LongClaw dashboard <!-- longclaw:item=ck_8ac4fcd1 -->
## Activity

<!-- longclaw:event
id: evt_c825e28f
kind: create
occurred_at: 2026-08-11T14:58:17.500Z
actor:
  type: human
  id: local
-->
### You created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_22e01377
kind: update
occurred_at: 2026-09-09T02:20:21.982Z
actor:
  type: human
  id: local
changes:
  - field: labels
    from: release
    to: ""
-->
### You updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f3ea7bfe
kind: update
occurred_at: 2026-12-24T11:17:59.979Z
actor:
  type: human
  id: local
changes:
  - field: title
    from: Implement / Integrate analytics / tracking on App Open
    to: Explore daily app opens
-->
### You updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5c16140e
kind: update
occurred_at: 2026-12-24T11:18:32.925Z
actor:
  type: human
  id: local
changes:
  - field: description
-->
### You updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_bb13d241
kind: update
occurred_at: 2026-12-24T11:18:35.386Z
actor:
  type: human
  id: local
changes:
  - field: status
    from: todo
    to: in_progress
-->
### You updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_943649c5
kind: update
occurred_at: 2026-12-24T11:38:50.576Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a94440ef.added
    to: "Stats branch + daily job: a scheduled GitHub Action reads every release's asset download counts (latest.json, .app.tar.gz, .dmg) and appends one dated row per release to stats/github.csv on an orphan 'stats' branch (built-in token, no new secret, nothing committed to main)"
  - field: checklist.ck_753b39fa.added
    to: "Private Claude artifact dashboard reading stats/github.csv from GitHub: App opens (daily delta of latest.json checks) and Updates actually taken (daily delta of .app.tar.gz downloads), with release markers"
  - field: checklist.ck_8ac4fcd1.added
    to: "Dashboard controls and look: date-range picker with presets (7d / 30d / 90d / all), per-version breakdown, summary stat tiles; styled with LongClaw's theme tokens so it reads as a LongClaw dashboard"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d70f5f66
kind: update
occurred_at: 2026-12-24T11:40:24.493Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a94440ef.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_aab9db03
kind: comment
occurred_at: 2026-12-24T11:46:21.856Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Dashboard (private Claude artifact): https://claude.ai/artifact/4TuBbywCXRYqs3kVir7S2o — reads a copy of stats/github.csv attached to the dashboard, since an artifact page cannot fetch from GitHub. The copy has to be re-uploaded to pick up new snapshots; steps 2–3 stay open until that refresh is settled.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f28263df
kind: update
occurred_at: 2026-12-24T11:56:26.357Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_753b39fa.text
    from: "Private Claude artifact dashboard reading stats/github.csv from GitHub: App opens (daily delta of latest.json checks) and Updates actually taken (daily delta of .app.tar.gz downloads), with release markers"
    to: "Unlisted longclaw.io/stats dashboard reading stats/github.csv from the stats branch at runtime: App opens (daily delta of latest.json checks) and Updates actually taken (daily delta of .app.tar.gz downloads), with release markers. Out of both navs and the sitemap, noindex, no Umami, not in robots.txt"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5ac6d555
kind: update
occurred_at: 2026-12-24T11:56:26.380Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_753b39fa.checked
    from: "false"
    to: "true"
  - field: checklist.ck_8ac4fcd1.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Moved the dashboard to longclaw.io/stats, which reads the stats branch directly; a Claude artifact page cannot fetch from GitHub. The private artifact (https://claude.ai/artifact/4TuBbywCXRYqs3kVir7S2o) is superseded.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_91b3b454
kind: update
occurred_at: 2026-12-24T12:46:02.016Z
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
<!-- /longclaw:event -->
