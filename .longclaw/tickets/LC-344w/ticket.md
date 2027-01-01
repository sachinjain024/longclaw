---
format: longclaw.ticket/v1
id: 5c8bfd1a-3d2f-4866-aac0-4228cd72a2c4
key: LC-344w
title: A type made looser in the window package passes every check
status: todo
priority: none
labels:
  - longshell
  - needs-triage
  - platform
type: bug
created_at: 2027-01-01T06:43:04.659Z
updated_at: 2027-01-01T06:43:04.659Z
---

## What happened

The types of the `@longshell/window` package are written by hand, and a test holds them to the contract that the package and the window plugin share. A type made looser than the contract still passes that test, the typecheck and the package's own tests. The project's instructions for agents say the test holds the types to the contract, which is slightly too much.

Nothing breaks today, because LongClaw does not call `restored`. An app that does could be told the wrong type.

## What I expected

Any change to the package's types that no longer matches the contract turns a check red.

## Steps to reproduce

1. Start from a clean checkout where the full gate passes.
2. In the package's types alone, make one of these changes:
   - `maximized?: boolean`
   - `size: boolean | null`
   - `display: string`, without the `null` the plugin can answer
   - `saved: string`
   - `ZOOM_EVENT: string`
3. Run the typecheck, the frontend tests and the package's tests. All pass.
4. Separately, change zoom's answer in the contract from `110` to `"110"`. The frontend's tests and the typecheck still pass, because nothing there compares the calls' answers with the types.

**How often:** every time.

## Environment

A source checkout, seen in the review of PR #285 on macOS. No app needs to run.

## Evidence

No screenshot or recording was given.

## Additional context

The test assigns a value to `Required<Restored>`, which drops the `?` and accepts any wider type. Comparing the types for equality, with `expectTypeOf<Restored>().toEqualTypeOf<…>()` and the fields written out, turned the typecheck red for the first four changes when the reviewer tried it. `ZOOM_EVENT` and the calls' answers need the same form.

Was checklist item 10.3 of LC-319p.

## Activity

<!-- longclaw:event
id: evt_ccd053aa
kind: create
occurred_at: 2027-01-01T06:43:04.659Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
