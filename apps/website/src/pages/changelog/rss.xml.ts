import rss from '@astrojs/rss';
import { versionAnchor } from '../../lib/format';
import { plain, releases } from '../../lib/releases';
import { SITE, SITE_URL } from '../../lib/site';

/*
 * One item per published release, carrying what the page carries as text: the
 * summary, then each category with its changes (LC-271h, spec D7). Drafts are
 * never in the collection, so a release reaches the feed only once it ships.
 */
export async function GET() {
  const items = await Promise.all(
    (await releases()).map(async ({ data }) => {
      const lines = [await plain(data.summary)];
      for (const category of data.categories) {
        lines.push('', category.heading);
        for (const change of category.changes) {
          const ref = change.ticket ? ` (${change.ticket})` : '';
          lines.push(`- ${await plain(change.lead)} ${await plain(change.body)}${ref}`);
        }
      }
      return {
        title: `v${data.version} — ${data.title}`,
        description: lines.join('\n'),
        pubDate: data.date,
        // The page serves at /changelog/; the anchor goes after the slash.
        link: `/changelog/#${versionAnchor(data.version)}`,
      };
    })
  );

  return rss({
    title: `${SITE.name} changelog`,
    description: 'Every LongClaw release, in order.',
    site: SITE_URL,
    items,
    trailingSlash: false,
    customData: '<language>en</language>',
  });
}
