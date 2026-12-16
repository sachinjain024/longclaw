---
name: proj-file-bugs
description: File bugs and rough ideas for LongClaw as LongClaw tickets. The user reports what they found or want, conversationally, and the agent files each one with the longclaw CLI, in the project's domain language, with steps to reproduce from a known state, the environment, and any screenshots, screen recordings or logs attached to the ticket. Use when the user wants to report or file bugs, log what they found while testing, or capture an idea as a ticket. It only files tickets and does not test the app; for an agent-run regression pass use proj-regression. This repo tracks work in .longclaw/tickets, not GitHub issues.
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
  --description-file <tempfile> --agent-id <your-id> --agent-name "<Your Name>"
```

Use the installed `longclaw` unless the working tree touches `cli.rs`, `core/`
or `file_format.md`. In that case, build it first (see AGENTS.md, _Issue
tracker_). Pass your own identity: `--agent-id claude-code --agent-name "Claude Code"`, `codex`/`Codex`, `grok`/`Grok`, `antigravity`/`Antigravity`, or whatever names the tool you are, because the activity entry records who did the work. Read the allocated key from the command's output. Keys minted from
2026-08-25 carry a trailing letter, such as `LC-297b`.

## For each report

### 1. Get what a fixer needs

A bug ticket has to let someone who was not there reproduce the bug. Let the
user describe it in their own words, then ask only for what is still missing,
in one message (usually 2 to 4 short questions):

- **Expected and actual:** what should have happened, and what did.
- **Steps from a known start:** which project (or the development fixture),
  which view (board or list), the state of the ticket involved, then each
  action in order. "Open a project with two columns, drag the first card…",
  not "it broke when I dragged".
- **How often:** every time, sometimes (roughly how often), or once.
- **Environment, where it plausibly matters:** the installed app or a
  development build (`npm run dev`), any build flag such as terminals, the
  LongClaw version, the theme and light or dark appearance, and the macOS
  version. On this machine you can read the macOS version yourself with
  `sw_vers -productVersion`.
- **Evidence:** ask once: "Do you have a screenshot or screen recording? Give
  me the path, or say 'latest' and I'll look for it."

Do not over-interview: a missing detail the user cannot give is noted as
unknown, not chased. An idea needs only the idea, why it matters, and open
questions. A rough idea that needs real shaping is filed as is and shaped
later with `/grill-with-docs` (see `docs/agents/workflow.md`); do not grill
here.

### 2. Collect the evidence

Screenshots, recordings and logs make a bug reproducible. Gather them
carefully, because they show the user's screen.

- **Finding the files.** Use the paths the user gives. For "latest", look
  where macOS saves captures
  (`defaults read com.apple.screencapture location 2>/dev/null`, otherwise
  `~/Desktop`), list the newest few `Screenshot*` and `Screen Recording*`
  files with their times, and ask which to use. Never attach a file the user
  has not confirmed.
- **Look before attaching.** Open each image and check that it shows the bug
  and nothing private: other apps, notifications, names, email addresses,
  tokens, or unrelated documents. If something private is visible, say what
  and ask the user to crop it or drop the file. You cannot watch a video, so
  ask the user to confirm what it shows and that nothing private is in it.
- **Logs.** A text log can be attached (for example the
  `LONGCLAW_LOCAL_DIAGNOSTIC` lines a development build prints). Trim it to
  the lines around the failure, and remove anything personal.
- **Types and size.** Attachments must be images, videos or text, at most
  10,000,000 bytes each (`docs/file_format.md`, _Attachments_). Shrink a copy
  in a temp folder, never the user's original: `sips -Z 2400 <in> --out <out>`
  for an image, and
  `avconvert --source <in> --preset Preset1280x720 --output <out>.mp4` for a
  recording (`Preset960x540` if it is still too big). Both tools ship with
  macOS. If it is still over the limit, ask the user to trim the recording.
- **Say what each one shows**, in one line: "the card snaps back to its old
  column at 0:04".
- **No evidence is fine.** File the ticket anyway and note that none was
  given; do not hold it up.

### 3. Explore in the background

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

### 4. One ticket or several?

Split when the report covers independent areas, or separable failures that
different people could fix in parallel. Keep one ticket when the symptoms
share one root behaviour.

### 5. File the ticket

Do not ask the user to review first: file it, and give them the key. Filing
takes three steps, because the CLI allocates the key that the attachments
need:

1. **Create it** with the description in a temp file (`mktemp`), passed with
   `--description-file`. Read the key from the output.
2. **Attach each confirmed file:**

   ```sh
   longclaw ticket attach <KEY> <file> --name "<what-it-shows>.png" \
     --agent-id <your-id> --agent-name "<Your Name>"
   ```

   The CLI copies the file into the ticket and prints the link to use.

3. **Link the evidence** in the description: fill in `## Evidence` in your
   temp file with the printed links, then
   `longclaw ticket edit <KEY> --description-file <file> --agent-id … --agent-name …`.
   Embed an image with `![What it shows](<link>)`. Link a recording or a log
   with `[Recording: what it shows](<link>)`.

- `--type bug` for broken behaviour, `--type feature` for an idea or a
  request, `--type chore` for upkeep. These are the values `longclaw.yaml`
  defines.
- A label must already be defined in `longclaw.yaml`, because the CLI refuses
  an undefined slug. Add an area label (`frontend`, `storage`, `domain`,
  `format`, `design`, `platform`, …) when the area is clear. Do not define
  new labels yourself, since that changes the project's configuration; if a
  triage label from `docs/agents/triage-labels.md` such as `needs-triage` is
  not defined yet, leave it off and say so once.

For a bug:

```markdown
## What happened

The actual behaviour, in plain language.

## What I expected

The expected behaviour.

## Steps to reproduce

1. Start from a known state: the project, the view, the ticket involved.
2. Each action in order, in domain terms (ticket, board, panel, checklist),
   not module names.
3. The inputs, settings or project state that matter.

**How often:** every time / about 1 in N / once.

## Environment

Installed app or development build, build flags, LongClaw version, theme and
appearance, macOS version. Write "unknown" for what the user could not say.

## Evidence

![What the screenshot shows](./attachments/att_….png)
[Recording: what it shows, and the moment to watch](./attachments/att_….mp4)

Or: "No screenshot or recording was given."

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

### 6. Report and continue

After filing, list each key with its title, the files attached to it, and any
blocking between them, and
ask: "Next one, or are we done?" Keep going until the user is done. Each
report is filed on its own; do not batch them.

## Rules

- **No file paths or line numbers** in a ticket.
- **Domain language**, from `CONTEXT.md` and the design docs.
- **Describe behaviour, not code.**
- **Steps to reproduce are required** for a bug, starting from a known
  state. If you cannot work them out, ask.
- **Evidence is confirmed, looked at and private-safe** before it is attached:
  attachments are committed to the repository with the ticket.
- **Concise:** someone should be able to read the ticket in 30 seconds.
- Filing a ticket writes into `.longclaw/tickets/`. Commit it only on a topic
  branch, as AGENTS.md's git workflow says, and only if the user asks.
