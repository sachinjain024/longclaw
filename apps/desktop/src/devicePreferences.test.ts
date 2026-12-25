/**
 * The claim these cover is the one LC-150 and LC-151 are about: a choice made in
 * one process is the choice the next process comes up with. The seam is the
 * document that crosses IPC, so a fake backend that keeps it is the whole
 * fixture — and a relaunch is this module forgetting what it holds and reading
 * that document again.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import {
  readActiveProjectId,
  readAppearance,
  readAutomaticUpdateCheck,
  readCommandLinePrompted,
  readLastUpdateCheck,
  followTerminalFont,
  readOptionAsAlt,
  readTerminalFont,
  readPanelWidth,
  readProjectWorkspaces,
  rememberActiveProject,
  rememberAppearance,
  rememberAutomaticUpdateCheck,
  rememberCommandLinePrompted,
  rememberOptionAsAlt,
  rememberTerminalFont,
  rememberUpdateCheck,
  rememberPanelWidth,
  rememberProjectWorkspaces,
  resetDevicePreferences,
  restoreDevicePreferences,
} from "./devicePreferences";
import { PANEL_WIDTH_DEFAULT } from "./panelWidth";
import { useLongClawStore } from "./state";

vi.mock("./api", () => ({
  readPreferences: vi.fn(),
  writePreferences: vi.fn(),
}));

/** The file, as far as this suite is concerned. */
let disk: Record<string, unknown> | undefined;

/** What a relaunch is: nothing held, and the same document on disk. */
async function relaunch() {
  resetDevicePreferences();
  await restoreDevicePreferences();
}

/**
 * Waits for the fire-and-forget writes to land. What settles them is the
 * document reaching disk, not the first call: a burst sends one write and then
 * one more when it settles, so a test that waited for a call could read the
 * first of the two.
 */
async function landed(document: Record<string, unknown>) {
  await vi.waitFor(() => expect(disk).toEqual(document));
}

beforeEach(() => {
  disk = undefined;
  resetDevicePreferences();
  useLongClawStore.setState({ appearance: "system" });
  vi.mocked(api.readPreferences).mockImplementation(async () => disk ?? {});
  vi.mocked(api.writePreferences).mockImplementation(async (document) => {
    disk = document;
  });
});

afterEach(() => {
  vi.clearAllMocks();
  useLongClawStore.setState({ appearance: "system" });
});

describe("what one process chose, the next process comes up with", () => {
  it("carries the appearance, the open project and every workspace across", async () => {
    await restoreDevicePreferences();
    rememberAppearance("light");
    rememberActiveProject("project-b");
    rememberProjectWorkspaces({
      "project-b": { view: "list", ordering: "manual", filterQuery: "mine" },
    });
    await landed({
      appearance: "light",
      activeProjectId: "project-b",
      projectWorkspaces: {
        "project-b": { view: "list", ordering: "manual", filterQuery: "mine" },
      },
    });

    await relaunch();

    expect(readAppearance()).toBe("light");
    expect(readActiveProjectId()).toBe("project-b");
    expect(readProjectWorkspaces()).toEqual({
      "project-b": { view: "list", ordering: "manual", filterQuery: "mine" },
    });
  });

  /**
   * The appearance is the one value the store has to be holding before the
   * first render: `App` stamps the root from it, and an effect that put it
   * there would be a paint late and would record the launch default over what
   * was just read — which is the loss LC-150 reported.
   */
  it("puts the appearance back in the store before anything renders", async () => {
    disk = { appearance: "dark" };

    await restoreDevicePreferences();

    expect(useLongClawStore.getState().appearance).toBe("dark");
  });

  it("leaves the store alone when nothing was ever chosen", async () => {
    await restoreDevicePreferences();

    expect(useLongClawStore.getState().appearance).toBe("system");
    expect(readActiveProjectId()).toBeUndefined();
    expect(readProjectWorkspaces()).toEqual({});
  });
});

describe("a document is untrusted, wherever it came from", () => {
  it("keeps only fields whose values belong to the current vocabulary", async () => {
    disk = {
      appearance: "sepia",
      activeProjectId: 42,
      projectWorkspaces: {
        good: { view: "board", ordering: "due", filterQuery: "open" },
        stale: { view: "grid", ordering: "newest", filterQuery: 42 },
        partial: { view: "list", future: true },
        scalar: "manual",
      },
    };

    await restoreDevicePreferences();

    expect(readAppearance()).toBeUndefined();
    expect(readActiveProjectId()).toBeUndefined();
    expect(readProjectWorkspaces()).toEqual({
      good: { view: "board", ordering: "due", filterQuery: "open" },
      partial: { view: "list" },
    });
  });

  it("keeps what was open only as a non-empty string (LC-279b D7)", async () => {
    disk = {
      projectWorkspaces: {
        open: { openTicketId: "id-1", dockedTicketId: "id-2" },
        alone: { openTicketId: "id-3" },
        empty: { view: "board", openTicketId: "", dockedTicketId: "" },
        wrong: { openTicketId: 7, dockedTicketId: { id: "id-4" } },
        nothing: { openTicketId: null, dockedTicketId: ["id-5"] },
      },
    };

    await restoreDevicePreferences();

    expect(readProjectWorkspaces()).toEqual({
      open: { openTicketId: "id-1", dockedTicketId: "id-2" },
      alone: { openTicketId: "id-3" },
      empty: { view: "board" },
    });
  });

  it("treats a document that is not an object as no document at all", async () => {
    vi.mocked(api.readPreferences).mockResolvedValue([
      "light",
    ] as unknown as Record<string, unknown>);

    await restoreDevicePreferences();

    expect(readProjectWorkspaces()).toEqual({});
  });

  /**
   * A host that answers no commands — a browser tab, a harness with no backend
   * — is a session that cannot restore and can still record. It is what webview
   * storage did on a host without it, and the one behaviour worth keeping.
   */
  it("degrades to a session that cannot persist when the host has no backend", async () => {
    vi.mocked(api.readPreferences).mockRejectedValue(new Error("no backend"));
    vi.mocked(api.writePreferences).mockRejectedValue(new Error("no backend"));

    await restoreDevicePreferences();
    expect(readAppearance()).toBeUndefined();

    expect(() => rememberAppearance("dark")).not.toThrow();
    expect(readAppearance()).toBe("dark");
    await vi.waitFor(() => expect(api.writePreferences).toHaveBeenCalled());
  });
});

describe("the choices the last build left in webview storage", () => {
  it("adopts them once and writes them where they will survive", async () => {
    localStorage.setItem("longclaw.appearance", "light");
    localStorage.setItem("longclaw.activeProject", "project-b");
    localStorage.setItem(
      "longclaw.projectWorkspaces",
      JSON.stringify({ "project-b": { view: "list" } }),
    );
    // Two schemas ago ordering was its own key, and that migration never
    // reached a file — so it is still carried, in one step.
    localStorage.setItem(
      "longclaw.boardOrdering",
      JSON.stringify({ "project-a": "manual", "project-b": "manual" }),
    );

    await restoreDevicePreferences();
    await landed({
      appearance: "light",
      activeProjectId: "project-b",
      projectWorkspaces: {
        "project-a": { ordering: "manual" },
        "project-b": { view: "list", ordering: "manual" },
      },
    });
    localStorage.clear();
    await relaunch();

    expect(readAppearance()).toBe("light");
    expect(readActiveProjectId()).toBe("project-b");
    expect(readProjectWorkspaces()).toEqual({
      "project-a": { ordering: "manual" },
      "project-b": { view: "list", ordering: "manual" },
    });
  });

  it("never overwrites what is already on disk", async () => {
    disk = { appearance: "dark" };
    localStorage.setItem("longclaw.appearance", "light");

    await restoreDevicePreferences();

    expect(readAppearance()).toBe("dark");
    expect(api.writePreferences).not.toHaveBeenCalled();
  });

  /**
   * A document can be empty because somebody emptied it: deleting the file is
   * the supported way to start over, and the user guide says so. A migration
   * that ran on every empty document would hand the old choices back on the
   * next launch, which is a reset that does not stay reset.
   */
  it("consumes the old keys, so starting over stays started over", async () => {
    localStorage.setItem("longclaw.appearance", "light");
    localStorage.setItem("longclaw.activeProject", "project-b");

    await restoreDevicePreferences();
    await landed({
      appearance: "light",
      activeProjectId: "project-b",
      projectWorkspaces: {},
    });
    expect(localStorage.getItem("longclaw.appearance")).toBeNull();
    expect(localStorage.getItem("longclaw.activeProject")).toBeNull();

    // The whole file, deleted, the way the user guide describes.
    disk = undefined;
    await relaunch();

    expect(readAppearance()).toBeUndefined();
    expect(readActiveProjectId()).toBeUndefined();
  });

  /**
   * The other half of that: keys are consumed only once what they held is
   * somewhere else. A host that refuses the write must not also be a host that
   * empties the only copy.
   */
  it("keeps them where the write they were carried into was refused", async () => {
    vi.mocked(api.writePreferences).mockRejectedValue(new Error("no backend"));
    localStorage.setItem("longclaw.appearance", "light");

    await restoreDevicePreferences();

    expect(api.writePreferences).toHaveBeenCalled();
    expect(localStorage.getItem("longclaw.appearance")).toBe("light");
  });
});

describe("writes", () => {
  it("says nothing to the backend when the choice has not changed", async () => {
    disk = { appearance: "light", activeProjectId: "project-a" };
    await restoreDevicePreferences();

    rememberAppearance("light");
    rememberActiveProject("project-a");
    rememberProjectWorkspaces(readProjectWorkspaces());

    expect(api.writePreferences).not.toHaveBeenCalled();
  });

  /**
   * A burst — the filter changes on every keystroke — sends one write and then
   * one more with whatever the burst settled on, rather than a write per
   * change. What must not happen is the last change being the one that is
   * dropped, since it is the one the human just made.
   */
  it("coalesces a burst without losing the change that ended it", async () => {
    await restoreDevicePreferences();

    rememberProjectWorkspaces({ alpha: { filterQuery: "a" } });
    rememberProjectWorkspaces({ alpha: { filterQuery: "ab" } });
    rememberProjectWorkspaces({ alpha: { filterQuery: "abc" } });

    await vi.waitFor(() =>
      expect(disk?.projectWorkspaces).toEqual({
        alpha: { filterQuery: "abc" },
      }),
    );
    expect(vi.mocked(api.writePreferences).mock.calls.length).toBeLessThan(3);
  });
});

/**
 * The command-line offer is asked once per machine (LC-233), so the record of
 * having asked has to survive a relaunch like every other preference — and has
 * to survive the *migration*, which is the way a one-field document quietly
 * loses its one field.
 */
describe("the command-line offer, once per machine", () => {
  it("comes back after a relaunch", async () => {
    await restoreDevicePreferences();
    expect(readCommandLinePrompted()).toBe(false);

    rememberCommandLinePrompted();
    await landed({ projectWorkspaces: {}, commandLinePrompted: true });
    await relaunch();

    expect(readCommandLinePrompted()).toBe(true);
  });

  /**
   * The pane's `Ask again` checkbox (LC-249a). LC-233 wrote this field once and
   * gave it no way back, so a person who declined on first launch could never
   * be asked again on that Mac.
   *
   * Clearing takes the key out rather than writing `false`: absent is already
   * what "has not been asked" means, `adopt` reads only `true`, and a document
   * carrying both spellings of one state is a document with a second way to say
   * the same thing.
   */
  it("can be taken back, and leaves nothing behind when it is", async () => {
    await restoreDevicePreferences();
    rememberCommandLinePrompted();
    await landed({ projectWorkspaces: {}, commandLinePrompted: true });

    rememberCommandLinePrompted(false);
    await landed({ projectWorkspaces: {} });
    await relaunch();

    expect(readCommandLinePrompted()).toBe(false);
  });

  /**
   * A document holding only this field is not an empty document. Read as one,
   * the migration replaces it with whatever webview storage still holds — and
   * a person who declined the offer is asked again on the next launch, which
   * is a "don't ask again" that does not stay.
   */
  it("is not thrown away by the migration out of webview storage", async () => {
    disk = { commandLinePrompted: true };
    localStorage.setItem("longclaw.appearance", "light");

    await restoreDevicePreferences();

    expect(readCommandLinePrompted()).toBe(true);
    expect(api.writePreferences).not.toHaveBeenCalled();
  });
});

/**
 * The ticket panel's width (LC-238s). It is device-level rather than
 * per-project — the panel is the same panel in every project, and its width is
 * a property of this screen rather than of the work — so it sits beside the
 * appearance and not inside a workspace.
 */
describe("the width the ticket panel was last left at", () => {
  it("comes back after a relaunch", async () => {
    await restoreDevicePreferences();
    rememberPanelWidth(1_040);
    await landed({ projectWorkspaces: {}, panelWidth: 1_040 });

    await relaunch();

    expect(readPanelWidth()).toBe(1_040);
  });

  it("answers the default until someone drags it", async () => {
    await restoreDevicePreferences();

    expect(readPanelWidth()).toBe(PANEL_WIDTH_DEFAULT);
    expect(api.writePreferences).not.toHaveBeenCalled();
  });

  /**
   * The clamp this ticket was filed with would have written the reduced width
   * back, and a width restored against a monitor that is no longer attached
   * would then be the width forever. The cap belongs to `styles.css`, which
   * applies it every frame: what is stored is the width that was chosen.
   */
  it("keeps a width wider than this window rather than shrinking it on disk", async () => {
    disk = { projectWorkspaces: {}, panelWidth: 1_800 };

    await restoreDevicePreferences();

    expect(readPanelWidth()).toBe(1_800);
    expect(api.writePreferences).not.toHaveBeenCalled();
  });

  it("drops a width this build cannot draw, and anything that is not one", async () => {
    for (const stored of [659, 4_001, 0, -800, "800", null, {}]) {
      resetDevicePreferences();
      disk = { projectWorkspaces: {}, panelWidth: stored };

      await restoreDevicePreferences();

      expect(readPanelWidth()).toBe(PANEL_WIDTH_DEFAULT);
    }
  });

  /**
   * The same fact `commandLinePrompted` records above: a document holding only
   * this field is not an empty document, and read as one the migration hands
   * webview storage's choices back over the top of it.
   */
  it("is not thrown away by the migration out of webview storage", async () => {
    disk = { panelWidth: 900 };
    localStorage.setItem("longclaw.appearance", "light");

    await restoreDevicePreferences();

    expect(readPanelWidth()).toBe(900);
    expect(api.writePreferences).not.toHaveBeenCalled();
  });
});

/**
 * The update path's two device-local facts (LC-256a, ADR 0014).
 *
 * Device-local because the answer is about this Mac: turning the check off on
 * a work machine must not turn it off at home. The same rule the command-line
 * offer follows, and the same rule the appearance follows for its default —
 * absent means on, so a launch that has chosen nothing writes nothing.
 */
describe("the update check, per machine", () => {
  it("is on until somebody says otherwise, and writes nothing to say so", async () => {
    await restoreDevicePreferences();

    expect(readAutomaticUpdateCheck()).toBe(true);
    expect(readLastUpdateCheck()).toBe(undefined);
    expect(api.writePreferences).not.toHaveBeenCalled();
  });

  it("stays off across a relaunch", async () => {
    await restoreDevicePreferences();
    rememberAutomaticUpdateCheck(false);
    await landed({ projectWorkspaces: {}, updates: { automatic: false } });
    await relaunch();

    expect(readAutomaticUpdateCheck()).toBe(false);
  });

  /**
   * On deletes the key rather than writing `true`, the way
   * `commandLinePrompted` deletes rather than writing `false`: absent is
   * already what on means, and a document carrying both spellings of one state
   * is a document with a second way to say the same thing.
   */
  it("leaves nothing behind when it is turned back on", async () => {
    await restoreDevicePreferences();
    rememberAutomaticUpdateCheck(false);
    await landed({ projectWorkspaces: {}, updates: { automatic: false } });

    rememberAutomaticUpdateCheck(true);
    await landed({ projectWorkspaces: {} });
    await relaunch();

    expect(readAutomaticUpdateCheck()).toBe(true);
  });

  it("remembers when the last successful check was", async () => {
    await restoreDevicePreferences();
    rememberUpdateCheck("2026-09-19T08:00:00.000Z");
    await landed({
      projectWorkspaces: {},
      updates: { lastCheckedAt: "2026-09-19T08:00:00.000Z" },
    });
    await relaunch();

    expect(readLastUpdateCheck()).toBe("2026-09-19T08:00:00.000Z");
  });

  /**
   * The document is a file a human can open, and one another build may have
   * written. There is **no** skipped-version field — the UX review removed
   * `Skip this version` and nothing writes one — so a document carrying it is
   * exactly the case this drops.
   */
  it("drops what this build does not recognise", async () => {
    disk = {
      updates: {
        automatic: "no",
        lastCheckedAt: "the other day",
        skippedVersion: "0.2.0",
      },
    };

    await restoreDevicePreferences();

    expect(readAutomaticUpdateCheck()).toBe(true);
    expect(readLastUpdateCheck()).toBe(undefined);
  });

  /**
   * The same fact `commandLinePrompted` and `panelWidth` record: a document
   * holding only this is not an empty document, and read as one the migration
   * hands webview storage's choices back over the top of it.
   */
  it("is not thrown away by the migration out of webview storage", async () => {
    disk = { updates: { automatic: false } };
    localStorage.setItem("longclaw.appearance", "light");

    await restoreDevicePreferences();

    expect(readAutomaticUpdateCheck()).toBe(false);
    expect(api.writePreferences).not.toHaveBeenCalled();
  });
});

describe("Option as Alt (LC-309v)", () => {
  it("is Auto until a person chooses, and what they chose after a relaunch", async () => {
    await restoreDevicePreferences();
    expect(readOptionAsAlt()).toBe("auto");
    rememberOptionAsAlt("left");
    await landed({ projectWorkspaces: {}, terminal: { optionAsAlt: "left" } });
    await relaunch();
    expect(readOptionAsAlt()).toBe("left");
  });

  it("writes nothing for Auto, which is what an absent value means", async () => {
    await restoreDevicePreferences();
    rememberOptionAsAlt("auto");
    expect(api.writePreferences).not.toHaveBeenCalled();
    rememberOptionAsAlt("on");
    rememberOptionAsAlt("auto");
    await landed({ projectWorkspaces: {} });
  });

  it("falls back to Auto on a value this build does not know", async () => {
    for (const terminal of [
      { optionAsAlt: "both" },
      { optionAsAlt: true },
      { optionAsAlt: ["on"] },
      { optionAsAlt: "constructor" },
      "on",
      ["on"],
      null,
    ]) {
      disk = { terminal };
      await relaunch();
      expect(readOptionAsAlt(), JSON.stringify(terminal)).toBe("auto");
    }
  });

  it("is not thrown away by the migration out of webview storage", async () => {
    disk = { terminal: { optionAsAlt: "off" } };
    await restoreDevicePreferences();
    expect(readOptionAsAlt()).toBe("off");
    expect(api.writePreferences).not.toHaveBeenCalled();
  });
});

describe("the terminal's font (LC-309v)", () => {
  it("is the default until a person chooses, and their choice after a relaunch", async () => {
    await restoreDevicePreferences();
    expect(readTerminalFont()).toEqual({});
    rememberTerminalFont({ family: "Fira Code", size: 16 });
    await landed({
      projectWorkspaces: {},
      terminal: { fontFamily: "Fira Code", fontSize: 16 },
    });
    await relaunch();
    expect(readTerminalFont()).toEqual({ family: "Fira Code", size: 16 });
  });

  it("leaves Option as Alt alone, and a reset takes both out of the file", async () => {
    await restoreDevicePreferences();
    rememberOptionAsAlt("on");
    rememberTerminalFont({ family: "Fira Code", size: 16 });
    rememberTerminalFont({ family: "", size: 14 });
    await landed({ projectWorkspaces: {}, terminal: { optionAsAlt: "on" } });
  });

  it("drops a bad value and keeps the good one beside it", async () => {
    for (const [terminal, kept] of [
      [{ fontFamily: "Menlo", fontSize: 200 }, { family: "Menlo" }],
      [{ fontFamily: "Men\nlo", fontSize: 16 }, { size: 16 }],
      [{ fontFamily: ["Menlo"], fontSize: 14.5 }, {}],
      [{ fontFamily: "", fontSize: "16" }, {}],
    ]) {
      disk = { terminal };
      await relaunch();
      expect(readTerminalFont(), JSON.stringify(terminal)).toEqual(kept);
    }
  });

  it("tells the open terminals of a change, and of nothing else", () => {
    const changed = vi.fn();
    const stop = followTerminalFont(changed);
    rememberTerminalFont({ size: 16 });
    rememberTerminalFont({ size: 16 });
    rememberOptionAsAlt("on");
    expect(changed).toHaveBeenCalledTimes(1);
    stop();
    rememberTerminalFont({});
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
