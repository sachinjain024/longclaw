import { describe, expect, it, vi } from "vitest";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import { leaves, pane } from "./terminalLayout";
import {
  focusedPaneOf,
  fromStoreDocument,
  idFloor,
  latestWriter,
  notHeld,
  replaceTerminal,
  rowOfPane,
  splitTerminal,
  storedStoppedIds,
  storedTerminalIds,
  toStoreDocument,
  withFocusedPane,
  withoutPane,
  withoutTerminal,
  withStored,
  type ProjectTerminals,
  type TerminalStoreDocument,
} from "./terminalStore";

const fixture = ipcContractJson.terminalStore as TerminalStoreDocument;

/** The fixture as the app holds it. */
const held: Record<string, ProjectTerminals> = {
  "project-1": {
    ids: ["t1", "t2", "t3"],
    selected: "t1",
    names: { t1: "dev server" },
    tickets: { t2: "LC-7" },
    ticketNames: { t2: "LC-7 · Fix the build" },
    dead: ["t2", "t5"],
    layouts: {
      t3: {
        kind: "split",
        direction: "vertical",
        share: 0.5,
        first: pane("t3"),
        second: {
          kind: "split",
          direction: "horizontal",
          share: 0.25,
          first: pane("t4"),
          second: pane("t5"),
        },
      },
    },
    focused: { t3: "t4" },
  },
};

/** Before splits (4.1): one pane per terminal. */
const unsplit: Record<string, ProjectTerminals> = {
  "project-1": {
    ids: ["t1", "t2"],
    selected: "t1",
    names: { t1: "dev server" },
    tickets: { t2: "LC-7" },
    ticketNames: { t2: "LC-7 · Fix the build" },
    dead: ["t2"],
  },
};

describe("the TerminalStore's document (LC-291a 4.1)", () => {
  it("reads the fixture Rust writes as the sidebar's terminals", () => {
    expect(fromStoreDocument(fixture)).toEqual(held);
  });

  it("writes the sidebar's terminals as the fixture Rust reads", () => {
    expect(toStoreDocument(held, new Set(["t4"]))).toEqual(fixture);
  });

  // A crash the app saw, then a quit (10.10): the next launch must know the
  // shell had already stopped, or it starts it again and resumes its agent.
  it("keeps which panes stopped with a crashed host, and only panes it holds", () => {
    expect(storedStoppedIds(fixture)).toEqual(["t4"]);
    const document = toStoreDocument(held, new Set(["t2", "t9"]));
    expect(document.projects["project-1"]!.stopped).toEqual(["t2"]);
    expect(storedStoppedIds(document)).toEqual(["t2"]);
  });

  it("writes nothing stopped as a pre-10.10 build wrote it", () => {
    const document = toStoreDocument(held);
    expect(document.projects["project-1"]).not.toHaveProperty("stopped");
    expect(storedStoppedIds(document)).toEqual([]);
  });

  it("keeps Board as the last tab, and a project with no terminals at all", () => {
    const board = { "project-2": { ids: [] as string[] } };
    expect(toStoreDocument(board)).toEqual({
      version: 1,
      projects: { "project-2": { selected: null, terminals: [] } },
    });
    expect(fromStoreDocument(toStoreDocument(board))).toEqual(board);
  });

  it("drops a selected tab that names no terminal of the project", () => {
    const stray: TerminalStoreDocument = {
      version: 1,
      projects: { p: { selected: "t9", terminals: [] } },
    };
    expect(fromStoreDocument(stray)).toEqual({ p: { ids: [] } });
  });

  it("lists every terminal it holds, across projects", () => {
    expect(
      storedTerminalIds({
        a: { ids: ["t1"] },
        b: { ids: ["t2", "t3"] },
      }),
    ).toEqual(["t1", "t2", "t3"]);
  });
});

describe("a terminal started before the store answered (LC-291a 4.1)", () => {
  it("keeps its row below the stored ones, and the tab it chose", () => {
    expect(
      withStored(unsplit, {
        "project-1": { ids: ["t5"], selected: "t5" },
        "project-2": { ids: ["t6"] },
      }),
    ).toEqual({
      "project-1": {
        ...unsplit["project-1"],
        ids: ["t1", "t2", "t5"],
        selected: "t5",
      },
      "project-2": { ids: ["t6"] },
    });
  });

  it("is the stored terminals when nothing was started", () => {
    expect(withStored(unsplit, {})).toEqual(unsplit);
  });
});

describe("what a reattach finds the host no longer holds (LC-291a 4.2)", () => {
  it("names each terminal the host lost, with its project, in sidebar order", () => {
    const two = { ...unsplit, "project-2": { ids: ["t7", "t8"] } };
    expect(notHeld(two, new Set(["t1", "t8"]))).toEqual([
      { projectId: "project-1", id: "t2" },
      { projectId: "project-2", id: "t7" },
    ]);
  });

  it("is nothing when the host holds them all", () => {
    expect(notHeld(unsplit, new Set(["t1", "t2"]))).toEqual([]);
  });
});

describe("a new shell in an old one's place (LC-291a 3.8, 4.2)", () => {
  it("takes its position, tab, name, ticket and ticket name", () => {
    expect(replaceTerminal(unsplit["project-1"], "t2", "t5")).toEqual({
      ids: ["t1", "t5"],
      selected: "t1",
      names: { t1: "dev server" },
      tickets: { t5: "LC-7" },
      ticketNames: { t5: "LC-7 · Fix the build" },
      dead: ["t2"],
    });
    expect(replaceTerminal(unsplit["project-1"], "t1", "t6").selected).toBe(
      "t6",
    );
  });
});

describe("the store's writer (LC-291a 4.1)", () => {
  it("writes one at a time, and only the latest of those that waited", async () => {
    const landed: number[] = [];
    let finish: () => void = () => {};
    const write = vi.fn(
      (value: number) =>
        new Promise<void>((resolve) => {
          finish = () => {
            landed.push(value);
            resolve();
          };
        }),
    );
    const writer = latestWriter(write);
    writer(1);
    writer(2);
    writer(3);
    expect(write).toHaveBeenCalledTimes(1);
    finish();
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    finish();
    await Promise.resolve();
    expect(landed).toEqual([1, 3]);
  });

  it("says a write failed, and carries on after it", async () => {
    const write = vi
      .fn<(value: number) => Promise<void>>()
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValue(undefined);
    const failed = vi.fn();
    const writer = latestWriter(write, failed);
    writer(1);
    writer(2);
    await vi.waitFor(() => expect(write).toHaveBeenLastCalledWith(2));
    expect(failed).toHaveBeenCalledExactlyOnceWith(new Error("disk full"));
  });
});

describe("split terminals in the TerminalStore (LC-291a 5.1)", () => {
  const one: ProjectTerminals = { ids: ["a"], selected: "a" };

  it("splits the focused pane and gives the new one focus", () => {
    const split = splitTerminal(one, "a", "a", "b", "vertical");
    expect(leaves(split.layouts!.a)).toEqual(["a", "b"]);
    expect(focusedPaneOf(split, "a")).toBe("b");
    expect(rowOfPane(split, "b")).toBe("a");
    expect(storedTerminalIds({ p: split })).toEqual(["a", "b"]);
    expect(notHeld({ p: split }, new Set(["a"]))).toEqual([
      { projectId: "p", id: "b" },
    ]);
  });

  it("writes an unsplit terminal as 4.1 did, and a split with its focus", () => {
    expect(toStoreDocument({ p: one }).projects.p.terminals[0]).toEqual({
      id: "a",
      name: null,
      ticket: null,
      ticketName: null,
      dead: false,
      layout: { kind: "pane", id: "a" },
    });
    const split = splitTerminal(one, "a", "a", "b", "horizontal");
    const stored = toStoreDocument({ p: split }).projects.p.terminals[0];
    expect(stored.focused).toBe("b");
    expect(fromStoreDocument(toStoreDocument({ p: split }))).toEqual({
      p: split,
    });
  });

  it("closes a pane out of its split, and the row's id stays", () => {
    const split = splitTerminal(one, "a", "a", "b", "vertical");
    const left = withoutPane(split, "a");
    expect(left.ids).toEqual(["a"]);
    expect(left.layouts?.a).toEqual(pane("b"));
    expect(focusedPaneOf(left, "a")).toBe("b");
    // Back to the row's own pane: nothing is written beyond 4.1's shape.
    const back = withoutPane(split, "b");
    expect(back.layouts).toBeUndefined();
    expect(back.focused).toBeUndefined();
    expect(focusedPaneOf(back, "a")).toBe("a");
  });

  it("writes a row left with one pane under that pane's id, as 4.1 would", () => {
    const split = splitTerminal(one, "a", "a", "b", "vertical");
    const left = withoutPane(split, "a");
    // The row keeps its id for the session, so its stage is not remounted…
    expect(left.ids).toEqual(["a"]);
    // …and the store names it for its one pane, which a pre-5.1 build reads.
    expect(toStoreDocument({ p: left }).projects.p).toEqual({
      selected: "b",
      terminals: [
        {
          id: "b",
          name: null,
          ticket: null,
          ticketName: null,
          dead: false,
          layout: { kind: "pane", id: "b" },
        },
      ],
    });
    expect(fromStoreDocument(toStoreDocument({ p: left })).p).toEqual({
      ids: ["b"],
      selected: "b",
    });
  });

  it("numbers a relaunch's fresh shells above every id a row names, so none collides (review round 2)", () => {
    // Rows t1 and t3; t1 is split into (t1, t2).
    const start = splitTerminal(
      { ids: ["t1", "t3"] },
      "t1",
      "t1",
      "t2",
      "vertical",
    );
    expect(idFloor({ p: start })).toBe(3);
    // Every id counts, in every project: a split row's own id, its panes, and
    // the ids a row keeps after its first pane is closed out of a split.
    expect(idFloor({ p: start, q: { ids: ["t9"] } })).toBe(9);
    expect(idFloor({ p: withoutPane(start, "t1") })).toBe(3);
    expect(idFloor({})).toBe(0);

    // After a reboot the host adopted nothing. Without the floor it counts
    // from t1 and the answers t3→t1, t1→t2, t2→t3 make two rows named t1.
    // With it, the three relaunches (sent at once, so with the same floor)
    // are numbered above t3, in whatever order they arrive.
    let next = idFloor({ p: start }) + 1;
    const host = () => `t${next++}`;
    let group = start;
    for (const stale of ["t3", "t1", "t2"]) {
      group = replaceTerminal(group, stale, host());
    }
    expect(group.ids).toEqual(["t1", "t4"]);
    expect(leaves(group.layouts!.t1)).toEqual(["t5", "t6"]);
    expect(group.layouts?.t4).toBeUndefined();
    const written = toStoreDocument({ p: group }).projects.p.terminals;
    expect(written.map((one) => one.id)).toEqual(["t1", "t4"]);
    expect(written.flatMap((one) => leaves(one.layout))).toEqual([
      "t5",
      "t6",
      "t4",
    ]);
    // Read back, the same two rows.
    expect(fromStoreDocument(toStoreDocument({ p: group })).p.ids).toEqual([
      "t1",
      "t4",
    ]);
  });

  it("moves focus off a closed pane to the one beside it", () => {
    let group = splitTerminal(one, "a", "a", "b", "vertical");
    group = splitTerminal(group, "a", "b", "c", "horizontal");
    expect(focusedPaneOf(group, "a")).toBe("c");
    expect(focusedPaneOf(withoutPane(group, "c"), "a")).toBe("a");
    group = withFocusedPane(group, "a", "b");
    expect(focusedPaneOf(withoutPane(group, "b"), "a")).toBe("a");
  });

  it("closes the row with its last pane, and forgets its panes", () => {
    const split = {
      ...splitTerminal(
        { ids: ["a", "z"], selected: "a" },
        "a",
        "a",
        "b",
        "vertical",
      ),
      dead: ["b"],
    };
    const left = withoutTerminal(split, "a");
    expect(left.ids).toEqual(["z"]);
    expect(left.selected).toBe("z");
    expect(left.layouts).toBeUndefined();
    expect(left.dead).toEqual([]);
    expect(withoutPane(withoutPane(split, "a"), "b").ids).toEqual(["z"]);
  });

  it("restarts one pane of a split in its place, keeping the row's id", () => {
    const split = splitTerminal(one, "a", "a", "b", "vertical");
    const restarted = replaceTerminal(split, "a", "a2");
    expect(restarted.ids).toEqual(["a"]);
    expect(leaves(restarted.layouts!.a)).toEqual(["a2", "b"]);
    const focused = replaceTerminal(split, "b", "b2");
    expect(focusedPaneOf(focused, "a")).toBe("b2");
  });
});
