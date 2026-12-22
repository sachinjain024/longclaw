import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { fileURLToPath } from 'node:url';
import { z } from 'astro/zod';
// The one release-notes parser, shared with the release script (spec D6).
import { check, published } from '../../desktop/scripts/release-notes.mjs';

/**
 * Three collections back the site's writable surfaces. Docs, blog posts and
 * release notes are files, edited the way LongClaw's own tickets
 * are — which is also what makes them cheap for an agent to add to.
 */

const docs = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/docs' }),
  schema: z.object({
    title: z.string(),
    /** Meta description and the page's lead paragraph. */
    description: z.string(),
    /** Sidebar label, when it should differ from the title. */
    navLabel: z.string().optional(),
    /** Small uppercase mono label above the h1. */
    eyebrow: z.string(),
  }),
});

const blog = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    author: z.string(),
    draft: z.boolean().default(false),
  }),
});

/**
 * The changelog is not a collection of its own files: it is the release notes,
 * `docs/release-notes/vX.Y.Z.md`, read through the one parser the GitHub body
 * and the update manifest are rendered by (LC-271h, spec D6 and D7). A file
 * that parser refuses fails the build, and a draft is left out (D3), so a
 * release appears here only once it can be downloaded.
 */
const RELEASE_NOTES = fileURLToPath(new URL('../../../docs/release-notes/', import.meta.url));
const TICKETS = fileURLToPath(new URL('../../../.longclaw/tickets/', import.meta.url));

const change = z.object({
  lead: z.string(),
  body: z.string(),
  ticket: z.string().nullable(),
});

const changelog = defineCollection({
  loader: {
    name: 'release-notes',
    load: async ({ store, parseData, watcher }) => {
      const { records, refusals } = check({ notesDir: RELEASE_NOTES, ticketsDir: TICKETS });
      if (refusals.length > 0) {
        throw new Error(`docs/release-notes is refused:\n  ${refusals.join('\n  ')}`);
      }
      store.clear();
      for (const record of published(records)) {
        const id = record.version;
        store.set({ id, data: await parseData({ id, data: record }) });
      }
      watcher?.add(RELEASE_NOTES);
    },
  },
  schema: z.object({
    /** Bare version, e.g. "0.1.0". The `v` prefix is presentation. */
    version: z.string(),
    title: z.string(),
    date: z.coerce.date(),
    status: z.literal('published'),
    /** One sentence, shown under the title and in the feed. */
    summary: z.string(),
    requirements: z.string(),
    /** The categories present, in their one order (Before you update first). */
    categories: z.array(
      z.object({ id: z.string(), heading: z.string(), changes: z.array(change) })
    ),
    /** This release's own limitations; the standing ones are on /docs/known-limitations. */
    limitations: z.array(z.string()),
  }),
});

export const collections = { docs, blog, changelog };
