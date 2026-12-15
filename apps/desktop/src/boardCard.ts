/**
 * What one board card says: the two lines of copy that differ between a ticket
 * that read and a file that would not.
 *
 * Separate from the component because it is the card's only decision, and the
 * only part of it worth reading on its own. It falls out of that separation that
 * a card presents itself exactly once per render, which is what lets
 * `Board.test.tsx` assert that a change to one ticket re-renders one card.
 */

import {
  CARD_ROWS,
  hasLabelsRow,
  hasSecondRow,
  hasStatusRow,
} from "./boardGeometry";
import { presentDue } from "./dueChip";
import { resolveLabel, resolveLabels, type ResolvedLabel } from "./labels";
import { readEstimate, type DueRung, type ReadEstimate } from "./properties";
import { checklistFraction } from "./tickets";
import type {
  IndexedTicket,
  Label,
  PropertiesConfig,
  TicketPriority,
  TicketRow,
} from "./types";

export interface CardCopy {
  title: string;
  meta: string;
  /** The checklist as a 0–1 ratio, for the meter drawn beside the fraction. */
  progress?: number;
  /** Drawn as its glyph. A file that would not parse has none to draw. */
  priority?: TicketPriority;
  /** Already capped to what the footer holds; a degraded file has none. */
  labels: ResolvedLabel[];
  /**
   * The due date, for the key row. It sits there rather than in the footer
   * because `.card-top` is pinned at 16px and a date is text, so it costs the
   * card no height at all — which is the whole reason a project that enables
   * only Due keeps today's board geometry exactly.
   */
  due?: { text: string; rung: DueRung };
  /**
   * The second footer row, when the ticket has something to put in it. Estimate
   * and type only: the due is in the key row, so a project with Due alone never
   * grows this row on any card.
   */
  second?: CardSecondRow;
  /**
   * The rebuilt rows (LC-291a 3.7, `CARD_ROWS`): the status row, when the
   * ticket has something for it. Absent on today's card, which draws `second`
   * and the footer instead. The labels row is `labels`.
   */
  status?: CardStatusRow;
  /** Whether this is the rebuilt card, so the markup cannot guess. */
  rows: boolean;
}

/**
 * Row 1 of the rebuilt card, in its order: the type as an icon, the points,
 * the checklist fraction and its pie. Later status marks are added at the end.
 */
export interface CardStatusRow {
  type?: ResolvedLabel;
  /** Points as `3pt` (`card.estimate.points`); a size or duration as written. */
  estimate?: ReadEstimate;
  fraction?: string;
  /** The pie's share. Absent on a finished checklist, which draws no pie. */
  pie?: number;
}

export interface CardSecondRow {
  estimate?: ReadEstimate;
  /** A type renders as a chip, so it resolves the way a label does. */
  type?: ResolvedLabel;
}

/**
 * How many chips the footer holds. It never wraps
 * (`screen-specs.md:169-170`), so the checklist fraction costs a chip.
 */
const CARD_LABEL_LIMIT = 2;
const CARD_LABEL_LIMIT_BESIDE_A_FRACTION = 1;
/** On their own row, the labels have the card's width: three, shortening. */
const CARD_LABEL_LIMIT_ON_THEIR_ROW = 3;

/** A file that will not parse still belongs to the project, so it still reads. */
export function presentCard(
  ticket: TicketRow,
  definitions: Record<string, Label>,
  properties: PropertiesConfig,
  now: number,
  rows: boolean = CARD_ROWS,
): CardCopy {
  if (ticket.state === "degraded") {
    return {
      title: ticket.relativePath,
      meta: ticket.readOnly ? "newer format" : "needs repair",
      labels: [],
      rows,
    };
  }
  if (rows) return presentRows(ticket, definitions, properties, now);
  // Whether there is a fraction is also what decides how many chips fit beside
  // it: the footer never wraps, so the fraction costs a chip.
  const fraction = checklistFraction(ticket);
  return {
    title: ticket.title,
    meta: fraction,
    due: presentDue(ticket, properties, now),
    second: hasSecondRow(ticket, properties)
      ? {
          estimate: properties.estimate.enabled
            ? readEstimate(ticket.estimate, properties.estimate)
            : undefined,
          type:
            properties.type.enabled && ticket.type
              ? resolveLabel(ticket.type, properties.type.values)
              : undefined,
        }
      : undefined,
    progress: fraction
      ? ticket.checkedCount / ticket.checklistCount
      : undefined,
    priority: ticket.priority,
    labels: resolveLabels(
      ticket.labels,
      definitions,
      fraction ? CARD_LABEL_LIMIT_BESIDE_A_FRACTION : CARD_LABEL_LIMIT,
    ),
    rows: false,
  };
}

/**
 * The rebuilt card (LC-291a 3.7): the properties row's estimate and type join
 * the checklist on the status row, and the labels have a row of their own.
 */
function presentRows(
  ticket: IndexedTicket,
  definitions: Record<string, Label>,
  properties: PropertiesConfig,
  now: number,
): CardCopy {
  const fraction = checklistFraction(ticket);
  const estimate = properties.estimate.enabled
    ? readEstimate(ticket.estimate, properties.estimate)
    : undefined;
  const status: CardStatusRow | undefined = hasStatusRow(ticket, properties)
    ? {
        type:
          properties.type.enabled && ticket.type
            ? resolveLabel(ticket.type, properties.type.values)
            : undefined,
        estimate:
          estimate &&
          estimate.kind === "known" &&
          properties.estimate.system === "fibonacci"
            ? { kind: "known", text: `${estimate.text}pt` }
            : estimate,
        fraction: fraction || undefined,
        pie:
          fraction && ticket.checkedCount < ticket.checklistCount
            ? ticket.checkedCount / ticket.checklistCount
            : undefined,
      }
    : undefined;
  return {
    title: ticket.title,
    meta: fraction,
    due: presentDue(ticket, properties, now),
    priority: ticket.priority,
    status,
    labels: hasLabelsRow(ticket)
      ? resolveLabels(ticket.labels, definitions, CARD_LABEL_LIMIT_ON_THEIR_ROW)
      : [],
    rows: true,
  };
}
