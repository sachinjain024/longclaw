import type { RunningLine } from "./terminalClose";

/**
 * Terminals a confirm says it will stop, one per line: the name, then the
 * command when the name does not already say it, then the count past the
 * first few. ⌥⌘Q's warning (LC-291a 3.6) and _Remove from app_ (3.9) list
 * them the same way.
 */
export function RunningList(props: {
  lines: readonly RunningLine[];
  more: number;
  /** The last line's words for the count: `quitstop.more`, `remove.terminals.more`. */
  moreText: (count: number) => string;
}) {
  return (
    <ul className="running-list">
      {props.lines.map((line) => (
        <li key={line.id}>
          <span className="running-name">{line.name}</span>
          {line.command && (
            <>
              {" · "}
              <code>{line.command}</code>
            </>
          )}
        </li>
      ))}
      {props.more > 0 && (
        <li className="running-more">{props.moreText(props.more)}</li>
      )}
    </ul>
  );
}
