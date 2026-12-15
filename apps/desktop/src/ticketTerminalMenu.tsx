/**
 * A ticket's terminal rows (LC-291a 3.7; review of scene C): _New Terminal_,
 * a rule, then the ticket's open terminals by name. The same rows are the
 * whole of the panel's **Terminal** menu and the top of a card's and a list
 * row's right-click menu, built here once so the three cannot drift.
 */

import { useRef, useState } from "react";
import { MenuList, type MenuItem } from "./MenuList";
import { useFocusReturn, usePopoverPlacement } from "./popover";
import { TerminalGlyph } from "./SettingsGlyphs";
import { nameInTicketMenu, splitNumber } from "./ticketTerminals";

/** One of the ticket's open terminals, with what it is doing in words. */
export interface TicketTerminalRow {
  id: string;
  name: string;
  /** `terminalStatusWords`, for `ticket.term.attached.aria`. */
  status: string;
  /** `ticketTerminalBase`, which a later terminal's number is added to. */
  base?: string;
}

/** What a ticket's terminals are, and what picking a row does. */
export interface TicketTerminalMenu {
  terminals: readonly TicketTerminalRow[];
  onNew: () => void;
  onOpen: (id: string) => void;
}

/**
 * The rows. `footnote` is the panel menu's `Opens in {root}`
 * (`ticket.term.footnote`); the right-click menus go on into the ticket's
 * other rows instead, so they leave it out.
 */
export function ticketTerminalItems(
  key: string,
  menu: TicketTerminalMenu,
  footnote?: string,
): MenuItem[] {
  const items: MenuItem[] = [
    {
      kind: "action",
      id: "terminal-new",
      label: "New Terminal",
      glyph: <TerminalGlyph />,
      run: menu.onNew,
    },
  ];
  if (menu.terminals.length > 0)
    items.push({ kind: "rule", id: "terminal-rule" });
  for (const terminal of menu.terminals) {
    const { text, number } = splitNumber(terminal.name, terminal.base);
    items.push({
      kind: "action",
      id: `terminal-${terminal.id}`,
      label: nameInTicketMenu(text, key),
      labelTail: number,
      shortens: true,
      glyph: <TerminalGlyph />,
      ariaLabel: `${terminal.name}, ${terminal.status}`,
      run: () => menu.onOpen(terminal.id),
    });
  }
  if (footnote !== undefined) {
    items.push({ kind: "rule", id: "terminal-foot-rule" });
    items.push({ kind: "note", id: "terminal-foot", text: footnote });
  }
  return items;
}

/** How wide the menu is: a menu's, or the 300px one that lists terminals. */
const MENU_WIDTH = 236;
const MENU_WIDTH_WITH_TERMINALS = 300;

/**
 * The ticket panel's **Terminal** button and its menu (copy deck
 * `ticket.term.button`, `.button.aria`, `.footnote`). First in the header's
 * actions, and right-aligned under itself: it sits at the panel's right edge.
 */
export function TicketTerminalButton(props: {
  ticketKey: string;
  menu: TicketTerminalMenu;
  /** The project folder, as the header's path chip abbreviates it. */
  projectPath: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        tabIndex={0}
        className={open ? "secondary small open" : "secondary small"}
        aria-label={`Terminal for ${props.ticketKey}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <TerminalGlyph />
        Terminal
      </button>
      {open && (
        <TicketTerminalPopover
          ticketKey={props.ticketKey}
          menu={props.menu}
          projectPath={props.projectPath}
          anchor={button.current}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function TicketTerminalPopover(props: {
  ticketKey: string;
  menu: TicketTerminalMenu;
  projectPath: string;
  anchor: HTMLElement | null;
  onClose: () => void;
}) {
  const width = props.menu.terminals.length
    ? MENU_WIDTH_WITH_TERMINALS
    : MENU_WIDTH;
  const position = usePopoverPlacement(props.anchor, width);
  useFocusReturn(props.anchor);
  return (
    <MenuList
      label={`Terminal for ${props.ticketKey}`}
      items={ticketTerminalItems(
        props.ticketKey,
        props.menu,
        `Opens in ${props.projectPath}`,
      )}
      position={position}
      anchor={props.anchor}
      onDismiss={props.onClose}
    />
  );
}
