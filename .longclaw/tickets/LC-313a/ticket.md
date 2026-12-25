---
format: longclaw.ticket/v1
id: 7574724f-61cf-451b-95da-41c43281dfe4
key: LC-313a
title: Simplify terminal status indicators, animate icon while In Progress, and notify on waiting input
status: todo
priority: none
labels:
  - frontend
  - design
  - platform
type: feature
created_at: 2026-12-25T04:52:55.237Z
updated_at: 2026-12-25T04:52:55.237Z
---

## The idea

Simplify terminal agent status indicators and make waiting-for-input states impossible to miss:

- **Remove the green tick icon** shown when a terminal task finishes.
- **Keep a loader only for the In Progress status**, and move the animation **onto the terminal icon itself** (in the spirit of the animated Claude icon) instead of showing a trailing turning dotted circle at the end of the terminal name.
- **Highlight the terminal tab name** when that terminal is waiting for human input.
- **Send a desktop app notification** when an agent is waiting for input, and **update the notification badge** on both the **LongClaw macOS Dock/app icon** and the **project rail tile**.

## Why

A green tick on finished terminals adds visual noise without calling for action, and a trailing loader at the end of the name crowds long titles. Animating the terminal icon itself keeps the row compact and unmistakably communicates **In Progress**. When an agent stops and waits for a human, highlighting the tab name plus sending a desktop notification and updating the Dock and project rail badges ensures the person notices it whether they are inside that project, in another project, or in another app.

## Scope

- Terminal row and tab status icons: no completed green check; animated terminal icon only while In Progress.
- Terminal tab highlight when waiting for human input.
- Desktop notification, macOS Dock badge count, and project rail badge count when an agent is waiting for human input (coordinates with LC-293w).
- Reduced-motion respect for the animated terminal icon.

## Documentation to update

- The terminals spec (currently documents the green check in a ring and the trailing turning dotted circle).
- The public terminals documentation (tracked alongside LC-303m) once released.
- Any design state documentation or settled copy deck covering terminal statuses, notification permission, and notification text.

## Open questions

- How does the animated terminal icon behave with `prefers-reduced-motion`?
- What colour/weight treatment highlights a waiting terminal tab name across all themes and light/dark appearances?
- Should this ticket absorb LC-293w (macOS notifications and Dock badge when an agent needs you) or ship those as a separate step/PR linked to it?
- When a user focuses a waiting terminal, do the tab highlight, project rail badge, and Dock badge clear immediately?
- Does the project rail badge show a dot, a count pill, or both (and how does it layer alongside the unreachable project warning badge)?

## Related tickets

- LC-291a — introduced the terminal rail, agent statuses, and hooks.
- LC-293w — macOS notifications and a Dock badge when an agent needs you (overlaps the notification and Dock badge portion of this ticket).
- LC-303m — terminals fast-follow docs, changelog, and landing page.
- LC-312t — two-letter project rail initials (shares the project rail tile design surface and badge placement reference).

## Checklist

- [ ] 0.1 Spec: write spec for terminal status indicators, animated icon, waiting tab highlight, and notifications <!-- longclaw:item=ck_85bbc6e3 -->
- [ ] 0.2 Spec review: review the spec and settle open questions (including overlap with LC-293w) <!-- longclaw:item=ck_b6b02852 -->
- [ ] 0.3 UX: build prototype and copy deck for status icon animation, tab highlight, and notification/badge states <!-- longclaw:item=ck_a7487bb9 -->
- [ ] 0.4 UX review: review prototype in light and dark appearances and settle the copy deck <!-- longclaw:item=ck_38ca77ff -->
- [ ] 0.5 Plan: break reviewed spec and UX into numbered implementation steps <!-- longclaw:item=ck_381016d3 -->
- [ ] 0.6 Plan review: review the plan, dependencies, and verification steps before coding <!-- longclaw:item=ck_55ece4d8 -->
- [ ] 1.1 Implementation: remove green tick on completion, animate terminal icon for In Progress, and highlight waiting tab names <!-- longclaw:item=ck_1128c6d1 -->
- [ ] 1.2 Implementation: send desktop notification and update macOS Dock badge and project rail badge (coordinate with LC-293w) <!-- longclaw:item=ck_8ed291fb -->
- [ ] 1.3 Documentation: update terminals spec, design states, and public terminals docs for the new status and notification behaviour <!-- longclaw:item=ck_c2695056 -->
- [ ] 2.1 Code review: review against coding standards, spec, reduced motion, keyboard/a11y audit, and visual matrix <!-- longclaw:item=ck_ea2057ac -->

## Activity

<!-- longclaw:event
id: evt_645f92d3
kind: create
occurred_at: 2026-12-25T04:52:55.237Z
actor:
  type: agent
  id: antigravity
  name: Antigravity
-->
### Antigravity created this ticket
<!-- /longclaw:event -->
