// Run with: node --test .github/scripts/app-jobs.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedPaths, decide, needsAppJobs } from './app-jobs.mjs';

const SCRIPT = fileURLToPath(new URL('./app-jobs.mjs', import.meta.url));

const TICKET = '.longclaw/tickets/LC-1/ticket.md';
const DOCUMENT = 'docs/design/prototype/screen-specs.md';
const SKILL = '.agents/skills/tdd/SKILL.md';
const WEBSITE = 'apps/website/src/pages/index.astro';
const CODE = 'apps/desktop/src/App.tsx';

const SKIP = {
  'only tickets': [TICKET, '.longclaw/tickets/LC-2/ticket.md'],
  'only documents': [DOCUMENT, 'docs/release-notes/v0.5.0.md', 'docs/ux/prototypes/board.html'],
  'only skills': [SKILL, '.claude/skills/tdd', '.grok/skills/tdd', 'skills-lock.json'],
  'only Markdown at the top of the repository': ['AGENTS.md', 'README.md'],
  'tickets, documents and skills': [TICKET, DOCUMENT, SKILL, 'AGENTS.md'],
  'only the website': [WEBSITE, 'apps/website/package-lock.json'],
  'the website with a ticket': [WEBSITE, TICKET],
};

for (const [name, paths] of Object.entries(SKIP)) {
  test(`skips the app jobs for ${name}`, () => assert.equal(needsAppJobs(paths), false));
  test(`runs the app jobs for ${name} and one code file`, () => {
    assert.equal(needsAppJobs([...paths, CODE]), true);
    assert.equal(needsAppJobs([CODE, ...paths]), true);
  });
}

const RUN = [
  // Markdown that tests or packages read.
  'fixtures/representative-project/.longclaw/tickets/LC-1/ticket.md',
  'packages/demo/README.md',
  'apps/desktop/perf/README.md',
  // What runs the jobs.
  '.github/workflows/ci.yml',
  '.github/pull_request_template.md',
  'package.json',
  // Paths nobody has listed, some of them close to one that is.
  'new-folder/notes.md',
  'LICENSE',
  '.gitignore',
  'docs',
  'docs-old/plan.md',
  'apps/docs/plan.md',
  'apps/website-next/index.html',
  'skills-lock.json/file',
  'Docs/plan.md',
  'AGENTS.md\n.js',
];

for (const path of RUN) {
  test(`runs the app jobs for ${JSON.stringify(path)}`, () => assert.equal(needsAppJobs([path]), true));
}

// On the list, but Windows or a Mac cannot check it out, or it has a character
// nobody has said they can. The skipped jobs check out every file.
const UNPORTABLE = [
  ...['<', '>', ':', '"', '|', '?', '*', '\\', '\n', '\t', '\x01', '\x1f'].map((c) => `docs/what${c}next.md`),
  'docs/name.',
  'docs/name ',
  'docs/folder./notes.md',
  'docs/folder /notes.md',
  'docs/.../notes.md',
  ...['con', 'prn', 'aux', 'nul', 'com1', 'com0', 'com¹', 'lpt9', 'conin$', 'conout$'].map((name) => `docs/${name}`),
  'docs/CON.md',
  'docs/aux.tar.gz',
  'docs/Nul .md',
  'docs/Aux/notes.md',
  'docs/prn.d/notes.md',
  '.longclaw/tickets/LC-1/attachments/screen: one.png',
  '.agents/skills/aux/SKILL.md',
  'apps/website/public/what?.svg',
  'con.md',
  'docs/caf\ufffd.md', // bytes that are not UTF-8
  'docs/a\u0378.md', // no character has this number, and a Mac refuses it
  'docs/\u{1fae9}.md', // an emoji newer than some Macs
  'docs/.g\u200cit/x.md',
  'docs/café.md',
  'docs/日本.md',
  'docs/progra~1.md',
  'docs/100% #1 & $x.md',
  `docs/${'folder/'.repeat(28)}`.slice(0, 198) + '.md',
];

for (const path of UNPORTABLE) {
  test(`runs the app jobs for the name ${JSON.stringify(path)}`, () => {
    assert.equal(needsAppJobs([path]), true);
    assert.equal(needsAppJobs([TICKET, path]), true);
  });
}

// Near misses, which every system takes.
const PORTABLE = [
  'docs/console.md',
  'docs/com10.md',
  'docs/com.md',
  'docs/my-aux.md',
  'docs/notes.con',
  'docs/.hidden',
  'docs/two..dots and  spaces.md',
  "docs/it's (a) [name], 2@3+4_5-6.md",
  `docs/${'a'.repeat(192)}.md`,
];

for (const path of PORTABLE) {
  test(`skips the app jobs for the name ${JSON.stringify(path)}`, () => assert.equal(needsAppJobs([path]), false));
}

test('runs the app jobs for an empty list', () => assert.equal(needsAppJobs([]), true));

// The rest use a real repository, because they test how the changes are read.
// Nothing of the developer's own Git settings reaches it.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
Object.assign(env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
for (const role of ['AUTHOR', 'COMMITTER']) {
  Object.assign(env, { [`GIT_${role}_NAME`]: 'Test', [`GIT_${role}_EMAIL`]: 'test@example.com' });
}

function folder(t) {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'app-jobs-')));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });

function write(repo, path, text = 'text\n') {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}

function commit(repo, message) {
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '--allow-empty', '-m', message);
}

// The commit GitHub tests: the pull request's branch merged into its base,
// which has moved on since the branch was cut. Each of `pushes` is one commit.
function pullRequest(t, ...pushes) {
  const repo = folder(t);
  git(repo, 'init', '--quiet', '--initial-branch=main');
  write(repo, CODE, 'a file long enough for Git to see that it was moved\n'.repeat(5));
  write(repo, DOCUMENT);
  commit(repo, 'base');
  git(repo, 'switch', '--quiet', '-c', 'topic');
  for (const push of pushes) {
    push(repo);
    commit(repo, 'push');
  }
  git(repo, 'switch', '--quiet', 'main');
  write(repo, 'packages/someone-elses.rs');
  commit(repo, 'the base moves on');
  git(repo, 'merge', '--quiet', '--no-ff', '-m', 'merge', 'topic');
  return repo;
}

const answer = (cwd, event = 'pull_request') => decide({ event, cwd }).app;

test('a pull request is its own changes, not what its base gained meanwhile', (t) => {
  const repo = pullRequest(t, (r) => write(r, TICKET));
  assert.deepEqual(changedPaths(repo), [TICKET]);
  assert.equal(answer(repo), false);
});

test('the whole pull request counts, not its last push', (t) => {
  const repo = pullRequest(
    t,
    (r) => write(r, 'apps/desktop/src/new.ts'),
    (r) => write(r, TICKET),
  );
  assert.equal(answer(repo), true);
});

test('a file moved from the app into the documents runs the app jobs', (t) => {
  const repo = pullRequest(t, (r) => renameSync(join(r, CODE), join(r, 'docs/App.tsx')));
  // Even where the repository asks Git to look for moves and copies.
  git(repo, 'config', 'diff.renames', 'copies');
  assert.deepEqual(changedPaths(repo).sort(), [CODE, 'docs/App.tsx']);
  assert.equal(answer(repo), true);
});

test('a deleted code file runs the app jobs', (t) => {
  const repo = pullRequest(t, (r) => rmSync(join(r, CODE)));
  assert.equal(answer(repo), true);
});

test('a name with a newline, a quote or an accent is read as it is', (t) => {
  const names = ['docs/new\nline.md', 'docs/"quoted" $(name).md', 'docs/café.md'];
  const repo = pullRequest(t, (r) => names.forEach((name) => write(r, name)));
  assert.deepEqual(changedPaths(repo).sort(), [...names].sort());
  assert.equal(answer(repo), true);
});

test('a pull request that changes nothing runs the app jobs', (t) => {
  assert.equal(answer(pullRequest(t, () => {})), true);
});

test('a comparison that fails runs the app jobs', (t) => {
  assert.equal(answer(folder(t)), true);
});

test('a commit that is not a merge runs the app jobs', (t) => {
  const repo = pullRequest(t, (r) => write(r, TICKET));
  git(repo, 'switch', '--quiet', 'topic');
  assert.equal(answer(repo), true);
});

test('a checkout without the base runs the app jobs', (t) => {
  const repo = pullRequest(t, (r) => write(r, TICKET));
  const shallow = join(folder(t), 'clone');
  git(repo, 'clone', '--quiet', '--depth=1', `file://${repo}`, shallow);
  assert.equal(answer(shallow), true);
});

test('a checkout two commits deep, as the workflow makes, is enough', (t) => {
  const repo = pullRequest(t, (r) => write(r, TICKET));
  const shallow = join(folder(t), 'clone');
  git(repo, 'clone', '--quiet', '--depth=2', `file://${repo}`, shallow);
  assert.equal(answer(shallow), false);
});

test('anything but a pull request runs the app jobs', (t) => {
  const repo = pullRequest(t, (r) => write(r, TICKET));
  for (const event of ['push', 'workflow_dispatch', '', undefined]) {
    assert.equal(decide({ event, cwd: repo }).app, true);
  }
});

// What the workflow runs, and reads back as the job's answer.
function run(t, cwd) {
  const output = join(folder(t), 'output');
  const log = execFileSync(process.execPath, [SCRIPT], {
    cwd,
    env: { ...env, GITHUB_EVENT_NAME: 'pull_request', GITHUB_OUTPUT: output },
    encoding: 'utf8',
  });
  return { log, output: readFileSync(output, 'utf8') };
}

test('the script gives the workflow its answer', (t) => {
  assert.equal(run(t, pullRequest(t, (r) => write(r, TICKET))).output, 'app=false\n');
  assert.equal(run(t, folder(t)).output, 'app=true\n');
});

test('a file name cannot give the workflow a command or an answer', (t) => {
  const repo = pullRequest(t, (r) => write(r, 'x\n::error::no\napp=false\n##[error]no'));
  const { log, output } = run(t, repo);
  assert.equal(output, 'app=true\n');
  assert.equal(log.trimEnd().split('\n').length, 1);
  assert.doesNotMatch(log, /##\[/);
});
