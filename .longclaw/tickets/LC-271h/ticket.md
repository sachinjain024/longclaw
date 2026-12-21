---
format: longclaw.ticket/v1
id: 0db27047-fd19-4715-b90a-6df1111c2aa5
key: LC-271h
title: Improve the contents of ChangeLog that we show in the app
status: in_progress
priority: p1
type: chore
estimate: "3"
created_at: 2026-09-23T06:38:58.743Z
updated_at: 2026-12-21T00:42:29.929Z
---

- Right now they are very verbose
- Figure out the right structure like Features, Bug-Fixes, Security Fixes, etc
- Then add bullet points with relevant references wherever applicable

**Scope:** the format on all three places a release is read — longclaw.io/changelog, the GitHub release body, and the app's *Settings → Updates* pane. Today each gets it differently: the site has a second, hand-written bullet list; the GitHub release is `docs/release-notes/vX.md` pasted whole, frontmatter and repository-relative links included; and the pane shows that whole prose file above the Update button.

The review of [`docs/ux/prototypes/LC-271h-Changelog-Format.html`](../../../docs/ux/prototypes/LC-271h-Changelog-Format.html) settled on 2026-12-21. The decisions and the copy deck below are what ships. The prototype stays in the tree until the last checklist item deletes the file and points the README at the commit that added it.

## Review decisions

Settled 2026-12-21, over three rounds on the prototype. One line per ask.

**A · The one file**

- The categories are New, Improved, Fixed and Security. A removal or a change in behaviour is written under New. There is no Removed or Changed section.
- Before you update stays, and only when the reader must do something before updating. In the app it is the first category under the summary.
- A bullet is a bold lead and one sentence.
- The long prose is dropped. It is not collapsed on GitHub, and it is not moved to a blog post. The file has no Updating section, because nothing else rendered it.
- The file records the ticket key and the pull-request number. The site and GitHub show the ticket only. The app shows no reference.

**B · longclaw.io/changelog**

- Grouped: one labelled list per category, not one list with a tag on each row.
- The one-sentence summary stays between the title and the lists.
- The faint mono reference stays. It is the ticket only.
- Known limitations are a list, not one mid-dotted line.

**C · The GitHub release**

- No Download and update section, and no SHA-256. The DMG stays a release asset, the checksum stays on the site's download page, and requirements stay in the file and on the changelog.
- The long prose is left out of GitHub too.
- Do not re-edit the published v0.1.0 to v0.4.0 GitHub release bodies.

**D · The app's Updates pane**

- Leads only. The sentence stays on the site and on GitHub.
- Known limitations stay off this pane. They are the website's.
- Only the latest release's notes, even when you are two behind. The website is where every release is written up.
- Full release notes stays, and it opens longclaw.io in the browser.
- Update sits on the row with the release title, at the right.
- The notes take only the space left in the settings section, so that section does not scroll. What does not fit is on longclaw.io.
- The star-count line is removed. The automatic-check note is shortened to "Once a day, and when the app opens."

**E · Releases of every shape**

- A release with one category still shows that category's label.
- Security uses the same label colour as the other categories.
- Before you update sits under the summary, as the first category.

**F · An older app reads the new notes**

- The pane that ships today, with none of the new CSS, is acceptable for one release. The headings come through as plain bold lines, and the notes are the leads only.

**G · References**

- The site and GitHub show the ticket only, linked to the ticket file in the repository.
- The app hides references.

**Keyboard.** Tab in the pane becomes Check now, then Update on the title row, then Full release notes, then Check for updates automatically. `docs/design/prototype/keyboard-focus-map.md` § Updates and the accessibility audit still describe the pane that ships, so they change with checklist 5.2, when the pane does.

## Copy deck

Settled. Every user-facing string the prototype put on screen or read out, including the neighbours that already ship, so the new lines can be judged against them. `{name}` placeholders are filled at render. The release bullets themselves are not copy: they come from the release-notes file. Changed against what ships today: `cat.before` (new), `cat.new` (new), `cat.improved` (new), `cat.fixed` (new), `cat.security` (new), `site.github` (new), `site.ref.ticket` (new), `site.ref.pr` (new), `gh.full` (new), `gh.compare` (new), `pane.fullNotes` (new), `pane.fullNotes.aria` (new), `pane.fullNotes.title` (new), `pane.download` (changed), `pane.automaticNote` (changed), `pane.starNote` (changed).

| Id | Kind | Where | Text |
|---|---|---|---|
| `cat.before` | section heading | File, site, GitHub, app — first, and only when something has to be done before updating | Before you update |
| `cat.new` | section heading | File, site, GitHub, app | New |
| `cat.improved` | section heading | File, site, GitHub, app | Improved |
| `cat.fixed` | section heading | File, site, GitHub, app | Fixed |
| `cat.security` | section heading | File, site, GitHub, app — the same label colour as the other categories | Security |
| `cat.limitations` | section heading | File, GitHub; the bordered block's label on the site. Not in the app. | Known limitations |
| `site.eyebrow` | eyebrow | Changelog page, above the h1 | Changelog |
| `site.h1` | page title | Changelog page | What changed |
| `site.lead` | lead | Changelog page, under the h1 | Every release, in order. Version numbers are anchors. |
| `site.requirements` | note | Changelog, under each release | Requirements: {requirements} |
| `site.github` | link | Changelog, beside the requirements line | Release on GitHub |
| `site.ref.ticket` | title | Changelog, hover on a ticket reference such as LC-258c | Ticket {key}, in the repository |
| `site.ref.pr` | title | Not shown. The review links the ticket only. | Pull request #{pr} on GitHub |
| `site.rss` | link | Changelog, foot of the page | RSS feed |
| `gh.full` | footer link | GitHub release, last line | Full changelog: [longclaw.io/changelog]({siteUrl}) |
| `gh.compare` | footer link | GitHub release, last line | Every commit: [v{prev}…v{version}]({compareUrl}) |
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
| `pane.fullNotes` | button | Updates pane, under the notes | Full release notes |
| `pane.fullNotes.aria` | aria-label | Updates pane, the Full release notes button | Full release notes for {version}, on longclaw.io |
| `pane.fullNotes.title` | title | Updates pane, hover on Full release notes | Opens longclaw.io in your browser |
| `pane.download` | button | Updates pane, top right of the available-update card, on the row with the title | Update |
| `pane.automaticLabel` | checkbox label | Updates pane, foot | Check for updates automatically |
| `pane.automaticNote` | note | Updates pane, foot, under the automatic-check checkbox | Once a day, and when the app opens. |
| `pane.starNote` | note | Not shown. It shipped under the automatic-check note; the review removes that line. | The star count is fetched the same way, at most once a day, and sends nothing about you or your projects. |

## Checklist

- [ ] 1. Prototype and review the format on all three surfaces (blocked by: none) <!-- longclaw:item=ck_c680778c -->
- [x] 1.1 Build docs/ux/prototypes/LC-271h-Changelog-Format.html: the source format, longclaw.io/changelog, the GitHub release body, the app's Updates pane, the states and edges, and the reference style <!-- longclaw:item=ck_99d41468 -->
- [x] 1.2 Review it and record the decisions and the settled copy deck in this ticket <!-- longclaw:item=ck_591f5457 -->
- [ ] 1.3 Write the format as a spec, docs/specs/LC-271h-changelog-format.md, and record it with ticket reference <!-- longclaw:item=ck_0e5a28d4 -->
- [ ] 2. One structured source for every release (blocked by: 1) <!-- longclaw:item=ck_cfacebab -->
- [ ] 2.1 Define the release-notes format: frontmatter (version, title, date, summary, requirements); sections Before you update (only when needed), New, Improved, Fixed, Security, Known limitations; a bullet is a bold lead, one sentence, and both the ticket and the pull request. A removal or a behaviour change is New. No Updating section. <!-- longclaw:item=ck_f9f654e9 -->
- [ ] 2.2 A release-notes module with --self-test in verify: parse, refuse an unknown or empty section and a bullet with no reference, and render for the site, GitHub and the update manifest <!-- longclaw:item=ck_00a8e992 -->
- [ ] 2.3 Rewrite v0.1.0 to v0.4.0 into the format, keeping the known limitations whole <!-- longclaw:item=ck_097b1125 -->
- [ ] 3. longclaw.io/changelog (blocked by: 2) <!-- longclaw:item=ck_a9a83943 -->
- [ ] 3.1 Load the changelog from docs/release-notes and retire the hand-derived entries in apps/website/src/content/changelog <!-- longclaw:item=ck_e14cedc2 -->
- [ ] 3.2 Render the summary, grouped categories, the ticket reference, limitations as a list, and requirements; carry the same in the RSS feed <!-- longclaw:item=ck_b05305ae -->
- [ ] 3.3 Update the changelog-entry skill and the website README; site:verify, and check the page at phone width in both appearances <!-- longclaw:item=ck_cf5b8530 -->
- [ ] 4. The GitHub release (blocked by: 2) <!-- longclaw:item=ck_b289f50f -->
- [ ] 4.1 Generate the release body from the file: summary, categories, limitations, ticket links only, then the full-changelog and compare links. No Download and update section and no SHA-256. <!-- longclaw:item=ck_ecc65da3 -->
- [ ] 4.2 Point release-macos.mjs at the generated body for new releases. Leave the published v0.1.0 to v0.4.0 GitHub bodies as they are. <!-- longclaw:item=ck_96a26862 -->
- [ ] 5. The app's Updates pane (blocked by: 2) <!-- longclaw:item=ck_b7ccb74f -->
- [ ] 5.1 Compact manifest notes: summary, categories under it, leads only, the latest release only, no limitations; the notes fit the pane so the section does not scroll; update-manifest self-test <!-- longclaw:item=ck_31575a4f -->
- [ ] 5.2 Style categories in the ordinary label colour, put Update on the title row, link Full release notes in the browser, drop the star-count line, shorten the automatic-check note; strings in updates.ts; tests and a11y:audit <!-- longclaw:item=ck_652bca8c -->
- [ ] 5.3 Check that 0.4.0's pane, which renders the next release's notes, still reads them well <!-- longclaw:item=ck_c24c4e43 -->
- [ ] 6. Close: remove the prototype's README entry, run the gate, and mark the ticket done (blocked by: 3, 4, 5) <!-- longclaw:item=ck_516ce80f -->
- [ ] 7. Delete docs/ux/prototypes/LC-271h-Changelog-Format.html and move its README entry into the past-prototypes paragraph, naming the commit that added the file (blocked by: 6) <!-- longclaw:item=ck_829316e6 -->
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
