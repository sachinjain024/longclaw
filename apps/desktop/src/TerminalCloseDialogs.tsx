import { ConfirmDialog } from "./ConfirmDialog";
import { RunningList } from "./RunningList";
import {
  CLOSE_COPY,
  HANDOVER_COPY,
  QUIT_STOP_COPY,
  type RunningLine,
} from "./terminalClose";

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

/** The warning's `id`: where focus is the warning's own (LC-291a 17.4). */
export const RESTART_WARNING_ID = "restart-terminals-warning";

/**
 * _Restart Terminals_' warning (LC-291a 7.1; copy deck `life.handover.title`,
 * `.body`, `.confirm`): an update could not hand the terminals over, and
 * restarting stops whatever the previous version's host still runs. It lists
 * nothing, since this version cannot ask that host what is running.
 */
export function RestartTerminalsConfirm(props: {
  /** Set once the confirm is pressed: the old host takes a moment to go. */
  restarting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      id={RESTART_WARNING_ID}
      title={HANDOVER_COPY.title}
      body={<p>{HANDOVER_COPY.body}</p>}
      confirmLabel={HANDOVER_COPY.confirm}
      cancelLabel={CLOSE_COPY.cancel}
      confirmDisabled={props.restarting}
      cancelDisabled={props.restarting}
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    />
  );
}
