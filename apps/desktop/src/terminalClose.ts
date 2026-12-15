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
 * The command, unless the name already ends with it: an automatic name is
 * `{dir} · {command}`, and saying it twice reads as two things running.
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
  body: "A process is still running here. Closing stops it.",
  confirm: "Close",
  cancel: "Cancel",
} as const;

export const QUIT_STOP_COPY = {
  title: "Quit and stop all terminals?",
  body: "These are still running, and quitting this way stops them:",
  note: "Use ⌘Q to only quit the app. The processes keep running and will be here when you open the app again.",
  confirm: "Quit and Stop",
  more: (count: number) => `and ${count} more`,
} as const;
