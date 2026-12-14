import { useRef, useState } from "react";
import type { DragEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { useResolvedAppearance } from "./appearance";
import { dropEdge, gapUnder, landingFor } from "./checklistOrder";
import { classes } from "./classes";
import type { ProjectReference } from "./types";

/**
 * The project rail (LC-291a 1.1, behind the `terminals` flag): every project as
 * a square initial tile, in the registry's stored `order`, one flat list.
 *
 * It replaces the sidebar's Starred and Local sections, so it is the **Local**
 * list drawn narrow: `⌘1`–`⌘9` still count its positions (`projectChords` in
 * `App.tsx` is handed in rather than counted again), and a move still goes
 * through `moveWithin`, which decides it with `sectionMoveOf` over the whole
 * registry — the rail draws every row, so it is the case where the section and
 * Local are the same list.
 *
 * **No menu.** The row's `⋮` went with the rows: Star goes with Starred, and
 * Rename and Remove from app are in the project's Settings (its Name field and
 * its danger zone), settled in the spec's review (pull request 113).
 *
 * **One Tab stop.** The rail uses roving focus: the active project's tile holds
 * the stop until the arrow keys move it, and focus moves only when a key asks
 * for it, never because the list changed (`rovingFocus.ts` records why).
 */
export function ProjectRail(props: {
  projects: readonly ProjectReference[];
  activeProjectId?: string;
  /** Each project's `⌘n`, by id, for the tiles that have one (LC-230). */
  chords: ReadonlyMap<string, number>;
  onOpen: (projectId: string) => void;
  /**
   * Where a tile was let go, as an index into the rail **with the moving tile
   * taken out** — the shape `moveWithin` takes from either gesture.
   */
  onMove: (projectId: string, landing: number) => void;
}) {
  const appearance = useResolvedAppearance();
  const tileRefs = useRef(new Map<string, HTMLButtonElement>());
  /** The tile the arrow keys last moved the stop to, if it is still here. */
  const [focusId, setFocusId] = useState<string>();
  const [dragId, setDragId] = useState<string>();
  const [dropGap, setDropGap] = useState<number>();
  const reorderable = props.projects.length > 1;

  const ids = props.projects.map((item) => item.id);
  const stopId =
    (focusId !== undefined && ids.includes(focusId) && focusId) ||
    (props.activeProjectId !== undefined &&
      ids.includes(props.activeProjectId) &&
      props.activeProjectId) ||
    ids[0];

  function focusTile(id: string) {
    setFocusId(id);
    tileRefs.current.get(id)?.focus();
  }

  function indexAt(target: EventTarget | null): number {
    const item = (target as HTMLElement | null)?.closest?.(".rail-item");
    const id = (item as HTMLElement | null)?.dataset.projectId;
    return id === undefined ? -1 : ids.indexOf(id);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.metaKey || event.ctrlKey) return;
    const from = indexAt(event.target);
    if (from < 0) return;
    if (event.altKey) {
      // `⌥↑` / `⌥↓`, the sidebar's keyboard reorder since LC-260j. The tile
      // keeps focus across the move because React keys the list by id.
      const step =
        event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      const to = from + step;
      if (step === 0 || !reorderable || to < 0 || to >= ids.length) return;
      event.preventDefault();
      props.onMove(ids[from], to);
      return;
    }
    const to =
      event.key === "ArrowUp"
        ? from - 1
        : event.key === "ArrowDown"
          ? from + 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? ids.length - 1
              : undefined;
    if (to === undefined) return;
    event.preventDefault();
    // The ends hold rather than wrap, as the board's and the list's do.
    focusTile(ids[Math.max(0, Math.min(ids.length - 1, to))]);
  }

  function pickUp(event: DragEvent<HTMLElement>) {
    const index = indexAt(event.target);
    if (!reorderable || index < 0) return;
    // WebKit will not start a drag with an empty data transfer (`dragging.ts`).
    event.dataTransfer?.setData("text/plain", ids[index]);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    setDragId(ids[index]);
  }

  function over(event: DragEvent<HTMLElement>) {
    if (dragId === undefined) return;
    const gap = gapUnder(event, indexAt, ".rail-item");
    if (gap === undefined) return;
    // Without this the drop never fires: the default is "this is not a target".
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    setDropGap((current) => (current === gap ? current : gap));
  }

  function drop(event: DragEvent<HTMLElement>) {
    const gap = gapUnder(event, indexAt, ".rail-item");
    const moving = dragId;
    const from = moving === undefined ? -1 : ids.indexOf(moving);
    endDrag();
    if (gap === undefined || from < 0 || moving === undefined) return;
    event.preventDefault();
    props.onMove(moving, landingFor(from, gap));
  }

  function endDrag() {
    setDragId(undefined);
    setDropGap(undefined);
  }

  return (
    <nav
      className="project-rail"
      aria-label="Projects"
      onKeyDown={onKeyDown}
      onDragStart={pickUp}
      onDragOver={over}
      onDrop={drop}
      onDragEnd={endDrag}
      onDragLeave={(event) => {
        // Leaving for another tile of the rail is not leaving.
        if (event.currentTarget.contains(event.relatedTarget as Node)) return;
        setDropGap(undefined);
      }}
    >
      <div className="rail-list">
        {props.projects.map((item, index) => {
          const active = item.id === props.activeProjectId;
          const chord = props.chords.get(item.id);
          return (
            <div
              key={item.id}
              data-project-id={item.id}
              draggable={reorderable}
              className={classes(
                "rail-item",
                active && "active",
                item.id === dragId && "dragging",
                dropEdge(index, ids.length, dropGap),
              )}
            >
              <button
                ref={(element) => {
                  if (element) tileRefs.current.set(item.id, element);
                  else tileRefs.current.delete(item.id);
                }}
                type="button"
                tabIndex={item.id === stopId ? 0 : -1}
                className={classes(
                  "rail-tile",
                  !item.reachable && "unreachable",
                )}
                aria-label={tileLabel(item, chord)}
                aria-current={active ? "true" : undefined}
                aria-keyshortcuts={keyshortcutsFor(chord, reorderable)}
                title={item.name}
                onFocus={() => setFocusId(item.id)}
                onClick={() => props.onOpen(item.id)}
              >
                {/* The tile carries its own project's theme pair, so the
                    tokens resolve per tile and the rail reads as several
                    projects rather than one accent repeated. */}
                <span
                  className="project-tile"
                  data-lc-theme={item.theme}
                  data-theme={appearance}
                  aria-hidden="true"
                >
                  {item.reachable ? projectInitial(item.name) : "⚠"}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * A tile is one letter, so its name is said here (copy deck `rail.tile.aria`,
 * `rail.tile.unreachable`). The ⚠ has no room for the word beside it, so
 * _unreachable_ moves into the name. The agents-need-you count joins it in 3.8.
 */
function tileLabel(item: ProjectReference, chord: number | undefined) {
  if (!item.reachable) return `${item.name}, unreachable`;
  return chord === undefined ? item.name : `${item.name}, ⌘${chord}`;
}

/**
 * What a project row or tile advertises to a screen reader: its `⌘n` where it
 * has one, and the two keys that move it where there is somewhere to move it.
 *
 * Both in one attribute rather than two channels, for the reason the chord is
 * in this one at all — a row may not say a key it does not answer, and these
 * are the keys this row answers.
 */
export function keyshortcutsFor(
  chord: number | undefined,
  reorderable: boolean,
) {
  const keys = [
    ...(chord === undefined ? [] : [`Meta+${chord}`]),
    ...(reorderable ? ["Alt+ArrowUp", "Alt+ArrowDown"] : []),
  ];
  return keys.length === 0 ? undefined : keys.join(" ");
}

/**
 * A project's first letter, for its tile.
 *
 * `Array.from` rather than `charAt`, because the first character of a name is
 * not always the first code unit of one — a project called `🦉 Owl` has a
 * surrogate pair there, and half of one renders as the replacement glyph.
 */
export function projectInitial(name: string): string {
  return (Array.from(name.trim())[0] ?? "").toUpperCase();
}
