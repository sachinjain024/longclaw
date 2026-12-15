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
  ref,
}: {
  id: string;
  name: string;
  /** The open tab. A pane that is not showing stays mounted, so its scroll does. */
  active?: boolean;
  onError: (error: AppError) => void;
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
      onOpenLink={(url) =>
        void openTerminalLink(url).catch((error) =>
          onError(normalizeError(error)),
        )
      }
    />
  );
}
