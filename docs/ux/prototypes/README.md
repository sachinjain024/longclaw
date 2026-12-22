# Ticket prototypes

One HTML file per ticket that proposes a visible change, named for its key.
Each is standalone: open it in a browser, no server and no build. Build a new
one with the `proj-build-prototype` skill (`.agents/skills/proj-build-prototype/`),
which starts from a template carrying the driver, the copy deck and a feedback
panel.

They are **not** the v0 prototype. `docs/design/prototype/` is the end-to-end
handoff bundle that the app was built from and that the design docs cite; these
are single-question pages that exist to be reviewed before code is written and
that stop mattering once the ticket ships.

Each one links the app's own `tokens/design-tokens.css` and `styles.css` and
renders the components' real markup, so what is on screen is what would ship.
The CSS a ticket proposes goes in a `<style id="proposed">` block and the
harness's own in `<style id="harness">`, kept apart so a review can tell which
is which.

Each one also ends in a **copy deck**: every user-facing string it proposes,
collected in one scene so the copy can be reviewed as copy rather than found
scene by scene. The scenes and the deck render from the same object, so the two
cannot drift. See `AGENTS.md` § UX prototypes for what belongs in it.

- [`LC-271h-Changelog-Format.html`](LC-271h-Changelog-Format.html)
  — one structured release-notes file and its three renderings: the
  longclaw.io changelog (grouped, with the summary and limitations as a
  list), the GitHub release body, and the
  app's *Settings → Updates* pane in each of its action states, with releases
  of every shape, an older app reading the new notes, and the reference style
  (spec: `docs/specs/LC-271h-changelog-format.md`; decisions and copy deck:
  `.longclaw/tickets/LC-271h/ticket.md`).

  **It embeds today's files** (`docs/release-notes/v0.3.0`–`v0.4.0.md` and the
  site's changelog entries) as they were when it was built, so the *today*
  views are the shipped text. The site frame loads the website's own
  stylesheet but not its fonts, which resolve through Vite.

- [`LC-257s-GitHub-Star-Badge.html`](LC-257s-GitHub-Star-Badge.html)
  — five places a GitHub star control could stand, in two shapes (a solid
  pill and a labelled ghost), with the count states and a proposed floor under
  the count (spec: `.longclaw/tickets/LC-257s/ticket.md`).

  **It fetches the live star count** from `api.github.com`, so the control is
  reviewed at the width a real number gives it. That is a harness convenience
  and not the proposal — the app’s webview has no network capability, and in
  the app Rust decides the host. Opened offline, the page stays in the no-count
  state, which is the state the ticket asks to be designed first.

- [`LC-201-Bulk-Create-In-Quick-Create-Mode.html`](LC-201-Bulk-Create-In-Quick-Create-Mode.html)
  — quick create with a description, labels and a **Create more** loop
  (spec: `.longclaw/tickets/LC-201/ticket.md`).

  **Kept past its ticket on purpose.** LC-201 shipped and the rule above would
  delete this, but LC-237k's first step names this file as the model for the
  prototype it has yet to write, and a `todo` ticket pointing at a deleted file
  is worse than a stale example. It goes when LC-237k's own prototype lands.
  Read it for the shape, not for the rules: it predates the **copy deck**,
  which `AGENTS.md` has required since LC-249a and which a new prototype owes.

Seven others have been here and are not any more, all deleted when their
tickets settled: LC-291a (terminals: the project rail, the terminal tab and its
splits, the menus, warnings and lifecycle states, and every board card with its
status row, approved over twelve scenes — the decisions and the copy deck are in
`.longclaw/tickets/LC-291a/ticket.md`, the design in
`docs/specs/LC-291a-terminals.md`), at `7511358`; LC-285r (installing
`longclaw` through an administrator prompt — the decisions and the copy deck
are in `.longclaw/tickets/LC-285r/ticket.md`, the design in
`docs/specs/LC-285r-install-the-command-with-an-administrator-prompt.md`), at
`8ce54bc`; LC-206 (attachments and the References section, settled
over four review rounds — the decisions and the copy deck are in
`.longclaw/tickets/LC-206/ticket.md`), at `26c6abc`; LC-236e (defining a label from inside the create flows) and
LC-249a (the `longclaw` command's install offer), both in the history at
`3ad94ef`; LC-243d (three answers to what says which half of the Board |
List segment is pressed — option B was chosen), at `567d0cf`; and LC-256a
(the update notice in the sidebar footer, the gear menu with its two
app-level rows removed, and the **Updates** pane in twelve states), at
`16629c9`. What LC-256a's review settled did not go with it: the decisions
are § Review decisions in `.longclaw/tickets/LC-256a/ticket.md`, the copy
deck is § Copy deck in the same ticket and `apps/desktop/src/updates.ts` in
the source, and the keyboard path is § Updates in
`docs/design/prototype/keyboard-focus-map.md`, which `npm run a11y:audit`
drives.

## Imported prototypes

One entry here is not a single self-contained file: `LongClaw Settings Screen UI/`
is an external design-tool export that vendors its own design system under
`_ds/`, so it neither links the app's tokens nor follows the naming rule above.
It is the settings-screen source for **LC-223**, which cites this path, and the
directory name is kept as the export produced it so that citation stays valid.
Open `LongClaw Settings Prototype.dc.html` in a browser.
