/**
 * A pane's `TerminalSession` over the terminal commands (LC-291a, checklist
 * 3.1; spec § IPC): `terminal_attach` with the pane's own `Channel`, then
 * `terminal_input`, `terminal_resize` and, when the pane lets go,
 * `terminal_detach`. The shell runs on in the host after a detach.
 *
 * The detach waits for the attach to answer and names the attachment it
 * answered with, so a pane that unmounts before it is attached still lets go,
 * and a detach that arrives late never takes a newer pane's terminal.
 *
 * The commands are a parameter so a test can stand in for Tauri; the app
 * passes nothing and gets Tauri's.
 */

import { Channel, invoke } from "@tauri-apps/api/core";
import { normalizeError } from "./errors";
import type { TerminalFrame, TerminalSession } from "./terminal";
import type { AppError } from "./types";

/** What a session runs over: Tauri's commands and channels, or a test's. */
export interface TerminalIpc {
  invoke(command: string, args: Record<string, unknown>): Promise<unknown>;
  /** A channel whose frames reach `onFrame`, to pass as a command argument. */
  channel(onFrame: (frame: TerminalFrame) => void): unknown;
}

const tauriIpc: TerminalIpc = {
  invoke: (command, args) => invoke(command, args),
  channel(onFrame) {
    const channel = new Channel<TerminalFrame>();
    channel.onmessage = onFrame;
    return channel;
  },
};

/**
 * The session for terminal `id`. A command the app refuses — the host is
 * reconnecting, the terminal is gone — reaches `onError` in the app's error
 * shape (ADR 0010); the pane decides what to say.
 */
export function terminalSession(
  id: string,
  onError: (error: AppError) => void,
  ipc: TerminalIpc = tauriIpc,
): TerminalSession {
  const run = (command: string, args: Record<string, unknown>) =>
    ipc.invoke(command, { id, ...args }).catch((error: unknown) => {
      onError(normalizeError(error));
    });
  return {
    attach(onFrame) {
      let attached = true;
      const onFrameChannel = ipc.channel((frame) => {
        if (attached) onFrame(frame);
      });
      const attaching = run("terminal_attach", { onFrame: onFrameChannel });
      return () => {
        attached = false;
        void attaching.then((attachment) => {
          if (typeof attachment === "number") {
            void run("terminal_detach", { attachment });
          }
        });
      };
    },
    input(bytes) {
      void run("terminal_input", { bytes: Array.from(bytes) });
    },
    resize({ cols, rows }) {
      void run("terminal_resize", { cols, rows });
    },
  };
}
