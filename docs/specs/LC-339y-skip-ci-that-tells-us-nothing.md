---
title: "Skip the CI runs that tell us nothing"
product: LongClaw
status: proposed
ticket: LC-339y
---

# Skip the CI runs that tell us nothing

The spec for [LC-339y](../../.longclaw/tickets/LC-339y/ticket.md), written on
2027-01-02 from the CI workflow on `main`, the files its jobs read, and recent
runs. It follows [LC-338m](LC-338m-fewer-macos-jobs.md), which cut the Macs each
run asks for. This one cuts the runs.

## Problem Statement

A pull request starts seven CI jobs, two of them on Macs, whatever it changes.
GitHub runs at most five of our macOS jobs at once, so a run nobody needs can
hold up one that somebody does. Two kinds of run are not needed:

- **Replaced runs.** When a pull request gets a new push, CI keeps testing the
  old commit. In the last 100 CI runs (29 December 2026 to 1 January 2027), 30 of
  the 90 on pull requests were still going when the next one started on the same
  branch.
- **Runs for prose and the website.** Of the last 100 merged pull requests, 24
  changed only documents, tickets, agent skills or the website. Each still built
  the app, ran the theme matrix and opened the demo app on three systems.

One green run on 1 January 2027 shows what each job costs:

| Job                        | Time        | Needed for these |
| -------------------------- | ----------- | ---------------- |
| Portable checks (Linux)    | 2 min 25 s  | Yes              |
| Desktop quality gate (Mac) | 13 min 17 s | No               |
| Demo app (Mac)             | 5 min 55 s  | No               |
| Demo app (Windows)         | 17 min 47 s | No               |
| Demo app (Linux)           | 20 min 01 s | No               |
| Packages (Windows)         | 1 min 42 s  | No               |
| Packages (Linux)           | 0 min 28 s  | No               |

## Solution

1. **A new push cancels the older run** of the same pull request. Runs on `main`
   are never cancelled.
2. **A pull request that changes only prose or the website runs only the portable
   checks.** They need no Mac and take about 3 minutes, and they hold every check
   in this workflow that reads a document, ticket or skill. The other six jobs are
   skipped. The website keeps its own workflow, which builds and checks it.

`main` still runs every job after each merge, whatever changed.

## User Stories

1. As a contributor, I want a new push to cancel the run for my older commit, so that the new commit does not wait behind it for a Mac.
2. As a contributor, I want my push to leave other pull requests' runs alone, so that nobody loses a result they are waiting for.
3. As a maintainer, I want every commit on `main` to finish its run, so that I can tell which merge broke something.
4. As a maintainer, I want two quick merges to both get a full run, so that the second does not replace the first while it waits.
5. As a contributor changing only a ticket, I want a result in about 3 minutes, so that recording work is quick.
6. As a contributor changing only a spec or a guide, I want no Mac used, so that Macs are free for code.
7. As a contributor editing a design document that source comments cite by line, I want the citation check to run, so that moved lines are still caught.
8. As a contributor editing release notes, I want their format check to run, so that a bad note is caught before the release.
9. As a contributor adding a ticket, I want the ticket key check to run, so that two tickets cannot share a key.
10. As a contributor changing an agent skill, I want the skill link check to run, so that every agent can still find it.
11. As a contributor changing both prose and code, I want every job to run, so that the code is fully tested.
12. As a contributor who adds code to a prose pull request, I want every job to run from that push on, so that the code cannot merge untested.
13. As a contributor who moves a file from the app into the documents, I want every job to run, so that the missing file is noticed.
14. As a contributor changing a test fixture written in Markdown, I want every job to run, so that the Rust tests that read it run too.
15. As a contributor changing the CI workflow, I want every job to run, so that the change is tested by itself.
16. As a maintainer, I want a new kind of file to run every job until someone adds it to the list, so that a gap in the list costs time and not safety.
17. As a maintainer, I want every job to run when CI cannot work out what changed, so that a fault never skips a check.
18. As a reviewer, I want skipped jobs shown as skipped on the pull request, so that I can tell them from jobs that passed.
19. As a maintainer, I want a skipped job not to block a merge if I later make that check required, so that branch rules stay possible.
20. As a coordinating agent, I want to know that skipped jobs count as green, so that I do not wait for them.
21. As a coordinating agent, I want to know that a replaced run says nothing about the newer commit, so that I do not take it for a runner failure and merge without CI.
22. As a contributor, I want `npm run verify` to stay the same, so that my local check does not depend on what I changed.
23. As a contributor changing only the website, I want its own workflow to run without the app jobs, so that a copy fix does not wait for a Mac.
24. As a maintainer, I want Dependabot's website updates to skip the app jobs, so that a batch of them does not use up the Macs.
25. As a maintainer, I want the list of these paths in one tested place, so that changing it is a small, reviewed edit.

## Implementation Decisions

### Cancelling replaced runs

- The CI workflow gets a concurrency group with cancelling turned on. For a pull
  request, the group is the workflow's name and the pull request's number. GitHub
  shares groups across the whole repository, so a bare number could cancel another
  workflow's run.
- **On `main`, each run is a group of its own.** Turning cancelling off is not
  enough: GitHub keeps only one waiting run per group, so a third merge would
  still replace the second while it waited. This cannot be seen before the merge,
  so the pull request states which group a run on `main` gets and why no other run
  can share it.
- The website and release stats workflows do not change. Both already have
  concurrency rules.

### Deciding what a pull request needs

- **A small Linux job runs first** and answers one question: does this pull
  request need the app jobs? The six app jobs wait for it. The portable checks
  do not wait, because they always run.
- **Jobs are skipped, not the workflow.** A path filter on the workflow would
  also skip the portable checks, and would leave a required check waiting
  forever. GitHub counts a skipped job as passed.
- **The answer covers the whole pull request,** by comparing it with its base
  branch. It does not look at the last push alone. The job compares the merge
  commit GitHub tests with that commit's first parent, which is the base. It has to
  fetch both, because the checkout step brings only one commit by default.
- **A moved file counts at both its old and new path.**
- **On anything but a pull request, the answer is always yes.**
- **When in doubt, everything runs.** An empty list of changes, an error, or a
  first job that fails at any point, even after answering, all run the app jobs. A
  failed first job also shows as failed.
- **Each app job needs a condition for that.** By default, GitHub skips a job when
  one it waits for has failed, and a skipped job can look green. So an app job is
  skipped only when the first job **succeeded and** answered no, or when the run is
  cancelled. Asking whether the first job failed is not enough, because GitHub may
  report one that timed out as cancelled. The check is `!cancelled()`, not `always()`, which would start the app
  jobs of a run that had just been cancelled.
- **The demo and package jobs are matrices.** GitHub decides whether to skip a
  matrix before it splits it by system, so the pull request is expected to show
  three skipped entries for the six jobs, without the system names. If checks are
  ever made required, a name such as `Demo app (windows-latest)` would then never
  report on a prose pull request. Require the gate and the portable checks, or add
  one job that sums up the rest.
- The script uses Git and Node, and adds no third-party action.

### Which paths skip the app jobs

App jobs are skipped only if every changed path is on this list, and has a name
that every system can check out:

| Path                                                            | What checks it                           |
| --------------------------------------------------------------- | ---------------------------------------- |
| `docs/`                                                         | Portable checks: citations, notes, design |
| `.longclaw/`                                                    | Portable checks: ticket keys, notes      |
| `.agents/`, `.claude/`, `.grok/`, `skills-lock.json`            | Portable checks: skill links             |
| Markdown files at the top of the repository, such as `AGENTS.md` | Nothing today                            |
| `apps/website/`                                                 | The website workflow: type check, build  |

- **The list names folders, not file types.** Markdown elsewhere can be test
  data: the Rust tests read the tickets under `fixtures/`.
- **No list of checked documents is kept.** The ticket warns that some documents
  are checked by the gate. Because all the portable checks always run, nobody has
  to remember which documents those are.
- **The skipped jobs read nothing on the list.** On 2 January 2027 this was
  checked for the release audit, the Rust tests, the packages, the demo app, the
  app bundle and the theme matrix. What they read outside their own code is
  `fixtures/` and the root `package.json`, and neither is on the list.
- **But they check out every file, so a name can fail them.** Git on Windows
  refuses a name such as `what next?.md` or `aux.png`, and a skip would let it
  merge and then fail every Windows job after it. A Mac refuses a character that
  its version of Unicode does not have. So a path can skip, wherever it is, only
  if it is made of ASCII letters and digits, spaces and `. / _ @ + , ' ( ) [ ] -`.
  It runs every job all the same if a part of it ends in a full stop or a space,
  or is a Windows device name, or if it has more than 200 characters. Added
  2027-01-02, in the review of step 1.2.
- **The website is on the list, settled 2027-01-02.** It is a separate app with
  its own packages and its own workflow, which already runs on every pull request
  that changes it.

### Keeping the rule true

**New code needs no change to the list.** The list names only what is safe to
skip, so a new folder or file type runs every job. Whoever adds a folder of prose
may add it to the list, with a test.

A check that reads prose belongs in the portable checks. If one is ever added to
a Mac job, a prose pull request would skip it, and only the run on `main` would
catch a failure. The contributor guide says this next to its existing rule about
where new checks go. The other way out is to take the path off the list.

### Instructions that change

- The contributor guide and `AGENTS.md` say which jobs a prose or website pull
  request runs. The guide's list of portable checks gains the script's tests.
- The release candidate checklist and the release signing runbook say the app is
  built on every pull request. They say instead that it is built on every pull
  request that can affect the app, and on `main`. Comments in the binary audit
  and macOS release scripts say the same and change with them. So does the demo
  app's readme, about its Windows installer tests.
- `proj-ship-step` says that skipped jobs count as green. It also says that a run
  cancelled by a newer push is not an infrastructure failure: the newer commit
  needs its own result.
- The contributor guide and `proj-ship-step` say to push, or to close and reopen
  the pull request, after changing its base branch. GitHub starts no run for
  that, so the skipped jobs were chosen against the old base.

## Testing Decisions

A good test here gives a list of changed paths and checks the answer. It does not
check how the workflow file is written.

**One seam: the script that decides.** It takes the changed paths and says whether
the app jobs run. Its tests use Node's own test runner, as the release stats
script does, and run inside the portable checks, so `npm run verify` covers them.
The script and its tests sit beside the release stats script, outside the desktop
app, where Vitest would pick the tests up as its own.
The cases:

- Only tickets, only documents, only skills, and a mix of these: skip.
- Only the website, and the website with a ticket: skip.
- Any of those plus one code file: run.
- A Markdown file under `fixtures/`, `packages/` or `apps/desktop/`: run.
- The CI workflow, the root `package.json`, or a path nobody has listed: run.
- A path on the list with a name Windows or a Mac cannot check out, with any
  character outside the plain ones, or one that is too long: run. A name that
  only looks like a refused one: skip.
- A file moved from the app into `docs/`: run. This case uses a real Git
  repository in a temporary folder, because it tests how the changes are read.
- An empty list, or a comparison that fails: run.

**The workflow itself is proved by real runs,** since nothing local can show what
GitHub does. The pull request that ships this links to each:

1. A pull request that changes one ticket: portable checks pass, all six app
   jobs are skipped (three entries, see above), no Mac is used.
2. The same pull request with a cited design document shifted by one line: the
   portable checks fail.
3. The same pull request with one code file added: all jobs run.
4. Two pushes a minute apart, with a code file in the pull request: the first
   run's app jobs start and are then cancelled, and the second run finishes.
5. Two merges to `main` close together: both runs finish, and jobs of the second
   start before the first has finished. Without that overlap, one shared group
   would pass too. This one is observed after the merge, on ordinary merges.
6. The first job made to answer no and then fail: it stays red, and all six app
   jobs still run. Without the forced no, a condition that ignores the failure
   would pass too.
7. The first job made to wait, and the run cancelled by hand while it waits: none
   of that run's app jobs start.

Every run but the fifth uses a throwaway pull request that is closed without
merging. **It is cut from the branch that holds the workflow change, and has that
branch as its base, not `main`.** Against `main`, its changes would include the
workflow itself, and every job would run. Runs 6 and 7 come last: they need the
first job changed, and that change is made only on the throwaway branch.

If the script or the workflow changes after these runs, in review for example, the
runs it affects are made again, and linked in a comment on the pull request. Cancelling is proved again once the skipping is in,
since a wrong condition on the app jobs would undo it.

## Out of Scope

- Accepting an earlier green run after a ticket-only push to a pull request that
  also has code: LC-337u.
- Building the app only when the bundle could change: LC-338m, decision 2.
- Making the Linux demo job faster: LC-340h.
- Running CI somewhere other than GitHub: LC-341c.
- Skipping single jobs by which part of the code changed, such as the demo app
  when only LongClaw changed.
- Making any check required on `main`.

## Further Notes

- **Why a script of our own.** Skipping jobs by changed path is common practice,
  and is often done with a ready-made action such as `dorny/paths-filter`. A
  script is used here so that the rule can be tested in `npm run verify`, and so
  that no third-party code decides which checks run.
- **The first job delays the app jobs a little** on every pull request with code,
  by the time it takes to start a Linux runner and compare the changes. The pull
  request reports the delay it measured.
- **Cancelled runs will become common.** LC-338m's step 5 already leaves them out
  of its count of runner shortages.
- **The counts above are estimates.** A run counts as replaced if it ended after
  the next one on its branch started, and a run that was retried ends later than
  its first attempt did.
