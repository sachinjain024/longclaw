#!/usr/bin/env node
/**
 * The package name guard (LC-319p).
 *
 * `packages/` holds the Longshell packages, which any app can use and which
 * leave this repository for their own. So nothing in them may name LongClaw, a
 * ticket or a project: an app that is not a ticket tracker would show the
 * sentence, or its developer would read the identifier and wonder.
 *
 * It reads names, strings, imports and comments alike, and the paths of the
 * files too. Comments are not exempt, because these are published packages and
 * their comments are what a developer reads. Lockfiles are not read: they list
 * other people's crates, and `pin-project` is one.
 *
 * Usage: node scripts/package-name-guard.mjs              (non-zero on a finding)
 *        node scripts/package-name-guard.mjs --self-test  (plants each kind of
 *                                                          name and fails if one
 *                                                          goes unreported)
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

import { packageFiles, packagesRoot, readSource, report } from "./guard.mjs";

const LOCKFILE = /(^|\/)(Cargo\.lock|package-lock\.json)$/;

const FORBIDDEN = [
  [/long[-_ ]?claw/i, "LongClaw"],
  // LongClaw's CSS prefix, and a key in its tracker.
  [/--lc-|\bLC-\d/, "LongClaw"],
  [/ticket/i, "a ticket"],
  // Not "projection", "projector" or "projectile", which are words of their
  // own. Case decides where a word ends, so `projectOrder` is still a project.
  [
    /[pP]roject(?!(?:ion|or|ile)s?(?![a-z]))|PROJECT(?!(?:ION|OR|ILE)S?(?![A-Z]))/,
    "a project",
  ],
];

/** Every name found in `{ path, text }`, whose `path` starts at `packages/`. */
function nameFindings(sources) {
  const findings = [];
  for (const { path, text } of sources) {
    for (const [pattern, what] of FORBIDDEN) {
      if (pattern.test(path)) findings.push(`${path} is named after ${what}`);
      text.split("\n").forEach((line, index) => {
        if (pattern.test(line))
          findings.push(
            `${path}:${index + 1} names ${what}: ${line.trim().slice(0, 100)}`,
          );
      });
    }
  }
  return findings;
}

/**
 * What the walk gets wrong over a planted packages folder. Cargo compiles a
 * module called `dist` or `target` like any other, so a folder is a build's
 * because of where it is and not only what it is called.
 */
function walkMistakes() {
  const source = [
    "demo/src/lib.rs",
    "demo/src/dist/mod.rs",
    "demo/src/target/mod.rs",
    "demo/src/gen/mod.rs",
  ];
  const built = [
    "target/debug/out.rs",
    "demo/target/debug/out.rs",
    "demo/node_modules/other/index.js",
    "demo/dist/index.js",
    "demo/gen/schemas/capabilities.json",
  ];
  const root = mkdtempSync(join(tmpdir(), "package-name-guard-"));
  try {
    for (const path of [...source, ...built]) {
      mkdirSync(join(root, dirname(path)), { recursive: true });
      writeFileSync(join(root, path), "");
    }
    const found = packageFiles(/./, root).map((file) => relative(root, file));
    return {
      missed: source.filter((path) => !found.includes(path)),
      read: built.filter((path) => found.includes(path)),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function selfTest() {
  const at = "packages/demo/src/lib.rs";
  const cases = [
    ["an identifier", at, "fn save(ticket_key: &str) {}", true],
    ["a type name", at, "struct ProjectRoot;", true],
    // The exempt words end where the next word of a name begins.
    ["a name that runs on like an exempt word", at, "projectOrder", true],
    ["the same in a type", at, "struct ProjectOrigin;", true],
    ["a constant", at, "const PROJECT_ORDER: u8 = 0;", true],
    ["a string", at, 'let app = "LongClaw";', true],
    ["a Rust import", at, "use longclaw_desktop_lib::core;", true],
    [
      "a TypeScript import",
      "packages/demo/src/index.ts",
      'import { save } from "../../../apps/desktop/src/ticketMove";',
      true,
    ],
    ["a comment that cites a key", at, "// See LC-319p.", true],
    [
      "a CSS prefix",
      "packages/demo/src/styles.css",
      "a { color: var(--lc-ink); }",
      true,
    ],
    ["a file name", "packages/demo/src/tickets.rs", "", true],
    [
      "generic code",
      at,
      '/// The projection of a frame.\nconst APP: &str = "Notes";',
      false,
    ],
    [
      "names that hold an exempt word",
      at,
      "projectionMatrix Projectors projectile PROJECTION_DEPTH",
      false,
    ],
  ];
  const wrong = cases.filter(
    ([, path, text, red]) => nameFindings([{ path, text }]).length > 0 !== red,
  );
  // The rule is only as good as the walk that feeds it.
  if (packageFiles(/\.rs$/).length === 0) {
    console.error(
      "package-name-guard --self-test: the scan of packages/ reads no file",
    );
    process.exit(1);
  }
  const { missed, read } = walkMistakes();
  for (const path of missed)
    wrong.push([`${path}, which is source and was not read`, "", "", true]);
  for (const path of read)
    wrong.push([`${path}, which is a build's and was read`, "", "", false]);
  if (wrong.length > 0) {
    console.error(
      "package-name-guard --self-test: the inversion did not hold\n" +
        wrong
          .map(
            (probe) =>
              `  ${probe[3] ? "stayed green on" : "went red on"}: ${probe[0]}`,
          )
          .join("\n"),
    );
    process.exit(1);
  }
  const red = cases.filter((probe) => probe[3]).length;
  console.log(
    `package-name-guard --self-test: rejects ${red} planted names and accepts ${cases.length - red} generic ones, and the walk reads source folders named like a build's`,
  );
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else {
  const sources = packageFiles(/./)
    .filter((file) => !LOCKFILE.test(file))
    .map((file) => ({
      path: `packages/${relative(packagesRoot, file)}`,
      text: readSource(file).text,
    }));
  report({
    name: "package-name-guard",
    findings: nameFindings(sources),
    checked: sources.length,
    remedy:
      "name(s) in packages/ that belong to LongClaw. A package is for any app: take the name from the app, or say it generically:",
    clean: "nothing in packages/ names LongClaw, a ticket or a project",
  });
}
