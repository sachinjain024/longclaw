import type { TerminalSummary } from "./api";

/**
 * What a terminal is doing, as its row, its header and a ticket's menu say it
 * (LC-291a 3.8; ticket § Terminals, _Statuses after the name_; copy deck
 * `status.*`, `term.row.aria`).
 *
 * Built so far: an ended shell, a running command and an idle prompt, from
 * what the host lists each second, a dead shell (3.9): one that ended in a
 * project whose folder could not be found, which never starts again, and a
 * stopped one (4.2), whose shell went with a crashed host. The
 * agent statuses (needs you, working, done) come from the agents' hooks and
 * arrive with them (6.1, 6.2).
 */
export type TerminalState =
  | {
      kind: "exited";
      /** `null` when there is no code to give: a signal ended the shell, or
       *  it was adopted in a handover and was not the host's to collect. */
      code: number | null;
      /** Ended while its project's folder could not be found (3.9; review of
       *  scene I): Return starts nothing, and only Close Terminal is left. */
      dead?: true;
    }
  /**
   * The shell went with the terminal host, which crashed while the app was
   * open (4.2; copy deck `status.stopped`): it did not end itself, so it has
   * no code, and the pane keeps the screen it last showed.
   */
  | { kind: "stopped" }
  | { kind: "running"; command: string }
  | { kind: "idle" };

/**
 * The state the host's latest word on a terminal says, idle until it speaks.
 * `dead` says the shell, once ended, is dead (3.9); a live shell is not.
 */
export function terminalState(
  summary:
    | Pick<TerminalSummary, "exited" | "exitCode" | "running" | "command">
    | undefined,
  dead = false,
): TerminalState {
  if (summary?.exited)
    return dead
      ? { kind: "exited", code: summary.exitCode, dead: true }
      : { kind: "exited", code: summary.exitCode };
  // The host's running rule (3.6): anything besides the shell, in front or
  // behind, with the foreground command as its name.
  if (summary?.running && summary.command)
    return { kind: "running", command: summary.command };
  return { kind: "idle" };
}

/** The row's right edge and a ticket's menu after a host crash:
 *  `status.stopped`. */
export const STOPPED_SHORT = "stopped";

/** The row's right edge and a ticket's menu: `status.exited`, or
 *  `status.exited.nocode` when there is no code to give. */
export function exitedShort(code: number | null): string {
  return code === null ? "exited" : `exited ${code}`;
}

/** The header, which keeps an ended shell's words because they say what
 *  Return does: `status.exited.long`, or `status.exited.long.nocode`. A dead
 *  shell's drop the second sentence, because Return does nothing there:
 *  `status.exited.dead`, or `status.exited.dead.nocode` (3.9). */
export function exitedLong(code: number | null, dead = false): string {
  if (dead)
    return code === null
      ? "The shell exited."
      : `The shell exited with code ${code}.`;
  return code === null
    ? "The shell exited. Press Return to start a new one."
    : `The shell exited with code ${code}. Press Return to start a new one.`;
}

/** The words for a state, as the row's tooltip and the header read them. */
export function statusWords(state: TerminalState): string {
  switch (state.kind) {
    case "exited":
      return exitedLong(state.code, state.dead);
    case "stopped":
      return "The shell stopped unexpectedly";
    case "running":
      return `${state.command} is running`;
    case "idle":
      return "Idle";
  }
}

/**
 * `term.row.aria`: `{name}, {status}`. An idle shell's row is its name alone:
 * the ticket says an idle shell shows nothing, and `status.idle` is read out
 * only in the header.
 */
export function rowAriaLabel(name: string, state: TerminalState): string {
  return state.kind === "idle" ? name : `${name}, ${statusWords(state)}`;
}

/** The row's tooltip: the status in words, or the name while there is none. */
export function rowTitle(name: string, state: TerminalState): string {
  return state.kind === "idle" ? name : statusWords(state);
}
