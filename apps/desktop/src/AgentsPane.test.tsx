// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { AgentsSection } from "./AgentsPane";

vi.mock("./api", () => ({
  readAgentHooks: vi.fn(),
  setAgentHook: vi.fn(),
  listenForAgentHooks: vi.fn(async () => () => {}),
}));

const row = (
  agent: api.AgentHookRow["agent"],
  file: string | null,
  more: Partial<api.AgentHookRow> = {},
): api.AgentHookRow => ({
  agent,
  hookable: agent !== "cursor",
  installed: true,
  on: agent !== "cursor",
  file,
  unreadable: false,
  ...more,
});

const ROWS: api.AgentHookRow[] = [
  row("claude", "~/.claude/settings.json", { unreadable: true }),
  row("codex", "~/.codex/hooks.json"),
  row("grok", "~/.grok/hooks/longclaw.json", { on: false }),
  row("gemini", "~/.gemini/settings.json", { installed: false }),
  row("antigravity", "~/.gemini/config/hooks.json"),
  row("cursor", null, { installed: false }),
];

afterEach(cleanup);
beforeEach(() => {
  vi.mocked(api.readAgentHooks).mockResolvedValue(ROWS);
});

/** The row of the agent named `name`. */
async function agentRow(name: string) {
  const heading = await screen.findByRole("heading", { name });
  return heading.closest(".agent-row") as HTMLElement;
}

describe("Settings → Agents (LC-291a 6.2, copy deck settings.agents.*)", () => {
  it("says where each hook is, and what is wrong with a file it left alone", async () => {
    render(<AgentsSection />);
    const claude = await agentRow("Claude Code");
    expect(claude.textContent).toContain(
      "LongClaw can't read ~/.claude/settings.json, so it has left it alone. Once the file is fixed, LongClaw adds its hook again.",
    );
    const codex = await agentRow("Codex");
    expect(codex.textContent).toContain("Its hook is in ~/.codex/hooks.json.");
    expect(codex.textContent).toContain(
      "Codex asks you to review LongClaw's hook the first time it starts after the hook is added.",
    );
    // Off: what it does, and nothing about its file.
    const grok = await agentRow("Grok");
    expect(grok.textContent).toBe(
      "GrokResume after a restart and show when it needs you.",
    );
    expect(
      within(grok).getByRole("switch", {
        name: "Resume Grok and show its status",
      }),
    ).toHaveProperty("ariaChecked", "false");
    const gemini = await agentRow("Gemini CLI");
    expect(gemini.textContent).toContain("Not installed.");
    expect(
      (within(gemini).getByRole("switch") as HTMLButtonElement).disabled,
    ).toBe(true);
    const antigravity = await agentRow("Antigravity");
    expect(antigravity.textContent).toContain(
      "Shows when it is working and when it is done. LongClaw can't resume it after a restart yet.",
    );
    // It cannot be resumed, so its switch does not say it is (10.7).
    expect(
      within(antigravity).getByRole("switch", {
        name: "Show Antigravity's status",
      }),
    ).toBeTruthy();
    const cursor = await agentRow("Cursor");
    expect(within(cursor).queryByRole("switch")).toBeNull();
    expect(cursor.textContent).toContain(
      "LongClaw can't add a hook to it yet. Its terminal shows that it is running.",
    );
    expect(
      screen.getByText(
        "Without the hook, an agent comes back as a plain shell after a restart, and its terminal only shows that it is running.",
      ),
    ).toBeTruthy();
  });

  it("turns a hook off with its switch, and shows what came back", async () => {
    vi.mocked(api.setAgentHook).mockResolvedValue(
      ROWS.map((one) => (one.agent === "codex" ? { ...one, on: false } : one)),
    );
    render(<AgentsSection />);
    const codex = await agentRow("Codex");
    const toggle = within(codex).getByRole("switch", {
      name: "Resume Codex and show its status",
    });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(toggle.tabIndex).toBe(0);
    fireEvent.click(toggle);
    expect(api.setAgentHook).toHaveBeenCalledWith("codex", false);
    await vi.waitFor(() =>
      expect(toggle.getAttribute("aria-checked")).toBe("false"),
    );
    expect(codex.textContent).not.toContain("review");
  });
});
