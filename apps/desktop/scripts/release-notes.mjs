#!/usr/bin/env node
/**
 * The release notes: one file per version, and every rendering of it (LC-271h,
 * spec `docs/specs/LC-271h-changelog-format.md`, D1, D2 and D6).
 *
 * A LongClaw release is written up once, in `docs/release-notes/vX.Y.Z.md`, and
 * read in three places: longclaw.io/changelog, the GitHub release body, and the
 * app's *Settings → Updates* pane. Each of those is rendered from the record
 * this module parses, so they cannot disagree about what a release changed.
 *
 * **The file's shape.** Frontmatter, then `##` sections:
 *
 *     ---
 *     version: "0.5.0"                 bare semver; must match the file name
 *     title: The command, anywhere     the release's name
 *     date: 2026-11-20
 *     status: draft                    draft | published
 *     summary: "One sentence, at most 200 characters."
 *     requirements: "macOS 13+ · Apple Silicon"
 *     ---
 *
 *     ## New
 *
 *     - **Zoom the window.** ⌘+, ⌘− and ⌘0 zoom from 50% to 200%. (LC-258c)
 *
 * The sections, in this order and each only when it has content: *Before you
 * update*, *New*, *Improved*, *Fixed*, *Security* — the five **categories** —
 * and *Known limitations*, which is a section but not a category. A removal or
 * a change in behaviour is written under New; there is no Removed, Changed or
 * Updating section, and no prose outside a section.
 *
 * A **change** is one list item: a bold **lead** ending in a full stop, a
 * **body**, and zero or one ticket key in parentheses at the end. A known
 * limitation is a plain list item, and cites no ticket. A list item may wrap
 * onto indented lines.
 *
 * **What this refuses is structure, not style.** "One sentence" is a writing
 * rule the `changelog-entry` skill states and review enforces: counting
 * sentences would refuse the bullets that quote UI copy ending in a full stop,
 * or name a version like `0.3.1`.
 *
 * Like `update-manifest.mjs`, everything here but `check` is a pure function of
 * its arguments, so `--self-test` runs all of it in the gate, and `--check`
 * holds every file in `docs/release-notes/` to the format.
 *
 * Usage: node scripts/release-notes.mjs --self-test
 *        node scripts/release-notes.mjs --check
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** LongClaw's repository, which the ticket and compare links point into. */
export const REPO_URL = "https://github.com/sachinjain024/longclaw";

/** The public changelog, and the standing list every release links to. */
export const CHANGELOG_URL = "https://longclaw.io/changelog";
export const KNOWN_LIMITATIONS_URL =
  "https://longclaw.io/docs/known-limitations";

/**
 * The five categories, in the one order every surface uses. The headings are
 * the settled copy (`cat.*` in LC-271h's copy deck).
 */
export const CATEGORIES = [
  { id: "before", heading: "Before you update" },
  { id: "new", heading: "New" },
  { id: "improved", heading: "Improved" },
  { id: "fixed", heading: "Fixed" },
  { id: "security", heading: "Security" },
];

/** Not a category: it is not a change, and the app does not show it. */
export const LIMITATIONS_HEADING = "Known limitations";

const SECTIONS = [...CATEGORIES.map((c) => c.heading), LIMITATIONS_HEADING];

const FIELDS = [
  "version",
  "title",
  "date",
  "status",
  "summary",
  "requirements",
];

export const SUMMARY_LIMIT = 200;

const SEMVER = /^\d+\.\d+\.\d+$/;
const TICKET_KEY = /\bLC-\d+[a-z]?\b/g;
const TRAILING_TICKET = /\s*\((LC-\d+[a-z]?)\)$/;

/** A refusal names the file and line, and the rule it broke, by id. */
export class ReleaseNotesRefusal extends Error {
  constructor(rule, message, { file, line } = {}) {
    const where = [file, line].filter((x) => x !== undefined).join(":");
    super(`${where ? `${where}: ` : ""}${message} [${rule}]`);
    this.rule = rule;
    this.line = line;
    this.file = file;
  }
}

/* ---------------------------------------------------------------- parse */

const YAML_NOT_TEXT = [
  /^(~|null|true|false|yes|no|on|off|y|n)$/i,
  /^[-+]?(\d[\d_]*(\.\d*)?([eE][-+]?\d+)?|\.\d+|0x[0-9a-f_]+|0o[0-7_]+|0b[01_]+|\.inf|\.nan)$/i,
  /^\d{4}-\d{1,2}-\d{1,2}([Tt ]|$)/,
  /^[-+]?\d[\d_]*(:[0-5]?\d)+(\.\d*)?$/,
];

/**
 * One frontmatter value. Double-quoted values are JSON strings; single-quoted
 * ones double their quotes, as YAML has it; a bare value is taken as it is,
 * unless YAML would read it as something other than a string — a null, a
 * boolean, a number (YAML 1.1's sexagesimal `1:20` included) or a timestamp,
 * or a flow, anchor, tag, block or comment — and then it is refused, so a YAML
 * loader can never read anything but text where this one reads text.
 * `date` is the one field that is bare on purpose, and is checked as a day.
 */
function scalar(raw, refuse, name) {
  if (raw.startsWith('"')) {
    try {
      const value = JSON.parse(raw);
      if (typeof value === "string") return value;
    } catch {
      /* refused below */
    }
    refuse("field-shape", `a double-quoted value that does not close: ${raw}`);
  }
  if (raw.startsWith("'")) {
    if (raw.length >= 2 && raw.endsWith("'")) {
      const inner = raw.slice(1, -1);
      if (!/(^|[^'])'([^']|$)/.test(inner)) return inner.replace(/''/g, "'");
    }
    refuse("field-shape", `a single-quoted value that does not close: ${raw}`);
  }
  if (
    /^[[\]{}&*!|>%@`#,?-]/.test(raw) ||
    /: | #/.test(raw) ||
    (name !== "date" && YAML_NOT_TEXT.some((re) => re.test(raw)))
  ) {
    refuse(
      "field-shape",
      `a bare value YAML would not read as text — quote it: ${raw}`,
    );
  }
  return raw;
}

/**
 * File text to a release record, or a `ReleaseNotesRefusal` naming the line
 * and the rule.
 *
 * `file` is the file's name, `vX.Y.Z.md`; when given, the version must match
 * it. `ticketExists(key)` answers whether a cited ticket is in the tree; when
 * given, a ticket it does not know is refused.
 */
export function parse(text, { file, ticketExists } = {}) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let at = 0;
  const refuse = (rule, message, line = at + 1) => {
    throw new ReleaseNotesRefusal(rule, message, { file, line });
  };

  /* The frontmatter. */
  if (lines[0] !== "---") {
    refuse("frontmatter-missing", "the file opens with a frontmatter block", 1);
  }
  const fields = {};
  for (at = 1; ; at += 1) {
    if (at >= lines.length) {
      refuse(
        "frontmatter-missing",
        "the frontmatter is never closed by ---",
        1,
      );
    }
    const line = lines[at];
    if (line === "---") break;
    if (line.trim() === "") continue;
    const kv = line.match(/^([a-z_]+):\s*(.*?)\s*$/);
    if (!kv) refuse("field-shape", `not a "field: value" line: ${line}`);
    const [, name, raw] = kv;
    if (!FIELDS.includes(name)) {
      refuse(
        "field-unknown",
        `an unknown field, ${name} — the fields are ${FIELDS.join(", ")}`,
      );
    }
    if (name in fields) refuse("field-shape", `${name} is given twice`);
    fields[name] = { value: scalar(raw, refuse, name), line: at + 1 };
  }
  const closing = at;
  for (const name of FIELDS) {
    if (!(name in fields)) refuse("field-missing", `no ${name}`, closing + 1);
  }
  const value = (name) => fields[name].value;
  const lineOf = (name) => fields[name].line;

  if (!SEMVER.test(value("version"))) {
    refuse(
      "field-shape",
      `version is bare semver, like "0.5.0", not ${value("version")}`,
      lineOf("version"),
    );
  }
  if (file !== undefined) {
    const base = file.split("/").pop();
    if (base !== `v${value("version")}.md`) {
      refuse(
        "version-mismatch",
        `version ${value("version")} does not match the file name ${base}`,
        lineOf("version"),
      );
    }
  }
  for (const name of ["title", "requirements"]) {
    if (value(name).trim() === "") {
      refuse("field-shape", `${name} is empty`, lineOf(name));
    }
  }
  const date = value("date");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
  ) {
    refuse(
      "field-shape",
      `date is a day, YYYY-MM-DD, not ${date}`,
      lineOf("date"),
    );
  }
  if (value("status") !== "draft" && value("status") !== "published") {
    refuse(
      "status",
      `status is draft or published, not ${value("status")}`,
      lineOf("status"),
    );
  }
  const summary = value("summary").trim();
  if (summary === "")
    refuse("summary-empty", "the summary is empty", lineOf("summary"));
  const summaryLength = [...summary].length;
  if (summaryLength > SUMMARY_LIMIT) {
    refuse(
      "summary-too-long",
      `the summary is ${summaryLength} characters; at most ${SUMMARY_LIMIT}`,
      lineOf("summary"),
    );
  }

  /* The sections. Each item is gathered whole, wrapped lines and all, then
     read once it ends. */
  const categories = [];
  const limitations = [];
  let section = null; // { heading, line, items: [{ text, line }] }
  let item = null;
  let last = -1;

  const closeSection = () => {
    if (!section) return;
    if (section.items.length === 0) {
      refuse("section-empty", `${section.heading} has no items`, section.line);
    }
    if (section.heading === LIMITATIONS_HEADING) {
      for (const it of section.items) limitations.push(limitation(it));
    } else {
      const { id, heading } = CATEGORIES.find(
        (c) => c.heading === section.heading,
      );
      categories.push({ id, heading, changes: section.items.map(change) });
    }
  };

  const limitation = ({ text, line }) => {
    if (text.match(TICKET_KEY)) {
      refuse("limitation-ticket", "a known limitation cites no ticket", line);
    }
    return text;
  };

  const change = ({ text, line }) => {
    const lead = text.match(/^\*\*(.+?)\*\*(?=\s|$)/);
    if (!lead) {
      refuse(
        "change-lead",
        "a change opens with a bold lead: - **Lead.** Body",
        line,
      );
    }
    if (!lead[1].endsWith(".")) {
      refuse(
        "change-lead",
        `the lead ends in a full stop: **${lead[1]}**`,
        line,
      );
    }
    let body = text.slice(lead[0].length).trim();
    // Counted over the whole item, lead included: a key in the lead is a
    // citation too, and the app's notes, which show the lead, carry none.
    const keys = text.match(TICKET_KEY) ?? [];
    if (keys.length > 1) {
      refuse(
        "change-two-tickets",
        `a change cites one ticket at most, not ${keys.join(", ")}`,
        line,
      );
    }
    let ticket = null;
    if (keys.length === 1) {
      const trailing = body.match(TRAILING_TICKET);
      if (!trailing) {
        refuse(
          "change-ticket-placement",
          `the ticket goes at the end, in parentheses: (${keys[0]})`,
          line,
        );
      }
      ticket = trailing[1];
      body = body.slice(0, trailing.index).trim();
      if (ticketExists && !ticketExists(ticket)) {
        refuse(
          "ticket-missing",
          `${ticket} has no .longclaw/tickets/${ticket}/ in the tree`,
          line,
        );
      }
    }
    if (body === "")
      refuse("change-body", "a change has a body after its lead", line);
    return { lead: lead[1], body, ticket };
  };

  for (at = closing + 1; at < lines.length; at += 1) {
    const line = lines[at];
    if (line.trim() === "") {
      item = null;
      continue;
    }
    const heading = line.match(/^(#+)\s+(.*?)\s*$/);
    if (heading) {
      if (heading[1] !== "##" || !SECTIONS.includes(heading[2])) {
        refuse(
          "section-unknown",
          `not a section: ${line} — the sections are ## ${SECTIONS.join(", ## ")}`,
        );
      }
      const index = SECTIONS.indexOf(heading[2]);
      if (index <= last) {
        refuse(
          "section-order",
          `${heading[2]} is out of order or repeated — the order is ${SECTIONS.join(", ")}`,
        );
      }
      closeSection();
      last = index;
      section = { heading: heading[2], line: at + 1, items: [] };
      item = null;
      continue;
    }
    if (!section) refuse("prose-outside-section", "text outside a section");
    if (line.startsWith("- ")) {
      if (line.slice(2).trim() === "") {
        refuse("not-a-list-item", "a list item with nothing in it");
      }
      item = { text: line.slice(2).trim(), line: at + 1 };
      section.items.push(item);
      continue;
    }
    const continued = /^\s+\S/.test(line) && item;
    if (!continued || /^([-*+]|\d+[.)])\s/.test(line.trim())) {
      refuse(
        "not-a-list-item",
        `a section holds list items only, each opening "- ": ${line.trim()}`,
      );
    }
    item.text += ` ${line.trim()}`;
  }
  closeSection();

  if (categories.length === 0) {
    refuse(
      "section-empty",
      `a release has at least one of ${CATEGORIES.map((c) => c.heading).join(", ")}`,
      closing + 1,
    );
  }

  return {
    version: value("version"),
    title: value("title").trim(),
    date,
    status: value("status"),
    summary,
    requirements: value("requirements").trim(),
    categories,
    limitations,
  };
}

/* ------------------------------------------------------------- helpers */

/** The site and the feed show a release only once it is published (D3). */
export function published(records) {
  return records.filter((r) => r.status === "published");
}

function refuseDraft(record, what) {
  if (record.status !== "published") {
    throw new ReleaseNotesRefusal(
      "draft",
      `v${record.version} is a draft — ${what} is built only from published notes; flip status to published in the release PR`,
    );
  }
}

const semverParts = (v) => v.split(".").map(Number);
const semverCompare = (a, b) => {
  const [x, y] = [semverParts(a), semverParts(b)];
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

/** The release before `version` among `versions`, or null for the first. */
export function previousVersion(version, versions) {
  const earlier = versions
    .filter((v) => semverCompare(v, version) < 0)
    .sort(semverCompare);
  return earlier.length ? earlier[earlier.length - 1] : null;
}

/** The ticket as it stood at the release's tag, which no renumbering breaks (D4). */
export function ticketUrl(key, version) {
  return `${REPO_URL}/blob/v${version}/.longclaw/tickets/${key}/ticket.md`;
}

/** The release's anchor on longclaw.io/changelog: `v0-4-0`. */
export function changelogAnchor(version) {
  return `v${version.replace(/\./g, "-")}`;
}

/* ------------------------------------------------------------ renderings */

/**
 * The GitHub release body (D8): the summary, each category with its changes
 * and linked tickets, the release's own limitations and the standing list,
 * then `gh.full` and, unless this is the first release, `gh.compare`.
 *
 * `previous` is the version before this one, or null for the first release;
 * it is required, so a missing compare line is always a decision.
 */
export function renderGitHub(record, { previous } = {}) {
  refuseDraft(record, "the GitHub release body");
  if (previous === undefined) {
    throw new Error(
      "renderGitHub needs previous: the version before this one, or null for the first release",
    );
  }
  const out = [record.summary, ""];
  for (const { heading, changes } of record.categories) {
    out.push(`## ${heading}`, "");
    for (const { lead, body, ticket } of changes) {
      const ref = ticket
        ? ` ([${ticket}](${ticketUrl(ticket, record.version)}))`
        : "";
      out.push(`- **${lead}** ${body}${ref}`);
    }
    out.push("");
  }
  if (record.limitations.length) {
    out.push(`## ${LIMITATIONS_HEADING}`, "");
    for (const text of record.limitations) out.push(`- ${text}`);
    out.push("", `[All known limitations](${KNOWN_LIMITATIONS_URL})`, "");
  }
  out.push(
    `Full changelog: [longclaw.io/changelog](${CHANGELOG_URL}#${changelogAnchor(record.version)})`,
  );
  if (previous !== null) {
    out.push(
      "",
      `Every commit: [v${previous}…v${record.version}](${REPO_URL}/compare/v${previous}...v${record.version})`,
    );
  }
  return `${out.join("\n")}\n`;
}

/**
 * The GitHub release body for one version, read from `notesDir` (D8): what
 * `release-macos.mjs` writes out and names in `gh release create --notes-file`.
 *
 * It refuses what the release must not ship — no file for the version, a file
 * that breaks the format or cites a ticket missing from `ticketsDir`, and a
 * draft (D3). The previous version, for the compare line, is the one before
 * among the *published* files in `notesDir`, so a draft for a version that
 * never shipped cannot point the compare link at a tag that does not exist;
 * the first release has none.
 */
export function githubReleaseBody(version, { notesDir, ticketsDir }) {
  const name = `v${version}.md`;
  const path = join(notesDir, name);
  if (!existsSync(path)) {
    throw new ReleaseNotesRefusal(
      "notes-missing",
      `there are no release notes for v${version} in ${notesDir} — write them with the work, as a draft, and publish them in the release PR`,
      { file: name },
    );
  }
  const record = parse(readFileSync(path, "utf8"), {
    file: name,
    ticketExists: (key) => existsSync(join(ticketsDir, key, "ticket.md")),
  });
  const versions = readdirSync(notesDir)
    .filter((n) => /^v\d+\.\d+\.\d+\.md$/.test(n) && n !== name)
    .map((n) => parse(readFileSync(join(notesDir, n), "utf8"), { file: n }))
    .filter((r) => r.status === "published")
    .map((r) => r.version);
  return renderGitHub(record, {
    previous: previousVersion(version, versions),
  });
}

/**
 * The update manifest's `notes` (D9): the summary, then each category with
 * its leads only — except Before you update, which keeps its body, because
 * there the detail is the instruction. No references, no limitations.
 */
export function renderManifest(record) {
  refuseDraft(record, "the update manifest");
  const out = [record.summary];
  for (const { id, heading, changes } of record.categories) {
    out.push("", `## ${heading}`, "");
    for (const { lead, body } of changes) {
      out.push(`- **${lead}**${id === "before" ? ` ${body}` : ""}`);
    }
  }
  return out.join("\n");
}

/* ----------------------------------------------------------------- check */

/**
 * Parses every file in `notesDir` and checks each cited ticket against
 * `ticketsDir`. Returns the records, sorted by version, and the refusals, one
 * line each; a file that is not `vX.Y.Z.md` is a refusal of its own.
 */
export function check({ notesDir, ticketsDir }) {
  const ticketExists = (key) => existsSync(join(ticketsDir, key, "ticket.md"));
  const records = [];
  const refusals = [];
  for (const name of readdirSync(notesDir).sort()) {
    if (!/^v\d+\.\d+\.\d+\.md$/.test(name)) {
      refusals.push(
        `${name}: release notes are named vX.Y.Z.md, and nothing else lives in ${notesDir} [file-name]`,
      );
      continue;
    }
    try {
      records.push(
        parse(readFileSync(join(notesDir, name), "utf8"), {
          file: name,
          ticketExists,
        }),
      );
    } catch (error) {
      if (!(error instanceof ReleaseNotesRefusal)) throw error;
      refusals.push(error.message);
    }
  }
  records.sort((a, b) => semverCompare(a.version, b.version));
  return { records, refusals };
}

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");

/* The two flags are this file's own, and only when it is the script being run:
   `update-manifest.mjs --self-test` imports this module, and without the guard
   its flag would run this self-test as well. */
const runDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (runDirectly && process.argv.includes("--check")) {
  const notesDir = join(repoRoot, "docs/release-notes");
  const { records, refusals } = check({
    notesDir,
    ticketsDir: join(repoRoot, ".longclaw/tickets"),
  });
  if (refusals.length > 0) {
    console.error(
      `release-notes --check: ${refusals.length} refusal(s)\n  ${refusals.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log(
    `release-notes: ${records.length} file(s) in docs/release-notes hold to the format`,
  );
}

/* ------------------------------------------------------------- self-test */

if (runDirectly && process.argv.includes("--self-test")) {
  const failures = [];
  const expect = (what, condition) => {
    if (!condition) failures.push(what);
  };
  /* The rule a file is refused under, or null if it parses. */
  const refusedAs = (text, options) => {
    try {
      parse(text, options);
      return null;
    } catch (error) {
      if (!(error instanceof ReleaseNotesRefusal)) throw error;
      return error.rule;
    }
  };

  const front = (overrides = {}) => {
    const f = {
      version: '"0.5.0"',
      title: "The command, anywhere",
      date: "2026-11-20",
      status: "published",
      summary: '"Zoom the window, and install the command anywhere."',
      requirements: '"macOS 13+ · Apple Silicon"',
      ...overrides,
    };
    return [
      "---",
      ...Object.entries(f)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${k}: ${v}`),
      "---",
      "",
    ];
  };
  const file = (body, overrides) => [...front(overrides), ...body].join("\n");
  const known = new Set(["LC-258c", "LC-285r", "LC-60"]);
  const ticketExists = (key) => known.has(key);

  const valid = file([
    "## Before you update",
    "",
    "- **Close any terminal you are using.** Restarting ends the shells the",
    "  app started. (LC-60)",
    "",
    "## New",
    "",
    "- **Zoom the window.** ⌘+, ⌘− and ⌘0 zoom from 50% to 200%. (LC-258c)",
    "- **Open *Settings → Updates* from the menu.** It is one click away.",
    "",
    "## Fixed",
    "",
    "- **Install the command anywhere.** *Install* asks for a password once. (LC-285r)",
    "",
    "## Security",
    "",
    "- **A fix to version `0.3.1`.** It reads `Done.` now, not `Done`.",
    "",
    "## Known limitations",
    "",
    "- The admin prompt has not been tried on every kind of Mac.",
    "",
  ]);

  /* A valid file, and its record. */
  const record = parse(valid, { file: "v0.5.0.md", ticketExists });
  expect("the version is read", record.version === "0.5.0");
  expect("the title is read", record.title === "The command, anywhere");
  expect("the date is a day", record.date === "2026-11-20");
  expect(
    "the categories keep their order",
    record.categories.map((c) => c.id).join() === "before,new,fixed,security",
  );
  const zoom = record.categories[1].changes[0];
  expect("a lead is the bold text", zoom.lead === "Zoom the window.");
  expect(
    "a body has no ticket in it",
    zoom.body === "⌘+, ⌘− and ⌘0 zoom from 50% to 200%.",
  );
  expect("one ticket is read", zoom.ticket === "LC-258c");
  expect(
    "zero tickets is a change with no reference",
    record.categories[1].changes[1].ticket === null,
  );
  expect(
    "a lead may carry its own emphasis",
    record.categories[1].changes[1].lead ===
      "Open *Settings → Updates* from the menu.",
  );
  expect(
    "a wrapped item reads as one",
    record.categories[0].changes[0].body ===
      "Restarting ends the shells the app started.",
  );
  expect(
    "a body may quote a full stop and name a version",
    record.categories[3].changes[0].body ===
      "It reads `Done.` now, not `Done`.",
  );
  expect(
    "limitations are plain text",
    record.limitations.join() ===
      "The admin prompt has not been tried on every kind of Mac.",
  );
  expect(
    "a release with no limitations has none",
    parse(file(["## New", "", "- **A.** B.", ""])).limitations.length === 0,
  );

  /* Each refusal fires on a minimal bad file, under its own rule. */
  const one = ["## New", "", "- **A.** B.", ""];
  const refusals = [
    ["no frontmatter", "## New\n\n- **A.** B.\n", "frontmatter-missing"],
    ["an unclosed frontmatter", "---\nversion: x\n", "frontmatter-missing"],
    ["an unknown field", file(one, { product: "LongClaw" }), "field-unknown"],
    [
      "the old milestone field",
      file(one, { milestone: '"M8"' }),
      "field-unknown",
    ],
    ["a missing summary", file(one, { summary: undefined }), "field-missing"],
    ["a missing status", file(one, { status: undefined }), "field-missing"],
    ["a v on the version", file(one, { version: '"v0.5.0"' }), "field-shape"],
    [
      "a date that is not a day",
      file(one, { date: "2026-02-30" }),
      "field-shape",
    ],
    ["an unclosed quote", file(one, { title: '"The command' }), "field-shape"],
    ["a bare value YAML misreads", file(one, { title: "A: B" }), "field-shape"],
    ["a bare number", file(one, { title: "123" }), "field-shape"],
    ["a bare boolean", file(one, { title: "yes" }), "field-shape"],
    ["a bare null", file(one, { requirements: "null" }), "field-shape"],
    ["a bare timestamp", file(one, { title: "2026-11-20" }), "field-shape"],
    ["a bare sexagesimal", file(one, { title: "1:20" }), "field-shape"],
    ["a bare time", file(one, { title: "12:30:00" }), "field-shape"],
    [
      "a bare sexagesimal with an underscore",
      file(one, { title: "1_0:20" }),
      "field-shape",
    ],
    [
      "a bare semver-less version",
      file(one, { version: "0.5" }),
      "field-shape",
    ],
    ["a status of neither", file(one, { status: "shipped" }), "status"],
    ["an empty summary", file(one, { summary: '""' }), "summary-empty"],
    [
      "a summary of 201 characters",
      file(one, { summary: JSON.stringify("x".repeat(201)) }),
      "summary-too-long",
    ],
    [
      "an unknown section",
      file(["## Removed", "", "- **A.** B.", ""]),
      "section-unknown",
    ],
    [
      "the old Updating section",
      file(["## Updating from 0.4.0", "", "- **A.** B."]),
      "section-unknown",
    ],
    [
      "a title heading",
      file(["# LongClaw 0.5.0", "", ...one]),
      "section-unknown",
    ],
    [
      "a subheading",
      file([...one, "### More", "", "- **A.** B."]),
      "section-unknown",
    ],
    [
      "sections out of order",
      file(["## Fixed", "", "- **A.** B.", "", "## New", "", "- **A.** B."]),
      "section-order",
    ],
    ["a section twice", file([...one, ...one]), "section-order"],
    [
      "an empty section",
      file(["## New", "", "## Fixed", "", "- **A.** B."]),
      "section-empty",
    ],
    [
      "an empty last section",
      file([...one, "## Known limitations", ""]),
      "section-empty",
    ],
    [
      "limitations and no change",
      file(["## Known limitations", "", "- A."]),
      "section-empty",
    ],
    [
      "prose before the sections",
      file(["Three changes.", "", ...one]),
      "prose-outside-section",
    ],
    [
      "prose inside a section",
      file([...one, "Three changes."]),
      "not-a-list-item",
    ],
    [
      "a nested list",
      file(["## New", "", "- **A.** B.", "  - **C.** D."]),
      "not-a-list-item",
    ],
    ["a * bullet", file(["## New", "", "* **A.** B."]), "not-a-list-item"],
    ["a change with no lead", file(["## New", "", "- A. B."]), "change-lead"],
    [
      "a lead with no full stop",
      file(["## New", "", "- **A** B."]),
      "change-lead",
    ],
    [
      "a lead with no body",
      file(["## New", "", "- **A.** (LC-60)"]),
      "change-body",
    ],
    ["a lead alone", file(["## New", "", "- **A.**"]), "change-body"],
    [
      "two tickets in one",
      file(["## New", "", "- **A.** B. (LC-60, LC-258c)"]),
      "change-two-tickets",
    ],
    [
      "two tickets apart",
      file(["## New", "", "- **A.** B. (LC-60) (LC-258c)"]),
      "change-two-tickets",
    ],
    [
      "a ticket in the prose",
      file(["## New", "", "- **A.** As LC-60 said, B."]),
      "change-ticket-placement",
    ],
    [
      "a ticket in the lead",
      file(["## New", "", "- **Fix LC-60.** Body."]),
      "change-ticket-placement",
    ],
    [
      "a ticket in the lead and one at the end",
      file(["## New", "", "- **Fix LC-60.** Body. (LC-258c)"]),
      "change-two-tickets",
    ],
    [
      "an unknown ticket in the lead",
      file(["## New", "", "- **Fix LC-999x.** Body."]),
      "change-ticket-placement",
    ],
    [
      "an empty change",
      file(["## New", "", "- **A.** B.", "- "]),
      "not-a-list-item",
    ],
    [
      "an empty limitation",
      file([...one, "## Known limitations", "", "- A.", "-  "]),
      "not-a-list-item",
    ],
    [
      "a ticket in a limitation",
      file([...one, "## Known limitations", "", "- A. (LC-60)"]),
      "limitation-ticket",
    ],
    [
      "a ticket not in the tree",
      file(["## New", "", "- **A.** B. (LC-999x)"]),
      "ticket-missing",
    ],
  ];
  for (const [what, text, rule] of refusals) {
    const got = refusedAs(text, { ticketExists });
    expect(`${what} is refused as ${rule} (got ${got})`, got === rule);
  }
  expect(
    "a version that differs from the file name is refused",
    refusedAs(file(one), { file: "v0.4.0.md" }) === "version-mismatch",
  );
  expect(
    "a summary of exactly 200 characters passes",
    refusedAs(file(one, { summary: JSON.stringify("é".repeat(200)) })) === null,
  );
  expect(
    "a quoted number, a bare semver and a bare day are text where they should be",
    refusedAs(file(one, { title: '"123"', version: "0.5.0" })) === null,
  );
  expect(
    "a ticket goes unchecked when nothing says what the tree holds",
    refusedAs(file(["## New", "", "- **A.** B. (LC-999x)"])) === null,
  );
  try {
    parse(file(["## New", "", "- **A** B."]), { file: "v0.5.0.md" });
    failures.push("a refusal is thrown");
  } catch (error) {
    expect(
      "a refusal names the file, the line and the rule",
      error.message.startsWith("v0.5.0.md:12:") &&
        error.message.endsWith("[change-lead]") &&
        error.line === 12,
    );
  }

  /* Drafts: the site skips them, the release path refuses them. */
  const draft = parse(file(one, { status: "draft" }));
  expect(
    "the site loader's filter skips a draft",
    published([record, draft]).length === 1 &&
      published([record, draft])[0] === record,
  );
  const refusesDraft = (fn) => {
    try {
      fn();
      return false;
    } catch (error) {
      return error instanceof ReleaseNotesRefusal && error.rule === "draft";
    }
  };
  expect(
    "the GitHub body refuses a draft",
    refusesDraft(() => renderGitHub(draft, { previous: "0.4.0" })),
  );
  expect(
    "the manifest notes refuse a draft",
    refusesDraft(() => renderManifest(draft)),
  );

  /* The GitHub body. */
  const github = renderGitHub(record, { previous: "0.4.0" });
  expect(
    "the GitHub body opens on the summary",
    github.startsWith(record.summary),
  );
  expect("the GitHub body carries no frontmatter", !github.includes("status:"));
  expect(
    "each category is a heading, in order",
    github.indexOf("## Before you update") < github.indexOf("## New") &&
      github.indexOf("## New") < github.indexOf("## Fixed") &&
      github.indexOf("## Fixed") < github.indexOf("## Security"),
  );
  expect(
    "a change keeps its lead and body, and links its ticket at the tag",
    github.includes(
      "- **Zoom the window.** ⌘+, ⌘− and ⌘0 zoom from 50% to 200%. ([LC-258c](https://github.com/sachinjain024/longclaw/blob/v0.5.0/.longclaw/tickets/LC-258c/ticket.md))",
    ),
  );
  expect(
    "a change with no ticket has no reference",
    github.includes(
      "- **Open *Settings → Updates* from the menu.** It is one click away.\n",
    ),
  );
  expect(
    "the limitations link to the standing list",
    github.includes("## Known limitations") &&
      github.includes(
        "[All known limitations](https://longclaw.io/docs/known-limitations)",
      ),
  );
  expect(
    "the full changelog line points at the release's anchor",
    github.includes(
      "Full changelog: [longclaw.io/changelog](https://longclaw.io/changelog#v0-5-0)",
    ),
  );
  expect(
    "the compare line is last",
    github
      .trimEnd()
      .endsWith(
        "Every commit: [v0.4.0…v0.5.0](https://github.com/sachinjain024/longclaw/compare/v0.4.0...v0.5.0)",
      ),
  );
  expect(
    "no Download and update section and no checksum",
    !/download and update|sha-?256/i.test(github),
  );
  const first = renderGitHub(record, { previous: null });
  expect(
    "a first release has no compare line",
    !first.includes("Every commit"),
  );
  expect(
    "a first release still links the changelog",
    first.trimEnd().endsWith("(https://longclaw.io/changelog#v0-5-0)"),
  );
  const bare = parse(file(one));
  expect(
    "a release with no limitations has no limitations section or link",
    !renderGitHub(bare, { previous: null }).includes("limitations"),
  );
  let demanded = false;
  try {
    renderGitHub(record);
  } catch {
    demanded = true;
  }
  expect("the GitHub body demands the previous version", demanded);

  /* The manifest's notes. */
  const notes = renderManifest(record);
  expect("the notes open on the summary", notes.startsWith(record.summary));
  expect(
    "Before you update keeps its body",
    notes.includes(
      "- **Close any terminal you are using.** Restarting ends the shells the app started.",
    ),
  );
  expect(
    "the other categories carry their leads only",
    notes.includes("- **Zoom the window.**\n") &&
      !notes.includes("50% to 200%"),
  );
  expect("the notes carry no references", !/LC-\d/.test(notes));
  expect("the notes carry no limitations", !notes.includes("admin prompt"));
  expect(
    "the notes are grouped under the category headings",
    notes.includes("## Before you update") && notes.includes("## Security"),
  );

  /* The ordering helper behind the compare line. */
  expect(
    "the previous version is the one before, by semver",
    previousVersion("0.10.0", ["0.9.1", "0.2.0", "0.10.0", "0.11.0"]) ===
      "0.9.1",
  );
  expect(
    "the first release has no previous",
    previousVersion("0.1.0", ["0.1.0", "0.2.0"]) === null,
  );

  /* The check over a directory. */
  const scratch = mkdtempSync(join(tmpdir(), "release-notes-"));
  try {
    const notesDir = join(scratch, "notes");
    const ticketsDir = join(scratch, "tickets");
    mkdirSync(notesDir);
    mkdirSync(join(ticketsDir, "LC-60"), { recursive: true });
    writeFileSync(join(ticketsDir, "LC-60", "ticket.md"), "");
    writeFileSync(
      join(notesDir, "v0.5.0.md"),
      file(["## New", "", "- **A.** B. (LC-60)", ""]),
    );
    writeFileSync(
      join(notesDir, "v0.4.0.md"),
      file(["## New", "", "- **A.** B.", ""], { version: '"0.4.0"' }),
    );
    const good = check({ notesDir, ticketsDir });
    expect("a clean directory has no refusals", good.refusals.length === 0);
    expect(
      "the check returns the records in version order",
      good.records.map((r) => r.version).join() === "0.4.0,0.5.0",
    );
    writeFileSync(
      join(notesDir, "v0.6.0.md"),
      file(["## New", "", "- **A.** B. (LC-61)", ""], { version: '"0.6.0"' }),
    );
    writeFileSync(join(notesDir, "README.md"), "");
    const bad = check({ notesDir, ticketsDir });
    expect(
      "the check finds a ticket missing from the tree",
      bad.refusals.some(
        (r) => r.startsWith("v0.6.0.md:") && r.endsWith("[ticket-missing]"),
      ),
    );
    expect(
      "the check refuses a file that is not release notes",
      bad.refusals.some(
        (r) => r.startsWith("README.md:") && r.endsWith("[file-name]"),
      ),
    );

    /* The body the release script writes for `gh release create`. */
    const dirs = { notesDir, ticketsDir };
    const refusedBodyAs = (version) => {
      try {
        githubReleaseBody(version, dirs);
        return null;
      } catch (error) {
        if (!(error instanceof ReleaseNotesRefusal)) throw error;
        return error.rule;
      }
    };
    const body = githubReleaseBody("0.5.0", dirs);
    expect(
      "the release body is the GitHub rendering, compared with the file before",
      body ===
        renderGitHub(parse(readFileSync(join(notesDir, "v0.5.0.md"), "utf8")), {
          previous: "0.4.0",
        }) &&
        body.includes(
          "([LC-60](https://github.com/sachinjain024/longclaw/blob/v0.5.0/.longclaw/tickets/LC-60/ticket.md))",
        ) &&
        body.trimEnd().endsWith("/compare/v0.4.0...v0.5.0)"),
    );
    expect(
      "the release body of the first file has no compare line",
      !githubReleaseBody("0.4.0", dirs).includes("Every commit") &&
        githubReleaseBody("0.4.0", dirs)
          .trimEnd()
          .endsWith("(https://longclaw.io/changelog#v0-4-0)"),
    );
    expect(
      "the release body refuses a ticket missing from the tree",
      refusedBodyAs("0.6.0") === "ticket-missing",
    );
    expect(
      "the release body refuses a version with no notes",
      refusedBodyAs("0.9.0") === "notes-missing",
    );
    writeFileSync(
      join(notesDir, "v0.7.0.md"),
      file(["## New", "", "- **A.** B.", ""], {
        version: '"0.7.0"',
        status: "draft",
      }),
    );
    expect(
      "the release body refuses a draft",
      refusedBodyAs("0.7.0") === "draft",
    );
    writeFileSync(
      join(notesDir, "v0.8.0.md"),
      file(["## New", "", "- **A.** B.", ""], { version: '"0.8.0"' }),
    );
    expect(
      "the compare line skips a draft that never shipped",
      githubReleaseBody("0.8.0", dirs)
        .trimEnd()
        .endsWith("/compare/v0.6.0...v0.8.0)"),
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  /* The release script cannot run in the gate — it signs, builds and talks to
     Apple — so what is held here is that it uses the body above: generated
     before the build, so a draft stops it before anything is spent, and named
     in --notes-file in place of the source file. */
  const releaseScript = readFileSync(join(here, "release-macos.mjs"), "utf8");
  const generatedAt = releaseScript.indexOf("githubReleaseBody(version");
  expect(
    "release-macos generates the body, and refuses a draft, before it builds",
    generatedAt !== -1 &&
      generatedAt < releaseScript.indexOf('step("Building and signing"') &&
      /error instanceof ReleaseNotesRefusal\)\) throw error;\s*die\(/.test(
        releaseScript,
      ),
  );
  const cleanAt = releaseScript.indexOf(
    'spawnSync("git", ["status", "--porcelain"]',
  );
  expect(
    "release-macos refuses a dirty tree before it builds, and --no-build holds the built commit",
    cleanAt !== -1 &&
      cleanAt < releaseScript.indexOf('step("Building and signing"') &&
      /dirty\.stdout\.trim\(\) !== ""\) \{\s*die\(/.test(releaseScript) &&
      releaseScript.includes(
        "writeFileSync(BUILT_FROM, `${releaseCommit}\\n`)",
      ) &&
      /if \(builtFrom !== releaseCommit\) \{\s*die\(/.test(releaseScript),
  );
  expect(
    "release-macos names the generated body in --notes-file, not the source file, and tags the commit it built with --target",
    releaseScript.includes("--notes-file ${shellWord(githubBodyPath)}") &&
      releaseScript.includes("--target ${shellWord(releaseCommit)}") &&
      !/--notes-file[^\n]*docs\/release-notes/.test(releaseScript),
  );

  if (failures.length > 0) {
    console.error(
      `release-notes --self-test: ${failures.length} failure(s)\n  ${failures.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log(
    "release-notes: the format, its refusals and its renderings hold, in both directions",
  );
}
