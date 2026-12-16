---
name: proj-file-bugs
description: File bugs and rough ideas for LongClaw as LongClaw tickets. The user reports what they found or want, conversationally, and the agent files each one with the longclaw CLI, in the project's domain language. Use when the user wants to report or file bugs, log what they found while testing, or capture an idea as a ticket. It only files tickets and does not test the app; for an agent-run regression pass use proj-regression. This repo tracks work in .longclaw/tickets, not GitHub issues.
---

# File bugs: reports in, LongClaw tickets out

Run an interactive session. The user describes problems they hit while
testing, or ideas they have. You clarify a little, explore the codebase for context, and file
each one as a LongClaw ticket that still makes sense after a refactor, in the
project's domain language.

This skill files tickets and nothing else: the user does the testing. To have
an agent run the app's checks and file what fails, use `proj-regression`.

This repo tracks work in LongClaw itself (`.longclaw/tickets/<KEY>/`), never in
GitHub issues. Read `docs/agents/issue-tracker.md` once before the first
ticket. Its rules outrank this skill.

## The CLI

File tickets only with the `longclaw` CLI, which is the one surface allowed to
allocate a key. Never write a ticket directory by hand, and always pass
`--agent-id` and `--agent-name`:

```sh
longclaw ticket create --title "…" --type bug \
  --description-file <tempfile> --agent-id claude-code --agent-name "Claude Code"
```

Use the installed `longclaw` unless the working tree touches `cli.rs`, `core/`
or `file_format.md`. In that case, build it first (see AGENTS.md, _Issue
tracker_). Read the allocated key from the command's output. Keys minted from
2026-08-25 carry a trailing letter, such as `LC-297b`.

## For each report

### 1. Listen and lightly clarify

Let the user describe it in their own words. Ask **at most 2 or 3 short
questions**, about:

- what they expected, and what happened instead;
- the steps to reproduce, if not obvious;
- whether it happens every time or only sometimes.

Do not over-interview. If the description is clear enough to file, move on. A
rough idea that needs real shaping is filed as is and shaped later with
`/grill-with-docs` (see `docs/agents/workflow.md`); do not grill here.

### 2. Explore in the background

While you talk, start an `Explore` subagent in the background on the area
involved. The goal is not a fix. It is to:

- learn the domain language for that area (`CONTEXT.md`, and the glossary
  terms in the design docs);
- learn what the feature is meant to do (the spec under `docs/specs/`, and
  `docs/design/` for screens and states);
- check for an existing ticket that already covers it
  (`rg -l "<terms>" .longclaw/tickets`). If one exists, tell the user and
  offer to add a comment to it with `longclaw ticket edit <KEY> --comment "…"`
  instead of filing a duplicate.

The ticket must not cite files or line numbers: those go stale.

### 3. One ticket or several?

Split when the report covers independent areas, or separable failures that
different people could fix in parallel. Keep one ticket when the symptoms
share one root behaviour.

### 4. File the ticket

Write the description to a temp file (`mktemp`) and pass it with
`--description-file`. Do not ask the user to review first: file it, and give
them the key.

- `--type bug` for broken behaviour, `--type feature` for an idea or a
  request, `--type chore` for upkeep. These are the values `longclaw.yaml`
  defines.
- A label must already be defined in `longclaw.yaml`, because the CLI refuses
  an undefined slug. Add an area label (`frontend`, `storage`, `domain`,
  `format`, `design`, `platform`, …) when the area is clear. Do not define
  new labels yourself, since that changes the project's configuration; if a
  triage label from `docs/agents/triage-labels.md` such as `needs-triage` is
  not defined yet, leave it off and say so once.

For a single ticket:

```markdown
## What happened

The actual behaviour, in plain language.

## What I expected

The expected behaviour.

## Steps to reproduce

1. Concrete, numbered steps someone can follow.
2. In domain terms (ticket, board, panel, checklist), not module names.
3. With the inputs, settings or project state that matter.

## Additional context

Observations from the user or from exploring that frame the problem, in
domain language and without citing files.
```

For an idea, use `## The idea`, `## Why`, and `## Open questions` instead.

For a breakdown, file the tickets in dependency order, blockers first, so the
later ones can name real keys. Give each a `## Blocked by` section listing the
keys it waits on, or "None, can start immediately". Prefer many thin tickets
over a few thick ones. Mark blocking honestly: if B cannot be tested until A
is fixed, say so.

### 5. Report and continue

After filing, list each key with its title and any blocking between them, and
ask: "Next one, or are we done?" Keep going until the user is done. Each
report is filed on its own; do not batch them.

## Rules

- **No file paths or line numbers** in a ticket.
- **Domain language**, from `CONTEXT.md` and the design docs.
- **Describe behaviour, not code.**
- **Steps to reproduce are required** for a bug. If you cannot work them out,
  ask.
- **Concise:** someone should be able to read the ticket in 30 seconds.
- Filing a ticket writes into `.longclaw/tickets/`. Commit it only on a topic
  branch, as AGENTS.md's git workflow says, and only if the user asks.
