import { describe, expect, it } from "vitest";
import {
  dividers,
  leaves,
  neighbour,
  pane,
  paneRects,
  removePane,
  replacePane,
  splitPane,
  withShare,
  type TerminalLayout,
} from "./terminalLayout";

/** a | (b / c): a on the left, b above c on the right. */
const threeWay: TerminalLayout = {
  kind: "split",
  direction: "vertical",
  share: 0.5,
  first: pane("a"),
  second: {
    kind: "split",
    direction: "horizontal",
    share: 0.5,
    first: pane("b"),
    second: pane("c"),
  },
};

describe("splitting", () => {
  it("⌘D puts the new pane to the right of the one split, half each", () => {
    expect(splitPane(pane("a"), "a", "b", "vertical")).toEqual({
      kind: "split",
      direction: "vertical",
      share: 0.5,
      first: pane("a"),
      second: pane("b"),
    });
  });

  it("⇧⌘D splits only the pane named, below it", () => {
    const next = splitPane(threeWay, "b", "d", "horizontal");
    expect(leaves(next)).toEqual(["a", "b", "d", "c"]);
    expect(paneRects(next).get("d")).toEqual({
      x: 0.5,
      y: 0.25,
      width: 0.5,
      height: 0.25,
    });
  });

  it("leaves a layout without the pane as it was", () => {
    expect(splitPane(threeWay, "z", "d", "vertical")).toBe(threeWay);
  });
});

describe("closing and restarting a pane", () => {
  it("gives the closed pane's room to its sibling", () => {
    expect(removePane(threeWay, "b")).toEqual({
      kind: "split",
      direction: "vertical",
      share: 0.5,
      first: pane("a"),
      second: pane("c"),
    });
    expect(removePane(threeWay, "a")).toEqual(
      threeWay.kind === "split" && threeWay.second,
    );
  });

  it("leaves nothing once the last pane goes", () => {
    expect(removePane(pane("a"), "a")).toBeUndefined();
  });

  it("puts a restarted shell in the pane's place", () => {
    expect(leaves(replacePane(threeWay, "c", "c2"))).toEqual(["a", "b", "c2"]);
  });
});

describe("dividers", () => {
  it("lists each split with the box it divides, outermost first", () => {
    const lines = dividers(threeWay);
    expect(lines.map((line) => line.path)).toEqual([[], ["second"]]);
    expect(lines[1].rect).toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });
  });

  it("moves one split's share and keeps each side some room", () => {
    const moved = withShare(threeWay, ["second"], 0.8);
    expect(paneRects(moved).get("c")?.height).toBeCloseTo(0.2);
    const squeezed = withShare(threeWay, [], 0.99);
    expect(squeezed.kind === "split" && squeezed.share).toBe(0.9);
    const nan = withShare(threeWay, [], Number.NaN);
    expect(nan.kind === "split" && nan.share).toBe(0.5);
  });
});

describe("⌥⌘ + arrows", () => {
  it("moves to the pane across the divider on that side", () => {
    expect(neighbour(threeWay, "a", "right")).toBe("b");
    expect(neighbour(threeWay, "b", "down")).toBe("c");
    expect(neighbour(threeWay, "c", "up")).toBe("b");
    expect(neighbour(threeWay, "c", "left")).toBe("a");
  });

  it("does not wrap at the area's edge", () => {
    expect(neighbour(threeWay, "a", "left")).toBeUndefined();
    expect(neighbour(threeWay, "a", "up")).toBeUndefined();
    expect(neighbour(pane("a"), "a", "right")).toBeUndefined();
  });

  it("picks the pane sharing the most of the edge", () => {
    // a over (b | c), with b narrow: down from a goes to c.
    const layout: TerminalLayout = {
      kind: "split",
      direction: "horizontal",
      share: 0.5,
      first: pane("a"),
      second: {
        kind: "split",
        direction: "vertical",
        share: 0.2,
        first: pane("b"),
        second: pane("c"),
      },
    };
    expect(neighbour(layout, "a", "down")).toBe("c");
  });
});
