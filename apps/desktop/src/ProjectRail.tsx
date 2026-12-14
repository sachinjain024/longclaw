import { useRef, useState } from "react";
import type { DragEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { useResolvedAppearance } from "./appearance";
import { dropEdge, gapUnder, landingFor } from "./checklistOrder";
import { classes } from "./classes";
import { keyshortcutsFor, projectInitial } from "./projectDisplay";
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
 * the stop, the tile focus is on holds it while focus is in the rail, and it
 * goes back to the active tile when focus leaves. Focus itself moves only when
 * a key asks for it, never because the list changed (`rovingFocus.ts`).
 *
 * The drag wiring below is the **fourth** copy of the pointer half that
 * `ProjectSection` in `App.tsx`, `TicketPanel.tsx` and `CreatePanel.tsx` carry;
 * LC-263v's `useRowDrag` is where all four collapse.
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
      // Leaving the rail hands the stop back to the active project, so Tab
      // into the rail after `⌘n` lands on the project that is open, not on
      // whichever tile the arrows last visited.
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node)) return;
        setFocusId(undefined);
      }}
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
