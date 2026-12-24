# The LongClaw website

The public site at **longclaw.io**: marketing home, product docs, CLI
reference, blog and changelog. Static output, deployed to GitHub Pages by
[`.github/workflows/website.yml`](../../.github/workflows/website.yml) on every
push to `main` that touches `apps/website/`.

It is a separate package from the desktop app, with its own `node_modules` and
lockfile, the same way `apps/desktop` is — the repository root is not an npm
workspace.

```sh
npm --prefix apps/website ci

npm run site:dev        # localhost:4321
npm run site:build      # → apps/website/dist
npm run site:preview    # serve the built output
npm run site:verify     # astro check + build — what CI runs
```

## Why Astro

The site is content first: three content collections and a handful of laid-out
pages. Astro renders them to static HTML with no client framework, ships script
only where a page actually needs it (the two tours, the theme toggle, the copy
buttons, the docs rail), and gives Markdown content collections a typed schema.
That last part matters more than it sounds — it is what lets a new docs page,
blog post or release note be *one file*, which is the shape both a human and an
agent can add without touching layout code.

## Where things are

```text
apps/website/
├── public/                 CNAME, favicon, web manifest — copied verbatim
└── src/
    ├── content/            everything writable
    │   ├── docs/           one .mdx per docs page ('index' is /docs)
    │   └── blog/           one .mdx per post
    ├── content.config.ts   the schema for all three; the changelog's loader
    ├── lib/
    │   ├── site.ts         copy, links, and both navigations
    │   ├── releases.ts     the changelog's releases, and their inline Markdown
    │   ├── format.ts       date and anchor formatting
    │   └── og.ts           social cards, drawn at build time
    ├── components/
    │   ├── product/        the recreated app UI (window, board, tours)
    │   └── …               mark, buttons, header, footer, callouts, trees
    ├── layouts/            BaseLayout (head + SEO), DocsLayout
    ├── pages/              routes, feeds, robots.txt, generated images
    └── styles/
        ├── tokens/         verbatim from the Claude Design export
        ├── global.css      site chrome and prose
        └── product.css     the recreated product visuals
```

## The rules this site is built to

**Design tokens are copied, not invented.** `src/styles/tokens/` is a
transcription of the "LongClaw Website" design system exported to
`docs/ux/prototypes/website-and-docs/`. To change a colour, spacing step or
type size, change it in the design system and re-transcribe. Nothing outside
`tokens/` should introduce a raw colour.

**No raster product imagery.** The board, list, ticket panel, command palette,
file trees and terminal blocks are HTML and CSS built from those tokens — see
`components/product/`. That is what makes them theme-aware, crisp at any DPI,
and a few kilobytes instead of a few hundred. The owl mark is traced vector
geometry (`components/Mark.astro`), not the brand PNG. The only rasters the
site emits are the social card and the Apple touch icon, and both are generated
at build time from the same geometry.

**One exception lives outside the site: the repository README's hero image.**
GitHub strips the CSS this window is built from, so `assets/readme/hero.png`
carries it there instead: the home page's `AppWindow` on its Board stage, in
the light appearance at 2×, captured by `scripts/readme-hero.mjs`. There is no
dark variant: at README size the dark render's secondary text is too faint to
read. It is generated from this package and never hand-taken, so it cannot show
a UI the site does not. Run `npm run readme:hero` when `components/product/` or
the tokens change, and commit the image with the change.

**Fonts are self-hosted.** The design system's token file imports IBM Plex from
Google Fonts; this site does not. A page whose whole claim is that nothing
leaves your machine should not open a third-party connection to draw its own
headline.

**One third-party script, and only one.** `BaseLayout.astro` loads Umami
(`cloud.umami.is`) for page analytics in production builds. It measures the
website; the app carries none of it, so `No telemetry` on the home page is still
a statement about the app.

Clicks are counted by attribute, not by script: `data-umami-event` names the
event and `data-umami-event-location` says which button it was. The events are
`Download clicked`, `View on GitHub clicked` and `Contact email clicked`. Give a
new Download or GitHub button the same names, or its clicks go uncounted.

**Honesty constraints.** Nothing on the site may promise what the release behind
`SITE.download` does not do: no sync, teams, accounts or billing, no Windows,
Linux or Intel build, no custom themes, no hard deletion. Terminals left that
list when LC-291a shipped them, but no release up to 0.4.0 carries them: until
`SITE.download` is one that does, the site does not offer them. The build is
signed and notarized as of 0.1.0 (LC-47), so first launch is one dialog — say
that, and do not promise none. **And the app is no longer network-free**: 0.2.0
makes one optional, identifier-free check for a newer LongClaw (LC-256a, ADR
0014). The home page still says **`Fully offline`**, and that is the settled
decision (2026-09-20): the badge is a claim about *features*, and it comes off
the day a feature requires a connection — not for a check that downloads nothing
until you press a button, and that every feature behaves identically without. It
was briefly changed to `Works offline` and changed back. What may not be said is
anything about *traffic*: the promise is *no information*, never *no network*,
and a sentence claiming the app makes no request at all is a false claim, not a
strong one. These come from
[`docs/design/website-content-brief.md`](../../docs/design/website-content-brief.md) §6.

**`/roadmap` is designed but unpublished.** It is absent from both navigations,
excluded from the sitemap, disallowed in `robots.txt`, and carries a `noindex`.
Linking to it from anywhere is the decision to publish it.

**`/stats` is an unlisted internal dashboard** (LC-216). It is absent from both
navigations and the sitemap, carries a `noindex`, and loads no Umami, so our
own visits are not counted. Unlike `/roadmap` it is **not** in `robots.txt`:
that file is public, and listing the path there would advertise it. Unlisted is
not private — anyone with the URL can open it, and the CSV it reads
(`SITE.statsCsv`, the `stats` branch) is public in the repo. It draws everything
in the browser, so it is as fresh as the last daily snapshot without a rebuild.

## Agent skills

Four first-party skills in [`.agents/skills/`](../../.agents/skills/) cover the
routine work here. They carry the rules this site is built to, and the defects
a green build does not catch. Use them rather than working from memory.

| Skill | For |
|---|---|
| `website-change` | Layout, components, styles, copy, SEO, navigation |
| `product-docs` | A page under `/docs` |
| `changelog-entry` | A release entry on `/changelog` |
| `roadmap-update` | The roadmap, and the decision to publish it |

## Adding content

### A documentation page

1. Add `src/content/docs/<slug>.mdx` with `title`, `description`, `eyebrow`,
   and optionally `navLabel`.
2. Add an entry to `DOCS_NAV` in `src/lib/site.ts` at the right point in the
   reading order.

That is all — the route, the sidebar entry, the on-this-page rail, the
previous/next links, the breadcrumb and the structured data all derive from
those two things.

### A blog post

Add `src/content/blog/<slug>.mdx` with `title`, `description`, `date` and
`author`. The index, the RSS feed and the post's own social card follow. Set
`draft: true` to keep it out of all three.

### A release note

There is no changelog file in this package. `/changelog` and its RSS feed are
rendered from the release notes themselves, `docs/release-notes/vX.Y.Z.md`,
read through the one parser in `apps/desktop/scripts/release-notes.mjs` that
also renders the GitHub release body and the update manifest (LC-271h). Write
the release in that file, in the format its header describes, and the site
follows on the next build:

- A file the parser refuses fails the site build, the same refusal
  `npm run verify` gives.
- A file with `status: draft` is left off the page and the feed. The release
  PR flips it to `published`, which is what publishes it here.
- Releases render newest version first, and the version is the anchor
  (`#v0-1-0`). A change's ticket links to the ticket at the release's tag.
- A release lists only the limitations it introduces. The ones that stand
  across releases are on `/docs/known-limitations`, which every release's
  limitations link to; a release that adds or lifts one edits that page.

## SEO

Per-page `title`, `description` and canonical; Open Graph and Twitter cards
with a generated image; JSON-LD (`SoftwareApplication` and `WebSite` on the
home page, `TechArticle` + `BreadcrumbList` in docs, `BlogPosting` on posts);
`sitemap-index.xml`; `robots.txt`; RSS for both the blog and the changelog.

## Deployment

GitHub Pages, built by Actions, served at the apex domain `longclaw.io`.

**The custom domain is a repository setting, not `public/CNAME`.** When Pages
builds from a workflow it ignores the `CNAME` file in the artifact — that file
is only read by the legacy branch-based build. The file is kept because it
still records the intent and would take effect if the source ever changed, but
the setting under **Settings → Pages → Custom domain** is what governs. Getting
this wrong is not subtle: with no domain set, Pages serves the site at
`/longclaw/` while the build assumes `base: '/'`, so every asset and link 404s.

The build uses `base: '/'` and every internal link is written root-relative. If
the site ever has to live at a project path, `base` in `astro.config.mjs` is the
one thing to change.

Setting it up from scratch:

1. Enable Pages with the **GitHub Actions** source.
2. Set the custom domain to `longclaw.io`.
3. At the DNS host, point the apex at GitHub Pages — an `ALIAS`/`ANAME` to
   `sachinjain024.github.io`, or four `A` records:

   ```text
   185.199.108.153
   185.199.109.153
   185.199.110.153
   185.199.111.153
   ```

   Optionally a `CNAME` for `www` to `sachinjain024.github.io`.
4. Once DNS resolves, GitHub issues the certificate; then tick **Enforce
   HTTPS**. Until DNS resolves the domain is set but unreachable, which is
   expected rather than broken.
