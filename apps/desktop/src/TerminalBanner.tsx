import { CloseIcon } from "./TerminalHeader";

const RECONNECTING = "Reconnecting to your terminals…";

const DEAD_SHELL =
  "This shell has ended, and its project's folder can't be found.";

const STOPPED = "This terminal's shell stopped unexpectedly.";

const RENEWED =
  "The shell here stopped while LongClaw was closed, so this is a new one.";

/** `life.reboot.agent` (changed in 6.3, for review in 6.3a). */
const resumedNote = (agent: string) =>
  `The shell here stopped while LongClaw was closed, so ${agent} was resumed in a new one.`;

/**
 * The banner over a terminal's pane, saying what happened to its shell when
 * the pane alone cannot:
 *
 * - **Dead** (LC-291a 3.9; review of scene I; copy deck `gone.dead`,
 *   `gone.close`): the shell ended while its project's folder could not be
 *   found, so it never starts again, here or anywhere else, and does not wait
 *   for the folder. Closing it is the one thing left to do: _Close Pane_ while
 *   the terminal is split (`gone.close.pane`, review of 5.1), which leaves the
 *   live panes beside it, else _Close Terminal_.
 * - **Stopped** (4.2; scene H; `life.crash`, `life.crash.restart`,
 *   `life.crash.log`): the terminal host crashed while the app was open, and
 *   the shell went with it. The pane keeps the screen it last showed; the
 *   banner offers a new shell in its place and the host's log, and, where
 *   the host holds a live record of the agent that ran there, _Resume
 *   {agent}_ first (6.3, `life.crash.resume`): after a crash a resume is
 *   offered, never automatic.
 * - **Reconnecting** (4.1; `life.reconnecting`): a note while the app asks
 *   the host whether it still holds the shell, at launch or after the host's
 *   end of a pane's stream closed (4.2).
 * - **Renewed** (4.2; `life.reboot.shell`, `life.banner.dismiss`): a note
 *   that the shell here is new, because the one before it stopped while the
 *   app was closed (a logout or restart of the Mac), until it is dismissed.
 *   Where the agent that ran there was resumed in it (6.3), the note names
 *   the agent instead (`life.reboot.agent`).
 *
 * The status region is there for every terminal, empty while there is
 * nothing to say, and a banner is put into it when there is: a live region
 * is announced reliably when content changes inside one already on the
 * page, and unreliably when it arrives with its content (VoiceOver often
 * says nothing). Empty, it takes no room.
 */
export function TerminalBanner(props: {
  dead: boolean;
  /**
   * The app is asking the host whether it still holds the shell (LC-291a
   * 4.1, 4.2; copy deck `life.reconnecting`).
   */
  reconnecting?: boolean;
  /** The shell went with a crashed host (4.2). */
  stopped?: boolean;
  /** A new shell after the app was closed (4.2), until dismissed. */
  renewed?: boolean;
  /** The agent resumed in the renewed shell, by name (6.3). */
  resumed?: string;
  /**
   * The agent a stopped shell's _Resume {agent}_ names (6.3), where the host
   * can resume it; absent, the banner offers no resume.
   */
  resumeAgent?: string;
  /** _Resume {agent}_: a new shell in the stopped one's place, resuming it. */
  onResume?: () => void;
  /**
   * The terminal is split (5.1): the dead banner's close is the pane's
   * (`gone.close.pane`), so its live siblings stay.
   */
  split?: boolean;
  /** The dead banner's close: the pane's while split, else the terminal's. */
  onClose: () => void;
  /** _Restart Shell_: a new shell in the stopped one's place. */
  onRestart?: () => void;
  /** _Show Log_: the host's log. Absent where a crash is not the reason. */
  onShowLog?: () => void;
  /** The renewed note's dismiss. */
  onDismiss?: () => void;
}) {
  const showing = props.dead
    ? "dead"
    : props.stopped
      ? "stopped"
      : props.reconnecting
        ? "reconnecting"
        : props.renewed
          ? "renewed"
          : undefined;
  return (
    <div className="term-banner-region" role="status">
      {showing === "reconnecting" && (
        <div className="term-banner info">
          <span className="term-banner-text">{RECONNECTING}</span>
        </div>
      )}
      {showing === "renewed" && (
        <div className="term-banner info">
          <span className="term-banner-text">
            {props.resumed ? resumedNote(props.resumed) : RENEWED}
          </span>
          <button
            type="button"
            tabIndex={0}
            className="icon-button"
            aria-label="Dismiss"
            onClick={props.onDismiss}
          >
            <CloseIcon />
          </button>
        </div>
      )}
      {showing === "stopped" && (
        <div className="term-banner">
          <span className="term-banner-text">{STOPPED}</span>
          {props.resumeAgent && (
            <button
              type="button"
              tabIndex={0}
              className="primary small"
              onClick={props.onResume}
            >
              Resume {props.resumeAgent}
            </button>
          )}
          <button
            type="button"
            tabIndex={0}
            className={props.resumeAgent ? "secondary small" : "primary small"}
            onClick={props.onRestart}
          >
            Restart Shell
          </button>
          {props.onShowLog && (
            <button
              type="button"
              tabIndex={0}
              className="ghost small"
              onClick={props.onShowLog}
            >
              Show Log
            </button>
          )}
        </div>
      )}
      {showing === "dead" && (
        <div className="term-banner">
          <span className="term-banner-text">{DEAD_SHELL}</span>
          <button
            type="button"
            tabIndex={0}
            className="secondary small"
            onClick={props.onClose}
          >
            {props.split ? "Close Pane" : "Close Terminal"}
          </button>
        </div>
      )}
    </div>
  );
}
