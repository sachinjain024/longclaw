import { HANDOVER_COPY } from "./terminalClose";
import { TerminalList, type TerminalRow } from "./TerminalList";
import type { SplitDirection } from "./terminalLayout";
import { ViewGlyph } from "./ViewGlyph";

export const MISSING_TERMINAL_FOLDER =
  "Locate the project's folder to open a terminal";

/**
 * The project column's tab list, under the identity header (LC-291a 1.3): Board,
 * then the project's Terminals. Behind the `terminals` flag, in the place the
 * Starred and Local sections had.
 *
 * It is its own landmark, named for the project (copy deck `column.nav.aria`):
 * the rail is _Projects_, and this is the one project's. The rows are today's
 * `.project-row` shape so the column reads in the voice the project list did.
 */
export function ProjectColumn(props: {
  projectName: string;
  unreachable: boolean;
  onNewTerminal: () => void;
  terminals: readonly TerminalRow[];
  selected?: string;
  onSelect: (id?: string) => void;
  onRenameTerminal: (id: string, name: string | undefined) => void;
  onMoveTerminal: (id: string, landing: number) => void;
  /** A row menu's _Close Terminal_ (LC-291a 3.6). */
  onCloseTerminal: (id: string) => void;
  /** A ticket terminal's row menu, _Open Ticket KEY_ (3.7). */
  onOpenTicket: (id: string, key: string) => void;
  /** An ended shell's row menu, _Restart Shell_ (3.8). */
  onRestartTerminal: (id: string) => Promise<string | undefined>;
  /** A row menu's _Split Vertically_ and _Split Horizontally_ (5.1). */
  onSplitTerminal?: (id: string, direction: SplitDirection) => void;
  /**
   * An update could not hand the terminals over (LC-291a 7.1): the notice
   * under the column, and its _Restart Terminals_.
   */
  onRestartTerminals?: () => void;
}) {
  const refusal = props.unreachable ? MISSING_TERMINAL_FOLDER : undefined;
  function board() {
    const current = props.selected === undefined;
    return (
      <div className={current ? "project-row selected" : "project-row"}>
        <button
          type="button"
          tabIndex={0}
          className={
            current ? "project-link tab-link selected" : "project-link tab-link"
          }
          aria-current={current ? "page" : undefined}
          onClick={() => props.onSelect()}
        >
          <span className="tab-glyph" aria-hidden="true">
            <ViewGlyph view="board" />
          </span>
          <span className="tab-name">Board</span>
        </button>
      </div>
    );
  }
  return (
    <>
      <nav
        className="project-nav project-column"
        aria-label={props.projectName}
      >
        <section className="project-section">{board()}</section>
        <section className="project-section">
          <div className="terminals-heading">
            <h2>Terminals</h2>
            <button
              type="button"
              tabIndex={0}
              className="column-add"
              aria-label={refusal ?? "New terminal"}
              title={refusal ?? "New Terminal ⌘T"}
              aria-keyshortcuts="Meta+T"
              disabled={props.unreachable}
              onClick={props.onNewTerminal}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 14 14"
                aria-hidden="true"
              >
                <path
                  d="M7 2.5 V11.5 M2.5 7 H11.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
          {props.terminals.length ? (
            <TerminalList
              rows={props.terminals}
              selected={props.selected}
              onSelect={props.onSelect}
              onRename={props.onRenameTerminal}
              onMove={props.onMoveTerminal}
              onClose={props.onCloseTerminal}
              onOpenTicket={props.onOpenTicket}
              onRestart={props.onRestartTerminal}
              onSplit={props.onSplitTerminal}
            />
          ) : (
            <>
              <p className="tab-empty">No terminals yet.</p>
              <button
                type="button"
                tabIndex={0}
                className="secondary small tab-new"
                disabled={props.unreachable}
                title={refusal}
                onClick={props.onNewTerminal}
              >
                New Terminal
              </button>
            </>
          )}
        </section>
      </nav>
      {/* Said once, for every project, under the column (scene H): the
      previous version's host runs every terminal, and nothing here can
      reach them until they are restarted. */}
      <div className="handover-region" role="status">
        {props.onRestartTerminals && (
          <div className="handover-notice">
            <span className="handover-notice-text">{HANDOVER_COPY.notice}</span>
            <button
              type="button"
              tabIndex={0}
              className="secondary small"
              onClick={props.onRestartTerminals}
            >
              {HANDOVER_COPY.action}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
