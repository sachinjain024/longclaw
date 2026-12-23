import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { getCollection } from 'astro:content';
// The one release-notes module (LC-271h, spec D6): the ticket link and the
// standing list are the same URLs the GitHub release body uses.
import { KNOWN_LIMITATIONS_URL, REPO_URL, ticketUrl } from '../../../desktop/scripts/release-notes.mjs';

export { REPO_URL, ticketUrl };

/** The standing list, root-relative so a local preview follows it. */
export const KNOWN_LIMITATIONS_PATH = new URL(KNOWN_LIMITATIONS_URL).pathname;

/** The GitHub release for a version: its DMG and its assets. */
export function releaseUrl(version: string): string {
  return `${REPO_URL}/releases/tag/v${version}`;
}

/**
 * Every published release, newest first. Drafts never reach the collection.
 * Ordered by version, not date: 0.3.0 and 0.3.1 shipped the same day.
 */
export async function releases() {
  const parts = (v: string) => v.split('.').map(Number);
  const newer = (a: string, b: string) => {
    const [x, y] = [parts(a), parts(b)];
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  };
  return (await getCollection('changelog')).sort((a, b) => newer(a.data.version, b.data.version));
}

/*
 * A lead, a body, a summary or a limitation is one line of inline Markdown —
 * code spans, emphasis, a link. It is rendered by the same Markdown processor
 * Astro renders every page with, not by a second hand-rolled one, and the
 * paragraph it wraps the line in is unwrapped, because the page places it.
 */
let processor: ReturnType<typeof createMarkdownProcessor> | undefined;

export async function inline(markdown: string): Promise<string> {
  processor ??= createMarkdownProcessor();
  const { code } = await (await processor).render(markdown);
  return code.trim().replace(/^<p>([\s\S]*)<\/p>$/, '$1');
}

/** The same line as plain text, for the RSS feed's description. */
export async function plain(markdown: string): Promise<string> {
  return (await inline(markdown))
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
