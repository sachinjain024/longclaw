#!/usr/bin/env node
/**
 * The signed, notarized macOS release (LC-47), as a script rather than as a
 * paragraph someone re-derives a year later.
 *
 * `npm run build:app` is the *unsigned* build, and it stays that way: the
 * committed `bundle.macOS.signingIdentity` is `"-"`, CI runs that build on
 * every pull request that can affect the app, and on `main`, holding no
 * certificate, and it must keep producing an openable ad-hoc bundle. This script
 * is the other branch. It sets `APPLE_SIGNING_IDENTITY`, which the bundler
 * prefers over the configured value, so nothing in the repository has to name
 * an identity that only one machine holds.
 *
 * **Why notarization is not Tauri's.** Tauri will notarize during `tauri build`,
 * but only from `APPLE_API_KEY` + `APPLE_API_ISSUER` + `APPLE_API_KEY_PATH` or
 * an Apple ID and app-specific password — it has no notion of a `notarytool`
 * keychain profile. Both of those want a credential sitting in a file or an
 * environment variable at build time; the profile keeps it in the keychain,
 * which is why the `.p8` could be destroyed after it was stored. So the build
 * signs and this script notarizes.
 *
 * **Why the DMG is rebuilt.** Notarization produces a ticket per artefact, and
 * stapling is what lets a first launch happen with no network — the case that
 * matters most for a tool that claims to need none. The `.app` inside the DMG
 * is a different copy from the one on disk, so stapling the one on disk leaves
 * the one a user actually drags out unstapled. Re-running `tauri build` would
 * re-sign the app and invalidate the ticket it just earned, so the DMG is
 * opened read-write, the app inside it is stapled in place, and it is sealed
 * back up. Tauri's own window layout and background survive that; a DMG built
 * from scratch here would not have them.
 *
 * **It can be run again.** Apple's notary service takes minutes, and the first
 * submission from a new Team ID took long enough that it read as a hang and was
 * killed — which cancels nothing, because the submission is Apple's and carries
 * on without the local `--wait`. Starting over from the build would then re-sign
 * the app into a different CDHash and abandon a ticket that was about to exist.
 * So each artefact's work is skipped when `stapler` says it is already done, and
 * `--no-build` keeps a rebuild from re-signing away a ticket already earned.
 * Re-running after any interruption is the correct move, and costs only what is
 * genuinely still missing.
 *
 * **The update artefact is made last, and that order is the point** (LC-256a,
 * D8). An installed copy replaces itself with the archive this script writes,
 * so the archive has to hold the *stapled, notarized* app — the same bundle a
 * fresh install gets. Archiving during `tauri build`, which is what Tauri's own
 * `createUpdaterArtifacts` does, would ship an unstapled app to everyone who
 * updates and a stapled one to everyone who downloads: a first launch that
 * needs a round trip to Apple, for exactly the people who are offline.
 *
 * The manifest's notes come from `docs/release-notes/`, which the site's
 * changelog already follows, so the app and the site cannot disagree about what
 * changed. `update-manifest.mjs` holds that step and has its own self-test in
 * the gate — a release must never be the first time it runs.
 *
 * **The notes are checked first, and a draft stops the release** (LC-271h, D3
 * and D8). The GitHub release body is generated from the same file by
 * `release-notes.mjs`, before anything is built, so a missing, malformed or
 * draft file costs nothing; the release PR is what flips `status` to
 * `published`. The body is written beside the bundle and named in the
 * `gh release create --notes-file` this prints — never the source file, whose
 * frontmatter and repository-relative links do not render on GitHub.
 *
 * Usage: npm run release:macos [-- --no-build] [-- --no-update]
 *   APPLE_SIGNING_IDENTITY   required, e.g. "Developer ID Application: … (TEAMID)"
 *   LONGCLAW_NOTARY_PROFILE  optional, defaults to longclaw-notary
 *   TAURI_SIGNING_PRIVATE_KEY           the updater key, and
 *   TAURI_SIGNING_PRIVATE_KEY_PASSWORD  its password, from the login keychain
 *                            (docs/release-signing-runbook.md). Without them the
 *                            update step is skipped and says so.
 *   --no-build               notarize the artefacts already in target/, rather
 *                            than building fresh ones
 *   --no-update              skip the update archive and manifest entirely
 *
 * Every run, --no-update and --no-build included, also needs published release
 * notes for the version in tauri.conf.json: `docs/release-notes/vX.Y.Z.md`
 * with `status: published`. A missing file or a draft stops the run before it
 * builds. That is deliberate (spec D3, user story 30): this script makes the
 * artefacts a release ships, and they are made only from approved notes. To
 * rehearse signing ahead of the release, flip `status` on the release branch
 * first — that is the release PR's own change.
 *
 * It also needs a clean working tree, committed: the printed `gh release
 * create --target` names a commit, so the build has to be that commit and
 * nothing beside it. A build records its commit in `bundle/built-from`, and a
 * --no-build run refuses when the checkout has moved off it.
 *
 * Afterwards: `npm run release:binary-audit`, which fails on every state this
 * script exists to leave behind.
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  NO_TICKET,
  afterAcceptMessage,
  stapleBySwap,
  stapleRepair,
} from "./staple.mjs";
import { ReleaseNotesRefusal, githubReleaseBody } from "./release-notes.mjs";
import {
  archiveComplaints,
  manifestNotesFor,
  tarEntryNames,
  updateManifest,
} from "./update-manifest.mjs";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUNDLE_DIR = join(appRoot, "src-tauri/target/release/bundle");
const APP_BUNDLE = join(BUNDLE_DIR, "macos/LongClaw.app");
const DMG_DIR = join(BUNDLE_DIR, "dmg");
/** The commit the bundle was built from, written by a build and read by --no-build. */
const BUILT_FROM = join(BUNDLE_DIR, "built-from");
const NOTES_DIR = join(appRoot, "../../docs/release-notes");
const TICKETS_DIR = join(appRoot, "../../.longclaw/tickets");

const identity = process.env.APPLE_SIGNING_IDENTITY;
const profile = process.env.LONGCLAW_NOTARY_PROFILE ?? "longclaw-notary";
const rebuild = !process.argv.includes("--no-build");
const makeUpdate = !process.argv.includes("--no-update");

/** Does this artefact already carry a stapled notarization ticket? */
const stapled = (path) =>
  spawnSync("xcrun", ["stapler", "validate", path], { encoding: "utf8" })
    .status === 0;

/* Why the app is asked with `stapler staple` and not "is a ticket attached".
   `stapler staple` asks Apple for the ticket matching this artefact's CDHash,
   which is the question worth asking before spending fifteen minutes of the
   notary queue on a resubmission. Asking instead whether a staple is
   *currently attached* gets this wrong in the one case that matters: a
   rebuild re-signs the bundle and strips the staple, and if the code did not
   change the CDHash is identical and the old ticket still applies. That
   happened here, and re-uploading would have been the cost of asking the
   easier question.

   A failed staple is not automatically a "no", though (LC-262z). Only exit 65,
   Apple's "Record not found", earns an upload. Any other failure stops the
   release, and the staple always lands on a copy, so a failed write cannot
   strip the ticket the bundle already had. `staple.mjs` holds both rules. */

const die = (message) => {
  console.error(`release-macos: ${message}`);
  process.exit(1);
};

/** Stop before any upload, on a staple failure that is not Apple saying "no ticket". */
const dieBeforeSubmit = (status) =>
  die(
    `Asking Apple: stapler exited ${status ?? "on a signal"}, which is not Apple's "no ticket" (${NO_TICKET}).\n` +
      `  Nothing was uploaded, and ${APP_BUNDLE} is exactly as it was found.\n` +
      `${stapleRepair(APP_BUNDLE)} Then run this again with --no-build.`,
  );

/** Stop after Apple accepted the submission; `staple.mjs` says why it reads so. */
const dieAfterAccept = (failure, options) =>
  die(afterAcceptMessage(APP_BUNDLE, failure, options));

if (!identity) {
  die(
    "APPLE_SIGNING_IDENTITY is not set. It is the certificate's full name —\n" +
      "  security find-identity -v -p codesigning\n" +
      "names it. Without it this would build the same ad-hoc bundle as npm run build:app.",
  );
}

const version = JSON.parse(
  readFileSync(join(appRoot, "src-tauri/tauri.conf.json"), "utf8"),
).version;

/* The commit being released. The printed `gh release create` names it with
   --target, because without one GitHub makes a missing tag on the head of
   main, which does not yet hold the release branch's commits — the version
   bump and the notes' flip to published. v0.4.0's tag is a release-branch
   commit that never reached main, so this is the ordinary case. */
const head = spawnSync("git", ["rev-parse", "HEAD"], {
  cwd: appRoot,
  encoding: "utf8",
});
if (head.status !== 0)
  die("could not read the commit being released (git rev-parse HEAD)");
const releaseCommit = head.stdout.trim();

/* An uncommitted change — the notes' flip itself, most likely — would be in
   the signed bundle and not in the tagged tree. Refused before the build,
   where it costs nothing. */
const dirty = spawnSync("git", ["status", "--porcelain"], {
  cwd: appRoot,
  encoding: "utf8",
});
if (dirty.status !== 0 || dirty.stdout.trim() !== "") {
  die(
    `the working tree is not clean, so the build would not be the commit --target tags:\n  ${
      dirty.stdout.trimEnd().split("\n").join("\n  ") || "git status failed"
    }\n  Commit (and push) the release branch, then run this again.`,
  );
}

/* The GitHub body and the manifest's notes are generated now, before twenty
   minutes of build and a trip through Apple's queue, because a draft must stop
   the release and a file that cannot be rendered is better found here than at
   the last step. */
let githubBody;
let manifestNotes;
try {
  githubBody = githubReleaseBody(version, {
    notesDir: NOTES_DIR,
    ticketsDir: TICKETS_DIR,
  });
  manifestNotes = manifestNotesFor(version, {
    notesDir: NOTES_DIR,
    ticketsDir: TICKETS_DIR,
  });
} catch (error) {
  if (!(error instanceof ReleaseNotesRefusal)) throw error;
  die(
    `the release notes for v${version} cannot ship:\n  ${error.message}\n` +
      `  docs/release-notes/v${version}.md is the file. Nothing was built.`,
  );
}

/** A path as one shell word, for the commands this prints for a person to paste. */
const shellWord = (path) => `'${path.replace(/'/g, "'\\''")}'`;

/** Run a command, showing its output, and stop the release if it fails. */
const step = (what, command, args, options = {}) => {
  console.log(`\n▸ ${what}\n  ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.status !== 0)
    die(`${what} failed (exit ${result.status ?? "signal"})`);
};

/* A mounted volume of the same name makes `bundle_dmg.sh` fail with nothing but
   "failed to run", which reads as a broken build and is not one. Acceptance
   testing mounts these by the handful, so say it plainly before the build eats
   twenty minutes. */
const mounted =
  rebuild && existsSync("/Volumes")
    ? readdirSync("/Volumes").filter(
        (name) => name.startsWith("LongClaw") || name.startsWith("dmg."),
      )
    : [];
if (mounted.length > 0) {
  die(
    `these volumes are mounted and will make the DMG step fail (a dmg.* one is a previous run's leftover):\n  ${mounted
      .map((name) => `/Volumes/${name}`)
      .join("\n  ")}\nEject them (hdiutil detach) and run this again.`,
  );
}

if (rebuild) {
  console.log(
    "\n⚠ `bundle_dmg.sh` mounts the image and drives a Finder window to lay it out.\n" +
      "  Leave it alone while it works — clicking in it, or dragging the app out of it,\n" +
      '  fails the DMG step with nothing but "failed to run".',
  );
  step("Building and signing", "npm", ["run", "build:app"], {
    cwd: appRoot,
    env: { ...process.env, APPLE_SIGNING_IDENTITY: identity },
  });
  writeFileSync(BUILT_FROM, `${releaseCommit}\n`);
} else if (!existsSync(APP_BUNDLE)) {
  die(`--no-build, but there is no bundle at ${APP_BUNDLE} to notarize`);
} else {
  /* A rerun notarizes what an earlier run built, so --target must name that
     run's commit, and HEAD must still be it. */
  const builtFrom = existsSync(BUILT_FROM)
    ? readFileSync(BUILT_FROM, "utf8").trim()
    : null;
  if (builtFrom !== releaseCommit) {
    die(
      builtFrom
        ? `--no-build, but the bundle was built from ${builtFrom} and the checkout is at ${releaseCommit}.\n  Check out ${builtFrom}, or rebuild.`
        : `--no-build, but ${BUILT_FROM} does not say which commit the bundle was built from,\n  so --target could not name it. Rebuild with this script.`,
    );
  }
}

const dmgs = readdirSync(DMG_DIR).filter((name) => name.endsWith(".dmg"));
if (dmgs.length !== 1)
  die(`expected one DMG in ${DMG_DIR}, found ${dmgs.length}`);
const dmg = join(DMG_DIR, dmgs[0]);

const scratch = mkdtempSync(join(tmpdir(), "longclaw-release-"));
const zipped = join(scratch, "LongClaw.zip");
const readWrite = join(scratch, "rw.dmg");
const repacked = join(scratch, "repacked.dmg");
const mountPoint = join(scratch, "mnt");

/* Every stop below is `die`, and `process.exit` does not run `finally` blocks,
   so the scratch directory is also removed on exit. `exit` handlers run
   synchronously, which `rmSync` is. A directory still mounted refuses the
   removal, and that is not worth masking the error the run stopped on. */
const removeScratch = () => {
  try {
    rmSync(scratch, { recursive: true, force: true });
  } catch {
    /* left for the system temp directory's own cleanup */
  }
};
process.on("exit", removeScratch);

try {
  console.log("\n▸ Asking Apple whether this exact build is already notarized");
  const asked = stapleBySwap(APP_BUNDLE);
  if (asked.verdict === "stapled") {
    console.log(
      "  it is — stapled from the existing ticket, with no resubmission",
    );
  } else if (asked.verdict === "unknown") {
    dieBeforeSubmit(asked.status);
  } else {
    console.log("  it is not — Apple has no ticket for this build");
    /* notarytool takes a zip, a DMG or a pkg — never a bare .app — and `ditto`
       is the one archiver that preserves the signature's symlinks and xattrs. */
    step("Archiving the app for submission", "ditto", [
      "-c",
      "-k",
      "--keepParent",
      APP_BUNDLE,
      zipped,
    ]);
    step("Notarizing the app (this uploads it to Apple)", "xcrun", [
      "notarytool",
      "submit",
      zipped,
      "--keychain-profile",
      profile,
      "--wait",
    ]);
    console.log("\n▸ Stapling the app");
    let stapling;
    try {
      stapling = stapleBySwap(APP_BUNDLE);
    } catch (error) {
      dieAfterAccept(error instanceof Error ? error.message : String(error));
    }
    if (stapling.verdict !== "stapled")
      dieAfterAccept(`stapler exited ${stapling.status ?? "on a signal"}`, {
        repair: true,
      });
  }
  if (!stapled(APP_BUNDLE)) die("the app still has no stapled ticket");

  /* What follows is a branch rather than an early return, so the run carries
     on to the update artefacts below once the DMG is done. */
  if (stapled(dmg)) {
    console.log(
      "\n▸ The DMG already has a ticket stapled — nothing left to do",
    );
  } else {
    // The app inside the DMG is a second copy and has to be stapled where it
    // lies, which means opening the image read-write and sealing it again.
    step("Opening the DMG read-write", "hdiutil", [
      "convert",
      dmg,
      "-format",
      "UDRW",
      "-o",
      readWrite,
    ]);
    step("Mounting it", "hdiutil", [
      "attach",
      readWrite,
      "-mountpoint",
      mountPoint,
      "-nobrowse",
      "-noverify",
    ]);
    try {
      const inside = readdirSync(mountPoint).filter((name) =>
        name.endsWith(".app"),
      );
      if (inside.length !== 1)
        die(`expected one .app in the DMG, found ${inside.length}`);
      step("Stapling the app inside the DMG", "xcrun", [
        "stapler",
        "staple",
        join(mountPoint, inside[0]),
      ]);
    } finally {
      spawnSync("hdiutil", ["detach", mountPoint], { stdio: "inherit" });
    }
    step("Sealing the DMG back up", "hdiutil", [
      "convert",
      readWrite,
      "-format",
      "UDZO",
      "-o",
      repacked,
    ]);

    /* The image's bytes changed, so its signature and any ticket it carried are
     both stale: sign the new one, then notarize *that*. */
    rmSync(dmg);
    renameSync(repacked, dmg);
    step("Signing the DMG", "codesign", ["--force", "--sign", identity, dmg]);
    step("Notarizing the DMG (this uploads it to Apple)", "xcrun", [
      "notarytool",
      "submit",
      dmg,
      "--keychain-profile",
      profile,
      "--wait",
    ]);
    step("Stapling the DMG", "xcrun", ["stapler", "staple", dmg]);
  }
} finally {
  removeScratch();
}

/* ---------------------------------------------------- the update artefacts */

/**
 * The archive an installed copy replaces itself with, its signature, and the
 * manifest that points at both.
 *
 * Everything here runs **after** stapling, deliberately — see the header. The
 * archive is made from the bundle on disk, which by this point carries Apple's
 * ticket.
 *
 * The upload is not done here. `gh release create` wants a tag that exists and
 * a decision about whether this is a draft, and that is a judgment rather than
 * a build step; the script writes the three files and names the command.
 */
const updateArtefacts = [];
if (makeUpdate) {
  const archive = join(DMG_DIR, `LongClaw_${version}_aarch64.app.tar.gz`);

  /* A key with no password in the environment is two failures, not one: the
     signer stops to ask for one and a scripted release hangs on a prompt
     nobody is watching, and answering it with nothing would sign the archive
     with a key this project decided would not be bare (`ck_8a4d4d38`). Said
     here rather than discovered there. */
  if (
    process.env.TAURI_SIGNING_PRIVATE_KEY &&
    !process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  ) {
    die(
      "TAURI_SIGNING_PRIVATE_KEY is set but TAURI_SIGNING_PRIVATE_KEY_PASSWORD is not.\n" +
        "  This key has a password and the signer would stop to ask for it. Export both:\n" +
        "  see docs/release-signing-runbook.md § The release shell.",
    );
  }

  if (!process.env.TAURI_SIGNING_PRIVATE_KEY) {
    console.log(
      "\n▸ No TAURI_SIGNING_PRIVATE_KEY in the environment, so no update artefacts were made.\n" +
        "  An installed copy cannot learn about this release. See docs/release-signing-runbook.md\n" +
        "  § The updater key, or pass --no-update to say that was deliberate.",
    );
  } else {
    /* `COPYFILE_DISABLE=1` is load-bearing, and 0.3.0 shipped without it
       (LC-265y). macOS `tar` writes a bundle's extended attributes as sibling
       AppleDouble files — `._LongClaw.app` beside `LongClaw.app` — and the
       updater strips the leading path component of every entry before
       extracting it, so a one-component `._LongClaw.app` becomes the empty
       path and it tries to unpack a file onto its own extraction directory.
       Every install failed on the archive's first entry. Nothing on this
       machine would have shown it: Apple's `tar tzf` folds those entries back
       into xattrs as it reads, so the broken archive listed clean. The
       notarization ticket is stapled inside the bundle, not carried in an
       xattr, so dropping them costs the release nothing — `codesign`,
       `spctl` and `stapler validate` all still pass on what comes out. */
    step(
      "Archiving the stapled app for the updater",
      "tar",
      ["czf", archive, "-C", join(BUNDLE_DIR, "macos"), "LongClaw.app"],
      { env: { ...process.env, COPYFILE_DISABLE: "1" } },
    );

    /* And then read back what was actually written, with a reader that does
       not fold anything away. The rule the release gate was missing is that an
       artifact is checked by opening it, not by trusting the command that made
       it — every other check here asks whether the upload happened or whether
       the manifest names the right version, and none of them would have caught
       an archive that cannot be extracted. */
    const complaints = archiveComplaints(
      tarEntryNames(readFileSync(archive)),
      "LongClaw.app",
    );
    if (complaints.length > 0) {
      die(
        `the update archive will not install:\n  ${complaints.join("\n  ")}\n` +
          `  ${archive}`,
      );
    }

    /* The password reaches the signer through the environment it already
       inherits, and never on argv. `--password` is the same option — Tauri
       reads `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` for it — but `step` prints
       every command it runs, so passing it as a flag put the updater key's
       password in the release log, and on any local `ps` for the length of the
       run. The key itself was never on argv; this is the half that was. */
    step("Signing the update archive", "npx", [
      "tauri",
      "signer",
      "sign",
      archive,
    ]);
    if (!existsSync(`${archive}.sig`)) {
      die(`the updater signer wrote no ${archive}.sig`);
    }

    const manifestPath = join(DMG_DIR, "latest.json");
    writeFileSync(
      manifestPath,
      `${JSON.stringify(
        updateManifest({
          version,
          notes: manifestNotes,
          signature: readFileSync(`${archive}.sig`, "utf8").trim(),
          archiveUrl: `https://github.com/sachinjain024/longclaw/releases/download/v${version}/${basename(archive)}`,
          pubDate: new Date().toISOString(),
        }),
        null,
        2,
      )}\n`,
    );
    updateArtefacts.push(archive, `${archive}.sig`, manifestPath);
    console.log(
      `\n▸ Update artefacts written\n  ${updateArtefacts.join("\n  ")}`,
    );
  }
}

/* Written last, so no build step can clear it. */
const githubBodyPath = join(BUNDLE_DIR, `github-release-v${version}.md`);
writeFileSync(githubBodyPath, githubBody);

console.log(
  `\nrelease-macos: signed as ${identity}, notarized through ${profile}, and stapled.\n` +
    `  ${APP_BUNDLE}\n  ${dmg}\n\nThe GitHub release body, generated from docs/release-notes/v${version}.md:\n  ${githubBodyPath}\n\nNow run: npm run release:binary-audit`,
);

if (updateArtefacts.length > 0) {
  /* The manifest and the artefacts are assets of the *same* release, so
     publishing the release is what refreshes the manifest and nothing else can
     (ADR 0014, D4). `latest.json` must be among them: the app reads it from the
     release's stable `latest/download` URL. */
  console.log(
    `\nThen push the release branch, so GitHub has ${releaseCommit.slice(0, 7)}, and publish them all as\n` +
      `assets of one release, which is what refreshes the manifest. --target tags the commit\n` +
      `that was built, not the head of main:\n` +
      `  gh release create v${version} \\\n` +
      `    --target ${shellWord(releaseCommit)} \\\n` +
      `    ${shellWord(dmg)} \\\n` +
      updateArtefacts.map((path) => `    ${shellWord(path)} \\\n`).join("") +
      `    --notes-file ${shellWord(githubBodyPath)}\n\n` +
      `And then read it back, which is the step that catches a release that updates nobody:\n` +
      `  curl -sSL https://github.com/sachinjain024/longclaw/releases/latest/download/latest.json | jq .version`,
  );
}
