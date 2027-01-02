# Dev workflow: from a rough idea to a merged PR

This is the route a piece of work takes in this repository, and the command or
skill for each stage. Every skill named here lives in `.agents/skills/` (linked
from `.claude/skills/`), so a fresh checkout has all of them. Agents and people
follow the same route. AGENTS.md holds the rules each stage must keep, and this
page only says which tool to reach for and what it leaves behind.

| #   | Stage          | Command / skill                                                    | Leaves behind                                                                |
| --- | -------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 1   | Capture        | `/proj-file-bugs`                                                  | A LongClaw ticket per report or idea                                         |
| 2   | Triage         | `/triage`                                                          | A categorised ticket with a triage label, or a request for more information  |
| 3   | Sharpen        | `/grill-with-docs`                                                 | Decisions in the ticket; ADRs and glossary terms where they were settled     |
| 4   | Spec           | `/to-spec`                                                         | `docs/specs/<KEY>-<slug>.md`, referenced from the ticket, `ready-for-agent`  |
| 5   | UX             | `/proj-build-prototype`                                            | `docs/ux/prototypes/<KEY>-….html` with its copy deck; settled copy in ticket |
| 6   | Plan           | `/proj-build-plan`                                                 | `0.1`, `1.1`, `1.2`, … rows in the ticket's checklist, tested                |
| 7   | Build + review | `/proj-ship-step`                                                  | One merged PR per step, each step ticked                                     |
| –   | By hand        | `/implement` + `tdd`, `/proj-review-pr`, `/proj-address-pr-review` | The same, one stage at a time                                                |
| 8   | Regression     | `/proj-regression`                                                 | A pass/fail/skip report; a ticket per reproducible failure                   |

The commands are written as Claude Code's `/name`. Every skill is also
visible to Codex, Grok, Antigravity and Gemini CLI (AGENTS.md says where each
one looks); there, call it the way that agent calls a skill, or name it in the
prompt: "use proj-ship-step for 3.5–3.9 of LC-291a". `proj-ship-step` needs an
agent that can start subagents with a fresh context, and says what to do in
one that cannot.

Not every ticket needs every stage. A small bug goes 1 → 7 with one checklist
step. A ticket with no screens skips 5. A large ticket with open questions
that one session cannot hold goes through `/wayfinder` between 2 and 4.

## 1. Capture: `/proj-file-bugs`

This stage files tickets; it does not test anything. You did the testing, or
`proj-regression` (stage 8) did and filed its own.

Talk through what you saw or what you want. `proj-file-bugs` asks only for
what a fixer still needs (steps from a known start, how often, the
environment), collects the screenshots, recordings and logs you point it at,
checks them for anything private, and attaches them to the ticket. It looks for an existing ticket first, and files each report
as its own ticket with the `longclaw` CLI, in domain language and without file
paths. A bug gets steps to reproduce; an idea gets _The idea_, _Why_ and _Open
questions_.

To file one ticket without a session, use the CLI directly (always with
`--agent-id` when an agent does it):

```sh
longclaw ticket create --title "…" --type feature \
  --agent-id claude-code --agent-name "Claude Code"
```

Never write a ticket directory by hand: the CLI is the one surface that
allocates keys (ADR 0011). See `docs/agents/issue-tracker.md` for the rest of
the surface.

## 2. Triage: `/triage`

Moves tickets through the triage roles in `docs/agents/triage-labels.md`:
categorise, check the report, ask for what is missing, and mark the ones
ready to work on. A label must be defined in `longclaw.yaml` before the CLI
accepts it (`longclaw label add --slug … --name …`).

## 3. Sharpen: `/grill-with-docs`

A relentless interview that turns a rough idea into decisions, one question
at a time. It also writes as it goes: an ADR under `docs/adr/` when a decision
is hard to reverse, and glossary terms in `CONTEXT.md` when a word gets pinned
down. Record the decisions in the ticket, with the date of the session, so the
spec can cite them (LC-291a's spec cites "the grilling session of
2026-12-02").

## 4. Spec: `/to-spec`

Synthesises the conversation into a spec, with no new interview. AGENTS.md
holds the rule for where it goes: write it to `docs/specs/<KEY>-<slug>.md`
with `ticket: <KEY>` in its frontmatter, keep the problem in a paragraph of the
ticket's description, record the spec with
`longclaw ticket reference <KEY> docs/specs/<KEY>-<slug>.md`, and label the
ticket `ready-for-agent`. Do not paste the spec into `ticket.md`.

When the screens are the open question, swap 4 and 5: prototype first, then
write the spec from the reviewed prototype. That is what LC-291a did (its
steps 0.1 and 0.2).

## 5. UX: `/proj-build-prototype`

Builds one standalone HTML prototype for the ticket under
`docs/ux/prototypes/`, from the app's own tokens and markup, with a driver bar
of scenes, a copy deck as the last scene, and a feedback panel that turns a
reviewer's notes into Markdown for the ticket. AGENTS.md (_UX prototypes_) and
`docs/ux/prototypes/README.md` hold the rules. When the copy comes back
edited, change the prototype's copy object, then write the settled deck into
the ticket: the prototype is deleted after review, and the ticket is where the
copy survives.

## 6. Plan: `/proj-build-plan`

Turns the spec into checklist rows, then has a reader with fresh context test
them against the spec and the code. It corrects the plan and tests it again until
a whole pass is clean, and only then writes it to the ticket.

The plan is the ticket's checklist, not a separate document and not a set of
child tickets. The rules below hold for a plan written by hand too. Number the
rows by phase and step, so a step can be named in a prompt (`3.5`) and shipped as
one PR:

```sh
longclaw ticket edit <KEY> --add-checklist "1.1 Sidebar: project rail …" \
  --agent-id claude-code --agent-name "Claude Code"
```

- **One implementation row is one PR.** Size it for one sitting. Give checks
  that need a person, another machine or a merged change their own `by hand` or
  `after merge` row. Say who checks it, when and what proves success. Leave
  those rows out of `/proj-ship-step`.
- **Say what makes it done** in the row: the behaviour, and the probe or
  audit row that proves it (`a11y:audit rows …`, `probe:drag case …`).
- **Order rows by dependency.** Phase 0 is prototype, spec and flags; later
  phases build on earlier ones.
- **Add follow-ups as rows** (`3.6a`) rather than burying them in comments.
  A step the review defers becomes a row too.

LC-291a's checklist is the model.

## 7. Build and review: `/proj-ship-step`

```text
/proj-ship-step 3.5-3.9 of LC-291a max-rounds=10 check-in=10m
```

Your session coordinates and writes no code. For each step, a new builder
subagent branches from the base branch, freshly pulled (`main`, or a feature
branch named with `base=`), implements only that step, runs `npm run verify` and
the probes AGENTS.md requires, and opens a PR against that base. A new reviewer
subagent runs `proj-review-pr` each round. The builder answers each round with
`proj-address-pr-review`, fixing Critical and Required findings. It fixes
Optional, Consider and Nit findings too in the first three rounds, and after
that records them as ticket rows (`6.1 #147 Optional: …`) to ship together
later; the skill's _Smaller findings_ has the exceptions. The loop ends when a
review approves the current head with nothing left open. A push after approval
that only records those rows needs no new review. Then, once CI is green, the
coordinator squash-merges and moves on; CI that failed only for an
infrastructure reason does not hold the merge when the local gate passed on that
head. CONTRIBUTING (_Shipping ticket steps with agents_) and the skill itself
describe when it stops and asks, and how it watches for a stalled subagent.

### The same thing by hand

| Step      | Command                   | What it does                                                                                          |
| --------- | ------------------------- | ----------------------------------------------------------------------------------------------------- |
| Implement | `/implement` (uses `tdd`) | Builds the step test-first at agreed seams; run `code-review` locally before opening the PR           |
| Review    | `/proj-review-pr`         | `code-review` (Standards and Spec axes) plus `security-audit` in diff review mode; posts the verdict  |
| Address   | `/proj-address-pr-review` | Fixes or answers every finding, checks the fixes with `code-review`, pushes, and reports on the PR    |
| Merge     | `gh pr merge --squash`    | Only once the latest review approves the current head and CI is green, and only when the user says so. AGENTS.md (_Git workflow_) names the one PR that is not squashed |

Repeat review and address until the verdict is Approve with nothing open.

## 8. Regression: `/proj-regression`

```text
/proj-regression            # quick: the gate, every WebKit probe, a11y:audit, matrix
/proj-regression full       # adds the self-tests, perf budgets and bundle probes
/proj-regression changed    # the gate plus the checks AGENTS.md ties to what changed
```

The agent's own QA. It runs the checks the repository already defines, one at
a time, reruns a failure once to tell a regression from a flake, files each
reproducible failure as a ticket (or comments on the one that already covers
it), and ends with a pass/fail/skip table for one commit. A skip is never a
pass, and `audit:network` is never run, because it needs a person at the app.
Run it before a release, after a large merge, or when a run of PRs has
touched the same surface. It finds regressions in what the probes cover; it
does not explore the app.

## Along the way

| When                                    | Skill                                               |
| --------------------------------------- | --------------------------------------------------- |
| Something is broken, flaky or slow      | `/diagnosing-bugs`                                  |
| A module's interface needs designing    | `/codebase-design`                                  |
| A term needs pinning down, or an ADR    | `/domain-modeling`                                  |
| A session must hand over to another     | `/handoff`                                          |
| A website page, docs page or changelog  | `website-change`, `product-docs`, `changelog-entry` |
| A security review of the whole codebase | `security-audit`                                    |
