import { ConfirmDialog } from "./ConfirmDialog";
import { RunningList } from "./RunningList";
import { CLOSE_COPY, QUIT_STOP_COPY, type RunningLine } from "./terminalClose";

/**
 * ⌘W's warning on a terminal running anything (LC-291a 3.6; copy deck
 * `close.*`). One sentence whatever runs: it does not name the process.
 * Focus opens on Cancel and `Esc` cancels, as every confirm does. On one pane
 * of a split it asks about the pane (5.1, `close.title.pane`).
 */
export function CloseTerminalConfirm(props: {
  name: string;
  /** One pane of a split, not the terminal. */
  pane?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      title={props.pane ? CLOSE_COPY.titlePane : CLOSE_COPY.title(props.name)}
      body={<p>{CLOSE_COPY.body}</p>}
      confirmLabel={props.pane ? CLOSE_COPY.confirmPane : CLOSE_COPY.confirm}
      cancelLabel={CLOSE_COPY.cancel}
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    />
  );
}

/**
 * ⌥⌘Q's warning (LC-291a 3.6; copy deck `quitstop.*`): what is still running,
 * across every project, the first few named and the rest counted, and the
 * note that ⌘Q is the quit that keeps them.
 */
export function QuitAndStopConfirm(props: {
  lines: readonly RunningLine[];
  more: number;
  /** Set once the confirm is pressed: stopping can take a few seconds. */
  stopping: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      title={QUIT_STOP_COPY.title}
      body={
        <>
          <p>{QUIT_STOP_COPY.body}</p>
          <RunningList
            lines={props.lines}
            more={props.more}
            moreText={QUIT_STOP_COPY.more}
          />
          <p className="running-note">{QUIT_STOP_COPY.note}</p>
        </>
      }
      confirmLabel={QUIT_STOP_COPY.confirm}
      cancelLabel={CLOSE_COPY.cancel}
      confirmDisabled={props.stopping}
      cancelDisabled={props.stopping}
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    />
  );
}
