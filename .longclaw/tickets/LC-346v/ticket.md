---
format: longclaw.ticket/v1
id: 2fb545f7-2365-4640-a46b-87293889fe6b
key: LC-346v
title: "A skill that turns a spec into a tested checklist plan: proj-build-plan"
status: in_review
priority: none
labels:
  - platform
type: feature
created_at: 2027-01-01T23:54:01.999Z
updated_at: 2027-01-02T00:09:01.092Z
---

Turning a spec into the numbered checklist that `proj-ship-step` ships is the one stage of the dev workflow with no skill, so each plan depends on who writes it. Add `proj-build-plan`: it reads a ticket's spec, drafts one row per pull request, and writes the rows into the ticket's checklist. Before writing, it tests the plan against the spec and the code with a fresh reader, corrects it, and tests again until a whole pass finds nothing.

## Activity

<!-- longclaw:event
id: evt_97187e1b
kind: create
occurred_at: 2027-01-01T23:54:01.999Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_00d6a8f9
kind: update
occurred_at: 2027-01-02T00:09:01.092Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_review
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
