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

## No em dash

**No em dash (`—`) in interface text or in headlines**, and no `--` standing in
for one. Use a full stop, a colon, a comma or parentheses. Where two parts of a
name sit side by side, use a middle dot: a ticket's terminal is
`LC-291a · title`. Settled in LC-291a's review.

## Warnings stay generic

**A close warning says what closing will do, not what is running.** The
close warning reads `A process is still running here. Closing stops it.` for
an agent, a command, a background job and a pane alike. It does not name the
process. One sentence covers every case, and it cannot be wrong about which
process is running. Quit and Stop is the exception: it stops every terminal at
once, so its list shows what will stop. Settled in LC-291a's review, scene E.

## Plain words

**Copy is written in plain words: the ones a person would use to tell someone
else what happened.** Use short sentences and common words. Say what happened
and, where there is something to do, what to do next.

- A name the code uses for a thing stays in the code, unless the person already
  knows the thing by that name.
- When a plainer word says the same thing, use it.
- A message about a rare failure is held to this as much as a button is. It is
  read by someone who has just been told something went wrong.

Settled by the maintainer in LC-319p's review of step 1.1e, which added
sentences about files kept during a save.

## Where else copy is ruled on

- `AGENTS.md`, § UX prototypes: the copy deck's five rules (one object, ids,
  kinds, unseen copy, new or changed marks).
- `docs/design/website-content-brief.md` §6: what the public site may not claim.
