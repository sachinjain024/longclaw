import { useRef, useState } from "react";
import { TerminalName } from "./TerminalList";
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
 * the header's. Close does ⌘W's work (3.6); the splits do theirs in 5.1.
 */

export function TerminalHeader(props: {
  /** Which terminal this header is naming. A save uses the one the field opened on. */
  id: string;
  name: string;
  /** The automatic name, the field's placeholder when a rename empties it. */
  automatic: string;
  exited: boolean;
  /** Set on a terminal started from a ticket (3.7). */
  ticketKey?: string;
  /** Its `ticketTerminalBase`, so the header keeps its number whole. */
  nameBase?: string;
  /** False below the 60-column floor: the chip is not drawn. */
  showTicketChip: boolean;
  onRename: (id: string, name: string | undefined) => void;
  onOpenTicket?: (key: string) => void;
  /** ⌘W's close, asking first when anything is running (3.6). */
  onClose: (id: string) => void;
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
          <TerminalName name={props.name} base={props.nameBase} />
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
        {/* The split titles leave out the chords while a press does
          nothing: the copy deck's `Split Vertically ⌘D` and `Split
          Horizontally ⇧⌘D` come back with 5.1. Until splits exist a terminal
          has one pane, so Close carries ⌘W (`term.header.close.title.single`). */}
        <button
          type="button"
          tabIndex={0}
          className="icon-button"
          aria-label="Split vertically"
          title="Split Vertically"
          aria-disabled="true"
        >
          <SplitIcon axis="vertical" />
        </button>
        <button
          type="button"
          tabIndex={0}
          className="icon-button"
          aria-label="Split horizontally"
          title="Split Horizontally"
          aria-disabled="true"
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
          onClick={() => props.onClose(props.id)}
        >
          <CloseIcon />
        </button>
      </div>
    </header>
  );
}

/**
 * An ended shell is named, without a code and without promising that Return
 * restarts it: both arrive in 3.8. A shell that has not ended says nothing.
 * The host summary cannot yet tell a long command from an idle prompt, and
 * "Idle" (`status.idle`) would be the wrong word for the command.
 */
function HeaderStatus(props: { exited: boolean }) {
  return (
    <span className="term-state">
      {props.exited && <span className="visually-hidden">exited</span>}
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
