---
format: longclaw.ticket/v1
id: 911a4404-ac94-4043-b8e3-7c37f2fffad7
key: LC-298t
title: perf:startup gets no startup rows, and the app panics at launch for want of a rustls crypto provider
status: in_progress
priority: urgent
labels:
  - platform
  - ready-for-agent
type: bug
created_at: 2026-12-18T14:20:11.104Z
updated_at: 2026-12-18T16:08:33.113Z
---

On a freshly packaged macOS build, `npm run perf:startup` times out after 60 seconds without a visible UI probe reporting ticket rows, leaving maintainers unable to check startup budgets. The app also logs a reqwest 0.13 worker panic, “No rustls crypto provider is configured”. Both symptoms were reported on main at `37c40d5` and during LC-279b step 1.2. Their relationship is unconfirmed. Restore measurements and panic-free launch without expanding network traffic.


## Checklist

- [x] 1.1 Diagnose fresh launches. Before changes, run perf:startup immediately after a CI=true build:app with no manual warm-up. Record revision, launch number, first missing observation from project registration through rendered rows and process output, and a separate worker backtrace. Test that the harness distinguishes no probe, empty frames only, missing timing and early exit within the existing 60 s limit, without logging ticket contents. Only the first populated frame for the staged project paired with its own timing counts. <!-- longclaw:item=ck_42fdf5f6 -->
- [ ] 2.1 Restore startup measurements after 1.1. Fix the observed break in opening or measuring the representative project. Run perf:startup twice with separate throwaway homes. Quote five populated samples per run, row counts, first launch ≤1,500 ms and warm p50, p95, min and max with max ≤750 ms. Preserve failures for overruns and missing samples, with no retries or warm-up. Only label a run cold after a confirmed cache drop. <!-- longclaw:item=ck_c8bce5ca -->
- [x] 2.2 Prevent the launch panic after 1.1, independently of 2.1. Identify the failing caller by checking both the updater and GitHub star count paths and inspect packaged TLS features. Fix the confirmed cause while preserving certificate checks, preferences and request limits. Keep a packaged launch running past first paint through background work. Capture both output streams and verify no worker panic on success or request failure, with local tickets usable offline. <!-- longclaw:item=ck_badddc5d -->
- [ ] 3.1 Verify the combined fixes after 2.1 and 2.2. Run npm run verify, build a fresh bundle and immediately repeat perf:startup. Quote its five populated samples and budget verdict. On the same bundle, have an operator run audit:network on a quiet Mac. Record silence offline and with automatic checks off, and the expected update check online with no extra traffic under ADRs 0014 and 0015. Identify any unrun phase and leave this step open until all three pass. <!-- longclaw:item=ck_c6bf0916 -->
## Ticket References

<!-- longclaw:reference
id: ref_3a6cbbcb
path: docs/specs/LC-298t-startup-probe-and-launch-panic.md
added_at: 2026-12-18T14:49:14.781Z
added_by:
  type: agent
  id: codex
  name: Codex
-->
[LC-298t-startup-probe-and-launch-panic.md](../../../docs/specs/LC-298t-startup-probe-and-launch-panic.md)
<!-- /longclaw:reference -->

## Activity

<!-- longclaw:event
id: evt_99403b27
kind: create
occurred_at: 2026-12-18T14:20:11.104Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_4f9090e6
kind: update
occurred_at: 2026-12-18T14:49:14.781Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: references.ref_3a6cbbcb.added
    to: LC-298t-startup-probe-and-launch-panic.md
-->
### Codex updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d9b05c9a
kind: update
occurred_at: 2026-12-18T14:49:14.823Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: labels
    from: platform
    to: platform, ready-for-agent
  - field: description
-->
### Codex updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5209623a
kind: update
occurred_at: 2026-12-18T14:54:09.810Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: checklist.ck_42fdf5f6.added
    to: 1.1 Diagnose fresh launches. Before changes, run perf:startup immediately after a CI=true build:app with no manual warm-up. Record revision, launch number, first missing observation from project registration through rendered rows and process output, and a separate worker backtrace. Test that the harness distinguishes no probe, empty frames only, missing timing and early exit within the existing 60 s limit, without logging ticket contents. Only the first populated frame for the staged project paired with its own timing counts.
  - field: checklist.ck_c8bce5ca.added
    to: 2.1 Restore startup measurements after 1.1. Fix the observed break in opening or measuring the representative project. Run perf:startup twice with separate throwaway homes. Quote five populated samples per run, row counts, first launch ≤1,500 ms and warm p50, p95, min and max with max ≤750 ms. Preserve failures for overruns and missing samples, with no retries or warm-up. Only label a run cold after a confirmed cache drop.
  - field: checklist.ck_badddc5d.added
    to: 2.2 Prevent the launch panic after 1.1, independently of 2.1. Identify the failing caller by checking both the updater and GitHub star count paths and inspect packaged TLS features. Fix the confirmed cause while preserving certificate checks, preferences and request limits. Keep a packaged launch running past first paint through background work. Capture both output streams and verify no worker panic on success or request failure, with local tickets usable offline.
  - field: checklist.ck_c6bf0916.added
    to: 3.1 Verify the combined fixes after 2.1 and 2.2. Run npm run verify, build a fresh bundle and immediately repeat perf:startup. Quote its five populated samples and budget verdict. On the same bundle, have an operator run audit:network on a quiet Mac. Record silence offline and with automatic checks off, and the expected update check online with no extra traffic under ADRs 0014 and 0015. Identify any unrun phase and leave this step open until all three pass.
-->
### Codex updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_7b2ccc02
kind: update
occurred_at: 2026-12-18T15:08:09.933Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: checklist.ck_42fdf5f6.checked
    from: "false"
    to: "true"
-->
### Codex updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f5183609
kind: update
occurred_at: 2026-12-18T16:08:33.113Z
actor:
  type: agent
  id: codex
  name: Codex
changes:
  - field: checklist.ck_badddc5d.checked
    from: "false"
    to: "true"
-->
### Codex updated this ticket
<!-- /longclaw:event -->
