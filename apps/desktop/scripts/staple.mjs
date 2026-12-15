/**
 * Stapling a notarization ticket into an app bundle without ever leaving the
 * bundle less stapled than it was found (LC-262z).
 *
 * `release-macos.mjs` asks `stapler staple` whether Apple has already notarized
 * this exact build, and it used to read every failure as "no". That is one
 * question answering two. A staple fails with **65** when Apple has no ticket
 * for this CDHash: CloudKit answers "Record not found", and resubmitting is the
 * right move. It fails with **73** when the ticket downloaded and `stapler`
 * could not write it into this particular bundle directory. That is a local
 * write error, and an upload is the wrong answer to it. Both codes were seen on
 * 2026-09-20 (the ticket has the logs), and neither is documented as a
 * contract. So 65 is the one code that means "submit", and every other failure
 * stops the release and says so. A third code is not something to guess about.
 *
 * The write is the other half. `stapler staple` removes the ticket a bundle
 * already carries before it writes the new one, so a failed write leaves a
 * bundle that validated beforehand no longer validating. The staple therefore
 * lands on a `ditto` copy beside the original. Only a copy that took the ticket
 * is swapped in. A copy beside the original stapled first time when the
 * original's own directory refused, so this is also the repair that worked by
 * hand. It sits beside the original, rather than in the system temp
 * directory, so the swap is a rename on one volume.
 *
 * It is its own module so the decision and the swap can be tested without
 * `xcrun`: `staple.test.mjs` drives both through the injected `copy`,
 * `staple` and `rename`.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** `stapler`'s exit status when Apple has no ticket for this CDHash. */
export const NO_TICKET = 65;

/**
 * What a `stapler staple` exit status means for the release.
 *
 * - `stapled`: the ticket is in the bundle.
 * - `not-notarized`: Apple has no ticket, so submit.
 * - `unknown`: anything else. Stop rather than upload.
 *
 * @param {number | null} status `null` when `stapler` died on a signal
 * @returns {"stapled" | "not-notarized" | "unknown"}
 */
export function stapleVerdict(status) {
  if (status === 0) return "stapled";
  if (status === NO_TICKET) return "not-notarized";
  return "unknown";
}

const dittoCopy = (from, to) =>
  spawnSync("ditto", [from, to], { stdio: "inherit" }).status === 0;

const xcrunStaple = (path) =>
  spawnSync("xcrun", ["stapler", "staple", path], { stdio: "inherit" }).status;

/**
 * Staple a copy of `bundle`, and swap the copy in only if it took the ticket.
 *
 * The bundle at `bundle` is never handed to `stapler`. On any verdict except
 * `stapled` it is exactly as it was found, and the copy is gone.
 *
 * The swap is two renames. If the second throws, the original is put back. If
 * the put-back throws too, the original is still sitting in the work
 * directory, so that directory is left on disk rather than removed with the
 * only copy of the bundle in it, and the error names where it is.
 *
 * @param {string} bundle path to the `.app`
 * @param {{
 *   copy?: (from: string, to: string) => boolean,
 *   staple?: (path: string) => number | null,
 *   rename?: (from: string, to: string) => void,
 * }} [deps] `ditto`, `xcrun stapler staple` and `renameSync` unless a test
 *   says otherwise
 * @returns {{ verdict: ReturnType<typeof stapleVerdict>, status: number | null }}
 */
export function stapleBySwap(bundle, deps = {}) {
  const copy = deps.copy ?? dittoCopy;
  const staple = deps.staple ?? xcrunStaple;
  const rename = deps.rename ?? renameSync;

  const work = mkdtempSync(join(dirname(bundle), ".staple-"));
  const copied = join(work, basename(bundle));
  const retired = join(work, `retired-${basename(bundle)}`);
  let keepWork = false;
  try {
    if (!copy(bundle, copied)) {
      throw new Error(`could not copy ${bundle} to staple it`);
    }
    const status = staple(copied);
    const verdict = stapleVerdict(status);
    if (verdict === "stapled") {
      /* Two renames on one volume. If the second fails, the original is
         put back, so the bundle path is never left empty. */
      rename(bundle, retired);
      try {
        rename(copied, bundle);
      } catch (error) {
        try {
          rename(retired, bundle);
        } catch (putBack) {
          keepWork = true;
          throw new Error(
            `could not swap the stapled copy into ${bundle}, nor put the original back. ` +
              `The original is at ${retired}, and the stapled copy at ${copied}.`,
            { cause: putBack },
          );
        }
        throw error;
      }
    }
    return { verdict, status };
  } finally {
    if (!keepWork) rmSync(work, { recursive: true, force: true });
  }
}
