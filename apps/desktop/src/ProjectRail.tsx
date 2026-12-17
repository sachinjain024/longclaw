import { useCallback, useRef, useState } from "react";
import type {
  DragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  RefObject,
} from "react";
import { useResolvedAppearance } from "./appearance";
import { dropEdge, gapUnder, landingFor } from "./checklistOrder";
import { classes } from "./classes";
import { MenuList, type MenuItem } from "./MenuList";
import { POPOVER_GAP, useFocusReturn, usePointPlacement } from "./popover";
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
 * **No menu on a tile.** The row's `⋮` went with the rows: Star goes with
 * Starred, and Rename and Remove from app are in the project's Settings (its
 * Name field and its danger zone), settled in the spec's review (pull request
 * 113).
 *
 * **The + tile** at the foot (1.2) offers _Create Project_ and _Open Folder_,
 * replacing the side panel's footer pair. It is outside the scrolling list, so
 * at fourteen projects it is still where it was at two, and it is the last stop
 * of the rail's arrow keys.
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
  /** The + menu's _Create Project_: the create form, in the options column. */
  onCreateProject: () => void;
  /** The + menu's _Open Folder_: the folder picker. */
  onOpenFolder: () => void;
  /**
   * The + tile, for a caller that has to put focus back on it — the create
   * form's Cancel, which takes away the thing focus was on.
   */
  addRef?: RefObject<HTMLButtonElement | null>;
  /**
   * How many of each project's agents need you, by id (LC-291a 6.2): the
   * tile's badge, and its name says so. Nothing else badges the rail.
   */
  needs?: ReadonlyMap<string, number>;
}) {
  const appearance = useResolvedAppearance();
  const tileRefs = useRef(new Map<string, HTMLButtonElement>());
  /** The stop the arrow keys last moved to, if it is still here. */
  const [focusId, setFocusId] = useState<string>();
  const [addOpen, setAddOpen] = useState(false);
  const [addAnchor, setAddAnchor] = useState<HTMLButtonElement | null>(null);
  const { addRef } = props;
  /**
   * The + tile's ref, stable so React calls it on mount and unmount only: an
   * inline callback is a new function every render, and React would run it
   * twice per commit, setting the anchor's state each time.
   */
  const setAddButton = useCallback(
    (element: HTMLButtonElement | null) => {
      if (element) tileRefs.current.set(ADD_STOP, element);
      else tileRefs.current.delete(ADD_STOP);
      if (addRef) addRef.current = element;
      setAddAnchor(element);
    },
    [addRef],
  );
  const [dragId, setDragId] = useState<string>();
  const [dropGap, setDropGap] = useState<number>();
  const reorderable = props.projects.length > 1;

  const ids = props.projects.map((item) => item.id);
  /** Every stop of the rail's arrow keys, in order: the tiles, then the +. */
  const stops = [...ids, ADD_STOP];
  const stopId =
    (focusId !== undefined && stops.includes(focusId) && focusId) ||
    (props.activeProjectId !== undefined &&
      ids.includes(props.activeProjectId) &&
      props.activeProjectId) ||
    stops[0];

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
    // Only a stop's own keys: the + menu's rows are inside the rail too, and
    // their arrow keys are the menu's.
    const stop = (event.target as HTMLElement).closest?.<HTMLElement>(
      "[data-rail-stop]",
    )?.dataset.railStop;
    const from = stop === undefined ? -1 : stops.indexOf(stop);
    if (from < 0) return;
    if (event.altKey) {
      // `⌥↑` / `⌥↓`, the sidebar's keyboard reorder since LC-260j. The tile
      // keeps focus across the move because React keys the list by id.
      const step =
        event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      const to = from + step;
      // `from` past the tiles is the +, which is not a project to move.
      if (step === 0 || !reorderable || from >= ids.length) return;
      if (to < 0 || to >= ids.length) return;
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
              ? stops.length - 1
              : undefined;
    if (to === undefined) return;
    event.preventDefault();
    // The ends hold rather than wrap, as the board's and the list's do.
    focusTile(stops[Math.max(0, Math.min(stops.length - 1, to))]);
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
          const needs = props.needs?.get(item.id) ?? 0;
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
                data-rail-stop={item.id}
                tabIndex={item.id === stopId ? 0 : -1}
                className={classes(
                  "rail-tile",
                  !item.reachable && "unreachable",
                )}
                aria-label={tileLabel(item, chord, needs)}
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
                {/* The count's words are in the tile's name. An unreachable
                    tile's name has no room for them, so it shows none: its
                    rows below still ring. */}
                {needs > 0 && item.reachable && (
                  <span className="rail-badge" aria-hidden="true">
                    {needs}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
      <hr className="rail-rule" />
      <div className="rail-item">
        <button
          ref={setAddButton}
          type="button"
          data-rail-stop={ADD_STOP}
          tabIndex={stopId === ADD_STOP ? 0 : -1}
          className="rail-tile rail-add"
          aria-label="Add a project"
          title="Add a project"
          aria-haspopup="menu"
          aria-expanded={addOpen}
          onFocus={() => setFocusId(ADD_STOP)}
          // A toggle, as the gear is: click-away excludes the anchor
          // (`popover.ts`), so pressing it again is what takes the menu down.
          onClick={() => setAddOpen((open) => !open)}
        >
          <span className="project-tile" aria-hidden="true">
            <PlusGlyph />
          </span>
        </button>
      </div>
      {addOpen && (
        <AddProjectMenu
          anchor={addAnchor}
          onCreateProject={props.onCreateProject}
          onOpenFolder={props.onOpenFolder}
          onClose={() => setAddOpen(false)}
        />
      )}
    </nav>
  );
}

/** The + tile's key among the rail's stops; no project id has this shape. */
const ADD_STOP = "rail:add";

/**
 * The + tile's menu (copy deck `rail.add.create`, `rail.add.open`): the side
 * panel footer's pair, moved, with no ellipsis on either
 * (`docs/design/copy-guidelines.md`). It opens beside the tile rather than
 * under it, because under a tile at the foot of the rail is off the window.
 */
function AddProjectMenu(props: {
  anchor: HTMLElement | null;
  onCreateProject: () => void;
  onOpenFolder: () => void;
  onClose: () => void;
}) {
  useFocusReturn(props.anchor);
  const popover = useRef<HTMLDivElement>(null);
  // Read once, on open: a menu that followed its anchor would walk out from
  // under the pointer using it.
  const [point] = useState(() => {
    const box = props.anchor?.getBoundingClientRect();
    return box ? { x: box.right + POPOVER_GAP, y: box.bottom } : { x: 0, y: 0 };
  });
  const position = usePointPlacement(point, popover);
  const items: MenuItem[] = [
    {
      kind: "action",
      id: "create",
      label: "Create Project",
      run: props.onCreateProject,
    },
    {
      kind: "action",
      id: "open",
      label: "Open Folder",
      run: props.onOpenFolder,
    },
  ];
  return (
    <MenuList
      label="Add a project"
      items={items}
      position={position}
      anchor={props.anchor}
      popoverRef={popover}
      onDismiss={props.onClose}
    />
  );
}

/** The + on the add tile, drawn in the tile's ink. */
function PlusGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path
        d="M7 2v10M2 7h10"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * A tile is one letter, so its name is said here (copy deck `rail.tile.aria`,
 * `rail.tile.unreachable`). The ⚠ has no room for the word beside it, so
 * _unreachable_ moves into the name. The count of its agents that need you
 * joins it (6.2; `rail.tile.aria.needs`), as the badge's words.
 */
function tileLabel(
  item: ProjectReference,
  chord: number | undefined,
  needs = 0,
) {
  if (!item.reachable) return `${item.name}, unreachable`;
  const named = chord === undefined ? item.name : `${item.name}, ⌘${chord}`;
  return needs > 0 ? `${named}, ${needs} waiting for you` : named;
}
