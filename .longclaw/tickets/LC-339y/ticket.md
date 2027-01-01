---
format: longclaw.ticket/v1
id: b890daf8-7140-4bef-984f-c92006a50b03
key: LC-339y
title: Cancel superseded CI runs and skip app jobs for docs-only, ticket-only and website-only pull requests
status: todo
priority: none
labels:
  - platform
  - ready-for-agent
type: chore
created_at: 2026-12-31T05:50:06.008Z
updated_at: 2027-01-01T23:37:20.804Z
---

CI spends runners on results nobody needs. A new push to a pull request leaves the run for the older commit going, and a pull request that changes only documents, tickets, skills or the website still runs the desktop gate, the app build, the theme matrix and the demo app. macOS runners are the scarce part: at most 5 run at once, and each run uses 2. Cancel the replaced runs, never on `main`, and run only this workflow's portable checks for those. The website keeps its own workflow. The spec is the reference below.

## Ticket References

<!-- longclaw:reference
id: ref_249a142c
path: docs/specs/LC-339y-skip-ci-that-tells-us-nothing.md
added_at: 2027-01-01T23:33:45.544Z
added_by:
  type: agent
  id: claude-code
  name: Claude Code
-->
[LC-339y-skip-ci-that-tells-us-nothing.md](../../../docs/specs/LC-339y-skip-ci-that-tells-us-nothing.md)
<!-- /longclaw:reference -->

## Activity

<!-- longclaw:event
id: evt_014114ae
kind: create
occurred_at: 2026-12-31T05:50:06.008Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ecfd4db9
kind: update
occurred_at: 2027-01-01T23:33:45.523Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: platform
    to: platform, ready-for-agent
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c79b0632
kind: update
occurred_at: 2027-01-01T23:33:45.544Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: references.ref_249a142c.added
    to: LC-339y-skip-ci-that-tells-us-nothing.md
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_81cdc011
kind: update
occurred_at: 2027-01-01T23:37:20.804Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: title
    from: Cancel superseded CI runs and skip app jobs for docs-only and ticket-only pull requests
    to: Cancel superseded CI runs and skip app jobs for docs-only, ticket-only and website-only pull requests
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
