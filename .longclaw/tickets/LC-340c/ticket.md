---
format: longclaw.ticket/v1
id: 43957f40-5cba-40ef-bc62-d833b4a1b6eb
key: LC-340c
title: A test host killed while its shell starts can leave a shell that never ends and uses a full core
status: todo
priority: none
labels:
  - needs-triage
  - platform
type: bug
created_at: 2026-12-31T10:29:22.389Z
updated_at: 2026-12-31T10:50:12.994Z
---

When a terminal host dies while its shell is starting, the shell can be left behind for good, and some of these use a full core each. **It was seen only with shells running under Rosetta, which is how the tests run from an agent's shell on this Mac. It was not seen with native shells, which is what a person has unless their login shell is an Intel-only program.**

## What was seen

- 2026-12-31, during loaded runs of the `socket` suite for LC-338e: six shells were left with parent 1, two of them each using a full core for as long as they ran. The review of PR #272 left one more, idle, after its own loaded runs.
- The stacks of five of them show `Code Type: X86-64 (translated)`. The two busy ones are inside `fork`, and the three idle ones are inside `getpwuid`, before the shell has read anything. All five are stuck in Rosetta's own code.

## Is it the harness or the app?

Hosts were started and killed 0 to 117 ms after they started a shell, 24 at a time, 960 times for each case:

| Shell | Left running under Rosetta | Left running natively |
|---|---|---|
| `/bin/sh` | 15 of 960 | 0 of 960 |
| `/bin/zsh` | 10 of 960 | 0 of 960 |

One of the 24 copies of the `/bin/zsh` run under Rosetta failed before it could count, so that row is out of 920 to 960.

Killed one at a time on an idle machine, none was left in 320 tries, under Rosetta too.

So it is the harness on this Mac. The app is built for Apple silicon only, and launchd starts its host, so a person's shells are native too, with one exception. The host starts the account's login shell (`terminal-host/src/pty.rs:40`), and one that is an Intel-only program runs under Rosetta. That was read in the code and not tried. Such a person could be left with a shell like these, but only if the host also dies while the shell is starting. For everyone else, a host that crashes should not leave one, as far as these runs show. The test host itself is arm64, but it is started from an x86_64 shell, and macOS then prefers the x86_64 half of `/bin/sh`.

## Why it matters

Each leftover uses a core until somebody stops it, which slows every later run on the machine and can make other timing tests fail.

## Done when

- The host's tests and probes start native shells whatever shell they are run from, for example by running the test binaries through `arch -arm64`, or a leftover shell is found and stopped at the end of a run.
- The table's loaded run leaves nothing behind when it is started from an x86_64 shell.

## Activity

<!-- longclaw:event
id: evt_18ff3638
kind: create
occurred_at: 2026-12-31T10:29:22.389Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ae5b97d9
kind: update
occurred_at: 2026-12-31T10:35:18.072Z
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
id: evt_94e106d3
kind: update
occurred_at: 2026-12-31T10:50:12.994Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
