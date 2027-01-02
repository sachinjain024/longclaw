# Contributing to LongClaw

LongClaw is a local-first desktop application. Local use and development must
not require an account, analytics, telemetry, or a network service.

## Prerequisites

- macOS 13 or newer on Apple Silicon — the only target the app is built for.
- Node.js 22 or newer.
- Rust with Cargo, Rustfmt, and Clippy.
- Tauri v2 platform prerequisites for macOS.

## Setup

```sh
npm --prefix apps/desktop ci
npm run verify
```

`ci` rather than `install`: `apps/desktop/package-lock.json` is committed, and
this is what `.github/workflows/ci.yml` runs, so it is the reproducible one.

## Filing work, and branching

Work is tracked in LongClaw itself, not in GitHub issues and not as Markdown
under `docs/plans/`. Every item lives at `.longclaw/tickets/<KEY>/ticket.md`, so
a ticket named in a conversation is read straight from disk.

The `longclaw` CLI is the one surface allowed to allocate a key — never create a
ticket directory by hand:

If you have LongClaw installed, you already have it: the binary ships inside
the bundle and *Settings → Command line* puts it on your `PATH` (LC-233). Build
it from the checkout when there is no installed app, and whenever your branch
touches `cli.rs`, `core/` or `file_format.md` — then the command on `PATH` is
the older build and only the fresh one speaks your tree's format.

```sh
longclaw ticket create --title "…" --label frontend

# or, from a checkout:
cargo build --release --manifest-path apps/desktop/src-tauri/Cargo.toml --bin longclaw
apps/desktop/src-tauri/target/release/longclaw ticket create --title "…" --label frontend
```

Automated contributors must pass `--agent-id` and `--agent-name`; without them
the activity entry claims a human did the work, and the file format's rule is
that an actor is declared and never inferred. See
[ADR 0011](docs/adr/0011-cli-is-the-creation-surface-agents-use.md) for why the
CLI exists and `docs/agents/issue-tracker.md` for the rest of the surface.

Branch before you change anything. Update `main` from `origin/main`, cut a topic
branch from it, and commit only there — not on `main`, and never merge to `main`
without being asked.

### Shipping ticket steps with agents

The whole route, from a rough idea through triage, spec, UX and the
checklist plan to a merged PR, is in
[the dev workflow](docs/agents/workflow.md). This section covers its last
stage.

When a ticket's checklist is split into numbered steps, Claude Code can ship
them one PR at a time with the `proj-ship-step` skill
(`.agents/skills/proj-ship-step/`):

```text
/proj-ship-step 3.5-3.9 of LC-291a max-rounds=10 check-in=10m
```

Your session acts as the coordinator and does not write code. For each step it:

1. starts a new builder subagent, which branches from the base branch,
   freshly pulled (`main`, or the feature branch named with `base=`),
   implements only that step, runs the gate and opens a PR against that base;
2. starts a new reviewer subagent each round, which reviews the PR without
   knowing how the code was written and posts its verdict as a PR comment;
3. sends the findings back to the builder, which fixes every Critical and
   Required one or disagrees with evidence. Optional, Consider and Nit
   findings are fixed in the first three rounds and after that recorded as
   unchecked ticket checklist items (`6.1 #147 Optional: …`) to be shipped
   together later as one cleanup step; the skill's _Smaller findings_ has
   the exceptions. This goes on until a review approves the current head
   with nothing left open, up to `max-rounds` rounds. A push after approval
   that only records those items needs no new review;
4. waits for green CI, squash-merges, and moves on with a new builder. If CI
   failed only for an infrastructure reason (no runner, quota, a GitHub API
   outage) and the local gate passed on that head, it merges without
   waiting and says so.

Every `check-in` minutes it reads a heartbeat file each subagent writes, and
nudges or replaces one that has gone quiet. It stops and asks, leaving the PR
open, when the rounds run out, a Critical or Required finding comes back
after it was addressed, a finding conflicts with the spec or needs a
decision, or CI fails and it cannot tell whether the cause is the change or
the infrastructure. Typing the command is your permission for it to merge
PRs that pass; it merges nothing else.

The review loop uses two more skills from this repo, which also work on their
own on any PR: `/proj-review-pr` reviews the current branch's PR and posts the
verdict as a comment, and `/proj-address-pr-review` fixes the latest review
and reports back on the PR. The review's security scan is the repo's own
`security-audit` in its diff review mode, run from the base branch's copy so a
PR cannot rewrite its own review. Run
steps one after
another, never in parallel, since each branches from the previous merge. Start
it in a fresh session, because Claude Code may not see a new skill until it
restarts.

## Development

```sh
npm run dev
```

For fixture-backed visual review:

```sh
npm run dev:fixture
```

`dev:fixture` registers `fixtures/representative-project` through the
`LONGCLAW_DEV_PROJECT` environment variable. This is development-only fixture
loading; production behavior is driven by the user-selected project registry
and never depends on bundled mock data.

A debug build installs the agent hooks in your real `~/.claude`, `~/.codex`,
`~/.grok` and `~/.gemini`, as the installed app does, pointed at this
checkout's `target/debug/longclaw`, so the agents' statuses show while you
develop. They go stale when the worktree goes, until the next launch of any
copy of the app points them at its own; relaunch the installed app to take
them back. Set `LONGCLAW_DEV_AGENT_HOOKS=0` to leave your agents' settings
alone.

To build rather than run:

```sh
npm run build          # web assets
npm run build:app      # the production desktop app
```

## Quality gates

Run the full local gate before committing:

```sh
npm run verify
```

`verify` is `check` plus the watcher integration round trip. `check` is
`check:portable`, which needs no Mac and which CI runs on Linux, and then
`check:mac`. Put a new check in `check:portable` unless it needs macOS or Rust.
CI calls these scripts by name, so it runs there without a change to the
workflow.

**A check that reads prose goes in `check:portable`.** A pull request that
changes only prose, tickets, agent skills or the website runs the portable
checks in CI and skips the jobs that build and test the app, the two on Macs
included (LC-339y). A check in `check:mac` that read a document would be skipped
by the pull request that breaks it, and only the run on `main` would catch it. If
one has to go there, take the path it reads off the skip list, which is in
`.github/scripts/app-jobs.mjs`. Every other pull request runs every job, and so
does `main`. So does one with a file name that Windows or a Mac may not be able
to check out, wherever the file is: one that Windows refuses, such as `aux.md`,
or any with a character outside plain ASCII letters, digits and a few signs. A
new folder or kind of file needs no change to the list: it runs every job until
somebody adds it, with a test.

After changing a pull request's base branch, push to it, or close and reopen it.
GitHub starts no run for a change of base, so the jobs that ran, and the ones
that were skipped, were chosen against the old base.

Between them they run the following, stopping at the first failure:

1. **Tokens** (`tokens:check`) — merges `src/tokens/design-tokens.json` with
   Longshell's base tokens (`packages/longshell-theme/tokens/base.json`),
   failing on a missing value, an unmarked override of a base token or a faint
   contrast pair; regenerates `src/tokens/design-tokens.css` and fails if the
   committed file differs; then the colour, token, stacking, tile-contrast and
   token-source guards, the contrast and colour-vision report, and the Claude
   Design re-emit.
2. **Structural guards** — tab order, fields, state panels, trust line, row
   editor, create surface, glyph drift, design-doc citations, ticket keys, card
   height, the CLI demo, and the agent skills. Each is a `scripts/*-guard.mjs`
   that reads the shipping tree and fails on drift from a written spec. Three
   read outside it:
   `ticket-key-guard.mjs`, whose subject is this repository's own
   `.longclaw/tickets/`, where two branches can mint one key (LC-232);
   `cli-demo-guard.mjs`, which reads the Rust `cli.rs` to hold the command the
   install offer demonstrates to a verb the CLI really dispatches (LC-249a); and
   `skill-links-guard.mjs`, which holds every skill in `.agents/skills/` to a
   link in `.claude/skills/` and `.grok/skills/` and to first-party or
   `skills-lock.json` status (LC-297b).
3. **Release files** — the self-tests of the update manifest and the release
   notes.
4. **Formatting, lint and types** — Prettier, ESLint, then `tsc`.
5. **Frontend tests and build** — Vitest, the tests of the theme, updater and
   window packages, the tests of the script that decides which CI jobs a pull
   request needs (`test:app-jobs`), then the Vite production build. This ends
   `check:portable`.
6. **Release audit** — the privacy and filesystem boundary. It starts
   `check:mac`, because it reads the dependency graph of the system it runs on.
7. **Rust** — `cargo fmt`, Clippy, then `cargo test`, which is where the
   integration tests live. Each covers LongClaw and the Longshell packages.

The guards are the part that surprises people: a change can be correct, typed
and green in tests and still be rejected for a literal radius outside
`src/tokens/`, a card height that drifted, or a design-doc citation whose line
moved. That is deliberate — see the header comment in each guard for what it
protects and why.

`npm run release:binary-audit` is deliberately outside that gate: it reads the
compiled binary's symbols and linked libraries, so it needs a bundle that only
`npm run build:app` produces. Run it when you change a dependency or touch the
capability file.

Component tests run in jsdom and opt in per file with a
`// @vitest-environment jsdom` docblock, so pure logic tests stay on the fast
node environment. A component test stubs `src/api.ts` rather than reaching for
IPC: it asserts what the surface does with what storage returned, and the real
storage path is covered by the Rust integration suites.

## The file format is tested from fixtures

`fixtures/format-contract/` holds one directory per contract case: the bytes a
human, agent, or editor could put on disk, and the outcome a conforming reader
must produce. Adding a directory adds a test — see that directory's `README.md`,
which also records the reader decisions the corpus fixes.

`fixtures/representative-project/` is the canonical example project. It doubles
as the `dev:fixture` project and is asserted to round-trip byte-for-byte, so keep
it conformant; `LC-98` and `LC-99` are intentionally broken and are expected to
stay that way.

Test suites worth knowing about:

| Command                        | Covers                                                                                                                                                                                                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                     | frontend unit and component tests, Rust unit tests, the fixture corpus, storage and watcher integration                                                                                                                                                                                                     |
| `npm run test:watcher`         | the production FSEvents watcher end to end (ignored by default)                                                                                                                                                                                                                                             |
| `npm run perf:rust`            | index rebuild, search, read, and write budgets against a 5,000-ticket project; `LONGCLAW_PERF_TICKETS=<n>` picks another size                                                                                                                                                                               |
| `npm run perf:board`           | input → paint on a 5,000-ticket board, traced in WebKit (see `apps/desktop/perf/README.md`)                                                                                                                                                                                                                 |
| `npm run perf:list`            | the same input → paint trace against the shipped list surface                                                                                                                                                                                                                                               |
| `npm run perf:startup`         | process start → first painted board, against the packaged app (needs `npm run build:app` first)                                                                                                                                                                                                             |
| `npm run a11y:audit`           | accessibility Part A in WebKit: the ticket lifecycle by keyboard alone, focus order and return, visible focus, reduced motion, and 200% zoom                                                                                                                                                                |
| `npm run matrix`               | every theme preset × light and dark over nine core states, checking rendered contrast and actor distinction                                                                                                                                                                                                 |
| `npm run probe:header`         | the content header's geometry in WebKit while a real write is in flight, at every width the window can be (LC-149)                                                                                                                                                                                          |
| `npm run probe:drag`           | where a dragged ticket actually lands, in WebKit with the write commands served: between columns and between groups, a place inside one in Manual (LC-174), a checklist row inside the panel's list (LC-185), and a drop into the far-right column, which the grid has to scroll sideways to reach (LC-190) |
| `npm run probe:checklist`      | whether the checklist's add-row is still on screen after an item is appended, in WebKit at four window heights and on both add-rows — the field keeps focus and loses the pane (LC-193)                                                                                                                     |

One thing under `perf/` _is_ in `npm run verify`: `perf/preview-server.test.mjs`,
which covers how all seven harnesses get their server (LC-157). It spawns short
node processes and binds ephemeral sockets rather than driving a browser, so it
costs about a second and belongs with the unit suite; the harnesses themselves
stay outside the gate.

`perf:board`, `perf:list` and the three probes need a WebKit build, once per
machine. `playwright-core` is the pinned devDependency and what CI installs, so
the browser it fetches is the one the harnesses run against:

```sh
npx playwright-core install webkit
```

None of the four performance harnesses is part of `npm run verify`: each takes
minutes, the two WebKit traces download a browser, and `perf:startup` needs a
release bundle that only `build:app` produces. Run `perf:rust` when you change
what storage does per ticket, `perf:board` or `perf:list` when you change what
that surface renders, and `perf:startup` when you change what happens before the
first board paint.

`a11y:audit`, `matrix`, `probe:header`, `probe:drag` and `probe:checklist` are
not in `verify` for the same reason — all five drive WebKit — but none of them
measures time, so all five hold on a CI runner, and `matrix` already runs there, inside the macOS job. **Run `a11y:audit` when you touch
focus, a key handler, a modal, or a control's tab position**, and run
`a11y:audit -- --self-test` after adding a probe: it breaks the build on purpose
and fails if any row still passes, which is how two blind probes were caught the
day it was written.

**Run `probe:header` when you touch the content header**, its controls, or the
disk-state indicator. jsdom lays nothing out, so a header that breaks into two
rows is invisible to `npm test`; this drives a real write and measures the boxes.
It has a `--self-test` for the same reason the audit does. It is also the harness
that says when a layout change has made the header wider than the window — run
`a11y:audit` too when it does, because that is A5's question.

**Run `probe:drag` when you touch a drop handler**, `ticketMove.ts`,
`ordering.ts`, `rank.ts` or `checklistOrder.ts`. Every drag test in `npm test` is jsdom, which
dispatches whatever it is told to, so it can say the page accepted a drop and
cannot say the ticket landed where it was let go — the two defects that have hid
behind a green gate here are LC-60's window flag, where the page never saw a
`dragover`, and LC-174's rank allocation, where every event was right and the row
did not move. It carries a `--self-test` like the others.

**Run `probe:checklist` when you touch either checklist add-row**, `addRow.ts`,
or the panel's scroll container. It asks the question `npm test` cannot: not
whether the add-field *has* focus after Enter — jsdom answers that, and has said
yes since LC-106 — but whether the human can still see it. The appended item
lands where the field was standing, so the field moves a row down a pane that
does not follow it, and from a panel scrolled to the field one Enter puts it
under the edge (LC-193). It skips a window height it cannot drive into that
position rather than passing on it, fails a run in which every height skipped,
and carries a `--self-test` like the others.

**A `<button>` or a checkbox needs an explicit `tabIndex` and `npm run check`
enforces it.** WebKit follows the macOS _Keyboard navigation_ setting, off by
default, and with it off Tab skips both — so an unmarked one is invisible to the
keyboard on an ordinary Mac, which is what kept the panel's checklist rows
pointer-only until LC-185. Write `tabIndex={0}`, or `tabIndex={-1}` where a
roving group or an `aria-activedescendant` list owns the stop.

`perf:startup` redirects `HOME` to a throwaway directory and copies the fixture
project, so it never reads or writes the real registry in
`~/Library/Application Support/io.longclaw.desktop`. It reports warm launches by
default. For the cold budget, drop the page cache first and say so — only the
first launch of that run is cold, and the flag is an assertion the harness cannot
check:

```sh
sudo purge && npm run perf:startup -- --cold
```

## Diagnostics and privacy

Local diagnostics are written to stdout with a `LONGCLAW_LOCAL_DIAGNOSTIC`
prefix for development and review. They are not transmitted. Do not add
analytics, telemetry, crash upload, or network reporting without an explicit
architecture decision and product approval.
