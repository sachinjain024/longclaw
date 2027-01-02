---
format: longclaw.ticket/v1
id: 84b91596-1e6f-4e57-9c5e-5d58fdf75f90
key: LC-346q
title: "A terminal-host test fails now and then: a_newer_host_is_not_asked_for_its_terminals sets a timeout after the other side has hung up"
status: todo
priority: none
labels:
  - platform
type: bug
created_at: 2027-01-02T00:16:34.779Z
updated_at: 2027-01-02T00:16:34.779Z
---

## What happened

`a_newer_host_is_not_asked_for_its_terminals`, a terminal-host unit test, failed once in the local gate and stopped `npm run verify:mac`:

```
thread '<unnamed>' panicked at terminal-host/src/handoff.rs:353:53:
called `Result::unwrap()` on an `Err` value: Os { code: 22, kind: InvalidInput, message: "Invalid argument" }
test result: FAILED. 117 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.63s
```

## What I expected

The test passes every time, and fails only if an older build asks a newer host for its terminals.

## Steps to reproduce

1. Start from a clean checkout of `main` as of 2027-01-02.
2. Run `npm run verify:mac`. The failing run had `npm run check:portable` going at the same time.
3. Now and then the test fails as above.

**How often:** once. The same test binary then passed 12 times out of 12 on a quieter machine, and a second `verify:mac` passed.

## Environment

Local gate on macOS (Darwin 24.3.0). The branch changed only a spec and a ticket. Not checked against past CI logs.

## Likely cause

The fault looks to be in the test, not the terminal host. The test plays the newer host: it answers `hello`, then sets a read timeout on the connection. The older side hangs up as soon as it reads that answer, which is what the test wants. If it hangs up first, macOS refuses to set a timeout on a closed connection with "Invalid argument", and the test's `unwrap` panics. This comes from reading the code; the order has not been forced yet.

## Done when

- The failure is shown by making the older side hang up first, for example with a short wait before the timeout is set.
- The test passes in that order too, for example by setting the timeout before answering `hello`.
- It still fails if the older side asks for the handoff.
- Repeated runs under load pass.

## Evidence

No screenshot or recording: the log is above.

## Activity

<!-- longclaw:event
id: evt_728d2c8a
kind: create
occurred_at: 2027-01-02T00:16:34.779Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
