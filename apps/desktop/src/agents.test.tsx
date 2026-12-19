// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import interpreterTable from "../src-tauri/tests/fixtures/interpreters.json";
import { AGENTS, agentOf, runningAgent, TerminalGlyph } from "./agents";

afterEach(cleanup);

const id = (command: string | null) => agentOf(command)?.id;

describe("the agents a foreground names (LC-291a 19.1)", () => {
  it("knows each agent by its own command, by name or by path", () => {
    expect(id("claude")).toBe("claude");
    expect(id("claude --resume s1")).toBe("claude");
    expect(id("/Users/me/.grok/bin/grok")).toBe("grok");
    expect(id("agy")).toBe("antigravity");
    expect(id("cursor-agent")).toBe("cursor");
    expect(id("opencode")).toBe("opencode");
    expect(id("mcode")).toBe("minimax");
    expect(id("copilot")).toBe("copilot");
    expect(id("amp")).toBe("amp");
    expect(id("goose session")).toBe("goose");
    expect(id("crush")).toBe("crush");
    expect(id("droid")).toBe("droid");
    expect(id("kiro-cli chat")).toBe("kiro");
  });

  it("looks past an interpreter to the script it runs", () => {
    // npm's link for a bin, as zsh runs it through its shebang.
    expect(id("node /Users/me/.nvm/versions/node/v22/bin/codex")).toBe("codex");
    expect(
      id("node /opt/homebrew/lib/node_modules/@openai/codex/bin/codex.js"),
    ).toBe("codex");
    expect(
      id("node --max-old-space-size=8192 /opt/gemini-cli/bundle/gemini.js"),
    ).toBe("gemini");
    expect(id("node /usr/local/bin/qwen")).toBe("qwen");
    expect(id("node /x/@charmland/crush/run-crush.js")).toBe("crush");
    // A row with no extra scripts is known by its command's script (21.2).
    expect(id("node /x/@factory/cli/bin/droid")).toBe("droid");
    expect(id("node /x/cursor-agent.js")).toBe("cursor");
    expect(id("bun /x/bin/opencode")).toBe("opencode");
    expect(id("bun /x/grok.ts")).toBe("grok");
    expect(id("python3.12 /Users/me/.local/bin/aider")).toBe("aider");
    expect(id("python -m aider")).toBe("aider");
  });

  it("looks past the interpreters the terminal host does, and no others", () => {
    // The same table protocol.rs's tests read (21.3).
    for (const name of interpreterTable.interpreters) {
      expect(id(`${name} /x/bin/claude`), name).toBe("claude");
    }
    for (const name of interpreterTable.notInterpreters) {
      expect(id(`${name} /x/bin/claude`), name).toBeUndefined();
    }
  });

  it("does not skip a flag's separate value, as the terminal host does not (21.5)", () => {
    // The same lines protocol.rs's tests read: each names an agent without
    // its flag, and none with it.
    for (const command of interpreterTable.flagValuesNotSkipped) {
      const words = command.split(" ");
      const bare = `${words[0]} ${words[words.length - 1]}`;
      expect(id(bare), bare).toBeDefined();
      expect(id(command), command).toBeUndefined();
    }
    expect(id("python -W ignore -m aider")).toBeUndefined();
    // A flag and its value in one word is skipped.
    expect(id("node --require=dotenv/config /x/bin/codex.js")).toBe("codex");
  });

  it("names nothing else", () => {
    expect(id("zsh")).toBeUndefined();
    expect(id("npm run dev")).toBeUndefined();
    expect(id("node /opt/app/cli.js")).toBeUndefined();
    expect(id("node")).toBeUndefined();
    expect(id("node -i")).toBeUndefined();
    expect(id("vim codex.js")).toBeUndefined();
    // Cursor's short name is too common a word to be taken for its.
    expect(id("agent")).toBeUndefined();
    expect(id("")).toBeUndefined();
    expect(id(null)).toBeUndefined();
  });

  it("tells an agent from another program that shares its name (21.1)", () => {
    // Goose, bare or by one of its own subcommands, against pressly/goose's
    // migrations, with or without the driver and flags before the command.
    expect(id("goose")).toBe("goose");
    expect(id("goose s")).toBe("goose");
    expect(id("goose run -t hello")).toBe("goose");
    expect(id("/Users/me/.local/bin/goose session --resume")).toBe("goose");
    expect(id("goose up")).toBeUndefined();
    expect(id("goose status")).toBeUndefined();
    expect(id("goose create add_users sql")).toBeUndefined();
    expect(id("goose postgres user=me dbname=app up")).toBeUndefined();
    expect(id("goose -dir db/migrations sqlite3 ./app.db up")).toBeUndefined();
    // GitHub Copilot CLI, flags and all, against AWS Copilot CLI's own
    // subcommands; what both name stays GitHub's.
    expect(id("copilot --model gpt-5")).toBe("copilot");
    expect(id("copilot -p deploy the app")).toBe("copilot");
    expect(id("copilot --resume")).toBe("copilot");
    expect(id("node /opt/homebrew/bin/copilot --continue")).toBe("copilot");
    expect(id("copilot init")).toBe("copilot");
    expect(id("copilot deploy")).toBeUndefined();
    expect(id("copilot svc logs --follow")).toBeUndefined();
    expect(id("copilot run local")).toBeUndefined();
    expect(id("copilot workflow run nightly")).toBe("copilot");
    expect(id("/usr/local/bin/copilot pipeline deploy")).toBeUndefined();
    // Amp, by flag or subcommand, against the amp editor opening a path; a
    // bare `amp` stays Amp's.
    expect(id("amp -x summarize this repo")).toBe("amp");
    expect(id("amp --executor runner:mac-mini")).toBe("amp");
    expect(id("amp login")).toBe("amp");
    // A flag is Amp's even when it holds a path (22.1), and a dot-less path
    // cannot be told from a subcommand, so it keeps the mark.
    expect(id("amp --settings-file=~/x")).toBe("amp");
    expect(id("amp --settings-file=./amp.json")).toBe("amp");
    expect(id("amp Makefile")).toBe("amp");
    expect(id("node /Users/me/.nvm/versions/node/v22/bin/amp")).toBe("amp");
    expect(id("node /x/bin/amp --settings-file=./a")).toBe("amp");
    expect(id("amp .")).toBeUndefined();
    expect(id("amp src/main.rs")).toBeUndefined();
    expect(id("amp README.md")).toBeUndefined();
    expect(id("amp ~")).toBeUndefined();
    expect(id("node /x/bin/amp ./notes")).toBeUndefined();
  });

  it("is one table: every id once, every command once", () => {
    const ids = AGENTS.map((agent) => agent.id);
    expect(new Set(ids).size).toBe(ids.length);
    const commands = AGENTS.flatMap((agent) => agent.commands);
    expect(new Set(commands).size).toBe(commands.length);
    for (const agent of AGENTS)
      expect(agent.commands.length).toBeGreaterThan(0);
  });
});

describe("the agent whose mark leads a terminal (19.1)", () => {
  it("is the foreground's while something runs, and none otherwise", () => {
    expect(
      runningAgent({ kind: "running", command: "node /x/bin/gemini" }, null),
    ).toBe("gemini");
    expect(
      runningAgent({ kind: "running", command: "npm run dev" }, "npm run dev"),
    ).toBeUndefined();
    expect(runningAgent({ kind: "idle" }, "zsh")).toBeUndefined();
    expect(runningAgent({ kind: "idle" }, "claude")).toBeUndefined();
    expect(runningAgent({ kind: "exited", code: 0 }, "claude")).toBeUndefined();
    expect(runningAgent({ kind: "stopped" }, "claude")).toBeUndefined();
  });

  it("falls back to the agent whose hook reports, when the foreground names none", () => {
    expect(
      runningAgent(
        { kind: "agent", agent: "antigravity", status: "working" },
        "node /opt/unknown/cli.js",
      ),
    ).toBe("antigravity");
    // The foreground has the first word: Grok runs Claude Code's hook too.
    expect(
      runningAgent({ kind: "agent", agent: "claude", status: "done" }, "grok"),
    ).toBe("grok");
  });
});

describe("the terminal glyph (19.1)", () => {
  it("is ›_ with no agent, and the agent's mark with one", () => {
    const { container, rerender } = render(<TerminalGlyph className="g" />);
    const glyph = () => container.querySelector(".g")!;
    expect(glyph().textContent).toBe("›_");
    expect(glyph().getAttribute("aria-hidden")).toBe("true");
    expect(glyph().querySelector("svg")).toBeNull();

    rerender(<TerminalGlyph className="g" agent="codex" />);
    expect(glyph().textContent).toBe("");
    expect(glyph().classList.contains("agent")).toBe(true);
    expect(glyph().getAttribute("data-agent")).toBe("codex");
    expect(glyph().getAttribute("aria-hidden")).toBe("true");
    const svg = glyph().querySelector("svg")!;
    expect(svg.getAttribute("fill")).toBe("currentColor");
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
  });

  it("draws every agent's mark in currentColor, with no colour of its own", () => {
    for (const agent of AGENTS) {
      const { container } = render(
        <TerminalGlyph className="g" agent={agent.id} />,
      );
      const markup = container.innerHTML;
      expect(container.querySelector("svg *")).not.toBeNull();
      expect(markup).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl/i);
      cleanup();
    }
  });
});
