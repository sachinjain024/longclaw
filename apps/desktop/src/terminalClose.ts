/**
 * Closing a terminal and quitting with every terminal stopped (LC-291a 3.6;
 * ticket § Keyboard, _⌘W_ and _Window and quit_; review of scene E).
 *
 * - **⌘W closes the open terminal**, from its pane, its header's Close, the
 *   row menu's _Close Terminal_ or the pane menu's _Close Pane_. A terminal
 *   with nothing running closes at once; one running anything, an agent, a
 *   command or a background job, asks first, in one generic sentence. What
 *   "running" means is the host's rule (`jobs.rs`), asked at the moment of
 *   the press rather than read from the sidebar's last poll.
 * - **Board cannot be closed.** ⌘W there does nothing, and with _Close
 *   Window_ no longer holding the key the Mac beeps.
 * - **⌥⌘Q** lists what is still running, across every project, and asks
 *   before it stops them and quits. With nothing running it quits at once.
 *
 * Splits arrive with 5.1: until then a terminal is its one pane, so _Close
 * Pane_ and ⌘W close the terminal, and `close.title.pane` waits for them.
 */

import type { TerminalSummary } from "./api";

/** How many running terminals the Quit and Stop warning names. */
export const QUIT_STOP_LISTED = 4;

/** Whether closing this terminal stops something besides an idle shell. */
export function closeNeedsWarning(summary: TerminalSummary | undefined) {
  return Boolean(summary && !summary.exited && summary.running);
}

/** One line of the Quit and Stop warning: a terminal and what it runs. */
export interface RunningLine {
  id: string;
  name: string;
  command: string | null;
}

/**
 * What the Quit and Stop warning lists: the first few running terminals, and
 * how many more there are (`quitstop.more`). `name` gives a terminal's name,
 * whichever project holds it.
 */
export function quitStopLines(
  summaries: readonly TerminalSummary[],
  name: (summary: TerminalSummary) => string,
): { shown: RunningLine[]; more: number } {
  const running = summaries.filter(
    (summary) => !summary.exited && summary.running,
  );
  return {
    shown: running.slice(0, QUIT_STOP_LISTED).map((summary) => {
      const named = name(summary);
      return { id: summary.id, name: named, command: unsaid(named, summary) };
    }),
    more: Math.max(0, running.length - QUIT_STOP_LISTED),
  };
}

/**
 * What _Remove from app_ lists as closing (LC-291a 3.9; copy deck
 * `remove.terminals`): the project's terminals whose shells are still live,
 * idle ones included, since removing stops every one, in sidebar order, the
 * first few named and the rest counted. An ended shell has nothing left to
 * stop, so it is closed without being listed. A terminal the host has not
 * described yet is live.
 */
export function removalLines(
  ids: readonly string[],
  summaries: ReadonlyMap<string, TerminalSummary>,
  name: (id: string) => string,
): { shown: RunningLine[]; more: number } {
  const live = ids.filter((id) => !summaries.get(id)?.exited);
  return {
    shown: live.slice(0, QUIT_STOP_LISTED).map((id) => {
      const named = name(id);
      const summary = summaries.get(id);
      return {
        id,
        name: named,
        command: summary?.running ? unsaid(named, summary) : null,
      };
    }),
    more: Math.max(0, live.length - QUIT_STOP_LISTED),
  };
}

/**
 * The command, unless the name already says it: an automatic name is the
 * command itself (19.3), and saying it twice reads as two things running. A
 * name ending in ` · {command}` is one given before 19.3 or by hand.
 */
function unsaid(name: string, summary: TerminalSummary): string | null {
  const command = summary.command?.trim();
  if (!command || name === command || name.endsWith(` · ${command}`))
    return null;
  return command;
}

/**
 * The tab after closing terminal `closed`: the terminal that took its place
 * in the list, or the one before it when it was last, or Board (`undefined`)
 * when none is left. Closing a terminal that is not the open tab leaves the
 * open tab where it is.
 */
export function tabAfterClose(
  ids: readonly string[],
  closed: string,
  selected: string | undefined,
): string | undefined {
  if (selected !== closed) return selected;
  const at = ids.indexOf(closed);
  const left = ids.filter((id) => id !== closed);
  if (at < 0 || left.length === 0) return undefined;
  return left[Math.min(at, left.length - 1)];
}

/** Copy deck `close.*` and `quitstop.*`, settled in review of scene E. */
export const CLOSE_COPY = {
  title: (name: string) => `Close “${name}”?`,
  /** ⌘W on one pane of a split (5.1). */
  titlePane: "Close this pane?",
  body: "A process is still running here. Closing stops it.",
  confirm: "Close",
  confirmPane: "Close Pane",
  cancel: "Cancel",
} as const;

export const QUIT_STOP_COPY = {
  title: "Quit and stop all terminals?",
  body: "These are still running, and quitting this way stops them:",
  note: "Use ⌘Q to only quit the app. The processes keep running and will be here when you open the app again.",
  confirm: "Quit and Stop",
  more: (count: number) => `and ${count} more`,
} as const;

/**
 * Copy deck `life.handover*` (LC-291a 7.1): the project column's notice
 * after an update whose handover failed, and _Restart Terminals_' warning.
 * The notice and its button were approved with scene H; the warning's three
 * rows are new in 7.1 and were approved in 7.1a. The warning names nothing:
 * this version cannot ask the previous version's host what is running.
 */
export const HANDOVER_COPY = {
  notice: "Your terminals are still running on the previous version.",
  action: "Restart Terminals",
  title: "Restart all terminals?",
  body: "They are still running on the previous version. Restarting stops every process in them and starts a new shell in each terminal's place.",
  confirm: "Restart Terminals",
} as const;

/**
 * Copy deck `remove.*` with the terminals flag on (3.9), settled in review of
 * scene I. The body is the same with or without terminals; the list follows
 * when there are live ones. `more` is `remove.terminals.more`, new in 3.9.
 */
export const REMOVE_COPY = {
  body: "Project files and tickets live in the directory. You can open the project anytime later.",
  terminals: "The following active terminals will get closed:",
  more: (count: number) => `and ${count} more`,
} as const;
