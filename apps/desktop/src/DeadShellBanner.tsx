/**
 * The banner over a dead shell's pane (LC-291a 3.9; review of scene I; copy
 * deck `gone.dead`, `gone.close`): the shell ended while its project's folder
 * could not be found, so it never starts again, here or anywhere else, and
 * does not wait for the folder. Closing it is the one thing left to do.
 *
 * A status region, so its sentence is read out when the shell dies under a
 * screen reader as well as seen.
 */
const DEAD_SHELL =
  "This shell has ended, and its project's folder can't be found.";

export function DeadShellBanner(props: { onClose: () => void }) {
  return (
    <div className="term-banner" role="status">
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
  );
}
