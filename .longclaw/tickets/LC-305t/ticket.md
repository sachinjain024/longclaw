---
format: longclaw.ticket/v1
id: b071529a-7867-4ef3-b76b-5fe57d2eff9a
key: LC-305t
title: Show an update dialog in the bottom left when a release is ready
status: todo
priority: none
labels:
  - frontend
  - design
type: feature
created_at: 2026-12-21T07:07:12.315Z
updated_at: 2026-12-21T07:07:12.315Z
---

When an update is waiting, show a small dialog anchored to the bottom left of the window. Today the news is the status bar's Update link, which opens Settings → Updates. The dialog says the version is ready and offers the two actions without making someone open Settings first.

## Why

The status bar link is easy to miss, and the Updates pane is the whole story of the release. A corner dialog is the announcement: the version, one reassurance, Release notes, and Update.

## What it shows

Taken from a reference dialog. The image is not attached: it names another product, and this ticket is public. The layout:

- A compact card over the window, bottom left, with a close control in the top corner.
- Title: Update available.
- One line naming the release: LongClaw {version} is ready.
- A second, quieter line. The reference said terminal sessions are not interrupted by the update.
- A text link, Release notes, under that line.
- A full-width primary button, Update, at the bottom of the card.

Dark appearance in the reference. The card sits above whatever is in the bottom left, including the status bar.

## Open questions

- In addition to the status bar's Update link, or instead of it?
- Does Update start the download from the card, or open Settings → Updates where the notes and the restart are?
- Closing the card: for this launch only, or until a newer version is offered? There is no Skip this version.
- The reassurance line. A restart to update ends the shells the app started, so "terminal sessions won't be interrupted" may not be true here. What should that line say, if anything?
- Light appearance as well as dark.

## Related

LC-256a is the status bar notice and the Updates pane. LC-271h is what the pane's notes say. This ticket is the announcement before either of those.

## Activity

<!-- longclaw:event
id: evt_a12d5240
kind: create
occurred_at: 2026-12-21T07:07:12.315Z
actor:
  type: agent
  id: grok
  name: Grok
-->
### Grok created this ticket
<!-- /longclaw:event -->
