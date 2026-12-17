import { describe, expect, it } from "vitest";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import type { TerminalSummary } from "./api";
import {
  agentWords,
  exitedLong,
  needsAnnouncement,
  needsYou,
  exitedShort,
  rowAriaLabel,
  rowTitle,
  statusWords,
  terminalState,
} from "./terminalStatus";

const contract = ipcContractJson as unknown as {
  terminalList: TerminalSummary[];
};

const summary = (over: Partial<TerminalSummary> = {}): TerminalSummary => ({
  id: "t1",
  exited: false,
  title: null,
  cwd: null,
  command: "zsh",
  running: false,
  exitCode: null,
  agent: null,
  ...over,
});

describe("what a terminal is doing (LC-291a 3.8, ticket § Terminals)", () => {
  it("has ended, with the code terminal_list gives", () => {
    const [, ended] = contract.terminalList;
    expect(terminalState(ended)).toEqual({ kind: "exited", code: 1 });
  });

  it("runs a command while the host's running rule says so", () => {
    const [running] = contract.terminalList;
    expect(terminalState({ ...running, agent: null })).toEqual({
      kind: "running",
      command: "npm run dev",
    });
  });

  it("is idle at its prompt, and before the host has said anything", () => {
    expect(terminalState(summary())).toEqual({ kind: "idle" });
    expect(terminalState(undefined)).toEqual({ kind: "idle" });
  });

  it("is dead when it ended in a project whose folder is gone (3.9)", () => {
    const ended = summary({ exited: true, exitCode: 3 });
    expect(terminalState(ended, true)).toEqual({
      kind: "exited",
      code: 3,
      dead: true,
    });
    // A live shell is not dead, whatever its project: it keeps running.
    expect(terminalState(summary(), true)).toEqual({ kind: "idle" });
  });

  it("is idle when running names no command to say", () => {
    expect(terminalState(summary({ running: true, command: null }))).toEqual({
      kind: "idle",
    });
  });
});

describe("an ended shell's words (copy deck status.exited*)", () => {
  it("names the code on the row, and says plain exited without one", () => {
    expect(exitedShort(0)).toBe("exited 0");
    expect(exitedShort(127)).toBe("exited 127");
    expect(exitedShort(null)).toBe("exited");
  });

  it("says in the header what Return does, with or without a code", () => {
    expect(exitedLong(1)).toBe(
      "The shell exited with code 1. Press Return to start a new one.",
    );
    expect(exitedLong(null)).toBe(
      "The shell exited. Press Return to start a new one.",
    );
  });
});

describe("a dead shell's words (copy deck status.exited.dead, 3.9)", () => {
  it("drops what Return does: there is no folder to start a new one in", () => {
    expect(exitedLong(3, true)).toBe("The shell exited with code 3.");
    expect(exitedLong(null, true)).toBe("The shell exited.");
    expect(statusWords({ kind: "exited", code: 0, dead: true })).toBe(
      "The shell exited with code 0.",
    );
  });
});

describe("a terminal row's words (term.row.aria and its tooltip)", () => {
  const exited = { kind: "exited", code: 2 } as const;
  const running = { kind: "running", command: "npm run dev" } as const;
  const idle = { kind: "idle" } as const;

  it("reads the name and the status out", () => {
    expect(rowAriaLabel("longclaw · cargo", exited)).toBe(
      "longclaw · cargo, The shell exited with code 2. Press Return to start a new one.",
    );
    expect(rowAriaLabel("longclaw · npm", running)).toBe(
      "longclaw · npm, npm run dev is running",
    );
    // An idle shell shows nothing; `status.idle` is the header's alone.
    expect(rowAriaLabel("longclaw · zsh", idle)).toBe("longclaw · zsh");
  });

  it("shows the status as the tooltip, and the name while idle", () => {
    expect(rowTitle("a", exited)).toBe(statusWords(exited));
    expect(rowTitle("a", running)).toBe("npm run dev is running");
    expect(rowTitle("longclaw · zsh", idle)).toBe("longclaw · zsh");
  });
});

describe("an agent's status (LC-291a 6.2, copy deck status.needs/working/done)", () => {
  it("is what its hook last said, with terminal_list's shape", () => {
    const [running] = contract.terminalList;
    expect(terminalState(running)).toEqual({
      kind: "agent",
      agent: "claude",
      status: "needsYou",
    });
  });

  it("is said in words, by the agent's own name", () => {
    expect(agentWords("claude", "needsYou")).toBe(
      "Claude Code needs your input",
    );
    expect(agentWords("gemini", "working")).toBe("Gemini CLI is working");
    expect(agentWords("codex", "done")).toBe("Codex is done");
    expect(
      rowAriaLabel("LC-291a · Terminals", {
        kind: "agent",
        agent: "grok",
        status: "done",
      }),
    ).toBe("LC-291a · Terminals, Grok is done");
    expect(needsAnnouncement("LC-291a · Terminals", "claude")).toBe(
      "LC-291a · Terminals: Claude Code needs your input",
    );
  });

  it("is shown only while something runs, so a quit agent leaves no mark", () => {
    const agent = { agent: "antigravity", status: "done" } as const;
    expect(terminalState(summary({ running: false, agent }))).toEqual({
      kind: "idle",
    });
    expect(
      terminalState(summary({ running: true, command: "agy", agent })),
    ).toEqual({ kind: "agent", agent: "antigravity", status: "done" });
  });

  it("waits for its first prompt as a running command", () => {
    expect(
      terminalState(
        summary({
          running: true,
          command: "claude",
          agent: { agent: "claude", status: null },
        }),
      ),
    ).toEqual({ kind: "running", command: "claude" });
  });

  it("gives way to an ended shell", () => {
    const state = terminalState(
      summary({
        exited: true,
        exitCode: 0,
        agent: { agent: "claude", status: "needsYou" },
      }),
    );
    expect(state).toEqual({ kind: "exited", code: 0 });
    expect(needsYou(state)).toBe(false);
  });
});
