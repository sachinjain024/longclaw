import { useRef, useState } from "react";
import { renameTo } from "./terminalNames";

/**
 * A terminal tab's one-row header (LC-291a 3.4; ticket § Tabs, copy deck
 * `term.header.*`).
 *
 * The name renames in place. The ticket chip, on a ticket terminal and only
 * while the window can dock the panel, opens that ticket beside the terminal.
 * The status is its words for a screen reader. An ended shell's sentence
 * waits for 3.8, when the exit code exists and Return restarts the shell.
 * The three icon buttons are
 * the header's. Split and Close do their work in 5.1 and 3.6.
 */

export function TerminalHeader(props: {
  /** Which terminal this header is naming. A save uses the one the field opened on. */
  id: string;
  name: string;
  /** The automatic name, the field's placeholder when a rename empties it. */
  automatic: string;
  exited: boolean;
  /** Set on a terminal started from a ticket (3.7). Absent until then. */
  ticketKey?: string;
  /** False below the 60-column floor: the chip is not drawn. */
  showTicketChip: boolean;
  onRename: (id: string, name: string | undefined) => void;
  onOpenTicket?: (key: string) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  // Pinned while the field is open, so a tab switch that blurs the field
  // saves onto the terminal being renamed and not the one that became current.
  const pinned = useRef(props.id);
  if (!renaming) pinned.current = props.id;
  const chip =
    props.showTicketChip && props.ticketKey ? props.ticketKey : undefined;
  function save(typed?: string) {
    const id = pinned.current;
    setRenaming(false);
    if (typed === undefined) return;
    const change = renameTo(typed, props.name, props.automatic);
    if (change) props.onRename(id, change.name);
  }
  return (
    <header className="terminal-header">
      <span className="tab-glyph" aria-hidden="true">
        ›_
      </span>
      {renaming ? (
        <HeaderRename
          name={props.name}
          automatic={props.automatic}
          onDone={save}
        />
      ) : (
        <h2
          className="term-name"
          title="Double-click to rename"
          onDoubleClick={() => setRenaming(true)}
        >
          {props.name}
        </h2>
      )}
      {chip && (
        <button
          type="button"
          tabIndex={0}
          className="id-chip"
          aria-label={`Open ticket ${chip}`}
          onClick={() => props.onOpenTicket?.(chip)}
        >
          {chip}
        </button>
      )}
      <HeaderStatus exited={props.exited} />
      <div className="toolbar-actions">
        <button
          type="button"
          tabIndex={0}
          className="icon-button"
          aria-label="Split vertically"
          title="Split Vertically ⌘D"
          aria-keyshortcuts="Meta+D"
        >
          <SplitIcon axis="vertical" />
        </button>
        <button
          type="button"
          tabIndex={0}
          className="icon-button"
          aria-label="Split horizontally"
          title="Split Horizontally ⇧⌘D"
          aria-keyshortcuts="Meta+Shift+D"
        >
          <SplitIcon axis="horizontal" />
        </button>
        <button
          type="button"
          tabIndex={0}
          className="icon-button"
          aria-label="Close terminal"
          title="Close Terminal ⌘W"
          aria-keyshortcuts="Meta+W"
        >
          <CloseIcon />
        </button>
      </div>
    </header>
  );
}

/**
 * Idle is read out and not shown (`status.idle`). An ended shell's words
 * (`status.exited.long`) name the exit code and what Return does. The list
 * has no code yet, and Return restarts nothing until 3.8, so the header does
 * not say either.
 */
function HeaderStatus(props: { exited: boolean }) {
  return (
    <span className="term-state">
      <span className="visually-hidden">
        {props.exited ? "exited" : "Idle"}
      </span>
    </span>
  );
}

function HeaderRename(props: {
  name: string;
  automatic: string;
  /** The typed name, or nothing when Esc cancels. */
  onDone: (typed?: string) => void;
}) {
  const done = useRef(false);
  function finish(typed?: string) {
    if (done.current) return;
    done.current = true;
    props.onDone(typed);
  }
  return (
    <input
      autoFocus
      className="input row-edit-field term-name"
      aria-label="Terminal name"
      defaultValue={props.name}
      placeholder={props.automatic}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(event.currentTarget.value);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish();
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}

function SplitIcon(props: { axis: "vertical" | "horizontal" }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <rect
        x="2"
        y="2.5"
        width="12"
        height="11"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      {props.axis === "vertical" ? (
        <path d="M8 2.5v11" stroke="currentColor" strokeWidth="1.2" />
      ) : (
        <path d="M2 8h12" stroke="currentColor" strokeWidth="1.2" />
      )}
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M4 4l8 8M12 4l-8 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
