#!/usr/bin/env node
/**
 * The update manifest, the notes that go in it (LC-256a, D8), and the shape
 * the archive it points at has to have (LC-265y).
 *
 * An installed copy of LongClaw learns that a newer one exists by fetching one
 * static JSON file from the latest GitHub release
 * ([ADR 0014](../../../docs/adr/0014-one-optional-check-for-a-newer-longclaw.md)).
 * This is what writes that file.
 *
 * **It is its own module, and it has a self-test, because a release must never
 * be the first time this code runs.** `release-macos.mjs` is driven by hand,
 * once per version, on one machine, with Apple in the loop — the worst possible
 * place to discover that a notes extractor returns the frontmatter or that a
 * manifest names the wrong platform. Everything here is a pure function of its
 * arguments, so `--self-test` can run all of it in the gate.
 *
 * **The notes come from `docs/release-notes/`, which the site's changelog also
 * follows.** One source, so the sentence the app's Updates pane shows is the
 * sentence the site shows. Retyping them into the manifest is the version of
 * this that drifts.
 *
 * Usage: node scripts/update-manifest.mjs --self-test
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

import { ALLOWED_UPDATE_HOSTS, onAllowedUpdateHost } from "./update-hosts.mjs";

import {
  CATEGORIES,
  ReleaseNotesRefusal,
  parse,
  renderManifest,
} from "./release-notes.mjs";

/**
 * The one platform v0 ships, as Tauri's updater names it.
 *
 * One entry, matching the one artefact the release produces. A manifest naming
 * platforms the release does not build would offer an update that 404s.
 */
export const PLATFORM = "darwin-aarch64";

/**
 * The update manifest's notes for one version (LC-271h, spec D9).
 *
 * **One parser.** The notes are `renderManifest` over the record
 * `release-notes.mjs` parses — the parser the site's changelog and the GitHub
 * body use — so the pane cannot read a release differently from them. What
 * the pane gets is the summary, then each category as `##` with its leads
 * only, except *Before you update*, which keeps its sentence. No references,
 * no limitations, and only this version: someone two releases behind reads the
 * latest.
 *
 * It refuses what the release must not ship: no file for the version, a file
 * that breaks the format or cites a missing ticket, a draft, and notes that
 * came out of the renderer in any shape but the grouped one.
 */
export function manifestNotesFor(version, { notesDir, ticketsDir }) {
  const name = `v${version}.md`;
  const path = join(notesDir, name);
  if (!existsSync(path)) {
    throw new ReleaseNotesRefusal(
      "notes-missing",
      `no release notes at ${path} — the manifest takes its notes from there, so write them before shipping`,
      { file: name },
    );
  }
  const notes = renderManifest(
    parse(readFileSync(path, "utf8"), {
      file: name,
      ticketExists: (key) => existsSync(join(ticketsDir, key, "ticket.md")),
    }),
  );
  const complaints = notesComplaints(notes);
  if (complaints.length > 0) {
    throw new ReleaseNotesRefusal(
      "manifest-shape",
      `the manifest notes for v${version} are not in the grouped shape: ${complaints.join("; ")}`,
      { file: name },
    );
  }
  return notes;
}

const CATEGORY_HEADINGS = CATEGORIES.map((category) => category.heading);
const BEFORE = CATEGORIES.find((category) => category.id === "before").heading;

/**
 * What is wrong with a manifest's notes, as sentences, or nothing (D9).
 *
 * **The pane cannot tell new notes from old prose, so this is what does.** A
 * pane built with LC-271h styles `.upd-notes` as a summary and labelled lists
 * unconditionally, because it is only ever handed a release newer than itself
 * (ticket decision D). That promise is kept here: the grouped shape is
 *
 *     One-sentence summary.
 *
 *     ## New
 *
 *     - **A lead.**
 *
 * — a summary line, then one or more category headings in the one order, each
 * over a list of bold leads. Only *Before you update* carries a sentence after
 * its lead. Nothing else: no frontmatter, no title, no prose paragraph, no
 * Known limitations, no ticket reference.
 */
export function notesComplaints(notes) {
  const found = [];
  if (typeof notes !== "string" || notes.trim() === "") {
    return ["the notes are empty"];
  }
  const lines = notes.split("\n");
  const summary = lines[0];
  if (summary.trim() === "" || /^(#|-|\*|>|---)/.test(summary)) {
    found.push(`the notes do not open on the one-sentence summary: ${summary}`);
  } else if (lines[1] !== undefined && lines[1].trim() !== "") {
    found.push("the summary is more than one line");
  }

  let heading = null;
  let last = -1;
  let changes = 0;
  const close = () => {
    if (heading !== null && changes === 0) {
      found.push(`## ${heading} has no changes under it`);
    }
  };
  for (const [index, line] of lines.entries()) {
    if (index === 0 || line.trim() === "") continue;
    const section = line.match(/^## (.+)$/);
    if (section) {
      close();
      const at = CATEGORY_HEADINGS.indexOf(section[1]);
      if (at === -1) {
        found.push(
          `## ${section[1]} is not a category — the pane shows ${CATEGORY_HEADINGS.join(", ")}`,
        );
      } else if (at <= last) {
        found.push(`## ${section[1]} is out of order, or repeated`);
      } else {
        last = at;
      }
      heading = section[1];
      changes = 0;
      continue;
    }
    const change = line.match(/^- \*\*([^*]+)\*\*(?: (.+))?$/);
    if (!change) {
      found.push(
        heading === null
          ? `prose after the summary and before any category: ${line}`
          : `not a lead under ## ${heading}: ${line}`,
      );
      continue;
    }
    if (heading === null) {
      found.push(`a change before any category: ${line}`);
    }
    changes += 1;
    if (change[2] !== undefined && heading !== BEFORE) {
      found.push(
        `a change under ## ${heading} carries its sentence; only ${BEFORE} does: ${line}`,
      );
    }
    if (change[2] === undefined && heading === BEFORE) {
      found.push(`a change under ## ${BEFORE} lost its sentence: ${line}`);
    }
  }
  close();
  if (last === -1) found.push("the notes have no category");
  if (/\bLC-\d+[a-z]?\b/.test(notes)) {
    found.push("the notes carry a ticket reference, which the pane hides");
  }
  return found;
}

/**
 * The manifest, exactly as Tauri's updater reads it.
 *
 * `version` carries no leading `v`: the plugin compares it as semver against
 * the running bundle's own version, and `v0.2.0` does not parse. `notes` must
 * be in the grouped shape (`notesComplaints`), because the pane styles them as
 * that shape without asking.
 */
export function updateManifest({
  version,
  notes,
  signature,
  archiveUrl,
  pubDate,
}) {
  for (const [name, value] of Object.entries({
    version,
    signature,
    archiveUrl,
    pubDate,
  })) {
    if (typeof value !== "string" || value.length === 0) {
      throw new Error(`the manifest needs a ${name}`);
    }
  }
  if (version.startsWith("v")) {
    throw new Error(
      `version must be bare semver for the updater to compare it, got ${version}`,
    );
  }
  if (!archiveUrl.startsWith("https://")) {
    throw new Error(`the archive URL must be https, got ${archiveUrl}`);
  }
  // The app downloads from its allowed hosts only, and answers "blocked" to
  // a manifest that names any other. Such a release would update nobody.
  if (!onAllowedUpdateHost(archiveUrl)) {
    throw new Error(
      `the archive URL must be on a host the app downloads from (${ALLOWED_UPDATE_HOSTS.join(", ")}), got ${archiveUrl}`,
    );
  }
  const complaints = notesComplaints(notes);
  if (complaints.length > 0) {
    throw new Error(
      `the notes are not in the grouped shape the pane reads: ${complaints.join("; ")}`,
    );
  }
  return {
    version,
    notes,
    pub_date: pubDate,
    platforms: {
      [PLATFORM]: { signature, url: archiveUrl },
    },
  };
}

/**
 * Whether a published manifest is the one this release just made.
 *
 * The last step of a release, and the one that catches the failure the whole
 * feature exists to avoid: a release that ships and updates nobody, because the
 * manifest was not refreshed. It is a separate question from "did the upload
 * succeed" — an upload can succeed against the wrong release.
 */
export function manifestNamesVersion(manifest, version) {
  const found = [];
  if (manifest?.version !== version) {
    found.push(
      `the published manifest names version ${manifest?.version ?? "nothing"}, and this release is ${version}`,
    );
  }
  const platform = manifest?.platforms?.[PLATFORM];
  if (!platform) {
    found.push(`the published manifest has no ${PLATFORM} entry`);
  } else {
    if (!platform.url?.includes(version)) {
      found.push(
        `the ${PLATFORM} archive URL does not name this version: ${platform.url}`,
      );
    }
    if (!platform.signature) {
      found.push(`the ${PLATFORM} entry carries no signature`);
    }
  }
  return found;
}

/* ------------------------------------------------- the archive's own shape */

/**
 * One record's value out of a pax extended header's body, or null.
 *
 * The body is a run of `<length> <key>=<value>\n` records, where `<length>` is
 * a decimal count of the whole record — its own digits and the newline
 * included. The first record with the key wins, which is the one the `tar`
 * crate takes. Anything the format does not allow ends the walk rather than
 * throwing: this runs on a release artifact, and a name the reader cannot
 * account for leaves the header's own name standing.
 */
function paxRecord(body, key) {
  for (let at = 0; at < body.length;) {
    const space = body.indexOf(0x20, at);
    if (space === -1) break;
    const length = Number.parseInt(
      body.subarray(at, space).toString("utf8"),
      10,
    );
    if (!Number.isInteger(length) || at + length > body.length) break;
    if (length <= space - at) break;
    const record = body.subarray(space + 1, at + length).toString("utf8");
    const equals = record.indexOf("=");
    if (equals !== -1 && record.slice(0, equals) === key) {
      return record.slice(equals + 1).replace(/\n$/, "");
    }
    at += length;
  }
  return null;
}

/**
 * Every entry in a `.app.tar.gz`, read the way the updater reads it (LC-265y).
 *
 * **This walks the tar headers itself, and that is the whole point.** Apple's
 * `bsdtar` folds AppleDouble entries — the `._name` files macOS writes to carry
 * a file's extended attributes — back into xattrs as it reads, so `tar tzf`
 * shows an archive full of them as clean. The Rust `tar` crate inside
 * `tauri-plugin-updater` does not: it sees each `._name` as an ordinary file.
 * Checking the release artifact with the same tool that made it is what let
 * 0.3.0 ship an archive no installed copy could extract, so the check has to
 * read the bytes rather than ask macOS.
 *
 * **The name an entry is unpacked under is not always the name in its header
 * block.** `tar::Entry::path` prefers a GNU long-name entry (`L`), then a pax
 * `path` record (`x`), and only then the header's own `prefix` and `name`
 * fields, so a reader that took the header alone would vouch for one file and
 * the updater would write another. This resolves the name in that order, and
 * consumes the metadata entries rather than listing them — as the crate does,
 * which unpacks each of them to nothing. A pax *global* header (`g`) is
 * consumed too, and its records are deliberately not applied: the crate does
 * not apply them either.
 */
export function tarEntryNames(gzipped) {
  const tar = gunzipSync(gzipped);
  const names = [];
  let longName = null;
  let paxPath = null;
  for (let offset = 0; offset + 512 <= tar.length;) {
    const block = tar.subarray(offset, offset + 512);
    if (block.every((byte) => byte === 0)) break;
    const field = (start, length) => {
      const raw = block.subarray(start, start + length);
      const end = raw.indexOf(0);
      return raw.subarray(0, end === -1 ? raw.length : end).toString("utf8");
    };
    const size = Number.parseInt(field(124, 12).trim() || "0", 8) || 0;
    const kind = String.fromCharCode(block[156]);
    const body = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;

    /* The three entries that name the entry after them rather than themselves,
       and the one — `K`, a long link target — that names neither. */
    if (kind === "L") {
      longName = body.toString("utf8").replace(/\0+$/, "");
      continue;
    }
    if (kind === "x") {
      paxPath = paxRecord(body, "path");
      continue;
    }
    if (kind === "g" || kind === "K") continue;

    const name = field(0, 100);
    const prefix = field(345, 155);
    names.push(longName ?? paxPath ?? (prefix ? `${prefix}/${name}` : name));
    longName = null;
    paxPath = null;
  }
  return names;
}

/**
 * What is wrong with an update archive's shape, as sentences, or nothing.
 *
 * Two rules, both of which 0.3.0's archive broke and neither of which any
 * command anyone would have run on it would have shown:
 *
 * 1. **No AppleDouble entries.** `tauri-plugin-updater` strips the leading
 *    path component of every entry before extracting it, so `._LongClaw.app` —
 *    one component — becomes the empty path, and the updater tries to unpack a
 *    163-byte file onto its own extraction directory. It fails on the archive's
 *    first entry, and the pane says *The download didn't finish.*
 * 2. **One thing at the root, and it is the bundle.** The same stripping means
 *    the root component is thrown away, so an archive with two of them
 *    interleaves two trees into one directory.
 */
export function archiveComplaints(names, bundleName) {
  const found = [];
  if (names.length === 0) {
    found.push("the archive has no entries at all");
    return found;
  }

  const appleDouble = names.filter((name) =>
    (name.split("/").pop() ?? "").startsWith("._"),
  );
  if (appleDouble.length > 0) {
    found.push(
      `the archive carries ${appleDouble.length} AppleDouble entr${appleDouble.length === 1 ? "y" : "ies"}, starting with \`${appleDouble[0]}\` — ` +
        "the updater cannot extract these and will fail on the first one. " +
        "Pack with COPYFILE_DISABLE=1 in the environment.",
    );
  }

  const roots = [
    ...new Set(names.map((name) => name.split("/")[0]).filter(Boolean)),
  ];
  const strangers = roots.filter((root) => root !== bundleName);
  if (strangers.length > 0) {
    found.push(
      `the archive has more than ${bundleName} at its root: ${strangers.join(", ")}`,
    );
  }
  if (!roots.includes(bundleName)) {
    found.push(`the archive does not contain ${bundleName}`);
  }
  return found;
}

/* ------------------------------------------------------------------ self-test */

if (process.argv.includes("--self-test")) {
  const failures = [];
  const check = (what, condition) => {
    if (!condition) failures.push(what);
  };

  /* The notes: a release-notes file through the one parser and renderer, and
     then the shape the pane reads, held in both directions. */
  const release = [
    "---",
    'version: "0.5.0"',
    "title: The command, anywhere",
    "date: 2026-11-20",
    "status: published",
    'summary: "Zoom the window, and install the command anywhere."',
    'requirements: "macOS 13+ · Apple Silicon"',
    "---",
    "",
    "## Before you update",
    "",
    "- **Close any terminal you are using.** Restarting ends the shells the app started.",
    "",
    "## New",
    "",
    "- **Zoom the window.** ⌘+, ⌘− and ⌘0 zoom from 50% to 200%. (LC-258c)",
    "",
    "## Fixed",
    "",
    "- **A failed update keeps the app you had.** It is swapped in one step.",
    "",
    "## Known limitations",
    "",
    "- The admin prompt has not been tried on every kind of Mac.",
    "",
  ].join("\n");
  const notes = renderManifest(parse(release));
  check(
    "the rendered notes are in the grouped shape",
    notesComplaints(notes).length === 0,
  );
  check(
    "the notes open on the summary",
    notes.startsWith("Zoom the window, and install the command anywhere."),
  );
  check(
    "Before you update keeps its sentence",
    notes.includes(
      "- **Close any terminal you are using.** Restarting ends the shells",
    ),
  );
  check(
    "the other categories carry their leads only",
    notes.includes("- **Zoom the window.**\n") && !notes.includes("50%"),
  );
  check(
    "no reference and no limitation reaches the notes",
    !notes.includes("LC-258c") && !notes.includes("admin prompt"),
  );

  /* Every published release in the tree renders to the shape, so the file the
     next release ships is checked in every PR rather than on release day. */
  const notesDir = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../../docs/release-notes",
  );
  const ticketsDir = resolve(notesDir, "../../.longclaw/tickets");
  for (const name of readdirSync(notesDir)) {
    const version = name.match(/^v(\d+\.\d+\.\d+)\.md$/)?.[1];
    if (!version) continue;
    if (
      !readFileSync(join(notesDir, name), "utf8").includes("status: published")
    )
      continue;
    try {
      manifestNotesFor(version, { notesDir, ticketsDir });
    } catch (error) {
      failures.push(
        `${name} does not render to manifest notes: ${error.message}`,
      );
    }
  }

  /* The other direction: what 0.4.0's manifest carried, and each way the shape
     can be broken, is refused. */
  const complains = (what, text) =>
    check(what, notesComplaints(text).length > 0);
  complains(
    "the old prose notes are refused",
    [
      "Three changes. The `longclaw` command now installs anywhere.",
      "",
      "**How to use it** — project folders.",
      "",
      "## Requirements",
      "",
      "- macOS 13 or later.",
    ].join("\n"),
  );
  complains(
    "frontmatter is refused",
    "---\nstatus: published\n---\n\n## New\n\n- **A lead.**",
  );
  complains("empty notes are refused", "");
  complains("a summary with no category is refused", "Just a sentence.");
  complains(
    "Known limitations is refused",
    "Summary.\n\n## New\n\n- **A lead.**\n\n## Known limitations\n\n- **Something.**",
  );
  complains(
    "a category out of order is refused",
    "Summary.\n\n## Fixed\n\n- **A lead.**\n\n## New\n\n- **A lead.**",
  );
  complains(
    "a body after a lead outside Before you update is refused",
    "Summary.\n\n## New\n\n- **A lead.** And its sentence.",
  );
  complains(
    "a Before you update lead without its sentence is refused",
    "Summary.\n\n## Before you update\n\n- **Close the terminal.**",
  );
  complains(
    "a ticket reference is refused",
    "Summary.\n\n## New\n\n- **A lead (LC-258c).**",
  );
  complains(
    "a category with no changes is refused",
    "Summary.\n\n## New\n\n## Fixed\n\n- **A lead.**",
  );
  complains(
    "a paragraph under a category is refused",
    "Summary.\n\n## New\n\nSome prose.",
  );
  let refusedOldNotes = false;
  try {
    updateManifest({
      version: "0.2.0",
      notes: "The board remembers its scroll.\n\nMore prose.",
      signature: "x",
      archiveUrl: "https://github.com/v0.2.0/a.tar.gz",
      pubDate: "now",
    });
  } catch {
    refusedOldNotes = true;
  }
  check("a manifest is not built from notes in the old shape", refusedOldNotes);
  let refusedDraft = false;
  try {
    renderManifest(
      parse(release.replace("status: published", "status: draft")),
    );
  } catch (error) {
    refusedDraft = error instanceof ReleaseNotesRefusal;
  }
  check("a draft never becomes manifest notes", refusedDraft);

  const manifest = updateManifest({
    version: "0.2.0",
    notes,
    signature: "dW50cnVzdGVk",
    archiveUrl:
      "https://github.com/sachinjain024/longclaw/releases/download/v0.2.0/LongClaw.app.tar.gz",
    pubDate: "2026-09-19T00:00:00.000Z",
  });
  check(
    "the manifest names the platform",
    Boolean(manifest.platforms[PLATFORM]),
  );
  check("the manifest carries the notes", manifest.notes === notes);
  check(
    "the published manifest is accepted when it matches",
    manifestNamesVersion(manifest, "0.2.0").length === 0,
  );

  // Both directions. A checker that accepted everything would satisfy the case
  // above just as well as the right one does.
  check(
    "a manifest for another version is caught",
    manifestNamesVersion(manifest, "0.3.0").length > 0,
  );
  check(
    "a manifest with no platform entry is caught",
    manifestNamesVersion({ version: "0.2.0", platforms: {} }, "0.2.0").length >
      0,
  );
  check(
    "a manifest whose URL names another version is caught",
    manifestNamesVersion(
      {
        version: "0.2.0",
        platforms: {
          [PLATFORM]: { signature: "x", url: "https://x/v0.1.0/a.tar.gz" },
        },
      },
      "0.2.0",
    ).length > 0,
  );
  check(
    "an unsigned entry is caught",
    manifestNamesVersion(
      {
        version: "0.2.0",
        platforms: { [PLATFORM]: { url: "https://x/v0.2.0/a.tar.gz" } },
      },
      "0.2.0",
    ).length > 0,
  );

  const refuses = (what, build) => {
    try {
      build();
      failures.push(what);
    } catch {
      // Refused, which is the expectation.
    }
  };
  refuses("a v-prefixed version is refused", () =>
    updateManifest({
      version: "v0.2.0",
      notes,
      signature: "x",
      archiveUrl: "https://github.com/a.tar.gz",
      pubDate: "now",
    }),
  );
  refuses("a plain-http archive URL is refused", () =>
    updateManifest({
      version: "0.2.0",
      notes,
      signature: "x",
      archiveUrl: "http://github.com/a.tar.gz",
      pubDate: "now",
    }),
  );
  /* The app refuses a download on a host outside its list, so a manifest
     that names one is refused here, before it is published. */
  const onHost = (archiveUrl) => () =>
    updateManifest({
      version: "0.2.0",
      notes,
      signature: "x",
      archiveUrl,
      pubDate: "now",
    });
  for (const host of ALLOWED_UPDATE_HOSTS) {
    try {
      onHost(`https://${host}/v0.2.0/a.tar.gz`)();
    } catch (error) {
      failures.push(`an archive on ${host} is accepted: ${error.message}`);
    }
  }
  refuses(
    "an archive on a host the app does not allow is refused",
    onHost("https://downloads.example.com/v0.2.0/a.tar.gz"),
  );
  refuses(
    "an archive on a subdomain of an allowed host is refused",
    onHost("https://cdn.github.com/v0.2.0/a.tar.gz"),
  );
  refuses(
    "an archive on a host that only starts like an allowed one is refused",
    onHost("https://github.com.example.com/v0.2.0/a.tar.gz"),
  );
  refuses(
    "an archive whose allowed host is only its user name is refused",
    onHost("https://github.com@example.com/v0.2.0/a.tar.gz"),
  );
  refuses("a missing signature is refused", () =>
    updateManifest({
      version: "0.2.0",
      notes,
      signature: "",
      archiveUrl: "https://github.com/a.tar.gz",
      pubDate: "now",
    }),
  );

  /* ---------------------------------------------- the archive's own shape */

  /* A tar written here, header by header, so the reader above is exercised
     against bytes rather than against a mock of itself. */
  const tarOf = (entries) => {
    const blocks = entries.flatMap((entry) => {
      const name = typeof entry === "string" ? entry : entry.name;
      const kind =
        typeof entry === "string"
          ? name.endsWith("/")
            ? "5"
            : "0"
          : entry.kind;
      const body = Buffer.from(
        typeof entry === "string" ? "" : (entry.body ?? ""),
        "utf8",
      );
      const header = Buffer.alloc(512);
      header.write(name, 0, 100, "utf8");
      header.write("0000644\0", 100, 8, "utf8");
      header.write("0000000\0", 108, 8, "utf8");
      header.write("0000000\0", 116, 8, "utf8");
      header.write(
        body.length.toString(8).padStart(11, "0") + "\0",
        124,
        12,
        "utf8",
      );
      header.write("00000000000\0", 136, 12, "utf8");
      header.write(kind, 156, 1, "utf8");
      header.write("ustar\u000000", 257, 8, "utf8");
      header.fill(" ", 148, 156);
      let sum = 0;
      for (const byte of header) sum += byte;
      header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "utf8");
      const padded = Buffer.alloc(Math.ceil(body.length / 512) * 512);
      body.copy(padded);
      return [header, padded];
    });
    return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
  };

  /* One pax record, length field and all, so the self-test writes the format
     rather than a guess at it: `<length> <key>=<value>\n`, where the length
     counts its own digits. */
  const paxRecordOf = (key, value) => {
    const tail = ` ${key}=${value}\n`;
    let length = tail.length + 1;
    while (String(length).length + tail.length > length) length += 1;
    return `${length}${tail}`;
  };

  /* A tar built here rather than read from disk, because the point is a reader
     that does not fold AppleDouble entries away — the exact blindness that let
     LC-265y ship. Apple's `tar tzf` would show none of these. */
  const archive = tarOf([
    "._LongClaw.app",
    "LongClaw.app/",
    "LongClaw.app/Contents/",
    "LongClaw.app/Contents/._Info.plist",
    "LongClaw.app/Contents/Info.plist",
  ]);
  check(
    "every entry is seen, AppleDouble included",
    tarEntryNames(archive).length === 5,
  );
  check(
    "the AppleDouble entry is named",
    tarEntryNames(archive).includes("._LongClaw.app"),
  );
  check(
    "an archive carrying AppleDouble entries is refused",
    archiveComplaints(tarEntryNames(archive), "LongClaw.app").length > 0,
  );
  check(
    "the complaint names the entry that breaks extraction first",
    archiveComplaints(tarEntryNames(archive), "LongClaw.app")[0].includes(
      "._LongClaw.app",
    ),
  );
  check(
    "a clean archive is accepted",
    archiveComplaints(
      tarEntryNames(
        tarOf([
          "LongClaw.app/",
          "LongClaw.app/Contents/",
          "LongClaw.app/Contents/Info.plist",
        ]),
      ),
      "LongClaw.app",
    ).length === 0,
  );
  check(
    "a second top-level component is caught",
    archiveComplaints(
      ["LongClaw.app/Contents/Info.plist", "Other.app/Contents/Info.plist"],
      "LongClaw.app",
    ).length > 0,
  );
  check(
    "an archive that does not carry the bundle at all is caught",
    archiveComplaints(["Other.app/Contents/Info.plist"], "LongClaw.app")
      .length > 0,
  );
  check(
    "an empty archive is caught",
    archiveComplaints([], "LongClaw.app").length > 0,
  );

  /* The three ways an entry can be called one thing in its header block and
     unpacked under another. Reading the header alone vouches for the innocent
     name and ships the archive that carries the other one. */
  const renamedByPax = tarOf([
    {
      name: "LongClaw.app/Contents/Info.plist",
      kind: "x",
      body: paxRecordOf("path", "._LongClaw.app"),
    },
    "LongClaw.app/Contents/Info.plist",
  ]);
  check(
    "a pax path record is the name, not the header block's",
    tarEntryNames(renamedByPax).join() === "._LongClaw.app",
  );
  check(
    "an AppleDouble entry hidden behind a pax path record is caught",
    archiveComplaints(tarEntryNames(renamedByPax), "LongClaw.app").length > 0,
  );
  check(
    "a pax header that renames nothing leaves the header block's name alone",
    tarEntryNames(
      tarOf([
        { name: "pax_header", kind: "x", body: paxRecordOf("mtime", "1") },
        "LongClaw.app/Contents/Info.plist",
      ]),
    ).join() === "LongClaw.app/Contents/Info.plist",
  );
  check(
    "a GNU long name is the name, and outranks a pax record",
    tarEntryNames(
      tarOf([
        {
          name: "LongClaw.app/Contents/Info.plist",
          kind: "x",
          body: paxRecordOf("path", "LongClaw.app/Contents/Other.plist"),
        },
        { name: "././@LongLink", kind: "L", body: "._LongClaw.app\0" },
        "LongClaw.app/Contents/Info.plist",
      ]),
    ).join() === "._LongClaw.app",
  );
  check(
    "a pax global header is neither an entry nor a rename",
    tarEntryNames(
      tarOf([
        {
          name: "pax_global_header",
          kind: "g",
          body: paxRecordOf("path", "._LongClaw.app"),
        },
        "LongClaw.app/",
        "LongClaw.app/Contents/Info.plist",
      ]),
    ).join() === "LongClaw.app/,LongClaw.app/Contents/Info.plist",
  );

  if (failures.length > 0) {
    console.error(
      `update-manifest --self-test: ${failures.length} failure(s)\n  ${failures.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log(
    "update-manifest: the grouped notes and the manifest shape hold, in both directions",
  );
}
