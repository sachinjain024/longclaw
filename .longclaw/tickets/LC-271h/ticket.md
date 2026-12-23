---
format: longclaw.ticket/v1
id: 0db27047-fd19-4715-b90a-6df1111c2aa5
key: LC-271h
title: Improve the contents of ChangeLog that we show in the app
status: done
priority: p1
labels:
  - ready-for-agent
type: chore
estimate: "3"
created_at: 2026-09-23T06:38:58.743Z
updated_at: 2026-12-23T07:45:36.287Z
---

- Right now they are very verbose
- Figure out the right structure like Features, Bug-Fixes, Security Fixes, etc
- Then add bullet points with relevant references wherever applicable

**Scope:** the format on all three places a release is read — longclaw.io/changelog, the GitHub release body, and the app's *Settings → Updates* pane. Today each gets it differently: the site has a second, hand-written bullet list; the GitHub release is `docs/release-notes/vX.md` pasted whole, frontmatter and repository-relative links included; and the pane shows that whole prose file above the Update button.

The review of the prototype, `docs/ux/prototypes/LC-271h-Changelog-Format.html`, settled on 2026-12-21, and a grilling session on 2026-12-22 revised it. The decisions and the copy deck below are what ships; the spec, `docs/specs/LC-271h-changelog-format.md`, is recorded as a reference and carries the detail. The prototype was brought in line with the revision, and the closing checklist item deleted it; it is in the history at `9b1dc19`.

## Review decisions

Settled 2026-12-21 over three rounds on the prototype, and revised 2026-12-22 in a grilling session. One line per ask; a line marked *(2026-12-22)* is new or replaces what the first review said.

**A · The one file**

- The categories are New, Improved, Fixed and Security. A removal or a change in behaviour is written under New. There is no Removed or Changed section.
- Before you update stays, and only when the reader must do something before updating. In the app it is the first category under the summary.
- A bullet is a bold lead and one sentence. *(2026-12-22)* The check enforces the structure only — a bold lead ending in a full stop, a body, an optional ticket. "One sentence" is a writing rule the `changelog-entry` skill states with a worked example, and review enforces it.
- The long prose is dropped. It is not collapsed on GitHub, and it is not moved to a blog post. The file has no Updating section, because nothing else rendered it.
- *(2026-12-22)* The file records the ticket only, never the pull request, and a bullet cites zero or one ticket, in any release. Older releases are not backfilled. Two tickets on one bullet is refused; a cited ticket must exist in the tree.
- *(2026-12-22)* Frontmatter carries `status: draft | published`. The site and RSS skip drafts, the release script refuses one, and the release PR flips it.
- *(2026-12-22)* The summary is required, one sentence, and the check refuses one over 200 characters.
- *(2026-12-22)* A release's Known limitations are only the ones it introduces, and the section is optional. Nothing says "everything 0.x listed still applies".
- *(2026-12-22)* Standing limitations live on a new docs page, `/docs/known-limitations`, written in this ticket from today's chain. Every release's limitations, on the site and on GitHub, link to it. A PR that adds or lifts a standing limitation edits the page.
- *(2026-12-22)* The release-notes vocabulary — release notes, category, lead — is defined in the spec and the skill. `CONTEXT.md` stays product-only.

**B · longclaw.io/changelog**

- Grouped: one labelled list per category, not one list with a tag on each row.
- The one-sentence summary stays between the title and the lists.
- The faint mono reference stays. It is the ticket only. *(2026-12-22)* It links to the ticket at the release's tag, `blob/v{version}/…`, not at `main`.
- Known limitations are a list, not one mid-dotted line, *(2026-12-22)* followed by a link to the standing list.

**C · The GitHub release**

- No Download and update section, and no SHA-256. The DMG stays a release asset, the checksum stays on the site's download page, and requirements stay in the file and on the changelog.
- The long prose is left out of GitHub too.
- Do not re-edit the published v0.1.0 to v0.4.0 GitHub release bodies.
- *(2026-12-22)* The footer is two lines, `gh.full` then `gh.compare`. The first release has no compare line.

**D · The app's Updates pane**

- Leads only. The sentence stays on the site and on GitHub. *(2026-12-22)* The exception is Before you update, which shows its lead and its sentence, because there the detail is the instruction.
- Known limitations stay off this pane. They are the website's.
- Only the latest release's notes, even when you are two behind. The website is where every release is written up.
- Full release notes stays, and it opens longclaw.io in the browser. *(2026-12-22)* It carries no `↗`.
- Update sits on the row with the release title, at the right. *(2026-12-22)* So does the primary action of every state: Try again after a failure, Restart to update once downloaded, nothing while downloading. The progress bar, the failure message with Open the download page, the ready line and the held-restart reason stay as status text under the title, above the notes.
- *(2026-12-22, replaces "the notes take only the space left")* The notes box grows with its content up to the space left in the settings section, then scrolls inside itself; the section does not scroll. The card ends where its content ends.
- *(2026-12-22)* The notes box is a tab stop, `role="region"`, labelled `pane.notes.aria`.
- *(2026-12-22)* The pane does not tell new notes from old prose. A pane built with this change only shows a newer release, which is always in the new format, so the grouped styles apply to `.upd-notes` unconditionally; the manifest self-test guards the shape.
- The star-count line is removed. The automatic-check note is shortened to "Once a day, and when the app opens."

**E · Releases of every shape**

- A release with one category still shows that category's label.
- Security uses the same label colour as the other categories.
- Before you update sits under the summary, as the first category.

**F · An older app reads the new notes**

- The pane that ships today, with none of the new CSS, is acceptable for one release. The headings come through as plain bold lines, and the notes are the leads only.

**G · References**

- The site and GitHub show the ticket only, linked to the ticket file at the release's tag.
- The app hides references.

**Keyboard.** *(2026-12-22)* Tab in the pane becomes Check now, then the primary action on the title row, then the notes, then Full release notes, then Check for updates automatically. `docs/design/prototype/keyboard-focus-map.md` § Updates and the accessibility audit still describe the pane that ships, so they change with checklist 5.2, when the pane does.

## Copy deck

Settled 2026-12-21, with rows added or changed on 2026-12-22 marked so. Every user-facing string the prototype put on screen or read out, including the neighbours that already ship, so the new lines can be judged against them. `{name}` placeholders are filled at render. The release bullets themselves are not copy: they come from the release-notes file. Changed against what ships today: `cat.before` (new), `cat.new` (new), `cat.improved` (new), `cat.fixed` (new), `cat.security` (new), `site.github` (new), `site.ref.ticket` (new), `site.limitations.link` (new, 2026-12-22), `gh.full` (new), `gh.compare` (new), `pane.notes.aria` (new, 2026-12-22), `pane.fullNotes` (new), `pane.fullNotes.aria` (new), `pane.fullNotes.title` (new), `pane.download` (changed), `pane.retry` (moved, 2026-12-22), `pane.restart` (moved, 2026-12-22), `pane.automaticNote` (changed), `pane.starNote` (changed), `pane.fullNotes.failed` (new, 2026-12-23), `pane.downloadPage.failed` (new, 2026-12-23), `pane.open.failed` (new, 2026-12-23).

| Id | Kind | Where | Text |
|---|---|---|---|
| `cat.before` | section heading | File, site, GitHub, app — first, and only when something has to be done before updating. In the app it keeps its sentence (2026-12-22). | Before you update |
| `cat.new` | section heading | File, site, GitHub, app | New |
| `cat.improved` | section heading | File, site, GitHub, app | Improved |
| `cat.fixed` | section heading | File, site, GitHub, app | Fixed |
| `cat.security` | section heading | File, site, GitHub, app — the same label colour as the other categories | Security |
| `cat.limitations` | section heading | File, GitHub; the bordered block's label on the site. Not in the app. | Known limitations |
| `site.limitations.link` | link | Changelog, last row of a release's limitations block; GitHub, after Known limitations (2026-12-22) | All known limitations |
| `site.eyebrow` | eyebrow | Changelog page, above the h1 | Changelog |
| `site.h1` | page title | Changelog page | What changed |
| `site.lead` | lead | Changelog page, under the h1 | Every release, in order. Version numbers are anchors. |
| `site.requirements` | note | Changelog, under each release | Requirements: {requirements} |
| `site.github` | link | Changelog, beside the requirements line | Release on GitHub |
| `site.ref.ticket` | title | Changelog, hover on a ticket reference such as LC-258c; it opens the ticket at the release's tag | Ticket {key}, in the repository |
| `site.rss` | link | Changelog, foot of the page | RSS feed |
| `gh.full` | footer link | GitHub release, second-last line (2026-12-22: its own line) | Full changelog: [longclaw.io/changelog]({siteUrl}) |
| `gh.compare` | footer link | GitHub release, last line; left out for the first release (2026-12-22) | Every commit: [v{prev}…v{version}]({compareUrl}) |
| `settings.title` | panel title | Settings panel header | Project settings |
| `settings.file` | chip | Settings panel header | longclaw.yaml |
| `settings.close` | aria-label | Settings panel close button | Close settings |
| `settings.closeTitle` | title | Settings panel close button | Close · Esc |
| `settings.navLabel` | aria-label | Settings side nav | Settings sections |
| `nav.general` | nav row | Settings side nav | General |
| `nav.theme` | nav row | Settings side nav | Theme |
| `nav.labels` | nav row | Settings side nav | Labels |
| `nav.properties` | nav row | Settings side nav | Properties |
| `nav.status` | nav row | Settings side nav | Status fields |
| `nav.shortcuts` | nav row | Settings side nav | Shortcuts |
| `nav.commandLine` | nav row | Settings side nav | Command line |
| `nav.updates` | nav row | Settings side nav | Updates |
| `nav.agents` | nav row | Settings side nav | Agents |
| `nav.danger` | nav row | Settings side nav | Danger zone |
| `nav.available` | visually hidden | Settings nav, beside the Updates dot | An update is available |
| `nav.note` | note | Foot of the settings nav | stored in longclaw.yaml |
| `pane.version` | heading | Updates pane, top | LongClaw {current} |
| `pane.last` | note | Updates pane, under the version | Last checked 2 minutes ago |
| `pane.check` | button | Updates pane, top right | Check now |
| `pane.availableTitle` | heading | Updates pane, the available-update card | {version} is available |
| `pane.availableDate` | note | Updates pane, under the card's title | Released {date} |
| `pane.notes.aria` | aria-label | Updates pane, the scrolling notes region (2026-12-22) | Release notes for {version} |
| `pane.fullNotes` | button | Updates pane, under the notes | Full release notes |
| `pane.fullNotes.aria` | aria-label | Updates pane, the Full release notes button | Full release notes for {version}, on longclaw.io |
| `pane.fullNotes.title` | title | Updates pane, hover on Full release notes | Opens longclaw.io in your browser |
| `pane.download` | button | Updates pane, right end of the release title row | Update |
| `pane.retry` | button | Updates pane, right end of the title row after a failure (moved 2026-12-22; ships today under the notes) | Try again |
| `pane.restart` | button | Updates pane, right end of the title row once downloaded (moved 2026-12-22; ships today under the notes) | Restart to update |
| `pane.fullNotes.failed` | refusal | Updates pane, beside Full release notes when macOS would not open the browser; Rust's rejection, shown as it is, the address from `update::CHANGELOG_DISPLAY` (new, 2026-12-23) | macOS would not open the release notes. Visit longclaw.io/changelog in your browser. |
| `pane.downloadPage.failed` | refusal | Updates pane, beside Open the download page when macOS would not open the browser; Rust's rejection, shown as it is, the address from `update::DOWNLOAD_PAGE_DISPLAY`. It ships in 0.4.0's Rust but was never shown (new, 2026-12-23) | macOS would not open the download page. Visit longclaw.io in your browser. |
| `pane.open.failed` | refusal | Updates pane, beside either browser press when the rejection is not Rust's own (a fault below the command); names no address, so the address stays spelled once, in Rust (new, 2026-12-23) | Couldn’t open the browser. |
| `pane.automaticLabel` | checkbox label | Updates pane, foot | Check for updates automatically |
| `pane.automaticNote` | note | Updates pane, foot, under the automatic-check checkbox | Once a day, and when the app opens. |
| `pane.starNote` | note | Not shown. It shipped under the automatic-check note; the review removes that line. | The star count is fetched the same way, at most once a day, and sends nothing about you or your projects. |

## Checklist

- [x] 1. Prototype and review the format on all three surfaces (blocked by: none) <!-- longclaw:item=ck_c680778c -->
- [x] 1.1 Build docs/ux/prototypes/LC-271h-Changelog-Format.html: the source format, longclaw.io/changelog, the GitHub release body, the app's Updates pane, the states and edges, and the reference style <!-- longclaw:item=ck_99d41468 -->
- [x] 1.2 Review it and record the decisions and the settled copy deck in this ticket <!-- longclaw:item=ck_591f5457 -->
- [x] 1.3 Write the format as a spec, docs/specs/LC-271h-changelog-format.md, and record it with ticket reference <!-- longclaw:item=ck_0e5a28d4 -->
- [x] 2. One structured source for every release (blocked by: 1) <!-- longclaw:item=ck_cfacebab -->
- [x] 2.1 Define the release-notes format (spec D1): frontmatter version, title, date, status (draft | published), summary (one sentence, ≤200 characters), requirements; sections Before you update (only when needed), New, Improved, Fixed, Security, Known limitations (optional, this release's only); a change is a bold lead, one sentence, and zero or one ticket. A removal or a behaviour change is New. No Updating section. <!-- longclaw:item=ck_f9f654e9 -->
- [x] 2.2 A release-notes module with --self-test in verify (spec D2, D6): parse; refuse an unknown, empty or out-of-order section, a malformed change, two tickets on one change, a ticket not in the tree, and a summary over 200 characters; render for GitHub and the update manifest; check every file in docs/release-notes <!-- longclaw:item=ck_00a8e992 -->
- [x] 2.3 Rewrite v0.1.0 to v0.4.0 into the format, published, citing a ticket where one exists; keep each release's own limitations and resolve the 'still applies' chain into /docs/known-limitations <!-- longclaw:item=ck_097b1125 -->
- [x] 3. longclaw.io/changelog (blocked by: 2) <!-- longclaw:item=ck_a9a83943 -->
- [x] 3.1 Load the changelog from docs/release-notes and retire the hand-derived entries in apps/website/src/content/changelog <!-- longclaw:item=ck_e14cedc2 -->
- [x] 3.2 Render the summary, grouped categories, the ticket reference pinned to the release tag, limitations as a list with the link to the standing list, and requirements; skip drafts; carry the same in the RSS feed <!-- longclaw:item=ck_b05305ae -->
- [x] 3.3 Update the changelog-entry skill and the website README; site:verify, and check the page at phone width in both appearances <!-- longclaw:item=ck_cf5b8530 -->
- [x] 3.4 Write /docs/known-limitations, the standing list, and add it to DOCS_NAV; it must not oversell (content brief §6) <!-- longclaw:item=ck_cbf78584 -->
- [x] 4. The GitHub release (blocked by: 2) <!-- longclaw:item=ck_b289f50f -->
- [x] 4.1 Generate the release body from the file: summary, categories, limitations with the link to the standing list, ticket links pinned to the tag, then gh.full and gh.compare on their own lines (no compare line for the first release). No Download and update section and no SHA-256. <!-- longclaw:item=ck_ecc65da3 -->
- [x] 4.2 Point release-macos.mjs at the generated body for new releases, and refuse a draft. Leave the published v0.1.0 to v0.4.0 GitHub bodies as they are. <!-- longclaw:item=ck_96a26862 -->
- [x] 5. The app's Updates pane (blocked by: 2) <!-- longclaw:item=ck_b7ccb74f -->
- [x] 5.1 Compact manifest notes: summary, categories under it, leads only except Before you update (lead and sentence), the latest release only, no limitations, no references; update-manifest self-test refuses notes not in the grouped shape <!-- longclaw:item=ck_31575a4f -->
- [x] 5.2 The pane (spec D10): the primary action of every state on the title row, status text under the title; the notes a scrolling role=region tab stop that grows to the space left and no further; the card fits its content; categories in the ordinary label colour; Full release notes opens the browser, no ↗; drop the star-count line, shorten the automatic-check note; strings in updates.ts; tests, keyboard-focus-map and a11y:audit <!-- longclaw:item=ck_652bca8c -->
- [x] 5.3 Check that 0.4.0's pane, which renders the next release's notes, still reads them well <!-- longclaw:item=ck_c24c4e43 -->
- [x] 6. Close: delete docs/ux/prototypes/LC-271h-Changelog-Format.html, move its README entry into the past-prototypes paragraph naming the commit that added it, run the gate, and mark the ticket done (blocked by: 3, 4, 5) <!-- longclaw:item=ck_516ce80f -->
- [ ] 7.1 #219 Nit: the fraction parts of the float and sexagesimal frontmatter patterns don't allow _, so a bare 1.5_0 or 1:20.5_0 is read as text where a YAML 1.1 loader reads a number (release-notes.mjs:118-120) <!-- longclaw:item=ck_7ac42e73 -->
- [ ] 7.2 #221 Optional: built-from is written after a successful build but never cleared before one starts, so a rebuild that fails at the DMG step leaves an old built-from beside a new .app, and the refusal's 'check out <old sha>' advice would notarize the new app with the old DMG and --target; rmSync it before the build step (release-macos.mjs:260-266) <!-- longclaw:item=ck_4ac2f593 -->

## Ticket References

<!-- longclaw:reference
id: ref_32c2b834
path: docs/specs/LC-271h-changelog-format.md
added_at: 2026-12-22T10:43:35.613Z
added_by:
  type: agent
  id: claude-code
  name: Claude Code
-->
[LC-271h-changelog-format.md](../../../docs/specs/LC-271h-changelog-format.md)
<!-- /longclaw:reference -->

## Activity

<!-- longclaw:event
id: evt_bf7cdfbb
kind: create
occurred_at: 2026-09-23T06:38:58.743Z
actor:
  type: human
  id: local
-->
### You created this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2c6d1587
kind: update
occurred_at: 2026-12-20T07:19:12.309Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: todo
    to: in_progress
  - field: checklist.ck_c680778c.added
    to: "1. Prototype and review the format on all three surfaces (blocked by: none)"
  - field: checklist.ck_99d41468.added
    to: "1.1 Build docs/ux/prototypes/LC-271h-Changelog-Format.html: the source format, longclaw.io/changelog, the GitHub release body, the app's Updates pane, the states and edges, and the reference style"
  - field: checklist.ck_591f5457.added
    to: 1.2 Review it; record the decisions and the settled copy deck in this ticket, then delete the prototype
  - field: checklist.ck_0e5a28d4.added
    to: 1.3 Write the format as a spec, docs/specs/LC-271h-changelog-format.md, and record it with ticket reference
  - field: checklist.ck_cfacebab.added
    to: "2. One structured source for every release (blocked by: 1)"
  - field: checklist.ck_f9f654e9.added
    to: "2.1 Define the release-notes format: frontmatter (version, title, date, summary, requirements) and fixed sections New, Improved, Fixed, Security, Known limitations; one bullet per change with a bold lead and its references"
  - field: checklist.ck_00a8e992.added
    to: "2.2 A release-notes module with --self-test in verify: parse, refuse an unknown or empty section and a bullet with no reference, and render for the site, GitHub and the update manifest"
  - field: checklist.ck_097b1125.added
    to: 2.3 Rewrite v0.1.0 to v0.4.0 into the format, keeping the known limitations whole
  - field: checklist.ck_a9a83943.added
    to: "3. longclaw.io/changelog (blocked by: 2)"
  - field: checklist.ck_e14cedc2.added
    to: 3.1 Load the changelog from docs/release-notes and retire the hand-derived entries in apps/website/src/content/changelog
  - field: checklist.ck_b05305ae.added
    to: 3.2 Render the summary, the category groups, linked references, limitations and requirements; carry the same in the RSS feed
  - field: checklist.ck_cf5b8530.added
    to: 3.3 Update the changelog-entry skill and the website README; site:verify, and check the page at phone width in both appearances
  - field: checklist.ck_b289f50f.added
    to: "4. The GitHub release (blocked by: 2)"
  - field: checklist.ck_ecc65da3.added
    to: "4.1 Generate the release body: no frontmatter, absolute links, the categories, and a Download and update section with the DMG's sha256"
  - field: checklist.ck_96a26862.added
    to: 4.2 Point release-macos.mjs's gh release create at the generated body; with approval, re-edit the v0.1.0 to v0.4.0 releases on GitHub
  - field: checklist.ck_b7ccb74f.added
    to: "5. The app's Updates pane (blocked by: 2)"
  - field: checklist.ck_31575a4f.added
    to: "5.1 Compact manifest notes: summary and categorized bullets, no long prose; update-manifest self-test"
  - field: checklist.ck_652bca8c.added
    to: 5.2 Style the categories in the pane and link the full notes on longclaw.io; strings in updates.ts; tests and a11y:audit
  - field: checklist.ck_c24c4e43.added
    to: 5.3 Check that 0.4.0's pane, which renders the next release's notes, still reads them well
  - field: checklist.ck_516ce80f.added
    to: "6. Close: remove the prototype's README entry, run the gate, and mark the ticket done (blocked by: 3, 4, 5)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e4481ceb
kind: update
occurred_at: 2026-12-20T07:28:35.478Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Prototype for review: docs/ux/prototypes/LC-271h-Changelog-Format.html. Seven scenes (the file, the site, GitHub, the Updates pane, releases of every shape, an older app, references) plus the copy deck. Implementation waits on the review.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1e13045d
kind: update
occurred_at: 2026-12-20T07:28:41.724Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_99d41468.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ea7f8a7c
kind: update
occurred_at: 2026-12-21T00:40:34.307Z
actor:
  type: agent
  id: grok
  name: Grok
changes:
  - field: description
  - field: checklist.ck_f9f654e9.text
    from: "2.1 Define the release-notes format: frontmatter (version, title, date, summary, requirements) and fixed sections New, Improved, Fixed, Security, Known limitations; one bullet per change with a bold lead and its references"
    to: "Define the release-notes format: frontmatter (version, title, date, summary, requirements); sections Before you update (only when needed), New, Improved, Fixed, Security, Known limitations; a bullet is a bold lead, one sentence, and both the ticket and the pull request. A removal or a behaviour change is New. No Updating section."
-->
### Grok updated this ticket

Review settled. Decisions and the copy deck are in the ticket.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d6003141
kind: update
occurred_at: 2026-12-21T00:40:43.702Z
actor:
  type: agent
  id: grok
  name: Grok
changes:
  - field: checklist.ck_f9f654e9.text
    from: "Define the release-notes format: frontmatter (version, title, date, summary, requirements); sections Before you update (only when needed), New, Improved, Fixed, Security, Known limitations; a bullet is a bold lead, one sentence, and both the ticket and the pull request. A removal or a behaviour change is New. No Updating section."
    to: "2.1 Define the release-notes format: frontmatter (version, title, date, summary, requirements); sections Before you update (only when needed), New, Improved, Fixed, Security, Known limitations; a bullet is a bold lead, one sentence, and both the ticket and the pull request. A removal or a behaviour change is New. No Updating section."
-->
### Grok updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_fa1ef071
kind: update
occurred_at: 2026-12-21T00:40:43.721Z
actor:
  type: agent
  id: grok
  name: Grok
changes:
  - field: checklist.ck_b05305ae.text
    from: 3.2 Render the summary, the category groups, linked references, limitations and requirements; carry the same in the RSS feed
    to: 3.2 Render the summary, grouped categories, the ticket reference, limitations as a list, and requirements; carry the same in the RSS feed
-->
### Grok updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_dbdc5dc2
kind: update
occurred_at: 2026-12-21T00:40:43.821Z
actor:
  type: agent
  id: grok
  name: Grok
changes:
  - field: checklist.ck_ecc65da3.text
    from: "4.1 Generate the release body: no frontmatter, absolute links, the categories, and a Download and update section with the DMG's sha256"
    to: "4.1 Generate the release body from the file: summary, categories, limitations, ticket links only, then the full-changelog and compare links. No Download and update section and no SHA-256."
-->
### Grok updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a67b35f9
kind: update
occurred_at: 2026-12-21T00:40:43.841Z
actor:
  type: agent
  id: grok
  name: Grok
changes:
  - field: checklist.ck_96a26862.text
    from: 4.2 Point release-macos.mjs's gh release create at the generated body; with approval, re-edit the v0.1.0 to v0.4.0 releases on GitHub
    to: 4.2 Point release-macos.mjs at the generated body for new releases. Leave the published v0.1.0 to v0.4.0 GitHub bodies as they are.
-->
### Grok updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ff8f8a9c
kind: update
occurred_at: 2026-12-21T00:40:43.922Z
actor:
  type: agent
  id: grok
  name: Grok
changes:
  - field: checklist.ck_31575a4f.text
    from: "5.1 Compact manifest notes: summary and categorized bullets, no long prose; update-manifest self-test"
    to: "5.1 Compact manifest notes: summary, categories under it, leads only, the latest release only, no limitations; the notes fit the pane so the section does not scroll; update-manifest self-test"
-->
### Grok updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_6e771b0f
kind: update
occurred_at: 2026-12-21T00:40:43.942Z
actor:
  type: agent
  id: grok
  name: Grok
changes:
  - field: checklist.ck_652bca8c.text
    from: 5.2 Style the categories in the pane and link the full notes on longclaw.io; strings in updates.ts; tests and a11y:audit
    to: 5.2 Style categories in the ordinary label colour, put Update on the title row, link Full release notes in the browser, drop the star-count line, shorten the automatic-check note; strings in updates.ts; tests and a11y:audit
-->
### Grok updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_38ed206c
kind: update
occurred_at: 2026-12-21T00:42:29.929Z
actor:
  type: agent
  id: grok
  name: Grok
changes:
  - field: description
  - field: checklist.ck_591f5457.checked
    from: "false"
    to: "true"
  - field: checklist.ck_591f5457.text
    from: 1.2 Review it; record the decisions and the settled copy deck in this ticket, then delete the prototype
    to: 1.2 Review it and record the decisions and the settled copy deck in this ticket
  - field: checklist.ck_829316e6.added
    to: "7. Delete docs/ux/prototypes/LC-271h-Changelog-Format.html and move its README entry into the past-prototypes paragraph, naming the commit that added the file (blocked by: 6)"
-->
### Grok updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_aa989d2a
kind: update
occurred_at: 2026-12-22T10:43:11.711Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket

Grilling session, 2026-12-22: references are ticket-only (zero or one, pinned to the tag), notes carry draft/published, limitations are per release plus a standing docs page, and the Updates pane gets a title-row action for every state and a scrolling notes region. Decisions marked (2026-12-22) in the description; the spec is docs/specs/LC-271h-changelog-format.md.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_34746d3a
kind: update
occurred_at: 2026-12-22T10:43:22.257Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f9f654e9.text
    from: "2.1 Define the release-notes format: frontmatter (version, title, date, summary, requirements); sections Before you update (only when needed), New, Improved, Fixed, Security, Known limitations; a bullet is a bold lead, one sentence, and both the ticket and the pull request. A removal or a behaviour change is New. No Updating section."
    to: "2.1 Define the release-notes format (spec D1): frontmatter version, title, date, status (draft | published), summary (one sentence, ≤200 characters), requirements; sections Before you update (only when needed), New, Improved, Fixed, Security, Known limitations (optional, this release's only); a change is a bold lead, one sentence, and zero or one ticket. A removal or a behaviour change is New. No Updating section."
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_54fc5f37
kind: update
occurred_at: 2026-12-22T10:43:22.277Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_00a8e992.text
    from: "2.2 A release-notes module with --self-test in verify: parse, refuse an unknown or empty section and a bullet with no reference, and render for the site, GitHub and the update manifest"
    to: "2.2 A release-notes module with --self-test in verify (spec D2, D6): parse; refuse an unknown, empty or out-of-order section, a malformed change, two tickets on one change, a ticket not in the tree, and a summary over 200 characters; render for GitHub and the update manifest; check every file in docs/release-notes"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3296cd7d
kind: update
occurred_at: 2026-12-22T10:43:22.301Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_097b1125.text
    from: 2.3 Rewrite v0.1.0 to v0.4.0 into the format, keeping the known limitations whole
    to: 2.3 Rewrite v0.1.0 to v0.4.0 into the format, published, citing a ticket where one exists; keep each release's own limitations and resolve the 'still applies' chain into /docs/known-limitations
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_391d8475
kind: update
occurred_at: 2026-12-22T10:43:22.322Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b05305ae.text
    from: 3.2 Render the summary, grouped categories, the ticket reference, limitations as a list, and requirements; carry the same in the RSS feed
    to: 3.2 Render the summary, grouped categories, the ticket reference pinned to the release tag, limitations as a list with the link to the standing list, and requirements; skip drafts; carry the same in the RSS feed
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1e90d93a
kind: update
occurred_at: 2026-12-22T10:43:22.354Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ecc65da3.text
    from: "4.1 Generate the release body from the file: summary, categories, limitations, ticket links only, then the full-changelog and compare links. No Download and update section and no SHA-256."
    to: "4.1 Generate the release body from the file: summary, categories, limitations with the link to the standing list, ticket links pinned to the tag, then gh.full and gh.compare on their own lines (no compare line for the first release). No Download and update section and no SHA-256."
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_00b7b3c9
kind: update
occurred_at: 2026-12-22T10:43:22.372Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_96a26862.text
    from: 4.2 Point release-macos.mjs at the generated body for new releases. Leave the published v0.1.0 to v0.4.0 GitHub bodies as they are.
    to: 4.2 Point release-macos.mjs at the generated body for new releases, and refuse a draft. Leave the published v0.1.0 to v0.4.0 GitHub bodies as they are.
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c25a0f80
kind: update
occurred_at: 2026-12-22T10:43:22.394Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_31575a4f.text
    from: "5.1 Compact manifest notes: summary, categories under it, leads only, the latest release only, no limitations; the notes fit the pane so the section does not scroll; update-manifest self-test"
    to: "5.1 Compact manifest notes: summary, categories under it, leads only except Before you update (lead and sentence), the latest release only, no limitations, no references; update-manifest self-test refuses notes not in the grouped shape"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_901e3c79
kind: update
occurred_at: 2026-12-22T10:43:22.417Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_652bca8c.text
    from: 5.2 Style categories in the ordinary label colour, put Update on the title row, link Full release notes in the browser, drop the star-count line, shorten the automatic-check note; strings in updates.ts; tests and a11y:audit
    to: "5.2 The pane (spec D10): the primary action of every state on the title row, status text under the title; the notes a scrolling role=region tab stop that grows to the space left and no further; the card fits its content; categories in the ordinary label colour; Full release notes opens the browser, no ↗; drop the star-count line, shorten the automatic-check note; strings in updates.ts; tests, keyboard-focus-map and a11y:audit"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f9b03d4c
kind: update
occurred_at: 2026-12-22T10:43:22.437Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_516ce80f.text
    from: "6. Close: remove the prototype's README entry, run the gate, and mark the ticket done (blocked by: 3, 4, 5)"
    to: "6. Close: delete docs/ux/prototypes/LC-271h-Changelog-Format.html, move its README entry into the past-prototypes paragraph naming the commit that added it, run the gate, and mark the ticket done (blocked by: 3, 4, 5)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5e65eeeb
kind: update
occurred_at: 2026-12-22T10:43:22.460Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_829316e6.removed
    from: "7. Delete docs/ux/prototypes/LC-271h-Changelog-Format.html and move its README entry into the past-prototypes paragraph, naming the commit that added the file (blocked by: 6)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c065cfa6
kind: update
occurred_at: 2026-12-22T10:43:25.429Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_cbf78584.added
    to: 3.4 Write /docs/known-limitations, the standing list, and add it to DOCS_NAV; it must not oversell (content brief §6)
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_70cc2dfc
kind: update
occurred_at: 2026-12-22T10:43:28.024Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_cbf78584.moved
    from: "21"
    to: "13"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_86c57d82
kind: update
occurred_at: 2026-12-22T10:43:35.613Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: references.ref_32c2b834.added
    to: LC-271h-changelog-format.md
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a8d4918a
kind: update
occurred_at: 2026-12-22T10:43:35.637Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: labels
    from: ""
    to: ready-for-agent
  - field: checklist.ck_0e5a28d4.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b75d452b
kind: update
occurred_at: 2026-12-22T10:47:42.009Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c680778c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_78a4b092
kind: update
occurred_at: 2026-12-22T13:10:55.250Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_f9f654e9.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_2e1faea0
kind: update
occurred_at: 2026-12-22T13:10:55.272Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_00a8e992.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_3c59902d
kind: update
occurred_at: 2026-12-22T13:10:55.293Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_097b1125.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1f80249e
kind: update
occurred_at: 2026-12-22T13:10:55.313Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_cfacebab.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e3f92c94
kind: comment
occurred_at: 2026-12-22T13:23:21.204Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code commented

For 3.4 (/docs/known-limitations): the "still applies" chain, resolved in step 2 (PR #219), when v0.1.0 to v0.4.0 were rewritten to carry only their own limitations. Confirm each line against the app before publishing it.

Still holds:
- macOS 13+ on Apple Silicon only. No Intel, Windows or Linux build, so the updater is the same.
- No sync, teams or accounts. No custom themes. No hard deletion of tickets.
- Removing an attachment keeps its bytes recoverable, and there is no purge yet (LC-276x is in progress).
- The longclaw command has no --version, and nothing in the app removes the link it makes.
- A start date is stored but appears on no card, row or ordering.
- There is no Skip this version.
- Projects past the ninth have no ⌘ chord.
- The star count is drawn only at 50 stars and above.
- A failed install holds the download in memory until you quit.
- The admin prompt for installing the command has not been tried on every kind of Mac (LC-288d and LC-289y are open).

Dropped:
- "The app cannot open links in a browser": lifted in 0.3.0, when the GitHub control opened the browser.
- "The safer update starts with the next one": it applied only to the 0.3.1 to 0.4.0 update.
- "No terminals": terminals are on main (LC-291a) but in no released download yet. The site describes them only once a release carries them (AGENTS.md), so the page should neither claim nor deny them beyond what the download it describes ships.
- "Agents create tickets through the CLI, not in the app": a design boundary (ADR 0011), not a limitation. 3.4 decides whether the page mentions it.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_07eb1b84
kind: update
occurred_at: 2026-12-22T14:18:47.679Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_7ac42e73.added
    to: "7.1 #219 Nit: the fraction parts of the float and sexagesimal frontmatter patterns don't allow _, so a bare 1.5_0 or 1:20.5_0 is read as text where a YAML 1.1 loader reads a number (release-notes.mjs:118-120)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_320d76ae
kind: update
occurred_at: 2026-12-23T02:18:01.576Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_e14cedc2.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_1e81ee62
kind: update
occurred_at: 2026-12-23T02:18:01.609Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b05305ae.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_10d161a4
kind: update
occurred_at: 2026-12-23T02:18:01.635Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_cf5b8530.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_b56d6d2b
kind: update
occurred_at: 2026-12-23T02:18:01.656Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_cbf78584.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_5b27ea4a
kind: update
occurred_at: 2026-12-23T02:18:01.692Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_a9a83943.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_a19b02e3
kind: update
occurred_at: 2026-12-23T02:55:43.666Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_ecc65da3.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_ff3cb5c3
kind: update
occurred_at: 2026-12-23T02:55:43.690Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_96a26862.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_d798600b
kind: update
occurred_at: 2026-12-23T02:55:43.713Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b289f50f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_03114aba
kind: update
occurred_at: 2026-12-23T03:27:44.745Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_4ac2f593.added
    to: "7.2 #221 Optional: built-from is written after a successful build but never cleared before one starts, so a rebuild that fails at the DMG step leaves an old built-from beside a new .app, and the refusal's 'check out <old sha>' advice would notarize the new app with the old DMG and --target; rmSync it before the build step (release-macos.mjs:260-266)"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_e79ec23d
kind: update
occurred_at: 2026-12-23T04:05:46.213Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_31575a4f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_9e754b90
kind: update
occurred_at: 2026-12-23T04:05:46.240Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_652bca8c.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c12ebdb5
kind: update
occurred_at: 2026-12-23T04:05:46.265Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_c24c4e43.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_0d9dbc73
kind: update
occurred_at: 2026-12-23T04:05:46.290Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: checklist.ck_b7ccb74f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_c7f1d6b9
kind: update
occurred_at: 2026-12-23T04:32:55.437Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_f8fa3b3e
kind: update
occurred_at: 2026-12-23T04:42:52.989Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_91cb1077
kind: update
occurred_at: 2026-12-23T05:09:49.243Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: description
  - field: checklist.ck_516ce80f.checked
    from: "false"
    to: "true"
-->
### Claude Code updated this ticket

Step 6: deleted docs/ux/prototypes/LC-271h-Changelog-Format.html (in the history at 9b1dc19), moved its README entry into the past-prototypes paragraph, and repointed the spec and this description at the history. Gate green. Status left as is: 7.1 and 7.2 are still open, so closing is the user's call.
<!-- /longclaw:event -->

<!-- longclaw:event
id: evt_8ac599e2
kind: update
occurred_at: 2026-12-23T07:45:36.287Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
changes:
  - field: status
    from: in_progress
    to: done
-->
### Claude Code updated this ticket
<!-- /longclaw:event -->
