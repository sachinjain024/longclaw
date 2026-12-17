/**
 * Terminals started from a ticket (LC-291a 3.7; ticket § Terminals, _Starting
 * one from a ticket_, and review of scene C).
 *
 * One menu, opened by the ticket panel's **Terminal** button and at the top of
 * a card's and a list row's right-click menu: _New Terminal_ first, then a
 * rule, then the ticket's open terminals by name. The palette lists the same
 * under a group named for the ticket. LongClaw never starts an agent: _New
 * Terminal_ is always a plain shell, with `LONGCLAW_TICKET` set.
 *
 * A ticket's first terminal is named `KEY · title` (copy deck
 * `term.name.ticket`), later ones the next free number (`term.name.ticket.n`).
 * The number is what tells two of them apart, so wherever the name is cut
 * short it is the title that gives way, never the number (`splitNumber`).
 */

import type { TerminalSummary } from "./api";
import { exitedShort, statusWords, terminalState } from "./terminalStatus";

/** One of a ticket's open terminals, as its menus list it. */
export interface TicketTerminal {
  id: string;
  /** The name it goes by: the given one, or the automatic one. */
  name: string;
}

/**
 * The name a new terminal for `key` takes: `KEY · title`, or with the lowest
 * number from 2 that no terminal of the project is called already. Renaming
 * one frees its name, so a number can come round again.
 */
export function ticketTerminalName(
  key: string,
  title: string,
  taken: readonly string[],
): string {
  const base = ticketTerminalBase(key, title);
  const names = new Set(taken);
  if (!names.has(base)) return base;
  let n = 2;
  while (names.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

/** A ticket's first terminal name, which later ones add a number to. */
export function ticketTerminalBase(key: string, title: string): string {
  return `${key} · ${title.trim()}`;
}

/**
 * A ticket terminal's name as the text that may shorten and the number that
 * may not. Only the number this module added is split off, read against the
 * ticket's `base` name: a title's own number (`Upgrade to node 22`) and any
 * other terminal's are the name's, with nothing to keep clear of the ellipsis.
 */
export function splitNumber(
  name: string,
  base: string | undefined,
): { text: string; number?: string } {
  if (!base || !name.startsWith(`${base} `)) return { text: name };
  const number = name.slice(base.length + 1);
  return /^\d+$/.test(number) ? { text: base, number } : { text: name };
}

/**
 * A ticket terminal's name inside that ticket's own menu, where the key says
 * nothing: `LC-291a · Terminals 2` reads `Terminals 2`. A renamed terminal is
 * shown as it was named.
 */
export function nameInTicketMenu(name: string, key: string): string {
  const prefix = `${key} · `;
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

/**
 * The words a ticket's menu says a terminal is doing (copy deck
 * `ticket.term.attached.aria`, `{name}, {status}`), from what the host last
 * said of it (3.8): an ended shell with its code (`status.exited`), a running
 * command, an agent's status (6.2), or an idle prompt. The menu says `exited 1` rather than the header's sentence,
 * whose Return belongs to the pane.
 */
export function terminalStatusWords(
  summary:
    | (Pick<TerminalSummary, "exited" | "exitCode" | "running" | "command"> &
        Partial<Pick<TerminalSummary, "agent">>)
    | undefined,
): string {
  const state = terminalState(summary);
  return state.kind === "exited" ? exitedShort(state.code) : statusWords(state);
}
