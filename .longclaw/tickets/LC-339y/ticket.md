---
format: longclaw.ticket/v1
id: b890daf8-7140-4bef-984f-c92006a50b03
key: LC-339y
title: Cancel superseded CI runs and skip app jobs for docs-only, ticket-only and website-only pull requests
status: in_progress
priority: none
labels:
  - platform
  - ready-for-agent
type: chore
created_at: 2026-12-31T05:50:06.008Z
updated_at: 2027-01-02T07:26:35.671Z
---

CI spends runners on results nobody needs. A new push to a pull request leaves the run for the older commit going, and a pull request that changes only documents, tickets, skills or the website still runs the desktop gate, the app build, the theme matrix and the demo app. macOS runners are the scarce part: at most 5 run at once, and each run uses 2. Cancel the replaced runs, never on `main`, and run only this workflow's portable checks for those. The website keeps its own workflow. This sentence is a throwaway edit for a live run. The spec is the reference below.


## Checklist

- [x] 1.1 CI: a new push to a pull request cancels its older run, and each run on main is a group of its own; proj-ship-step says a run cancelled by a newer push is not an infrastructure failure. Done when the PR states the group a main run gets and why no other run shares it, and links a first run whose app jobs started and were cancelled by a second push, and the second run finished (spec: Cancelling replaced runs; Instructions that change; Testing Decisions, run 4) <!-- longclaw:item=ck_504506c9 -->
- [x] 1.2 CI: a pull request that changes only prose, tickets, skills or the website skips the app jobs, decided by one script in .github/scripts; anything else, any doubt or a failed first job runs them all. Every document under Instructions that change is updated, proj-ship-step included, and CONTRIBUTING says a check that reads prose goes in check:portable. Done when the script's cases run in check:portable, and the PR, in its description or a comment, gives the delay the first job adds and links live runs 1 to 4, 6 and 7, with any run that a later change to the script or workflow affects made again (spec: Deciding what a pull request needs; Which paths skip the app jobs; Keeping the rule true; Instructions that change; Testing Decisions) <!-- longclaw:item=ck_56bf3b51 -->
- [ ] 1.3 After merge, not a PR of its own: two ordinary merges to main, 1.2's own or later, whose CI runs overlapped (jobs of the second started before the first had finished) and both ran to the end, pass or fail, neither cancelled; link both in a ticket comment and tick this in the same change (spec: Testing Decisions, run 5) <!-- longclaw:item=ck_cbce8dd7 -->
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

<!-- longclaw:event
id: evt_92d14418
kind: update
occurred_at: 2027-01-02T00:08:38.525Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_504506c9.added
    to: "1.1 CI: a new push to a pull request cancels its older run, and each run on main is a group of its own; proj-ship-step says a run cancelled by a newer push is not an infrastructure failure. Done when the PR states the group a main run gets and why no other run shares it, and links a first run whose app jobs started and were cancelled by a second push, and the second run finished (spec: Cancelling replaced runs; Instructions that change; Testing Decisions, run 4)"
  - field: checklist.ck_56bf3b51.added
    to: "1.2 CI: a pull request that changes only prose, tickets, skills or the website skips the app jobs, decided by one script in .github/scripts; anything else, any doubt or a failed first job runs them all. Every document under Instructions that change is updated, proj-ship-step included, and CONTRIBUTING says a check that reads prose goes in check:portable. Done when the script's cases run in check:portable, and the PR, in its description or a comment, gives the delay the first job adds and links live runs 1 to 4, 6 and 7, with any run that a later change to the script or workflow affects made again (spec: Deciding what a pull request needs; Which paths skip the app jobs; Keeping the rule true; Instructions that change; Testing Decisions)"
  - field: checklist.ck_cbce8dd7.added
    to: "1.3 After merge, not a PR of its own: two ordinary merges to main, 1.2's own or later, whose CI runs overlapped (jobs of the second started before the first had finished) and both ran to the end, pass or fail, neither cancelled; link both in a ticket comment and tick this in the same change (spec: Testing Decisions, run 5)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ea282e67
kind: update
occurred_at: 2027-01-02T06:08:05.720Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2b2bcefa
kind: update
occurred_at: 2027-01-02T06:29:39.186Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_504506c9.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4cfce8e6
kind: update
occurred_at: 2027-01-02T07:26:35.671Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_56bf3b51.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
