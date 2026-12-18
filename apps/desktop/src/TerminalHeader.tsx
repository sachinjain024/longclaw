import { useRef, useState } from "react";
import { AgentStatusMark } from "./AgentStatusMark";
import { TerminalGlyph, type AgentId } from "./agents";
import { TerminalName } from "./TerminalList";
import type { SplitDirection } from "./terminalLayout";
import { renameTo } from "./terminalNames";
import { statusWords, type TerminalState } from "./terminalStatus";

/**
 * A terminal tab's one-row header (LC-291a 3.4; ticket § Tabs, copy deck
 * `term.header.*`).
 *
 * The name renames in place. The ticket chip, on a ticket terminal and only
 * while the window can dock the panel, opens that ticket beside the terminal.
 * The status is its words for a screen reader, and an ended shell's are on
 * screen too, because they say what Return does (3.8). The three icon
 * buttons are the header's: the splits do ⌘D's and ⇧⌘D's work on the focused
 * pane (5.1), and Close closes the whole terminal, which is ⌘W's only while
 * it has one pane (3.6; `term.header.close.title.single`).
 */

export function TerminalHeader(props: {
  /** Which terminal this header is naming. A save uses the one the field opened on. */
  id: string;
  name: string;
  /** The automatic name, the field's placeholder when a rename empties it. */
  automatic: string;
  /** What it is doing (3.8). */
  state: TerminalState;
  /** The agent running in it (19.1), whose mark leads the header. */
  agent?: AgentId;
  /** Set on a terminal started from a ticket (3.7). */
  ticketKey?: string;
  /** Its `ticketTerminalBase`, so the header keeps its number whole. */
  nameBase?: string;
  /** False below the 60-column floor: the chip is not drawn. */
  showTicketChip: boolean;
  onRename: (id: string, name: string | undefined) => void;
  onOpenTicket?: (key: string) => void;
  /** The terminal's close, asking first when anything is running (3.6). */
  onClose: (id: string) => void;
  /** ⌘D and ⇧⌘D: the focused pane, split (5.1). */
  onSplit?: (direction: SplitDirection) => void;
  /** Whether the terminal has more than one pane (5.1). */
  split?: boolean;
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
      <TerminalGlyph className="tab-glyph" agent={props.agent} />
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
      <HeaderStatus state={props.state} />
      <div className="toolbar-actions">
        <button
          type="button"
          tabIndex={0}
          className="icon-button"
          aria-label="Split vertically"
          title="Split Vertically ⌘D"
          aria-keyshortcuts="Meta+D"
          onClick={() => props.onSplit?.("vertical")}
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
          onClick={() => props.onSplit?.("horizontal")}
        >
          <SplitIcon axis="horizontal" />
        </button>
        <button
          type="button"
          tabIndex={0}
          className="icon-button"
          aria-label="Close terminal"
          // Split, ⌘W closes a pane, so the button that closes every pane
          // does not claim it (`term.header.close.title`).
          title={props.split ? "Close Terminal" : "Close Terminal ⌘W"}
          aria-keyshortcuts={props.split ? undefined : "Meta+W"}
          onClick={() => props.onClose(props.id)}
        >
          <CloseIcon />
        </button>
      </div>
    </header>
  );
}

/**
 * The header's status (ticket § Tabs; review of scene B): no words on screen,
 * only for a screen reader, except an ended shell's, which say that Return
 * starts a new one, or for a dead shell (3.9) only that it exited, and a
 * stopped one's (4.2), which the banner over the pane goes on from. An
 * agent's status is its mark, the bell alone being enough here (6.2); a
 * running command and an idle shell have none.
 */
function HeaderStatus(props: { state: TerminalState }) {
  const words = statusWords(props.state);
  return (
    <span
      className="term-state"
      title={props.state.kind === "agent" ? words : undefined}
    >
      <AgentStatusMark state={props.state} />
      {props.state.kind === "exited" || props.state.kind === "stopped" ? (
        <span>{words}</span>
      ) : (
        <span className="visually-hidden">{words}</span>
      )}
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

export function CloseIcon() {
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
