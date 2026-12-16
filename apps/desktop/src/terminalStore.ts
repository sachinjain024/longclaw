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

/**
 * A project's terminals, in sidebar order, and the names people gave them
 * (LC-291a 3.3).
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
   * or typed back gives this name back rather than `{dir} · {command}`, and
   * the number stays held until the terminal closes.
   */
  ticketNames?: Record<string, string>;
  /**
   * The terminals whose shells are dead (3.9; review of scene I): each ended
   * while its project's folder could not be found. They stay dead once the
   * folder is found again, because a dead shell never starts somewhere else.
   */
  dead?: readonly string[];
};

/**
 * What a terminal's area shows: one pane, naming the host terminal in it.
 * Splits (5.1) add a second kind beside this one.
 */
export type TerminalLayout = { kind: "pane"; id: string };

/** One sidebar row, as `store.rs` keeps it. */
export interface StoredTerminal {
  id: string;
  name: string | null;
  ticket: string | null;
  ticketName: string | null;
  dead: boolean;
  layout: TerminalLayout;
}

/** The whole store, keyed by project id (`ipc-contract.json`). */
export interface TerminalStoreDocument {
  version: 1;
  projects: Record<
    string,
    { selected: string | null; terminals: StoredTerminal[] }
  >;
}

/** The sidebar's terminals, as the document keeps them. */
export function toStoreDocument(
  terminals: Record<string, ProjectTerminals>,
): TerminalStoreDocument {
  const projects: TerminalStoreDocument["projects"] = {};
  for (const [projectId, group] of Object.entries(terminals)) {
    projects[projectId] = {
      selected: group.selected ?? null,
      terminals: group.ids.map((id) => ({
        id,
        name: group.names?.[id] ?? null,
        ticket: group.tickets?.[id] ?? null,
        ticketName: group.ticketNames?.[id] ?? null,
        dead: Boolean(group.dead?.includes(id)),
        layout: { kind: "pane", id },
      })),
    };
  }
  return { version: 1, projects };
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
    if (names) group.names = names;
    if (tickets) group.tickets = tickets;
    if (ticketNames) group.ticketNames = ticketNames;
    if (dead.length > 0) group.dead = dead;
    terminals[projectId] = group;
  }
  return terminals;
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
    };
  }
  return next;
}

/** Every terminal the sidebar holds, across projects. */
export function storedTerminalIds(
  terminals: Record<string, ProjectTerminals>,
): string[] {
  return Object.values(terminals).flatMap((group) => group.ids);
}

/**
 * The sidebar's terminals less any the host no longer holds: what a
 * reattach finds. A project whose last tab went is back on Board. Returns
 * `terminals` itself when nothing went.
 *
 * A terminal the host has forgotten is forgotten here too, for now: bringing
 * one back as a fresh shell in its place after a logout or restart of the
 * Mac is 4.2's.
 */
export function keepLive(
  terminals: Record<string, ProjectTerminals>,
  live: ReadonlySet<string>,
): Record<string, ProjectTerminals> {
  if (storedTerminalIds(terminals).every((id) => live.has(id)))
    return terminals;
  const kept = (record?: Record<string, string>) =>
    record &&
    Object.fromEntries(Object.entries(record).filter(([id]) => live.has(id)));
  const next: Record<string, ProjectTerminals> = {};
  for (const [projectId, group] of Object.entries(terminals)) {
    if (group.ids.every((id) => live.has(id))) {
      next[projectId] = group;
      continue;
    }
    next[projectId] = {
      ids: group.ids.filter((id) => live.has(id)),
      selected:
        group.selected !== undefined && live.has(group.selected)
          ? group.selected
          : undefined,
      names: kept(group.names),
      tickets: kept(group.tickets),
      ticketNames: kept(group.ticketNames),
      dead: group.dead?.filter((id) => live.has(id)),
    };
  }
  return next;
}

/**
 * Hands `write` one value at a time, and of those that arrived while one was
 * in flight only the latest: two writes racing to the file could otherwise
 * land in the wrong order and leave the older layout on disk. A failed write
 * is not retried; the next change writes again.
 */
export function latestWriter<T>(
  write: (value: T) => Promise<void>,
): (value: T) => void {
  let busy = false;
  let owed: { value: T } | undefined;
  const run = (value: T) => {
    busy = true;
    void write(value)
      .catch(() => {
        // The layout still works for this session; a failure to keep it is
        // not a failure to apply it, and there is no surface to say so on.
      })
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
