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
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  NO_TICKET,
  afterAcceptMessage,
  stapleBySwap,
  stapleVerdict,
} from "./staple.mjs";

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

  /** `renameSync`, except that the calls named in `failing` (1-based) throw. */
  const renameFailing = (...failing) => {
    let call = 0;
    return (from, to) => {
      call += 1;
      if (failing.includes(call)) throw new Error(`rename ${call} refused`);
      renameSync(from, to);
    };
  };

  it("leaves the bundle as found when it cannot be moved aside", () => {
    expect(() =>
      stapleBySwap(bundle, {
        copy,
        staple: stapler(0),
        rename: renameFailing(1),
      }),
    ).toThrow(/rename 1 refused/);
    expect(readFileSync(ticket(bundle), "utf8")).toBe("old ticket");
    expect(readdirSync(root)).toEqual(["LongClaw.app"]);
  });

  it("puts the original back when the stapled copy cannot be swapped in", () => {
    expect(() =>
      stapleBySwap(bundle, {
        copy,
        staple: stapler(0),
        rename: renameFailing(2),
      }),
    ).toThrow(/rename 2 refused/);
    expect(readFileSync(ticket(bundle), "utf8")).toBe("old ticket");
    expect(readdirSync(root)).toEqual(["LongClaw.app"]);
  });

  it("keeps the work directory, original and all, when the put-back fails too", () => {
    expect(() =>
      stapleBySwap(bundle, {
        copy,
        staple: stapler(0),
        rename: renameFailing(2, 3),
      }),
    ).toThrow(/nor put the original back/);
    expect(existsSync(bundle)).toBe(false);
    const [work] = readdirSync(root).filter((name) =>
      name.startsWith(".staple-"),
    );
    expect(work).toBeDefined();
    expect(
      readFileSync(ticket(join(root, work, "retired-LongClaw.app")), "utf8"),
    ).toBe("old ticket");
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

describe("afterAcceptMessage", () => {
  let root;
  let bundle;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "longclaw-accept-"));
    bundle = join(root, "LongClaw.app");
    mkdirSync(bundle);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("says not to rebuild, and to rerun with --no-build, whatever failed", () => {
    for (const failure of ["stapler exited 73", "could not copy it"]) {
      const said = afterAcceptMessage(bundle, failure);
      expect(said).toMatch(/Do not rebuild/);
      expect(said).toMatch(/--no-build/);
      expect(said).not.toMatch(/Nothing was uploaded/);
    }
  });

  it("says the bundle was left as it was while it is in place", () => {
    const said = afterAcceptMessage(bundle, "could not copy it");
    expect(said).toContain(`${bundle} was left as it was`);
    expect(said).not.toMatch(/is not in place/);
  });

  it("says the bundle is not in place, and to move it back, once it is gone", () => {
    rmSync(bundle, { recursive: true });
    const said = afterAcceptMessage(bundle, "nor put the original back");
    expect(said).toContain(`${bundle} is not in place`);
    expect(said).toMatch(/Move the original back/);
    expect(said).not.toMatch(/was left as it was/);
  });

  it("shows the exit-73 repair for a status and not for a throw", () => {
    expect(
      afterAcceptMessage(bundle, "stapler exited 73", { repair: true }),
    ).toMatch(/ditto "/);
    expect(afterAcceptMessage(bundle, "could not copy it")).not.toMatch(
      /ditto "/,
    );
  });

  it("ends a failure that already has its period with one period", () => {
    const said = afterAcceptMessage(bundle, "The original is at Z.");
    expect(said.split("\n")[0]).toBe(
      "Stapling the app after Apple accepted it: The original is at Z.",
    );
  });
});
