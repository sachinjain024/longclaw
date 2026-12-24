// The /stats arithmetic (LC-216). Run with `npm --prefix apps/website test`,
// which `verify` runs too. Node strips the module's types on import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  changeLabel,
  history,
  knownVersion,
  orderedRange,
  parseCsv,
  releases,
  summarize,
  windowOf,
} from '../src/lib/usageStats.ts';

const CSV = `date,captured_at,tag,published_at,latest_json,app_tar_gz,dmg
2026-12-24,2026-12-24T00:15:00Z,v0.3.1,2026-09-22T13:53:09Z,57,9,6
2026-12-24,2026-12-24T00:15:00Z,v0.4.0,2026-11-20T13:37:09Z,73,4,5
2026-12-25,2026-12-25T00:15:00Z,v0.3.1,2026-09-22T13:53:09Z,58,9,6
2026-12-25,2026-12-25T00:15:00Z,v0.4.0,2026-11-20T13:37:09Z,76,5,5
2026-12-27,2026-12-27T00:15:00Z,v0.3.1,2026-09-22T13:53:09Z,58,9,6
2026-12-27,2026-12-27T00:15:00Z,v0.4.0,2026-11-20T13:37:09Z,80,5,6
2026-12-27,2026-12-27T00:15:00Z,v0.5.0,2026-12-25T10:00:00Z,2,1,0
`;

const snaps = parseCsv(CSV);
const hist = history(snaps);
const rels = releases(snaps);

test('a snapshot closes the day before it, and a missed day lands on the next', () => {
  assert.equal(hist.firstDay, '2026-12-24');
  assert.equal(hist.lastDay, '2026-12-26');
  const w = windowOf(hist, 'all');
  const { rows } = summarize(hist, w);
  assert.deepEqual(
    rows.map((r) => [r.day, r.opens, r.updates]),
    [
      ['2026-12-24', 4, 1],
      ['2026-12-25', 0, 0],
      ['2026-12-26', 6, 1], // v0.4.0 +4, and v0.5.0 counted from zero
    ]
  );
});

test('one snapshot is no history yet', () => {
  const one = history(parseCsv(CSV.split('\n').slice(0, 3).join('\n')));
  assert.equal(one.firstDay, null);
  assert.equal(windowOf(one, '30'), null);
});

test('a version filter narrows the totals to that release', () => {
  const w = windowOf(hist, 'all');
  assert.equal(summarize(hist, w, 'v0.4.0').summary.opens, 7);
});

test('an unknown version falls back to every version, with the same totals as no filter', () => {
  const version = knownVersion(rels, 'v9.9.9');
  assert.equal(version, '');
  const w = windowOf(hist, 'all');
  assert.deepEqual(summarize(hist, w, version).summary, summarize(hist, w).summary);
  assert.equal(knownVersion(rels, 'v0.4.0'), 'v0.4.0');
});

test('a custom range is ordered and clipped to the history', () => {
  assert.deepEqual(windowOf(hist, 'custom', '2026-12-30', '2026-12-01'), {
    start: '2026-12-24',
    end: '2026-12-26',
    days: 3,
  });
});

test('the change label says new only for a count after zero', () => {
  assert.deepEqual(changeLabel(null, true, 0), { text: 'unchanged', tone: 'flat' });
  assert.deepEqual(changeLabel(null, true, 3), { text: 'new', tone: 'up' });
  assert.deepEqual(changeLabel(0, true, 5), { text: 'unchanged', tone: 'flat' });
  assert.deepEqual(changeLabel(-20, true, 4), { text: '-20%', tone: 'down' });
  assert.deepEqual(changeLabel(15, true, 4), { text: '+15%', tone: 'up' });
  assert.deepEqual(changeLabel(14.6, true, 4), { text: '+15%', tone: 'up' });
  assert.deepEqual(changeLabel(null, false, 4), { text: '', tone: 'flat' });
});

test('a small change is not "unchanged": 1,000 to 1,004 is up <1%', () => {
  // Two consecutive 1-day windows: 1,000 opens, then 1,004.
  const rows = `date,captured_at,tag,published_at,latest_json,app_tar_gz,dmg
2026-12-01,2026-12-01T00:15:00Z,v1,2026-11-01T00:00:00Z,0,0,0
2026-12-02,2026-12-02T00:15:00Z,v1,2026-11-01T00:00:00Z,1000,0,0
2026-12-03,2026-12-03T00:15:00Z,v1,2026-11-01T00:00:00Z,2004,0,0
`;
  const h = history(parseCsv(rows));
  const { summary } = summarize(h, windowOf(h, 'custom', '2026-12-02', '2026-12-02'));
  assert.equal(summary.opens, 1004);
  assert.deepEqual(changeLabel(summary.opensChange, summary.hasPrevious, summary.opens), { text: 'up <1%', tone: 'up' });
  assert.deepEqual(changeLabel(-0.4, true, 996), { text: 'down <1%', tone: 'down' });
});

test('picked dates are ordered whichever end was moved', () => {
  assert.deepEqual(orderedRange('2026-12-24', '2026-12-26'), ['2026-12-24', '2026-12-26']);
  assert.deepEqual(orderedRange('2026-12-23', '2026-12-24'), ['2026-12-23', '2026-12-24']);
  assert.deepEqual(orderedRange('2026-12-26', '2026-12-23'), ['2026-12-23', '2026-12-26']);
});
