import { useMemo } from "react";
import { openTerminalLink } from "./api";
import { normalizeError } from "./errors";
import { terminalSession } from "./terminalSession";
import { TerminalView } from "./TerminalView";
import type { AppError } from "./types";

export default function TerminalPane({
  id,
  name,
  onError,
}: {
  id: string;
  name: string;
  onError: (error: AppError) => void;
}) {
  const session = useMemo(() => terminalSession(id, onError), [id, onError]);
  return (
    <TerminalView
      session={session}
      name={name}
      focusOnOpen
      onOpenLink={(url) =>
        void openTerminalLink(url).catch((error) =>
          onError(normalizeError(error)),
        )
      }
    />
  );
}
