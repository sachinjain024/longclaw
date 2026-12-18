// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
    expect(id("bun /x/bin/opencode")).toBe("opencode");
    expect(id("bun /x/grok.ts")).toBe("grok");
    expect(id("python3.12 /Users/me/.local/bin/aider")).toBe("aider");
    expect(id("python -m aider")).toBe("aider");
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
    expect(svg.getAttribute("stroke")).toBe("currentColor");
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
