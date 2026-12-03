# Copy guidelines

How LongClaw's interface words are written. This covers menu rows, buttons, field labels,
notes, refusals, and the `aria-label`s and tooltips that no screen shows. It
applies to the app's `src/` and to every prototype's copy deck
(`docs/ux/prototypes/`). A copy deck is reviewed against this page. When a review
settles a new rule, add it here.

The rule against trailing ellipses started in
[`foundations/components.md`](foundations/components.md) (§ Do / don't). It is
gathered here with the rest so there is one place to read.

## Rename happens in place

**Rename edits the name where it stands, never in a dialog.** The row (or the
header) turns into a field holding the current name:

- Return saves.
- Esc cancels.
- Emptying the field brings back the automatic name, where there is one.

Settled in LC-291a's review, scene D, for terminal rows. It holds for anything
else that can be renamed.

## No ellipsis after an action

**An action's label ends in its last word, never in `…` or `...`.**
The row reads `Rename`, never `Rename…`; `Check for updates`, never
`Check for updates…`.

- On macOS, a trailing ellipsis promises that a dialog will ask for more before
  anything happens. LongClaw's actions keep their work in place: a rename edits
  the row, a settings row opens a pane, and a palette row opens a sub-list. So
  the dots promise something that never comes.
- The one exception is an **in-flight state**, where the dots mean "still
  going" rather than "more to come": `Installing…`, `Searching…`,
  `Reconnecting to your terminals…`. Those are notes, not actions.
- A placeholder such as `Type a command…` is not an action either, and keeps its dots.

## Where else copy is ruled on

- `AGENTS.md`, § UX prototypes: the copy deck's five rules (one object, ids,
  kinds, unseen copy, new or changed marks).
- `docs/design/website-content-brief.md` §6: what the public site may not claim.
