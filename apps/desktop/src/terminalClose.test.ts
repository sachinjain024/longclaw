import { describe, expect, it } from "vitest";
import type { TerminalSummary } from "./api";
import {
  closeNeedsWarning,
  QUIT_STOP_LISTED,
  quitStopLines,
  tabAfterClose,
} from "./terminalClose";

function summary(
  id: string,
  more: Partial<TerminalSummary> = {},
): TerminalSummary {
  return {
    id,
    exited: false,
    title: null,
    cwd: "/Users/me/longclaw",
    command: "zsh",
    running: false,
    exitCode: null,
    ...more,
  };
}

describe("⌘W's warning (LC-291a 3.6)", () => {
  it("closes an idle shell at once", () => {
    expect(closeNeedsWarning(summary("t1"))).toBe(false);
  });

  it("asks before stopping anything running, in front or behind", () => {
    expect(
      closeNeedsWarning(summary("t1", { running: true, command: "claude" })),
    ).toBe(true);
    // A background job leaves the shell in front, and still counts.
    expect(closeNeedsWarning(summary("t1", { running: true }))).toBe(true);
  });

  it("closes an exited terminal, or one the host no longer has, at once", () => {
    expect(
      closeNeedsWarning(summary("t1", { exited: true, running: true })),
    ).toBe(false);
    expect(closeNeedsWarning(undefined)).toBe(false);
  });
});

describe("the tab after a close", () => {
  it("is the terminal that took the closed one's place", () => {
    expect(tabAfterClose(["a", "b", "c"], "b", "b")).toBe("c");
  });

  it("is the one before, when the last one closed", () => {
    expect(tabAfterClose(["a", "b", "c"], "c", "c")).toBe("b");
  });

  it("is Board when none is left", () => {
    expect(tabAfterClose(["a"], "a", "a")).toBeUndefined();
  });

  it("stays put when the closed terminal was not open", () => {
    expect(tabAfterClose(["a", "b"], "b", "a")).toBe("a");
    expect(tabAfterClose(["a", "b"], "b", undefined)).toBeUndefined();
  });
});

describe("the Quit and Stop list", () => {
  it("names the running terminals, and counts past the first few", () => {
    const list = [
      summary("t1", { running: true, command: "claude" }),
      summary("t2"),
      summary("t3", { running: true, exited: true }),
      ...Array.from({ length: QUIT_STOP_LISTED + 2 }, (_, index) =>
        summary(`r${index}`, { running: true, command: "npm run dev" }),
      ),
    ];
    const { shown, more } = quitStopLines(list, (one) => `name ${one.id}`);
    expect(shown.map((line) => line.id)).toEqual(["t1", "r0", "r1", "r2"]);
    expect(shown[0]).toEqual({
      id: "t1",
      name: "name t1",
      command: "claude",
    });
    expect(more).toBe(3);
  });

  it("does not say a command the name already ends with", () => {
    const running = summary("t1", { running: true, command: "npm run dev" });
    expect(
      quitStopLines([running], () => "longclaw · npm run dev").shown[0].command,
    ).toBeNull();
    expect(quitStopLines([running], () => "dev server").shown[0].command).toBe(
      "npm run dev",
    );
  });

  it("is empty when nothing runs", () => {
    expect(quitStopLines([summary("t1")], () => "x")).toEqual({
      shown: [],
      more: 0,
    });
  });
});
