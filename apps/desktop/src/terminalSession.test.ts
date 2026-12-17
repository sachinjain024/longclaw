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
    | "reconnecting"
    | "otherVersion"
    | "handoverFailed"
    | "notAttached"
    | "linkRefused",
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

/** Commands that answer only when the test says, so it can order them. */
function deferredIpc() {
  const calls: {
    command: string;
    args: Record<string, unknown>;
    resolve: (value: unknown) => void;
    reject: (error: unknown) => void;
  }[] = [];
  const channels = { made: 0 };
  const ipc: TerminalIpc = {
    invoke: (command, args) =>
      new Promise((resolve, reject) =>
        calls.push({ command, args, resolve, reject }),
      ),
    channel: () => {
      channels.made += 1;
      return "the-channel";
    },
  };
  return {
    ipc,
    calls,
    channels,
    answer: (call: number, value?: unknown) => calls[call].resolve(value),
    refuse: (call: number, error: AppError) => calls[call].reject(error),
  };
}

describe("a pane's session over the terminal commands (LC-291a)", () => {
  it("attaches nothing to a shell the host does not hold, and says its stream is over (4.2)", async () => {
    const { ipc, calls } = fakeIpc();
    const frames: TerminalFrame[] = [];
    const errors: AppError[] = [];
    const session = terminalSession(
      "t1",
      (error) => errors.push(error),
      ipc,
      () => false,
    );
    const detach = session.attach((frame) => frames.push(frame));
    session.input(new Uint8Array([97]));
    session.resize({ cols: 80, rows: 24 });
    detach();
    await settle();
    expect(frames).toEqual([{ event: "lost" }]);
    expect(calls).toEqual([]);
    expect(errors).toEqual([]);
  });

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

  it("holds input and resizes until the attach answers, then sends them in order", async () => {
    const { ipc, calls, answer } = deferredIpc();
    const session = terminalSession("t1", () => {}, ipc);
    session.attach(() => {});
    session.resize({ cols: 120, rows: 40 });
    session.input(new Uint8Array([108, 115, 13]));
    await settle();
    expect(calls.map((call) => call.command)).toEqual(["terminal_attach"]);

    answer(0, 7);
    await settle();
    expect(calls[1]).toMatchObject({
      command: "terminal_resize",
      args: { id: "t1", cols: 120, rows: 40 },
    });
    expect(calls).toHaveLength(2);
    answer(1);
    await settle();
    expect(calls[2]).toMatchObject({
      command: "terminal_input",
      args: { id: "t1", bytes: [108, 115, 13] },
    });
  });

  it("clears in order with what was typed before it (LC-291a 3.3)", async () => {
    const { ipc, calls, answer } = deferredIpc();
    const session = terminalSession("t1", () => {}, ipc);
    session.attach(() => {});
    session.input(new Uint8Array([108, 115, 13]));
    session.clear();
    answer(0, 7);
    await settle();
    answer(1);
    await settle();
    expect(calls.map((call) => call.command)).toEqual([
      "terminal_attach",
      "terminal_input",
      "terminal_clear",
    ]);
    expect(calls[2].args).toEqual({ id: "t1" });
  });

  it("sends each keystroke only once the one before has answered", async () => {
    const { ipc, calls, answer } = deferredIpc();
    const session = terminalSession("t1", () => {}, ipc);
    session.attach(() => {});
    answer(0, 7);
    session.input(new Uint8Array([97]));
    session.input(new Uint8Array([98]));
    await settle();
    expect(calls.map((call) => call.args.bytes)).toEqual([undefined, [97]]);
    answer(1);
    await settle();
    expect(calls.map((call) => call.args.bytes)).toEqual([
      undefined,
      [97],
      [98],
    ]);
  });

  it("drops what was queued when the attach is refused", async () => {
    const { ipc, calls, refuse } = deferredIpc();
    const errors: AppError[] = [];
    const session = terminalSession("t1", (error) => errors.push(error), ipc);
    session.attach(() => {});
    session.input(new Uint8Array([97]));
    refuse(0, contract.terminalErrors.reconnecting);
    await settle();
    expect(calls.map((call) => call.command)).toEqual(["terminal_attach"]);
    expect(errors).toEqual([contract.terminalErrors.reconnecting]);
  });

  it("drops what was queued when the pane lets go, and detaches", async () => {
    const { ipc, calls, answer } = deferredIpc();
    const session = terminalSession("t1", () => {}, ipc);
    const detach = session.attach(() => {});
    session.input(new Uint8Array([97]));
    detach();
    answer(0, 7);
    await settle();
    expect(calls.map((call) => call.command)).toEqual([
      "terminal_attach",
      "terminal_detach",
    ]);
  });

  it("reads terminal_create's answer as the fixture has it", () => {
    const created: CreatedTerminal = contract.terminalCreated;
    expect(created).toEqual({ id: "t1", pid: 4242, resumed: "claude" });
  });

  it("asks for a terminal another pane is attaching to only once that attach has answered", async () => {
    const { ipc, calls, answer } = deferredIpc();
    const older = terminalSession("t1", () => {}, ipc).attach(() => {});
    older();
    terminalSession("t1", () => {}, ipc).attach(() => {});
    terminalSession("t2", () => {}, ipc).attach(() => {});
    await settle();
    // The newer pane's attach waits; another terminal's does not.
    expect(calls.map(({ command, args }) => [command, args.id])).toEqual([
      ["terminal_attach", "t1"],
      ["terminal_attach", "t2"],
    ]);

    answer(0, 3);
    await settle();
    expect(calls.slice(2).map(({ command, args }) => [command, args])).toEqual([
      ["terminal_detach", { id: "t1", attachment: 3 }],
      ["terminal_attach", { id: "t1", onFrame: "the-channel" }],
    ]);
  });

  it("asks for a terminal after a refused attach, and not at all once let go", async () => {
    const { ipc, calls, channels, refuse, answer } = deferredIpc();
    terminalSession("t1", () => {}, ipc).attach(() => {});
    const waiting = terminalSession("t1", () => {}, ipc).attach(() => {});
    waiting();
    terminalSession("t1", () => {}, ipc).attach(() => {});
    refuse(0, contract.terminalErrors.reconnecting);
    await settle();
    expect(calls.map(({ command }) => command)).toEqual([
      "terminal_attach",
      "terminal_attach",
    ]);
    answer(1, 5);
    await settle();
    expect(calls).toHaveLength(2);
    // A channel nobody passes to the app is never closed by it: the pane that
    // let go while waiting made none.
    expect(channels.made).toBe(2);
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
