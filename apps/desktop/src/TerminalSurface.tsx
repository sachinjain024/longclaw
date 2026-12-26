import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  useRef,
  type ComponentProps,
  type Ref,
} from "react";
import type { TerminalViewHandle } from "./TerminalView";

/**
 * One pane's terminal, loaded when the first one opens, with its failures kept
 * to the pane (LC-300i): xterm that cannot load, or that throws as it opens or
 * draws, would otherwise take the whole window with it, or leave a blank pane.
 *
 * _Try Again_ mounts the pane anew. `React.lazy` keeps a failed load for good,
 * so it loads anew too. The shell is the host's, and runs on through it all.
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
    return failed ? (
      <FailedPane
        ref={handle}
        active={pane.active}
        running={running}
        split={split}
        onRetry={this.retry}
        onClose={onCloseFailed}
      />
    ) : (
      <Suspense fallback={null}>
        <Pane {...pane} ref={handle} />
      </Suspense>
    );
  }
}

/**
 * What stands in a failed pane's place. It takes the keyboard whenever the
 * terminal would have, or what is typed at it would go to the shell of the
 * pane that had it before.
 */
function FailedPane(props: {
  active?: boolean;
  running: boolean;
  split: boolean;
  onRetry: () => void;
  onClose: () => void;
  ref?: Ref<TerminalViewHandle>;
}) {
  const { active, ref } = props;
  const retry = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => ({
    focus: () => retry.current?.focus(),
    find: () => false,
    clearFind: () => {},
    clear: () => {},
  }));
  useEffect(() => {
    if (active) retry.current?.focus();
  }, [active]);
  return (
    <div className="terminal-failed" role="alert">
      <div className="term-banner">
        <span className="term-banner-text">
          {props.running
            ? "This terminal couldn't be shown. Its shell is still running. Try again, or quit LongClaw and open it again."
            : "This terminal couldn't be shown. Try again, or quit LongClaw and open it again."}
        </span>
        <button
          ref={retry}
          type="button"
          tabIndex={0}
          className="primary small"
          onClick={props.onRetry}
        >
          Try Again
        </button>
        <button
          type="button"
          tabIndex={0}
          className="secondary small"
          onClick={props.onClose}
        >
          {props.split ? "Close Pane" : "Close Terminal"}
        </button>
      </div>
    </div>
  );
}
