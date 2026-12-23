---
title: "One release-notes format, read on longclaw.io, on GitHub and in the app"
product: LongClaw
status: proposed
ticket: LC-271h
---

## Problem Statement

A LongClaw release is written up once, in `docs/release-notes/vX.Y.Z.md`, and
read in three places, each of which gets it differently and none of which gets
it well.

- **The app's *Settings → Updates* pane** shows the whole prose file above the
  Update button: a few hundred words on installers, request budgets and
  archive formats, when the person deciding whether to update wants three
  lines.
- **The GitHub release** is the file pasted whole with `--notes-file`. Its
  YAML frontmatter renders as a rule and a heading, and its
  repository-relative links (`../user-guide.md`) are 404s on a release page.
- **longclaw.io/changelog** is a second, hand-written bullet list under
  `apps/website/src/content/changelog/`, retyped from the file. Its
  limitations are one mid-dotted line, and each release ends "everything 0.x
  listed still applies", so knowing what the app cannot do today means walking
  back to 0.1.0.

The notes are verbose, unstructured, unreferenced, and in two copies that
drift.

## Solution

The release-notes file gets a fixed, checked shape, and every surface is
rendered from it.

A release is a title, a one-sentence summary and a short list per
**category**: *Before you update* (only when the reader must act first),
*New*, *Improved*, *Fixed* and *Security*. Each change is a bold **lead** and
one sentence, and it cites the ticket it came from. Limitations the release
introduces follow in their own list. Limitations that stand across releases
live on one docs page, `/docs/known-limitations`, and every release links to
it.

- **On longclaw.io** the changelog reads the files directly. Each release shows
  its summary, one labelled list per category, a faint ticket reference after
  each change, its own limitations as a list, and its requirements.
- **On GitHub** the release body is generated from the file: summary,
  categories, limitations, ticket links, and two closing links (the full
  changelog and the commit range).
- **In the app** the Updates pane shows the summary and the leads, in a
  scrolling box that never makes the settings section scroll, with *Update* on
  the row with the release title and *Full release notes* opening longclaw.io.

## Vocabulary

These terms belong to release notes, not to the product, so they are defined
here and in the `changelog-entry` skill rather than in `CONTEXT.md`.

- **Release notes**: the one file per version, `docs/release-notes/vX.Y.Z.md`,
  that every surface is rendered from. Not "changelog entry" and not "release
  body", which are renderings of it.
- **Category**: one of the five fixed change sections, Before you update, New,
  Improved, Fixed and Security, always in that order. *Known limitations* is a
  section but not a category: it is not a change, and the app does not show
  it.
- **Lead**: the bold opening of a change, the whole of what the app shows for
  it. The sentence after it is the **body**.
- **Summary**: the one sentence under the release title.
- **Standing limitation**: a limitation that holds across releases, listed on
  `/docs/known-limitations`. A release's own **known limitations** are only
  those it introduces.

## User Stories

### Reading the notes in the app

1. As someone offered an update, I want to see in a few lines what it changes,
   so that I can decide whether to update now without reading an essay.
2. As someone offered an update, I want the changes grouped as New, Improved,
   Fixed and Security, so that I can tell a new feature from a repair at a
   glance.
3. As someone offered an update, I want the button that acts on it beside its
   name, so that I do not have to scroll past the notes to find it.
4. As someone whose update failed, I want *Try again* in the same place
   *Update* was, so that the action does not move as the state changes.
5. As someone with a downloaded update, I want *Restart to update* in that
   same place, so that the last step is where the first one was.
6. As someone reading a long release in a short window, I want to scroll the
   notes inside their box, so that every lead is readable without the
   settings section scrolling away from me.
7. As a keyboard user, I want to reach and scroll the notes with Tab and the
   arrow keys, so that I can read what a pointer user can.
8. As a screen-reader user, I want the notes announced as release notes for
   the version, so that I know what region I am in.
9. As someone who must do something before updating, I want that step shown
   with its explanation, not only its lead, so that I do not lose work to a
   missing detail.
10. As someone two releases behind, I want the latest release's notes, so that
    the pane describes what I will be updated to.
11. As someone who wants the detail, I want *Full release notes* to open the
    release on longclaw.io in my browser, so that I can read the sentences and
    the limitations.
12. As someone with a short release in front of me, I want the card to end
    where its notes end, so that the automatic-check setting is not stranded
    at the foot of an empty panel.
13. As someone on 0.4.0 offered the first release in this format, I want the
    notes to read sensibly in the pane I already have, so that the change of
    format does not look broken for one release.

### Reading the changelog on longclaw.io

14. As a visitor, I want each release's one-sentence summary under its title,
    so that I can skim releases without reading their lists.
15. As a visitor, I want each release's changes in one labelled list per
    category, so that I can find the fixes or the new features quickly.
16. As a visitor, I want a release with a single category still to label it,
    so that I know what kind of change I am reading.
17. As a visitor, I want a quiet ticket reference after each change, linked to
    the ticket as it was when the release shipped, so that I can read the
    reasoning behind a change.
18. As a visitor, I want a release's known limitations as a list, so that each
    one can be read on its own.
19. As a prospective user, I want one page listing what LongClaw does not do
    today, so that I can decide before downloading without reading every
    release.
20. As a visitor, I want a link from each release to its GitHub release, so
    that I can find the DMG and its assets.
21. As a phone visitor, I want the changelog to read at phone width in both
    appearances, so that I can check a release from anywhere.
22. As a feed subscriber, I want the RSS item for a release to carry its
    summary and grouped changes, so that the feed tells me what changed.
23. As a visitor, I want no release on the changelog before it can be
    downloaded, so that every link on the page resolves.

### Reading the release on GitHub

24. As a GitHub visitor, I want the release body to start with the summary and
    the grouped changes, with no frontmatter rendered as a heading, so that it
    reads as release notes.
25. As a GitHub visitor, I want every link in the release body to resolve, so
    that the page does not look abandoned.
26. As a GitHub visitor, I want a link to the full changelog and to the commit
    range, so that I can go wider or deeper.

### Writing and shipping a release

27. As the person writing a release, I want one file to write, so that the
    site, GitHub and the app cannot disagree.
28. As the person writing a release, I want the gate to refuse a file with an
    unknown or empty section, a malformed change, two tickets on one change,
    a ticket that does not exist, or an over-long summary, so that a mistake
    is caught in the PR rather than on release day.
29. As the person writing a release, I want to merge the notes before the
    release as a draft, so that the notes are reviewed with the work, not
    written in a rush at the end.
30. As the person releasing, I want the release script to refuse a draft, so
    that the notes I ship are the notes that were approved.
31. As the person releasing, I want the GitHub body generated for me, so that
    I am not pasting a file that renders badly.
32. As the person writing a release, I want the `changelog-entry` skill to say
    what a good lead, body and summary look like, with a worked example, so
    that the rules the gate cannot check are still written down.
33. As the person lifting or adding a standing limitation, I want to be told to
    edit `/docs/known-limitations` in the same PR, so that the page stays true.
34. As an agent writing release notes, I want the format and the refusals to be
    precise, so that I can write a file that passes on the first try.

## Implementation Decisions

### D1. The file's shape

Frontmatter, then sections. The frontmatter is:

```yaml
version: "0.5.0"          # bare semver; must match the file name
title: The command, anywhere   # the release's name, shown on the site and in RSS
date: 2026-11-20
status: draft             # draft | published
summary: "One sentence, at most 200 characters."
requirements: "macOS 13+ · Apple Silicon"
```

Today's `product`, `milestone` and `title: "LongClaw x.y.z release notes"`
fields are dropped. The site's release titles move into `title`.

The body is `##` sections, in this order, each present only when it has
content: *Before you update*, *New*, *Improved*, *Fixed*, *Security*, *Known
limitations*. A removal or a change in behaviour is written under New. There
is no Removed, Changed or Updating section, and no prose outside sections.

A change is one list item:

```markdown
- **Zoom the window.** ⌘+, ⌘− and ⌘0 zoom from 50% to 200%, and the level is remembered. (LC-258c)
```

That is a bold lead ending in a full stop, a body, and optionally one ticket
key in parentheses at the end. A known limitation is a plain list item with no
lead requirement and no ticket.

### D2. What the check enforces, and what review enforces

The release-notes module parses a file and refuses:

- a frontmatter field missing, unknown, or of the wrong shape; a `version` that
  differs from the file name; a `status` other than `draft` or `published`
- a summary over 200 characters, or empty
- a section not in the list, a section out of order, or an empty section
- prose outside a section, or anything but list items inside one
- a change whose item does not open with a bold lead ending in a full stop, or
  has no body after the lead
- a change citing two or more tickets
- a cited ticket with no `.longclaw/tickets/<KEY>/` directory in the tree

A change may cite **zero or one** ticket, in any release. The older releases
are not backfilled, and a change with no ticket simply shows no reference.

**"One sentence" is a writing rule, not a check.** Counting sentences refuses
the very bullets that quote UI copy ending in a full stop, or name versions
like `0.3.1`. The `changelog-entry` skill states it with a right and a wrong
example, and review enforces it.

### D3. Draft and published

A file is written as `draft` and merged with the work. The release PR flips it
to `published`.

- The site and the RSS feed skip drafts, so a file merged mid-cycle does not
  publish a release whose download, tag and ticket links do not exist yet.
- The release script refuses to build the manifest or print the GitHub step
  from a draft.
- The update manifest is only ever built from a published file.

### D4. References

A change cites the ticket only. Pull requests are not recorded: one ticket is
often many PRs, and the ticket's own activity and the release's commit range
lead to the code.

A ticket reference links to the ticket **at the release's tag**:
`github.com/<repo>/blob/v<version>/.longclaw/tickets/<KEY>/ticket.md`. That link
cannot break when a ticket is renumbered, and it shows the ticket as it stood
when the release shipped. The site's hover title is `site.ref.ticket`.

The site and GitHub show the reference. The app shows none.

### D5. Known limitations

A release's *Known limitations* are only the ones it introduces, and the
section is optional. No release says "everything 0.x listed still applies".

Standing limitations live on a new docs page, `/docs/known-limitations`, which
is one Markdown file and one `DOCS_NAV` line. It is written once from today's
chain while v0.1.0 to v0.4.0 are rewritten, keeping only what still holds. A
release's limitations block on the site, and the GitHub body, link to it
with `site.limitations.link`, "All known limitations". The
page names what is missing plainly and must not oversell (website content
brief §6).

### D6. The release-notes module

A Node module in `apps/desktop/scripts/`, beside `update-manifest.mjs`, with
`--self-test` wired into `npm run verify`. It is a pure function of its inputs,
like the manifest module, so the gate can run all of it. It exposes:

- **parse**: file text to a release record, or a refusal naming the line and
  the rule
- **renderGitHub**: release record to the GitHub release body
- **renderManifest**: release record to the update manifest's `notes`
- a **check** entry that parses every file in `docs/release-notes/` and checks
  ticket existence against the tree

The website does its own rendering from the parsed record (D7), so the module
must be importable from the website build, or its parser shared with it. That
choice is the implementer's, as long as there is one parser.

### D7. longclaw.io/changelog

The `changelog` collection loads `docs/release-notes/` instead of
`apps/website/src/content/changelog/`, which is deleted. Its schema is the
frontmatter in D1. The page renders the record, not the Markdown body, because
a change with a bold lead and a reference needs one wrapper element.

Per release, in order: the version anchor and date, the title, the summary,
one labelled list per category (`release__group`, labels in the ordinary faint
mono, Security included), the reference after each body (`release__ref`), the
limitations block as a list with a link to `/docs/known-limitations`, then the
requirements line and *Release on GitHub* (`site.github`). The proposed CSS was
in the prototype's `<style id="proposed-site">`, now in the history (see below).

The RSS item carries the summary and the grouped changes as text.

### D8. The GitHub release body

Generated by `renderGitHub`, and `release-macos.mjs` prints
`gh release create … --notes-file` pointing at the generated body rather than
at the source file. The body is: the summary; each category as `##` with its
changes (lead, body, linked ticket); *Known limitations*, if any, and a link to
`/docs/known-limitations`; then two lines, `gh.full` and `gh.compare`. The
first release has no previous version, so it gets no compare line.

There is no Download and update section and no SHA-256: the DMG is the
release's asset, the checksum is on the site's download page, and the
requirements are in the file and on the changelog. The published v0.1.0 to
v0.4.0 release bodies are not re-edited.

### D9. The manifest's notes

`renderManifest` produces Markdown for the pane: the summary, then each
category as `##` with its **leads only**, except *Before you update*, which
keeps its body, because there the detail is the instruction. There are no
references and no limitations. Only the latest release's notes are carried;
someone two releases behind reads the latest.

The pane needs no way to tell these notes from the old prose. A pane built
with this change only ever shows a release newer than itself, and every such
release is in this format, so the new styles apply to `.upd-notes`
unconditionally. The update manifest's self-test refuses notes that are not
in the grouped shape.

### D10. The Updates pane

- **The title row.** The release title and date sit at the left of a row whose
  right end holds the one primary action for the state: *Update*, *Try again*
  after a failure, or *Restart to update* once downloaded. While downloading,
  the slot is empty, as today. After a failure, *Open the download page* is
  not the primary action: it stays beside the failure message, under the
  title. The progress bar, the failure message, the
  ready line and the held-restart reason stay as status text under the title,
  above the notes, so the notes can never cover them.
- **The notes box** grows with its content up to the space left in the
  settings section, then scrolls inside itself; the section does not scroll.
  The card ends where its content ends: a short release gives a short card
  with the automatic-check setting directly under it.
- **The notes box is a tab stop**, `tabIndex={0}` with `role="region"` and the
  aria-label `pane.notes.aria`, because WebKit cannot scroll a region from the
  keyboard unless it can be focused.
- **Full release notes** (`pane.fullNotes`) sits under the notes and opens
  longclaw.io/changelog at the release's anchor in the browser. It carries no
  `↗`; its title and aria-label say where it goes.
- **The star-count line is removed**, and the automatic-check note becomes
  "Once a day, and when the app opens."
- **Tab order**: Check now, the primary action, the notes, Full release notes,
  Check for updates automatically. `keyboard-focus-map.md` § Updates and the
  accessibility audit change with the pane.
- **Categories** render as the settings subheads do: faint mono uppercase
  labels. Security uses the same colour as the rest.

The copy is in `updates.ts`, as the ticket's copy deck settles it.

### D11. Rewriting v0.1.0 to v0.4.0

Each file is rewritten into D1's shape, marked `published`, with tickets cited
where one can be found and none where it cannot. The long prose is dropped
rather than moved to a blog post. Each release keeps the limitations it
introduced; the ones that still hold go to `/docs/known-limitations`.

## Testing Decisions

A good test here asserts what a reader sees or what a release refuses, through
the module's public functions, never its regexes.

- **The release-notes self-test** (in `verify`): a valid file round-trips to
  all three renderings; each refusal in D2 fires on a minimal bad file and
  names its rule; zero and one ticket pass and two fail; a summary of 200
  characters passes and 201 fails; a draft is skipped by the site loader's
  filter and refused by the release path; Before you update keeps its body in
  the manifest notes and the other categories do not; the GitHub body for a
  first release has no compare line. Prior art: `update-manifest.mjs
  --self-test`.
- **Every file in `docs/release-notes/` passes the check** in `verify`, so a
  malformed notes file cannot merge.
- **The update-manifest self-test** asserts the manifest's notes are in the
  grouped shape.
- **`UpdatesPane` tests** (vitest): the primary action is in the title row in
  each of the four states and absent while downloading; status text precedes
  the notes; the notes region is focusable and labelled; Full release notes
  opens the changelog URL for the version; no star-count line.
- **`a11y:audit`**: the Updates rows follow the new Tab order and the notes
  region is reachable and scrollable by keyboard. Run `--self-test` after
  changing the rows.
- **`site:verify`**, and a look at the changelog at phone width in both
  appearances, since layout faults on the site pass a green build.
- **Scene F's check**: 0.4.0's pane, with none of the new CSS, renders the
  first new-format notes acceptably. Done by eye on a built 0.4.0 against the
  next release's manifest.

## Out of Scope

- Re-editing the published v0.1.0 to v0.4.0 GitHub release bodies.
- Pull-request references anywhere.
- Notes for more than the latest release in the app.
- A `↗` or any other "leaves the app" convention; if wanted, it is its own
  ticket across every control that opens the browser.
- Release-notes terms in `CONTEXT.md`, which stays product-only.
- A blog post or other home for the dropped long prose.
- Localisation of release notes.

## Further Notes

- The prototype was `docs/ux/prototypes/LC-271h-Changelog-Format.html`. Its
  proposed CSS (`<style id="proposed">` for the app,
  `<style id="proposed-site">` for the website) was the starting point for
  D7 and D10. It was deleted at checklist step 6 (PR #223) and is in the
  history at `9b1dc19`.
- The decisions here extend the review recorded in the ticket on 2026-12-21,
  following a grilling session on 2026-12-22 that changed references (ticket
  only; zero or one; pinned to the tag), limitations (per release, plus a
  standing page), and the pane (title-row action for every state, scrolling
  notes, card that fits its content, Before you update keeps its body).
