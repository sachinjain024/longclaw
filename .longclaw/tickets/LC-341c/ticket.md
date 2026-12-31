---
format: longclaw.ticket/v1
id: c8135b32-014f-49a2-b6f8-498112018510
key: LC-341c
title: Run the desktop gate on CircleCI when GitHub has no macOS runner
status: todo
priority: none
labels:
  - platform
type: chore
created_at: 2026-12-31T10:34:24.656Z
updated_at: 2026-12-31T10:34:24.656Z
---

## The idea

When GitHub has no macOS runner for the desktop gate, run the gate on CircleCI's free plan instead, and show its result on the same pull request.

## Why

GitHub cancels a macOS job that gets no runner after about 15 minutes. In the 60 CI runs of 29 to 31 December 2026, that happened to the desktop gate about 30 times.

## How it could work

1. A small Linux job on GitHub watches the desktop gate. If the gate is cancelled for want of a runner, or is still waiting after a set time, the job asks CircleCI through its API to run the gate.
2. The request names the exact commit. CircleCI's API builds the newest commit on a branch, so the CircleCI job must check out the named commit itself and fail if it cannot.
3. CircleCI's result is posted on that commit as its own check.
4. `proj-ship-step` accepts a green CircleCI gate in place of a GitHub gate that got no runner. A GitHub gate that ran and failed is never replaced.

## Limits

- **Credits are few.** The free plan gives 30,000 credits a month, and macOS costs 200 a minute, so 150 minutes. At the gate's present 16 minutes that is about 9 runs a month, though CircleCI's Macs may be faster. The runs above would have used that up in under a day.
- So CircleCI must run only when asked, never on every push, and only for the desktop gate. When the credits run out, the fallback is the local gate, as today.
- **Pull requests from forks do not get this.** GitHub does not give them the CircleCI token, which also stops a stranger from spending the credits. Never turn on passing secrets to forked builds.

## Needs a person first

- Create the CircleCI account on the free plan and give it access to this repository only.
- Create a CircleCI API token and store it as a GitHub Actions secret.

## Open questions

- Should it run for every gate that gets no runner, or only for a commit that review has approved? The second makes the credits last much longer.
- Can automatic builds on push be turned off for the project? The documentation read so far does not say.
- Do runs started through the API post their result on the commit without extra work?

## Related

LC-338m makes the gate shorter and needs fewer Macs, so each credit goes further. This ticket does not have to wait for it. GitLab's open source programme is a later option.

## Checklist

- [ ] Human: create the CircleCI account on the free plan, limited to this repository, and store its API token as a GitHub Actions secret <!-- longclaw:item=ck_5e7fbeff -->
- [ ] Add a CircleCI job that runs the desktop gate on a named commit, and only when asked <!-- longclaw:item=ck_640249a1 -->
- [ ] Start it from GitHub when the desktop gate gets no runner, and show the result on the pull request <!-- longclaw:item=ck_b66b5acf -->
- [ ] Let proj-ship-step accept a green CircleCI gate when GitHub had no runner <!-- longclaw:item=ck_91fefba7 -->

## Activity

<!-- longclaw:event
id: evt_2be1fd16
kind: create
occurred_at: 2026-12-31T10:34:24.656Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
