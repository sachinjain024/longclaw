import { describe, expect, it, vi } from "vitest";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import {
  fromStoreDocument,
  latestWriter,
  notHeld,
  replaceTerminal,
  storedTerminalIds,
  toStoreDocument,
  withStored,
  type ProjectTerminals,
  type TerminalStoreDocument,
} from "./terminalStore";

const fixture = ipcContractJson.terminalStore as TerminalStoreDocument;

/** The fixture as the app holds it. */
const held: Record<string, ProjectTerminals> = {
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
    expect(toStoreDocument(held)).toEqual(fixture);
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
      withStored(held, {
        "project-1": { ids: ["t5"], selected: "t5" },
        "project-2": { ids: ["t6"] },
      }),
    ).toEqual({
      "project-1": {
        ...held["project-1"],
        ids: ["t1", "t2", "t5"],
        selected: "t5",
      },
      "project-2": { ids: ["t6"] },
    });
  });

  it("is the stored terminals when nothing was started", () => {
    expect(withStored(held, {})).toEqual(held);
  });
});

describe("what a reattach finds the host no longer holds (LC-291a 4.2)", () => {
  it("names each terminal the host lost, with its project, in sidebar order", () => {
    const two = { ...held, "project-2": { ids: ["t7", "t8"] } };
    expect(notHeld(two, new Set(["t1", "t8"]))).toEqual([
      { projectId: "project-1", id: "t2" },
      { projectId: "project-2", id: "t7" },
    ]);
  });

  it("is nothing when the host holds them all", () => {
    expect(notHeld(held, new Set(["t1", "t2"]))).toEqual([]);
  });
});

describe("a new shell in an old one's place (LC-291a 3.8, 4.2)", () => {
  it("takes its position, tab, name, ticket and ticket name", () => {
    expect(replaceTerminal(held["project-1"], "t2", "t5")).toEqual({
      ids: ["t1", "t5"],
      selected: "t1",
      names: { t1: "dev server" },
      tickets: { t5: "LC-7" },
      ticketNames: { t5: "LC-7 · Fix the build" },
      dead: ["t2"],
    });
    expect(replaceTerminal(held["project-1"], "t1", "t6").selected).toBe("t6");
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
