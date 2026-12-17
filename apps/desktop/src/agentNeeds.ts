import type { TerminalSummary } from "./api";
import { automaticName } from "./terminalNames";
import { needsAnnouncement, needsYou, terminalState } from "./terminalStatus";
import {
  focusedPaneOf,
  groupPaneIds,
  rowOfPane,
  type ProjectTerminals,
} from "./terminalStore";

/**
 * The agents that need you, across every project (LC-291a 6.2): the rail's
 * count on each tile, and `live.needs` when one starts to.
 *
 * An agent is a pane: a split terminal running two agents that both wait on
 * the person counts two. A pane whose shell the host no longer holds (`gone`:
 * stopped with a crashed host, or reattaching) is not counted, because what
 * the host last said of it is no longer true.
 */
export interface NeedingPane {
  projectId: string;
  row: string;
  pane: string;
}

/** Every pane whose agent needs you now. */
export function needingPanes(
  terminals: Readonly<Record<string, ProjectTerminals>>,
  summaries: ReadonlyMap<string, TerminalSummary>,
  gone: ReadonlySet<string> = new Set(),
): NeedingPane[] {
  const found: NeedingPane[] = [];
  for (const [projectId, group] of Object.entries(terminals)) {
    for (const pane of groupPaneIds(group)) {
      if (gone.has(pane)) continue;
      if (!needsYou(terminalState(summaries.get(pane)))) continue;
      const row = rowOfPane(group, pane);
      if (row !== undefined) found.push({ projectId, row, pane });
    }
  }
  return found;
}

/** The rail's badge: how many of each project's agents need you. */
export function needsByProject(
  panes: readonly NeedingPane[],
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const { projectId } of panes)
    counts.set(projectId, (counts.get(projectId) ?? 0) + 1);
  return counts;
}

/**
 * `live.needs` for each pane in `now` that was not in `before`: `{name}:
 * {agent} needs your input`, with the terminal's name as its row shows it.
 */
export function newlyNeeding(
  before: ReadonlySet<string>,
  now: readonly NeedingPane[],
  terminals: Readonly<Record<string, ProjectTerminals>>,
  summaries: ReadonlyMap<string, TerminalSummary>,
): string[] {
  return now
    .filter(({ pane }) => !before.has(pane))
    .flatMap(({ projectId, row, pane }) => {
      const agent = summaries.get(pane)?.agent?.agent;
      if (!agent) return [];
      const group = terminals[projectId];
      const name =
        group?.names?.[row] ??
        group?.ticketNames?.[row] ??
        automaticName(summaries.get(focusedPaneOf(group, row)));
      return [needsAnnouncement(name, agent)];
    });
}
