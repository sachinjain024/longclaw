---
title: "CI that needs fewer Macs, for less time"
product: LongClaw
status: proposed
ticket: LC-338m
---

# CI that needs fewer Macs, for less time

The spec for [LC-338m](../../.longclaw/tickets/LC-338m/ticket.md), written on
2026-12-31 from the CI workflow and gate scripts on `main` and `longshell`, and
from the timings of recent runs.

## Problem Statement

GitHub is short of ARM Mac runners. In the last 60 CI runs (29 to 31 December
2026), 112 of 268 macOS jobs never got one, and 39 of the 60 runs lost at least
one job this way. GitHub cancels such a job after about 15 minutes, and it has
to be run again. Linux jobs started within half a minute.

We make this worse in two ways. A pull request asks for 2 Macs on `main` and 4
on `longshell`, though some of that work does not need a Mac. And the longest
job, the desktop gate, holds its Mac for about 16 minutes, most of it spent
compiling Rust from nothing.

## Where the time goes

One green desktop gate on `main`, 30 December 2026:

| Part                                               | Time       |
| -------------------------------------------------- | ---------- |
| Setup and installing packages                      | 1 min 30 s |
| Guards, release audit, formatting                  | 0 min 30 s |
| ESLint and Clippy (Clippy compiles for 1 min 45 s) | 2 min 05 s |
| Type check, frontend tests                         | 2 min 10 s |
| Rust tests (2 min 20 s compiling, then running)    | 3 min 20 s |
| Frontend build                                     | 0 min 10 s |
| Watcher test (42 s compiling)                      | 0 min 50 s |
| App build (4 min 33 s compiling, then bundling)    | 5 min 15 s |

Compiling takes 9 min 20 s in all. The checks that could run on Linux take
about 3 minutes.

Two measurements on a developer's Mac show what can be saved:

- With the dependencies already compiled, building the Rust tests takes 10 s
  instead of 88 s.
- The watcher test compiles the app a second time only because its command
  leaves out `--workspace`. With it, nothing is compiled again.

## Goals

1. A pull request asks for 1 Mac on `main` instead of 2, and 2 on `longshell`
   instead of 4.
2. The macOS gate takes 10 minutes or less in the middle case, instead
   of 16. This is a target to check in step 5, not a measured result.
3. The results that do not need a Mac arrive even when no Mac is free.
4. No check is lost. `npm run verify` still runs the whole gate on a
   developer's Mac, with the same checks as today.

## Solution

### 1. A Linux job for what does not need a Mac

`check` is split into two scripts, and is itself nothing but one after the other:

| Script           | Holds                                                                                                                              | Runs in CI on |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `check:portable` | Tokens, the structural guards, the release manifest and notes checks, Prettier, ESLint, type check, frontend tests, frontend build | Linux         |
| `check:mac`      | Release audit, `cargo fmt`, Clippy, Rust tests                                                                                     | macOS         |

`verify` stays `check` plus the watcher test. CI calls these scripts and never
lists checks of its own, so a check added to either one runs in CI too.

- **The release audit stays on macOS.** It reads the dependency graph with
  `cargo tree`, which answers for the system it runs on. On Linux it would
  audit a different app from the one we ship.
- **`cargo fmt` stays on macOS** because it takes seconds, and the Linux job
  then needs no Rust.
- **The macOS gate still installs the npm packages,** since the app build needs
  the frontend.
- **The two jobs run side by side.** The macOS gate does not wait for Linux.
  Waiting would spare a Mac when Linux fails, but would add several minutes to
  every green run.

The frontend tests have never run on Linux here. A test that fails there
is fixed if the fault is in the test. If it really needs a Mac, it moves to
`check:mac`, and the pull request says why. No test is skipped.

### 2. Rust dependencies kept between runs

The macOS gate uses `Swatinem/rust-cache`, which keeps compiled dependencies
and always compiles our own code again.

- **Only runs on `main` save the cache;** pull requests only read it. GitHub
  allows a repository 10 GB for free, and 1.8 GB is in use. If every pull
  request saved its own copy, they would push each other out.
- **The action is pinned to a full commit,** not a tag, because it writes files
  that later builds use.
- **Releases do not use it.** They are built on a developer's Mac, and that does
  not change.
- **The app build uses the cache too.** Compiling is about 4 min 30 s of its
  5 minutes. How much the cache saves there is not measured yet, so step 2
  reports it.
- The watcher test gets `--workspace`, so it reuses the build of the Rust tests.
  It must still run the same two tests on the native watcher.

### 3. The theme matrix without a Mac of its own

The matrix takes about 3 minutes, but asks for a whole Mac. There are two ways
to avoid that, tried in this order:

- **A. Linux on pull requests, macOS on `main`.** WebKit on Linux is not the
  WebKit LongClaw runs in, and the fonts differ, so this is taken only if it is
  shown to work: every check passes on Linux on a commit where macOS passes,
  three runs in a row, and a colour broken on purpose fails on both. The macOS
  run on `main` then still covers the real one after each merge.
- **B. A step of the macOS gate.** If any part of A fails, the matrix runs in
  the gate, with the same WebKit as today. It adds about 3 minutes there, but
  needs no second Mac.

No check in the matrix is loosened to make Linux pass.

**Outcome, 2026-12-31: option B.** On Linux the matrix failed three runs of
three on the same commit, with 1, 4 and 10 failures. The missing terminal icons
came up every time; the wrong colours and contrasts changed from run to run.

### 4. The `longshell` branch

Steps 1 to 3 go to `main` first, and then to `longshell` in a pull request of
their own. There:

- The macOS package job goes. The desktop gate already runs the same lint and
  tests for the packages. The Linux and Windows package jobs stay.
- The demo app keeps its macOS job, because it opens a real window.
- The package checks that need only Node join `check:portable`; those that need
  Rust join `check:mac`.
- CI on `longshell` reads the cache saved from `main`. How much of it fits is
  measured, since the branch has dependencies of its own.

### 5. Measure, then decide about the app build and Intel Macs

Record every CI run on `main` and its pull requests, with every retry, until 10
runs have passed. Counting only the green runs would hide the attempts that
were cancelled before them.

- **Times** come from the 10 runs that passed: the middle value for the gate,
  the Linux job and the app build.
- **Runner shortages** are counted over every macOS job attempt in the period,
  retries included: how many were cancelled with GitHub's message that no runner
  was acquired, out of how many attempts.
- **Replaced runs** are counted on their own. A job cancelled because a newer
  push replaced its run (LC-339y) says nothing about runners, so it is left out
  of both numbers above.

If the gate is still above 10 minutes in the middle case, stop building the app
for pull requests that cannot easily break the bundle, as decision 2 says.

If macOS jobs still go without runners often enough to hold up merges, file a
ticket to try GitHub's Intel Macs for the jobs that do not build the release
app.

## Testing

- **Nothing lost:** list the commands `check` runs before and after the split.
  The two lists must hold the same checks.
- **Each job can fail:** on a throwaway branch, break one check from each script
  and see the right job go red.
- **Cache:** compare a run without the cache to one with it. Change one Rust
  file and one dependency, and see that both are compiled.
- **Every step:** `npm run verify` passes locally, and the pull request gives
  the job times before and after.

## Risks

- **A cache can go stale or be evicted.** The gate must pass without one, only
  slower. GitHub removes a cache that is not read for 7 days.
- **Less compiling does not create runners.** One job can still go without a
  Mac. LC-341c covers that case.
- **Job names change.** No branch rule requires a check by name today, so
  nothing breaks. The contributor docs and `AGENTS.md` are updated with the
  split.

## Out of scope

- Running the gate on CircleCI: LC-341c.
- Cancelling replaced runs and skipping docs-only pull requests: LC-339y. It
  edits the same workflow file, so it should follow step 1.
- Splitting the Linux demo app job: LC-340h.
- Moving Rust checks to Linux. LongClaw's Rust code is written for macOS.
- A self-hosted runner. The repository is public, and GitHub advises against
  self-hosted runners for public repositories.

## Decisions

1. **Theme matrix, settled 2026-12-31:** a step of the macOS gate. Linux on pull
   requests was tried first, as step 3 says, and failed its trial.
2. **App build on every pull request, settled 2026-12-31:** keep it through
   steps 1 to 4, and let the cache shorten it. It is the only check that the app
   bundles, so a bad icon path or Tauri setting shows up before the merge.
   If step 5 still finds the gate above 10 minutes in the middle case, build the
   app only for pull requests that change what goes into the bundle: Rust code,
   dependencies, the Tauri configuration, icons and other bundled files, or the
   build scripts and workflow. `main` always builds it.
