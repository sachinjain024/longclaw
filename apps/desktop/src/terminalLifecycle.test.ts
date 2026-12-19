// @vitest-environment jsdom
/**
 * The terminal lifecycle as a hook (LC-291a 4.4), driven without `App`: the
 * store read at launch and written back, a relaunch in place of a shell the
 * host lost while the app was closed, a lost pane settling as stopped, and a
 * close. `App.rail.test.tsx` covers the same behaviour through the screen;
 * these pin the hook's own surface, which 5.1's splits build on, and the
 * splits themselves: one shell per pane, focus, ⌘W on a pane, and the layout
 * written to the store and read back at launch.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { resetMutations } from "./mutations";
import { NO_PROPERTIES } from "./properties";
import { useLongClawStore } from "./state";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import type { TerminalStoreDocument } from "./terminalStore";
import type { AppError, ProjectReference } from "./types";
import { useTerminalLifecycle } from "./terminalLifecycle";

vi.mock("./features", () => ({ TERMINALS: true, loadTerminalPane: null }));

vi.mock("./api", () => ({
  closeTerminal: vi.fn(async () => {}),
  createTerminal: vi.fn(),
  listTerminals: vi.fn(),
  resumableTerminals: vi.fn(async () => []),
  readTerminalStore: vi.fn(),
  restartTerminalHost: vi.fn(async () => {}),
  showTerminalLog: vi.fn(async () => {}),
  writeTerminalStore: vi.fn(async () => {}),
}));

const alpha: ProjectReference = {
  id: "project-1",
  name: "Alpha",
  rootPath: "/tmp/Alpha",
  key: "AL",
  theme: "clay",
  starred: false,
  reachable: true,
  order: 0,
  labels: {},
  properties: NO_PROPERTIES,
};

function summary(id: string, running = false): api.TerminalSummary {
  return {
    id,
    exited: false,
    title: null,
    cwd: null,
    command: "zsh",
    running,
    exitCode: null,
    agent: null,
  };
}

function stored(...ids: string[]): TerminalStoreDocument {
  return {
    version: 1,
    projects: {
      [alpha.id]: {
        selected: ids[0] ?? null,
        terminals: ids.map((id) => ({
          id,
          name: null,
          ticket: null,
          ticketName: null,
          dead: false,
          layout: { kind: "pane", id },
        })),
      },
    },
  };
}

/**
 * Holds every list asked for (the launch's, a lost pane's and the sidebar's
 * poll alike) until the answer is given, which settles all of them.
 */
function holdLists() {
  const waiting: ((list: api.TerminalSummary[]) => void)[] = [];
  vi.mocked(api.listTerminals).mockImplementation(
    () => new Promise((settle) => waiting.push(settle)),
  );
  return (list: api.TerminalSummary[]) => {
    for (const settle of waiting.splice(0)) settle(list);
  };
}

const setError = vi.fn();

function lifecycle() {
  return renderHook(() =>
    useTerminalLifecycle({
      projects: [alpha],
      activeProjectId: alpha.id,
      tickets: [],
      setError,
    }),
  );
}

beforeEach(() => {
  resetMutations();
  useLongClawStore.setState({ projects: [alpha], activeProjectId: alpha.id });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("useTerminalLifecycle", () => {
  it("draws the stored terminals at once, reconnecting until the host says it holds them", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored("t1", "t2"));
    const answer = holdLists();
    const { result } = lifecycle();

    await waitFor(() =>
      expect(result.current.view.terminalRows.map((row) => row.id)).toEqual([
        "t1",
        "t2",
      ]),
    );
    expect(result.current.view.selectedTerminal).toBe("t1");
    expect([...result.current.shells.reattaching]).toEqual(["t1", "t2"]);

    act(() => answer([summary("t1"), summary("t2")]));
    await waitFor(() => expect(result.current.shells.reattaching.size).toBe(0));
    expect(api.createTerminal).not.toHaveBeenCalled();
    // Written back once read, never before: a launch does not empty it.
    expect(api.writeTerminalStore).toHaveBeenLastCalledWith(stored("t1", "t2"));
  });

  it("starts a fresh shell in the place of one the host lost while the app was closed", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored("t1", "t2"));
    vi.mocked(api.listTerminals).mockResolvedValue([summary("t1")]);
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "fresh", pid: 4242 });
    const { result } = lifecycle();

    await waitFor(() =>
      expect(result.current.view.terminalRows.map((row) => row.id)).toEqual([
        "t1",
        "fresh",
      ]),
    );
    expect(result.current.shells.reattaching.size).toBe(0);
    expect(result.current.shells.renewedIds.has("fresh")).toBe(true);
    // The host never held t2, so it is not asked to close it.
    expect(api.closeTerminal).not.toHaveBeenCalled();

    act(() => result.current.actions.dismissRenewed("fresh"));
    expect(result.current.shells.renewedIds.has("fresh")).toBe(false);
  });

  it("numbers a terminal started before the store answers above the stored ones", async () => {
    let answerStore: (document: TerminalStoreDocument) => void = () => {};
    vi.mocked(api.readTerminalStore).mockImplementation(
      () =>
        new Promise((resolve) => {
          answerStore = resolve;
        }),
    );
    holdLists();
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t3", pid: 3 });
    const { result } = lifecycle();

    act(() => result.current.actions.newTerminal());
    await act(async () => {});
    // Not before the stored rows are known: t1 could be the id it is given.
    expect(api.createTerminal).not.toHaveBeenCalled();

    act(() => answerStore(stored("t1", "t2")));
    await waitFor(() =>
      expect(result.current.view.terminalRows.map((row) => row.id)).toEqual([
        "t1",
        "t2",
        "t3",
      ]),
    );
    expect(api.createTerminal).toHaveBeenCalledWith(
      alpha.id,
      { cols: 80, rows: 24 },
      undefined,
      2,
    );
  });

  it("keeps the panes reconnecting after a failed handover, says so once, and restarts them quietly", async () => {
    const handoverFailed = (
      ipcContractJson as unknown as {
        terminalErrors: { handoverFailed: AppError };
      }
    ).terminalErrors.handoverFailed;
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored("t1", "t2"));
    vi.mocked(api.listTerminals).mockRejectedValue(handoverFailed);
    const { result } = lifecycle();

    await waitFor(() => expect(result.current.view.handoverFailed).toBe(true));
    // Not the error line, and nothing is taken for gone or started: the
    // previous version's host still runs them.
    expect(setError).not.toHaveBeenCalledWith(handoverFailed);
    expect([...result.current.shells.reattaching]).toEqual(["t1", "t2"]);
    expect(api.createTerminal).not.toHaveBeenCalled();

    act(() => result.current.actions.requestRestartTerminals());
    expect(result.current.view.restartingHost).toBe("asking");
    act(() => result.current.actions.cancelRestartTerminals());
    expect(result.current.view.restartingHost).toBeUndefined();
    expect(api.restartTerminalHost).not.toHaveBeenCalled();

    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.createTerminal)
      .mockResolvedValueOnce({ id: "t3", pid: 1, resumed: "claude" })
      .mockResolvedValueOnce({ id: "t4", pid: 2 });
    act(() => result.current.actions.requestRestartTerminals());
    act(() => result.current.actions.confirmRestartTerminals());
    await waitFor(() =>
      expect(result.current.view.terminalRows.map((row) => row.id)).toEqual([
        "t3",
        "t4",
      ]),
    );
    expect(api.restartTerminalHost).toHaveBeenCalledTimes(1);
    expect(result.current.view.handoverFailed).toBe(false);
    expect(result.current.view.restartingHost).toBeUndefined();
    expect(result.current.shells.reattaching.size).toBe(0);
    // No note: the human asked for new shells.
    expect(result.current.shells.renewedIds.size).toBe(0);
    expect(result.current.shells.resumedIn.size).toBe(0);
  });

  it("settles a lost pane as stopped once a list says the host went without it", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored("t1"));
    vi.mocked(api.listTerminals).mockResolvedValue([summary("t1")]);
    const { result } = lifecycle();
    await waitFor(() => expect(result.current.shells.reattaching.size).toBe(0));

    const answer = holdLists();
    act(() => result.current.actions.paneLost("t1"));
    expect(result.current.shells.lostIds.has("t1")).toBe(true);
    // Return does nothing while the host may yet say it holds the shell.
    act(() => result.current.actions.restartLive("t1"));
    expect(api.createTerminal).not.toHaveBeenCalled();

    act(() => answer([]));
    await waitFor(() =>
      expect(result.current.shells.lostIds.has("t1")).toBe(false),
    );
    expect(result.current.shells.hostlessIds.has("t1")).toBe(true);
    expect(result.current.view.terminalRows[0].state).toEqual({
      kind: "stopped",
    });
  });

  // A crash the app saw, then ⌘Q without choosing (10.10): the next launch
  // must offer the resume again, not start the agent on its own, since after
  // a crash a resume is offered, never automatic.
  it("writes a shell that went with a crashed host as stopped", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored("t1", "t2"));
    vi.mocked(api.listTerminals).mockResolvedValue([
      summary("t1"),
      summary("t2"),
    ]);
    const { result } = lifecycle();
    await waitFor(() => expect(result.current.shells.reattaching.size).toBe(0));

    vi.mocked(api.listTerminals).mockResolvedValue([summary("t1")]);
    act(() => result.current.actions.paneLost("t2"));
    await waitFor(() =>
      expect(result.current.shells.hostlessIds.has("t2")).toBe(true),
    );
    await waitFor(() =>
      expect(api.writeTerminalStore).toHaveBeenLastCalledWith({
        ...stored("t1", "t2"),
        projects: {
          [alpha.id]: {
            ...stored("t1", "t2").projects[alpha.id]!,
            stopped: ["t2"],
          },
        },
      }),
    );
  });

  it("brings a shell the store says stopped back stopped, offering a resume, and starts only the others", async () => {
    const document = stored("t1", "t2");
    document.projects[alpha.id]!.stopped = ["t1"];
    vi.mocked(api.readTerminalStore).mockResolvedValue(document);
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.resumableTerminals).mockResolvedValue([
      { id: "t1", agent: "codex" },
      { id: "t2", agent: "claude" },
    ]);
    vi.mocked(api.createTerminal).mockResolvedValue({
      id: "fresh",
      pid: 4242,
      resumed: "claude",
    });
    const { result } = lifecycle();

    await waitFor(() =>
      expect(result.current.view.terminalRows.map((row) => row.id)).toEqual([
        "t1",
        "fresh",
      ]),
    );
    await waitFor(() =>
      expect(result.current.shells.resumable.get("t1")).toBe("codex"),
    );
    expect(result.current.view.terminalRows[0].state).toEqual({
      kind: "stopped",
    });
    expect(result.current.shells.hostlessIds.has("t1")).toBe(true);
    expect(result.current.shells.reattaching.size).toBe(0);
    // Only t2, which went while the app was closed, is started again, with
    // its agent resumed as after a reboot.
    expect(api.createTerminal).toHaveBeenCalledTimes(1);
    expect(api.createTerminal).toHaveBeenCalledWith(
      alpha.id,
      expect.anything(),
      undefined,
      expect.any(Number),
      { replaces: "t2", resume: true },
    );
    expect(result.current.shells.resumedIn.get("fresh")).toBe("claude");
    // Still stopped, so a second quit keeps offering it.
    await waitFor(() =>
      expect(
        vi.mocked(api.writeTerminalStore).mock.lastCall?.[0].projects[alpha.id]
          ?.stopped,
      ).toEqual(["t1"]),
    );
  });

  // The store's stopped panes settle as any other stopped shell does: one
  // whose project's folder is missing is dead, never offered a resume into
  // a folder that is not there (3.9; the review of PR 201).
  it("brings a shell the store says stopped back dead when its project's folder is missing", async () => {
    const missing = { ...alpha, reachable: false };
    useLongClawStore.setState({ projects: [missing] });
    const document = stored("t1");
    document.projects[alpha.id]!.stopped = ["t1"];
    vi.mocked(api.readTerminalStore).mockResolvedValue(document);
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.resumableTerminals).mockResolvedValue([
      { id: "t1", agent: "codex" },
    ]);
    const { result } = renderHook(() =>
      useTerminalLifecycle({
        projects: [missing],
        activeProjectId: alpha.id,
        tickets: [],
        setError,
      }),
    );

    await waitFor(() =>
      expect(result.current.view.terminalRows[0]?.state).toEqual({
        kind: "exited",
        code: null,
        dead: true,
      }),
    );
    expect(result.current.shells.reattaching.size).toBe(0);
    expect(result.current.shells.hostlessIds.has("t1")).toBe(true);
    expect(result.current.shells.resumable.has("t1")).toBe(false);
    expect(api.createTerminal).not.toHaveBeenCalled();
  });

  // A stored-stopped pane waits for its project like any relaunch, and a
  // write in that wait must not drop it, or the next launch would start it
  // again with its agent resumed (10.10).
  it("keeps a stored-stopped pane in the store while it waits for its project", async () => {
    const document = stored("t1", "t2");
    document.projects[alpha.id]!.stopped = ["t1"];
    vi.mocked(api.readTerminalStore).mockResolvedValue(document);
    vi.mocked(api.listTerminals).mockResolvedValue([summary("t2")]);
    vi.mocked(api.resumableTerminals).mockResolvedValue([
      { id: "t1", agent: "codex" },
    ]);
    const { result, rerender } = renderHook(
      ({ projects }: { projects: ProjectReference[] }) =>
        useTerminalLifecycle({
          projects,
          activeProjectId: alpha.id,
          tickets: [],
          setError,
        }),
      { initialProps: { projects: [] as ProjectReference[] } },
    );
    await waitFor(() =>
      expect([...result.current.shells.reattaching]).toEqual(["t1"]),
    );

    act(() => result.current.actions.renameTerminal("t2", "logs"));
    await waitFor(() =>
      expect(
        vi.mocked(api.writeTerminalStore).mock.lastCall?.[0].projects[alpha.id]
          ?.terminals[1]?.name,
      ).toBe("logs"),
    );
    expect(
      vi.mocked(api.writeTerminalStore).mock.lastCall?.[0].projects[alpha.id]
        ?.stopped,
    ).toEqual(["t1"]);

    rerender({ projects: [alpha] });
    await waitFor(() =>
      expect(result.current.shells.resumable.get("t1")).toBe("codex"),
    );
    expect(result.current.view.terminalRows[0].state).toEqual({
      kind: "stopped",
    });
    expect(api.createTerminal).not.toHaveBeenCalled();
  });

  it("asks before closing a terminal that runs something, and closes it on confirm", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored("t1", "t2"));
    vi.mocked(api.listTerminals).mockResolvedValue([
      summary("t1", true),
      summary("t2"),
    ]);
    const { result } = lifecycle();
    await waitFor(() => expect(result.current.shells.reattaching.size).toBe(0));
    // The row's name comes from the sidebar's poll, a list of its own that
    // may answer after the launch's: the warning names what it holds.
    await waitFor(() =>
      expect(result.current.view.terminalRows[0].name).toBe("zsh"),
    );

    act(() => result.current.actions.requestClose("t1"));
    await waitFor(() =>
      expect(result.current.view.closing).toEqual({
        id: "t1",
        name: "zsh",
        panes: ["t1"],
        pane: false,
      }),
    );
    act(() => result.current.actions.cancelClose());
    expect(result.current.view.closing).toBeUndefined();
    expect(api.closeTerminal).not.toHaveBeenCalled();

    act(() => result.current.actions.requestClose("t1"));
    await waitFor(() => expect(result.current.view.closing?.id).toBe("t1"));
    act(() => result.current.actions.confirmClose());
    await waitFor(() =>
      expect(result.current.view.terminalRows.map((row) => row.id)).toEqual([
        "t2",
      ]),
    );
    expect(api.closeTerminal).toHaveBeenCalledWith("t1");
    expect(result.current.view.closing).toBeUndefined();
    expect(result.current.view.selectedTerminal).toBe("t2");
    expect(result.current.view.closedCount).toBe(1);
  });

  describe("splits (LC-291a 5.1)", () => {
    /** t1 split side by side with t2, focus on t2, as 5.1 stores it. */
    function storedSplit(): TerminalStoreDocument {
      const document = stored("t1", "t9");
      document.projects[alpha.id].terminals[0] = {
        ...document.projects[alpha.id].terminals[0],
        layout: {
          kind: "split",
          direction: "vertical",
          share: 0.5,
          first: { kind: "pane", id: "t1" },
          second: { kind: "pane", id: "t2" },
        },
        focused: "t2",
      };
      return document;
    }

    it("reopens a split with its layout and focused pane, reattaching each pane", async () => {
      vi.mocked(api.readTerminalStore).mockResolvedValue(storedSplit());
      const answer = holdLists();
      const { result } = lifecycle();
      await waitFor(() =>
        expect([...result.current.shells.reattaching]).toEqual([
          "t1",
          "t2",
          "t9",
        ]),
      );
      act(() => answer([summary("t1"), summary("t2"), summary("t9")]));
      await waitFor(() =>
        expect(result.current.shells.reattaching.size).toBe(0),
      );
      const row = result.current.view.terminalRows[0];
      expect(row.panes.map((pane) => pane.id)).toEqual(["t1", "t2"]);
      expect(row.focused).toBe("t2");
      expect(api.createTerminal).not.toHaveBeenCalled();
      expect(api.writeTerminalStore).toHaveBeenLastCalledWith(storedSplit());
    });

    it("splits the open terminal's focused pane with a new shell that takes focus", async () => {
      vi.mocked(api.readTerminalStore).mockResolvedValue(stored("t1"));
      vi.mocked(api.listTerminals).mockResolvedValue([summary("t1")]);
      vi.mocked(api.createTerminal).mockResolvedValue({ id: "t2", pid: 1 });
      const { result } = lifecycle();
      await waitFor(() =>
        expect(result.current.shells.reattaching.size).toBe(0),
      );

      act(() => result.current.actions.splitTerminal("horizontal"));
      await waitFor(() =>
        expect(result.current.view.terminalRows[0].focused).toBe("t2"),
      );
      const row = result.current.view.terminalRows[0];
      expect(row.id).toBe("t1");
      expect(row.layout).toEqual({
        kind: "split",
        direction: "horizontal",
        share: 0.5,
        first: { kind: "pane", id: "t1" },
        second: { kind: "pane", id: "t2" },
      });
      // One row in the sidebar, one shell per pane in the host.
      expect(result.current.view.terminalRows).toHaveLength(1);

      act(() => {
        result.current.actions.movePaneFocus("up");
      });
      expect(result.current.view.terminalRows[0].focused).toBe("t1");
      act(() => {
        result.current.actions.movePaneFocus("up");
      });
      expect(result.current.view.terminalRows[0].focused).toBe("t1");

      act(() => result.current.actions.resizeSplit("t1", [], 0.3));
      expect(
        result.current.view.terminalRows[0].layout.kind === "split" &&
          result.current.view.terminalRows[0].layout.share,
      ).toBe(0.3);
    });

    it("closes one pane on ⌘W, asking first as a pane, and the terminal with its last", async () => {
      vi.mocked(api.readTerminalStore).mockResolvedValue(storedSplit());
      vi.mocked(api.listTerminals).mockResolvedValue([
        summary("t1"),
        summary("t2", true),
        summary("t9"),
      ]);
      const { result } = lifecycle();
      await waitFor(() =>
        expect(result.current.shells.reattaching.size).toBe(0),
      );

      act(() => result.current.actions.requestClosePane("t2"));
      await waitFor(() =>
        expect(result.current.view.closing).toMatchObject({
          id: "t1",
          panes: ["t2"],
          pane: true,
        }),
      );
      act(() => result.current.actions.confirmClose());
      await waitFor(() =>
        expect(result.current.view.terminalRows[0].panes).toHaveLength(1),
      );
      expect(api.closeTerminal).toHaveBeenCalledWith("t2");
      expect(result.current.view.terminalRows[0].focused).toBe("t1");
      expect(result.current.view.selectedTerminal).toBe("t1");

      // t1 is idle: its last pane closes the terminal without asking.
      act(() => result.current.actions.requestClosePane("t1"));
      await waitFor(() =>
        expect(result.current.view.terminalRows.map((row) => row.id)).toEqual([
          "t9",
        ]),
      );
      expect(result.current.view.selectedTerminal).toBe("t9");
    });

    it("closes every pane of a terminal from its row, asking when any runs", async () => {
      vi.mocked(api.readTerminalStore).mockResolvedValue(storedSplit());
      vi.mocked(api.listTerminals).mockResolvedValue([
        summary("t1"),
        summary("t2", true),
        summary("t9"),
      ]);
      const { result } = lifecycle();
      await waitFor(() =>
        expect(result.current.shells.reattaching.size).toBe(0),
      );
      act(() => result.current.actions.requestClose("t1"));
      await waitFor(() =>
        expect(result.current.view.closing).toMatchObject({
          panes: ["t1", "t2"],
          pane: false,
        }),
      );
      act(() => result.current.actions.confirmClose());
      await waitFor(() =>
        expect(result.current.view.terminalRows.map((row) => row.id)).toEqual([
          "t9",
        ]),
      );
      expect(api.closeTerminal).toHaveBeenCalledWith("t1");
      expect(api.closeTerminal).toHaveBeenCalledWith("t2");
    });

    it("keeps a pane the host would not close, and lets the others go", async () => {
      vi.mocked(api.readTerminalStore).mockResolvedValue(storedSplit());
      vi.mocked(api.listTerminals).mockResolvedValue([
        summary("t1"),
        summary("t2"),
        summary("t9"),
      ]);
      vi.mocked(api.closeTerminal).mockImplementation(async (id) => {
        if (id === "t2") throw new Error("refused");
      });
      const { result } = lifecycle();
      await waitFor(() =>
        expect(result.current.shells.reattaching.size).toBe(0),
      );
      act(() => result.current.actions.requestClose("t1"));
      await waitFor(() => expect(setError).toHaveBeenCalled());
      await waitFor(() =>
        expect(
          result.current.view.terminalRows[0].panes.map((pane) => pane.id),
        ).toEqual(["t2"]),
      );
      expect(result.current.view.terminalRows[0].id).toBe("t1");
      vi.mocked(api.closeTerminal).mockImplementation(async () => {});
    });

    it("restarts one ended pane in its place, and the row keeps its id", async () => {
      vi.mocked(api.readTerminalStore).mockResolvedValue(storedSplit());
      vi.mocked(api.listTerminals).mockResolvedValue([
        summary("t1"),
        { ...summary("t2"), exited: true, exitCode: 1 },
        summary("t9"),
      ]);
      vi.mocked(api.createTerminal).mockResolvedValue({ id: "t3", pid: 1 });
      const { result } = lifecycle();
      await waitFor(() =>
        expect(result.current.view.terminalRows[0].state).toMatchObject({
          kind: "exited",
        }),
      );
      let answered: string | undefined;
      await act(async () => {
        answered = await result.current.actions.restartTerminal("t1");
      });
      expect(answered).toBe("t1");
      expect(
        result.current.view.terminalRows[0].panes.map((p) => p.id),
      ).toEqual(["t1", "t3"]);
      expect(api.closeTerminal).toHaveBeenCalledWith("t2");
    });
  });
});
