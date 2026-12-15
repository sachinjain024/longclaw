/**
 * Stands in for `@tauri-apps/api/event`. The project event is driven by the
 * harness through `bridge.emit`; any other event (the native menu's, LC-291a
 * 3.6) is kept on `window.menuEvents` by name, for a driver to fire.
 */

import { bridge } from "../bridge";
import type { StreamEnvelope } from "../../src/types";

export type UnlistenFn = () => void;

type Handlers = Record<string, (event: { payload: unknown }) => void>;

export async function listen<T>(
  name: string,
  handler: (event: { payload: T }) => void,
): Promise<UnlistenFn> {
  if (name !== "longclaw://project-event") {
    const events = window as unknown as { menuEvents?: Handlers };
    const handlers = (events.menuEvents ??= {});
    handlers[name] = handler as Handlers[string];
    return () => {
      if (handlers[name] === handler) delete handlers[name];
    };
  }
  bridge.emit = (envelope: StreamEnvelope) =>
    handler({ payload: envelope as T });
  return () => {
    bridge.emit = () => {};
  };
}
