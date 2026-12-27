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

import { relative } from "node:path";

import { packageFiles, packagesRoot, readSource, report } from "./guard.mjs";

const LOCKFILE = /(^|\/)(Cargo\.lock|package-lock\.json)$/;

const FORBIDDEN = [
  [/long[-_ ]?claw/i, "LongClaw"],
  // LongClaw's CSS prefix, and a key in its tracker.
  [/--lc-|\bLC-\d/, "LongClaw"],
  [/ticket/i, "a ticket"],
  // Not "projection", which is a word about geometry.
  [/project(?!ion|or|ile)/i, "a project"],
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

function selfTest() {
  const at = "packages/demo/src/lib.rs";
  const cases = [
    ["an identifier", at, "fn save(ticket_key: &str) {}", true],
    ["a type name", at, "struct ProjectRoot;", true],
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
    `package-name-guard --self-test: rejects ${red} planted names and accepts ${cases.length - red} generic file`,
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
