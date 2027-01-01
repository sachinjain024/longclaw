---
format: longclaw.ticket/v1
id: 78053a4f-8c0a-40fe-a1aa-d0ca0d26beed
key: LC-342q
title: The update pane forgets a running download when Settings is closed and opened again
status: todo
priority: none
labels:
  - longshell
  - needs-triage
  - frontend
type: bug
created_at: 2027-01-01T06:43:04.618Z
updated_at: 2027-01-01T06:43:04.618Z
---

## What happened

Close Settings while an update is downloading, then open it again, and the update pane has forgotten the download. **Update** can be pressed, no progress shows, and a press starts a second download. If the first download fails, nothing says so.

The same seems true while a restart is being prepared. A second press there, on macOS or Linux, would say "The download didn’t finish." This part comes from reading the code and was not tried.

## What I expected

The pane shows the work that is running, however often Settings is closed and opened. A second download or install cannot start while one runs, and a failure is shown when the pane is open again.

## Steps to reproduce

1. Use an installed app that has a newer version on offer, with a download slow enough to act during it.
2. Open Settings, go to the update pane and press **Update**.
3. While it downloads, close Settings and open the update pane again.
4. **Update** is live and no progress shows. Press it: a second download starts.

**How often:** every time, by the way the pane keeps its state.

## Environment

Found in the review of PR #282, which did not record a person trying it in an installed app. Any system. Theme and appearance do not matter.

## Evidence

No screenshot or recording was given.

## Additional context

- Nothing unverified can be installed this way.
- The pane keeps its record of running work only while it is on screen.
- One more case has the same cause. Two downloads of different versions, with a check between them, can end together and leave the offer naming one version while the kept file is the other's. The restart is then refused, which is right, but every **Try again** says "The download didn’t finish." until **Check now** is pressed. The review reproduced this with a stand-in updater.
- Having the updater refuse a second download or install would close both cases. Keeping the record of running work outside the pane would close the first.

Was checklist item 10.1 of LC-319p.

## Activity

<!-- longclaw:event
id: evt_1b35c38c
kind: create
occurred_at: 2027-01-01T06:43:04.618Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
