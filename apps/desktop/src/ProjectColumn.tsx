import { ViewGlyph } from "./ViewGlyph";

/**
 * The project column's tab list, under the identity header (LC-291a 1.3): Board,
 * then the project's Terminals. Behind the `terminals` flag, in the place the
 * Starred and Local sections had.
 *
 * It is its own landmark, named for the project (copy deck `column.nav.aria`):
 * the rail is _Projects_, and this is the one project's. The rows are today's
 * `.project-row` shape so the column reads in the voice the project list did.
 *
 * Board is the only tab until terminals exist (3.2), so it is always the
 * current one and the column's single stop, drawn as the prototype draws it.
 * The rows become a roving group when there is a second row to rove to. The
 * Terminals heading's + and the empty state's _New Terminal_ (copy deck
 * `nav.terminals.add`, `nav.terminals.empty.button`) are deferred to 3.2,
 * which brings the ⌘T they would run.
 */
export function ProjectColumn(props: { projectName: string }) {
  return (
    <nav className="project-nav project-column" aria-label={props.projectName}>
      <section className="project-section">
        <div className="project-row selected">
          <button
            type="button"
            tabIndex={0}
            className="project-link tab-link selected"
            aria-current="page"
          >
            <span className="tab-glyph">
              <ViewGlyph view="board" />
            </span>
            <span className="tab-name">Board</span>
          </button>
        </div>
      </section>
      <section className="project-section">
        <h2>Terminals</h2>
        <p className="tab-empty">No terminals yet.</p>
      </section>
    </nav>
  );
}
