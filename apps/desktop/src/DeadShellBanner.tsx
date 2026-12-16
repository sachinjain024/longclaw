const RECONNECTING = "Reconnecting to your terminals…";

const DEAD_SHELL =
  "This shell has ended, and its project's folder can't be found.";

/**
 * The banner over a dead shell's pane (LC-291a 3.9; review of scene I; copy
 * deck `gone.dead`, `gone.close`): the shell ended while its project's folder
 * could not be found, so it never starts again, here or anywhere else, and
 * does not wait for the folder. Closing it is the one thing left to do.
 *
 * The status region is there for every terminal, empty while its shell
 * lives, and the banner is put into it when the shell dies: a live region is
 * announced reliably when content changes inside one already on the page,
 * and unreliably when it arrives with its content (VoiceOver often says
 * nothing). Empty, it takes no room.
 */
export function DeadShellBanner(props: {
  dead: boolean;
  /**
   * The app is reattaching after launch (LC-291a 4.1; copy deck
   * `life.reconnecting`): a note over the pane until the host has said it
   * still holds the shell.
   */
  reconnecting?: boolean;
  onClose: () => void;
}) {
  return (
    <div className="term-banner-region" role="status">
      {props.reconnecting && !props.dead && (
        <div className="term-banner info">
          <span className="term-banner-text">{RECONNECTING}</span>
        </div>
      )}
      {props.dead && (
        <div className="term-banner">
          <span className="term-banner-text">{DEAD_SHELL}</span>
          <button
            type="button"
            tabIndex={0}
            className="secondary small"
            onClick={props.onClose}
          >
            Close Terminal
          </button>
        </div>
      )}
    </div>
  );
}
