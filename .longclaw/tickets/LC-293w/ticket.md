---
format: longclaw.ticket/v1
id: 5a2fdfca-b176-4382-a700-27fe8d4d4e54
key: LC-293w
title: macOS notifications and a Dock badge when an agent needs you
status: todo
priority: none
labels:
  - product
  - platform
  - post-mvp
created_at: 2026-12-02T14:15:30.021Z
updated_at: 2026-12-02T14:15:30.021Z
---

LC-291a shows when an agent in a terminal needs you: an accent dot on the terminal's row, and a count on the project's rail tile. That only helps while LongClaw is in front. Add macOS notifications (_Claude Code needs your input in LongClaw · LC-291a_) and a Dock badge with the total count, so a waiting agent is noticed from another app.

Decide in the spec:

- asking for notification permission, and when to ask;
- a settings toggle per kind;
- not notifying for the terminal that is already focused;
- what clicking a notification opens (the project and the terminal);
- the copy deck.

Depends on LC-291a's agent statuses (slice 3.8) and hooks (slice 6).

## Activity

<!-- longclaw:event
id: evt_e8fed9b2
kind: create
occurred_at: 2026-12-02T14:15:30.021Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->

### Claude Code created this ticket

<!-- /longclaw:event -->
