---
format: longclaw.ticket/v1
id: 3a3a8e36-38a8-4dd7-a9b4-804bd3214b09
key: LC-323h
title: Show agent usage and rate-limit information (Claude, Codex, agy)
status: todo
priority: none
labels:
  - frontend
  - platform
  - product
type: feature
created_at: 2026-12-25T09:23:51.507Z
updated_at: 2026-12-25T09:23:51.507Z
---

## The idea

Show live agent usage and rate-limit information inside LongClaw — covering providers such as **Claude**, **Codex**, and **agy** — including **session limits**, **weekly limits**, reset windows, and current consumption.

## Why

People running multiple coding agents inside LongClaw terminals regularly hit session or weekly quotas mid-task. Seeing remaining usage and reset times directly in the app helps decide which agent to use next and avoids unexpected interruptions.

## Scope

- Support querying/displaying usage metrics for multiple agent providers (Claude, Codex, agy, with an extensible provider model).
- Show session limits, weekly limits, percentage/amount used, and reset timestamps when available from the provider.
- Graceful unavailable/unsupported state when a provider does not expose usage data or the user is not signed in.

## Open questions

- **Data sources:** what local CLI commands, local files, or official APIs expose usage limits for Claude, Codex, and agy without scraping or fragile workarounds?
- **Local-only / network policy (ADR 0014):** if any provider requires network polling, how should it be opt-in and accounted for in `audit:network`?
- **Placement:** should usage live in the sidebar/status area, a dedicated popover from the top bar, or inside the Terminals view?
- **Refresh cadence:** manual refresh button, on-demand when opening the popover, or periodic polling with caching?
- **Privacy & credentials:** never store or log API keys/tokens; reuse existing provider CLI auth where available.

## Related tickets

- LC-291a — terminals and agent integration.
- LC-313a — terminal status indicators and notifications.

## Activity

<!-- longclaw:event
id: evt_7bf32d21
kind: create
occurred_at: 2026-12-25T09:23:51.507Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
