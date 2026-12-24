/**
 * The arithmetic behind /stats (LC-216), kept apart from the page so it reads
 * as one place.
 *
 * Input is stats/github.csv from the `stats` branch, written once a day by
 * .github/workflows/release-stats.yml: one row per release per snapshot date,
 * each holding GitHub's running download totals for three assets. GitHub keeps
 * no history, so a day's figure is the change from one snapshot to the next.
 * A snapshot taken on day D (at 00:15 UTC) closes day D-1, so each change is
 * dated the day before its snapshot. A missed snapshot puts two days' change on
 * one day.
 */

export const DAY_MS = 86_400_000;

export interface Snapshot {
  date: string;
  capturedAt: string;
  tag: string;
  publishedAt: string;
  opens: number; // latest.json: the update check, the proxy for app opens
  updates: number; // .app.tar.gz: update downloads (installing is a separate press)
  dmg: number; // .dmg: manual downloads from the GitHub release page only
}

export interface DayRow {
  day: string;
  opens: number;
  updates: number;
  dmg: number;
}

interface Increment extends DayRow {
  tag: string;
}

export interface History {
  increments: Increment[];
  /** First and last day with a figure; null until there are two snapshots. */
  firstDay: string | null;
  lastDay: string | null;
  firstSnapshot: string | null;
}

export interface Window {
  start: string;
  end: string;
  days: number;
}

export interface Summary extends Window {
  opens: number;
  updates: number;
  avgOpens: number;
  peakOpens: number;
  peakDay: string;
  /** Unrounded percentage change against the same number of days just before; null when there is no such period or it was zero. */
  opensChange: number | null;
  updatesChange: number | null;
  hasPrevious: boolean;
}

export interface ReleaseRow {
  tag: string;
  published: string;
  opens: number;
  updates: number;
  dmg: number;
  opensPerDay: number | null;
}

export type Range = '7' | '30' | '90' | 'all' | 'custom';

export const iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
export const parseDay = (s: string): number => Date.parse(`${s}T00:00:00Z`);
export const shiftDay = (day: string, n: number): string => iso(parseDay(day) + n * DAY_MS);

const HEADER = ['date', 'captured_at', 'tag', 'published_at', 'latest_json', 'app_tar_gz', 'dmg'];

export function parseCsv(text: string): Snapshot[] {
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];
  const header = lines[0].trim().split(',');
  if (header.join(',') !== HEADER.join(',')) throw new Error(`Unexpected CSV header: ${lines[0]}`);
  const num = (v: string | undefined) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  return lines.slice(1).map((line) => {
    const c = line.trim().split(',');
    return {
      date: c[0],
      capturedAt: c[1],
      tag: c[2],
      publishedAt: c[3] ?? '',
      opens: num(c[4]),
      updates: num(c[5]),
      dmg: num(c[6]),
    };
  });
}

export function history(snaps: Snapshot[]): History {
  const dates = [...new Set(snaps.map((s) => s.date))].sort();
  if (dates.length === 0) return { increments: [], firstDay: null, lastDay: null, firstSnapshot: null };
  const firstSnapshot = dates[0];
  const byTag = new Map<string, Snapshot[]>();
  for (const s of snaps) byTag.set(s.tag, [...(byTag.get(s.tag) ?? []), s]);

  const increments: Increment[] = [];
  for (const [tag, list] of byTag) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    let prev: Snapshot | null = null;
    for (const s of list) {
      const day = shiftDay(s.date, -1);
      if (prev) {
        increments.push({
          day,
          tag,
          opens: Math.max(0, s.opens - prev.opens),
          updates: Math.max(0, s.updates - prev.updates),
          dmg: Math.max(0, s.dmg - prev.dmg),
        });
      } else if (s.date !== firstSnapshot) {
        // A release first seen after history began started from zero.
        increments.push({ day, tag, opens: s.opens, updates: s.updates, dmg: s.dmg });
      }
      prev = s;
    }
  }
  const twoOrMore = dates.length > 1;
  return {
    increments,
    firstDay: twoOrMore ? firstSnapshot : null,
    lastDay: twoOrMore ? shiftDay(dates[dates.length - 1], -1) : null,
    firstSnapshot,
  };
}

export function windowOf(
  h: History,
  range: Range,
  from?: string | null,
  to?: string | null
): Window | null {
  if (!h.firstDay || !h.lastDay) return null;
  let start: string;
  let end: string;
  if (range === 'custom' && from && to) {
    [start, end] = orderedRange(from, to);
  } else if (range === 'all' || range === 'custom') {
    [start, end] = [h.firstDay, h.lastDay];
  } else {
    end = h.lastDay;
    start = shiftDay(end, -(Number(range) - 1));
  }
  if (start < h.firstDay) start = h.firstDay;
  if (end > h.lastDay) end = h.lastDay;
  if (start > end) return null;
  return { start, end, days: Math.round((parseDay(end) - parseDay(start)) / DAY_MS) + 1 };
}

export function series(h: History, start: string, end: string, version = ''): DayRow[] {
  const byDay = new Map<string, DayRow>();
  for (let t = parseDay(start); t <= parseDay(end); t += DAY_MS) {
    byDay.set(iso(t), { day: iso(t), opens: 0, updates: 0, dmg: 0 });
  }
  for (const e of h.increments) {
    if (version && e.tag !== version) continue;
    const r = byDay.get(e.day);
    if (r) {
      r.opens += e.opens;
      r.updates += e.updates;
      r.dmg += e.dmg;
    }
  }
  return [...byDay.values()];
}

const sum = (rows: DayRow[], k: 'opens' | 'updates') => rows.reduce((n, r) => n + r[k], 0);
// Unrounded: changeLabel rounds, so a small change is not mistaken for none.
const pct = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);

export function summarize(h: History, w: Window, version = ''): { rows: DayRow[]; summary: Summary } {
  const rows = series(h, w.start, w.end, version);
  const opens = sum(rows, 'opens');
  const updates = sum(rows, 'updates');
  const peak = rows.reduce((best, r) => (r.opens > best.opens ? r : best), rows[0]);
  const prevStart = shiftDay(w.start, -w.days);
  const hasPrevious = h.firstDay !== null && prevStart >= h.firstDay;
  const prev = hasPrevious ? series(h, prevStart, shiftDay(w.start, -1), version) : [];
  return {
    rows,
    summary: {
      ...w,
      opens,
      updates,
      avgOpens: Math.round((opens / w.days) * 10) / 10,
      peakOpens: peak.opens,
      peakDay: peak.day,
      hasPrevious,
      opensChange: hasPrevious ? pct(opens, sum(prev, 'opens')) : null,
      updatesChange: hasPrevious ? pct(updates, sum(prev, 'updates')) : null,
    },
  };
}

/** Each release's totals at its latest snapshot, newest release first. */
export function releases(snaps: Snapshot[]): ReleaseRow[] {
  const latest = new Map<string, Snapshot>();
  for (const s of snaps) {
    const cur = latest.get(s.tag);
    if (!cur || s.date > cur.date) latest.set(s.tag, s);
  }
  return [...latest.values()]
    .map((s) => {
      const published = s.publishedAt.slice(0, 10);
      const days = s.publishedAt
        ? Math.max(1, (Date.parse(s.capturedAt || s.date) - Date.parse(s.publishedAt)) / DAY_MS)
        : null;
      return {
        tag: s.tag,
        published,
        opens: s.opens,
        updates: s.updates,
        dmg: s.dmg,
        opensPerDay: days ? Math.round((s.opens / days) * 10) / 10 : null,
      };
    })
    .sort((a, b) => b.published.localeCompare(a.published));
}

/** The version filter, or '' (every version) when the data has no such release. */
export function knownVersion(rels: ReleaseRow[], version: string): string {
  return rels.some((r) => r.tag === version) ? version : '';
}

/** How a tile words its change against the period before. */
export function changeLabel(
  change: number | null,
  hasPrevious: boolean,
  now: number
): { text: string; tone: 'up' | 'down' | 'flat' } {
  if (!hasPrevious) return { text: '', tone: 'flat' };
  if (change == null) return now > 0 ? { text: 'new', tone: 'up' } : { text: 'unchanged', tone: 'flat' };
  if (change === 0) return { text: 'unchanged', tone: 'flat' };
  const tone = change > 0 ? 'up' : 'down';
  if (Math.abs(change) < 1) return { text: `${tone} <1%`, tone };
  const rounded = Math.round(change);
  return { text: `${rounded > 0 ? '+' : ''}${rounded}%`, tone };
}

/** Two picked dates as a range, earliest first, whichever field was changed. */
export function orderedRange(a: string, b: string): [string, string] {
  return a <= b ? [a, b] : [b, a];
}
