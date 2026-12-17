import { describe, expect, it } from "vitest";
import type { TerminalSummary } from "./api";
import { needingPanes, needsByProject, newlyNeeding } from "./agentNeeds";
import type { ProjectTerminals } from "./terminalStore";

const summary = (
  id: string,
  over: Partial<TerminalSummary> = {},
): TerminalSummary => ({
  id,
  exited: false,
  title: null,
  cwd: `/tmp/${id}`,
  command: "claude",
  running: true,
  exitCode: null,
  agent: { agent: "claude", status: "needsYou" },
  ...over,
});

const terminals: Record<string, ProjectTerminals> = {
  a: {
    ids: ["t1", "t2"],
    names: { t1: "Fixing the rail" },
    // t2 is split: t2 and t4 side by side.
    layouts: {
      t2: {
        kind: "split",
        direction: "vertical",
        share: 0.5,
        first: { kind: "pane", id: "t2" },
        second: { kind: "pane", id: "t4" },
      },
    },
  } as ProjectTerminals,
  b: { ids: ["t3"] } as ProjectTerminals,
};

const summaries = new Map([
  ["t1", summary("t1")],
  ["t2", summary("t2", { agent: { agent: "codex", status: "working" } })],
  ["t3", summary("t3", { agent: { agent: "grok", status: "needsYou" } })],
  ["t4", summary("t4", { agent: { agent: "gemini", status: "needsYou" } })],
]);

describe("the agents that need you (LC-291a 6.2)", () => {
  it("counts each pane whose agent waits, by project, for the rail", () => {
    const panes = needingPanes(terminals, summaries);
    expect(panes.map(({ pane }) => pane)).toEqual(["t1", "t4", "t3"]);
    expect(needsByProject(panes)).toEqual(
      new Map([
        ["a", 2],
        ["b", 1],
      ]),
    );
  });

  it("does not count a shell the host no longer holds", () => {
    const panes = needingPanes(terminals, summaries, new Set(["t3"]));
    expect(needsByProject(panes).get("b")).toBeUndefined();
  });

  it("says live.needs once, for each agent that starts to wait", () => {
    const panes = needingPanes(terminals, summaries);
    expect(newlyNeeding(new Set(["t1"]), panes, terminals, summaries)).toEqual([
      "t2 · claude: Gemini CLI needs your input",
      "t3 · claude: Grok needs your input",
    ]);
    expect(
      newlyNeeding(new Set(["t1", "t3", "t4"]), panes, terminals, summaries),
    ).toEqual([]);
    expect(newlyNeeding(new Set(), panes, terminals, summaries)[0]).toBe(
      "Fixing the rail: Claude Code needs your input",
    );
  });
});
