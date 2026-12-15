/**
 * Moving between a project's tabs (LC-291a 3.4; ticket § Tabs).
 *
 * Board comes first, then the terminals in sidebar order. There is no tab
 * bar: the project column is the list, and the main area shows one tab.
 * ⌃Tab / ⌃⇧Tab and ⇧⌘] / ⇧⌘[ cycle that list and wrap. Each project
 * remembers the tab it was on, which is the caller's to store.
 *
 * The ticket panel docks beside a terminal and never covers one. Below a
 * 60-column floor the window is the sidebar and the terminal, so the panel
 * cannot dock and the ticket chip is not drawn.
 */

/**
 * The docked ticket panel (review of scene B). Not the board's dragged width.
 * The same 340px as `.ticket-panel.docked` and the docked main-panel margin
 * in `styles.css`.
 */
export const DOCKED_PANEL_PX = 340;

/** A docked terminal keeps at least this many columns. */
export const TERMINAL_COLUMN_FLOOR = 60;

/**
 * The rail plus the project column. The same `56px 232px` as
 * `.app-shell.has-rail` in `styles.css`. What is left of the window is the
 * main region the terminal and the panel share.
 */
export const RAIL_SIDEBAR_PX = 56 + 232;

/**
 * `.terminal-pane`'s horizontal padding, `--lc-space-3` on each side. The
 * columns are what is left after it.
 */
export const TERMINAL_PANE_PADDING_PX = 12 * 2;

/**
 * One column of the 12px mono face when it cannot be measured (jsdom draws
 * nothing). JetBrains Mono at 12px is 0.6em.
 */
export const TERMINAL_COLUMN_FALLBACK_PX = 7.2;

/** Board, then each terminal. `undefined` is Board. */
export function cycleTab(
  current: string | undefined,
  terminalIds: readonly string[],
  direction: 1 | -1,
): string | undefined {
  const order: (string | undefined)[] = [undefined, ...terminalIds];
  const index = order.indexOf(current);
  const from = index < 0 ? 0 : index;
  return order[(from + direction + order.length) % order.length];
}

/**
 * ⌃Tab / ⌃⇧Tab, and ⇧⌘] / ⇧⌘[. ⌘Tab is the system's app switcher, so Tab
 * cycles on Ctrl alone. The brackets are ⌘ only: Ctrl+letter belongs to the
 * shell (`keyboard-focus-map.md`, the pane's key list), and Ctrl-as-⌘ is off
 * there. `]` / `[` are read from `code`, which does not change when Shift
 * turns them into braces.
 */
export function tabCycleDirection(event: {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): 1 | -1 | undefined {
  if (event.altKey) return undefined;
  if (event.ctrlKey && !event.metaKey && event.key === "Tab") {
    return event.shiftKey ? -1 : 1;
  }
  if (event.metaKey && !event.ctrlKey && event.shiftKey) {
    if (event.code === "BracketRight") return 1;
    if (event.code === "BracketLeft") return -1;
  }
  return undefined;
}

/** ⌘L, which closes a docked panel (LC-291a 3.4). Escape does not. */
export function isDockCloseChord(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  return (
    event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === "l"
  );
}

/**
 * Whether a dialog or a menu is up anywhere in the document. The app's own
 * layers are state in `App`, but the ticket panel's are not: the attachment
 * viewer, a confirm, the raw file view and the links menu are portalled to
 * the body, so hiding the panel does not hide them. Switching tabs or closing
 * the dock out from under one strands it, and its focus return lands in a
 * panel nobody can see (LC-291a 3.4).
 */
export function layerIsOpen(root: ParentNode = document): boolean {
  return openLayers(root).length > 0;
}

/**
 * The dialogs and menus that are up, leaving out any inside a `hidden`
 * subtree: a tab that is not showing has nothing up as far as the keys are
 * concerned, whatever it keeps mounted.
 */
export function openLayers(root: ParentNode = document): Element[] {
  return Array.from(
    root.querySelectorAll('[role="dialog"], [role="menu"]'),
  ).filter((layer) => layer.closest("[hidden]") === null);
}

/**
 * Whether `windowWidth` can hold the sidebar, a 60-column terminal and the
 * docked panel. A window at the 760px minimum cannot.
 */
export function canDockTicketPanel(
  windowWidth: number,
  columnPx: number,
): boolean {
  if (!(columnPx > 0)) return false;
  const terminal = TERMINAL_COLUMN_FLOOR * columnPx + TERMINAL_PANE_PADDING_PX;
  return windowWidth >= RAIL_SIDEBAR_PX + DOCKED_PANEL_PX + terminal;
}

/** One terminal column, in px, as the page would draw the mono face. */
export function measureTerminalColumn(): number {
  if (typeof document === "undefined") return TERMINAL_COLUMN_FALLBACK_PX;
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.font = "12px var(--lc-font-mono)";
  probe.textContent = "0000000000";
  document.body.appendChild(probe);
  const width = probe.getBoundingClientRect().width / 10;
  probe.remove();
  return width > 0 ? width : TERMINAL_COLUMN_FALLBACK_PX;
}
