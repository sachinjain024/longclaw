---
name: changelog-entry
description: Add or revise a release entry on longclaw.io/changelog. Use when a LongClaw version ships, when release notes change and the published changelog needs to follow, or when the user asks to write up what changed in a release.
---

A release is written up once, in `docs/release-notes/vX.Y.Z.md`, and read in
three places: longclaw.io/changelog (and its RSS feed), the GitHub release
body, and the app's *Settings → Updates* pane. All three are rendered from that
one file by `apps/desktop/scripts/release-notes.mjs` (LC-271h, spec
`docs/specs/LC-271h-changelog-format.md`). **There is no second changelog file
to write**: the site reads the release notes directly, and the old
`apps/website/src/content/changelog/` is gone.

**Read [`apps/website/README.md`](../../../apps/website/README.md)** for the
content model and the rules the site is built to.

## Vocabulary

- **Release notes**: the one file per version. Not "changelog entry" and not
  "release body", which are renderings of it.
- **Category**: one of *Before you update*, *New*, *Improved*, *Fixed*,
  *Security*, always in that order. *Known limitations* is a section, not a
  category.
- **Lead**: the bold opening of a change, and the whole of what the app shows
  for it. The sentence after it is the **body**.
- **Summary**: the one sentence under the release title.
- **Standing limitation**: one that holds across releases, listed on
  `/docs/known-limitations`. A release's own known limitations are only the
  ones it introduces.

## The file

```markdown
---
version: "0.5.0"
title: The command, anywhere
date: 2026-11-20
status: draft
summary: "One sentence, at most 200 characters."
requirements: "macOS 13+ · Apple Silicon"
---

## New

- **Zoom the window.** ⌘+, ⌘− and ⌘0 zoom from 50% to 200%, and the level is remembered. (LC-258c)

## Known limitations

- A limitation this release introduces, as a plain item with no ticket.
```

- Sections appear only when they have content. *Before you update* is there
  only when the reader must do something before updating.
- A removal or a change in behaviour goes under **New**. There is no Removed,
  Changed or Updating section, and no prose outside a section.
- A change cites **zero or one** ticket, in parentheses at the end. Never a
  pull request.

`npm run verify` runs `release-notes.mjs --check`, and the site build runs the
same parser, so a file it refuses fails both. It refuses structure: an unknown,
empty or out-of-order section, a change with no bold lead ending in a full stop
or no body, two tickets, a ticket not in `.longclaw/tickets/`, a summary over
200 characters, a version that differs from the file name.

## What the check cannot see

**A change is one sentence after its lead.** The check cannot count sentences
(UI copy and version numbers end in full stops), so review enforces it.

Right:

```markdown
- **A failed update keeps the app you had.** The new version is unpacked beside the installed one and swapped in a single step, so a failure leaves yours in place. (LC-267r)
```

Wrong — two sentences, and the lead says what was built rather than what the
reader can now do:

```markdown
- **Added bundle_replace.** The update is now atomic. It uses RENAME_SWAP on APFS. (LC-267r)
```

- **The lead stands alone.** The app shows only the leads, so each must make
  sense without its body: "Zoom the window.", not "Zoom.".
- **User-visible changes only.** A refactor with no observable effect is not a
  change.
- **What it does, not what was built.**
- **The summary is one sentence** a skimmer can stop at.
- No marketing adjectives, no emoji, no exclamation marks.

## Known limitations

A release lists only the limitations **it introduces**; never "everything 0.x
listed still applies". A limitation that will hold across releases also goes on
`apps/website/src/content/docs/known-limitations.mdx`, and a release that lifts
one takes it off that page **in the same PR**. Every release's limitations on
the site and on GitHub link to that page. It must not oversell (website content
brief §6): name what is missing plainly.

## Do not publish ahead of the release

**A release must not appear on the site before it can be downloaded.** Every
Download CTA points at `SITE.download`; a changelog row for a version that is
not behind it makes the page a liar, and its ticket links point at a tag that
does not exist yet.

`status` is the switch. Write the file as `draft` and merge it with the work:
the site and the feed skip drafts, and `npm run release:macos` refuses one
before it builds anything — no build, no notarization, no update manifest and
no `gh release create` step. What must wait for the artefact is the release
PR's **merge**, which is what puts the release on the site — not the flip. In
order:

1. On the release branch, flip `status` to `published`, commit, and push. The
   script refuses a working tree with anything uncommitted.
2. Run `npm run release:macos` from that branch's pushed head, and publish the
   GitHub release with the `gh release create` it prints. It passes `--target`
   with the commit that was built, so the tag lands on the release branch and
   not on the head of `main`, which does not have the release's commits yet.
3. In the same release PR, put the `.dmg` in `apps/website/public/downloads/`
   and move `SITE.download`.
4. Before the release PR merges, check that the GitHub release is published
   and its `.dmg` matches the `sha256` the site states. If not, say so and stop
   — do not merge.

## Verify

```sh
node apps/desktop/scripts/release-notes.mjs --check
npm run site:verify
```

Then check the rendered page: the release appears newest first, the version
anchor resolves (`/changelog#v0-1-0`), each category is its own labelled list,
the ticket references open the ticket at the release's tag, the limitations
block ends with *All known limitations*, a draft is absent, and
`/changelog/rss.xml` carries the summary and the grouped changes. Look at it at
phone width in both appearances.
