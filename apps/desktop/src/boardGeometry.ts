/**
 * Where the things in one scroller sit, so it can render only the ones on screen.
 *
 * `runningOffsets`, `indexAt` and `windowFor` know nothing about cards: hand them
 * strides and they answer which slots a viewport touches. A board column's slots
 * are its cards; the issue list's are its group headers and its rows
 * (`listGeometry.ts`). Both surfaces window through this one piece of arithmetic
 * deliberately — a second copy would drift, and the drift shows up as jitter
 * rather than as a failing test.
 *
 * The card constants below are the board's own, because only the board has cards.
 *
 * A 5,000-ticket board scrolls at roughly 71 ms a frame in WebKit and at roughly
 * 21 ms when only the visible cards exist — the whole cost is the nodes, not the
 * React work (`perf/README.md`). So the column has to know its own geometry, and
 * that geometry has to be exact: a column that guesses a card's height jitters as
 * it scrolls.
 *
 * It can be exact because the stylesheet pins both card heights. A card is one
 * line of key, *two* of title, one of meta; a card wearing an unreviewed
 * acknowledgement adds the actor footer, which the board spec already requires
 * never to wrap (`screen-specs.md` § Board). There is no third height.
 *
 * The title's two lines are the prototype's (LC-166), and they are pinned rather
 * than counted: the stylesheet clamps the title at two lines and reserves the
 * room for both whether or not the second one is used. That is the whole trade.
 * A card sized to its own title would be the natural way to spend those two
 * lines and it is the one thing this module cannot have — a height that depends
 * on content is a height a column would have to measure, and measuring is what
 * costs 71 ms. So a one-line title pays ~18px of whitespace, and the offsets
 * stay arithmetic.
 */

import { isAcknowledged } from "./acknowledgement";
import type { ExternalMarks } from "./acknowledgement";
import { TERMINALS } from "./features";
import type { PropertiesConfig, TicketRow } from "./types";

/**
 * `--lc-size-board-card`, the height `.ticket-row` is pinned to. Exactly what
 * the card's three rows measure — top 16 + 6, title 2 × 18 + 8, foot 20, plus
 * 10px padding and a 1px border each side — so pinning it moves nothing.
 *
 * That sentence is a claim about a stylesheet this module never reads, so
 * `scripts/card-height-guard.mjs` adds the rows up and fails the build when the
 * total stops being this number. Nothing else can: the tokens agree with these
 * constants whatever they hold, and jsdom lays nothing out.
 */
export const CARD_HEIGHT = 108;
/**
 * `--lc-size-board-card-acknowledged`: the same card with the acknowledgement footer
 * under it. The footer adds its 7px margin, 1px rule, 6px padding and one
 * 14px mono line, pinned so the column can place the cards below it without
 * measuring anything.
 */
export const ACKNOWLEDGED_CARD_HEIGHT = 136;
/**
 * `--lc-size-board-card-properties`: the same card with the second footer row
 * under the title, which is 24px of estimate and type (LC-227).
 *
 * Two more heights and not four, because the due date is in the key row. That
 * row is pinned at 16px and a date is text, so a project that enables only Due
 * never reaches these numbers on any card — the commonest configuration keeps
 * today's geometry exactly, and this pair exists for the projects that turn on
 * one of the other two.
 */
export const CARD_HEIGHT_PROPERTIES = 132;
export const ACKNOWLEDGED_CARD_HEIGHT_PROPERTIES = 160;
/**
 * The card's lower rows, rebuilt (LC-291a 3.7; review of scene L), behind the
 * `terminals` flag until launch. The properties row goes: under the title is
 * a **status** row (the type as an icon, the points, the checklist and its
 * pie) and a **labels** row, each drawn only when it has something in it, and
 * labels with no status standing where the status row would be.
 *
 * So there are still two heights and their acknowledged twins, and the axis is
 * still the ticket's data: a card is taller only with *both* a status and
 * labels, by the labels row's 20px and its 4px margin. That it is the same 24px
 * the properties row costs is arithmetic, not a shared term: `card-height-guard`
 * adds each up from its own rows.
 */
export const CARD_ROWS: boolean = TERMINALS;
/** `--lc-size-board-card-two-rows`: a status row and a labels row. */
export const CARD_HEIGHT_TWO_ROWS = 132;
export const ACKNOWLEDGED_CARD_HEIGHT_TWO_ROWS = 160;
/** `.ticket-row`'s margin-bottom: the gap between cards in a stack. */
export const CARD_GAP = 8;

/** How far the next card's top sits below this one's. */
export const CARD_STRIDE = CARD_HEIGHT + CARD_GAP;
export const ACKNOWLEDGED_CARD_STRIDE = ACKNOWLEDGED_CARD_HEIGHT + CARD_GAP;
export const CARD_STRIDE_PROPERTIES = CARD_HEIGHT_PROPERTIES + CARD_GAP;
export const ACKNOWLEDGED_CARD_STRIDE_PROPERTIES =
  ACKNOWLEDGED_CARD_HEIGHT_PROPERTIES + CARD_GAP;
export const CARD_STRIDE_TWO_ROWS = CARD_HEIGHT_TWO_ROWS + CARD_GAP;
export const ACKNOWLEDGED_CARD_STRIDE_TWO_ROWS =
  ACKNOWLEDGED_CARD_HEIGHT_TWO_ROWS + CARD_GAP;

/**
 * The height a column must reserve before it has measured itself. Deliberately a
 * tall viewport rather than zero: a column that windows down to nothing on the
 * first paint would show an empty board for a frame.
 */
export const ASSUMED_VIEWPORT = 720;

/**
 * Whether a card draws the second footer row.
 *
 * **This reads values and configuration, and never a rung**, because the answer
 * is a height. A row decided by how near a date is would change at midnight,
 * with no file write, and shift every column's offsets under a scrolled board.
 *
 * It lives here rather than beside the markup for the same reason: its whole
 * justification is the height contract, and `boardCard.ts` imports it so the
 * row a card draws and the room a column leaves for it cannot disagree.
 */
export function hasSecondRow(
  ticket: TicketRow,
  properties: PropertiesConfig,
): boolean {
  if (ticket.state === "degraded") return false;
  if (properties.estimate.enabled && ticket.estimate) return true;
  return Boolean(properties.type.enabled && ticket.type);
}

/**
 * Whether a card draws the status row (`CARD_ROWS`): a type or an estimate the
 * project shows, or a checklist. Values and configuration, never a rung, for
 * the reason `hasSecondRow` gives.
 */
export function hasStatusRow(
  ticket: TicketRow,
  properties: PropertiesConfig,
): boolean {
  if (ticket.state === "degraded") return false;
  return hasSecondRow(ticket, properties) || ticket.checklistCount > 0;
}

/** Whether a card draws the labels row (`CARD_ROWS`). */
export function hasLabelsRow(ticket: TicketRow): boolean {
  return ticket.state !== "degraded" && ticket.labels.length > 0;
}

/**
 * Whether a card is the taller one: with `rows`, a status *and* labels; on
 * today's card, the properties row.
 */
export function isTallCard(
  ticket: TicketRow,
  properties: PropertiesConfig,
  rows: boolean = CARD_ROWS,
): boolean {
  return rows
    ? hasStatusRow(ticket, properties) && hasLabelsRow(ticket)
    : hasSecondRow(ticket, properties);
}

/**
 * A stride per ticket, from row data alone.
 *
 * Four cases now rather than two, and the axis that was added is deliberately
 * the one that cannot move on its own: whether the ticket *has* a value for an
 * enabled second-row property, which is `hasSecondRow`'s question and never a
 * rung's.
 *
 * `now` still only decides whether a change is recent enough to be acknowledged,
 * which is the one clock-derived height the board already had and already
 * re-renders for.
 */
export function cardStrides(
  tickets: TicketRow[],
  marks: ExternalMarks,
  now: number,
  properties: PropertiesConfig,
  rows: boolean = CARD_ROWS,
): number[] {
  const [tall, acknowledgedTall] = rows
    ? [CARD_STRIDE_TWO_ROWS, ACKNOWLEDGED_CARD_STRIDE_TWO_ROWS]
    : [CARD_STRIDE_PROPERTIES, ACKNOWLEDGED_CARD_STRIDE_PROPERTIES];
  return tickets.map((ticket) => {
    const second = isTallCard(ticket, properties, rows);
    if (isAcknowledged(marks[ticket.key], now)) {
      return second ? acknowledgedTall : ACKNOWLEDGED_CARD_STRIDE;
    }
    return second ? tall : CARD_STRIDE;
  });
}

/**
 * Running tops, one entry longer than the strides it was given. The last entry is
 * the whole run's height, which is what a scroll container is sized to.
 */
export function runningOffsets(strides: number[]): number[] {
  const offsets = [0];
  for (const stride of strides)
    offsets.push(offsets[offsets.length - 1] + stride);
  return offsets;
}

/** The first slot at or before `position`, by binary search over the offsets. */
export function indexAt(offsets: number[], position: number): number {
  let low = 0;
  let high = offsets.length - 2;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (offsets[middle] <= position) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * Which gap between slots a position falls in: 0 above the first, `count` below
 * the last, and the slot's own midpoint as the line between its two gaps.
 *
 * This is what makes dragging over a windowed column work at all. A drop cannot
 * be read off the element under the pointer, because most of the column's cards
 * are not in the document — so the drop position is arithmetic over the same
 * offsets the window is cut from, and a gap 3,000 cards below the viewport is as
 * answerable as the one under the pointer.
 */
export function gapAt(offsets: number[], position: number): number {
  const count = offsets.length - 1;
  if (count <= 0) return 0;
  const within = Math.max(0, Math.min(position, offsets[count]));
  const slot = indexAt(offsets, within);
  const middle = (offsets[slot] + offsets[slot + 1]) / 2;
  return within < middle ? slot : slot + 1;
}

/**
 * The half-open range of slots a scroller renders: everything touching the
 * viewport, plus `overscan` slots each side so a scroll does not expose a gap
 * before React has caught up.
 */
export function windowFor(
  offsets: number[],
  scrollTop: number,
  viewportHeight: number,
  overscan: number,
): { start: number; end: number } {
  const count = offsets.length - 1;
  if (count <= 0) return { start: 0, end: 0 };

  const height = viewportHeight > 0 ? viewportHeight : ASSUMED_VIEWPORT;
  const top = Math.max(0, Math.min(scrollTop, offsets[count]));
  const first = indexAt(offsets, top);
  let last = first;
  while (last + 1 < count && offsets[last + 1] < top + height) last += 1;

  return {
    start: Math.max(0, first - overscan),
    end: Math.min(count, last + 1 + overscan),
  };
}
