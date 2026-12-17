import type { TerminalState } from "./terminalStatus";

/**
 * The mark after a terminal's name while an agent runs in it (LC-291a 6.2;
 * review of scene B), in the row and the header. Shapes differ as well as
 * colours, so a state survives greyscale, and the words are always beside it
 * in the tooltip and the accessible name, so the mark is `aria-hidden`:
 *
 * - **needs you:** a filled bell, in the human accent;
 * - **done:** a check in a ring, outlined, in the agent accent;
 * - **working:** a dotted circle that turns (and stays still for a reader
 *   who asked for less motion).
 *
 * A running command, an idle shell and an ended one have no mark.
 */
export function AgentStatusMark(props: { state: TerminalState | undefined }) {
  const state = props.state;
  if (state?.kind !== "agent") return null;
  switch (state.status) {
    case "needsYou":
      return (
        <span className="term-mark needs" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 16 16">
            <path
              d="M4.5 11V7.5a3.5 3.5 0 0 1 7 0V11l1 1.2h-9z"
              fill="currentColor"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <path
              d="M6.8 13.8a1.3 1.3 0 0 0 2.4 0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
        </span>
      );
    case "done":
      return (
        <span className="term-mark done" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
            <circle
              cx="8"
              cy="8"
              r="5.5"
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <path
              d="M5.6 8.2l1.6 1.6 3.2-3.4"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      );
    case "working":
      return (
        <span className="term-mark working" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
            <circle
              cx="8"
              cy="8"
              r="5.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeDasharray="1.4 2.3"
              strokeLinecap="round"
            />
          </svg>
        </span>
      );
  }
}
