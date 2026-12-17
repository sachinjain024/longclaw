/**
 * A terminal's panes (LC-291a 5.1; ticket § Terminals, "Splits follow
 * iTerm2"): a tree whose leaves are host terminals and whose splits lay two
 * children out side by side (`vertical`, ⌘D) or stacked (`horizontal`, ⇧⌘D),
 * `share` of the room going to the first.
 *
 * Pure, so the shapes a split, a close, a restart, a drag of a divider and
 * ⌥⌘ + an arrow leave behind are tested here rather than through a renderer.
 * The panes are drawn from `paneRects`, side by side in one box rather than
 * nested, so a split or a close never moves a pane to another parent and
 * remounts its shell's view.
 */

/** iTerm2's words: `vertical` has a vertical divider, panes side by side. */
export type SplitDirection = "vertical" | "horizontal";

export type TerminalLayout =
  | {
      kind: "pane";
      id: string;
      /** In the stored document only: a pane other than the terminal's own
       *  id whose shell is dead (3.9). The app keeps it in `dead`. */
      dead?: boolean;
    }
  | {
      kind: "split";
      direction: SplitDirection;
      share: number;
      first: TerminalLayout;
      second: TerminalLayout;
    };

/** Which way ⌥⌘ + an arrow moves. */
export type PaneDirection = "left" | "right" | "up" | "down";

/** A split's place in the tree: which child at each level, from the top. */
export type SplitPath = readonly ("first" | "second")[];

/** A box in the terminal's area, each side as a share of it. */
export interface PaneRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest share a drag leaves either side of a divider. */
export const MIN_SHARE = 0.1;

export function pane(id: string): TerminalLayout {
  return { kind: "pane", id };
}

/** The host terminals the panes show, first to last. */
export function leaves(layout: TerminalLayout): string[] {
  return layout.kind === "pane"
    ? [layout.id]
    : [...leaves(layout.first), ...leaves(layout.second)];
}

/**
 * `target` split in two (⌘D, ⇧⌘D): it keeps the first half and `fresh`
 * takes the second, as iTerm2 puts the new pane right of or below the one
 * split. A layout without `target` is answered unchanged.
 */
export function splitPane(
  layout: TerminalLayout,
  target: string,
  fresh: string,
  direction: SplitDirection,
): TerminalLayout {
  if (layout.kind === "pane")
    return layout.id === target
      ? {
          kind: "split",
          direction,
          share: 0.5,
          first: layout,
          second: pane(fresh),
        }
      : layout;
  const first = splitPane(layout.first, target, fresh, direction);
  const second =
    first === layout.first
      ? splitPane(layout.second, target, fresh, direction)
      : layout.second;
  return first === layout.first && second === layout.second
    ? layout
    : { ...layout, first, second };
}

/**
 * The layout with `target` closed: its sibling takes the split's whole room.
 * Nothing is left once the last pane goes.
 */
export function removePane(
  layout: TerminalLayout,
  target: string,
): TerminalLayout | undefined {
  if (layout.kind === "pane") return layout.id === target ? undefined : layout;
  const first = removePane(layout.first, target);
  if (first === undefined) return layout.second;
  const second = removePane(layout.second, target);
  if (second === undefined) return layout.first;
  return first === layout.first && second === layout.second
    ? layout
    : { ...layout, first, second };
}

/** The layout with `fresh` in `target`'s place (a restart, 3.8). */
export function replacePane(
  layout: TerminalLayout,
  target: string,
  fresh: string,
): TerminalLayout {
  if (layout.kind === "pane")
    return layout.id === target ? pane(fresh) : layout;
  const first = replacePane(layout.first, target, fresh);
  const second = replacePane(layout.second, target, fresh);
  return first === layout.first && second === layout.second
    ? layout
    : { ...layout, first, second };
}

/** The layout with the split at `path` given `share`, kept clear of the edges. */
export function withShare(
  layout: TerminalLayout,
  path: SplitPath,
  share: number,
): TerminalLayout {
  if (layout.kind === "pane") return layout;
  if (path.length === 0) return { ...layout, share: clampShare(share) };
  const [step, ...rest] = path;
  return { ...layout, [step]: withShare(layout[step], rest, share) };
}

export function clampShare(share: number): number {
  if (!Number.isFinite(share)) return 0.5;
  return Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, share));
}

/** Each pane's box, as a share of the terminal's area. */
export function paneRects(
  layout: TerminalLayout,
  rect: PaneRect = { x: 0, y: 0, width: 1, height: 1 },
): Map<string, PaneRect> {
  if (layout.kind === "pane") return new Map([[layout.id, rect]]);
  const [a, b] = halves(rect, layout.direction, layout.share);
  return new Map([
    ...paneRects(layout.first, a),
    ...paneRects(layout.second, b),
  ]);
}

/** One divider: the split it moves, the box it divides, and which way. */
export interface Divider {
  path: SplitPath;
  direction: SplitDirection;
  share: number;
  /** The whole box the split lays out, as a share of the terminal's area. */
  rect: PaneRect;
}

/** Every split's divider, outermost first. */
export function dividers(
  layout: TerminalLayout,
  rect: PaneRect = { x: 0, y: 0, width: 1, height: 1 },
  path: SplitPath = [],
): Divider[] {
  if (layout.kind === "pane") return [];
  const [a, b] = halves(rect, layout.direction, layout.share);
  return [
    { path, direction: layout.direction, share: layout.share, rect },
    ...dividers(layout.first, a, [...path, "first"]),
    ...dividers(layout.second, b, [...path, "second"]),
  ];
}

function halves(
  rect: PaneRect,
  direction: SplitDirection,
  share: number,
): [PaneRect, PaneRect] {
  if (direction === "vertical") {
    const width = rect.width * share;
    return [
      { ...rect, width },
      { ...rect, x: rect.x + width, width: rect.width - width },
    ];
  }
  const height = rect.height * share;
  return [
    { ...rect, height },
    { ...rect, y: rect.y + height, height: rect.height - height },
  ];
}

/** Rounding between shares that should meet exactly. */
const EPSILON = 1e-9;

/**
 * The pane ⌥⌘ + an arrow moves to from `from`: of the panes whose edge meets
 * `from`'s on that side and that lie across from it, the one that shares the
 * most of that edge, and of those the nearest its middle. Nothing at the
 * area's own edge: the keys do not wrap.
 */
export function neighbour(
  layout: TerminalLayout,
  from: string,
  direction: PaneDirection,
): string | undefined {
  const rects = paneRects(layout);
  const here = rects.get(from);
  if (!here) return undefined;
  const horizontal = direction === "left" || direction === "right";
  let best: { id: string; overlap: number; distance: number } | undefined;
  for (const [id, rect] of rects) {
    if (id === from) continue;
    const meets =
      direction === "left"
        ? Math.abs(rect.x + rect.width - here.x) < EPSILON
        : direction === "right"
          ? Math.abs(here.x + here.width - rect.x) < EPSILON
          : direction === "up"
            ? Math.abs(rect.y + rect.height - here.y) < EPSILON
            : Math.abs(here.y + here.height - rect.y) < EPSILON;
    if (!meets) continue;
    const [start, size, otherStart, otherSize] = horizontal
      ? [here.y, here.height, rect.y, rect.height]
      : [here.x, here.width, rect.x, rect.width];
    const overlap =
      Math.min(start + size, otherStart + otherSize) -
      Math.max(start, otherStart);
    if (overlap <= EPSILON) continue;
    const distance = Math.abs(start + size / 2 - (otherStart + otherSize / 2));
    if (
      !best ||
      overlap > best.overlap + EPSILON ||
      (Math.abs(overlap - best.overlap) <= EPSILON && distance < best.distance)
    )
      best = { id, overlap, distance };
  }
  return best?.id;
}
