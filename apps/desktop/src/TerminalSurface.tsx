import {
  Component,
  lazy,
  Suspense,
  type ComponentProps,
  type Ref,
} from "react";
import type { TerminalViewHandle } from "./TerminalView";

/**
 * One pane's terminal, loaded when the first one opens, with its failures kept
 * to the pane (LC-300i): xterm that cannot load, or that throws as it draws,
 * would otherwise take the whole window with it.
 *
 * _Try Again_ mounts the pane anew. `React.lazy` keeps a failed load for good,
 * so it loads anew too. WebKit may still answer with the same failure, which is
 * why the note also says to reopen LongClaw. The shell is the host's, and runs
 * on through both.
 */
const load = () => import("./TerminalPane");
let LoadedPane = lazy(load);

type PaneProps = Omit<ComponentProps<typeof LoadedPane>, "ref">;

interface Props extends PaneProps {
  /** The pane's handle. `ref` would be this component's own. */
  handle: Ref<TerminalViewHandle>;
  /** The pane's shell is running, so the note can say so. */
  running: boolean;
  /** The terminal is split, so the close is the pane's. */
  split: boolean;
  /** The note's close. */
  onCloseFailed: () => void;
}

export class TerminalSurface extends Component<
  Props,
  { failed: boolean; Pane: typeof LoadedPane }
> {
  // Kept, so that trying one pane again does not mount the others anew.
  state = { failed: false, Pane: LoadedPane };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  retry = () => {
    LoadedPane = lazy(load);
    this.setState({ failed: false, Pane: LoadedPane });
  };

  render() {
    const { handle, running, split, onCloseFailed, ...pane } = this.props;
    const { failed, Pane } = this.state;
    if (!failed) {
      return (
        <Suspense fallback={null}>
          <Pane {...pane} ref={handle} />
        </Suspense>
      );
    }
    return (
      <>
        <div className="term-banner-region" role="alert">
          <div className="term-banner">
            <span className="term-banner-text">
              {running
                ? "This terminal couldn't be shown. Its shell is still running. Try again, or quit LongClaw and open it again."
                : "This terminal couldn't be shown. Try again, or quit LongClaw and open it again."}
            </span>
            <button
              type="button"
              tabIndex={0}
              className="primary small"
              onClick={this.retry}
            >
              Try Again
            </button>
            <button
              type="button"
              tabIndex={0}
              className="secondary small"
              onClick={onCloseFailed}
            >
              {split ? "Close Pane" : "Close Terminal"}
            </button>
          </div>
        </div>
        <div className="terminal-pane" />
      </>
    );
  }
}
