// @vitest-environment jsdom

/**
 * The project rail (LC-291a 1.1): one flat list of square tiles in the
 * registry's order, each in its own project's theme, one Tab stop with the
 * arrow keys between tiles, and no menu of its own.
 */

import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { projectInitial } from "./projectDisplay";
import { NO_PROPERTIES } from "./properties";
import { ProjectRail } from "./ProjectRail";
import type { ProjectReference } from "./types";

afterEach(cleanup);

function project(
  id: string,
  name: string,
  extra: Partial<ProjectReference> = {},
): ProjectReference {
  return {
    id,
    name,
    rootPath: `/Users/me/${id}`,
    key: id.toUpperCase(),
    theme: "clay",
    starred: false,
    reachable: true,
    order: 0,
    labels: {},
    properties: NO_PROPERTIES,
    ...extra,
  };
}

const THREE = [
  project("a", "alpha", { theme: "clay" }),
  project("b", "bravo", { theme: "plum" }),
  project("c", "charlie", { theme: "moss" }),
];

function chordsFor(projects: readonly ProjectReference[]) {
  return new Map(
    projects.slice(0, 9).map((item, index) => [item.id, index + 1] as const),
  );
}

function renderRail(props: Partial<Parameters<typeof ProjectRail>[0]> = {}) {
  const projects = props.projects ?? THREE;
  const onOpen = vi.fn();
  const onMove = vi.fn();
  const onCreateProject = vi.fn();
  const onOpenFolder = vi.fn();
  render(
    <ProjectRail
      projects={projects}
      chords={chordsFor(projects)}
      onOpen={onOpen}
      onMove={onMove}
      onCreateProject={onCreateProject}
      onOpenFolder={onOpenFolder}
      {...props}
    />,
  );
  return { onOpen, onMove, onCreateProject, onOpenFolder };
}

/** The rail with only its active project changing between renders. */
function renderRailWithRerender(activeProjectId: string) {
  const element = (active: string) => (
    <ProjectRail
      projects={THREE}
      activeProjectId={active}
      chords={chordsFor(THREE)}
      onOpen={() => {}}
      onMove={() => {}}
      onCreateProject={() => {}}
      onOpenFolder={() => {}}
    />
  );
  const { rerender } = render(element(activeProjectId));
  return { rerender: (active: string) => rerender(element(active)) };
}

/** The project tiles, without the + at the foot of the rail. */
function tiles() {
  return screen
    .getAllByRole("button")
    .filter((button) => !button.classList.contains("rail-add"));
}

function addTile() {
  return screen.getByRole("button", { name: "Add a project" });
}

describe("ProjectRail", () => {
  it("is the Projects landmark, one tile per project in registry order", () => {
    renderRail({ activeProjectId: "a" });
    expect(screen.getByRole("navigation", { name: "Projects" })).toBeTruthy();
    expect(tiles().map((tile) => tile.getAttribute("aria-label"))).toEqual([
      "alpha, ⌘1",
      "bravo, ⌘2",
      "charlie, ⌘3",
    ]);
  });

  it("shows the initial, names the project in its tooltip, and wears its own theme", () => {
    renderRail({ activeProjectId: "a" });
    const bravo = screen.getByRole("button", { name: "bravo, ⌘2" });
    expect(bravo.getAttribute("title")).toBe("bravo");
    expect(bravo.textContent).toBe("B");
    const tile = bravo.querySelector(".project-tile");
    expect(tile?.getAttribute("data-lc-theme")).toBe("plum");
    expect(tile?.hasAttribute("data-theme")).toBe(true);
  });

  it("says no shortcut past the ninth tile", () => {
    const many = Array.from({ length: 10 }, (_, index) =>
      project(`p${index}`, `project ${index}`),
    );
    renderRail({ projects: many });
    const tenth = tiles()[9];
    expect(tenth.getAttribute("aria-label")).toBe("project 9");
    expect(tenth.getAttribute("aria-keyshortcuts")).toBe(
      "Alt+ArrowUp Alt+ArrowDown",
    );
    expect(tiles()[0].getAttribute("aria-keyshortcuts")).toBe(
      "Meta+1 Alt+ArrowUp Alt+ArrowDown",
    );
  });

  it("puts the warn triangle on an unreachable project and says so in its name", () => {
    renderRail({
      projects: [
        project("a", "alpha"),
        project("g", "gone", { reachable: false }),
      ],
    });
    const gone = screen.getByRole("button", { name: "gone, unreachable" });
    expect(gone.textContent).toBe("⚠");
    expect(gone.classList.contains("unreachable")).toBe(true);
    expect(gone.getAttribute("title")).toBe("gone");
  });

  it("marks the active project and makes it the rail's one tab stop", () => {
    renderRail({ activeProjectId: "b" });
    const [a, b, c] = tiles();
    expect(b.getAttribute("aria-current")).toBe("true");
    expect(a.hasAttribute("aria-current")).toBe(false);
    expect([a.tabIndex, b.tabIndex, c.tabIndex]).toEqual([-1, 0, -1]);
    expect(b.closest(".rail-item")?.classList.contains("active")).toBe(true);
  });

  it("falls back to the first tile as the tab stop with no active project", () => {
    renderRail({ activeProjectId: undefined });
    expect(tiles().map((tile) => tile.tabIndex)).toEqual([0, -1, -1]);
  });

  it("moves focus and the tab stop with the arrow keys, Home and End", () => {
    renderRail({ activeProjectId: "a" });
    const [a, b, c] = tiles();
    a.focus();
    fireEvent.keyDown(a, { key: "ArrowDown" });
    expect(document.activeElement).toBe(b);
    expect([a.tabIndex, b.tabIndex, c.tabIndex]).toEqual([-1, 0, -1]);
    fireEvent.keyDown(b, { key: "ArrowDown" });
    expect(document.activeElement).toBe(c);
    // The + is the last stop (1.2), and the ends hold rather than wrap, as the
    // board's and the list's do.
    fireEvent.keyDown(c, { key: "End" });
    expect(document.activeElement).toBe(addTile());
    fireEvent.keyDown(addTile(), { key: "ArrowDown" });
    expect(document.activeElement).toBe(addTile());
    fireEvent.keyDown(addTile(), { key: "Home" });
    expect(document.activeElement).toBe(a);
    fireEvent.keyDown(a, { key: "ArrowUp" });
    expect(document.activeElement).toBe(a);
  });

  it("hands the tab stop back to the active project once focus leaves the rail", () => {
    const { rerender } = renderRailWithRerender("a");
    const [a, b] = tiles();
    a.focus();
    fireEvent.keyDown(a, { key: "ArrowDown" });
    expect(document.activeElement).toBe(b);
    // Focus goes elsewhere, and `⌘3` makes another project active.
    fireEvent.blur(b, { relatedTarget: document.body });
    rerender("c");
    expect(tiles().map((tile) => tile.tabIndex)).toEqual([-1, -1, 0]);
  });

  it("opens a project on click", () => {
    const { onOpen } = renderRail({ activeProjectId: "a" });
    fireEvent.click(screen.getByRole("button", { name: "charlie, ⌘3" }));
    expect(onOpen).toHaveBeenCalledWith("c");
  });

  it("reorders with ⌥↑ and ⌥↓, naming the landing with the tile taken out", () => {
    const { onMove } = renderRail({ activeProjectId: "a" });
    const [a, b] = tiles();
    fireEvent.keyDown(b, { key: "ArrowDown", altKey: true });
    expect(onMove).toHaveBeenLastCalledWith("b", 2);
    fireEvent.keyDown(b, { key: "ArrowUp", altKey: true });
    expect(onMove).toHaveBeenLastCalledWith("b", 0);
    onMove.mockClear();
    fireEvent.keyDown(a, { key: "ArrowUp", altKey: true });
    expect(onMove).not.toHaveBeenCalled();
  });

  it("reorders by dragging a tile and letting it go past another", () => {
    const { onMove } = renderRail({ activeProjectId: "a" });
    const [a, , c] = tiles();
    const rail = screen.getByRole("navigation", { name: "Projects" });
    // jsdom lays nothing out and has no `DragEvent`, so the target's box and
    // the pointer are both stated, as the sidebar's own drag tests do.
    const target = c.closest<HTMLElement>(".rail-item")!;
    target.getBoundingClientRect = () =>
      ({ top: 0, bottom: 36, height: 36 }) as DOMRect;
    fireEvent.dragStart(a);
    const overEvent = createEvent.dragOver(c);
    Object.defineProperty(overEvent, "clientY", { value: 30 });
    fireEvent(c, overEvent);
    expect(rail.querySelector(".drop-below")).toBeTruthy();
    const dropEvent = createEvent.drop(c);
    Object.defineProperty(dropEvent, "clientY", { value: 30 });
    fireEvent(c, dropEvent);
    expect(onMove).toHaveBeenCalledWith("a", 2);
    expect(rail.querySelector(".drop-below")).toBeNull();
  });

  it("reorders by letting a tile go above another, to the top of the rail", () => {
    const { onMove } = renderRail({ activeProjectId: "a" });
    const [a, , c] = tiles();
    const rail = screen.getByRole("navigation", { name: "Projects" });
    const target = a.closest<HTMLElement>(".rail-item")!;
    target.getBoundingClientRect = () =>
      ({ top: 0, bottom: 36, height: 36 }) as DOMRect;
    fireEvent.dragStart(c);
    const overEvent = createEvent.dragOver(a);
    Object.defineProperty(overEvent, "clientY", { value: 6 });
    fireEvent(a, overEvent);
    // The line is drawn above the tile it will land in front of.
    expect(rail.querySelector(".drop-above")).toBe(target);
    expect(rail.querySelector(".drop-below")).toBeNull();
    const dropEvent = createEvent.drop(a);
    Object.defineProperty(dropEvent, "clientY", { value: 6 });
    fireEvent(a, dropEvent);
    expect(onMove).toHaveBeenCalledWith("c", 0);
    expect(rail.querySelector(".drop-above")).toBeNull();
  });

  it("does not drag a lone tile", () => {
    renderRail({ projects: [project("a", "alpha")], activeProjectId: "a" });
    expect(tiles()[0].closest(".rail-item")?.getAttribute("draggable")).toBe(
      "false",
    );
  });

  it("has no menu of its own", () => {
    renderRail({ activeProjectId: "a" });
    expect(tiles().some((tile) => tile.hasAttribute("aria-haspopup"))).toBe(
      false,
    );
  });
});

describe("the + tile (LC-291a 1.2)", () => {
  it("sits after the project tiles as a menu button, outside the scrolling list", () => {
    renderRail({ activeProjectId: "a" });
    const add = addTile();
    expect(add.getAttribute("title")).toBe("Add a project");
    expect(add.getAttribute("aria-haspopup")).toBe("menu");
    expect(add.getAttribute("aria-expanded")).toBe("false");
    expect(add.tabIndex).toBe(-1);
    expect(add.closest(".rail-list")).toBeNull();
  });

  it("is the last stop of the rail's arrow keys and moves nothing", () => {
    const { onMove } = renderRail({ activeProjectId: "a" });
    const [, , c] = tiles();
    c.focus();
    fireEvent.keyDown(c, { key: "ArrowDown" });
    expect(document.activeElement).toBe(addTile());
    expect(addTile().tabIndex).toBe(0);
    expect(c.tabIndex).toBe(-1);
    fireEvent.keyDown(addTile(), { key: "ArrowDown", altKey: true });
    fireEvent.keyDown(addTile(), { key: "ArrowUp", altKey: true });
    expect(onMove).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(addTile());
    fireEvent.keyDown(addTile(), { key: "ArrowUp" });
    expect(document.activeElement).toBe(c);
    fireEvent.keyDown(c, { key: "End" });
    expect(document.activeElement).toBe(addTile());
  });

  it("takes the stop whenever focus lands on it, as every tile does", () => {
    renderRail({ activeProjectId: "a" });
    // Focus arriving from outside the rail: the menu handing it back, or the
    // create form's Cancel through `addRef`.
    act(() => addTile().focus());
    expect(addTile().tabIndex).toBe(0);
    expect(tiles()[0].tabIndex).toBe(-1);
  });

  it("keeps the stop when its menu hands focus back", () => {
    renderRail({ activeProjectId: "a" });
    act(() => addTile().focus());
    fireEvent.click(addTile());
    fireEvent.keyDown(
      screen.getByRole("menuitem", { name: "Create Project" }),
      {
        key: "Escape",
      },
    );
    expect(document.activeElement).toBe(addTile());
    expect(addTile().tabIndex).toBe(0);
    expect(tiles()[0].tabIndex).toBe(-1);
  });

  it("offers Create Project and Open Folder, and closes on a pick", () => {
    const { onCreateProject, onOpenFolder } = renderRail({
      activeProjectId: "a",
    });
    fireEvent.click(addTile());
    expect(addTile().getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu", { name: "Add a project" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((row) => row.textContent),
    ).toEqual(["Create Project", "Open Folder"]);
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "Create Project" }),
    );
    expect(onCreateProject).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(addTile().getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(addTile());
    fireEvent.click(screen.getByRole("menuitem", { name: "Open Folder" }));
    expect(onOpenFolder).toHaveBeenCalledTimes(1);
  });

  it("takes its menu back down when pressed again", () => {
    renderRail({ activeProjectId: "a" });
    fireEvent.click(addTile());
    fireEvent.click(addTile());
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("does not let the menu's arrow keys move the rail's stop", () => {
    renderRail({ activeProjectId: "a" });
    fireEvent.click(addTile());
    const first = screen.getByRole("menuitem", { name: "Create Project" });
    fireEvent.keyDown(first, { key: "End" });
    expect(addTile().tabIndex).toBe(-1);
    expect(tiles()[0].tabIndex).toBe(0);
  });
});

describe("projectInitial", () => {
  it("takes the first character, not the first code unit, upper-cased", () => {
    expect(projectInitial("  longclaw")).toBe("L");
    expect(projectInitial("🦉 Owl")).toBe("🦉");
  });
});
