#!/usr/bin/env node
// LC-216: snapshot GitHub's per-asset download counters into a CSV.
//
// GitHub keeps one running total per release asset and no history, so this
// records the totals once a day and the dashboard derives the daily change.
// Three assets carry three different signals:
//
//   latest.json            the update check: every installed copy fetches it
//                          on launch and every 24h while open (ADR 0014), so
//                          its daily change is a proxy for app opens
//   *.app.tar.gz           the in-app updater's download: update downloads
//                          (installing is a separate press, so not installs)
//   *.dmg                  a manual download from the GitHub release page only;
//                          the site's Download button serves its own copy
//
// Usage: node release-stats.mjs <csv-path>
// Env:   GITHUB_REPOSITORY (owner/repo), GITHUB_TOKEN (optional, raises the
//        rate limit), STATS_NOW (optional ISO time, for tests)
//
// One row per release per snapshot date. Re-running on the same UTC date
// replaces that date's rows, so a retried job never double-counts.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export const HEADER = ['date', 'captured_at', 'tag', 'published_at', 'latest_json', 'app_tar_gz', 'dmg'];

export function classify(name) {
  if (name === 'latest.json') return 'latest_json';
  if (name.endsWith('.app.tar.gz')) return 'app_tar_gz';
  if (name.endsWith('.dmg')) return 'dmg';
  return null; // signatures and anything else are not counted
}

export function rowsFromReleases(releases, now) {
  const capturedAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const date = capturedAt.slice(0, 10);
  return releases
    .filter((r) => !r.draft)
    .map((r) => {
      const row = {
        date,
        captured_at: capturedAt,
        tag: r.tag_name,
        published_at: r.published_at ?? '',
        latest_json: 0,
        app_tar_gz: 0,
        dmg: 0,
      };
      for (const asset of r.assets ?? []) {
        const field = classify(asset.name);
        if (field) row[field] += asset.download_count;
      }
      return row;
    })
    .sort((a, b) => a.published_at.localeCompare(b.published_at));
}

export function parseCsv(text) {
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];
  const header = lines[0].split(',');
  if (header.join(',') !== HEADER.join(',')) {
    throw new Error(`Unexpected CSV header: ${lines[0]}`);
  }
  return lines.slice(1).map((line) => {
    const cells = line.split(',');
    return Object.fromEntries(header.map((h, i) => [h, cells[i] ?? '']));
  });
}

export function merge(existing, fresh) {
  const date = fresh[0]?.date;
  const kept = existing.filter((r) => r.date !== date);
  return [...kept, ...fresh];
}

export function toCsv(rows) {
  return [HEADER.join(','), ...rows.map((r) => HEADER.map((h) => r[h]).join(','))].join('\n') + '\n';
}

async function fetchReleases(repo, token) {
  const releases = [];
  for (let page = 1; ; page++) {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
    const batch = await res.json();
    releases.push(...batch);
    if (batch.length < 100) return releases;
  }
}

async function main() {
  const csvPath = process.argv[2];
  const repo = process.env.GITHUB_REPOSITORY;
  if (!csvPath || !repo) {
    console.error('usage: GITHUB_REPOSITORY=owner/repo node release-stats.mjs <csv-path>');
    process.exit(2);
  }
  const now = process.env.STATS_NOW ? new Date(process.env.STATS_NOW) : new Date();
  const fresh = rowsFromReleases(await fetchReleases(repo, process.env.GITHUB_TOKEN), now);
  if (fresh.length === 0) throw new Error('No published releases found; refusing to write an empty snapshot');

  let existing = [];
  try {
    existing = parseCsv(await readFile(csvPath, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }

  await mkdir(dirname(csvPath), { recursive: true });
  await writeFile(csvPath, toCsv(merge(existing, fresh)));
  for (const r of fresh) {
    console.log(`${r.date} ${r.tag}: latest.json=${r.latest_json} app.tar.gz=${r.app_tar_gz} dmg=${r.dmg}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
