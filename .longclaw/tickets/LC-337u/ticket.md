---
format: longclaw.ticket/v1
id: 76034d32-0c6a-4d69-92a3-2a46f2d89b20
key: LC-337u
title: "Make proj-ship-step faster: less waiting on CI, reviews that start at once, fewer polish rounds"
status: todo
priority: none
type: chore
created_at: 2026-12-31T05:39:53.093Z
updated_at: 2026-12-31T07:20:29.798Z
---

## The idea

Cut the waiting out of `proj-ship-step`. Three changes to the skill's instructions could together save roughly 8 to 10 hours on a run the size of the one measured below, without merging anything unreviewed.

1. **Do not wait for a second CI run on a ticket-only commit.** The skill already lets a push that only records deferred findings skip a new review, but the exit gate still wants CI green on that new head. Accept the approved commit's green CI instead, once the coordinator's existing check shows that only the ticket changed. Saves about 4 h.
2. **The builder returns as soon as it has pushed and posted its report.** Today it goes on polling CI, so the coordinator often notices the push only at the next 10-minute check-in. The coordinator should start the review at once and watch CI itself, alongside the review. Saves 2 to 3 h.
3. **Defer smaller findings from round 3, not round 4.** Optional, Consider and Nit findings are fixed in rounds 1 and 2 only. That is about one round less per step, 30 to 40 minutes each. The cost is more follow-ups on the ticket.

Critical and Required findings are never deferred, and any push that changes more than the ticket still needs a new review and its own green CI.

## Why

These are the numbers from the LC-319p run, steps 1.2c to 1.4f so far. The work took about 29 hours, not counting 7.5 hours lost overnight to a usage limit. The split was sorted from the agents' own log lines, so it is approximate, and the savings are estimates from it.

| Activity                              | Time   | Share |
| ------------------------------------- | ------ | ----- |
| Waiting on CI, nothing else running   | 12.3 h | 42%   |
| Reviews                               | 7.2 h  | 25%   |
| Local checks (verify, builds, probes) | 6.3 h  | 22%   |
| Writing code and fixes                | 3.2 h  | 11%   |

Step 1.4e's CI time includes its Windows trials.

- **Last review to merge:** 4.7 h over 8 steps. Six of them spent about 40 minutes each here, mostly on a full CI run for a commit that only added deferred findings to the ticket.
- **Push to review start:** 4.0 h over 33 rounds.

## Decisions

**Branch protection needs no change.** The ruleset on `main` only stops deletion and force-pushes, and `longshell` has no rules, so neither requires a green check on the newest commit. If a check is made required later, change 1 has to be revisited.

**When CI fails while a review is running, let the review finish**, then send the builder the CI failure and the findings together, for one round of fixes and one new review. Two exceptions:

- **The job failed for an infrastructure reason**, such as no runner being available: do not involve the builder. Use the local gate's result, as the exit gate already allows.
- **The failure shows that the approach itself must change:** stop the review, because it is checking code that will be replaced, and send the failure to the builder at once.

## Not in this ticket

The run also pointed at CI itself. That work has its own tickets:

- LC-338m: keep macOS CI running when GitHub is short of ARM Mac runners.
- LC-339y: cancel superseded runs, and skip app jobs for docs-only and ticket-only pull requests.
- LC-340h: speed up the Linux demo app job.
- LC-338e, filed on the `longshell` branch: the terminal-host tests that fail now and then, and failed the gate three times in two days.

## Checklist

- [ ] Exit gate: after a push that only records deferred findings, accept the approved commit's green CI <!-- longclaw:item=ck_a3f0b124 -->
- [ ] Builder returns right after pushing and posting its report; the coordinator starts the review at once and watches CI <!-- longclaw:item=ck_58252ef6 -->
- [ ] Smaller findings: fix in rounds 1 and 2, defer from round 3, and update every place that states the old limit, including the skill's description <!-- longclaw:item=ck_28ee3d78 -->
- [ ] Check that proj-review-pr, proj-address-pr-review and the workflow guide still agree with the changed skill <!-- longclaw:item=ck_19d3b746 -->
- [ ] CI fails mid-review: let the review finish and send both together, with the two exceptions under Decisions <!-- longclaw:item=ck_f6013e37 -->

## Activity

<!-- longclaw:event
id: evt_f539a56c
kind: create
occurred_at: 2026-12-31T05:39:53.093Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_794b3f47
kind: comment
occurred_at: 2026-12-31T05:50:06.181Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

Branch protection is not a blocker today. The ruleset on main only stops deletion and force-pushes, and longshell has no rules, so neither requires a green check on the newest commit. The CI work left out of this ticket is now filed as LC-338m (macOS runners), LC-339y (cancel and skip runs) and LC-340h (Linux demo job).
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_624d3b36
kind: update
occurred_at: 2026-12-31T07:19:30.232Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_f6013e37.added
    to: "CI fails mid-review: let the review finish and send both together, with the two exceptions under Decisions"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_59ae7d61
kind: update
occurred_at: 2026-12-31T07:20:29.798Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
