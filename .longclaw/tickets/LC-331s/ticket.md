---
format: longclaw.ticket/v1
id: 70bddd8f-2ce3-4040-ba5b-cf9d33347f46
key: LC-331s
title: Follow-ups from the 0.5.0 release
status: todo
priority: none
labels:
  - product
type: chore
created_at: 2026-12-26T17:22:53.071Z
updated_at: 2026-12-26T17:22:53.071Z
---

What was left when LC-330w closed. 0.5.0 is published, so none of this blocks it. The blog post, landing page and terminals docs page are LC-303m. The startup measurement is LC-298t.

## Checklist

- [ ] Update an installed 0.4.0 to 0.5.0 with Restart to update, and check the app opens with its projects and settings kept (LC-330w 11) <!-- longclaw:item=ck_c1643955 -->
- [ ] Move probe:terminal's baseline host to the v0.5.0 tag (perf/terminal-probe.mjs, BASELINE) and run it (LC-330w 13) <!-- longclaw:item=ck_90c1b3a9 -->
- [ ] Run perf:board, perf:list and perf:terminal on mains power with Low Power Mode off; 0.5.0 shipped with no verdict from them <!-- longclaw:item=ck_27dff0cd -->
- [ ] Run audit:network on a build with terminals; it was skipped for 0.5.0 (LC-330w 6) <!-- longclaw:item=ck_d92b88cd -->
- [ ] Update the dependencies GitHub's alerts name, rustls and cookie first, since the app ships them; then Vite, cross-spawn and the website's packages <!-- longclaw:item=ck_53bab98a -->

## Activity

<!-- longclaw:event
id: evt_6d924676
kind: create
occurred_at: 2026-12-26T17:22:53.071Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
