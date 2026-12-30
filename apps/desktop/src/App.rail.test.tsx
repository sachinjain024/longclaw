// @vitest-environment jsdom

/**
 * The project rail inside the real `App`, with the `terminals` flag on
 * (LC-291a 1.1). Its own file because the flag is a module mock, and
 * `App.test.tsx` runs in the release shape.
 *
 * What is asserted here is the wiring, not the rail: that it replaces the
 * Starred and Local sections and their `⋮` menus, that a tile opens its project,
 * and that a move and `⌘n` still read one list. `ProjectRail.test.tsx` covers
 * the rail on its own.
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useCallback, useEffect, useImperativeHandle, type Ref } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { App } from "./App";
import * as api from "./api";
import {
  resetDevicePreferences,
  restoreDevicePreferences,
} from "./devicePreferences";
import { NO_PROPERTIES } from "./properties";
import { resetMutations } from "./mutations";
import { useLongClawStore } from "./state";
import type { TerminalStoreDocument } from "./terminalStore";
import type {
  AppError,
  ProjectReference,
  StreamEnvelope,
  TicketRow,
} from "./types";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import type * as TerminalHeaderModule from "./TerminalHeader";
import type * as TerminalLifecycleModule from "./terminalLifecycle";
import type * as TicketPanelModule from "./TicketPanel";
import {
  TicketTerminalButton,
  type TicketTerminalMenu,
} from "./ticketTerminalMenu";

/**
 * The pane, stood in for: xterm.js needs a real WebKit (`npm run matrix`).
 * What the app hands it — its name, and its handle — is what is asserted.
 */
const pane = vi.hoisted(() => ({
  clear: vi.fn(),
  focus: vi.fn(),
  /** Each pane's `onRestart`, by its name: Return in an ended shell (3.8). */
  restart: new Map<string, (() => void) | undefined>(),
  /** Each pane's `onLost`, by its name: the host closed its stream (4.2). */
  lost: new Map<string, (() => void) | undefined>(),
  /** How often a pane of each name has mounted: a reattach mounts anew. */
  mounts: new Map<string, number>(),
  /** How often a pane of each name mounted able to attach (4.2: a pane
   *  mounted host-less attaches nothing). */
  attaching: new Map<string, number>(),
  /** How the labels of the panes that throw instead of drawing end (LC-300i). */
  broken: new Set<string>(),
}));
vi.mock("./TerminalPane", () => ({
  default: (props: {
    id: string;
    name: string;
    label?: string;
    /** The open tab: the real pane focuses itself on open when it is. */
    active?: boolean;
    onRestart?: (id: string) => void;
    onLost?: (id: string) => void;
    hostless?: boolean;
    ref?: Ref<unknown>;
  }) => {
    const { id, onRestart, onLost } = props;
    if (
      [...pane.broken].some((one) => (props.label ?? props.name).endsWith(one))
    )
      throw new Error("xterm broke");
    pane.restart.set(props.name, onRestart && (() => onRestart(id)));
    pane.lost.set(props.name, onLost && (() => onLost(id)));
    useEffect(() => {
      pane.mounts.set(props.name, (pane.mounts.get(props.name) ?? 0) + 1);
      if (!props.hostless)
        pane.attaching.set(
          props.name,
          (pane.attaching.get(props.name) ?? 0) + 1,
        );
      // Counted once per mount, under the name it mounted with.
    }, []);
    useImperativeHandle(props.ref, () => ({
      clear: pane.clear,
      focus: pane.focus,
      find: () => false,
      clearFind: () => {},
    }));
    return (
      <div
        role="group"
        aria-label={props.label ?? props.name}
        data-active={String(Boolean(props.active))}
        data-hostless={String(Boolean(props.hostless))}
      />
    );
  },
}));

/**
 * The lifecycle as it is, with its `selectTab` watched: a restore behind a
 * terminal tab must set Board's panel without it (LC-279b 3.2, D8), since
 * `selectTab()` is what takes the person off the terminal.
 */
const lifecycle = vi.hoisted(() => ({ selectTab: vi.fn() }));
vi.mock("./terminalLifecycle", async (importOriginal) => {
  const real = await importOriginal<typeof TerminalLifecycleModule>();
  return {
    ...real,
    useTerminalLifecycle: (
      input: Parameters<typeof real.useTerminalLifecycle>[0],
    ) => {
      const out = real.useTerminalLifecycle(input);
      const { selectTab } = out.actions;
      const watched = useCallback(
        (id?: string) => {
          lifecycle.selectTab(id);
          selectTab(id);
        },
        [selectTab],
      );
      return { ...out, actions: { ...out.actions, selectTab: watched } };
    },
  };
});

/**
 * The header, with a stand-in for its ticket chip that docks LC-1 from any
 * terminal: the 3.4 tests dock a ticket without starting a terminal from it.
 */
vi.mock("./TerminalHeader", async (importOriginal) => {
  const real = await importOriginal<typeof TerminalHeaderModule>();
  return {
    ...real,
    TerminalHeader: (props: Parameters<typeof real.TerminalHeader>[0]) => (
      <>
        <real.TerminalHeader {...props} />
        <button type="button" onClick={() => props.onOpenTicket?.("LC-1")}>
          Dock LC-1
        </button>
      </>
    ),
  };
});

/**
 * The panel, stood in for: what is asserted is which ticket the app hands
 * it and the signals that make it re-read, not the panel itself.
 */
vi.mock("./TicketPanel", async (importOriginal) => ({
  ...(await importOriginal<typeof TicketPanelModule>()),
  TicketPanel: (props: {
    ticketKey: string;
    docked?: boolean;
    hidden?: boolean;
    reloadSignal: number;
    removedSignal: number;
    onArchive: (archived: boolean) => void;
    onClose: () => void;
    terminalMenu?: TicketTerminalMenu;
    focusOnOpen?: boolean;
  }) => (
    <aside
      aria-label={`Ticket ${props.ticketKey}`}
      hidden={props.hidden}
      data-focus-on-open={String(props.focusOnOpen ?? true)}
      data-docked={props.docked ? "true" : "false"}
      data-reload={props.reloadSignal}
      data-removed={props.removedSignal}
    >
      {/* Uncontrolled, so a value survives only while this panel does. */}
      <textarea aria-label="Description" />
      <button type="button" onClick={() => props.onArchive(true)}>
        Archive
      </button>
      <button type="button" onClick={props.onClose}>
        Close panel
      </button>
      {props.terminalMenu && (
        <TicketTerminalButton
          ticketKey={props.ticketKey}
          menu={props.terminalMenu}
          projectPath="~/Alpha"
        />
      )}
    </aside>
  ),
}));

vi.mock("./api", () => ({
  closeTerminal: vi.fn(),
  listenForQuitAndStop: vi.fn(async () => () => {}),
  quitAndStopTerminals: vi.fn(),
  createTerminal: vi.fn(),
  editTicket: vi.fn(),
  listTerminals: vi.fn(),
  resumableTerminals: vi.fn(async () => []),
  readTerminalStore: vi.fn(async () => ({ version: 1, projects: {} })),
  restartTerminalHost: vi.fn(async () => {}),
  showTerminalLog: vi.fn(async () => {}),
  writeTerminalStore: vi.fn(async () => {}),
  checkForUpdate: vi.fn(),
  nextUpdateCheck: vi.fn(),
  chooseOpenFolder: vi.fn(),
  chooseProjectFolder: vi.fn(),
  searchTickets: vi.fn(),
  commandLineStatus: vi.fn(),
  folderHoldsProject: vi.fn(),
  homeDir: vi.fn(),
  listProjects: vi.fn(),
  listenForProjectEvents: vi.fn(),
  moveProjectAfter: vi.fn(),
  openProject: vi.fn(),
  readPreferences: vi.fn(),
  removeProject: vi.fn(),
  reportVisibleUi: vi.fn(),
  starCount: vi.fn(),
  updateStatus: vi.fn(),
  writePreferences: vi.fn(),
}));

afterEach(async () => {
  // A `⌘n` chord focuses the board a frame later when focus was lost. Drained
  // here, while its own test is still mounted, so it cannot land in the next
  // test's window and take focus from whatever that test is asserting about.
  await new Promise((settle) => requestAnimationFrame(settle));
  cleanup();
  vi.clearAllMocks();
});

const registry: ProjectReference[] = ["Alpha", "Bravo", "Charlie"].map(
  (name, index) => ({
    id: `project-${index + 1}`,
    name,
    rootPath: `/tmp/${name}`,
    key: name.slice(0, 2).toUpperCase(),
    theme: ["clay", "plum", "moss"][index],
    // Starred is ignored by the rail: one flat list in the stored order.
    starred: index === 2,
    reachable: true,
    order: index,
    labels: {},
    properties: NO_PROPERTIES,
  }),
);

beforeEach(() => {
  resetMutations();
  resetDevicePreferences();
  vi.mocked(api.readPreferences).mockResolvedValue({});
  vi.mocked(api.writePreferences).mockResolvedValue(undefined);
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  });
  vi.mocked(api.listenForProjectEvents).mockResolvedValue(() => {});
  vi.mocked(api.homeDir).mockResolvedValue("/home/user");
  vi.mocked(api.commandLineStatus).mockResolvedValue({
    state: "unavailable",
    sourcePath: null,
    linkPath: "/usr/local/bin/longclaw",
    currentTarget: null,
    manualCommand: null,
  });
  vi.mocked(api.updateStatus).mockRejectedValue(new Error("not served"));
  vi.mocked(api.starCount).mockRejectedValue(new Error("not served"));
  vi.mocked(api.folderHoldsProject).mockResolvedValue(false);
  vi.mocked(api.listProjects).mockResolvedValue(registry);
  vi.mocked(api.openProject).mockImplementation(async (projectId: string) => ({
    project: registry.find((candidate) => candidate.id === projectId)!,
    tickets: [],
    generation: 1,
    rebuiltInMs: 1,
    sequence: 1,
  }));
});

/** One project whose snapshot holds LC-1, for the tests that open a panel. */
function withTicketLC1() {
  const row: TicketRow = {
    state: "indexed",
    key: "LC-1",
    id: "id-LC-1",
    title: "Keep me",
    status: "todo",
    priority: "none",
    labels: [],
    createdAt: "2026-07-30T09:00:00Z",
    updatedAt: "2026-07-30T09:00:00Z",
    checkedCount: 0,
    checklistCount: 0,
    commentCount: 0,
    attachmentCount: 0,
    contentHash: "hash-LC-1",
    relativePath: ".longclaw/tickets/LC-1/ticket.md",
  };
  vi.mocked(api.openProject).mockImplementation(async (projectId: string) => ({
    project: registry.find((candidate) => candidate.id === projectId)!,
    tickets:
      projectId === "project-1"
        ? [row, { ...row, key: "LC-2", id: "id-LC-2", title: "Also here" }]
        : [],
    generation: 1,
    rebuiltInMs: 1,
    sequence: 1,
  }));
  return row;
}

/** For a test that breaks a pane: React's report is kept off the console, and
 *  the pane is mended afterwards, even when the test fails. */
function breaksPanes() {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => {
    quiet.mockRestore();
    pane.broken.clear();
  });
}

async function openApp() {
  render(<App />);
  await screen.findByRole("button", { name: "Board", pressed: true });
  vi.mocked(api.openProject).mockClear();
  return screen.getByRole("navigation", { name: "Projects" });
}

describe("the project rail in the app (LC-291a 1.1)", () => {
  it("replaces the Starred and Local sections and their menus", async () => {
    const rail = await openApp();
    expect(rail.classList.contains("project-rail")).toBe(true);
    // One Projects landmark: the rail is the list, not a second one.
    expect(
      screen.getAllByRole("navigation", { name: "Projects" }),
    ).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: "Starred" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Local" })).toBeNull();
    expect(screen.queryByRole("button", { name: /menu$/ })).toBeNull();
    expect(
      within(rail)
        .getAllByRole("button")
        .filter((tile) => !tile.classList.contains("rail-add"))
        .map((tile) => tile.getAttribute("aria-label")),
    ).toEqual(["Alpha, ⌘1", "Bravo, ⌘2", "Charlie, ⌘3"]);
    expect(document.querySelector(".app-shell.has-rail")).toBeTruthy();
  });

  it("opens a project from its tile and marks it current", async () => {
    const rail = await openApp();
    fireEvent.click(within(rail).getByRole("button", { name: "Bravo, ⌘2" }));
    expect(api.openProject).toHaveBeenCalledWith("project-2");
    await waitFor(() =>
      expect(
        within(rail)
          .getByRole("button", { name: "Bravo, ⌘2" })
          .getAttribute("aria-current"),
      ).toBe("true"),
    );
  });

  it("moves a tile with ⌥↓, and ⌘n follows it", async () => {
    const rail = await openApp();
    vi.mocked(api.moveProjectAfter).mockResolvedValue(
      ["project-2", "project-1", "project-3"].map((id, index) => ({
        ...registry.find((project) => project.id === id)!,
        order: index,
      })),
    );
    fireEvent.keyDown(within(rail).getByRole("button", { name: "Alpha, ⌘1" }), {
      key: "ArrowDown",
      altKey: true,
    });
    await waitFor(() =>
      expect(api.moveProjectAfter).toHaveBeenCalledWith(
        "project-1",
        "project-2",
      ),
    );
    expect(
      within(rail)
        .getAllByRole("button")
        .filter((tile) => !tile.classList.contains("rail-add"))
        .map((tile) => tile.getAttribute("aria-label")),
    ).toEqual(["Bravo, ⌘1", "Alpha, ⌘2", "Charlie, ⌘3"]);
    fireEvent.keyDown(document, { key: "2", metaKey: true });
    expect(api.openProject).toHaveBeenCalledWith("project-1");
  });
});

describe("the project column in the app (LC-291a 1.3)", () => {
  it("follows the identity header with Board and Terminals, named for the project", async () => {
    await openApp();
    const column = await screen.findByRole("navigation", { name: "Alpha" });
    expect(column.closest(".side-panel")).toBeTruthy();
    const board = within(column).getByRole("button", { name: "Board" });
    expect(board.getAttribute("aria-current")).toBe("page");
    within(column).getByRole("heading", { name: "Terminals" });
    // The window's order: the rail, then the identity header's gear, then the
    // column's Board row.
    const gear = screen.getByRole("button", { name: "Project settings" });
    const rail = screen.getByRole("navigation", { name: "Projects" });
    expect(
      rail.compareDocumentPosition(gear) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      gear.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("is renamed for the project the rail opens", async () => {
    const rail = await openApp();
    fireEvent.click(within(rail).getByRole("button", { name: "Bravo, ⌘2" }));
    const column = await screen.findByRole("navigation", { name: "Bravo" });
    within(column).getByRole("button", { name: "Board" });
    expect(screen.queryByRole("navigation", { name: "Alpha" })).toBeNull();
  });
});

describe("the rail's + tile in the app (LC-291a 1.2)", () => {
  function addTile() {
    return screen.getByRole("button", { name: "Add a project" });
  }

  it("replaces the side panel's footer pair", async () => {
    await openApp();
    expect(document.querySelector(".side-panel-footer")).toBeNull();
    expect(screen.queryByRole("button", { name: "Create project" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Open folder" })).toBeNull();
  });

  it("opens the create form in the options column, and Cancel puts focus back on the +", async () => {
    await openApp();
    fireEvent.click(addTile());
    fireEvent.click(screen.getByRole("menuitem", { name: "Create Project" }));
    const region = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(
        ".side-panel .create-region",
      );
      expect(found).toBeTruthy();
      return found!;
    });
    // Quick create does not take the caret (`CreateProjectForm.tsx`, it would
    // steal it from the board), so the menu hands focus back to the +.
    expect(document.activeElement).toBe(addTile());
    const cancel = within(region).getByRole("button", { name: "Cancel" });
    cancel.focus();
    fireEvent.click(cancel);
    expect(document.querySelector(".create-region")).toBeNull();
    expect(document.activeElement).toBe(addTile());
    // …and the + owns the rail's stop, so Shift+Tab leaves the rail rather
    // than landing on the active tile.
    expect(addTile().tabIndex).toBe(0);
  });

  it("runs the folder picker from Open Folder, and a plain folder lands in the form", async () => {
    await openApp();
    vi.mocked(api.chooseOpenFolder).mockResolvedValue("/tmp/Delta");
    fireEvent.click(addTile());
    fireEvent.click(screen.getByRole("menuitem", { name: "Open Folder" }));
    expect(api.chooseOpenFolder).toHaveBeenCalledTimes(1);
    const region = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(
        ".side-panel .create-region",
      );
      expect(found).toBeTruthy();
      return found!;
    });
    expect(
      within(region).getByRole("button", { name: "Create project" }),
    ).toBeTruthy();
  });

  it("offers no star in the palette", async () => {
    await openApp();
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    await screen.findByRole("dialog", { name: "Command palette" });
    expect(screen.queryByRole("option", { name: /star project/i })).toBeNull();
  });
});

describe("opening a terminal (LC-291a 3.2)", () => {
  it("explains why ⌘T cannot start a shell in a missing folder", async () => {
    vi.mocked(api.listProjects).mockResolvedValue([
      { ...registry[0], reachable: false },
    ]);
    render(<App />);
    await screen.findByText("Folder not found");
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    expect(api.createTerminal).not.toHaveBeenCalled();
    expect(
      screen.getByText("Locate the project's folder to open a terminal"),
    ).toBeTruthy();
  });

  it.each(["⌘T", "New terminal", "New Terminal", "palette"])(
    "starts a shell for the selected project from %s",
    async (action) => {
      vi.mocked(api.createTerminal).mockRejectedValue(
        new Error("Shell unavailable"),
      );
      const rail = await openApp();
      fireEvent.click(within(rail).getByRole("button", { name: "Bravo, ⌘2" }));
      const column = await screen.findByRole("navigation", { name: "Bravo" });
      if (action === "⌘T")
        fireEvent.keyDown(document, { key: "t", metaKey: true });
      else if (action === "palette") {
        fireEvent.keyDown(document, { key: "k", metaKey: true });
        fireEvent.click(
          await screen.findByRole("option", { name: /New Terminal/ }),
        );
      } else
        fireEvent.click(within(column).getByRole("button", { name: action }));
      // No row names an id yet, so the floor is 0 (5.1). Asked once the
      // store has been read (9.2), which is a tick after the press.
      await waitFor(() =>
        expect(api.createTerminal).toHaveBeenCalledExactlyOnceWith(
          "project-2",
          { cols: 80, rows: 24 },
          undefined,
          0,
        ),
      );
      expect(await screen.findByRole("alert")).toBeTruthy();
      expect(
        screen.queryByRole("dialog", { name: "Command palette" }),
      ).toBeNull();
      expect(within(column).getByText("No terminals yet.")).toBeTruthy();
    },
  );
});

describe("reopening where it was left (LC-291a 4.1)", () => {
  const live = (id: string): api.TerminalSummary => ({
    id,
    exited: false,
    title: null,
    cwd: "/tmp/Alpha",
    command: "zsh",
    running: false,
    exitCode: null,
    agent: null,
  });
  const leaf = (id: string) => ({ kind: "pane" as const, id });
  /** Alpha left on its "dev server" tab, with a ticket's terminal and one
   *  the host has since lost. */
  const stored: TerminalStoreDocument = {
    version: 1,
    projects: {
      "project-1": {
        selected: "t1",
        terminals: [
          {
            id: "t2",
            name: null,
            ticket: "LC-1",
            ticketName: "LC-1 · Keep me",
            dead: false,
            layout: leaf("t2"),
          },
          {
            id: "t9",
            name: "lost",
            ticket: null,
            ticketName: null,
            dead: false,
            layout: leaf("t9"),
          },
          {
            id: "t1",
            name: "dev server",
            ticket: null,
            ticketName: null,
            dead: false,
            layout: leaf("t1"),
          },
        ],
      },
    },
  };

  beforeEach(() => {
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {},
    });
  });

  /** Not `openApp`: Alpha may reopen on a terminal, not on Board. */
  async function openAlpha() {
    render(<App />);
    const rail = await screen.findByRole("navigation", { name: "Projects" });
    fireEvent.click(
      await within(rail).findByRole("button", { name: "Alpha, ⌘1" }),
    );
    return screen.findByRole("navigation", { name: "Alpha" });
  }

  const rows = (column: HTMLElement) =>
    [...column.querySelectorAll<HTMLElement>(".terminal-row")].map(
      (row) => row.dataset.terminalId,
    );

  it("reattaches what the host still holds, in its order, names and tab", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored);
    vi.mocked(api.listTerminals).mockResolvedValue([live("t1"), live("t2")]);
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t10", pid: 10 });
    const column = await openAlpha();
    await waitFor(() => expect(rows(column)).toEqual(["t2", "t10", "t1"]));
    expect(
      within(column).getByRole("button", { name: "dev server" }),
    ).toBeTruthy();
    expect(
      within(column).getByRole("button", { name: "LC-1 · Keep me" }),
    ).toBeTruthy();
    // The tab it was left on, its pane mounted active, which is what makes
    // the real pane focus itself on open (`active`); the
    // other restored pane is mounted, not active.
    expect(
      (await screen.findByRole("group", { name: "dev server" })).dataset.active,
    ).toBe("true");
    expect(
      screen.getByRole("group", { name: "LC-1 · Keep me", hidden: true })
        .dataset.active,
    ).toBe("false");
    expect(
      within(column)
        .getByRole("button", { name: "Board" })
        .getAttribute("aria-current"),
    ).toBeNull();
    // What the host lost is a fresh shell in its place (4.2), on disk too.
    await waitFor(() =>
      expect(api.writeTerminalStore).toHaveBeenLastCalledWith({
        version: 1,
        projects: {
          "project-1": {
            selected: "t1",
            terminals: [
              stored.projects["project-1"].terminals[0],
              {
                ...stored.projects["project-1"].terminals[1],
                id: "t10",
                layout: leaf("t10"),
              },
              stored.projects["project-1"].terminals[2],
            ],
          },
        },
      }),
    );
  });

  it("keeps a terminal that cannot be drawn to its own pane, and tries again (LC-300i)", async () => {
    breaksPanes();
    pane.broken.add("dev server");
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored);
    vi.mocked(api.listTerminals).mockResolvedValue([live("t1"), live("t2")]);
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t10", pid: 10 });
    const column = await openAlpha();
    const alert = await screen.findByText(/^This terminal couldn't be shown/);
    expect(alert.textContent).toContain("Its shell is still running.");
    // The rest of the window is there and works, the other terminal with it.
    expect(screen.getByRole("navigation", { name: "Projects" })).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "LC-1 · Keep me", hidden: true }),
    ).toBeTruthy();
    fireEvent.click(within(column).getByRole("button", { name: "Board" }));
    await waitFor(() =>
      expect(
        within(column)
          .getByRole("button", { name: "Board" })
          .getAttribute("aria-current"),
      ).toBe("page"),
    );
    fireEvent.click(within(column).getByRole("button", { name: "dev server" }));

    const mounts = pane.mounts.get("LC-1 · Keep me");
    pane.broken.clear();
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(
      await screen.findByRole("group", { name: "dev server" }),
    ).toBeTruthy();
    expect(screen.queryByText(/couldn't be shown/)).toBeNull();
    // Trying one again leaves the others as they are.
    fireEvent.click(within(column).getByRole("button", { name: "Board" }));
    expect(pane.mounts.get("LC-1 · Keep me")).toBe(mounts);
  });

  it("keeps the board and the sidebar when the terminal's code cannot load (LC-300i)", async () => {
    breaksPanes();
    withTicketLC1();
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored);
    vi.mocked(api.listTerminals).mockResolvedValue([live("t1"), live("t2")]);
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t10", pid: 10 });
    // Not unmocked: the tests after this one need the stand-in, not xterm.
    const standIn = await import("./TerminalPane");
    onTestFinished(() => void vi.doMock("./TerminalPane", () => standIn));
    vi.resetModules();
    vi.doMock("./TerminalPane", () => {
      throw new Error("Attempted to assign to readonly property.");
    });
    const { App: Fresh } = await import("./App");
    render(<Fresh />);
    const rail = await screen.findByRole("navigation", { name: "Projects" });
    fireEvent.click(
      await within(rail).findByRole("button", { name: "Alpha, ⌘1" }),
    );
    const column = await screen.findByRole("navigation", { name: "Alpha" });
    expect(
      await screen.findByRole("button", { name: "Try Again" }),
    ).toBeTruthy();
    fireEvent.click(within(column).getByRole("button", { name: "Board" }));
    fireEvent.click(await screen.findByText("Also here"));
    expect(
      await screen.findByRole("complementary", { name: /LC-2/ }),
    ).toBeTruthy();
  });

  const RENEWED =
    "The shell here stopped while LongClaw was closed, so this is a new one.";
  const STOPPED = "This terminal's shell stopped unexpectedly.";

  it("brings a shell the host lost back fresh in its place, says so, and the note goes when dismissed (4.2)", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {
        "project-1": {
          selected: "t9",
          terminals: [stored.projects["project-1"].terminals[1]],
        },
      },
    });
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t10", pid: 10 });
    const column = await openAlpha();
    await waitFor(() => expect(rows(column)).toEqual(["t10"]));
    // Numbered above the stale t9 it replaces (5.1): a host that adopted
    // nothing counts from t1 again.
    expect(api.createTerminal).toHaveBeenCalledWith(
      "project-1",
      { cols: 80, rows: 24 },
      undefined,
      9,
      // In t9's place, resuming its agent if the host can (6.3).
      { replaces: "t9", resume: true },
    );
    // Its name, and the tab it was on, open on the new shell.
    expect(
      within(column)
        .getByRole("button", { name: "lost" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(await screen.findByText(RENEWED)).toBeTruthy();
    // The old shell is the host's no longer: nothing is asked to close it.
    expect(api.closeTerminal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(RENEWED)).toBeNull();
  });

  it("brings a ticket's terminal back with its key (4.2)", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored);
    vi.mocked(api.listTerminals).mockResolvedValue([live("t1"), live("t9")]);
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t10", pid: 10 });
    const column = await openAlpha();
    await waitFor(() => expect(rows(column)).toEqual(["t10", "t9", "t1"]));
    expect(api.createTerminal).toHaveBeenCalledWith(
      "project-1",
      { cols: 80, rows: 24 },
      "LC-1",
      9,
      { replaces: "t2", resume: true },
    );
  });

  it("leaves a lost shell dead where its project's folder is missing, and closes it with nothing to stop (4.2, 6.3)", async () => {
    vi.mocked(api.listProjects).mockResolvedValue(
      registry.map((one) =>
        one.id === "project-2" ? { ...one, reachable: false } : one,
      ),
    );
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {
        "project-1": {
          selected: "t9",
          terminals: [
            { ...stored.projects["project-1"].terminals[1], dead: true },
          ],
        },
        "project-2": {
          selected: null,
          terminals: [
            {
              ...stored.projects["project-1"].terminals[2],
              id: "b1",
              layout: leaf("b1"),
            },
          ],
        },
      },
    });
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    const column = await openAlpha();
    expect(
      await screen.findByText(
        "This shell has ended, and its project's folder can't be found.",
      ),
    ).toBeTruthy();
    // Bravo's is dead too, on disk, and neither is started again.
    await waitFor(() =>
      expect(api.writeTerminalStore).toHaveBeenLastCalledWith(
        expect.objectContaining({
          projects: expect.objectContaining({
            "project-2": {
              selected: null,
              terminals: [expect.objectContaining({ id: "b1", dead: true })],
            },
          }),
        }),
      ),
    );
    expect(api.createTerminal).not.toHaveBeenCalled();
    // No pane attaches to a shell the host does not hold.
    expect(
      screen.getByRole("group", { name: "lost", hidden: true }).dataset
        .hostless,
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Close Terminal" }));
    await waitFor(() => expect(rows(column)).toEqual([]));
    // Nothing to stop, only its agent record for the host to forget (6.3).
    expect(api.closeTerminal).toHaveBeenCalledExactlyOnceWith("t9");
  });

  /** Alpha reattached on "dev server" alone, its pane mounted. */
  async function reattachedOne() {
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {
        "project-1": {
          selected: "t1",
          terminals: [stored.projects["project-1"].terminals[2]],
        },
      },
    });
    vi.mocked(api.listTerminals).mockResolvedValue([live("t1")]);
    pane.mounts.clear();
    pane.attaching.clear();
    const column = await openAlpha();
    await screen.findByRole("group", { name: "dev server" });
    return column;
  }

  it("says a shell stopped when the host goes without it, and offers a new one and the log (4.2)", async () => {
    const column = await reattachedOne();
    // The host crashed: launchd's new one holds nothing.
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    act(() => pane.lost.get("dev server")?.());
    expect(await screen.findByText(STOPPED)).toBeTruthy();
    // The screen it last showed stays.
    expect(screen.getByRole("group", { name: "dev server" })).toBeTruthy();
    expect(
      within(column).getByRole("button", {
        name: "dev server, The shell stopped unexpectedly",
      }).textContent,
    ).toContain("stopped");
    // The host holds no live record of an agent here: nothing to resume.
    expect(screen.queryByRole("button", { name: /^Resume / })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show Log" }));
    expect(api.showTerminalLog).toHaveBeenCalledTimes(1);
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t2", pid: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Restart Shell" }));
    await waitFor(() => expect(rows(column)).toEqual(["t2"]));
    expect(screen.queryByText(STOPPED)).toBeNull();
    expect(
      within(column)
        .getByRole("button", { name: "dev server" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(api.closeTerminal).not.toHaveBeenCalled();
  });

  it("restarts a stopped shell on Return, and not while the host is still being asked (4.2)", async () => {
    const column = await reattachedOne();
    let answer: (list: api.TerminalSummary[]) => void = () => {};
    vi.mocked(api.listTerminals).mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t2", pid: 2 });
    act(() => pane.lost.get("dev server")?.());
    await screen.findByText("Reconnecting to your terminals…");
    // A handover may yet answer that the host holds it.
    act(() => pane.restart.get("dev server")?.());
    await new Promise((settle) => setTimeout(settle, 50));
    expect(api.createTerminal).not.toHaveBeenCalled();
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    act(() => answer([]));
    await screen.findByText(STOPPED);
    act(() => pane.restart.get("dev server")?.());
    await waitFor(() => expect(rows(column)).toEqual(["t2"]));
  });

  it("resumes the agent of a shell the host lost while the app was closed, and the note names it (6.3)", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {
        "project-1": {
          selected: "t9",
          terminals: [stored.projects["project-1"].terminals[1]],
        },
      },
    });
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.createTerminal).mockResolvedValue({
      id: "t10",
      pid: 10,
      resumed: "claude",
    });
    const column = await openAlpha();
    await waitFor(() => expect(rows(column)).toEqual(["t10"]));
    const RESUMED =
      "The shell here stopped while LongClaw was closed, so Claude Code was resumed in a new one.";
    expect(await screen.findByText(RESUMED)).toBeTruthy();
    expect(screen.queryByText(RENEWED)).toBeNull();
    // Automatic: no question asked, nothing offered.
    expect(screen.queryByRole("button", { name: /^Resume / })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(RESUMED)).toBeNull();
  });

  it("offers to resume the agent of a shell that went with a crashed host, and resumes it in its place (6.3)", async () => {
    const column = await reattachedOne();
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.resumableTerminals).mockResolvedValue([
      { id: "t1", agent: "codex" },
      // Another terminal's: not this banner's to offer.
      { id: "t7", agent: "claude" },
    ]);
    act(() => pane.lost.get("dev server")?.());
    expect(await screen.findByText(STOPPED)).toBeTruthy();
    const resume = await screen.findByRole("button", { name: "Resume Codex" });
    // Offered, never automatic, and first, as the primary action.
    expect(api.createTerminal).not.toHaveBeenCalled();
    expect(resume.className).toContain("primary");
    expect(
      screen.getByRole("button", { name: "Restart Shell" }).className,
    ).toContain("secondary");
    expect(
      screen.queryByRole("button", { name: "Resume Claude Code" }),
    ).toBeNull();
    vi.mocked(api.createTerminal).mockResolvedValue({
      id: "t2",
      pid: 2,
      resumed: "codex",
    });
    fireEvent.click(resume);
    await waitFor(() => expect(rows(column)).toEqual(["t2"]));
    expect(api.createTerminal).toHaveBeenCalledWith(
      "project-1",
      { cols: 80, rows: 24 },
      undefined,
      1,
      { replaces: "t1", resume: true },
    );
    expect(screen.queryByText(STOPPED)).toBeNull();
    expect(screen.queryByRole("button", { name: "Resume Codex" })).toBeNull();
    // Chosen, so no note follows it.
    expect(screen.queryByText(/was resumed/)).toBeNull();
    expect(screen.queryByText(/couldn't be resumed/)).toBeNull();
    expect(
      within(column)
        .getByRole("button", { name: "dev server" })
        .getAttribute("aria-current"),
    ).toBe("page");
  });

  it("says so when Resume {agent} could only start a plain shell (10.11)", async () => {
    const column = await reattachedOne();
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.resumableTerminals).mockResolvedValue([
      { id: "t1", agent: "codex" },
    ]);
    act(() => pane.lost.get("dev server")?.());
    const resume = await screen.findByRole("button", { name: "Resume Codex" });
    // The record stopped being live between the banner and the press.
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t2", pid: 2 });
    fireEvent.click(resume);
    await waitFor(() => expect(rows(column)).toEqual(["t2"]));
    expect(
      await screen.findByText(
        "Codex couldn't be resumed, so this terminal has a new shell instead.",
      ),
    ).toBeTruthy();
  });

  it("lands focus on the terminal list after Restart Terminals, not the body (12.3)", async () => {
    const handoverFailed = (
      ipcContractJson as unknown as {
        terminalErrors: { handoverFailed: AppError };
      }
    ).terminalErrors.handoverFailed;
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {
        "project-1": {
          selected: "t1",
          terminals: [stored.projects["project-1"].terminals[2]],
        },
      },
    });
    vi.mocked(api.listTerminals).mockRejectedValue(handoverFailed);
    const column = await openAlpha();
    const notice = await screen.findByRole("button", {
      name: "Restart Terminals",
    });
    notice.focus();
    fireEvent.click(notice);
    const dialog = await screen.findByRole("dialog");
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t2", pid: 2 });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Restart Terminals" }),
    );
    await waitFor(() => expect(rows(column)).toEqual(["t2"]));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(column).getByRole("button", { name: "dev server" }),
      ),
    );
  });

  /** Alpha's column over a failed handover, its _Restart Terminals_
   *  warning open, with `extra` stored beside `dev server`. */
  async function restartWarning(extra: TerminalStoreDocument["projects"] = {}) {
    const handoverFailed = (
      ipcContractJson as unknown as {
        terminalErrors: { handoverFailed: AppError };
      }
    ).terminalErrors.handoverFailed;
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {
        "project-1": {
          selected: "t1",
          terminals: [stored.projects["project-1"].terminals[2]],
        },
        ...extra,
      },
    });
    vi.mocked(api.listTerminals).mockRejectedValue(handoverFailed);
    const column = await openAlpha();
    const notice = await screen.findByRole("button", {
      name: "Restart Terminals",
    });
    notice.focus();
    fireEvent.click(notice);
    const dialog = await screen.findByRole("dialog");
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    return { column, dialog };
  }

  it("lands focus after Restart Terminals though a terminal waits on a project no longer open (14.1)", async () => {
    const { column, dialog } = await restartWarning({
      "project-gone": {
        selected: "t5",
        terminals: [
          {
            id: "t5",
            name: "elsewhere",
            ticket: null,
            ticketName: null,
            dead: false,
            layout: leaf("t5"),
          },
        ],
      },
    });
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t6", pid: 6 });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Restart Terminals" }),
    );
    await waitFor(() => expect(rows(column)).toEqual(["t6"]));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(column).getByRole("button", { name: "dev server" }),
      ),
    );
  });

  it("lands nothing after Restart Terminals once the person has moved focus (14.1)", async () => {
    const { column, dialog } = await restartWarning();
    let started!: (created: { id: string; pid: number }) => void;
    vi.mocked(api.createTerminal).mockReturnValue(
      new Promise((resolve) => {
        started = resolve;
      }),
    );
    // The person goes somewhere, then leaves focus on nothing, the moment
    // the warning leaves the page: before React has run the effects of the
    // render that took it away, which is where CI's slower runner put it.
    const board = within(column).getByRole("button", { name: "Board" });
    const closed = new Promise<void>((resolve) => {
      const watching = new MutationObserver(() => {
        if (document.body.contains(dialog)) return;
        watching.disconnect();
        board.focus();
        board.blur();
        resolve();
      });
      watching.observe(document.body, { childList: true, subtree: true });
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Restart Terminals" }),
    );
    await closed;
    expect(document.activeElement).toBe(document.body);
    await act(async () => started({ id: "t2", pid: 2 }));
    await waitFor(() => expect(rows(column)).toEqual(["t2"]));
    expect(document.activeElement).toBe(document.body);
  });

  it("still lands focus after Restart Terminals when the person tabs to the warning's Cancel before the answer (17.4)", async () => {
    const { column, dialog } = await restartWarning();
    let restarted!: () => void;
    vi.mocked(api.restartTerminalHost).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        restarted = resolve;
      }),
    );
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t2", pid: 2 });
    // Tabbed to the confirm and pressed it, as from the keyboard.
    const confirm = within(dialog).getByRole("button", {
      name: "Restart Terminals",
    });
    act(() => confirm.focus());
    fireEvent.click(confirm);
    // The warning is still up, waiting on the old host to go: a move
    // inside it is the warning's own, not the person leaving.
    act(() => within(dialog).getByRole("button", { name: "Cancel" }).focus());
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Cancel" }),
    );
    await act(async () => restarted());
    await waitFor(() => expect(rows(column)).toEqual(["t2"]));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(column).getByRole("button", { name: "dev server" }),
      ),
    );
  });

  it("lands nothing after Restart Terminals once the person has moved focus into another dialog (17.4)", async () => {
    const { column, dialog } = await restartWarning();
    let restarted!: () => void;
    vi.mocked(api.restartTerminalHost).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        restarted = resolve;
      }),
    );
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t2", pid: 2 });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Restart Terminals" }),
    );
    // Another dialog than the warning: the person went there, and left
    // focus on nothing.
    const other = document.createElement("div");
    other.setAttribute("role", "dialog");
    const button = document.createElement("button");
    button.tabIndex = 0;
    other.append(button);
    document.body.append(other);
    act(() => {
      button.focus();
      button.blur();
    });
    other.remove();
    await act(async () => restarted());
    await waitFor(() => expect(rows(column)).toEqual(["t2"]));
    expect(document.activeElement).toBe(document.body);
  });

  it("restarts a plain shell in a stopped one's place when Restart Shell is chosen over the resume (6.3)", async () => {
    const column = await reattachedOne();
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.resumableTerminals).mockResolvedValue([
      { id: "t1", agent: "gemini" },
    ]);
    act(() => pane.lost.get("dev server")?.());
    await screen.findByRole("button", { name: "Resume Gemini CLI" });
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t2", pid: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Restart Shell" }));
    await waitFor(() => expect(rows(column)).toEqual(["t2"]));
    // The host forgets the record rather than resuming it.
    expect(api.createTerminal).toHaveBeenCalledWith(
      "project-1",
      { cols: 80, rows: 24 },
      undefined,
      1,
      { replaces: "t1", resume: false },
    );
  });

  it("offers no log for a lost shell that could not be started again (4.2)", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {
        "project-1": {
          selected: "t9",
          terminals: [stored.projects["project-1"].terminals[1]],
        },
      },
    });
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.createTerminal).mockRejectedValue({
      code: "io",
      message: "The terminal host could not be started: denied",
      recoverable: true,
    });
    await openAlpha();
    expect(await screen.findByText(STOPPED)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restart Shell" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show Log" })).toBeNull();
  });

  it("stops every terminal the host went without, another project's too, and closes it with nothing to stop (4.2, 6.3)", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {
        "project-1": {
          selected: "t1",
          terminals: [stored.projects["project-1"].terminals[2]],
        },
        "project-2": {
          selected: "b1",
          terminals: [
            {
              ...stored.projects["project-1"].terminals[2],
              id: "b1",
              name: "bravo shell",
              layout: leaf("b1"),
            },
          ],
        },
      },
    });
    vi.mocked(api.listTerminals).mockResolvedValue([live("t1"), live("b1")]);
    await openAlpha();
    await screen.findByRole("group", { name: "dev server" });
    // The host crashed: only Alpha's pane is mounted to see it go.
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    act(() => pane.lost.get("dev server")?.());
    expect(await screen.findByText(STOPPED)).toBeTruthy();
    const rail = screen.getByRole("navigation", { name: "Projects" });
    fireEvent.click(within(rail).getByRole("button", { name: "Bravo, ⌘2" }));
    const bravo = await screen.findByRole("navigation", { name: "Bravo" });
    expect(
      await within(bravo).findByRole("button", {
        name: "bravo shell, The shell stopped unexpectedly",
      }),
    ).toBeTruthy();
    // Its banner, and no pane attaching to a shell the host does not hold.
    expect(await screen.findByText(STOPPED)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show Log" })).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "bravo shell" }).dataset.hostless,
    ).toBe("true");
    expect(pane.attaching.get("bravo shell") ?? 0).toBe(0);
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(rows(bravo)).toEqual([]));
    // Nothing to stop, only its agent record for the host to forget (6.3).
    expect(api.closeTerminal).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("never attaches a stopped shell's pane again after its project is left and reopened (4.2)", async () => {
    await reattachedOne();
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    act(() => pane.lost.get("dev server")?.());
    await screen.findByText(STOPPED);
    // Kept mounted, the pane keeps its screen.
    expect(pane.mounts.get("dev server")).toBe(1);
    const rail = screen.getByRole("navigation", { name: "Projects" });
    fireEvent.click(within(rail).getByRole("button", { name: "Bravo, ⌘2" }));
    await screen.findByRole("navigation", { name: "Bravo" });
    fireEvent.click(within(rail).getByRole("button", { name: "Alpha, ⌘1" }));
    await screen.findByRole("navigation", { name: "Alpha" });
    expect(await screen.findByText(STOPPED)).toBeTruthy();
    // Mounted again, host-less: it attaches nothing, so nothing is refused.
    await waitFor(() => expect(pane.mounts.get("dev server")).toBe(2));
    expect(pane.attaching.get("dev server")).toBe(1);
    expect(
      screen.getByRole("group", { name: "dev server" }).dataset.hostless,
    ).toBe("true");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Show Log" })).toBeTruthy();
  });

  it("closes a stopped shell without asking the host what runs (4.2, 6.3)", async () => {
    const column = await reattachedOne();
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    act(() => pane.lost.get("dev server")?.());
    await screen.findByText(STOPPED);
    vi.mocked(api.listTerminals).mockClear();
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(rows(column)).toEqual([]));
    // Nothing runs to ask about; the host only forgets its record (6.3).
    expect(api.closeTerminal).toHaveBeenCalledExactlyOnceWith("t1");
    expect(api.listTerminals).not.toHaveBeenCalled();
  });

  it("attaches again when the host that went handed the shell over (4.2)", async () => {
    await reattachedOne();
    expect(pane.mounts.get("dev server")).toBe(1);
    act(() => pane.lost.get("dev server")?.());
    await waitFor(() => expect(pane.mounts.get("dev server")).toBe(2));
    expect(screen.queryByText(STOPPED)).toBeNull();
    expect(screen.queryByText("Reconnecting to your terminals…")).toBeNull();
  });

  it("says it is reconnecting while the host that went cannot be reached, and decides only once it answers (4.2)", async () => {
    await reattachedOne();
    const waiting: ((list: api.TerminalSummary[]) => void)[] = [];
    vi.mocked(api.listTerminals)
      .mockRejectedValueOnce({
        code: "io",
        message: "Reconnecting to the terminal host. Try again in a moment.",
        recoverable: true,
        context: { host: "unreachable" },
      })
      .mockImplementation(
        () => new Promise((resolve) => waiting.push(resolve)),
      );
    act(() => pane.lost.get("dev server")?.());
    expect(
      await screen.findByText("Reconnecting to your terminals…"),
    ).toBeTruthy();
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0), {
      timeout: 2500,
    });
    expect(screen.queryByText(STOPPED)).toBeNull();
    // The sidebar's names ask too, so every question is answered until the
    // one asked after the failure has been.
    await waitFor(
      () => {
        act(() => waiting.splice(0).forEach((resolve) => resolve([])));
        expect(screen.getByText(STOPPED)).toBeTruthy();
      },
      { timeout: 3000 },
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says it is reconnecting until the host answers, and draws no pane", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored);
    // The sidebar's names ask too, so every question waits for the answer.
    const waiting: ((list: api.TerminalSummary[]) => void)[] = [];
    const answer = (list: api.TerminalSummary[]) =>
      waiting.splice(0).forEach((resolve) => resolve(list));
    vi.mocked(api.listTerminals).mockImplementation(
      () => new Promise((resolve) => waiting.push(resolve)),
    );
    await openAlpha();
    // Over every stored terminal's pane, the open one's included.
    expect(
      await screen.findAllByText("Reconnecting to your terminals…"),
    ).toHaveLength(3);
    expect(screen.queryByRole("group", { name: "dev server" })).toBeNull();
    // Nothing is forgotten before the host has said what it holds.
    expect(api.writeTerminalStore).not.toHaveBeenCalledWith(
      expect.objectContaining({
        projects: expect.objectContaining({
          "project-1": expect.objectContaining({
            terminals: expect.not.arrayContaining([
              expect.objectContaining({ id: "t9" }),
            ]),
          }),
        }),
      }),
    );
    act(() => answer([live("t1"), live("t2")]));
    expect(
      await screen.findByRole("group", { name: "dev server" }),
    ).toBeTruthy();
    // t9, which the host lost, is settled once its new shell has started.
    await waitFor(() =>
      expect(screen.queryByText("Reconnecting to your terminals…")).toBeNull(),
    );
  });

  it("keeps asking while the host is reconnecting", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored);
    vi.mocked(api.listTerminals)
      .mockRejectedValueOnce({
        code: "io",
        message: "Reconnecting to the terminal host. Try again in a moment.",
        recoverable: true,
        context: { host: "unreachable" },
      })
      .mockResolvedValue([live("t1")]);
    await openAlpha();
    expect(
      await screen.findByRole(
        "group",
        { name: "dev server" },
        { timeout: 2500 },
      ),
    ).toBeTruthy();
  });

  it("gives up on a host that never answers, says why, and forgets nothing", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored);
    const cannotStart = {
      code: "io",
      message: "The terminal host could not be started: denied",
      recoverable: true,
    };
    vi.mocked(api.listTerminals).mockRejectedValue(cannotStart);
    await openAlpha();
    expect(
      await screen.findByRole("alert", {}, { timeout: 7000 }),
    ).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "could not be started",
    );
    // The panes attach and say what they meet; the rows all stay.
    expect(screen.queryByText("Reconnecting to your terminals…")).toBeNull();
    expect(screen.getByRole("group", { name: "dev server" })).toBeTruthy();
    expect(
      vi
        .mocked(api.writeTerminalStore)
        .mock.calls.every(
          ([document]) => document.projects["project-1"].terminals.length === 3,
        ),
    ).toBe(true);
  }, 10000);

  it("attaches a terminal started while the stored ones reconnect", async () => {
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored);
    vi.mocked(api.listTerminals).mockImplementation(
      () => new Promise(() => {}),
    );
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t5", pid: 5 });
    await openAlpha();
    await screen.findAllByText("Reconnecting to your terminals…");
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    expect(await screen.findByRole("group", { name: "Terminal" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "dev server" })).toBeNull();
  });

  it("says once when the layout cannot be kept", async () => {
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.writeTerminalStore).mockRejectedValue({
      code: "io",
      message: "Saving your terminals' layout failed",
      recoverable: true,
    });
    let created = 0;
    vi.mocked(api.createTerminal).mockImplementation(async () => ({
      id: `t${++created}`,
      pid: created,
    }));
    const column = await openAlpha();
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    await waitFor(() => expect(rows(column)).toEqual(["t1"]));
    expect(
      await screen.findByText("Saving your terminals' layout failed"),
    ).toBeTruthy();
    const writes = vi.mocked(api.writeTerminalStore).mock.calls.length;
    vi.mocked(api.writeTerminalStore).mockResolvedValue(undefined);
    fireEvent.click(within(column).getByRole("button", { name: "Board" }));
    await waitFor(() =>
      expect(
        vi.mocked(api.writeTerminalStore).mock.calls.length,
      ).toBeGreaterThan(writes),
    );
    expect(
      screen.getAllByText("Saving your terminals' layout failed"),
    ).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not wake the host when nothing was left open", async () => {
    await openAlpha();
    await waitFor(() => expect(api.readTerminalStore).toHaveBeenCalled());
    expect(api.listTerminals).not.toHaveBeenCalled();
  });

  it("keeps a rename, a new terminal and the tab it moves to", async () => {
    vi.mocked(api.listTerminals).mockResolvedValue([]);
    vi.mocked(api.createTerminal).mockResolvedValue({ id: "t5", pid: 5 });
    const column = await openAlpha();
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    await waitFor(() => expect(rows(column)).toEqual(["t5"]));
    await waitFor(() =>
      expect(api.writeTerminalStore).toHaveBeenLastCalledWith({
        version: 1,
        projects: {
          "project-1": {
            selected: "t5",
            terminals: [
              {
                id: "t5",
                name: null,
                ticket: null,
                ticketName: null,
                dead: false,
                layout: leaf("t5"),
              },
            ],
          },
        },
      }),
    );
    fireEvent.click(within(column).getByRole("button", { name: "Board" }));
    await waitFor(() =>
      expect(
        vi.mocked(api.writeTerminalStore).mock.lastCall?.[0].projects[
          "project-1"
        ].selected,
      ).toBeNull(),
    );
  });
});

describe("naming and arranging terminals (LC-291a 3.3)", () => {
  let summaries: api.TerminalSummary[];
  beforeEach(() => {
    let created = 0;
    summaries = [];
    vi.mocked(api.createTerminal).mockImplementation(async () => ({
      id: `t${++created}`,
      pid: created,
    }));
    vi.mocked(api.listTerminals).mockImplementation(async () => summaries);
  });

  async function openTerminals(count: number) {
    const rail = await openApp();
    fireEvent.click(within(rail).getByRole("button", { name: "Bravo, ⌘2" }));
    const column = await screen.findByRole("navigation", { name: "Bravo" });
    for (let made = 1; made <= count; made += 1) {
      fireEvent.keyDown(document, { key: "t", metaKey: true });
      await waitFor(() =>
        expect(column.querySelectorAll(".terminal-row")).toHaveLength(made),
      );
    }
    return column;
  }

  const names = (column: HTMLElement) =>
    [...column.querySelectorAll(".terminal-row")].map((row) => row.textContent);

  it("names a terminal for its command alone, and follows it", async () => {
    summaries = [
      {
        id: "t1",
        exited: false,
        title: null,
        cwd: "/tmp/Bravo",
        command: "zsh",
        running: false,
        exitCode: null,
        agent: null,
      },
    ];
    const column = await openTerminals(1);
    await waitFor(() => expect(names(column)).toEqual(["›_zsh"]));
    expect(screen.getByRole("group", { name: "zsh" })).toBeTruthy();

    summaries = [{ ...summaries[0], command: "npm run dev" }];
    await waitFor(() => expect(names(column)).toEqual(["›_npm run dev"]), {
      timeout: 2500,
    });
  });

  it("leads a terminal with the running agent's mark, from its foreground alone (19.1)", async () => {
    summaries = [
      {
        id: "t1",
        exited: false,
        title: null,
        cwd: "/tmp/Bravo",
        command: "zsh",
        running: false,
        exitCode: null,
        agent: null,
      },
    ];
    const column = await openTerminals(1);
    const rowGlyph = () => column.querySelector(".terminal-row .tab-glyph");
    const headerGlyph = () =>
      document.querySelector(".terminal-header .tab-glyph");
    await waitFor(() => expect(rowGlyph()?.textContent).toBe("›_"));

    // Codex runs under node, with no hook reporting.
    summaries = [
      {
        ...summaries[0],
        command: "node /Users/me/.nvm/versions/node/v22/bin/codex",
        running: true,
      },
    ];
    await waitFor(
      () => expect(rowGlyph()?.getAttribute("data-agent")).toBe("codex"),
      { timeout: 2500 },
    );
    expect(headerGlyph()?.getAttribute("data-agent")).toBe("codex");

    // Back at the prompt: the terminal glyph again.
    summaries = [{ ...summaries[0], command: "zsh", running: false }];
    await waitFor(() => expect(rowGlyph()?.textContent).toBe("›_"), {
      timeout: 2500,
    });
    expect(headerGlyph()?.textContent).toBe("›_");
  });

  it("keeps a name given it, whatever the shell does next", async () => {
    summaries = [
      {
        id: "t1",
        exited: false,
        title: null,
        cwd: "/tmp/Bravo",
        command: "zsh",
        running: false,
        exitCode: null,
        agent: null,
      },
    ];
    const column = await openTerminals(1);
    const row = await within(column).findByRole("button", {
      name: "zsh",
    });
    fireEvent.doubleClick(row);
    const field = within(column).getByRole("textbox", {
      name: "Terminal name",
    });
    fireEvent.change(field, { target: { value: "dev server" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(within(column).getByRole("button", { name: "dev server" })).toBe(
      document.activeElement,
    );
    expect(screen.getByRole("group", { name: "dev server" })).toBeTruthy();

    summaries = [{ ...summaries[0], title: "something else" }];
    await new Promise((later) => setTimeout(later, 1200));
    expect(names(column)).toEqual(["›_dev server"]);
  });

  it("puts new terminals at the bottom and moves one with ⌥↓", async () => {
    const column = await openTerminals(3);
    const ids = () =>
      [...column.querySelectorAll<HTMLElement>(".terminal-row")].map(
        (row) => row.dataset.terminalId,
      );
    expect(ids()).toEqual(["t1", "t2", "t3"]);
    const first = column.querySelector<HTMLElement>(
      '[data-terminal-id="t1"] button',
    )!;
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown", altKey: true });
    expect(ids()).toEqual(["t2", "t1", "t3"]);
    expect(document.activeElement).toBe(first);
  });

  it("offers Clear Terminal in the palette only while a terminal is open", async () => {
    const column = await openTerminals(1);
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    fireEvent.click(
      await screen.findByRole("option", { name: /Clear Terminal/ }),
    );
    expect(pane.clear).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("dialog", { name: "Command palette" }),
    ).toBeNull();

    fireEvent.click(within(column).getByRole("button", { name: "Board" }));
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    await screen.findByRole("dialog", { name: "Command palette" });
    expect(screen.queryByRole("option", { name: /Clear Terminal/ })).toBeNull();
  });
});

describe("tabs and the terminal header (LC-291a 3.4)", () => {
  beforeEach(() => {
    let created = 0;
    vi.mocked(api.createTerminal).mockImplementation(async () => ({
      id: `t${++created}`,
      pid: created,
    }));
    vi.mocked(api.listTerminals).mockResolvedValue([]);
  });

  async function openOne() {
    const rail = await openApp();
    // A previous test may have remembered another project. Start from Alpha.
    fireEvent.click(within(rail).getByRole("button", { name: "Alpha, ⌘1" }));
    await screen.findByRole("navigation", { name: "Alpha" });
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    await screen.findByRole("group", { name: "Terminal" });
    return document.querySelector(".terminal-header") as HTMLElement;
  }

  it("cycles Board and the terminals with ⌃Tab and ⇧⌘], wrapping", async () => {
    await openOne();
    const column = screen.getByRole("navigation", { name: "Alpha" });
    const board = () => within(column).getByRole("button", { name: "Board" });
    // Creating one selects it. ⌃⇧Tab returns to Board; the next wraps.
    fireEvent.keyDown(document, {
      key: "Tab",
      code: "Tab",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(board().getAttribute("aria-current")).toBe("page");
    fireEvent.keyDown(document, { key: "Tab", code: "Tab", ctrlKey: true });
    expect(board().getAttribute("aria-current")).toBeNull();
    fireEvent.keyDown(document, { key: "Tab", code: "Tab", ctrlKey: true });
    expect(board().getAttribute("aria-current")).toBe("page");
    fireEvent.keyDown(document, {
      key: "]",
      code: "BracketRight",
      metaKey: true,
      shiftKey: true,
    });
    expect(board().getAttribute("aria-current")).toBeNull();
    fireEvent.keyDown(document, {
      key: "[",
      code: "BracketLeft",
      metaKey: true,
      shiftKey: true,
    });
    expect(board().getAttribute("aria-current")).toBe("page");
  });

  it("lists the tabs in ⌘K and keeps the board mounted behind a terminal", async () => {
    const header = await openOne();
    const filter = document.querySelector(".filter-field");
    expect(filter).toBeTruthy();
    expect(filter?.closest("[hidden]")).toBeTruthy();
    expect(header.querySelector("h2")?.textContent).toBe("Terminal");
    expect(header.querySelector(".toolbar-actions")?.childElementCount).toBe(3);

    fireEvent.keyDown(document, { key: "k", metaKey: true });
    const dialog = await screen.findByRole("dialog", {
      name: "Command palette",
    });
    expect(within(dialog).getByText("Tabs")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("option", { name: /^Board/ }));
    expect(
      screen
        .getByRole("navigation", { name: "Alpha" })
        .querySelector('[aria-current="page"]')?.textContent,
    ).toContain("Board");
    expect(document.querySelector(".filter-field")).toBe(filter);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.querySelector(".content-header .primary"),
      ),
    );

    fireEvent.keyDown(document, { key: "k", metaKey: true });
    const again = await screen.findByRole("dialog", {
      name: "Command palette",
    });
    pane.focus.mockClear();
    fireEvent.click(within(again).getByRole("option", { name: /^Terminal/ }));
    await waitFor(() => expect(pane.focus).toHaveBeenCalled());
  });

  it("remembers the tab per project", async () => {
    const rail = await openApp();
    fireEvent.click(within(rail).getByRole("button", { name: "Bravo, ⌘2" }));
    await screen.findByRole("navigation", { name: "Bravo" });
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    await screen.findByRole("group", { name: "Terminal" });
    fireEvent.click(within(rail).getByRole("button", { name: "Alpha, ⌘1" }));
    const alpha = await screen.findByRole("navigation", { name: "Alpha" });
    expect(
      within(alpha)
        .getByRole("button", { name: "Board" })
        .getAttribute("aria-current"),
    ).toBe("page");
    fireEvent.click(within(rail).getByRole("button", { name: "Bravo, ⌘2" }));
    const bravo = await screen.findByRole("navigation", { name: "Bravo" });
    expect(
      within(bravo)
        .getByRole("button", { name: "Board" })
        .getAttribute("aria-current"),
    ).toBeNull();
    expect(screen.getByRole("group", { name: "Terminal" })).toBeTruthy();
  });

  it("keeps every terminal mounted, showing the one that is open", async () => {
    await openApp();
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    await screen.findByRole("group", { name: "Terminal" });
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    await waitFor(() =>
      expect(document.querySelectorAll(".terminal-stage")).toHaveLength(2),
    );
    expect(
      document.querySelectorAll(".terminal-stage:not([hidden])"),
    ).toHaveLength(1);
  });

  it("keeps Board's open ticket across a terminal and a narrow window", async () => {
    const width = Object.getOwnPropertyDescriptor(window, "innerWidth");
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1440,
    });
    withTicketLC1();
    try {
      const rail = await openApp();
      fireEvent.click(within(rail).getByRole("button", { name: "Alpha, ⌘1" }));
      await screen.findByRole("navigation", { name: "Alpha" });
      fireEvent.keyDown(document, { key: "t", metaKey: true });
      await screen.findByRole("group", { name: "Terminal" });
      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      fireEvent.click(document.querySelector("[data-ticket-key='LC-1']")!);
      expect(
        await screen.findByRole("complementary", { name: "Ticket LC-1" }),
      ).toBeTruthy();
      expect(document.querySelector(".has-docked-ticket")).toBeNull();

      fireEvent.keyDown(document, { key: "Tab", code: "Tab", ctrlKey: true });
      await screen.findByRole("group", { name: "Terminal" });
      expect(
        screen.queryByRole("complementary", { name: "Ticket LC-1" }),
      ).toBeNull();
      expect(document.querySelector(".has-docked-ticket")).toBeNull();

      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 760,
      });
      fireEvent(window, new Event("resize"));
      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      expect(
        await screen.findByRole("complementary", { name: "Ticket LC-1" }),
      ).toBeTruthy();
    } finally {
      if (width) Object.defineProperty(window, "innerWidth", width);
    }
  });

  describe("the docked ticket", () => {
    let width: PropertyDescriptor | undefined;
    let deliver: (envelope: StreamEnvelope) => void = () => {};
    beforeEach(() => {
      width = Object.getOwnPropertyDescriptor(window, "innerWidth");
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 1440,
      });
      vi.mocked(api.listenForProjectEvents).mockImplementation(
        async (handler) => {
          deliver = handler;
          return () => {};
        },
      );
      withTicketLC1();
    });
    afterEach(() => {
      if (width) Object.defineProperty(window, "innerWidth", width);
    });

    async function dock() {
      await openOne();
      fireEvent.click(screen.getByRole("button", { name: "Dock LC-1" }));
      const panel = await screen.findByRole("complementary", {
        name: "Ticket LC-1",
      });
      expect(panel.dataset.docked).toBe("true");
      return panel;
    }

    function envelope(
      sequence: number,
      event: StreamEnvelope["event"],
    ): StreamEnvelope {
      return {
        contractVersion: 1,
        sequence,
        projectId: "project-1",
        emittedAt: "2026-07-31T10:00:00Z",
        event,
      };
    }

    it("re-reads the docked ticket when its file changes or goes", async () => {
      const row = withTicketLC1();
      const panel = await dock();
      act(() =>
        deliver(
          envelope(2, {
            type: "ticketChanged",
            data: {
              ticket: { ...row, contentHash: "hash-LC-1-b" },
              source: "external",
              coalescedEvents: 1,
              detectedInMs: 1,
            },
          }),
        ),
      );
      await waitFor(() => expect(panel.dataset.reload).toBe("2"));
      act(() =>
        deliver(
          envelope(3, {
            type: "ticketRemoved",
            data: { ticketKey: "LC-1", source: "external" },
          }),
        ),
      );
      await waitFor(() => expect(panel.dataset.removed).toBe("3"));
    });

    it("leaves the dock behind when the project changes", async () => {
      await dock();
      const rail = screen.getByRole("navigation", { name: "Projects" });
      fireEvent.click(within(rail).getByRole("button", { name: "Bravo, ⌘2" }));
      await screen.findByRole("navigation", { name: "Bravo" });
      fireEvent.keyDown(document, { key: "t", metaKey: true });
      await screen.findByRole("group", { name: "Terminal" });
      expect(
        screen.queryByRole("complementary", { name: "Ticket LC-1" }),
      ).toBeNull();
      expect(document.querySelector(".has-docked-ticket")).toBeNull();
    });

    it("closes the dock when its ticket is archived, and focuses the shell", async () => {
      vi.mocked(api.editTicket).mockReturnValue(new Promise(() => {}));
      const panel = await dock();
      pane.focus.mockClear();
      fireEvent.click(within(panel).getByRole("button", { name: "Archive" }));
      await waitFor(() =>
        expect(
          screen.queryByRole("complementary", { name: "Ticket LC-1" }),
        ).toBeNull(),
      );
      expect(pane.focus).toHaveBeenCalled();
    });

    it("keeps Board's panel, and what was typed in it, across ⌃Tab", async () => {
      await openOne();
      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      fireEvent.click(document.querySelector("[data-ticket-key='LC-2']")!);
      const panel = await screen.findByRole("complementary", {
        name: "Ticket LC-2",
      });
      const draft = within(panel).getByLabelText(
        "Description",
      ) as HTMLTextAreaElement;
      fireEvent.change(draft, { target: { value: "half a thought" } });

      fireEvent.keyDown(document, { key: "Tab", code: "Tab", ctrlKey: true });
      await screen.findByRole("group", { name: "Terminal" });
      expect(
        screen.queryByRole("complementary", { name: "Ticket LC-2" }),
      ).toBeNull();
      // Still the same element, hidden: nothing unmounted it.
      expect(panel.isConnected).toBe(true);
      expect(panel.hidden).toBe(true);

      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      expect(
        await screen.findByRole("complementary", { name: "Ticket LC-2" }),
      ).toBe(panel);
      expect(draft.value).toBe("half a thought");
    });

    it("tells Board's hidden panel when its file goes", async () => {
      await openOne();
      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      fireEvent.click(document.querySelector("[data-ticket-key='LC-2']")!);
      const panel = await screen.findByRole("complementary", {
        name: "Ticket LC-2",
      });
      fireEvent.keyDown(document, { key: "Tab", code: "Tab", ctrlKey: true });
      await screen.findByRole("group", { name: "Terminal" });
      act(() =>
        deliver(
          envelope(2, {
            type: "ticketRemoved",
            data: { ticketKey: "LC-2", source: "external" },
          }),
        ),
      );
      await waitFor(() => expect(panel.dataset.removed).toBe("2"));
    });

    it("archiving from the dock leaves Board's other ticket open", async () => {
      vi.mocked(api.editTicket).mockReturnValue(new Promise(() => {}));
      await openOne();
      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      fireEvent.click(document.querySelector("[data-ticket-key='LC-2']")!);
      await screen.findByRole("complementary", { name: "Ticket LC-2" });
      fireEvent.keyDown(document, { key: "Tab", code: "Tab", ctrlKey: true });
      await screen.findByRole("group", { name: "Terminal" });
      fireEvent.click(screen.getByRole("button", { name: "Dock LC-1" }));
      const docked = await screen.findByRole("complementary", {
        name: "Ticket LC-1",
      });
      fireEvent.click(within(docked).getByRole("button", { name: "Archive" }));
      await waitFor(() =>
        expect(
          screen.queryByRole("complementary", { name: "Ticket LC-1" }),
        ).toBeNull(),
      );

      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      expect(
        await screen.findByRole("complementary", { name: "Ticket LC-2" }),
      ).toBeTruthy();
    });

    it("docking a ticket Board has open closes Board's panel", async () => {
      await openOne();
      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      fireEvent.click(document.querySelector("[data-ticket-key='LC-1']")!);
      await screen.findByRole("complementary", { name: "Ticket LC-1" });
      fireEvent.keyDown(document, { key: "Tab", code: "Tab", ctrlKey: true });
      await screen.findByRole("group", { name: "Terminal" });

      fireEvent.click(screen.getByRole("button", { name: "Dock LC-1" }));

      await waitFor(() =>
        expect(
          document.querySelectorAll("aside[aria-label='Ticket LC-1']"),
        ).toHaveLength(1),
      );
      const only = document.querySelector<HTMLElement>(
        "aside[aria-label='Ticket LC-1']",
      )!;
      expect(only.dataset.docked).toBe("true");
      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      expect(
        screen.queryByRole("complementary", { name: "Ticket LC-1" }),
      ).toBeNull();
    });

    it("opening a docked ticket from Board closes the dock", async () => {
      await dock();
      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      fireEvent.click(document.querySelector("[data-ticket-key='LC-1']")!);

      const panel = await screen.findByRole("complementary", {
        name: "Ticket LC-1",
      });
      expect(panel.dataset.docked).toBe("false");
      expect(
        document.querySelectorAll("aside[aria-label='Ticket LC-1']"),
      ).toHaveLength(1);
    });

    // The attachment viewer is portalled out of the panel, so hiding the
    // panel would leave it up over the terminal, holding focus for a panel
    // nobody can see. Stood in for here: the panel is a stub.
    it("does not switch tabs while a dialog is open over Board's panel", async () => {
      await openOne();
      fireEvent.keyDown(document, {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey: true,
      });
      fireEvent.click(document.querySelector("[data-ticket-key='LC-1']")!);
      await screen.findByRole("complementary", { name: "Ticket LC-1" });
      const viewer = document.createElement("div");
      viewer.setAttribute("role", "dialog");
      viewer.setAttribute("aria-modal", "true");
      document.body.appendChild(viewer);
      const stillOnBoard = () => {
        expect(screen.queryByRole("group", { name: "Terminal" })).toBeNull();
        expect(
          screen.getByRole("complementary", { name: "Ticket LC-1" }),
        ).toBeTruthy();
      };
      try {
        // Each chord on its own: with one terminal, two cycles wrap to Board.
        fireEvent.keyDown(document, { key: "Tab", code: "Tab", ctrlKey: true });
        stillOnBoard();
        fireEvent.keyDown(document, {
          key: "]",
          code: "BracketRight",
          metaKey: true,
          shiftKey: true,
        });
        stillOnBoard();
      } finally {
        viewer.remove();
      }
      fireEvent.keyDown(document, { key: "Tab", code: "Tab", ctrlKey: true });
      expect(
        await screen.findByRole("group", { name: "Terminal" }),
      ).toBeTruthy();
    });
  });
});

describe("closing terminals and quitting with them stopped (LC-291a 3.6)", () => {
  let summaries: api.TerminalSummary[];
  const summary = (
    id: string,
    running = false,
    command = `${id} zsh`, // its own, so the names (19.3: the command alone) differ
  ): api.TerminalSummary => ({
    id,
    exited: false,
    title: null,
    cwd: `/tmp/${id}`,
    command,
    running,
    exitCode: null,
    agent: null,
  });
  beforeEach(() => {
    let created = 0;
    summaries = [];
    vi.mocked(api.createTerminal).mockImplementation(async () => {
      created += 1;
      summaries = [...summaries, summary(`t${created}`)];
      return { id: `t${created}`, pid: created };
    });
    vi.mocked(api.listTerminals).mockImplementation(async () => summaries);
    vi.mocked(api.closeTerminal).mockImplementation(async (id) => {
      summaries = summaries.filter((one) => one.id !== id);
    });
    vi.mocked(api.quitAndStopTerminals).mockResolvedValue(undefined);
  });

  async function openTerminals(count: number) {
    const rail = await openApp();
    fireEvent.click(within(rail).getByRole("button", { name: "Alpha, ⌘1" }));
    const column = await screen.findByRole("navigation", { name: "Alpha" });
    for (let made = 1; made <= count; made += 1) {
      fireEvent.keyDown(document, { key: "t", metaKey: true });
      await waitFor(() =>
        expect(column.querySelectorAll(".terminal-row")).toHaveLength(made),
      );
    }
    // Named once the sidebar's poll has described every one of them.
    await waitFor(
      () =>
        expect(
          [...column.querySelectorAll(".terminal-row")].every((row) =>
            row.textContent?.endsWith(" zsh"),
          ),
        ).toBe(true),
      { timeout: 2500 },
    );
    return column;
  }
  const rows = (column: HTMLElement) =>
    column.querySelectorAll(".terminal-row").length;
  const board = (column: HTMLElement) =>
    within(column).getByRole("button", { name: "Board" });

  it("closes an idle terminal at once, and the tab goes to the next one", async () => {
    const column = await openTerminals(2);
    // Creating selects: t2 is open. Open t1, the first of two.
    fireEvent.click(
      await within(column).findByRole("button", { name: "t1 zsh" }),
    );
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(rows(column)).toBe(1));
    expect(api.closeTerminal).toHaveBeenCalledExactlyOnceWith("t1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      within(column)
        .getByRole("button", { name: "t2 zsh" })
        .getAttribute("aria-current"),
    ).toBe("page");

    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(rows(column)).toBe(0));
    expect(board(column).getAttribute("aria-current")).toBe("page");
  });

  it("hands focus to the tab a close leaves open: a pane, then Board", async () => {
    const column = await openTerminals(2);
    fireEvent.click(
      await within(column).findByRole("button", { name: "t1 zsh" }),
    );
    pane.focus.mockClear();
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(rows(column)).toBe(1));
    await waitFor(() => expect(pane.focus).toHaveBeenCalled());

    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(rows(column)).toBe(0));
    // Board's surface: its card stop, or the header's New ticket on an empty
    // board. Not the sidebar, and not wherever focus happened to be.
    const surface = () =>
      document.querySelector('[data-ticket-key][tabindex="0"]') ??
      document.querySelector(".content-header .primary");
    await waitFor(() => {
      expect(surface()).not.toBeNull();
      expect(document.activeElement).toBe(surface());
    });
  });

  it("closes once, however often it is asked while the host answers", async () => {
    const column = await openTerminals(1);
    let answer: (list: api.TerminalSummary[]) => void = () => {};
    vi.mocked(api.listTerminals).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    fireEvent.click(
      document.querySelector(
        ".terminal-header [aria-label='Close terminal']",
      ) as HTMLElement,
    );
    answer(summaries);
    await waitFor(() => expect(rows(column)).toBe(0));
    await new Promise((settle) => setTimeout(settle, 20));
    expect(api.closeTerminal).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does nothing on Board, which cannot be closed", async () => {
    const column = await openTerminals(1);
    fireEvent.click(board(column));
    const press = new KeyboardEvent("keydown", {
      key: "w",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(press);
    // Left alone, so the Mac beeps rather than the window closing.
    expect(press.defaultPrevented).toBe(false);
    await new Promise((settle) => setTimeout(settle, 20));
    expect(api.closeTerminal).not.toHaveBeenCalled();
    expect(rows(column)).toBe(1);
  });

  it("asks before stopping what runs, and Cancel keeps it", async () => {
    const column = await openTerminals(1);
    await within(column).findByRole("button", { name: "t1 zsh" });
    // A job behind the prompt: the shell is in front, and it still counts.
    summaries = [summary("t1", true)];
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    const dialog = await screen.findByRole("dialog", {
      name: "Close “t1 zsh”?",
    });
    expect(dialog.textContent).toContain(
      "A process is still running here. Closing stops it.",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.closeTerminal).not.toHaveBeenCalled();
    expect(rows(column)).toBe(1);
    // Cancelled, it can be asked again: ⌘W asks once more.
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Close “t1 zsh”?" }),
      ).getByRole("button", { name: "Cancel" }),
    );

    fireEvent.click(
      document.querySelector(
        ".terminal-header [aria-label='Close terminal']",
      ) as HTMLElement,
    );
    const again = await screen.findByRole("dialog", {
      name: "Close “t1 zsh”?",
    });
    fireEvent.click(within(again).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(rows(column)).toBe(0));
    expect(api.closeTerminal).toHaveBeenCalledExactlyOnceWith("t1");
  });

  it("closes a row's terminal from its menu", async () => {
    const column = await openTerminals(2);
    fireEvent.contextMenu(
      await within(column).findByRole("button", { name: "t1 zsh" }),
    );
    const menu = await screen.findByRole("menu", { name: "t1 zsh actions" });
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: /Close Terminal/ }),
    );
    await waitFor(() => expect(rows(column)).toBe(1));
    expect(api.closeTerminal).toHaveBeenCalledExactlyOnceWith("t1");
    // t2 was open, and stays open.
    expect(
      within(column)
        .getByRole("button", { name: "t2 zsh" })
        .getAttribute("aria-current"),
    ).toBe("page");
  });

  it("quits at once with ⌥⌘Q when nothing runs", async () => {
    await openTerminals(1);
    fireEvent.keyDown(document, {
      key: "œ",
      code: "KeyQ",
      metaKey: true,
      altKey: true,
    });
    await waitFor(() =>
      expect(api.quitAndStopTerminals).toHaveBeenCalledOnce(),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists what runs before ⌥⌘Q stops it, and Cancel stops nothing", async () => {
    await openTerminals(1);
    summaries = [
      summary("t1", true, "claude"),
      ...Array.from({ length: 5 }, (_, index) =>
        summary(`x${index}`, true, "npm run dev"),
      ),
    ];
    fireEvent.keyDown(document, {
      key: "œ",
      code: "KeyQ",
      metaKey: true,
      altKey: true,
    });
    const dialog = await screen.findByRole("dialog", {
      name: "Quit and stop all terminals?",
    });
    const items = [...dialog.querySelectorAll(".running-list li")].map(
      (item) => item.textContent,
    );
    // Named as the sidebar names them, across every project; an automatic
    // name already says its command.
    expect(items).toEqual([
      "claude",
      "npm run dev",
      "npm run dev",
      "npm run dev",
      "and 2 more",
    ]);
    expect(dialog.textContent).toContain(
      "Use ⌘Q to only quit the app. The processes keep running and will be here when you open the app again.",
    );
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.quitAndStopTerminals).not.toHaveBeenCalled();

    fireEvent.keyDown(document, {
      key: "œ",
      code: "KeyQ",
      metaKey: true,
      altKey: true,
    });
    const again = await screen.findByRole("dialog", {
      name: "Quit and stop all terminals?",
    });
    fireEvent.click(
      within(again).getByRole("button", { name: "Quit and Stop" }),
    );
    expect(api.quitAndStopTerminals).toHaveBeenCalledOnce();
  });
  describe("splits (LC-291a 5.1)", () => {
    const panes = () => [
      ...document.querySelectorAll(
        ".terminal-stage:not([hidden]) [role='group']",
      ),
    ];
    const active = () =>
      panes().find((one) => one.getAttribute("data-active") === "true");

    it("splits the open terminal on ⌘D: one row, two panes, the new one focused", async () => {
      const column = await openTerminals(1);
      fireEvent.keyDown(document, { key: "d", metaKey: true });
      await waitFor(() => expect(panes()).toHaveLength(2));
      expect(rows(column)).toBe(1);
      expect(api.createTerminal).toHaveBeenCalledTimes(2);
      expect(panes().map((one) => one.getAttribute("aria-label"))).toEqual([
        expect.stringMatching(/, pane 1 of 2$/),
        expect.stringMatching(/, pane 2 of 2$/),
      ]);
      expect(active()).toBe(panes()[1]);
      const cells = document.querySelectorAll(
        ".terminal-stage:not([hidden]) .terminal-cell",
      );
      // Side by side: the second starts halfway across.
      expect((cells[1] as HTMLElement).style.left).toBe("50%");

      // ⌥⌘← moves to the pane on the left; at the edge it stays.
      fireEvent.keyDown(document, {
        key: "ArrowLeft",
        metaKey: true,
        altKey: true,
      });
      await waitFor(() => expect(active()).toBe(panes()[0]));
      fireEvent.keyDown(document, {
        key: "ArrowLeft",
        metaKey: true,
        altKey: true,
      });
      expect(active()).toBe(panes()[0]);

      // ⇧⌘D stacks the focused pane.
      fireEvent.keyDown(document, { key: "D", metaKey: true, shiftKey: true });
      await waitFor(() => expect(panes()).toHaveLength(3));
      expect(
        (
          document.querySelectorAll(
            ".terminal-stage:not([hidden]) .terminal-cell",
          )[1] as HTMLElement
        ).style.top,
      ).toBe("50%");

      // The layout and the focused pane go to the TerminalStore.
      await waitFor(() =>
        expect(
          vi.mocked(api.writeTerminalStore).mock.lastCall?.[0].projects[
            "project-1"
          ]?.terminals[0],
        ).toMatchObject({
          id: "t1",
          focused: "t3",
          layout: {
            kind: "split",
            direction: "vertical",
            first: { kind: "split", direction: "horizontal" },
            second: { kind: "pane", id: "t2" },
          },
        }),
      );
    });

    it("closes the focused pane on ⌘W, and the terminal with its last", async () => {
      const column = await openTerminals(1);
      fireEvent.keyDown(document, { key: "d", metaKey: true });
      await waitFor(() => expect(panes()).toHaveLength(2));
      // Split, the header's Close is every pane's, and does not claim ⌘W.
      const close = document.querySelector(
        ".terminal-header [aria-label='Close terminal']",
      ) as HTMLElement;
      expect(close.getAttribute("title")).toBe("Close Terminal");

      fireEvent.keyDown(document, { key: "w", metaKey: true });
      await waitFor(() => expect(panes()).toHaveLength(1));
      expect(api.closeTerminal).toHaveBeenCalledExactlyOnceWith("t2");
      expect(rows(column)).toBe(1);
      expect(panes()[0].getAttribute("aria-label")).toBe("t1 zsh");
      expect(close.getAttribute("title")).toBe("Close Terminal ⌘W");

      fireEvent.keyDown(document, { key: "w", metaKey: true });
      await waitFor(() => expect(rows(column)).toBe(0));
    });

    it("asks before closing a pane that runs something, as a pane", async () => {
      await openTerminals(1);
      fireEvent.keyDown(document, { key: "d", metaKey: true });
      await waitFor(() => expect(panes()).toHaveLength(2));
      summaries = summaries.map((one) =>
        one.id === "t2" ? summary("t2", true, "npm") : one,
      );
      fireEvent.keyDown(document, { key: "w", metaKey: true });
      const dialog = await screen.findByRole("dialog", {
        name: "Close this pane?",
      });
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Close Pane" }),
      );
      await waitFor(() => expect(panes()).toHaveLength(1));
      expect(api.closeTerminal).toHaveBeenCalledExactlyOnceWith("t2");
    });

    it("gives the keyboard to a pane that failed, not the shell left behind (LC-300i)", async () => {
      breaksPanes();
      await openTerminals(1);
      pane.broken.add(", pane 2 of 2");
      fireEvent.keyDown(document, { key: "d", metaKey: true });
      const retry = await screen.findByRole("button", { name: "Try Again" });
      // Waited for, as the return below is: the button is drawn and then
      // given the keyboard in an effect, and on a slow machine it was found
      // between the two.
      await waitFor(() => expect(document.activeElement).toBe(retry));

      // Away to the live pane, whose shell has the keys, and back.
      const shell = document.createElement("textarea");
      panes()[0].append(shell);
      const arrow = (key: string) =>
        fireEvent.keyDown(document, { key, metaKey: true, altKey: true });
      arrow("ArrowLeft");
      await waitFor(() => expect(active()).toBe(panes()[0]));
      shell.focus();
      expect(document.activeElement).toBe(shell);
      arrow("ArrowRight");
      await waitFor(() => expect(document.activeElement).toBe(retry));
    });

    it("offers the splits in the row's menu, and ⌘W on Close Terminal only unsplit", async () => {
      const column = await openTerminals(1);
      const row = () =>
        column.querySelector(".terminal-row button") as HTMLElement;
      fireEvent.contextMenu(row());
      let menu = await screen.findByRole("menu");
      fireEvent.click(
        within(menu).getByRole("menuitem", { name: /Split Horizontally/ }),
      );
      await waitFor(() => expect(panes()).toHaveLength(2));
      fireEvent.contextMenu(row());
      menu = await screen.findByRole("menu");
      expect(
        within(menu)
          .getAllByRole("menuitem")
          .map((item) => item.textContent),
      ).toEqual([
        "Rename",
        "Split Vertically⌘D",
        "Split Horizontally⇧⌘D",
        "Close Terminal",
      ]);
      // Close Terminal closes every pane.
      fireEvent.click(
        within(menu).getByRole("menuitem", { name: "Close Terminal" }),
      );
      await waitFor(() => expect(rows(column)).toBe(0));
      expect(api.closeTerminal).toHaveBeenCalledWith("t1");
      expect(api.closeTerminal).toHaveBeenCalledWith("t2");
    });

    it("does nothing on Board", async () => {
      const column = await openTerminals(1);
      fireEvent.click(board(column));
      fireEvent.keyDown(document, { key: "d", metaKey: true });
      await new Promise((settle) => setTimeout(settle, 20));
      expect(api.createTerminal).toHaveBeenCalledTimes(1);
    });
  });
});

describe("starting a terminal from a ticket (LC-291a 3.7)", () => {
  let width: PropertyDescriptor | undefined;
  beforeEach(() => {
    width = Object.getOwnPropertyDescriptor(window, "innerWidth");
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1440,
    });
    let created = 0;
    vi.mocked(api.createTerminal).mockImplementation(async () => ({
      id: `t${++created}`,
      pid: created,
    }));
    // The host lists every shell it started (4.2: one it does not list
    // went with a crashed host).
    vi.mocked(api.listTerminals).mockImplementation(async () =>
      Array.from({ length: created }, (_, index) => ({
        id: `t${index + 1}`,
        exited: false,
        title: null,
        cwd: null,
        command: null,
        running: false,
        exitCode: null,
        agent: null,
      })),
    );
    withTicketLC1();
  });
  afterEach(() => {
    if (width) Object.defineProperty(window, "innerWidth", width);
  });

  async function openLC1() {
    const rail = await openApp();
    fireEvent.click(within(rail).getByRole("button", { name: "Alpha, ⌘1" }));
    await screen.findByRole("navigation", { name: "Alpha" });
    fireEvent.click(
      await waitFor(() => {
        const card = document.querySelector("[data-ticket-key='LC-1']");
        if (!card) throw new Error("no card yet");
        return card;
      }),
    );
    return screen.findByRole("complementary", { name: "Ticket LC-1" });
  }

  function terminalMenu(panel: HTMLElement) {
    fireEvent.click(
      within(panel).getByRole("button", { name: "Terminal for LC-1" }),
    );
    return screen.getByRole("menu", { name: "Terminal for LC-1" });
  }

  it("opens a shell named for the ticket, with its key, and docks the ticket", async () => {
    const panel = await openLC1();
    const menu = terminalMenu(panel);
    // A ticket with no terminal yet: New Terminal alone, and where it opens.
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((row) => row.textContent),
    ).toEqual(["New Terminal"]);
    expect(within(menu).getByText("Opens in ~/Alpha")).toBeTruthy();
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "New Terminal" }),
    );

    await screen.findByRole("group", { name: "LC-1 · Keep me" });
    expect(api.createTerminal).toHaveBeenCalledExactlyOnceWith(
      "project-1",
      { cols: 80, rows: 24 },
      "LC-1",
      0,
    );
    const column = screen.getByRole("navigation", { name: "Alpha" });
    expect(
      within(column)
        .getByRole("button", { name: "LC-1 · Keep me" })
        .getAttribute("aria-current"),
    ).toBe("page");
    // One ticket, one panel: Board's goes and the dock holds it.
    await waitFor(() =>
      expect(
        document.querySelectorAll("aside[aria-label='Ticket LC-1']"),
      ).toHaveLength(1),
    );
    const docked = document.querySelector<HTMLElement>(
      "aside[aria-label='Ticket LC-1']",
    )!;
    expect(docked.dataset.docked).toBe("true");
    expect(docked.hidden).toBe(false);
    // That the shell then has the keys is a WebKit question: a new pane
    // focuses once its font has loaded (a11y:audit A14).
    expect(docked.dataset.focusOnOpen).toBe("false");
  });

  it("names the next one with the next free number, and lists both", async () => {
    const panel = await openLC1();
    fireEvent.click(
      within(terminalMenu(panel)).getByRole("menuitem", {
        name: "New Terminal",
      }),
    );
    await screen.findByRole("group", { name: "LC-1 · Keep me" });
    const docked = await waitFor(() => {
      const aside = document.querySelector<HTMLElement>(
        "aside[data-docked='true']",
      );
      if (!aside) throw new Error("not docked yet");
      return aside;
    });
    fireEvent.click(
      within(terminalMenu(docked)).getByRole("menuitem", {
        name: "New Terminal",
      }),
    );
    await screen.findByRole("group", { name: "LC-1 · Keep me 2" });
    expect(api.createTerminal).toHaveBeenLastCalledWith(
      "project-1",
      { cols: 80, rows: 24 },
      "LC-1",
      1,
    );
    // The header keeps the number clear of the ellipsis.
    const header = document.querySelector(".terminal-header h2")!;
    expect(header.querySelector(".tab-name")?.textContent).toBe(
      "LC-1 · Keep me",
    );
    expect(header.querySelector(".term-name-n")?.textContent).toBe("2");

    const menu = terminalMenu(
      document.querySelector<HTMLElement>("aside[data-docked='true']")!,
    );
    const rows = within(menu).getAllByRole("menuitem");
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      null,
      "LC-1 · Keep me, Idle",
      "LC-1 · Keep me 2, Idle",
    ]);
    // Picking an open terminal switches to it.
    fireEvent.click(rows[1]);
    const column = screen.getByRole("navigation", { name: "Alpha" });
    await waitFor(() =>
      expect(
        within(column)
          .getByRole("button", { name: "LC-1 · Keep me" })
          .getAttribute("aria-current"),
      ).toBe("page"),
    );
  });

  it("offers the same from the card's right-click menu and from ⌘K", async () => {
    const panel = await openLC1();
    fireEvent.click(
      within(terminalMenu(panel)).getByRole("menuitem", {
        name: "New Terminal",
      }),
    );
    await screen.findByRole("group", { name: "LC-1 · Keep me" });
    const column = screen.getByRole("navigation", { name: "Alpha" });
    fireEvent.click(within(column).getByRole("button", { name: "Board" }));

    fireEvent.contextMenu(document.querySelector("[data-ticket-key='LC-2']")!);
    const cardMenu = screen.getByRole("menu", { name: "LC-2 actions" });
    expect(within(cardMenu).getAllByRole("menuitem")[0].textContent).toBe(
      "New Terminal",
    );
    fireEvent.click(
      within(cardMenu).getByRole("menuitem", { name: "New Terminal" }),
    );
    await screen.findByRole("group", { name: "LC-2 · Also here" });
    expect(api.createTerminal).toHaveBeenLastCalledWith(
      "project-1",
      { cols: 80, rows: 24 },
      "LC-2",
      1,
    );

    fireEvent.click(within(column).getByRole("button", { name: "Board" }));
    fireEvent.click(document.querySelector("[data-ticket-key='LC-1']")!);
    await screen.findByRole("complementary", { name: "Ticket LC-1" });
    // The panel holds focus in the app; the stand-in does not take it, so
    // LC-2's card, focused by its menu, would be the palette's ticket.
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    const dialog = await screen.findByRole("dialog", {
      name: "Command palette",
    });
    const options = within(dialog).getAllByRole("option");
    expect(options[0].textContent).toContain("New Terminal for LC-1");
    expect(options[1].textContent).toContain("LC-1 · Keep me");
    fireEvent.click(options[1]);
    await waitFor(() =>
      expect(
        within(column)
          .getByRole("button", { name: "LC-1 · Keep me" })
          .getAttribute("aria-current"),
      ).toBe("page"),
    );
  });

  it("gives the ticket name back when a rename is emptied, and keeps its number held", async () => {
    const panel = await openLC1();
    fireEvent.click(
      within(terminalMenu(panel)).getByRole("menuitem", {
        name: "New Terminal",
      }),
    );
    const column = screen.getByRole("navigation", { name: "Alpha" });
    const rename = async (from: string, typed: string) => {
      fireEvent.doubleClick(
        await within(column).findByRole("button", { name: from }),
      );
      const field = within(column).getByRole("textbox", {
        name: "Terminal name",
      });
      // The placeholder is what an emptied field gives back: the ticket name.
      expect(field.getAttribute("placeholder")).toBe("LC-1 · Keep me");
      fireEvent.change(field, { target: { value: typed } });
      fireEvent.keyDown(field, { key: "Enter" });
    };
    await rename("LC-1 · Keep me", "scratch");
    await within(column).findByRole("button", { name: "scratch" });

    // Renamed, it still holds `KEY · title`: the next one takes 2.
    const docked = await waitFor(() => {
      const aside = document.querySelector<HTMLElement>(
        "aside[data-docked='true']",
      );
      if (!aside) throw new Error("not docked yet");
      return aside;
    });
    fireEvent.click(
      within(terminalMenu(docked)).getByRole("menuitem", {
        name: "New Terminal",
      }),
    );
    await within(column).findByRole("button", { name: "LC-1 · Keep me 2" });

    fireEvent.click(within(column).getByRole("button", { name: "scratch" }));
    await rename("scratch", "");
    await within(column).findByRole("button", { name: "LC-1 · Keep me" });
    expect(within(column).queryByRole("button", { name: "zsh" })).toBeNull();
  });

  it("names two starts in flight for one ticket apart", async () => {
    const pending: Array<(id: string) => void> = [];
    vi.mocked(api.createTerminal).mockImplementation(
      () =>
        new Promise((resolve) =>
          pending.push((id) => resolve({ id, pid: pending.length })),
        ),
    );
    vi.mocked(api.listTerminals).mockImplementation(async () =>
      ["t1", "t2"].map((id) => ({
        id,
        exited: false,
        title: null,
        cwd: null,
        command: null,
        running: false,
        exitCode: null,
        agent: null,
      })),
    );
    const panel = await openLC1();
    // Both asked for before the host answers either.
    fireEvent.click(
      within(terminalMenu(panel)).getByRole("menuitem", {
        name: "New Terminal",
      }),
    );
    fireEvent.click(
      within(terminalMenu(panel)).getByRole("menuitem", {
        name: "New Terminal",
      }),
    );
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => {
      pending[0]("t1");
      pending[1]("t2");
    });
    const column = screen.getByRole("navigation", { name: "Alpha" });
    await within(column).findByRole("button", { name: "LC-1 · Keep me" });
    await within(column).findByRole("button", { name: "LC-1 · Keep me 2" });
  });

  it("opens a ticket terminal's ticket from its row menu", async () => {
    const panel = await openLC1();
    fireEvent.click(
      within(terminalMenu(panel)).getByRole("menuitem", {
        name: "New Terminal",
      }),
    );
    const column = screen.getByRole("navigation", { name: "Alpha" });
    const row = await within(column).findByRole("button", {
      name: "LC-1 · Keep me",
    });
    // Close the dock, then ask the row for its ticket back.
    fireEvent.keyDown(document, { key: "l", metaKey: true });
    fireEvent.contextMenu(row);
    const menu = screen.getByRole("menu", { name: "LC-1 · Keep me actions" });
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "Open Ticket LC-1" }),
    );
    await waitFor(() =>
      expect(
        document.querySelector<HTMLElement>("aside[data-docked='true']")
          ?.hidden,
      ).toBe(false),
    );
  });
});

describe("an ended shell's row, header and restart (LC-291a 3.8)", () => {
  let summaries: api.TerminalSummary[];
  const summary = (
    id: string,
    more: Partial<api.TerminalSummary> = {},
  ): api.TerminalSummary => ({
    id,
    exited: false,
    title: null,
    cwd: `/tmp/${id}`,
    command: `${id} zsh`, // its own, so the names (19.3: the command alone) differ
    running: false,
    exitCode: null,
    agent: null,
    ...more,
  });
  const end = (id: string, exitCode: number | null) => {
    summaries = summaries.map((one) =>
      one.id === id ? { ...one, exited: true, exitCode } : one,
    );
  };
  beforeEach(() => {
    let created = 0;
    summaries = [];
    pane.restart.clear();
    vi.mocked(api.createTerminal).mockImplementation(async () => {
      created += 1;
      summaries = [...summaries, summary(`t${created}`)];
      return { id: `t${created}`, pid: created };
    });
    vi.mocked(api.listTerminals).mockImplementation(async () => summaries);
    vi.mocked(api.closeTerminal).mockImplementation(async (id) => {
      summaries = summaries.filter((one) => one.id !== id);
    });
  });

  async function openTerminals(count: number) {
    const rail = await openApp();
    fireEvent.click(within(rail).getByRole("button", { name: "Alpha, ⌘1" }));
    const column = await screen.findByRole("navigation", { name: "Alpha" });
    for (let made = 1; made <= count; made += 1) {
      fireEvent.keyDown(document, { key: "t", metaKey: true });
      await waitFor(() =>
        expect(column.querySelectorAll(".terminal-row")).toHaveLength(made),
      );
    }
    await waitFor(
      () =>
        expect(
          [...column.querySelectorAll(".terminal-row")].every((row) =>
            row.textContent?.includes(" zsh"),
          ),
        ).toBe(true),
      { timeout: 2500 },
    );
    return column;
  }

  const LONG_3 =
    "The shell exited with code 3. Press Return to start a new one.";

  it("dims the row, shows its code, and says what Return does", async () => {
    const column = await openTerminals(2);
    end("t1", 3);
    const row = await within(column).findByRole(
      "button",
      { name: `t1 zsh, ${LONG_3}` },
      { timeout: 2500 },
    );
    expect(row.classList.contains("exited")).toBe(true);
    expect(row.querySelector(".tab-exit")?.textContent).toBe("exited 3");
    expect(row.getAttribute("title")).toBe(LONG_3);
    // t2 is open, so its header is the one drawn; t1's is drawn once opened.
    fireEvent.click(row);
    await waitFor(() =>
      expect(document.querySelector(".term-state")?.textContent).toBe(LONG_3),
    );
    const idle = within(column).getByRole("button", { name: "t2 zsh" });
    expect(idle.classList.contains("exited")).toBe(false);
    expect(idle.querySelector(".tab-exit")).toBeNull();
  });

  it("says plain exited when there is no code to give", async () => {
    const column = await openTerminals(1);
    end("t1", null);
    const row = await within(column).findByRole(
      "button",
      { name: "t1 zsh, The shell exited. Press Return to start a new one." },
      { timeout: 2500 },
    );
    expect(row.querySelector(".tab-exit")?.textContent).toBe("exited");
  });

  it("names a running command in the row's words", async () => {
    const column = await openTerminals(1);
    summaries = [summary("t1", { running: true, command: "npm run dev" })];
    await within(column).findByRole(
      "button",
      { name: "npm run dev, npm run dev is running" },
      { timeout: 2500 },
    );
  });

  it("offers Restart Shell on an ended shell's row, and only there", async () => {
    const column = await openTerminals(2);
    fireEvent.contextMenu(
      within(column).getByRole("button", { name: "t2 zsh" }),
    );
    const live = await screen.findByRole("menu", { name: "t2 zsh actions" });
    expect(
      within(live).queryByRole("menuitem", { name: "Restart Shell" }),
    ).toBeNull();
    fireEvent.keyDown(live, { key: "Escape" });

    end("t1", 0);
    const row = await within(column).findByRole(
      "button",
      { name: /^t1 zsh, The shell exited/ },
      { timeout: 2500 },
    );
    fireEvent.contextMenu(row);
    const menu = await screen.findByRole("menu", { name: "t1 zsh actions" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Rename",
      "Split Vertically⌘D",
      "Split Horizontally⇧⌘D",
      "Restart Shell",
      "Close Terminal⌘W",
    ]);
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "Restart Shell" }),
    );

    // A new shell in the ended one's place: same row, same position, and the
    // ended one is let go of.
    await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t1"));
    const calls = vi.mocked(api.createTerminal).mock.calls;
    expect(calls.at(-1)).toEqual([
      calls[0][0],
      { cols: 80, rows: 24 },
      undefined,
      2,
      { replaces: "t1", resume: false },
    ]);
    await waitFor(() =>
      expect(
        [...column.querySelectorAll(".terminal-row")].map(
          (one) => (one as HTMLElement).dataset.terminalId,
        ),
      ).toEqual(["t3", "t2"]),
    );
    // t2 was the open tab, and stays it.
    expect(
      within(column)
        .getByRole("button", { name: "t2 zsh" })
        .getAttribute("aria-current"),
    ).toBe("page");
    // The menu's row is gone: focus goes to the row in its place.
    await waitFor(() =>
      expect(
        (document.activeElement?.closest(".terminal-row") as HTMLElement)
          ?.dataset.terminalId,
      ).toBe("t3"),
    );
  });

  it("restarts on Return in the ended pane, and keeps the name given it", async () => {
    const column = await openTerminals(1);
    fireEvent.doubleClick(
      within(column).getByRole("button", { name: "t1 zsh" }),
    );
    const field = within(column).getByRole("textbox", {
      name: "Terminal name",
    });
    fireEvent.change(field, { target: { value: "server" } });
    fireEvent.keyDown(field, { key: "Enter" });
    end("t1", 1);
    await within(column).findByRole(
      "button",
      { name: /^server, The shell exited with code 1/ },
      { timeout: 2500 },
    );
    // Pressed twice before the host answers, it still starts one shell.
    act(() => {
      pane.restart.get("server")?.();
      pane.restart.get("server")?.();
    });
    await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t1"));
    const fresh = await within(column).findByRole("button", { name: "server" });
    expect(
      fresh.closest(".terminal-row")?.getAttribute("data-terminal-id"),
    ).toBe("t2");
    expect(fresh.getAttribute("aria-current")).toBe("page");
    expect(api.createTerminal).toHaveBeenCalledTimes(2);
  });

  /** The open project's folder goes missing, as the watcher would say. */
  const loseFolder = () =>
    act(() =>
      useLongClawStore.setState((state) => ({
        projects: state.projects.map((one) =>
          one.id === state.activeProjectId ? { ...one, reachable: false } : one,
        ),
      })),
    );
  const focusedRow = () =>
    (document.activeElement?.closest(".terminal-row") as HTMLElement | null)
      ?.dataset.terminalId;

  /** Opens t1's row menu once its shell has ended, and picks Restart Shell. */
  async function restartFromMenu(column: HTMLElement) {
    const row = await within(column).findByRole(
      "button",
      { name: /^t1 zsh, The shell exited/ },
      { timeout: 2500 },
    );
    row.focus();
    fireEvent.contextMenu(row);
    const menu = await screen.findByRole("menu", { name: "t1 zsh actions" });
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "Restart Shell" }),
    );
  }

  it("leaves nothing pending when a restart is refused: a later close moves no focus", async () => {
    const column = await openTerminals(2);
    fireEvent.click(within(column).getByRole("button", { name: "t1 zsh" }));
    end("t1", 0);
    await within(column).findByRole(
      "button",
      { name: /^t1 zsh, The shell exited/ },
      { timeout: 2500 },
    );
    // Return pressed as the folder goes, in the same batch: once the app has
    // drawn the loss the shell is dead and has no restart to call (3.9).
    const restart = pane.restart.get("t1 zsh");
    act(() => {
      useLongClawStore.setState((state) => ({
        projects: state.projects.map((one) =>
          one.id === state.activeProjectId ? { ...one, reachable: false } : one,
        ),
      }));
      void restart?.();
    });
    expect(
      await screen.findByText("Locate the project's folder to open a terminal"),
    ).toBeTruthy();
    expect(api.createTerminal).toHaveBeenCalledTimes(2);

    // ⌘W closes the ended t1 at once. The row below takes its index, and
    // focus must not be pulled onto it.
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t1"));
    await waitFor(() =>
      expect(column.querySelectorAll(".terminal-row")).toHaveLength(1),
    );
    expect(focusedRow()).toBeUndefined();
  });

  it("says why a restart failed, keeps the ended row, and leaves nothing pending", async () => {
    const column = await openTerminals(2);
    fireEvent.click(within(column).getByRole("button", { name: "t1 zsh" }));
    end("t1", 1);
    vi.mocked(api.createTerminal).mockRejectedValueOnce(
      new Error("Shell unavailable"),
    );
    await restartFromMenu(column);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(api.closeTerminal).not.toHaveBeenCalled();
    expect(
      within(column)
        .getByRole("button", { name: /^t1 zsh, The shell exited/ })
        .classList.contains("exited"),
    ).toBe(true);

    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() =>
      expect(column.querySelectorAll(".terminal-row")).toHaveLength(1),
    );
    expect(focusedRow()).toBeUndefined();
  });

  it("closes the new shell when its row was closed while it started", async () => {
    const column = await openTerminals(1);
    end("t1", 0);
    await within(column).findByRole(
      "button",
      { name: /^t1 zsh, The shell exited/ },
      { timeout: 2500 },
    );
    let answer: (created: api.CreatedTerminal) => void = () => {};
    vi.mocked(api.createTerminal).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    act(() => {
      void pane.restart.get("t1 zsh")?.();
    });
    // ⌘W on the ended shell closes it without asking, mid-restart.
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() =>
      expect(column.querySelectorAll(".terminal-row")).toHaveLength(0),
    );
    await act(async () => answer({ id: "t9", pid: 9 }));
    await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t9"));
    expect(column.querySelector("[data-terminal-id='t9']")).toBeNull();

    // The bookkeeping for that restart is settled with it: the next
    // terminal's restart takes its row as usual.
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    await waitFor(() =>
      expect(column.querySelectorAll(".terminal-row")).toHaveLength(1),
    );
    end("t2", 0);
    await within(column).findByRole(
      "button",
      { name: /^t2 zsh, The shell exited/ },
      { timeout: 2500 },
    );
    act(() => {
      void pane.restart.get("t2 zsh")?.();
    });
    await waitFor(() =>
      expect(
        column.querySelector(".terminal-row")?.getAttribute("data-terminal-id"),
      ).toBe("t3"),
    );
    expect(api.closeTerminal).toHaveBeenCalledWith("t2");
  });

  it("starts no shell for a Return that lands after its terminal closed, before the pane is gone", async () => {
    const column = await openTerminals(1);
    end("t1", 0);
    await within(column).findByRole(
      "button",
      { name: /^t1 zsh, The shell exited/ },
      { timeout: 2500 },
    );
    // The pane's Return, as the render before the close handed it out.
    const restart = pane.restart.get("t1 zsh");
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() =>
      expect(column.querySelectorAll(".terminal-row")).toHaveLength(0),
    );
    act(() => {
      void restart?.();
    });
    await new Promise((settle) => setTimeout(settle, 50));
    expect(api.createTerminal).toHaveBeenCalledTimes(1);
  });

  it("starts no restart for a terminal a close is under way for", async () => {
    const column = await openTerminals(1);
    end("t1", 0);
    await within(column).findByRole(
      "button",
      { name: /^t1 zsh, The shell exited/ },
      { timeout: 2500 },
    );
    vi.mocked(api.closeTerminal).mockImplementationOnce(
      () => new Promise(() => {}),
    );
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t1"));
    act(() => {
      void pane.restart.get("t1 zsh")?.();
    });
    expect(api.createTerminal).toHaveBeenCalledTimes(1);
  });

  it("restarts a ticket terminal with its key, name and chip", async () => {
    const width = Object.getOwnPropertyDescriptor(window, "innerWidth");
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1440,
    });
    try {
      withTicketLC1();
      const rail = await openApp();
      fireEvent.click(within(rail).getByRole("button", { name: "Alpha, ⌘1" }));
      const column = await screen.findByRole("navigation", { name: "Alpha" });
      fireEvent.click(
        await waitFor(() => {
          const card = document.querySelector("[data-ticket-key='LC-1']");
          if (!card) throw new Error("no card yet");
          return card;
        }),
      );
      const panel = await screen.findByRole("complementary", {
        name: "Ticket LC-1",
      });
      fireEvent.click(
        within(panel).getByRole("button", { name: "Terminal for LC-1" }),
      );
      fireEvent.click(
        within(
          screen.getByRole("menu", { name: "Terminal for LC-1" }),
        ).getByRole("menuitem", { name: "New Terminal" }),
      );
      await within(column).findByRole("button", { name: "LC-1 · Keep me" });
      end("t1", 2);
      await within(column).findByRole(
        "button",
        { name: /^LC-1 · Keep me, The shell exited with code 2/ },
        { timeout: 2500 },
      );
      act(() => {
        void pane.restart.get("LC-1 · Keep me")?.();
      });
      await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t1"));
      expect(vi.mocked(api.createTerminal).mock.calls.at(-1)?.[2]).toBe("LC-1");
      const fresh = await within(column).findByRole("button", {
        name: "LC-1 · Keep me",
      });
      expect(
        fresh.closest(".terminal-row")?.getAttribute("data-terminal-id"),
      ).toBe("t2");
      // The header still has the ticket's chip, and a second terminal for
      // the ticket still takes the next number.
      expect(
        screen.getByRole("button", { name: "Open ticket LC-1" }),
      ).toBeTruthy();
      const docked = document.querySelector(
        "aside[data-docked='true']",
      ) as HTMLElement;
      fireEvent.click(
        within(docked).getByRole("button", { name: "Terminal for LC-1" }),
      );
      fireEvent.click(
        within(
          screen.getByRole("menu", { name: "Terminal for LC-1" }),
        ).getByRole("menuitem", { name: "New Terminal" }),
      );
      await within(column).findByRole("button", { name: "LC-1 · Keep me 2" });
    } finally {
      if (width) Object.defineProperty(window, "innerWidth", width);
    }
  });
  describe("projects that move or go away (LC-291a 3.9)", () => {
    it("keeps a live shell running and in view when its folder goes, and opens no new one", async () => {
      const column = await openTerminals(1);
      loseFolder();
      await screen.findByText("Folder not found");
      expect(
        within(column).getByRole("button", { name: "t1 zsh" }),
      ).toBeTruthy();
      fireEvent.click(within(column).getByRole("button", { name: "t1 zsh" }));
      expect(screen.getByRole("group", { name: "t1 zsh" })).toBeTruthy();
      expect(
        within(column)
          .getByRole("button", {
            name: "Locate the project's folder to open a terminal",
          })
          .hasAttribute("disabled"),
      ).toBe(true);
      fireEvent.keyDown(document, { key: "t", metaKey: true });
      expect(api.createTerminal).toHaveBeenCalledTimes(1);
      expect(api.closeTerminal).not.toHaveBeenCalled();
    });

    const DEAD_3 = "The shell exited with code 3.";

    it("makes a shell that ends meanwhile dead: no Return, no Restart Shell, a banner that closes it", async () => {
      const column = await openTerminals(2);
      fireEvent.click(within(column).getByRole("button", { name: "t1 zsh" }));
      // The status region is on the page, empty, before the shell dies, so
      // the banner put into it is announced.
      const region = document.querySelector(
        ".terminal-stage:not([hidden]) .term-banner-region",
      ) as HTMLElement;
      expect(region.getAttribute("role")).toBe("status");
      expect(region.childElementCount).toBe(0);
      loseFolder();
      end("t1", 3);
      const row = await within(column).findByRole(
        "button",
        { name: `t1 zsh, ${DEAD_3}` },
        { timeout: 2500 },
      );
      expect(row.classList.contains("exited")).toBe(true);
      expect(row.querySelector(".tab-exit")?.textContent).toBe("exited 3");
      expect(row.getAttribute("title")).toBe(DEAD_3);
      expect(document.querySelector(".term-state")?.textContent).toBe(DEAD_3);
      expect(pane.restart.get("t1 zsh")).toBeUndefined();

      fireEvent.contextMenu(row);
      const menu = await screen.findByRole("menu", {
        name: "t1 zsh actions",
      });
      expect(
        within(menu)
          .getAllByRole("menuitem")
          .map((item) => item.textContent),
      ).toEqual([
        "Rename",
        "Split Vertically⌘D",
        "Split Horizontally⇧⌘D",
        "Close Terminal⌘W",
      ]);
      fireEvent.keyDown(menu, { key: "Escape" });

      const banner = region.querySelector(".term-banner") as HTMLElement;
      expect(banner.textContent).toContain(
        "This shell has ended, and its project's folder can't be found.",
      );
      fireEvent.click(
        within(banner).getByRole("button", { name: "Close Terminal" }),
      );
      await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t1"));
      await waitFor(() =>
        expect(column.querySelectorAll(".terminal-row")).toHaveLength(1),
      );
      expect(api.createTerminal).toHaveBeenCalledTimes(2);
    });

    it("offers Close Pane on a split's dead pane, which leaves its live sibling (review of 5.1)", async () => {
      const column = await openTerminals(1);
      fireEvent.keyDown(document, { key: "d", metaKey: true });
      const cells = () => [
        ...document.querySelectorAll(
          ".terminal-stage:not([hidden]) .terminal-cell",
        ),
      ];
      await waitFor(() => expect(cells()).toHaveLength(2));
      loseFolder();
      end("t2", 3);
      const deadBanner = await waitFor(
        () => {
          const found = document.querySelector(
            ".terminal-stage:not([hidden]) .term-banner",
          ) as HTMLElement | null;
          expect(found).toBeTruthy();
          return found as HTMLElement;
        },
        { timeout: 2500 },
      );
      // The banner is the dead pane's, not its live sibling's.
      expect(cells()[1].contains(deadBanner)).toBe(true);
      expect(cells()[0].querySelector(".term-banner")).toBeNull();
      expect(
        within(deadBanner).queryByRole("button", { name: "Close Terminal" }),
      ).toBeNull();
      fireEvent.click(
        within(deadBanner).getByRole("button", { name: "Close Pane" }),
      );
      await waitFor(() => expect(cells()).toHaveLength(1));
      expect(api.closeTerminal).toHaveBeenCalledExactlyOnceWith("t2");
      expect(column.querySelectorAll(".terminal-row")).toHaveLength(1);
      expect(
        document.querySelector(".terminal-stage:not([hidden]) .term-banner"),
      ).toBeNull();
    });

    it("leaves a dead shell dead once the folder is found again", async () => {
      const column = await openTerminals(1);
      loseFolder();
      end("t1", 3);
      await within(column).findByRole(
        "button",
        { name: `t1 zsh, ${DEAD_3}` },
        { timeout: 2500 },
      );
      act(() =>
        useLongClawStore.setState((state) => ({
          projects: state.projects.map((one) => ({ ...one, reachable: true })),
        })),
      );
      await screen.findByRole("button", { name: "New terminal" });
      expect(
        within(column).getByRole("button", { name: `t1 zsh, ${DEAD_3}` }),
      ).toBeTruthy();
      expect(pane.restart.get("t1 zsh")).toBeUndefined();
      // A new terminal opens as usual, in the project's root as the host
      // now has it.
      fireEvent.keyDown(document, { key: "t", metaKey: true });
      await waitFor(() =>
        expect(column.querySelectorAll(".terminal-row")).toHaveLength(2),
      );
      expect(vi.mocked(api.createTerminal).mock.calls.at(-1)?.[0]).toBe(
        "project-1",
      );
    });

    const removeFromSettings = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Project settings" }));
      fireEvent.click(screen.getByRole("menuitem", { name: /All settings/ }));
      const settings = screen.getByRole("region", { name: "Project settings" });
      fireEvent.click(
        within(settings).getByRole("tab", { name: "Danger zone" }),
      );
      fireEvent.click(
        within(settings).getByRole("button", { name: "Remove from app" }),
      );
      return screen.findByRole("dialog", {
        name: "Remove “Alpha” from LongClaw?",
      });
    };

    it("lists the live terminals Remove from app will close, then stops them all and forgets them", async () => {
      vi.mocked(api.removeProject).mockResolvedValue(undefined);
      const column = await openTerminals(3);
      summaries = summaries.map((one) =>
        one.id === "t2"
          ? { ...one, running: true, command: "npm run dev" }
          : one.id === "t3"
            ? { ...one, exited: true, exitCode: 0 }
            : one,
      );
      await within(column).findByRole(
        "button",
        { name: /^t3 zsh, The shell exited/ },
        { timeout: 2500 },
      );
      const dialog = await removeFromSettings();
      expect(dialog.textContent).toContain(
        "Project files and tickets live in the directory. You can open the project anytime later.",
      );
      expect(dialog.textContent).toContain(
        "The following active terminals will get closed:",
      );
      expect(
        within(dialog)
          .getAllByRole("listitem")
          .map((item) => item.textContent),
      ).toEqual(["t1 zsh", "npm run dev"]);

      fireEvent.click(
        within(dialog).getByRole("button", { name: "Remove from app" }),
      );
      await waitFor(() =>
        expect(api.removeProject).toHaveBeenCalledWith("project-1"),
      );
      await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledTimes(3));
      expect(
        vi
          .mocked(api.closeTerminal)
          .mock.calls.map(([id]) => id)
          .sort(),
      ).toEqual(["t1", "t2", "t3"]);
      // Its terminals went with it: opening another project shows none.
      const rail = screen.getByRole("navigation", { name: "Projects" });
      fireEvent.click(within(rail).getByRole("button", { name: /^Bravo/ }));
      const bravo = await screen.findByRole("navigation", { name: "Bravo" });
      expect(within(bravo).getByText("No terminals yet.")).toBeTruthy();
    });

    it("stops the shell a restart put in place while the removal was answering", async () => {
      let removed: () => void = () => {};
      vi.mocked(api.removeProject).mockImplementation(
        () => new Promise((resolve) => (removed = () => resolve(undefined))),
      );
      const column = await openTerminals(1);
      end("t1", 0);
      await within(column).findByRole(
        "button",
        { name: /^t1 zsh, The shell exited/ },
        { timeout: 2500 },
      );
      const dialog = await removeFromSettings();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Remove from app" }),
      );
      await waitFor(() => expect(api.removeProject).toHaveBeenCalled());
      // Return in the ended pane while the removal is still out: t2 takes
      // t1's row, and t1 is closed by the restart.
      act(() => {
        void pane.restart.get("t1 zsh")?.();
      });
      await waitFor(() =>
        expect(
          column
            .querySelector(".terminal-row")
            ?.getAttribute("data-terminal-id"),
        ).toBe("t2"),
      );
      await act(async () => removed());
      await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t2"));
      // t1 is closed once, by the restart, and not again by the removal.
      expect(
        vi.mocked(api.closeTerminal).mock.calls.filter(([id]) => id === "t1"),
      ).toHaveLength(1);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("stops a restart's new shell when the removal answers before React has drawn it", async () => {
      let removed: () => void = () => {};
      vi.mocked(api.removeProject).mockImplementation(
        () => new Promise((resolve) => (removed = () => resolve(undefined))),
      );
      const column = await openTerminals(1);
      end("t1", 0);
      await within(column).findByRole(
        "button",
        { name: /^t1 zsh, The shell exited/ },
        { timeout: 2500 },
      );
      let started: (created: api.CreatedTerminal) => void = () => {};
      vi.mocked(api.createTerminal).mockImplementationOnce(
        () => new Promise((resolve) => (started = resolve)),
      );
      const dialog = await removeFromSettings();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Remove from app" }),
      );
      await waitFor(() => expect(api.removeProject).toHaveBeenCalled());
      act(() => {
        void pane.restart.get("t1 zsh")?.();
      });
      await waitFor(() => expect(api.createTerminal).toHaveBeenCalledTimes(2));
      // Both answers in one batch: the restart swaps t9 in, and the removal
      // runs before anything is rendered or any effect has run.
      await act(async () => {
        started({ id: "t9", pid: 9 });
        removed();
      });
      await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t9"));
      expect(
        vi.mocked(api.closeTerminal).mock.calls.filter(([id]) => id === "t1"),
      ).toHaveLength(1);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("stops nothing when the removal itself fails", async () => {
      vi.mocked(api.removeProject).mockRejectedValue(new Error("No registry"));
      await openTerminals(1);
      const dialog = await removeFromSettings();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Remove from app" }),
      );
      await waitFor(() => expect(api.removeProject).toHaveBeenCalled());
      expect(await screen.findByRole("alert")).toBeTruthy();
      expect(api.closeTerminal).not.toHaveBeenCalled();
    });

    it("closes a shell that was starting when its project was removed", async () => {
      vi.mocked(api.removeProject).mockResolvedValue(undefined);
      await openTerminals(0);
      let answer: (created: api.CreatedTerminal) => void = () => {};
      vi.mocked(api.createTerminal).mockImplementationOnce(
        () => new Promise((resolve) => (answer = resolve)),
      );
      fireEvent.keyDown(document, { key: "t", metaKey: true });
      const dialog = await removeFromSettings();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Remove from app" }),
      );
      await waitFor(() =>
        expect(api.removeProject).toHaveBeenCalledWith("project-1"),
      );
      await act(async () => answer({ id: "t7", pid: 7 }));
      await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t7"));
    });

    it("lists and stops an unreachable project's live shells from its own Remove from app", async () => {
      vi.mocked(api.removeProject).mockResolvedValue(undefined);
      const column = await openTerminals(1);
      loseFolder();
      fireEvent.click(within(column).getByRole("button", { name: "Board" }));
      fireEvent.click(
        await screen.findByRole("button", { name: "Remove from app" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Remove “Alpha” from LongClaw?",
      });
      expect(
        within(dialog)
          .getAllByRole("listitem")
          .map((item) => item.textContent),
      ).toEqual(["t1 zsh"]);
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Remove from app" }),
      );
      await waitFor(() => expect(api.closeTerminal).toHaveBeenCalledWith("t1"));
    });
  });
});

describe("an agent's status, the rail's count and live.needs (LC-291a 6.2)", () => {
  let summaries: api.TerminalSummary[];
  const summary = (id: string): api.TerminalSummary => ({
    id,
    exited: false,
    title: null,
    cwd: `/tmp/${id}`,
    command: `${id} zsh`, // its own, so the names (19.3: the command alone) differ
    running: false,
    exitCode: null,
    agent: null,
  });
  /** What `id`'s agent's hook last told the host. */
  const report = (id: string, agent: api.TerminalAgent | null) => {
    summaries = summaries.map((one) =>
      one.id === id ? { ...one, running: agent !== null, agent } : one,
    );
  };
  beforeEach(() => {
    let created = 0;
    summaries = [];
    vi.mocked(api.createTerminal).mockImplementation(async () => {
      created += 1;
      summaries = [...summaries, summary(`t${created}`)];
      return { id: `t${created}`, pid: created };
    });
    vi.mocked(api.listTerminals).mockImplementation(async () => summaries);
  });

  async function openTerminals(count: number) {
    const rail = await openApp();
    fireEvent.click(within(rail).getByRole("button", { name: "Alpha, ⌘1" }));
    const column = await screen.findByRole("navigation", { name: "Alpha" });
    for (let made = 1; made <= count; made += 1) {
      fireEvent.keyDown(document, { key: "t", metaKey: true });
      await waitFor(() =>
        expect(column.querySelectorAll(".terminal-row")).toHaveLength(made),
      );
    }
    await within(column).findByRole(
      "button",
      { name: `t${count} zsh` },
      { timeout: 2500 },
    );
    return { rail, column };
  }

  it("rings the row, counts it on the rail and says so once", async () => {
    const { rail, column } = await openTerminals(2);
    report("t1", { agent: "claude", status: "needsYou" });
    const row = await within(column).findByRole(
      "button",
      { name: "t1 zsh, Claude Code needs your input" },
      { timeout: 2500 },
    );
    expect(row.classList.contains("needs")).toBe(true);
    expect(row.querySelector(".term-mark.needs")).not.toBeNull();
    expect(row.getAttribute("title")).toBe("Claude Code needs your input");
    const tile = within(rail).getByRole("button", {
      name: "Alpha, ⌘1, 1 waiting for you",
    });
    expect(tile.querySelector(".rail-badge")?.textContent).toBe("1");
    const said = await screen.findByText(
      "t1 zsh: Claude Code needs your input",
    );
    expect(said.closest("[aria-live='polite']")).not.toBeNull();

    // Prompted again: it works, and the bell, the wash and the count go.
    report("t1", { agent: "claude", status: "working" });
    const working = await within(column).findByRole(
      "button",
      { name: "t1 zsh, Claude Code is working" },
      { timeout: 2500 },
    );
    expect(working.classList.contains("needs")).toBe(false);
    expect(working.querySelector(".term-mark.working")).not.toBeNull();
    expect(
      within(rail)
        .getByRole("button", { name: "Alpha, ⌘1" })
        .querySelector(".rail-badge"),
    ).toBeNull();
  });

  it("marks the header, and leaves no mark once the agent has quit", async () => {
    const { column } = await openTerminals(1);
    report("t1", { agent: "codex", status: "done" });
    await within(column).findByRole(
      "button",
      { name: "t1 zsh, Codex is done" },
      { timeout: 2500 },
    );
    const header = document.querySelector(".terminal-header")!;
    expect(header.querySelector(".term-mark.done")).not.toBeNull();
    expect(header.querySelector(".term-state")?.textContent).toBe(
      "Codex is done",
    );
    // Codex quit without a session end: the shell is back at its prompt.
    summaries = summaries.map((one) => ({ ...one, running: false }));
    await within(column).findByRole(
      "button",
      { name: "t1 zsh" },
      { timeout: 2500 },
    );
    expect(header.querySelector(".term-mark")).toBeNull();
  });
});

/**
 * LC-279b 3.1 (spec D9, :96-99): open a terminal tab, ⌘Q, relaunch. ⌘Q is the
 * platform's quit, which leaves the shells with the host, so a quit here is
 * the app going and the host staying: the page is unmounted, and the next
 * launch is a fresh `App` reading back the store document the last one wrote
 * and asking a host that still holds every shell it had. Nothing is seeded by
 * hand: each case opens, selects, closes or ends through the app, and the
 * relaunch reads only what that run left on disk.
 */
describe("a restart puts back the terminal tab it was on (LC-279b 3.1, D9)", () => {
  /** The host, which outlives every launch in a case. */
  let held: api.TerminalSummary[];
  const shell = (id: string): api.TerminalSummary => ({
    id,
    exited: false,
    title: null,
    cwd: "/tmp/Alpha",
    command: `${id} zsh`,
    running: false,
    exitCode: null,
    agent: null,
  });

  beforeEach(() => {
    held = [];
    let made = 0;
    pane.restart.clear();
    vi.mocked(api.readTerminalStore).mockResolvedValue({
      version: 1,
      projects: {},
    });
    vi.mocked(api.createTerminal).mockImplementation(async () => {
      made += 1;
      held = [...held, shell(`t${made}`)];
      return { id: `t${made}`, pid: made };
    });
    vi.mocked(api.listTerminals).mockImplementation(async () => held);
    vi.mocked(api.closeTerminal).mockImplementation(async (id) => {
      held = held.filter((one) => one.id !== id);
    });
  });

  /** A launch: Alpha, the first reachable project, opens with no click. */
  async function launch() {
    render(<App />);
    return screen.findByRole("navigation", { name: "Alpha" });
  }

  const rows = (column: HTMLElement) =>
    [...column.querySelectorAll<HTMLElement>(".terminal-row")].map(
      (row) => row.dataset.terminalId,
    );
  const boardShowing = (column: HTMLElement) =>
    within(column)
      .getByRole("button", { name: "Board" })
      .getAttribute("aria-current") === "page";

  /**
   * ⌘T, done once the new row is the selected tab and the effects of that
   * render have run. A chord pressed before then (⌘W) reaches a key handler
   * that still has no terminal selected, and is dropped: the row can say
   * `aria-current` a moment before the handler is re-registered (review
   * round 1 of 3.1).
   */
  async function newTerminal(column: HTMLElement) {
    const before = column.querySelectorAll(".terminal-row").length;
    fireEvent.keyDown(document, { key: "t", metaKey: true });
    await waitFor(() => {
      const made = column.querySelectorAll(".terminal-row");
      expect(made).toHaveLength(before + 1);
      expect(
        made[before].querySelector(".tab-link")?.getAttribute("aria-current"),
      ).toBe("page");
    });
    await act(async () => {});
  }

  /**
   * ⌘Q and a launch: the store document this run wrote last is all the next
   * one reads. Only this process's state is dropped; the host's `held`
   * carries over.
   */
  async function quitAndRelaunch() {
    // Every write the run owed has been handed over.
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    const last = vi.mocked(api.writeTerminalStore).mock.lastCall?.[0];
    expect(last).toBeDefined();
    cleanup();
    useLongClawStore.setState(useLongClawStore.getInitialState(), true);
    resetMutations();
    resetDevicePreferences();
    vi.mocked(api.writeTerminalStore).mockClear();
    vi.mocked(api.createTerminal).mockClear();
    vi.mocked(api.readTerminalStore).mockResolvedValue(last!);
    return { written: last!, column: await launch() };
  }

  it("reattaches the tab it was on and shows it, not Board", async () => {
    const before = await launch();
    await newTerminal(before);
    await newTerminal(before);
    // Back to the first, so the tab is the one picked, not the newest.
    fireEvent.click(within(before).getByRole("button", { name: "t1 zsh" }));
    await waitFor(() =>
      expect(
        within(before)
          .getByRole("button", { name: "t1 zsh" })
          .getAttribute("aria-current"),
      ).toBe("page"),
    );

    const { written, column } = await quitAndRelaunch();

    expect(written.projects["project-1"]?.selected).toBe("t1");
    await waitFor(() => expect(rows(column)).toEqual(["t1", "t2"]));
    const tab = await within(column).findByRole(
      "button",
      { name: "t1 zsh" },
      { timeout: 2500 },
    );
    await waitFor(() => expect(tab.getAttribute("aria-current")).toBe("page"));
    expect(boardShowing(column)).toBe(false);
    // Its pane is the one mounted active, which is what has the real pane
    // focus itself on open; the other is mounted behind it.
    await waitFor(() =>
      expect(screen.getByRole("group", { name: "t1 zsh" }).dataset.active).toBe(
        "true",
      ),
    );
    expect(
      screen.getByRole("group", { name: "t2 zsh", hidden: true }).dataset
        .active,
    ).toBe("false");
    // Reattached, not started again: the host still held both.
    expect(api.createTerminal).not.toHaveBeenCalled();
  });

  it("opens on Board when the terminal was closed before the quit", async () => {
    const before = await launch();
    await newTerminal(before);
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(rows(before)).toEqual([]));

    const { written, column } = await quitAndRelaunch();

    expect(written.projects["project-1"]?.terminals ?? []).toEqual([]);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(rows(column)).toEqual([]);
    expect(boardShowing(column)).toBe(true);
    expect(screen.queryByRole("group", { name: "t1 zsh" })).toBeNull();
    expect(api.createTerminal).not.toHaveBeenCalled();
  });

  it("reopens a tab whose shell ended in its ended state, not on Board", async () => {
    const before = await launch();
    await newTerminal(before);
    held = held.map((one) =>
      one.id === "t1" ? { ...one, exited: true, exitCode: 3 } : one,
    );
    const ENDED =
      "The shell exited with code 3. Press Return to start a new one.";
    await within(before).findByRole(
      "button",
      { name: `t1 zsh, ${ENDED}` },
      { timeout: 2500 },
    );

    const { written, column } = await quitAndRelaunch();

    expect(written.projects["project-1"]?.selected).toBe("t1");
    const tab = await within(column).findByRole(
      "button",
      { name: `t1 zsh, ${ENDED}` },
      { timeout: 2500 },
    );
    expect(tab.getAttribute("aria-current")).toBe("page");
    expect(tab.classList.contains("exited")).toBe(true);
    expect(boardShowing(column)).toBe(false);
    await waitFor(() =>
      expect(document.querySelector(".term-state")?.textContent).toBe(ENDED),
    );
    // Its Return still offers the new shell LC-291a's ended state does.
    expect(pane.restart.get("t1 zsh")).toBeDefined();
    // Kept as it ended: nothing started in its place on the way back.
    expect(api.createTerminal).not.toHaveBeenCalled();
  });
});

/**
 * LC-279b 3.2 (spec D8, D9): a restart that brings back a terminal tab also
 * brings back the panel Board had open under it. The restore waits for both
 * the project's first snapshot and the terminal store's read, in either
 * order, then sets Board's panel without `selectTab`, so the terminal stays
 * showing and keeps focus. Whatever the person does first before the snapshot
 * — a new terminal, a dialog of the terminals' own — cancels it and clears
 * the record, as the palette and settings already do.
 */
describe("Board's panel behind a restored terminal tab (LC-279b 3.2, D8, D9)", () => {
  /** The host, which kept t1 across the quit. */
  let held: api.TerminalSummary[];
  /** The preferences document, as the last write left it. */
  let preferences: Record<string, unknown>;
  const shell = (id: string, running = false): api.TerminalSummary => ({
    id,
    exited: false,
    title: null,
    cwd: "/tmp/Alpha",
    command: `${id} zsh`,
    running,
    exitCode: null,
    agent: null,
  });
  /** What the last launch left: Alpha on t1's tab. */
  const stored: TerminalStoreDocument = {
    version: 1,
    projects: {
      "project-1": {
        selected: "t1",
        terminals: [
          {
            id: "t1",
            name: null,
            ticket: null,
            ticketName: null,
            dead: false,
            layout: { kind: "pane", id: "t1" },
          },
        ],
      },
    },
  };
  function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((settle) => (resolve = settle));
    return { promise, resolve };
  }

  beforeEach(async () => {
    useLongClawStore.setState(useLongClawStore.getInitialState(), true);
    held = [shell("t1")];
    let made = 1;
    preferences = {
      activeProjectId: "project-1",
      projectWorkspaces: { "project-1": { openTicketId: "id-LC-1" } },
    };
    vi.mocked(api.readPreferences).mockImplementation(async () => ({
      ...preferences,
    }));
    vi.mocked(api.writePreferences).mockImplementation(async (document) => {
      preferences = document as Record<string, unknown>;
    });
    resetDevicePreferences();
    await restoreDevicePreferences();
    withTicketLC1();
    vi.mocked(api.readTerminalStore).mockResolvedValue(stored);
    vi.mocked(api.listTerminals).mockImplementation(async () => held);
    vi.mocked(api.createTerminal).mockImplementation(async () => {
      made += 1;
      held = [...held, shell(`t${made}`)];
      return { id: `t${made}`, pid: made };
    });
  });

  const column = () => screen.getByRole("navigation", { name: "Alpha" });
  const tabOf = (name: string) =>
    within(column()).getByRole("button", { name });
  const boardShowing = () =>
    within(column())
      .getByRole("button", { name: "Board" })
      .getAttribute("aria-current") === "page";
  /** Board's panel on LC-1, mounted whether or not its tab is showing (a
   *  hidden element has no accessible name to find it by). */
  const panel = () =>
    document.querySelector<HTMLElement>('aside[aria-label="Ticket LC-1"]');
  const recorded = () =>
    (
      preferences.projectWorkspaces as
        Record<string, { openTicketId?: string }> | undefined
    )?.["project-1"]?.openTicketId;
  /** Long enough for `App`'s 150ms coalescing to hand a write over. */
  const settle = () =>
    act(() => new Promise((resolve) => setTimeout(resolve, 200)));

  /** The snapshot, held back until the case answers it. */
  function holdSnapshot() {
    const answer = vi.mocked(api.openProject).getMockImplementation()!;
    const gate = deferred<void>();
    vi.mocked(api.openProject).mockImplementation(async (projectId) => {
      await gate.promise;
      return answer(projectId);
    });
    return () => act(async () => gate.resolve());
  }
  /** The store's read, held back until the case answers it. */
  function holdStoreRead() {
    const gate = deferred<void>();
    vi.mocked(api.readTerminalStore).mockImplementation(async () => {
      await gate.promise;
      return stored;
    });
    return () => act(async () => gate.resolve());
  }

  /** t1 is showing, Board's panel is set behind it, and focus is the pane's. */
  async function expectPanelBehindTerminal() {
    await screen.findByRole("navigation", { name: "Alpha" });
    const tab = await within(column()).findByRole(
      "button",
      { name: "t1 zsh" },
      { timeout: 2500 },
    );
    await waitFor(() => expect(tab.getAttribute("aria-current")).toBe("page"));
    await waitFor(() => expect(panel()).not.toBeNull());
    await settle();
    expect(boardShowing()).toBe(false);
    expect(tab.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("group", { name: "t1 zsh" }).dataset.active).toBe(
      "true",
    );
    // Board's panel is mounted hidden, and does not take focus on open.
    expect(panel()!.hidden).toBe(true);
    expect(panel()!.dataset.focusOnOpen).toBe("false");
    expect(panel()!.contains(document.activeElement)).toBe(false);
    // Nothing moved the tab: the restore never called `selectTab`.
    expect(lifecycle.selectTab).not.toHaveBeenCalled();
    // The record stays: it is still what is open.
    expect(recorded()).toBe("id-LC-1");

    fireEvent.click(within(column()).getByRole("button", { name: "Board" }));
    await waitFor(() => expect(boardShowing()).toBe(true));
    const shown = screen.getByRole("complementary", { name: "Ticket LC-1" });
    expect(shown.hidden).toBe(false);
  }

  it("sets Board's panel behind the restored tab, which keeps focus", async () => {
    render(<App />);
    await expectPanelBehindTerminal();
  });

  it.each([
    ["the store read lands first", "store"],
    // 9.50, 9.52: the store read lands after the first snapshot.
    ["the store read lands after the snapshot", "snapshot"],
  ])("waits for both when %s", async (_name, first) => {
    const answerSnapshot = holdSnapshot();
    const answerStore = holdStoreRead();
    render(<App />);
    await waitFor(() => expect(api.openProject).toHaveBeenCalled());
    await waitFor(() => expect(api.readTerminalStore).toHaveBeenCalled());

    if (first === "store") {
      await answerStore();
      await settle();
      // The tab is back, and nothing is opened before the rows arrive.
      expect(panel()).toBeNull();
      await answerSnapshot();
    } else {
      await answerSnapshot();
      await waitFor(() =>
        expect(useLongClawStore.getState().generation).toBe(1),
      );
      await settle();
      // The rows are here, but which tab shows is not known yet.
      expect(panel()).toBeNull();
      await answerStore();
    }

    await expectPanelBehindTerminal();
  });

  it("is cancelled by a new terminal before the snapshot, and clears the record (9.48)", async () => {
    const answerSnapshot = holdSnapshot();
    render(<App />);
    const tab = await within(
      await screen.findByRole("navigation", { name: "Alpha" }),
    ).findByRole("button", { name: "t1 zsh" }, { timeout: 2500 });
    await waitFor(() => expect(tab.getAttribute("aria-current")).toBe("page"));
    await act(async () => {});

    fireEvent.keyDown(document, { key: "t", metaKey: true });
    await waitFor(() =>
      expect(tabOf("t2 zsh").getAttribute("aria-current")).toBe("page"),
    );
    await answerSnapshot();
    await waitFor(() => expect(useLongClawStore.getState().generation).toBe(1));
    await settle();

    expect(panel()).toBeNull();
    expect(tabOf("t2 zsh").getAttribute("aria-current")).toBe("page");
    await waitFor(() => expect(recorded()).toBeUndefined());
  });

  it.each([
    [
      "⌥⌘Q's warning (9.51)",
      { key: "œ", code: "KeyQ", metaKey: true, altKey: true },
      "Quit and stop all terminals?",
    ],
    ["⌘W's warning (9.51)", { key: "w", metaKey: true }, "Close “t1 zsh”?"],
  ])(
    "is cancelled by %s before the snapshot, and clears the record",
    async (_name, chord, dialogName) => {
      held = [shell("t1", true)];
      const answerSnapshot = holdSnapshot();
      render(<App />);
      // Running, so its name says so.
      const tab = await within(
        await screen.findByRole("navigation", { name: "Alpha" }),
      ).findByRole("button", { name: /^t1 zsh/ }, { timeout: 2500 });
      await waitFor(() =>
        expect(tab.getAttribute("aria-current")).toBe("page"),
      );
      // The host has said what runs, which is what the warnings list.
      await waitFor(() => expect(api.listTerminals).toHaveBeenCalled());
      await act(async () => {});

      fireEvent.keyDown(document, chord);
      const dialog = await screen.findByRole("dialog", { name: dialogName });
      await answerSnapshot();
      await waitFor(() =>
        expect(useLongClawStore.getState().generation).toBe(1),
      );
      await settle();

      expect(panel()).toBeNull();
      expect(dialog.isConnected).toBe(true);
      await waitFor(() => expect(recorded()).toBeUndefined());
    },
  );

  it("is cancelled by Restart Terminals' warning before the snapshot, and clears the record (9.51)", async () => {
    const handoverFailed = (
      ipcContractJson as unknown as {
        terminalErrors: { handoverFailed: AppError };
      }
    ).terminalErrors.handoverFailed;
    vi.mocked(api.listTerminals).mockRejectedValue(handoverFailed);
    const answerSnapshot = holdSnapshot();
    render(<App />);
    const notice = await screen.findByRole(
      "button",
      { name: "Restart Terminals" },
      { timeout: 2500 },
    );
    fireEvent.click(notice);
    const dialog = await screen.findByRole("dialog");
    await answerSnapshot();
    await waitFor(() => expect(useLongClawStore.getState().generation).toBe(1));
    await settle();

    expect(panel()).toBeNull();
    expect(dialog.isConnected).toBe(true);
    await waitFor(() => expect(recorded()).toBeUndefined());
  });
});

/**
 * LC-279b 3.3 (spec D7, D9): the dock is recorded as `dockedTicketId` while a
 * ticket is docked, and a restart docks it again beside the restored terminal
 * tab when the window is wide enough to dock, by Board's panel's rule. Below
 * that width, with Board showing, or for a ticket that is gone, archived or
 * unreadable (9.14) it is not docked and the field is cleared. When it names
 * the ticket Board's panel names, the dock wins and Board's panel stays
 * closed. A release build never consults it (`App.test.tsx`).
 */
describe("the dock beside a restored terminal tab (LC-279b 3.3, D7, D9)", () => {
  let held: api.TerminalSummary[];
  let preferences: Record<string, unknown>;
  let width: PropertyDescriptor | undefined;
  const shell = (id: string): api.TerminalSummary => ({
    id,
    exited: false,
    title: null,
    cwd: "/tmp/Alpha",
    command: `${id} zsh`,
    running: false,
    exitCode: null,
    agent: null,
  });
  /** What the last launch left: Alpha on t1's tab. */
  const onTerminal: TerminalStoreDocument = {
    version: 1,
    projects: {
      "project-1": {
        selected: "t1",
        terminals: [
          {
            id: "t1",
            name: null,
            ticket: null,
            ticketName: null,
            dead: false,
            layout: { kind: "pane", id: "t1" },
          },
        ],
      },
    },
  };
  /** The same terminal, with Board the tab that was showing. */
  const onBoard: TerminalStoreDocument = {
    version: 1,
    projects: {
      "project-1": { ...onTerminal.projects["project-1"]!, selected: null },
    },
  };
  function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((settle) => (resolve = settle));
    return { promise, resolve };
  }
  const setWidth = (value: number) =>
    Object.defineProperty(window, "innerWidth", { configurable: true, value });

  /** The document a quit left, read back as `src/main.tsx` reads it. */
  async function quitWith(
    workspace: Record<string, unknown>,
    store = onTerminal,
  ) {
    preferences = {
      activeProjectId: "project-1",
      projectWorkspaces: { "project-1": workspace },
    };
    resetDevicePreferences();
    await restoreDevicePreferences();
    vi.mocked(api.readTerminalStore).mockResolvedValue(store);
  }

  beforeEach(() => {
    useLongClawStore.setState(useLongClawStore.getInitialState(), true);
    width = Object.getOwnPropertyDescriptor(window, "innerWidth");
    setWidth(1440);
    held = [shell("t1")];
    pane.focus.mockClear();
    preferences = {};
    vi.mocked(api.readPreferences).mockImplementation(async () => ({
      ...preferences,
    }));
    vi.mocked(api.writePreferences).mockImplementation(async (document) => {
      preferences = document as Record<string, unknown>;
    });
    withTicketLC1();
    vi.mocked(api.listTerminals).mockImplementation(async () => held);
    vi.mocked(api.closeTerminal).mockImplementation(async (id) => {
      held = held.filter((one) => one.id !== id);
    });
  });
  afterEach(() => {
    if (width) Object.defineProperty(window, "innerWidth", width);
  });

  const column = () => screen.getByRole("navigation", { name: "Alpha" });
  const boardShowing = () =>
    within(column())
      .getByRole("button", { name: "Board" })
      .getAttribute("aria-current") === "page";
  const panels = (key: string) => [
    ...document.querySelectorAll<HTMLElement>(
      `aside[aria-label="Ticket ${key}"]`,
    ),
  ];
  const workspace = () =>
    (
      preferences.projectWorkspaces as
        Record<string, Record<string, unknown>> | undefined
    )?.["project-1"] ?? {};
  /** Long enough for `App`'s 150ms coalescing to hand a write over. */
  const settle = () =>
    act(() => new Promise((resolve) => setTimeout(resolve, 200)));

  /** A launch, done once t1's tab is back and the snapshot is in hand. */
  async function launchOnTerminal() {
    render(<App />);
    const tab = await within(
      await screen.findByRole("navigation", { name: "Alpha" }),
    ).findByRole("button", { name: "t1 zsh" }, { timeout: 2500 });
    await waitFor(() => expect(tab.getAttribute("aria-current")).toBe("page"));
    await waitFor(() => expect(useLongClawStore.getState().generation).toBe(1));
    await settle();
    return tab;
  }

  it("records the docked ticket as it is docked and undocked, and docking Board's ticket clears Board's record (9.44)", async () => {
    await quitWith({});
    await launchOnTerminal();
    // Board's panel on LC-1, then back to the terminal and dock LC-1.
    fireEvent.click(within(column()).getByRole("button", { name: "Board" }));
    await waitFor(() => expect(boardShowing()).toBe(true));
    fireEvent.click(document.querySelector("[data-ticket-key='LC-1']")!);
    await screen.findByRole("complementary", { name: "Ticket LC-1" });
    await settle();
    expect(workspace().openTicketId).toBe("id-LC-1");

    fireEvent.click(within(column()).getByRole("button", { name: "t1 zsh" }));
    await waitFor(() => expect(boardShowing()).toBe(false));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Dock LC-1" }));
    const docked = await screen.findByRole("complementary", {
      name: "Ticket LC-1",
    });
    expect(docked.dataset.docked).toBe("true");
    await settle();
    // One ticket, one panel: Board's went, and so did what it would reopen.
    expect(panels("LC-1")).toHaveLength(1);
    expect(workspace().dockedTicketId).toBe("id-LC-1");
    expect(workspace().openTicketId).toBeUndefined();

    fireEvent.click(
      within(docked).getByRole("button", { name: "Close panel" }),
    );
    await waitFor(() => expect(panels("LC-1")).toHaveLength(0));
    await settle();
    expect(workspace().dockedTicketId).toBeUndefined();
    expect(workspace().openTicketId).toBeUndefined();
  });

  it("drops what a narrowing window undocks", async () => {
    await quitWith({});
    await launchOnTerminal();
    fireEvent.click(screen.getByRole("button", { name: "Dock LC-1" }));
    await screen.findByRole("complementary", { name: "Ticket LC-1" });
    await settle();
    expect(workspace().dockedTicketId).toBe("id-LC-1");

    setWidth(760);
    fireEvent(window, new Event("resize"));
    await waitFor(() => expect(panels("LC-1")).toHaveLength(0));
    await settle();
    expect(workspace().dockedTicketId).toBeUndefined();
  });

  it("docks it again beside the restored tab on a wide window, which keeps focus", async () => {
    await quitWith({ openTicketId: "id-LC-1", dockedTicketId: "id-LC-2" });
    await launchOnTerminal();

    const dock = await screen.findByRole("complementary", {
      name: "Ticket LC-2",
    });
    expect(dock.dataset.docked).toBe("true");
    expect(dock.hidden).toBe(false);
    // Beside the terminal, which keeps focus: the dock does not take it.
    expect(dock.dataset.focusOnOpen).toBe("false");
    expect(dock.contains(document.activeElement)).toBe(false);
    expect(boardShowing()).toBe(false);
    expect(screen.getByRole("group", { name: "t1 zsh" }).dataset.active).toBe(
      "true",
    );
    expect(lifecycle.selectTab).not.toHaveBeenCalled();
    // Board's panel is back behind the tab, as 3.2 restores it.
    const board = panels("LC-1");
    expect(board).toHaveLength(1);
    expect(board[0].hidden).toBe(true);
    expect(board[0].dataset.docked).toBe("false");
    // Both records stay: both are still what is open.
    expect(workspace().dockedTicketId).toBe("id-LC-2");
    expect(workspace().openTicketId).toBe("id-LC-1");
  });

  it("waits for the snapshot to dock, which arrives after the store read", async () => {
    await quitWith({ dockedTicketId: "id-LC-2" });
    const answer = vi.mocked(api.openProject).getMockImplementation()!;
    const gate = deferred<void>();
    vi.mocked(api.openProject).mockImplementation(async (projectId) => {
      await gate.promise;
      return answer(projectId);
    });
    render(<App />);
    const tab = await within(
      await screen.findByRole("navigation", { name: "Alpha" }),
    ).findByRole("button", { name: "t1 zsh" }, { timeout: 2500 });
    await waitFor(() => expect(tab.getAttribute("aria-current")).toBe("page"));
    await settle();
    expect(panels("LC-2")).toHaveLength(0);

    await act(async () => gate.resolve());
    const dock = await screen.findByRole("complementary", {
      name: "Ticket LC-2",
    });
    expect(dock.dataset.docked).toBe("true");
  });

  it.each([
    ["a narrow window", 760, onTerminal],
    ["Board showing", 1440, onBoard],
  ])(
    "does not dock with %s, and clears the field",
    async (_name, wide, store) => {
      setWidth(wide);
      await quitWith({ dockedTicketId: "id-LC-2" }, store);
      render(<App />);
      await screen.findByRole("navigation", { name: "Alpha" });
      await waitFor(() =>
        expect(useLongClawStore.getState().generation).toBe(1),
      );
      await waitFor(() =>
        expect(
          document.querySelectorAll(".terminal-row").length,
        ).toBeGreaterThan(0),
      );
      await settle();

      expect(panels("LC-2")).toHaveLength(0);
      expect(document.querySelector(".has-docked-ticket")).toBeNull();
      await waitFor(() => expect(workspace().dockedTicketId).toBeUndefined());
    },
  );

  it("restores Board's panel behind the tab on a narrow window, but not the dock", async () => {
    setWidth(760);
    await quitWith({ openTicketId: "id-LC-1", dockedTicketId: "id-LC-2" });
    await launchOnTerminal();

    await waitFor(() => expect(panels("LC-1")).toHaveLength(1));
    expect(panels("LC-1")[0].hidden).toBe(true);
    expect(panels("LC-2")).toHaveLength(0);
    await waitFor(() => expect(workspace().dockedTicketId).toBeUndefined());
    expect(workspace().openTicketId).toBe("id-LC-1");
  });

  it("docks the ticket when Board's panel names the same one, and Board's panel stays closed", async () => {
    await quitWith({ openTicketId: "id-LC-1", dockedTicketId: "id-LC-1" });
    await launchOnTerminal();

    const dock = await screen.findByRole("complementary", {
      name: "Ticket LC-1",
    });
    expect(dock.dataset.docked).toBe("true");
    await settle();
    // One ticket, one panel.
    expect(panels("LC-1")).toHaveLength(1);
    expect(workspace().dockedTicketId).toBe("id-LC-1");
    expect(workspace().openTicketId).toBeUndefined();

    fireEvent.click(within(column()).getByRole("button", { name: "Board" }));
    await waitFor(() => expect(boardShowing()).toBe(true));
    expect(document.querySelector(".ticket-panel:not([hidden])")).toBeNull();
    expect(
      panels("LC-1").filter((one) => one.dataset.docked === "false"),
    ).toHaveLength(0);
  });

  it.each([
    ["deleted", "id-LC-9"],
    ["archived", "id-LC-3"],
    ["unreadable", "id-LC-4"],
  ])(
    "does not dock a %s ticket, and clears the field (9.14)",
    async (_kind, id) => {
      const row = withTicketLC1();
      vi.mocked(api.openProject).mockImplementation(async (projectId) => ({
        project: registry.find((candidate) => candidate.id === projectId)!,
        tickets:
          projectId === "project-1"
            ? [
                row,
                {
                  ...row,
                  key: "LC-3",
                  id: "id-LC-3",
                  status: "done",
                  archivedAt: "2026-08-02T09:00:00Z",
                },
                {
                  state: "degraded",
                  key: "LC-4",
                  contentHash: "hash-LC-4",
                  relativePath: ".longclaw/tickets/LC-4/ticket.md",
                  byteLength: 12,
                  readOnly: false,
                  diagnostic: { code: "parse_failed", message: "bad" },
                },
              ]
            : [],
        generation: 1,
        rebuiltInMs: 1,
        sequence: 1,
      }));
      await quitWith({ dockedTicketId: id });
      await launchOnTerminal();

      expect(document.querySelector(".ticket-panel")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      await waitFor(() => expect(workspace()).toEqual({}));
    },
  );

  it("is cancelled by closing an idle shell before the snapshot, and clears the record (9.56)", async () => {
    await quitWith({ openTicketId: "id-LC-1", dockedTicketId: "id-LC-2" });
    const answer = vi.mocked(api.openProject).getMockImplementation()!;
    const gate = deferred<void>();
    vi.mocked(api.openProject).mockImplementation(async (projectId) => {
      await gate.promise;
      return answer(projectId);
    });
    render(<App />);
    const tab = await within(
      await screen.findByRole("navigation", { name: "Alpha" }),
    ).findByRole("button", { name: "t1 zsh" }, { timeout: 2500 });
    await waitFor(() => expect(tab.getAttribute("aria-current")).toBe("page"));
    await waitFor(() => expect(api.listTerminals).toHaveBeenCalled());
    await act(async () => {});

    // Idle, so it closes with no warning, and the tab falls to Board.
    fireEvent.keyDown(document, { key: "w", metaKey: true });
    await waitFor(() => expect(boardShowing()).toBe(true));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => gate.resolve());
    await waitFor(() => expect(useLongClawStore.getState().generation).toBe(1));
    await settle();

    expect(document.querySelector(".ticket-panel")).toBeNull();
    await waitFor(() => expect(workspace()).toEqual({}));
  });
});
