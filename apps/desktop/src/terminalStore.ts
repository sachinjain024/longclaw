/**
 * The terminals the app reopens with (LC-291a 4.1; ticket § Surviving
 * restarts and § State, per machine).
 *
 * The shells outlive the app in the terminal host, which also keeps their
 * screens and scrollback. What the host does not know — which project a
 * terminal belongs to, its place in the sidebar, the name given it, the
 * ticket it was started from, and the tab each project was last on — is kept
 * in the `TerminalStore` (`terminal/store.rs`), in Application Support and
 * never in `.longclaw/`. This module turns the sidebar's state into that
 * document and back, and decides what survives a reattach.
 */

import { tabAfterClose } from "./terminalClose";
import {
  leaves,
  neighbour,
  pane,
  removePane,
  replacePane,
  splitPane,
  type PaneDirection,
  type SplitDirection,
  type TerminalLayout,
} from "./terminalLayout";

export type { TerminalLayout } from "./terminalLayout";

/**
 * A project's terminals, in sidebar order, and the names people gave them
 * (LC-291a 3.3).
 *
 * A row's id is the host terminal it was started with. Unsplit, that is its
 * one pane; split (5.1), its panes are `layouts[id]`'s leaves, and the row
 * keeps its id for the session once that first pane is closed out of the
 * split, so its stage is not remounted. The store writes a row left with one
 * pane under that pane's id (`toStoreDocument`). Everything
 * said of a shell — `dead` here, and the lifecycle's stopped, lost and
 * reconnecting sets — names a pane; everything said of a row — its name,
 * ticket and place — names the row.
 */
export type ProjectTerminals = {
  ids: string[];
  selected?: string;
  names?: Record<string, string>;
  /** The ticket each was started from, by id (3.7): `LONGCLAW_TICKET`. */
  tickets?: Record<string, string>;
  /**
   * The name a ticket's terminal was started with, `KEY · title` or with its
   * number (3.7). It stands in for the automatic name, so a rename emptied
   * or typed back gives this name back rather than the command, and
   * the number stays held until the terminal closes.
   */
  ticketNames?: Record<string, string>;
  /**
   * The terminals whose shells are dead (3.9; review of scene I): each ended
   * while its project's folder could not be found. They stay dead once the
   * folder is found again, because a dead shell never starts somewhere else.
   */
  dead?: readonly string[];
  /**
   * Each split terminal's panes (5.1), by row id. A row without one is the
   * single pane its id names.
   */
  layouts?: Record<string, TerminalLayout>;
  /** The pane of a split terminal that has focus (5.1), by row id. */
  focused?: Record<string, string>;
};

/** A row's panes, laid out. */
export function layoutOf(
  group: ProjectTerminals | undefined,
  row: string,
): TerminalLayout {
  return group?.layouts?.[row] ?? pane(row);
}

/** A row's panes, first to last. */
export function panesOf(
  group: ProjectTerminals | undefined,
  row: string,
): string[] {
  return leaves(layoutOf(group, row));
}

/** The pane of a row that has focus, or would take it. */
export function focusedPaneOf(
  group: ProjectTerminals | undefined,
  row: string,
): string {
  const panes = panesOf(group, row);
  const focused = group?.focused?.[row];
  return focused !== undefined && panes.includes(focused) ? focused : panes[0];
}

/** The row a pane is in. */
export function rowOfPane(
  group: ProjectTerminals | undefined,
  id: string,
): string | undefined {
  return group?.ids.find((row) => panesOf(group, row).includes(id));
}

/** Every pane of every row in a project, in sidebar order. */
export function groupPaneIds(group: ProjectTerminals | undefined): string[] {
  return (group?.ids ?? []).flatMap((row) => panesOf(group, row));
}

/** A record with `key` set, or taken out when `value` is undefined. */
function withEntry<T>(
  record: Record<string, T> | undefined,
  key: string,
  value: T | undefined,
): Record<string, T> | undefined {
  const next = { ...record };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * `group` with `row`'s `target` pane split (⌘D, ⇧⌘D; 5.1): `fresh` takes the
 * second half, and focus.
 */
export function splitTerminal(
  group: ProjectTerminals,
  row: string,
  target: string,
  fresh: string,
  direction: SplitDirection,
): ProjectTerminals {
  return {
    ...group,
    layouts: withEntry(
      group.layouts,
      row,
      splitPane(layoutOf(group, row), target, fresh, direction),
    ),
    focused: withEntry(group.focused, row, fresh),
  };
}

/** `group` with `row`'s panes laid out as `layout` (a divider's drag). */
export function withLayout(
  group: ProjectTerminals,
  row: string,
  layout: TerminalLayout,
): ProjectTerminals {
  return { ...group, layouts: withEntry(group.layouts, row, layout) };
}

/** `group` with `row`'s focus on `id` (a click, ⌥⌘ + an arrow). */
export function withFocusedPane(
  group: ProjectTerminals,
  row: string,
  id: string,
): ProjectTerminals {
  if (focusedPaneOf(group, row) === id) return group;
  return {
    ...group,
    focused: withEntry(
      group.focused,
      row,
      // An unsplit row's focus is its one pane, and is not written down.
      group.layouts?.[row] ? id : undefined,
    ),
  };
}

/**
 * `group` with the pane `id` closed out of its split (⌘W, _Close Pane_):
 * its sibling takes its room, and focus, if it had it, moves to the pane
 * beside it. A row's last pane is closed with the row (`withoutTerminal`).
 */
export function withoutPane(
  group: ProjectTerminals,
  id: string,
): ProjectTerminals {
  const row = rowOfPane(group, id);
  if (row === undefined) return group;
  const layout = layoutOf(group, row);
  const left = removePane(layout, id);
  if (left === undefined) return withoutTerminal(group, row);
  let focused = group.focused?.[row];
  if (focused === id || focused === undefined) {
    const directions: PaneDirection[] = ["left", "up", "right", "down"];
    focused =
      directions
        .map((direction) => neighbour(layout, id, direction))
        .find((one) => one !== undefined) ?? leaves(left)[0];
  }
  const single = left.kind === "pane" && left.id === row;
  return {
    ...group,
    layouts: withEntry(group.layouts, row, single ? undefined : left),
    focused: withEntry(group.focused, row, single ? undefined : focused),
    dead: group.dead?.filter((one) => one !== id),
  };
}

/**
 * `group` without `row` and everything said of it or its panes (⌘W on a last
 * pane, _Close Terminal_; 3.6). The tab moves to the row that took its
 * place, or to Board.
 */
export function withoutTerminal(
  group: ProjectTerminals,
  row: string,
): ProjectTerminals {
  const panes = panesOf(group, row);
  const without = <T>(record?: Record<string, T>) => {
    const next = { ...record };
    delete next[row];
    return next;
  };
  const layouts = without(group.layouts);
  const focused = without(group.focused);
  return {
    ids: group.ids.filter((one) => one !== row),
    selected: tabAfterClose(group.ids, row, group.selected),
    names: without(group.names),
    tickets: without(group.tickets),
    ticketNames: without(group.ticketNames),
    dead: group.dead?.filter((one) => !panes.includes(one) && one !== row),
    ...(Object.keys(layouts).length > 0 && { layouts }),
    ...(Object.keys(focused).length > 0 && { focused }),
  };
}

/** One sidebar row, as `store.rs` keeps it. */
export interface StoredTerminal {
  id: string;
  name: string | null;
  ticket: string | null;
  ticketName: string | null;
  dead: boolean;
  layout: TerminalLayout;
  /** A split terminal's focused pane (5.1). */
  focused?: string;
}

/** The whole store, keyed by project id (`ipc-contract.json`). */
export interface TerminalStoreDocument {
  version: 1;
  projects: Record<
    string,
    {
      selected: string | null;
      terminals: StoredTerminal[];
      /**
       * The panes whose shell went with a crashed host while the app was
       * open (LC-291a 10.10): the next launch brings them back stopped,
       * offering a resume, rather than starting them again. Absent when
       * there are none, as a pre-10.10 build wrote it.
       */
      stopped?: string[];
    }
  >;
}

/**
 * The sidebar's terminals, as the document keeps them, with which of their
 * panes stopped with a crashed host (10.10). A stopped pane no row holds any
 * more is left out.
 */
export function toStoreDocument(
  terminals: Record<string, ProjectTerminals>,
  stopped: ReadonlySet<string> = new Set(),
): TerminalStoreDocument {
  const projects: TerminalStoreDocument["projects"] = {};
  for (const [projectId, group] of Object.entries(terminals)) {
    /**
     * The id each row is written under. A row whose first pane was closed out
     * of a split, leaving one pane, is written under that pane's id, exactly
     * as 4.1 wrote an unsplit terminal: a pre-5.1 build takes a terminal's id
     * for its shell, and would otherwise relaunch the closed one and leave
     * the live one with no row (5.1 review). The next launch reads it so.
     */
    const storedId = (id: string) => {
      const layout = group.layouts?.[id];
      return layout?.kind === "pane" ? layout.id : id;
    };
    const stoppedPanes = groupPaneIds(group).filter((id) => stopped.has(id));
    projects[projectId] = {
      ...(stoppedPanes.length > 0 && { stopped: stoppedPanes }),
      selected: group.selected === undefined ? null : storedId(group.selected),
      terminals: group.ids.map((row) => {
        const id = storedId(row);
        const held = group.layouts?.[row];
        const layout = held?.kind === "split" ? held : undefined;
        const focused = layout ? group.focused?.[row] : undefined;
        return {
          id,
          name: group.names?.[row] ?? null,
          ticket: group.tickets?.[row] ?? null,
          ticketName: group.ticketNames?.[row] ?? null,
          dead: Boolean(group.dead?.includes(id)),
          // Unsplit, exactly as 4.1 wrote it, so a store with no split is
          // still one a pre-5.1 build reads.
          layout: layout ? storedLayout(layout, id, group.dead) : pane(id),
          ...(focused !== undefined &&
            leaves(layout!).includes(focused) && { focused }),
        };
      }),
    };
  }
  return { version: 1, projects };
}

/** A split's leaves as stored: a dead pane other than the row's own says so. */
function storedLayout(
  layout: TerminalLayout,
  row: string,
  dead: readonly string[] | undefined,
): TerminalLayout {
  if (layout.kind === "pane")
    return layout.id !== row && dead?.includes(layout.id)
      ? { kind: "pane", id: layout.id, dead: true }
      : pane(layout.id);
  return {
    ...layout,
    first: storedLayout(layout.first, row, dead),
    second: storedLayout(layout.second, row, dead),
  };
}

/** A stored layout as the app holds it, and its dead panes. */
function heldLayout(layout: TerminalLayout, dead: string[]): TerminalLayout {
  if (layout.kind === "pane") {
    if (layout.dead) dead.push(layout.id);
    return pane(layout.id);
  }
  return {
    ...layout,
    first: heldLayout(layout.first, dead),
    second: heldLayout(layout.second, dead),
  };
}

/** The document, as the sidebar's terminals. */
export function fromStoreDocument(
  document: TerminalStoreDocument,
): Record<string, ProjectTerminals> {
  const terminals: Record<string, ProjectTerminals> = {};
  for (const [projectId, state] of Object.entries(document.projects)) {
    const ids = state.terminals.map((terminal) => terminal.id);
    const group: ProjectTerminals = { ids };
    if (state.selected !== null && ids.includes(state.selected))
      group.selected = state.selected;
    const record = (pick: (terminal: StoredTerminal) => string | null) => {
      const entries = state.terminals.flatMap((terminal) => {
        const value = pick(terminal);
        return value === null ? [] : [[terminal.id, value] as const];
      });
      return entries.length > 0 ? Object.fromEntries(entries) : undefined;
    };
    const names = record((terminal) => terminal.name);
    const tickets = record((terminal) => terminal.ticket);
    const ticketNames = record((terminal) => terminal.ticketName);
    const dead = state.terminals
      .filter((terminal) => terminal.dead)
      .map((terminal) => terminal.id);
    const layouts: Record<string, TerminalLayout> = {};
    const focused: Record<string, string> = {};
    for (const terminal of state.terminals) {
      const layout = heldLayout(terminal.layout, dead);
      if (layout.kind === "pane" && layout.id === terminal.id) continue;
      layouts[terminal.id] = layout;
      const panes = leaves(layout);
      focused[terminal.id] =
        terminal.focused !== undefined && panes.includes(terminal.focused)
          ? terminal.focused
          : panes[0];
    }
    if (Object.keys(layouts).length > 0) {
      group.layouts = layouts;
      group.focused = focused;
    }
    if (names) group.names = names;
    if (tickets) group.tickets = tickets;
    if (ticketNames) group.ticketNames = ticketNames;
    if (dead.length > 0) group.dead = dead;
    terminals[projectId] = group;
  }
  return terminals;
}

/** The panes the document says stopped with a crashed host (10.10). */
export function storedStoppedIds(document: TerminalStoreDocument): string[] {
  return Object.values(document.projects).flatMap(
    (state) => state.stopped ?? [],
  );
}

/**
 * What was stored, with anything the sidebar came to hold before the store
 * answered after it: a terminal started in that moment keeps its row, below
 * the stored ones, and a tab chosen in it wins.
 */
export function withStored(
  stored: Record<string, ProjectTerminals>,
  current: Record<string, ProjectTerminals>,
): Record<string, ProjectTerminals> {
  const next = { ...stored };
  for (const [projectId, group] of Object.entries(current)) {
    const kept = stored[projectId];
    if (!kept) {
      next[projectId] = group;
      continue;
    }
    const dead = [...(kept.dead ?? []), ...(group.dead ?? [])];
    next[projectId] = {
      ids: [...kept.ids, ...group.ids.filter((id) => !kept.ids.includes(id))],
      selected: group.selected ?? kept.selected,
      names: { ...kept.names, ...group.names },
      tickets: { ...kept.tickets, ...group.tickets },
      ticketNames: { ...kept.ticketNames, ...group.ticketNames },
      ...(dead.length > 0 && { dead: [...new Set(dead)] }),
      ...((kept.layouts || group.layouts) && {
        layouts: { ...kept.layouts, ...group.layouts },
        focused: { ...kept.focused, ...group.focused },
      }),
    };
  }
  return next;
}

/** Every pane the sidebar holds, across projects: its host terminals. */
export function storedTerminalIds(
  terminals: Record<string, ProjectTerminals>,
): string[] {
  return Object.values(terminals).flatMap(groupPaneIds);
}

/** A pane's host terminal and the project it belongs to (4.2). */
export type TerminalPlace = { projectId: string; id: string };

/**
 * The terminals the sidebar holds that the host does not (LC-291a 4.2), in
 * sidebar order with the project each belongs to: what a reattach finds gone.
 * The shells stopped while the app was closed — a logout, a restart of the
 * Mac, or the host crashing with nobody watching — and each comes back as a
 * fresh shell in its place, or dead where its project's folder is missing.
 */
export function notHeld(
  terminals: Record<string, ProjectTerminals>,
  held: ReadonlySet<string>,
): TerminalPlace[] {
  return Object.entries(terminals).flatMap(([projectId, group]) =>
    groupPaneIds(group)
      .filter((id) => !held.has(id))
      .map((id) => ({ projectId, id })),
  );
}

/**
 * The highest host id number any row or pane names, in every project
 * (5.1), for `createTerminal`'s floor: the host numbers a new shell above
 * it. A host that adopted none of these shells (after a reboot or a crash)
 * counts from `t1` again, and a split row keeps its id after its panes are
 * replaced, so without the floor a fresh shell could take an id a row
 * already has. That merged two rows into one, and the store refused every
 * write after. `0` when nothing is named.
 */
export function idFloor(terminals: Record<string, ProjectTerminals>): number {
  let floor = 0;
  for (const group of Object.values(terminals)) {
    for (const id of [...group.ids, ...groupPaneIds(group)]) {
      const number = /^t(\d+)$/.exec(id)?.[1];
      if (number !== undefined) floor = Math.max(floor, Number(number));
    }
  }
  return floor;
}

/**
 * `group` with `fresh` in `id`'s place (3.8, 4.2): its position, the tab if
 * it was on it, the name given it, and the ticket it was started for. What
 * `id` was is left to whoever closes it. In a split (5.1) the shell is one
 * pane's, so only that pane changes, and the row keeps its id.
 */
export function replaceTerminal(
  group: ProjectTerminals,
  id: string,
  fresh: string,
): ProjectTerminals {
  const row = rowOfPane(group, id);
  const layout = row === undefined ? undefined : group.layouts?.[row];
  if (row !== undefined && layout) {
    return {
      ...group,
      layouts: withEntry(group.layouts, row, replacePane(layout, id, fresh)),
      focused:
        group.focused?.[row] === id
          ? withEntry(group.focused, row, fresh)
          : group.focused,
    };
  }
  const moved = <T>(record?: Record<string, T>) => {
    if (!record || !(id in record)) return record;
    const { [id]: value, ...rest } = record;
    return { ...rest, [fresh]: value };
  };
  return {
    ids: group.ids.map((one) => (one === id ? fresh : one)),
    selected: group.selected === id ? fresh : group.selected,
    names: moved(group.names),
    tickets: moved(group.tickets),
    ticketNames: moved(group.ticketNames),
    dead: group.dead,
    ...(group.layouts && { layouts: group.layouts }),
    ...(group.focused && { focused: group.focused }),
  };
}

/**
 * Hands `write` one value at a time, and of those that arrived while one was
 * in flight only the latest: two writes racing to the file could otherwise
 * land in the wrong order and leave the older layout on disk. A failed write
 * is handed to `failed` and not retried; the next change writes again.
 */
export function latestWriter<T>(
  write: (value: T) => Promise<void>,
  failed: (error: unknown) => void = () => {},
): (value: T) => void {
  let busy = false;
  let owed: { value: T } | undefined;
  const run = (value: T) => {
    busy = true;
    void write(value)
      .catch(failed)
      .finally(() => {
        busy = false;
        const next = owed;
        owed = undefined;
        if (next) run(next.value);
      });
  };
  return (value) => {
    if (busy) owed = { value };
    else run(value);
  };
}
