---
format: longclaw.ticket/v1
id: 8dd9031d-36fb-474f-9931-e560676f2ac0
key: LC-314x
title: Add assignee support to tickets
status: todo
priority: none
labels:
  - domain
  - format
  - frontend
type: feature
created_at: 2026-12-25T08:57:23.669Z
updated_at: 2026-12-25T08:57:23.669Z
---

## The idea

Add **assignee** support to tickets so a person can assign a ticket from the ticket panel, create flows, and board/list views, and filter or inspect who owns the work.

## Why

As projects involve multiple contributors or structured ownership, being able to record who is accountable for a ticket makes planning, filtering, and handoffs clear.

## Open questions

- LongClaw's domain glossary currently says assignees exist only in team mode (human-only, never an agent), and local projects have no assignees — LC-19 previously removed assignee from the v0 specs. Should this change re-introduce assignees for local projects too using the `people` map in project metadata?
- Should only registered humans in project metadata be valid assignees (preserving the existing editing contract), or should agents ever be assignable?
- What is the CLI and file format change required if assignee becomes a standard ticket property again?
- How should avatars/initials appear on board cards, list rows, the ticket panel, and filter menus?
- Should assignee be enabled/disabled per project in project settings (like `type`, `due`, and `estimate`)?

## Blocked by

None, can start immediately. Needs a domain/spec decision first because it revisits the v0 local-only rule recorded in LC-19 and the domain glossary.

## Related tickets

- LC-19 — previously removed assignee from the prototype specs and data requirements for v0.

## Activity

<!-- longclaw:event
id: evt_d68ba110
kind: create
occurred_at: 2026-12-25T08:57:23.669Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
