// Run with: node --test .github/scripts/release-stats.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, rowsFromReleases, parseCsv, merge, toCsv } from './release-stats.mjs';

const now = new Date('2026-12-25T00:15:42.123Z');
const releases = [
  {
    tag_name: 'v0.4.0',
    published_at: '2026-11-20T13:37:09Z',
    draft: false,
    assets: [
      { name: 'latest.json', download_count: 73 },
      { name: 'LongClaw_0.4.0_aarch64.app.tar.gz', download_count: 4 },
      { name: 'LongClaw_0.4.0_aarch64.app.tar.gz.sig', download_count: 1 },
      { name: 'LongClaw_0.4.0_aarch64.dmg', download_count: 5 },
    ],
  },
  { tag_name: 'v0.1.0', published_at: '2026-09-15T00:22:04Z', draft: false, assets: [{ name: 'LongClaw_0.1.0_aarch64.dmg', download_count: 2 }] },
  { tag_name: 'v0.5.0', published_at: null, draft: true, assets: [{ name: 'latest.json', download_count: 0 }] },
];

test('classify counts the three signals and ignores signatures', () => {
  assert.equal(classify('latest.json'), 'latest_json');
  assert.equal(classify('LongClaw_0.4.0_aarch64.app.tar.gz'), 'app_tar_gz');
  assert.equal(classify('LongClaw_0.4.0_aarch64.dmg'), 'dmg');
  assert.equal(classify('LongClaw_0.4.0_aarch64.app.tar.gz.sig'), null);
});

test('rows skip drafts, order by publish date, and stamp the UTC date', () => {
  const rows = rowsFromReleases(releases, now);
  assert.deepEqual(rows.map((r) => r.tag), ['v0.1.0', 'v0.4.0']);
  assert.deepEqual(rows[1], {
    date: '2026-12-25',
    captured_at: '2026-12-25T00:15:42Z',
    tag: 'v0.4.0',
    published_at: '2026-11-20T13:37:09Z',
    latest_json: 73,
    app_tar_gz: 4,
    dmg: 5,
  });
});

test('a re-run on the same date replaces that date and keeps the rest', () => {
  const day1 = rowsFromReleases(releases, new Date('2026-12-24T00:15:00Z'));
  const day2 = rowsFromReleases(releases, now);
  const once = merge(merge([], day1), day2);
  const twice = merge(once, day2);
  assert.equal(twice.length, 4);
  assert.deepEqual(twice, once);
});

test('the CSV round-trips', () => {
  const rows = rowsFromReleases(releases, now);
  const parsed = parseCsv(toCsv(rows));
  assert.deepEqual(parsed, rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)]))));
});

test('an unexpected header is refused rather than silently rewritten', () => {
  assert.throws(() => parseCsv('date,tag\n2026-12-25,v0.4.0\n'), /Unexpected CSV header/);
});
