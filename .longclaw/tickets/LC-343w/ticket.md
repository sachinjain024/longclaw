---
format: longclaw.ticket/v1
id: 22ea3319-010d-42f5-a0dd-0412c6243f9a
key: LC-343w
title: A check that ends during an install replaces the version on offer, and Update can stop working
status: todo
priority: none
labels:
  - longshell
  - needs-triage
  - platform
type: bug
created_at: 2027-01-01T06:43:04.639Z
updated_at: 2027-01-01T06:43:04.639Z
---

## What happened

A check for updates that ends while an update is being installed replaces the version on offer, although the version being installed is already decided. If the app then refuses the restart, the older of the two versions is in place, but the updater offers the newer one as not downloaded. A pane opened again then shows an **Update** button that does nothing until the app is closed.

LongClaw is not affected: it has no restart check of its own. Another app built on Longshell can be.

## What I expected

Once an install has succeeded, the offer stays on the installed version, ready for a restart, and a later check does not change it.

## Steps to reproduce

1. Use an app built on Longshell that gives the updater its own restart check, with version 0.2.0 downloaded and ready.
2. Press **Restart to update**, and have an automatic check find version 0.3.0 while 0.2.0 is being installed.
3. Have the app's restart check say no after the install.
4. The updater reports 0.3.0 as not downloaded, although 0.2.0 is in place. Downloading again fetches nothing.

**How often:** every time the check ends during the install. That timing is rare in use.

## Environment

Reproduced in the review of PR #282 with a stand-in updater, not in an installed app. The pane being opened again was read from the code and not tried. While the pane stays open, **Try again** still works.

## Evidence

No screenshot or recording was given.

## Additional context

When the install succeeds, set the offer to that version as downloaded, and have later checks leave it alone. Both have to happen under the same lock that guards the offer.

Older than PR #282. Was checklist item 10.2 of LC-319p.

## Activity

<!-- longclaw:event
id: evt_56b18700
kind: create
occurred_at: 2027-01-01T06:43:04.639Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
