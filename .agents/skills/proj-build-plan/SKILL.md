---
name: proj-build-plan
description: Turn a LongClaw ticket's spec into its execution plan, written as numbered checklist rows in the ticket, one pull request per implementation row. Tests the plan against the spec and the code with a fresh reader, corrects it, and tests again until a whole pass is clean. Use when the user wants a plan, steps or a checklist from a spec or ticket, wants an existing plan tested or revised, or asks what comes between to-spec and proj-ship-step.
---

# Build a plan: a spec in, tested checklist rows out

The plan is the ticket's checklist. `proj-ship-step` hands each row to a builder
that has never seen this conversation, so a row works only if that builder can
ship it from the row, the ticket, the spec and the code alone.

The rules for rows are in `docs/agents/workflow.md`, _6. Plan_. Read them first;
they are not repeated here.

## Arguments

- **Source:** a ticket key, or a spec path whose frontmatter names the ticket.
- Nothing else. If the ticket has no spec, plan from the ticket when it is small
  and already says what done means. Otherwise stop and suggest `/to-spec`.

For a small ticket without a spec, use its acceptance criteria wherever the
steps below refer to the spec. Point each row at its criterion with
`(ticket: <criterion>)` and give the reader the path to `ticket.md` in place
of the spec path.

## 1. Read

- The ticket, and the **whole** spec it references, plus the ADRs, prototype and
  other tickets the spec relies on.
- The code each part of the spec touches: what exists, what the gate runs, which
  tests and probes cover it. A spec can be older than the tree.
- The ticket's existing rows. Ticked rows are history: leave them as they are.

Done when you can name, for every part of the spec, where in the repository it
lands.

Before editing the spec or the ticket, follow AGENTS.md, _Git workflow_, to
work on a topic branch. Commit only if the user asked.

**When something is unclear, go back to the spec**, then the code, then the ADRs.
If they answer it, use the answer. If the spec is silent or contradicts itself
on something that changes what gets built, ask the user. Record the answer in
the spec or, for a ticket without one, in the ticket through the CLI. A plan
never settles a product question by itself.

## 2. Draft

Write the rows to a temporary file outside the repository, not to the ticket. In each
row:

- **Number and outcome:** `1.2 Area: what is true once this is merged`.
- **Done when:** the command, test, probe or observation that proves it.
- **Spec pointer:** the spec sections that hold the detail, as
  `(spec: Section name)`. The row points at detail; it does not copy it.
- **By hand, if so:** anything that needs a person, another machine or a look
  after the merge gets a row of its own, marked `by hand` or `after merge`, so
  that it cannot hold up a pull request. Such a row is ticked later and is not
  given to `proj-ship-step`. Say who can check it, when and what proves success.

A row is one line of plain text, usually under 400 characters. Prefer rows that
each deliver something working over rows that each build one layer. Use as few
rows as can be reviewed in one sitting each: a small ticket may need one.

Beside the draft, keep a **coverage table**: every goal, user story, decision,
test, document change and risk in the spec, and the row that carries it. Something
the spec puts out of scope is marked so, and gets no row.

## 3. Test the plan

Start a subagent with fresh context. Give it the draft's path, the coverage
table's path, the ticket key and the spec path, and the brief below. **Do not give
it your reasoning.** It reads only, and changes nothing.

> Try to break this plan. You are the builder who will be handed these rows one
> at a time, knowing only the row, the ticket, the spec and the repository.
>
> 1. **Coverage.** Go through the spec yourself, before opening the coverage
>    table. What does the spec ask for that no row carries? What does a row add
>    that the spec does not ask for?
> 2. **Facts.** Check every file, command, script, probe, flag and job a row
>    relies on against the tree. Run the cheap read-only ones. Does each exist,
>    or does an earlier row create it?
> 3. **Walk it.** Take the rows in order, each starting from the tree the rows
>    before it leave. Say what you would change and how you would prove it. Is
>    anything needed before it is built? Would `npm run verify` pass, and the base
>    branch be fit to release, after each merge?
> 4. **Proof.** For each implementation row, can an agent verify the outcome
>    before its PR merges? For each `by hand` or `after merge` row, who can check
>    it, when and what would they see if it passed? For either kind, could the
>    check pass with the work undone or done wrong? Could a later row undo it
>    without anyone noticing?
> 5. **Size.** Does each implementation row fit one PR? Should two
>    implementation rows ship together?
>
> Report each defect with its row, the evidence (spec section, or file and
> line), and what would fix it. Mark it **blocking** if a builder would get
> stuck, ship the wrong thing or miss part of the spec, and **minor** otherwise.
> Say what you walked and checked, even where nothing was wrong.

Without subagents, do the five checks yourself in a new session, and say in the
report that the test was not independent.

## 4. Correct, and test again

Check each defect against the spec and the code. Fix the draft where it is right.
Where it is wrong, note why and move on. If the fault is in the spec, follow
_When something is unclear_ above.

After a change to what gets built, how it is proved, or the order, in the draft or
in the spec, go back to step 3 with a **new** subagent. Test the whole plan, since
a moved row can break its neighbours.

The plan is verified when a full pass reports no blocking defect, every minor one
is fixed or answered, and those last fixes only make the wording clearer. Name
them in the report, since no reader has tested them. If the fifth pass does not
get there, or the same defect comes back, stop and put it to the user: the spec is
probably where the problem is.

## 5. Write it to the ticket

Only a verified draft goes in, through the CLI, in order, as your own identity
(`docs/agents/issue-tracker.md` has the CLI and when to build it):

```sh
longclaw ticket edit <KEY> --add-checklist "1.1 …" --add-checklist "1.2 …" \
  --agent-id <your-id> --agent-name "<Your Name>"
```

For a ticket that already has a plan, use `--edit-item`, `--remove-item` and
`--move-item` on the rows that are not ticked.

Then read the ticket back and compare it with the draft: same rows, same order,
same text.

## 6. Report

Give the rows, how many passes it took and what they changed, any defect you
rejected and why, any edit to the spec, and the command that ships the rows:
`/proj-ship-step 1.1-1.2 of <KEY>`, without the by-hand and after-merge ones. If a
row needs something that skill does not allow by itself, such as a change to CI,
say that the user has to allow it when they start the run. Say too if the spec or
the ticket is not on the base branch yet, since each builder starts from there. Do
not start the run.
