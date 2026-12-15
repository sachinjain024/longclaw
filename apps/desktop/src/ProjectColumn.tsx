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
  terminals: readonly string[];
  selected?: string;
  onSelect: (id?: string) => void;
}) {
  const refusal = props.unreachable ? MISSING_TERMINAL_FOLDER : undefined;
  function tab(name: string, id?: string) {
    const current = props.selected === id;
    return (
      <div
        key={id ?? "board"}
        className={current ? "project-row selected" : "project-row"}
      >
        <button
          type="button"
          tabIndex={0}
          className={
            current ? "project-link tab-link selected" : "project-link tab-link"
          }
          aria-current={current ? "page" : undefined}
          onClick={() => props.onSelect(id)}
        >
          <span className="tab-glyph" aria-hidden="true">
            {id ? "›_" : <ViewGlyph view="board" />}
          </span>
          <span className="tab-name">{name}</span>
        </button>
      </div>
    );
  }
  return (
    <nav className="project-nav project-column" aria-label={props.projectName}>
      <section className="project-section">{tab("Board")}</section>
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
            <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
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
          props.terminals.map((id, index) => tab(terminalName(index), id))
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
  );
}

// Stable until automatic names and reordering arrive in 3.3.
export function terminalName(index: number) {
  return `Terminal ${index + 1}`;
}
