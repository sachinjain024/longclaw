// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import {
  DOCKED_PANEL_PX,
  isDockCloseChord,
  layerIsOpen,
  RAIL_SIDEBAR_PX,
  TERMINAL_COLUMN_FALLBACK_PX,
  TERMINAL_COLUMN_FLOOR,
  TERMINAL_PANE_PADDING_PX,
  canDockTicketPanel,
  cycleTab,
  tabCycleDirection,
} from "./tabs";

describe("cycling a project's tabs (LC-291a 3.4)", () => {
  const ids = ["t1", "t2"];

  it("walks Board, then the terminals, and wraps", () => {
    expect(cycleTab(undefined, ids, 1)).toBe("t1");
    expect(cycleTab("t1", ids, 1)).toBe("t2");
    expect(cycleTab("t2", ids, 1)).toBeUndefined();
    expect(cycleTab(undefined, ids, -1)).toBe("t2");
    expect(cycleTab("t1", ids, -1)).toBeUndefined();
  });

  it("stays on Board when the project has no terminals", () => {
    expect(cycleTab(undefined, [], 1)).toBeUndefined();
    expect(cycleTab(undefined, [], -1)).toBeUndefined();
  });

  it("reads ⌃Tab and ⇧⌘] / ⇧⌘[, and not ⌘Tab", () => {
    const base = {
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    };
    expect(tabCycleDirection({ ...base, key: "Tab", ctrlKey: true })).toBe(1);
    expect(
      tabCycleDirection({ ...base, key: "Tab", ctrlKey: true, shiftKey: true }),
    ).toBe(-1);
    expect(
      tabCycleDirection({ ...base, key: "Tab", metaKey: true }),
    ).toBeUndefined();
    expect(
      tabCycleDirection({
        ...base,
        key: "]",
        code: "BracketRight",
        metaKey: true,
        shiftKey: true,
      }),
    ).toBe(1);
    expect(
      tabCycleDirection({
        ...base,
        key: "[",
        code: "BracketLeft",
        metaKey: true,
        shiftKey: true,
      }),
    ).toBe(-1);
    expect(
      tabCycleDirection({
        ...base,
        key: "]",
        code: "BracketRight",
        metaKey: true,
      }),
    ).toBeUndefined();
    // Ctrl belongs to the shell. Only ⌘ cycles on the brackets.
    expect(
      tabCycleDirection({
        ...base,
        key: "]",
        code: "BracketRight",
        ctrlKey: true,
        shiftKey: true,
      }),
    ).toBeUndefined();
  });
});

describe("the 60-column floor (LC-291a 3.4)", () => {
  const column = TERMINAL_COLUMN_FALLBACK_PX;
  const floor =
    RAIL_SIDEBAR_PX +
    DOCKED_PANEL_PX +
    TERMINAL_COLUMN_FLOOR * column +
    TERMINAL_PANE_PADDING_PX;

  it("refuses the window's 760px minimum and accepts a wide one", () => {
    expect(canDockTicketPanel(760, column)).toBe(false);
    expect(canDockTicketPanel(floor - 1, column)).toBe(false);
    expect(canDockTicketPanel(floor, column)).toBe(true);
    expect(canDockTicketPanel(1440, column)).toBe(true);
  });

  it("refuses a column width it could not measure", () => {
    expect(canDockTicketPanel(1440, 0)).toBe(false);
  });
});

describe("isDockCloseChord", () => {
  const plain = {
    key: "l",
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
  };

  it("is ⌘L, and never Escape", () => {
    expect(isDockCloseChord(plain)).toBe(true);
    expect(isDockCloseChord({ ...plain, key: "L" })).toBe(true);
    expect(isDockCloseChord({ ...plain, key: "Escape", metaKey: false })).toBe(
      false,
    );
  });

  it("leaves ⌃L to the shell, and refuses other modifiers", () => {
    expect(isDockCloseChord({ ...plain, metaKey: false, ctrlKey: true })).toBe(
      false,
    );
    expect(isDockCloseChord({ ...plain, shiftKey: true })).toBe(false);
    expect(isDockCloseChord({ ...plain, altKey: true })).toBe(false);
  });
});

describe("layerIsOpen", () => {
  it("sees a dialog or a menu anywhere under the root", () => {
    const root = document.createElement("div");
    expect(layerIsOpen(root)).toBe(false);
    const viewer = document.createElement("div");
    viewer.setAttribute("role", "dialog");
    root.appendChild(viewer);
    expect(layerIsOpen(root)).toBe(true);
    viewer.setAttribute("role", "menu");
    expect(layerIsOpen(root)).toBe(true);
    viewer.setAttribute("role", "group");
    expect(layerIsOpen(root)).toBe(false);
  });

  it("ignores one inside a hidden tab", () => {
    const root = document.createElement("div");
    const tab = document.createElement("div");
    tab.hidden = true;
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    tab.appendChild(menu);
    root.appendChild(tab);
    expect(layerIsOpen(root)).toBe(false);
    tab.hidden = false;
    expect(layerIsOpen(root)).toBe(true);
  });
});
