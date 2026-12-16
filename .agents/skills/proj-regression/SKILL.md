---
name: proj-regression
description: Run LongClaw's regression pass. The agent runs the gate, the WebKit probes, the keyboard audit and the visual matrix (and, at the full level, the self-tests, perf budgets and bundle probes), reruns a failure once to tell a regression from a flake, files each reproducible failure as a LongClaw ticket, and reports pass, fail and skip per check. Use when the user asks for a regression run, a QA pass by the agent, to check nothing broke before a release or after a big merge, or types /proj-regression. Run it only when the user explicitly asks for it by name; never start it on your own.
argument-hint: "[quick|full] [changed[=<ref>]] [no-tickets]"
disable-model-invocation: true
compatibility: macOS on Apple Silicon with this repo's toolchain (AGENTS.md, Toolchain); Playwright WebKit for the probes
---

# Regression pass: run every check, file what fails

Run the repository's own checks against the current checkout, tell a real
regression from a flake, file each reproducible failure as a LongClaw ticket,
and report what passed, failed and was skipped. This skill tests the app. To
file bugs that a person found, use `proj-file-bugs`.

It does not fix anything, explore the app freely, or invent checks. Every check
it runs is a command the repo already defines and AGENTS.md describes. Those
descriptions say what each one proves and which traps it guards against, so
read the matching AGENTS.md paragraph before you judge a failure.

## Arguments

- **`quick`** (default): the gate plus every WebKit check. Roughly what a
  release candidate must pass.
- **`full`**: `quick` plus the self-test inversions, the perf budgets, and
  the probes that need a built bundle or real processes.
- **`changed[=<ref>]`**: run only the checks whose code changed since `<ref>`
  (default `origin/main`), using the map under _Choosing checks for a
  change_. The gate always runs.
- **`no-tickets`**: report only; file nothing.

## Before running

1. Run `git status --short --branch` and `git rev-parse --short HEAD`. The run
   is a statement about one commit: record the branch and sha in the report.
   If the tree is dirty, say so in the report and the tickets ("uncommitted
   changes present"); do not stash or discard anyone's work.
2. Set up the toolchain as AGENTS.md says:
   `export PATH="/opt/homebrew/opt/rustup/bin:$PATH"`, and
   `npm --prefix apps/desktop ci` if `apps/desktop/node_modules` is missing.
3. Check what the machine can drive, and plan skips up front rather than
   discovering them as failures:
   - Playwright WebKit: if a probe cannot launch it, every WebKit row is a
     skip with that reason, not a failure.
   - A built bundle (`apps/desktop/src-tauri/target/release/bundle/macos/LongClaw.app`):
     needed by `perf:startup`, `probe:update` and `release:binary-audit`. Do
     not build one just for the run unless the user asks; `build:app` is
     long.
4. Tell the user in one line which level you are running, the sha, and the
   checks you expect to skip. Then start.

## The checks

Run them **one at a time**, in this order. Most WebKit checks start with the
same `vite build` into the same folder, so two at once corrupt each other.

### quick

| #   | Check                     | Command                          | Notes                                                       |
| --- | ------------------------- | -------------------------------- | ----------------------------------------------------------- |
| 1   | Gate                      | `npm run verify`                 | If it fails, still run the rest: they test other things     |
| 2   | Header geometry           | `npm run probe:header`           |                                                             |
| 3   | Header, terminals flag on | `npm run probe:header:terminals` |                                                             |
| 4   | Drag lands where dropped  | `npm run probe:drag`             |                                                             |
| 5   | Checklist add-row visible | `npm run probe:checklist`        | A skipped height is fine; every height skipped is a failure |
| 6   | Label define keeps draft  | `npm run probe:labels`           |                                                             |
| 7   | Keyboard contract         | `npm run a11y:audit`             |                                                             |
| 8   | Keyboard, terminals on    | `npm run a11y:audit:terminals`   |                                                             |
| 9   | Theme × appearance        | `npm run matrix`                 |                                                             |

### full adds

| #   | Check              | Command                                                                                                                                                   | Notes                                                                                                                                                              |
| --- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 10  | Self-tests         | `npm run probe:header -- --self-test`, `npm run probe:drag -- --self-test`, `npm run probe:checklist -- --self-test`, `npm run a11y:audit -- --self-test` | Each injects a known break and inverts the result: **exit 0 and `SELF-TEST ok`** means the probe caught it; exit 1 and `SELF-TEST FAILED` means the probe is blind |
| 11  | Board budgets      | `npm run perf:board`                                                                                                                                      | Quote the p95 numbers; compare with the last ones quoted in a merged PR when you can                                                                               |
| 12  | List budgets       | `npm run perf:list`                                                                                                                                       | Same                                                                                                                                                               |
| 13  | Rust budgets       | `npm run perf:rust`                                                                                                                                       |                                                                                                                                                                    |
| 14  | Terminal host      | `npm run probe:terminal`                                                                                                                                  | Loads a launchd job in the user's own `gui` domain under its own label and boots it out                                                                            |
| 15  | Startup budgets    | `npm run perf:startup`                                                                                                                                    | Needs a built bundle                                                                                                                                               |
| 16  | Bundle replacement | `npm run probe:update`                                                                                                                                    | Needs a built bundle and `hdiutil`. Never pass `--allow-skip`; a skip is reported                                                                                  |
| 17  | Binary audit       | `npm run release:binary-audit`                                                                                                                            | Needs a built bundle                                                                                                                                               |

**Never run** `npm run audit:network` here. It needs a person driving the app
on a quiet machine (AGENTS.md), and a run without one proves nothing. List it
in the report as "not run: needs a person".

### Running a check

- Run each command in the foreground with the Bash `timeout` parameter
  (600000 ms at most). For a check that can take longer, such as the perf
  traces, run it in the background and wait with a command that exits when
  the job does, never with an open-ended watch. A command that hangs past
  its timeout is a failure of the check ("timed out after N min"), not
  something to wait on.
- Save each check's full output to a log file under `$TMPDIR/proj-regression/<sha>/`,
  and keep only the summary lines in the conversation.
- Read the result by exit code **and** by the output. A probe that skipped a
  case it could not drive says so; that case is a skip, never a pass.

## Failures: regression or flake

When a check fails, run it **once more**, alone.

- **Fails both times:** a regression. Note the failing case or row, the
  first lines of the failure, and the log path.
- **Passes the second time:** a flake. Report it as flaky with both
  outcomes. Do not file a ticket unless it is already known to be flaky in a
  ticket you can add to, or the user asks.
- **A self-test that fails** (full level): exit 1 and `SELF-TEST FAILED`
  mean the probe passed against a build broken on purpose, so it is blind.
  Treat that as a regression of the probe itself. Its ordinary run in `quick`
  proves nothing until it is fixed. A self-test that exits 0 is a pass, and
  the red checks it prints along the way are the point, not failures.
- **Before blaming the code, rule out the environment** where AGENTS.md says
  to: `test:watcher` red under npm while green under Cargo is a known
  environment issue (plan 10), and perf numbers on a busy machine mean little.
  Report those as "environment" with the reason.

## Filing tickets

Unless `no-tickets` was given, file each regression as a LongClaw ticket,
following `proj-file-bugs`'s rules for the CLI, labels and duplicates:

- First look for an existing ticket (`rg -l "<check or case name>" .longclaw/tickets`).
  If one is open, add a comment to it with the new run's sha and output
  instead of filing again.
- `--type bug`, an area label when the area is clear, and
  `--agent-id <your-id> --agent-name "<Your Name>"` with your own identity (`claude-code`, `codex`, `grok`, `antigravity`, …).
- Title: what broke, in domain terms, then the check (for example, "A dropped
  ticket lands one row low in Manual order (probe:drag)").
- Description, written to a temp file and passed with `--description-file`:

```markdown
## What failed

The behaviour the check proves, in domain terms, and how it failed.

## Steps to reproduce

1. Check out `<sha>` (`<branch>`).
2. Run `npm run <check>` (the case or row, if the check names one).
3. Expected: <what passing looks like>. Actual: <the failure line>.

## Evidence

The first lines of the failure output, failed both times in this run
(`proj-regression <level>`, <date>).

## Additional context

What AGENTS.md says the check guards against, and the most recent change in
the area (`git log -3 --format='%h %s' -- <paths>`), if one stands out.
```

Attach the evidence with `longclaw ticket attach <KEY> <file>`, as
`proj-file-bugs` describes: the failure's log trimmed to the lines around it
(text), and any screenshot the check wrote for the failing case. Link each in
`## Evidence`. Never attach a whole multi-megabyte log.

Here, unlike in `proj-file-bugs`, naming the check and its command is right:
they are how someone reproduces the failure. Still do not cite source lines.
Filed tickets are files under `.longclaw/tickets/`. Commit them only on a
topic branch and only if the user asks.

## Choosing checks for a change

With `changed`, list the changed paths (`git diff --name-only <ref>...HEAD`)
and run the gate plus every check whose row matches. This map follows
AGENTS.md; when they disagree, AGENTS.md wins.

| Changed                                                                        | Run                                           |
| ------------------------------------------------------------------------------ | --------------------------------------------- |
| the content header, its controls, the disk-state indicator                     | `probe:header` (+ `:terminals`), `a11y:audit` |
| a drop handler, `ticketMove.ts`, `ordering.ts`, `rank.ts`, `checklistOrder.ts` | `probe:drag`                                  |
| either add-row, `addRow.ts`, the panel's scroll container                      | `probe:checklist`                             |
| `LabelMenu.tsx`, the define row, either create surface's form                  | `probe:labels`                                |
| focus, a key handler, a modal, a control's tab position                        | `a11y:audit` (+ `:terminals`)                 |
| styles, tokens, a theme                                                        | `matrix`                                      |
| a lane, a row, a comparator, a selector                                        | `perf:board`, `perf:list`                     |
| `bundle_replace.rs`, the release archive                                       | `probe:update`                                |
| the terminal host (`terminal-host/`, `terminal.rs`)                            | `probe:terminal`, `a11y:audit:terminals`      |

If nothing matches, say so and run `quick`, since a change that matches no
row is not proof that nothing can break.

## The report

End with one table, then the tickets:

```markdown
## Regression pass: <level> on <branch> @ <sha>

| Check           | Result     | Notes                            |
| --------------- | ---------- | -------------------------------- |
| Gate (`verify`) | ✅ pass    | 4m12s                            |
| probe:drag      | ❌ fail ×2 | Manual, row lands one low → LC-… |
| probe:checklist | ⚠️ flaky   | failed, then passed on rerun     |
| perf:startup    | ⏭ skip     | no built bundle                  |
| audit:network   | ⏭ not run  | needs a person                   |

Tickets filed: LC-… (probe:drag). Comments added: LC-… .
Logs: $TMPDIR/proj-regression/<sha>/
```

Say plainly when the run is not a full picture: skipped checks, a dirty tree,
an environment failure. A run with skips is not a clean run.

## Rules

- Run only the commands listed here. Never edit a probe, a budget, a guard or
  a baseline to make a check pass, and never pass `--allow-skip` or
  `citations:update` to clear a red result.
- Never fix code during the run. A regression goes in a ticket.
- Stop only the processes you started, by pid. Leave nothing running: no
  preview server, no WebKit, no launchd job.
- Report honestly: no pass for a check that skipped, timed out or was not
  run.
