#!/usr/bin/env node
// LC-339y: does a pull request need the CI jobs that build and test the app?
//
// One that changes only prose, tickets, agent skills or the website does not.
// The portable checks always run and hold every check in ci.yml that reads
// those, and the website has a workflow of its own.
//
// SKIPS below names only what is safe to skip, so a new folder or kind of file
// runs every job until somebody adds it here, with a test. It names folders and
// not file types, because Markdown elsewhere can be test data: the Rust tests
// read the tickets under `fixtures/`. No job that is skipped may read a path on
// it. CONTRIBUTING.md says what to do when one has to.
//
// The skipped jobs do check out every file, though, so a path one of their
// systems may not be able to write runs them too, wherever it is. Otherwise it
// would merge green from Linux alone, and every later Windows job would fail.
//
// When in doubt the answer is yes: an empty list, a comparison that fails, or
// anything but a pull request.
//
// Usage: node app-jobs.mjs, in a checkout of the merge commit GitHub tests, with
//        that commit's parents
// Env:   GITHUB_EVENT_NAME, GITHUB_OUTPUT (gets `app=true` or `app=false`)

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SKIPS = [
  /^docs\//,
  /^\.longclaw\//,
  /^\.agents\//,
  /^\.claude\//,
  /^\.grok\//,
  /^skills-lock\.json$/,
  /^[^/]+\.md$/, // Markdown at the top of the repository, such as AGENTS.md
  /^apps\/website\//,
];

// What a part of a path may not hold on Windows, as Git for Windows refuses it
// (`is_valid_win32_path`) or Windows documents it, so a little is refused here
// that Git would let through. U+FFFD stands for bytes that are not UTF-8, which
// a Mac does not take as a name.
const UNPORTABLE = [
  /[\x00-\x1f<>:"|?*\\\ufffd]/, // reserved and control characters
  /[. ]$/, // a full stop or a space at the end
  /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i, // devices, such as aux.png
];

// Windows takes 259 characters for a file and 247 for a folder, and the
// runner's own folder uses 23 of them. This leaves room to spare.
const LONGEST_PATH = 200;

const isListed = (path) => SKIPS.some((pattern) => pattern.test(path));
const isPortable = (path) =>
  path.length <= LONGEST_PATH && !path.split('/').some((part) => UNPORTABLE.some((pattern) => pattern.test(part)));
const isSkipped = (path) => isListed(path) && isPortable(path);

export function needsAppJobs(paths) {
  return paths.length === 0 || !paths.every(isSkipped);
}

// The merge commit against its first parent, the base, is the whole pull
// request, where the last push alone is not. `--no-renames` gives a moved file
// at both its old path and its new one, and `-z` gives names as they are, where
// Git would otherwise quote an unusual one.
export function changedPaths(cwd) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  // Fails on a commit that is not a merge, whose first parent is not the base.
  git('rev-parse', '--verify', '--quiet', 'HEAD^2^{commit}');
  return git('diff-tree', '-r', '-z', '--name-only', '--no-renames', '--ignore-submodules=none', 'HEAD^1', 'HEAD')
    .split('\0')
    .filter((path) => path !== '');
}

export function decide({ event, cwd }) {
  if (event !== 'pull_request') return { app: true, why: 'this is not a pull request' };
  let paths;
  try {
    paths = changedPaths(cwd);
  } catch {
    return { app: true, why: 'the pull request could not be compared with its base' };
  }
  if (!needsAppJobs(paths)) return { app: false, why: `all ${paths.length} changed paths are on the skip list` };
  const first = paths.find((path) => !isSkipped(path));
  if (!first) return { app: true, why: 'no changed path was found' };
  const reason = isListed(first) ? 'may not check out on every system' : 'is not on the skip list';
  // Encoded, because whoever opens a pull request names its files, and a
  // runner obeys some of the lines a step prints.
  return { app: true, why: `${encodeURI(first)} ${reason}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { app, why } = decide({ event: process.env.GITHUB_EVENT_NAME, cwd: process.cwd() });
  console.log(`${app ? 'Every job runs' : 'The app jobs are skipped'}: ${why}.`);
  appendFileSync(process.env.GITHUB_OUTPUT, `app=${app}\n`);
}
