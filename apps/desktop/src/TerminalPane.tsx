import { useMemo, type Ref } from "react";
import { openTerminalLink } from "./api";
import { normalizeError } from "./errors";
import { terminalSession } from "./terminalSession";
import { TerminalView, type TerminalViewHandle } from "./TerminalView";
import type { AppError } from "./types";

export default function TerminalPane({
  id,
  name,
  active,
  onError,
  onClose,
  onRestart,
  onLost,
  ref,
}: {
  id: string;
  name: string;
  /** The open tab. A pane that is not showing stays mounted, so its scroll does. */
  active?: boolean;
  onError: (error: AppError) => void;
  /** The pane menu's _Close Pane_: this terminal's close (3.6). */
  onClose?: (id: string) => void;
  /** Return in an ended shell: a new shell in its place (3.8). Absent for a
   *  dead shell, which never starts again (3.9). */
  onRestart?: (id: string) => void;
  /** The host went before the shell did (4.2). */
  onLost?: (id: string) => void;
  ref?: Ref<TerminalViewHandle>;
}) {
  const session = useMemo(() => terminalSession(id, onError), [id, onError]);
  return (
    <TerminalView
      ref={ref}
      session={session}
      name={name}
      active={active}
      focusOnOpen={active}
      onClose={onClose && (() => onClose(id))}
      onRestart={onRestart && (() => onRestart(id))}
      onLost={onLost && (() => onLost(id))}
      onOpenLink={(url) =>
        void openTerminalLink(url).catch((error) =>
          onError(normalizeError(error)),
        )
      }
    />
  );
}
