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

/** A terminal and the project it belongs to (4.2). */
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
    group.ids.filter((id) => !held.has(id)).map((id) => ({ projectId, id })),
  );
}

/**
 * `group` with `fresh` in `id`'s place (3.8, 4.2): its position, the tab if
 * it was on it, the name given it, and the ticket it was started for. What
 * `id` was is left to whoever closes it.
 */
export function replaceTerminal(
  group: ProjectTerminals,
  id: string,
  fresh: string,
): ProjectTerminals {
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
