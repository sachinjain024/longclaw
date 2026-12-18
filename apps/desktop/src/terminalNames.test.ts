import { describe, expect, it } from "vitest";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import type { TerminalSummary } from "./api";
import { automaticName, renameTo, terminalName } from "./terminalNames";

const contract = ipcContractJson as unknown as {
  terminalList: TerminalSummary[];
};

const summary = (over: Partial<TerminalSummary> = {}): TerminalSummary => ({
  id: "t1",
  exited: false,
  title: null,
  cwd: null,
  command: null,
  running: false,
  exitCode: null,
  agent: null,
  ...over,
});

describe("a terminal's automatic name (copy deck term.name.auto)", () => {
  it("is the command alone, as terminal_list answers it", () => {
    const [running] = contract.terminalList;
    expect(automaticName(running)).toBe("npm run dev");
  });

  it("follows the shell's title when the shell sets one", () => {
    const [, titled] = contract.terminalList;
    expect(automaticName(titled)).toBe("build");
    expect(
      automaticName(
        summary({ title: "vim notes", cwd: "/p", command: "vim notes.md" }),
      ),
    ).toBe("vim notes");
  });

  it("ignores a title that is only space", () => {
    expect(
      automaticName(summary({ title: "  ", cwd: "/p/app", command: "zsh" })),
    ).toBe("zsh");
  });

  it("leaves the folder out while there is a command (19.3)", () => {
    expect(
      automaticName(summary({ cwd: "/Users/me/longclaw/", command: "zsh" })),
    ).toBe("zsh");
  });

  it("names the folder, by its last part, only without a command", () => {
    expect(automaticName(summary({ cwd: "/Users/me/longclaw/" }))).toBe(
      "longclaw",
    );
    expect(automaticName(summary({ cwd: "/" }))).toBe("/");
    expect(automaticName(summary({ cwd: "/p/app" }))).toBe("app");
    expect(automaticName(summary({ command: "zsh" }))).toBe("zsh");
  });

  it("is Terminal before the host has said anything", () => {
    expect(automaticName(undefined)).toBe("Terminal");
    expect(automaticName(summary())).toBe("Terminal");
  });
});

describe("a terminal's name", () => {
  const running = summary({ cwd: "/p/app", command: "npm run dev" });

  it("is the one given it, which the title does not overwrite", () => {
    expect(terminalName("api server", running)).toBe("api server");
    expect(
      terminalName("api server", { ...running, title: "something else" }),
    ).toBe("api server");
  });

  it("is the automatic one when none was given", () => {
    expect(terminalName(undefined, running)).toBe("npm run dev");
  });
});

describe("what a rename leaves", () => {
  it("keeps a name, trimmed", () => {
    expect(renameTo("  api server ", "old name", "app · zsh")).toEqual({
      name: "api server",
    });
    expect(renameTo("api server", "app · zsh", "app · zsh")).toEqual({
      name: "api server",
    });
  });

  it("restores the automatic name when emptied", () => {
    expect(renameTo("", "api server", "app · zsh")).toEqual({
      name: undefined,
    });
    expect(renameTo("   ", "api server", "app · zsh")).toEqual({
      name: undefined,
    });
  });

  it("changes nothing when the name was saved as it was shown", () => {
    // Saving the automatic name unchanged must not pin it: it would stop
    // following the shell.
    expect(renameTo("app · zsh", "app · zsh", "app · zsh")).toBeUndefined();
    expect(renameTo(" api ", "api", "app · zsh")).toBeUndefined();
  });
});
