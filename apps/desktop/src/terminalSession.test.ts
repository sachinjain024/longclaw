import { describe, expect, it } from "vitest";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import type { CreatedTerminal } from "./api";
import { normalizeError } from "./errors";
import { terminalSession, type TerminalIpc } from "./terminalSession";
import type { TerminalFrame } from "./terminal";
import type { AppError } from "./types";

const contract = ipcContractJson as unknown as {
  terminalCreated: CreatedTerminal;
  terminalErrors: Record<
    "reconnecting" | "otherVersion" | "notAttached" | "linkRefused",
    AppError
  >;
  terminalFrames: Record<"snapshot" | "output" | "exit", TerminalFrame>;
};

/** Records every command, and lets the test play the host's frames. */
function fakeIpc(
  fail?: Partial<Record<string, AppError>>,
  answers: Partial<Record<string, unknown>> = { terminal_attach: 7 },
) {
  const calls: { command: string; args: Record<string, unknown> }[] = [];
  let deliver: (frame: TerminalFrame) => void = () => {};
  const ipc: TerminalIpc = {
    invoke(command, args) {
      calls.push({ command, args });
      const error = fail?.[command];
      return error ? Promise.reject(error) : Promise.resolve(answers[command]);
    },
    channel(onFrame) {
      deliver = onFrame;
      return "the-channel";
    },
  };
  return { ipc, calls, play: (frame: TerminalFrame) => deliver(frame) };
}

const settle = () => new Promise((done) => setTimeout(done, 0));

describe("a pane's session over the terminal commands (LC-291a)", () => {
  it("attaches with its channel and hands on each frame", () => {
    const { ipc, calls, play } = fakeIpc();
    const frames: TerminalFrame[] = [];
    terminalSession("t1", () => {}, ipc).attach((frame) => frames.push(frame));
    expect(calls).toEqual([
      {
        command: "terminal_attach",
        args: { id: "t1", onFrame: "the-channel" },
      },
    ]);
    play(contract.terminalFrames.snapshot);
    play(contract.terminalFrames.output);
    expect(frames).toEqual([
      contract.terminalFrames.snapshot,
      contract.terminalFrames.output,
    ]);
  });

  it("detaches its own attachment once attached, and hands on nothing after", async () => {
    const { ipc, calls, play } = fakeIpc();
    const frames: TerminalFrame[] = [];
    const detach = terminalSession("t1", () => {}, ipc).attach((frame) =>
      frames.push(frame),
    );
    detach();
    play(contract.terminalFrames.output);
    expect(frames).toEqual([]);
    await settle();
    expect(calls.at(-1)).toEqual({
      command: "terminal_detach",
      args: { id: "t1", attachment: 7 },
    });
  });

  it("sends input as bytes and a resize as the size alone", () => {
    const { ipc, calls } = fakeIpc();
    const session = terminalSession("t1", () => {}, ipc);
    session.input(new Uint8Array([108, 115, 13]));
    session.resize({ cols: 120, rows: 40 });
    expect(calls).toEqual([
      { command: "terminal_input", args: { id: "t1", bytes: [108, 115, 13] } },
      { command: "terminal_resize", args: { id: "t1", cols: 120, rows: 40 } },
    ]);
  });

  it("reads terminal_create's answer as the fixture has it", () => {
    const created: CreatedTerminal = contract.terminalCreated;
    expect(created).toEqual({ id: "t1", pid: 4242 });
  });

  it("has nothing to detach when the attach was refused", async () => {
    const { ipc, calls } = fakeIpc({
      terminal_attach: contract.terminalErrors.reconnecting,
    });
    const detach = terminalSession("t1", () => {}, ipc).attach(() => {});
    detach();
    await settle();
    expect(calls.map((call) => call.command)).toEqual(["terminal_attach"]);
  });

  it("takes every terminal error in the fixture as the app's error", () => {
    for (const error of Object.values(contract.terminalErrors)) {
      expect(normalizeError(error)).toEqual(error);
    }
  });

  it("reports a refused command as the app's error", async () => {
    const refusal: AppError = {
      code: "io",
      message: "Reconnecting to the terminal host. Try again in a moment.",
      recoverable: true,
    };
    const { ipc } = fakeIpc({ terminal_attach: refusal });
    const errors: AppError[] = [];
    terminalSession("t1", (error) => errors.push(error), ipc).attach(() => {});
    await settle();
    expect(errors).toEqual([refusal]);
  });
});
