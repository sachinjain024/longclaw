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
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import * as api from "./api";
import { resetDevicePreferences } from "./devicePreferences";
import { NO_PROPERTIES } from "./properties";
import { resetMutations } from "./mutations";
import type { ProjectReference } from "./types";

vi.mock("./features", () => ({ TERMINALS: true }));

vi.mock("./api", () => ({
  checkForUpdate: vi.fn(),
  commandLineStatus: vi.fn(),
  folderHoldsProject: vi.fn(),
  homeDir: vi.fn(),
  listProjects: vi.fn(),
  listenForProjectEvents: vi.fn(),
  moveProjectAfter: vi.fn(),
  openProject: vi.fn(),
  readPreferences: vi.fn(),
  reportVisibleUi: vi.fn(),
  starCount: vi.fn(),
  updateStatus: vi.fn(),
  writePreferences: vi.fn(),
}));

afterEach(() => {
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
    expect(document.querySelector(".project-section")).toBeNull();
    expect(screen.queryByRole("button", { name: /menu$/ })).toBeNull();
    expect(
      within(rail)
        .getAllByRole("button")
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
        .map((tile) => tile.getAttribute("aria-label")),
    ).toEqual(["Bravo, ⌘1", "Alpha, ⌘2", "Charlie, ⌘3"]);
    fireEvent.keyDown(document, { key: "2", metaKey: true });
    expect(api.openProject).toHaveBeenCalledWith("project-1");
  });
});
