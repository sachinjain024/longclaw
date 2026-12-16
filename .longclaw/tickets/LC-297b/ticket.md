---
format: longclaw.ticket/v1
id: 1cccd88c-5d3a-4076-bd3d-01346b35eac5
key: LC-297b
title: Self-contained agent skills and a written dev workflow
status: in_progress
priority: none
type: chore
created_at: 2026-12-16T03:31:36.262Z
updated_at: 2026-12-16T05:15:55.774Z
---

Shipping a ticket with agents leaned on skills that lived only in one contributor's ~/.claude (sj-ship-step, sj-review-pr, sj-address-pr-review, security-audit), so the loop could not be run from a fresh checkout, and the route from a rough idea to a merged PR (triage, grilling, spec, UX prototype, checklist plan, implementation, review) was written down nowhere. This ticket makes the repo self-contained: first-party proj- skills for the step-by-step ship loop and the PR review loop, security-audit vendored and tracked in skills-lock.json, the prototype skill renamed to the proj- prefix, proj-file-bugs (which files LongClaw tickets with their evidence attached, replacing the vendored qa and its GitHub issues), proj-regression for the agent's own QA pass, every skill visible to Claude Code, Codex, Grok and Antigravity, and one workflow guide naming the command and skill for each stage. The work is in PR #141.

## Checklist

- [x] Add proj-ship-step: one PR per step, builder and reviewer subagents, heartbeat check-ins; document it in CONTRIBUTING <!-- longclaw:item=ck_0f5996fd -->
- [x] Add proj-review-pr and proj-address-pr-review, with proj- comment markers <!-- longclaw:item=ck_5f1a581b -->
- [x] Vendor security-audit from cloudflare/security-audit-skill into .agents/skills, tracked in skills-lock.json <!-- longclaw:item=ck_c59579f3 -->
- [x] proj-review-pr reviews with the repo's code-review skill and security-audit's diff review mode <!-- longclaw:item=ck_2f079d7f -->
- [x] proj-address-pr-review checks its fixes with the code-review skill before pushing <!-- longclaw:item=ck_19d11201 -->
- [x] Rename lc-build-prototype to proj-build-prototype and re-point every reference <!-- longclaw:item=ck_7d7a169f -->
- [x] Add proj-file-bugs (first written as proj-qa), which files LongClaw tickets through the CLI instead of GitHub issues <!-- longclaw:item=ck_7caa5cfa -->
- [x] Write the dev workflow guide (idea to merged PR) and link it from AGENTS.md and CONTRIBUTING.md <!-- longclaw:item=ck_0f2a4201 -->
- [x] Add proj-regression: run the gate, probes, a11y:audit and matrix (full: self-tests, perf, bundle probes), rerun failures once, file regressions as tickets <!-- longclaw:item=ck_a9a4c47f -->
- [x] Remove the vendored qa skill (it filed GitHub issues); proj-file-bugs collects steps from a known state, the environment, and screenshots, recordings and logs as ticket attachments <!-- longclaw:item=ck_1a1656d7 -->
- [x] Make every skill visible to Grok (.grok/skills links) as well as Codex, Antigravity and Gemini CLI (.agents/skills); tool-neutral agent ids and invocation rules; proj-ship-step says what to do without subagents <!-- longclaw:item=ck_2a694971 -->
- [x] Move these commits off the LC-291a 3.8 branch into their own PR <!-- longclaw:item=ck_ee066b1b -->
- [x] Address the first review of #141: merge only on the reviewer's own comment from the maintainer's account, review skills from the base branch, explicit threat model path, proj-regression's self-test semantics, CONTRIBUTING, and a skill-links guard in npm run check <!-- longclaw:item=ck_ca901b40 -->
- [ ] Owners write docs/THREAT-MODEL.md (security-audit's threat model draft mode can start it); until then security reviews run with no threat model and state the attacker they assume <!-- longclaw:item=ck_2de74e06 -->

## Activity

<!-- longclaw:event
id: evt_6158ab54
kind: create
occurred_at: 2026-12-16T03:31:36.262Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_74a0e3c5
kind: update
occurred_at: 2026-12-16T03:31:48.193Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0f5996fd.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_91c06947
kind: update
occurred_at: 2026-12-16T03:31:48.217Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_5f1a581b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f4b0a528
kind: update
occurred_at: 2026-12-16T03:31:48.239Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c59579f3.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f70afdea
kind: update
occurred_at: 2026-12-16T03:31:48.257Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2f079d7f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_dc65e8f0
kind: update
occurred_at: 2026-12-16T03:31:48.277Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_19d11201.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_54281674
kind: update
occurred_at: 2026-12-16T03:32:52.452Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7d7a169f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3e21c6ab
kind: update
occurred_at: 2026-12-16T03:34:45.813Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7caa5cfa.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8a3dc21b
kind: update
occurred_at: 2026-12-16T03:34:45.843Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_0f2a4201.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_95456cb5
kind: update
occurred_at: 2026-12-16T04:43:15.926Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7caa5cfa.text
    from: Add proj-qa, which files LongClaw tickets through the CLI instead of GitHub issues
    to: Add proj-file-bugs (first written as proj-qa), which files LongClaw tickets through the CLI instead of GitHub issues
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c5eec9b1
kind: update
occurred_at: 2026-12-16T04:43:15.961Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a9a4c47f.added
    to: "Add proj-regression: run the gate, probes, a11y:audit and matrix (full: self-tests, perf, bundle probes), rerun failures once, file regressions as tickets"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_41c9d6c0
kind: update
occurred_at: 2026-12-16T04:43:20.262Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a9a4c47f.moved
    from: "10"
    to: "9"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_aa48b78b
kind: update
occurred_at: 2026-12-16T04:43:20.286Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a9a4c47f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_303029fb
kind: update
occurred_at: 2026-12-16T04:43:30.849Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ee066b1b.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_214746df
kind: update
occurred_at: 2026-12-16T05:04:22.830Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1a1656d7.added
    to: Remove the vendored qa skill (it filed GitHub issues); proj-file-bugs collects steps from a known state, the environment, and screenshots, recordings and logs as ticket attachments
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_230987ee
kind: update
occurred_at: 2026-12-16T05:04:22.853Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2a694971.added
    to: Make every skill visible to Grok (.grok/skills links) as well as Codex, Antigravity and Gemini CLI (.agents/skills); tool-neutral agent ids and invocation rules; proj-ship-step says what to do without subagents
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_37142869
kind: update
occurred_at: 2026-12-16T05:04:22.898Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1a1656d7.moved
    from: "11"
    to: "10"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6afac8f4
kind: update
occurred_at: 2026-12-16T05:04:22.920Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2a694971.moved
    from: "12"
    to: "11"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0489f789
kind: update
occurred_at: 2026-12-16T05:04:22.941Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_1a1656d7.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4e306365
kind: update
occurred_at: 2026-12-16T05:04:22.962Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2a694971.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a9aa9a43
kind: update
occurred_at: 2026-12-16T05:15:55.680Z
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
id: evt_1e522aa7
kind: update
occurred_at: 2026-12-16T05:15:55.709Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ca901b40.added
    to: "Address the first review of #141: merge only on the reviewer's own comment from the maintainer's account, review skills from the base branch, explicit threat model path, proj-regression's self-test semantics, CONTRIBUTING, and a skill-links guard in npm run check"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b12037ed
kind: update
occurred_at: 2026-12-16T05:15:55.735Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_2de74e06.added
    to: Owners write docs/THREAT-MODEL.md (security-audit's threat model draft mode can start it); until then security reviews run with no threat model and state the attacker they assume
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6b6ddc09
kind: update
occurred_at: 2026-12-16T05:15:55.774Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ca901b40.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
