import { useLayoutEffect, useRef, useState } from "react";
import type {
  DragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import { dropEdge, gapUnder, landingFor } from "./checklistOrder";
import { classes } from "./classes";
import { MenuList, type MenuItem } from "./MenuList";
import { belowAnchor, useFocusReturn, usePointPlacement } from "./popover";
import type { Point } from "./popover";
import { opensContextMenu } from "./TicketContextMenu";
import type { SplitDirection } from "./terminalLayout";
import { renameTo } from "./terminalNames";
import { splitNumber } from "./ticketTerminals";
import { AgentStatusMark } from "./AgentStatusMark";
import { TerminalGlyph, type AgentId } from "./agents";
import {
  exitedShort,
  needsYou,
  STOPPED_SHORT,
  rowAriaLabel,
  rowTitle,
  type TerminalState,
} from "./terminalStatus";

/** One row of the list: the name it goes by, and the automatic one. */
export interface TerminalRow {
  id: string;
  /** What the row shows: the given name, or the automatic one. */
  name: string;
  /** The automatic name, the rename field's placeholder (`rename.placeholder`). */
  automatic: string;
  /** The ticket it was started from (3.7), for _Open Ticket_. */
  ticket?: string;
  /** `ticketTerminalBase`: the name a later one's number is added to. */
  base?: string;
  /** What it is doing (3.8): idle until the host has said. */
  state?: TerminalState;
  /** The agent running in it (19.1), whose mark leads the row. */
  agent?: AgentId;
  /** Its panes (5.1): one row, however many. */
  panes?: readonly { id: string }[];
}

/**
 * The project column's terminal rows (LC-291a 3.3): one Tab stop with arrow-key
 * rows, as the rail is (`keyboard-focus-map.md`, _Terminals, the rail and
 * tabs_).
 *
 * - `↑` / `↓`, `Home` / `End` move between rows and hold at the ends; `Space`
 *   or a click opens the terminal.
 * - `Return`, a double-click or _Rename_ in the row's menu starts an inline
 *   rename: `Return` saves, `Esc` cancels, an emptied field restores the
 *   automatic name, and focus goes back to the row. Focus is in the sidebar,
 *   not the shell, so `Esc` is the app's.
 * - A drag or `⌥↑` / `⌥↓` reorders; new terminals arrive at the bottom.
 * - Right-click, `⇧F10` or the context-menu key opens the row's menu:
 *   _Rename_, _Open Ticket KEY_ on a ticket's terminal (3.7), _Restart Shell_
 *   on an ended one that is not dead (3.8, 3.9) or a stopped one (4.2), a
 *   rule, then _Close Terminal_ (3.6); the splits follow _Rename_ (5.1).
 * - A ticket terminal's number stays clear of the ellipsis (3.7).
 * - The status follows the name, in words in the tooltip and the label
 *   (3.8): an ended shell dims and shows `exited N`, a stopped one (4.2)
 *   `stopped`; a running command and an idle shell show no mark.
 */
export function TerminalList(props: {
  rows: readonly TerminalRow[];
  selected?: string;
  onSelect: (id: string) => void;
  /** `undefined` restores the automatic name. */
  onRename: (id: string, name: string | undefined) => void;
  /** Where a row was let go, as an index with the moving row taken out. */
  onMove: (id: string, landing: number) => void;
  /** _Close Terminal_: ⌘W's close, asking first when anything runs (3.6). */
  onClose: (id: string) => void;
  /** _Open Ticket KEY_, on a ticket's terminal (3.7). */
  onOpenTicket: (id: string, key: string) => void;
  /** _Split Vertically_ and _Split Horizontally_: its focused pane (5.1). */
  onSplit?: (id: string, direction: SplitDirection) => void;
  /**
   * _Restart Shell_, on an ended shell's row (3.8). Answers the id of the
   * terminal that took the row's place, or nothing when no restart happened.
   */
  onRestart: (id: string) => Promise<string | undefined>;
}) {
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const [focusId, setFocusId] = useState<string>();
  const [renaming, setRenaming] = useState<string>();
  const [menu, setMenu] = useState<{ id: string; point?: Point }>();
  const [dragId, setDragId] = useState<string>();
  const [dropGap, setDropGap] = useState<number>();
  /** The row a finished rename hands focus back to, once it is drawn again. */
  const refocus = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (renaming !== undefined || refocus.current === undefined) return;
    focusRow(refocus.current);
    refocus.current = undefined;
  });
  const ids = props.rows.map((row) => row.id);
  /**
   * _Restart Shell_ puts a new terminal in the row's place (3.8), so the row
   * the menu hands focus back to is gone once the host answers. Focus goes to
   * the row that took its place, named by its id, and only once the restart
   * has said it happened: a refused or failed one leaves nothing pending.
   */
  const restarted = useRef<string>(undefined);
  useLayoutEffect(() => {
    const fresh = restarted.current;
    if (fresh === undefined || !rowRefs.current.has(fresh)) return;
    restarted.current = undefined;
    focusRow(fresh);
  });
  function restart(id: string) {
    void props.onRestart(id).then((fresh) => {
      if (fresh === undefined) return;
      // Only while focus is still where the menu left it: on the old row, or
      // nowhere because that row has gone.
      const at = document.activeElement;
      const old = rowRefs.current.get(id);
      if (at && at !== document.body && at !== old) return;
      if (rowRefs.current.has(fresh)) focusRow(fresh);
      // An id restartTerminal answers always takes the row: finishClose is the
      // only code that removes one, and a restart checks it first.
      else restarted.current = fresh;
    });
  }

  const reorderable = ids.length > 1;
  const stopId =
    (focusId !== undefined && ids.includes(focusId) && focusId) ||
    (props.selected !== undefined && ids.includes(props.selected)
      ? props.selected
      : ids[0]);

  function focusRow(id: string) {
    setFocusId(id);
    rowRefs.current.get(id)?.focus();
  }

  function indexAt(target: EventTarget | null): number {
    const item = (target as HTMLElement | null)?.closest?.(".terminal-row");
    const id = (item as HTMLElement | null)?.dataset.terminalId;
    return id === undefined ? -1 : ids.indexOf(id);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, id: string) {
    if (event.metaKey || event.ctrlKey) return;
    const from = ids.indexOf(id);
    if (opensContextMenu(event)) {
      event.preventDefault();
      setMenu({ id });
      return;
    }
    if (event.key === "Enter") {
      // Not a click: a row opens with Space or the pointer.
      event.preventDefault();
      setRenaming(id);
      return;
    }
    if (event.altKey) {
      const step =
        event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      const to = from + step;
      if (step === 0 || !reorderable || to < 0 || to >= ids.length) return;
      event.preventDefault();
      // The row keeps focus across the move: the list is keyed by id.
      props.onMove(id, to);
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
    focusRow(ids[Math.max(0, Math.min(ids.length - 1, to))]);
  }

  function onContextMenu(event: ReactMouseEvent, id: string) {
    event.preventDefault();
    setMenu({ id, point: { x: event.clientX, y: event.clientY } });
  }

  /** `away` is a save by blur: focus went somewhere, and stays there. */
  function finishRename(id: string, typed?: string, away = false) {
    const row = props.rows.find((candidate) => candidate.id === id);
    setRenaming(undefined);
    if (row && typed !== undefined) {
      const change = renameTo(typed, row.name, row.automatic);
      if (change) props.onRename(id, change.name);
    }
    // The row is a field until this renders: focus it once it is a row.
    if (!away) refocus.current = id;
  }

  function pickUp(event: DragEvent<HTMLElement>) {
    const index = indexAt(event.target);
    if (!reorderable || index < 0 || renaming !== undefined) return;
    // WebKit will not start a drag with an empty data transfer (`dragging.ts`).
    event.dataTransfer?.setData("text/plain", ids[index]);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    setDragId(ids[index]);
  }

  function over(event: DragEvent<HTMLElement>) {
    if (dragId === undefined) return;
    const gap = gapUnder(event, indexAt, ".terminal-row");
    if (gap === undefined) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    setDropGap((current) => (current === gap ? current : gap));
  }

  function drop(event: DragEvent<HTMLElement>) {
    const gap = gapUnder(event, indexAt, ".terminal-row");
    const moving = dragId;
    const from = moving === undefined ? -1 : ids.indexOf(moving);
    endDrag();
    if (gap === undefined || from < 0 || moving === undefined) return;
    event.preventDefault();
    const landing = landingFor(from, gap);
    if (landing !== from) props.onMove(moving, landing);
  }

  function endDrag() {
    setDragId(undefined);
    setDropGap(undefined);
  }

  const menuRow = menu && props.rows.find((row) => row.id === menu.id);

  return (
    <div
      className="terminal-list"
      onBlur={(event) => {
        // Leaving the list hands the stop back to the open terminal.
        if (event.currentTarget.contains(event.relatedTarget as Node)) return;
        setFocusId(undefined);
      }}
      onDragStart={pickUp}
      onDragOver={over}
      onDrop={drop}
      onDragEnd={endDrag}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node)) return;
        setDropGap(undefined);
      }}
    >
      {props.rows.map((row, index) => {
        const current = props.selected === row.id;
        const state = row.state ?? { kind: "idle" };
        return (
          <div
            key={row.id}
            data-terminal-id={row.id}
            draggable={reorderable && renaming !== row.id}
            className={classes(
              "project-row",
              "terminal-row",
              current && "selected",
              reorderable && "draggable",
              row.id === dragId && "dragging",
              dropEdge(index, ids.length, dropGap),
            )}
          >
            {renaming === row.id ? (
              <RenameField
                row={row}
                onDone={(typed, away) => finishRename(row.id, typed, away)}
              />
            ) : (
              <button
                ref={(element) => {
                  if (element) rowRefs.current.set(row.id, element);
                  else rowRefs.current.delete(row.id);
                }}
                type="button"
                tabIndex={row.id === stopId ? 0 : -1}
                className={classes(
                  "project-link",
                  "tab-link",
                  current && "selected",
                  state.kind === "exited" && "exited",
                  state.kind === "stopped" && "stopped",
                  needsYou(state) && "needs",
                )}
                aria-current={current ? "page" : undefined}
                aria-haspopup="menu"
                aria-label={rowAriaLabel(row.name, state)}
                title={rowTitle(row.name, state)}
                onFocus={() => setFocusId(row.id)}
                onClick={() => props.onSelect(row.id)}
                onDoubleClick={() => setRenaming(row.id)}
                onKeyDown={(event) => onKeyDown(event, row.id)}
                onContextMenu={(event) => onContextMenu(event, row.id)}
              >
                <TerminalGlyph className="tab-glyph" agent={row.agent} />
                <TerminalName name={row.name} base={row.base} />
                <AgentStatusMark state={state} />
                {state.kind === "exited" && (
                  <span className="tab-exit" aria-hidden="true">
                    {exitedShort(state.code)}
                  </span>
                )}
                {state.kind === "stopped" && (
                  <span className="tab-exit" aria-hidden="true">
                    {STOPPED_SHORT}
                  </span>
                )}
              </button>
            )}
          </div>
        );
      })}
      {menu && menuRow && (
        <RowMenu
          key={`${menu.id}@${menu.point?.x},${menu.point?.y}`}
          row={menuRow}
          point={menu.point}
          anchor={rowRefs.current.get(menu.id) ?? null}
          onRename={() => setRenaming(menu.id)}
          onOpenTicket={(key) => props.onOpenTicket(menu.id, key)}
          onSplit={(direction) => props.onSplit?.(menu.id, direction)}
          onRestart={() => restart(menu.id)}
          onCloseTerminal={() => props.onClose(menu.id)}
          onClose={() => setMenu(undefined)}
        />
      )}
    </div>
  );
}

/** The inline field a rename happens in (copy deck `rename.aria`). */
function RenameField(props: {
  row: TerminalRow;
  /** The typed name to save, or nothing for a cancel; `away` for a blur. */
  onDone: (typed?: string, away?: boolean) => void;
}) {
  // Blur saves, as Finder's does; a save already made must not run twice.
  const done = useRef(false);
  function finish(typed?: string, away?: boolean) {
    if (done.current) return;
    done.current = true;
    props.onDone(typed, away);
  }
  return (
    <input
      // Focus moves here as the rename starts, from a row or its menu.
      autoFocus
      className="input row-edit-field"
      aria-label="Terminal name"
      defaultValue={props.row.name}
      placeholder={props.row.automatic}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(event.currentTarget.value);
        } else if (event.key === "Escape") {
          // The app's Esc would clear the board's filter behind the column.
          event.preventDefault();
          event.stopPropagation();
          finish();
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value, true)}
    />
  );
}

/**
 * A terminal row's menu (copy deck `menu.row.*`), at the pointer or, from the
 * keyboard, under the row. Focus goes back to the row when it closes.
 */
function RowMenu(props: {
  row: TerminalRow;
  point?: Point;
  anchor: HTMLElement | null;
  onRename: () => void;
  onOpenTicket: (key: string) => void;
  onSplit: (direction: SplitDirection) => void;
  onRestart: () => void;
  onCloseTerminal: () => void;
  onClose: () => void;
}) {
  const ticket = props.row.ticket;
  // A dead shell never starts again (3.9), so it offers no restart.
  const state = props.row.state;
  const restartable =
    (state?.kind === "exited" && !state.dead) || state?.kind === "stopped";
  useFocusReturn(props.anchor);
  const popover = useRef<HTMLDivElement>(null);
  const [origin] = useState(
    () => props.point ?? belowAnchor(props.anchor) ?? { x: 0, y: 0 },
  );
  const position = usePointPlacement(origin, popover);
  const items: MenuItem[] = [
    {
      kind: "action",
      id: "rename",
      label: "Rename",
      run: props.onRename,
    },
    {
      kind: "action",
      id: "split-vertical",
      label: "Split Vertically",
      hint: "⌘D",
      run: () => props.onSplit("vertical"),
    },
    {
      kind: "action",
      id: "split-horizontal",
      label: "Split Horizontally",
      hint: "⇧⌘D",
      run: () => props.onSplit("horizontal"),
    },
    ...(ticket
      ? [
          {
            kind: "action" as const,
            id: "open-ticket",
            label: `Open Ticket ${ticket}`,
            run: () => props.onOpenTicket(ticket),
          },
        ]
      : []),
    ...(restartable
      ? [
          {
            kind: "action" as const,
            id: "restart",
            label: "Restart Shell",
            run: props.onRestart,
          },
        ]
      : []),
    { kind: "rule", id: "close-rule" },
    {
      kind: "action",
      id: "close",
      label: "Close Terminal",
      // ⌘W closes a pane, so it is this row's only while it has one (5.1;
      // `menu.hint.close`).
      ...((props.row.panes?.length ?? 1) <= 1 && { hint: "⌘W" }),
      run: props.onCloseTerminal,
    },
  ];
  return (
    <MenuList
      label={`${props.row.name} actions`}
      items={items}
      position={position}
      popoverRef={popover}
      onDismiss={props.onClose}
    />
  );
}

/**
 * A terminal's name in a row or the header: the text shortens and a ticket
 * terminal's number does not (LC-291a 3.7), so `LC-7 · Fix the drag 2` is never
 * cut to `LC-7 · Fix the dr…`.
 */
export function TerminalName(props: { name: string; base?: string }) {
  const { text, number } = splitNumber(props.name, props.base);
  return (
    <>
      <span className="tab-name">{text}</span>
      {/* The space is for the name read out loud, `… Fix the drag 2` rather
          than `… drag2`; between flex items it takes no room on screen. */}
      {number && " "}
      {number && <span className="term-name-n">{number}</span>}
    </>
  );
}
