// @vitest-environment jsdom
/**
 * The terminal lifecycle as a hook (LC-291a 4.4), driven without `App`: the
 * store read at launch and written back, a relaunch in place of a shell the
 * host lost while the app was closed, a lost pane settling as stopped, and a
 * close. `App.rail.test.tsx` covers the same behaviour through the screen;
 * these pin the hook's own surface, which 5.1's splits build on.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { resetMutations } from "./mutations";
import { NO_PROPERTIES } from "./properties";
import { useLongClawStore } from "./state";
import type { TerminalStoreDocument } from "./terminalStore";
import type { ProjectReference } from "./types";
import { useTerminalLifecycle } from "./terminalLifecycle";

vi.mock("./features", () => ({ TERMINALS: true, loadTerminalPane: null }));

vi.mock("./api", () => ({
  closeTerminal: vi.fn(async () => {}),
  createTerminal: vi.fn(),
  listTerminals: vi.fn(),
  readTerminalStore: vi.fn(),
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
      expect(result.current.view.closing).toEqual({ id: "t1", name: "zsh" }),
    );
    act(() => result.current.actions.cancelClose("t1"));
    expect(result.current.view.closing).toBeUndefined();
    expect(api.closeTerminal).not.toHaveBeenCalled();

    act(() => result.current.actions.requestClose("t1"));
    await waitFor(() => expect(result.current.view.closing?.id).toBe("t1"));
    act(() => result.current.actions.confirmClose("t1"));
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
});
