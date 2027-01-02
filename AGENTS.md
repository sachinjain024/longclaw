## Agent skills

### Issue tracker

This repository tracks its own work in LongClaw, under `.longclaw/tickets/<KEY>/`.
Every `LC-*` item lives there as a directory, so a ticket named in a prompt is
read straight from disk — `LC-69` is `.longclaw/tickets/LC-69/ticket.md`. Both
backlogs were imported on 2026-08-05 as `LC-1`…`LC-58`; file new work as a ticket
rather than as a Markdown file under `docs/plans/`.

**A ticket's spec (PRD) is a file, and the ticket links to it.** When a ticket
gets a spec — `/to-spec`, or any product brief written for it — write it to
`docs/specs/<KEY>-<slug>.md` with `ticket: <KEY>` in its frontmatter, then edit
the ticket so its description keeps the problem in a paragraph, record the spec
as a reference with `longclaw ticket reference <KEY> docs/specs/<KEY>-<slug>.md`
(LC-206) rather than linking it in the description, and label it
`ready-for-agent`. Do not paste the spec into `ticket.md` or file a second
ticket for it. `LC-206` is the pattern. An installed `longclaw` older than
LC-206 has no `ticket reference`; build one, as below.

**A key minted from 2026-08-25 carries a trailing letter** — `LC-233` was the
last of the old shape, and the next one looks like `LC-234x`. Keys are allocated
from the directories in one working tree, so two branches off the same `main`
both take max+1 and mint the same key; the letter is drawn at random so they
differ anyway (LC-232, `file_format.md:223`). Both forms are keys and both are
taken everywhere a key is: `LC-69` and `LC-211p` are equally valid arguments to
`ticket show`, `edit` and `--after`. Nothing renumbers `LC-1`…`LC-233` to match.
When two branches collide anyway, `longclaw ticket renumber <KEY> --id <uuid>`
re-keys one side and reports every path that still names the old key — see
`docs/agents/issue-tracker.md`.

File it with the CLI, which is the one surface allowed to allocate a key — never
by writing a ticket directory by hand, and always with `--agent-id`, because an
activity entry without it says a human did the work.

**Prefer the installed `longclaw`.** Installing the app installs the command —
the binary rides inside the bundle and one press in _Settings → Command line_
links it into `/usr/local/bin` (LC-233) — so on a machine with LongClaw
installed there is nothing to build:

```sh
longclaw ticket create \
  --title "…" --label frontend --agent-id claude-code --agent-name "Claude Code"
```

Build it when there is no installed app, and **when this checkout has moved
ahead of one**. An installed `longclaw` is the _app's_ build: if the format or
the CLI has changed on this branch, the command on `PATH` is the older one and
the freshly built binary is the only one that speaks this tree's format. There
is no `--version` to ask it with, so the rule is the branch rather than the
binary: **if the working tree touches `cli.rs`, `core/`, or `file_format.md`,
build.**

```sh
cargo build --release --manifest-path apps/desktop/src-tauri/Cargo.toml --bin longclaw
apps/desktop/src-tauri/target/release/longclaw ticket create \
  --title "…" --label frontend --agent-id claude-code --agent-name "Claude Code"
```

See `docs/agents/issue-tracker.md` for the rest of the surface and the editing
rules, and [ADR 0011](docs/adr/0011-cli-is-the-creation-surface-agents-use.md)
for why it exists.

### The dev workflow

[`docs/agents/workflow.md`](docs/agents/workflow.md) is the route from a rough
idea to a merged PR, and the skill for each stage: `/proj-file-bugs` to capture,
`/triage`, `/grill-with-docs` to sharpen, `/to-spec`, `/proj-build-prototype`
for UX, numbered checklist steps in the ticket as the plan, and
`/proj-ship-step` to build and review each step as its own PR. `proj-file-bugs`
replaces the vendored `qa`, which was removed because it filed GitHub issues;
this repository's tracker is LongClaw.
`/proj-regression` is the agent's own QA: it runs the gate, the probes, the
keyboard audit and the matrix, and files what fails.

### Triage labels

Five canonical triage roles map to LongClaw label slugs. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repository. See `docs/agents/domain.md`.

### The website

`apps/website` is the public site (longclaw.io), a static Astro build deployed
to GitHub Pages. It has **its own `node_modules` and lockfile** — run
`npm --prefix apps/website ci` before touching it, and `npm run site:verify`
before you commit. It is not part of `npm run verify`, which is the app's gate.

Read [`apps/website/README.md`](apps/website/README.md) first. Four rules there
are easy to break by accident:

- **Design tokens are transcribed, not authored.** `src/styles/tokens/` mirrors
  the Claude Design export in `docs/ux/prototypes/website-and-docs/`. Do not
  introduce a raw colour anywhere else.
- **No screenshots and no raster product imagery.** The board, panel, file
  trees, terminal blocks and the owl mark are token-driven HTML, CSS and SVG.
- **The copy may not oversell the release behind Download** — no sync, teams,
  accounts, Windows, Linux, Intel, custom themes, or hard deletion. Terminals
  are no longer on that list (LC-291a), but the site describes them only once
  the download carries them, and only as that release ships them. See
  `docs/design/website-content-brief.md` §6.
- **`/roadmap` is designed but unpublished.** It is out of both navigations,
  the sitemap and the index. Linking it is a decision, not a fix.

Adding a docs page, a blog post or a release note is one Markdown file plus, for
docs, one line in `DOCS_NAV` (`src/lib/site.ts`).

**Four skills cover the routine work; use them rather than working from memory.**
They, `proj-build-prototype` (below, under _UX prototypes_), `proj-file-bugs`,
`proj-regression`, `proj-ship-step`, `proj-review-pr` and `proj-address-pr-review` (see
[the dev workflow](docs/agents/workflow.md)) are the only
first-party skills in `.agents/skills/` — everything else there
is vendored, and every vendored skill is tracked in `skills-lock.json` with the
`source` it came from. `mattpocock/skills` is where nearly all of them come from;
`caveman` came from `JuliusBrussee/caveman` and `security-audit` from
`cloudflare/security-audit-skill`, which is why this sentence names the
lockfile rather than one upstream. **The lockfile is the rule**: a skill under
`.agents/skills/` that is neither one of the ten first-party skills nor an entry there is
untracked, and that is the thing to fix.

**Every skill lives once, in `.agents/skills/`, and is linked for each agent that
looks elsewhere.** Codex, Antigravity (and `agy`) and Gemini CLI read
`.agents/skills/` directly; Claude Code reads `.claude/skills/` and Grok reads
`.grok/skills/`, and both of those hold one relative link per skill
(`../../.agents/skills/<name>`) and nothing else. A skill added without both
links is invisible to two of the agents that work here. The `skills` CLI copies
into `.claude/skills/` when asked for Claude Code — move the folder into
`.agents/skills/` and link it, as `security-audit` was.

| Skill             | For                                               |
| ----------------- | ------------------------------------------------- |
| `website-change`  | Layout, components, styles, copy, SEO, navigation |
| `product-docs`    | A page under `/docs`                              |
| `changelog-entry` | A release entry on `/changelog`                   |
| `roadmap-update`  | The roadmap, and the decision to publish it       |

Each names the traps that a green build does not catch — template whitespace
eaten inside a `<pre>`, grid floors that cannot shrink below a phone, prose
styles leaking into a component's own `<pre>`, and defects that exist only once
Pages is serving the site.

## UX prototypes

A prototype under `docs/ux/prototypes/` exists to be reviewed **before** code is
written, so it has to be reviewable in both of the things it proposes: the
layout and the copy. `docs/ux/prototypes/README.md` covers the file's shape —
one standalone HTML file per ticket, the app's own tokens and `styles.css`, the
components' real markup, and the CSS it proposes in `<style id="proposed">`
apart from the harness's own.

**Build one with the `proj-build-prototype` skill** — it takes a ticket key or a
spec path, starts from a template that already has the driver, the copy deck
and a feedback panel that turns a reviewer's notes into Markdown for the
ticket, and walks every scene in both appearances before handing over.

**Every prototype also carries a copy deck**, in the prototype itself — the last
scene in its driver bar, not a separate document. Collect into it every
user-facing string the prototype puts on screen, so the copy can be read _as
copy_: one column, one voice, without hunting through five scenes for the three
sentences that disagree with each other. Copy is the half of a design that gets
reviewed last and shipped hardest to change.

The deck is reviewed against
[`docs/design/copy-guidelines.md`](docs/design/copy-guidelines.md); a copy rule a
review settles goes there. Five rules make the deck worth having:

- **The scenes read the deck, not the other way round.** Put the strings in one
  object and render both the scenes and the deck from it. A deck typed out
  beside the markup is two spellings of one sentence, and this repo already
  knows how that ends: a stale copy line reads exactly like a fresh one.
- **Every row is addressable.** Give each string a short id and show it, so a
  reply can say `due.window.note → …` rather than quoting prose back.
- **Say what each string is and where it appears** — a button, a field label, a
  placeholder, an empty state, a note, write feedback, a refusal, a menu row and
  its hint. Tone is judged per kind: a refusal and a note are not written the
  same way, and a list that flattens them invites one voice for both.
- **Include the copy no screen shows.** `aria-label`s, `title`s and live regions
  are read out loud by someone, and they are the copy that has never once been
  reviewed.
- **Mark which rows are new or changed** against what the app ships today. A
  review needs the neighbours for tone and needs to know which sentences it is
  actually being asked about.

When the copy comes back edited, change the prototype's object — one place,
before any of it reaches `src/`. Then **write the settled deck into the ticket**,
because the prototype is deleted once the ticket is reviewed and copy that only
ever lived in a deleted file has to be re-litigated by whoever ships it.

## Git workflow

Agents must always create a topic branch before making changes.

Before creating the topic branch, agents must:

1. Run `git status --short --branch`.
2. If there are unrelated local changes, preserve them and ask before moving branches if needed.
3. Update local `main` from `origin/main`.
4. Create a new topic branch from the updated `main`.

One exception: a `/proj-ship-step` run given `base=<feature-branch>` branches
each step from that feature branch, freshly pulled from `origin`, and targets
its PRs there, because earlier steps of a big feature may exist only on it.
The rest of this section still holds; nothing in that run merges into `main`.

Agents may commit only on topic branches. Agents must not commit directly to `main`. Agents must not merge into `main` unless the user explicitly asks them to do so.

When merging a PR, use **Squash and merge** (`gh pr merge --squash`).

One exception: the single PR that brings the `longshell` branch into `main`
(LC-319p step 1.5) is merged with a merge commit (`gh pr merge --merge`), so each
extraction step stays its own commit in the history. It is merged by hand on the
user's explicit word, never through `/proj-ship-step`, which squashes by default.
Step PRs into `longshell` are squashed as usual.

## Toolchain and the gate

The shims are not all on `PATH`. Export this before any Rust work:

```sh
export PATH="/opt/homebrew/opt/rustup/bin:$PATH"   # rustup is Homebrew's

node -v   # v26.5.0 (Homebrew). An old /usr/local/bin/node v10 is still present.
cargo -V  # 1.97.1; stable is the default toolchain
```

Two traps: Homebrew runs under Rosetta on this Mac, so installs need
`arch -arm64 brew install …`, and `apps/desktop/node_modules` may be missing — run
`npm --prefix apps/desktop ci` first.

```sh
npm run verify                        # the whole gate: tokens, structural guards,
                                      # release audit, format, lint, typecheck,
                                      # tests, vite build, native watcher
npm run dev                           # launch the app

npm run test:rust                     # cargo test alone
npm run test:packages                 # the Longshell packages' own tests alone
npm run test:frontend                 # vitest alone
npm run test:watcher                  # the native watcher round trip alone
npm run citations:check               # the design docs' line citations
npm run citations:update              # re-pin them after editing a doc

npm run perf:rust                     # performance budgets, ignored by default
npm run perf:startup                  # startup budgets, needs a built app
npm run perf:board                    # board interaction budgets in WebKit
npm run perf:list                     # the same, for the list surface
npm run probe:header                  # the content header's geometry, mid-write
npm run probe:drag                    # where a dragged ticket actually lands
npm run probe:checklist               # whether the add-row is still on screen
npm run probe:labels                  # whether defining a label keeps the draft
npm run probe:update                  # whether a real bundle survives a failed update
npm run probe:terminal                # whether a shell survives a host handover and a restart,
                                      # from this build and from the pinned baseline host
npm run perf:terminal                 # reattaching 20 terminals, typing, throughput
npm run matrix                        # theme × appearance visual regression
npm run a11y:audit                    # accessibility Part A, keyboard-only, in WebKit
npm run a11y:audit -- --self-test     # the same, expecting every row to go red
npm run audit:network                 # runtime network audit, needs a built app
npm run audit:network -- --self-test  # the same, expecting an injected peer to be caught
npm run audit:network -- --self-test-host   # the host half's inversion, unattended
```

`audit:network` is the release gate's process-monitor pass. It needs a person to
drive the app — it samples, it does not click — and it needs a **quiet machine**,
because it attributes WebKit helpers by launch window and anything else that
starts a webview during the run lands in its record. Run it on a bundle, offline
and then online, with `--phase` naming which.

It watches the terminal host as well, found by its launchd labels, since the host is not
the app's child and no launch window would ever attribute it (LC-291a 7.2). Its
C8 control fails a run that never saw a host, so open a terminal during it. It
refuses to start while a host job is loaded, and boots out the jobs the app
loaded when it ends, which ends the shells opened during the run.

**Do not point `lsof` at the app's PID and conclude anything.** On macOS the
webview's traffic belongs to WebKit XPC services that are reparented to launchd,
so the app's own process shows no connections whether or not one was made. That
is the trap the harness exists to avoid, and its controls fail the run rather
than report a silence it cannot back up.

`a11y:audit` is the keyboard contract as a run rather than a memory: it drives the
real `App` over the perf stubs with **no pointer input anywhere in it**, checking
each step against the line of
[`keyboard-focus-map.md`](docs/design/prototype/keyboard-focus-map.md) it
implements. Run it when you touch focus, a key handler, a modal, or a control's
tab position. The `--self-test` inversion breaks the build on purpose and fails if
a row still passes — run that after adding a probe, because two of the first ones
were blind.

`probe:header` is the same idea for a thing no test in `verify` can see: whether
the content header is still **one row** while a write is in flight. jsdom does not
lay out, so a control row that breaks in half and strands a control is green in
`npm test` — LC-149 was found by a person looking at the app. It drives a real
write in WebKit and measures the boxes at every width the window can be, and it
carries the same `--self-test` inversion. Run it when you touch the header, its
controls, or the disk-state indicator; run `a11y:audit` alongside it when a
layout change makes the header wider, because a row that will not break is a row
that can push a control off the side of the window (its A5 row).

`probe:drag` is the same idea for drag-and-drop, and it asks the question the
jsdom drag tests cannot: not whether the page _accepted_ a drop but whether the
ticket **landed where it was let go**. It drives real mouse input in WebKit with
the write commands served and reads the order back, one run per row of LC-174's
checklist, plus the two Priority controls that must be refused. Two defects have
now hidden behind a green `verify` here — LC-60's window flag, where the page
never saw a `dragover` at all, and LC-174's rank allocation, where every event
was correct and the row still did not move. A fifth case asks the same of the
panel's checklist (LC-185), whose order is the order of the lines in the file.
A sixth scrolls the board sideways and drops into the **far-right column**,
which is off the side of a 1440px window at six columns and so is reachable no
other way: aiming at it unscrolled put the mouse-up past the edge of the window,
and LC-190 spent that refusal on the app before finding it was the probe's own
reach. What a probe cannot reach it must not report on — its `visible` now means
inside the scroller _and_ inside the pane that scrolls the group sideways.
A seventh pair drops **with a filter on** and then clears it (LC-187): the
surfaces are handed the rows that matched, so a drop decided over those alone
ranked them above every hidden row that had none, and nothing on screen said so
until the query came off. These two are the only cases here whose answer is not
visible when the gesture ends, which is why they read the column back whole —
and they refuse to report on a column the query did not leave with a hidden row
above the gap, or on one the surface is drawing only a window of.
Run it when you touch a drop handler, `ticketMove.ts`, `ordering.ts`, `rank.ts`
or `checklistOrder.ts`, and quote the run.

`probe:update` is the same idea for the update's last movement (LC-267r): not
whether `bundle_replace` keeps a bundle at the path — its unit tests prove that
over a fake `.app` — but whether a **real built bundle** survives a refused swap
still passing `codesign --verify --deep --strict` and still running its own
`longclaw`, whether a good swap installs one that does, whether the release
archive `build:app` left in `bundle/dmg` gets through the unpack at all, and
whether a FAT32 disk image takes the two-rename fallback. That last case is
where it earned its place: FAT32 accepts `RENAME_SWAP` and does a plain rename,
which no unit test could have shown (LC-283u). It needs a built bundle and
`hdiutil`, skips a case it cannot drive rather than passing it, and fails on a
skip unless given `--allow-skip`; `--self-test` puts the plugin's delete-first
order back and must see the app lost. Run it when you touch `bundle_replace.rs`
(the updater plugin's since LC-319p 1.4c, in
`packages/tauri-plugin-longshell-updater`) or the release archive, and quote
the run.

`probe:checklist` asks the same of the checklist's add-row: not whether the field
**has** focus after Enter — a jsdom test has asserted that since LC-106 and it
passes — but whether the human can still **see** it. The add-row is the list's
next row, so an appended item lands where the field was standing and the field
moves a row down a pane that does not follow it; from a panel scrolled so the
field is the last thing in it, one Enter puts it under the edge, and LC-193 was
filed as "the next input row isn't focussed". Only the frame after Enter is
wrong — WebKit follows the caret on the next keystroke — which is why it reads as
anything but scrolling. It drives both add-rows, the panel's and create's, at
four window heights, and it **skips a height it cannot drive into that position
rather than passing on it**; a run that skipped every height fails. Run it when
you touch either add-row, `addRow.ts`, or the panel's scroll container, and quote
the run.

`probe:labels` asks the same of the labels menu's define row: not whether
`onCreate` stayed quiet in jsdom but whether **the page survived the gesture**.
The row once sat as a `<form>` inside quick create's `<form>`, and WebKit stops a
nested form's `submit` at the outer one, before React's root listener — so no
handler ran, nothing prevented the default, and the webview navigated away with
the draft (LC-288m). jsdom bubbles the event on, and the first fix for it was
green there and changed nothing in the app. The probe types a title, defines a
label with `Enter` and with **Add label**, in both create surfaces, and reads back
that the page did not reload, no ticket was created, the surface is still open
with its title, and the label is ticked. Run it when you touch `LabelMenu.tsx`,
the define row, or either create surface's `<form>`, and quote the run.

**The design docs are cited by line number, and `citation-guard` holds those
lines still.** `screen-specs.md` closes by asking that edits occupy exactly the
lines they replace, because ~400 source comments name lines in it and its three
companions; changes ignored that and shifted everything below them, and 160
citations were pointing at the wrong prose before anyone noticed — a stale line
number reads exactly like a fresh one. The guard pins every cited line of all
six line-cited documents — `screen-specs.md`, `keyboard-focus-map.md`,
`components.md`, `states.md`, `file_format.md` and `data-requirements.md` — to
its text in `scripts/citation-lock.json` and fails when that text moves, naming
the line it moved to, so re-pointing is mechanical. **If you edit one of these,
prefer replacing prose in place over inserting it**; when you do change the
wording, re-point whatever cited it and then `citations:update`. Do not run
`--update` to clear a red run — it records drift as the new truth. Its
`--self-test` shifts each pinned document by a line and fails if the guard stays
green. A seventh document is audited first and pinned second: the lock freezes
whatever it is handed, so pinning an unaudited one holds its mistakes still and
calls them clean.

**`packages/` is the Longshell packages, and nothing in them may name LongClaw,
a ticket or a project** (LC-319p). LongClaw points at them by path and keeps its
own lockfile; they have theirs. The app supplies its names, `core/storage.rs` and
`core/error.rs` turn a package's generic errors into LongClaw's, and
`package-name-guard` reads names, strings, imports and comments alike. The
Rust packages' tests also run on Windows and Linux, in CI only. **The npm
packages' own tests run on all three systems in CI** (LC-319p 9.3): on Linux
inside `check:portable`, and on Windows and macOS as one step of the demo job,
`test:packages:node`, which needs Node and no `npm ci`. **Their component tests
(`tests/dom/`) need this app's `node_modules`, so in CI they run on Linux
alone**, inside `check:portable`. On your Mac `verify` runs both kinds. A new npm
package gets a `test:` script that `check:portable` names, and joins
`test:packages:node`.

**`packages/demo` is the demo app, and it is the one window the tests open on
all three systems** (LC-319p 1.2a). It is an app, so it has its own lockfile and
is not in the packages' workspace. Its test build (`--features webdriver`) has a
WebDriver server inside it; `npm run test:demo` lints both builds, builds that
one and drives the window, and is not part of `verify`. `format:check` covers
its Rust and, through Prettier, its HTML, CSS, JavaScript and JSON; no linter
reads its JavaScript, and `tab-order-guard` does not read its HTML. Its lockfile
was seeded from LongClaw's: a fresh resolve on 2026-12-29 took a `tauri-macros`
that `tauri` 2.11 does not compile with. **`packages/tauri-plugin-longshell-window`
is the window plugin** (LC-319p 1.2b): it brings a window back where it was
left, and LongClaw's `main` is built by it (`src-tauri/src/window.rs`). A Tauri
plugin needs what a Tauri app needs to build, which the `Packages` job's Linux
runner does not have, so the plugin is a member of the demo's workspace and not
of the packages': `cargo test --manifest-path packages/demo/Cargo.toml` runs
its tests with the demo's, and `test:packages` and `lint:packages` name it.
The demo's WebDriver test moves, maximizes and relaunches the window.
**`packages/longshell-window` (`@longshell/window`) is the window's half**
(LC-319p 9.1): the typed calls for `restored`, `zoom` and `restore_zoom`, the
zoom menu items' event, and the levels. `api.ts` re-exports the calls under
LongClaw's names and spells none of the plugin's, and the demo's page loads it as
`ui/window/`. **What the two halves agree on is one file, `tests/contract.json`
in the package**: the
package's `node --test` run (`npm run test:window`) holds `index.js` to its
commands, arguments, event and levels, the plugin's `tests/contract.rs` holds the
plugin to all of it, permission names and answers included, and
`src/windowContract.test.ts` holds the hand-written `index.d.ts` to it, half by
`npm run typecheck` and half by Vitest. Change the contract first.
**`packages/tauri-plugin-longshell-updater` is the update path** (LC-319p 1.4c),
a member of the demo's workspace for the same reason, with
`packages/longshell-updater` (`@longshell/updater`) as the window's half: the
typed calls, the schedule and the update pane. LongClaw's `update.rs` gives the
plugin its names, hosts and pages, and `UpdatesPane.tsx` gives the pane its
copy. The plugin adds Tauri's updater itself, so LongClaw does not declare it,
and LongClaw grants the plugin's seven commands by name; the release audit pins
both. Rust decides when a check is due, and the frontend asks at the moment it
says. The demo's second WebDriver test, `update.test.mjs`, shows a development
build asking nothing on all three systems, and on macOS and Linux updates a
throwaway copy of the demo from a server on the same machine, with a key made
for the run; it rebuilds the demo once as a newer version and puts the test
build back. **On Linux the installed app is an AppImage** (LC-319p 1.4d), and
`appimage_replace.rs` puts the new file in place by one rename, never Tauri's
own install; any other copy there cannot update itself. The test makes its
AppImage files itself and needs `LONGSHELL_DEMO_APPIMAGE_RUNTIME`, which CI
downloads and checks; the module's own tests run on macOS too, and
`tests/appimage_restart.rs` on Linux alone.
**On Windows an update is an installer that ends the app** (LC-319p 1.4f):
`windows_install.rs` decides what may be started, and Tauri's updater starts it.
Its test, `windows-update.test.mjs`, installs software and changes a machine
policy, so it is skipped without `LONGSHELL_DEMO_INSTALLER_TESTS`, and with it
refuses to run off GitHub's own Windows machines (`runner-only.mjs`): only CI's
Windows demo job shows it. What survives a failed installer, by type and case,
is in the updater package's README, which promises only what that test shows.
A build
cannot hold two copies of `longshell-core`: the crate claims a `links` name,
Cargo refuses a second, and `tests/one_foundation.rs` shows it for LongClaw.

**`packages/longshell-theme` is `@longshell/theme`, and the tokens are two files
now** (LC-319p 1.3a). The base tokens are `tokens/base.json` there, under
`--ls-`; `apps/desktop/src/tokens/design-tokens.json` is LongClaw's own file in
the same format, under `--lc-`. The package's build merges them and fails on a
missing value, on a base token set again without its path in `$meta.overrides`,
and on a `contrast` pair that is too faint, so a new text colour gets a pair in
the file that declares it. LongClaw's `tokens.mjs` then writes every base token
under its `--lc-` name as well, **in every block that sets it**: an alias on the
root alone gives a theme swatch or a rail dot the open project's accent. Read
tokens through `readTokens()` in `tokens.mjs`, which is the merged set, and not
from either file; only a reader of a token the base cannot hold, such as the
terminal's, may read LongClaw's file. The package is a `file:` dependency of the app, its tests are
`npm run test:theme` (inside `check:portable`, so inside `verify`), Prettier
formats it, and no linter reads it.

**The theme picker, its swatch and the switch between light, dark and system are
the package's too** (LC-319p 1.3b). `@longshell/theme` is the plain half
(`PRESETS`, `followAppearance`, `setAppearance`, `setPreset`),
`@longshell/theme/react` the picker, the swatch and `useResolvedAppearance`, and
`@longshell/theme/styles.css` their rules, one `ls-` class each but the focused
card's. **`styles.css` does not import that file**, because an `@import` there
moves every line of a file that is cited by line: **each of the four entry
points does**, before it imports `styles.css` (`src/main.tsx`, `perf/main.tsx`,
`perf/terminal.tsx`, `perf/terminal-trace.tsx`), so that a rule of LongClaw's
wins a tie. A fifth entry point without the import would draw the picker with no
styles; `themeStyles.test.ts` fails on a script at the top of `src` or `perf`
that imports `styles.css` and not the package's file before it. LongClaw's
`ThemePicker.tsx` and `ThemeSwatch.tsx` are thin: they pass `data-lc-theme` and
add the agent third to the swatch. The package has no `node_modules`, so both
vite configs `dedupe` React, `tsconfig.json` maps `react` to the app's types,
and its component tests (`tests/dom/`) run from `apps/desktop` through
`vitest.theme.config.ts`, also inside `test:theme`. The package is plain
JavaScript with hand-written `.d.ts` files, because the demo's page loads it
with no build step: `packages/demo/build.rs` copies five of its files into
`ui/theme/`, which is ignored by git. `tokens.css` there is generated — run
`npm --prefix packages/longshell-theme run tokens` after editing `base.json`.

**A `<button>` or a checkbox needs an explicit `tabIndex`, and `npm run check`
enforces it.** WebKit follows the macOS _Keyboard navigation_ setting, which is
off by default, and with it off Tab skips both entirely — which is why plan 07
gave the board roving focus, why the ticket panel's controls were pointer-only
until Step 17, and why its checklist rows still were until LC-185. Write
`tabIndex={0}`, or `tabIndex={-1}` where a roving group owns the stop;
`scripts/tab-order-guard.mjs` fails on an absent one.

`npm run verify` must pass before you commit. CI runs the same checks as two
jobs, `check:portable` on Linux and `verify:mac` on macOS (LC-338m), and
additionally `npm run build:app` (the full macOS bundle), which the local gate skips.
**A pull request that changes only prose, tickets, skills or the website runs the
portable checks alone in CI** (LC-339y), and the website's own workflow when it
changes the website; the desktop, demo and package jobs show as skipped, which
counts as green. Anything else runs every job, and so does `main`.
`.github/scripts/app-jobs.mjs` holds the list of those paths. `npm run verify`
stays whole whatever you changed. A new check that reads prose goes in
`check:portable`, because a prose pull request would skip it in `check:mac`.

The interaction budgets are **enforced locally and nowhere else.** They are not in
`verify` — each trace is minutes of WebKit over 5,000 tickets, the wrong price for
a pre-commit gate — and a CI job that ran them was removed on 2026-08-01, the first
time it ever ran on a runner: a shared macOS runner is roughly 6x slower than a
developer Mac and misses the ≤50ms p95 budget even at the harness's 600-ticket
floor size. Raising the number to fit the runner would have been greening the gate.
So **run `perf:board` and `perf:list` yourself when you touch a lane, a row, a
comparator, or a selector**, and quote the numbers — nothing else will catch it.
V0-42 is the open item for a gate that works on a runner. The same goes for
`perf:terminal`, also outside `verify`: run it when you touch
`terminalSession.ts`, `TerminalView`, the host's snapshot or the client's
attach path, and quote the numbers.

**If `verify` goes red on the native watcher, suspect the environment before the
code.** An npm-launched `test:watcher` once timed out while the identical direct
Cargo command passed, and it closed as _not reproducing_ without a fix or an
explanation — read
[plan 10's outcome](docs/plans/completed/10-npm-native-watcher-timeout.md) before
touching the watcher, since two obvious workarounds are already recorded as
failures. The rule that must survive: `test:watcher` stays on the native adapter.
Greening the gate with the polling adapter would leave the production watcher
uncovered.

## Token discipline

- Prefer `rg` and targeted file ranges over broad file dumps.
- Do not inspect generated, cache, build, or dependency directories unless explicitly needed.
- Avoid sub-agents unless the user requests parallel review or the task truly benefits from it.
- Keep command output capped and summarize large results.
- For reviews, inspect the diff first before reading surrounding files.
