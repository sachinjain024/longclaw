import { useMemo, useRef, type Ref } from "react";
import { findTerminalFiles, openTerminalFile, openTerminalLink } from "./api";
import { normalizeError } from "./errors";
import { terminalSession } from "./terminalSession";
import { TerminalView, type TerminalViewHandle } from "./TerminalView";
import type { SplitDirection } from "./terminalLayout";
import type { AppError } from "./types";

export default function TerminalPane({
  id,
  name,
  label,
  active,
  onError,
  onClose,
  onSplit,
  onRestart,
  onLost,
  hostless,
  ref,
}: {
  id: string;
  name: string;
  /** The pane's label in a split (5.1, `term.pane.aria`). */
  label?: string;
  /**
   * The open tab's focused pane. A pane that is not showing stays mounted, so
   * its scroll does; one that becomes this takes keyboard focus.
   */
  active?: boolean;
  onError: (error: AppError) => void;
  /** The pane menu's _Close Pane_: this terminal's close (3.6). */
  onClose?: (id: string) => void;
  /** The pane menu's _Split Vertically_ and _Split Horizontally_ (5.1). */
  onSplit?: (id: string, direction: SplitDirection) => void;
  /** Return in an ended shell: a new shell in its place (3.8). Absent for a
   *  dead shell, which never starts again (3.9). */
  onRestart?: (id: string) => void;
  /** The host went before the shell did (4.2). */
  onLost?: (id: string) => void;
  /**
   * The host no longer holds the shell (4.2). Read when the pane mounts, so
   * a pane that saw its host go keeps its screen while it stays mounted,
   * and one mounted afterwards — after a project switch, say — attaches
   * nothing.
   */
  hostless?: boolean;
  ref?: Ref<TerminalViewHandle>;
}) {
  const withoutHost = useRef(hostless);
  withoutHost.current = hostless;
  const session = useMemo(
    () => terminalSession(id, onError, undefined, () => !withoutHost.current),
    [id, onError],
  );
  return (
    <TerminalView
      ref={ref}
      session={session}
      name={name}
      label={label}
      active={active}
      onClose={onClose && (() => onClose(id))}
      onSplit={onSplit && ((direction) => onSplit(id, direction))}
      onRestart={onRestart && (() => onRestart(id))}
      onLost={onLost && (() => onLost(id))}
      onOpenLink={(url) =>
        void openTerminalLink(url).catch((error) =>
          onError(normalizeError(error)),
        )
      }
      fileLinks={{
        find: (paths) => findTerminalFiles(id, paths),
        open: (path, position) =>
          void openTerminalFile(id, path, position).catch((error) =>
            onError(normalizeError(error)),
          ),
      }}
    />
  );
}
