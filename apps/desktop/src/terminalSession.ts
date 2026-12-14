/**
 * A pane's `TerminalSession` over the terminal commands (LC-291a, checklist
 * 3.1; spec § IPC): `terminal_attach` with the pane's own `Channel`, then
 * `terminal_input`, `terminal_resize` and, when the pane lets go,
 * `terminal_detach`. The shell runs on in the host after a detach.
 *
 * Nothing overtakes the attach: input and resizes wait for it to answer and
 * then go one at a time, in order, and are dropped if it was refused or the
 * pane let go meanwhile. The detach names the attachment the attach answered
 * with, so a pane that unmounts before it is attached still lets go, and a
 * detach that arrives late never takes a newer pane's terminal.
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

  /**
   * The pane's current attachment: `queue` settles to its number once the
   * attach has answered (`undefined` if it was refused) and after every
   * command queued behind it. Input and resizes wait on it and run one at a
   * time, in the order the pane sent them: each is a command of its own, and
   * two commands in flight may reach the host in either order.
   */
  let current: { live: boolean; queue: Promise<number | undefined> } | null =
    null;

  const enqueue = (command: string, args: Record<string, unknown>) => {
    const attachment = current;
    if (!attachment) return;
    attachment.queue = attachment.queue.then(async (number) => {
      // Refused, or detached while waiting: the pane's input goes nowhere.
      if (number === undefined || !attachment.live) return number;
      await run(command, args);
      return number;
    });
  };

  return {
    attach(onFrame) {
      const onFrameChannel = ipc.channel((frame) => {
        if (attachment.live) onFrame(frame);
      });
      const attachment = {
        live: true,
        queue: ipc
          .invoke("terminal_attach", { id, onFrame: onFrameChannel })
          .then(
            (number) => (typeof number === "number" ? number : undefined),
            (error: unknown) => {
              if (attachment.live) onError(normalizeError(error));
              return undefined;
            },
          ),
      };
      current = attachment;
      return () => {
        attachment.live = false;
        if (current === attachment) current = null;
        void attachment.queue.then((number) => {
          if (number !== undefined)
            void run("terminal_detach", { attachment: number });
        });
      };
    },
    input(bytes) {
      enqueue("terminal_input", { bytes: Array.from(bytes) });
    },
    resize({ cols, rows }) {
      enqueue("terminal_resize", { cols, rows });
    },
  };
}
