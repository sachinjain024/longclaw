/**
 * The two promises `staple.mjs` makes to `release-macos.mjs` (LC-262z), as
 * cases. Only exit 65 is a reason to upload. Nothing but a successful staple
 * changes the bundle on disk.
 *
 * `xcrun` is never run here. `staple` is a stand-in that writes into the copy
 * it is handed, the way `stapler` does, so a test can tell which directory the
 * write landed in.
 *
 * @vitest-environment node
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NO_TICKET, stapleBySwap, stapleVerdict } from "./staple.mjs";

describe("stapleVerdict", () => {
  it("reads 0 as stapled", () => {
    expect(stapleVerdict(0)).toBe("stapled");
  });

  it("reads 65, Apple's Record not found, as not notarized", () => {
    expect(NO_TICKET).toBe(65);
    expect(stapleVerdict(65)).toBe("not-notarized");
  });

  it("does not read 73, a local write failure, as a reason to resubmit", () => {
    expect(stapleVerdict(73)).toBe("unknown");
  });

  it("does not guess at a code it has never seen, or at a signal", () => {
    expect(stapleVerdict(1)).toBe("unknown");
    expect(stapleVerdict(null)).toBe("unknown");
  });
});

describe("stapleBySwap", () => {
  let root;
  let bundle;
  const ticket = (app) => join(app, "Contents", "CodeResources");
  const copy = (from, to) => {
    cpSync(from, to, { recursive: true });
    return true;
  };
  /** A stand-in for `stapler`: drops the old ticket, then maybe writes one. */
  const stapler = (status) => (path) => {
    rmSync(ticket(path), { force: true });
    if (status === 0) writeFileSync(ticket(path), "new ticket");
    return status;
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "longclaw-staple-"));
    bundle = join(root, "LongClaw.app");
    mkdirSync(join(bundle, "Contents"), { recursive: true });
    writeFileSync(ticket(bundle), "old ticket");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("swaps in a copy that took the ticket", () => {
    expect(stapleBySwap(bundle, { copy, staple: stapler(0) })).toEqual({
      verdict: "stapled",
      status: 0,
    });
    expect(readFileSync(ticket(bundle), "utf8")).toBe("new ticket");
  });

  it.each([
    [65, "not-notarized"],
    [73, "unknown"],
  ])(
    "leaves the bundle exactly as found when stapler exits %i",
    (status, verdict) => {
      expect(stapleBySwap(bundle, { copy, staple: stapler(status) })).toEqual({
        verdict,
        status,
      });
      expect(readFileSync(ticket(bundle), "utf8")).toBe("old ticket");
    },
  );

  it("never hands the bundle itself to stapler", () => {
    const seen = [];
    stapleBySwap(bundle, {
      copy,
      staple: (path) => {
        seen.push(path);
        return 0;
      },
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toBe(bundle);
  });

  it("leaves nothing beside the bundle, whatever the verdict", () => {
    for (const status of [0, 65, 73]) {
      stapleBySwap(bundle, { copy, staple: stapler(status) });
    }
    expect(readdirSync(root)).toEqual(["LongClaw.app"]);
  });

  it("stops without touching the bundle when the copy fails", () => {
    expect(() =>
      stapleBySwap(bundle, { copy: () => false, staple: stapler(0) }),
    ).toThrow(/could not copy/);
    expect(readFileSync(ticket(bundle), "utf8")).toBe("old ticket");
    expect(existsSync(bundle)).toBe(true);
    expect(readdirSync(root)).toEqual(["LongClaw.app"]);
  });
});
