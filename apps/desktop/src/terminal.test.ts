// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import designTokens from "./tokens/design-tokens.json";
import {
  applyFrame,
  linkActivator,
  TERMINAL_COLOURS,
  terminalTheme,
  type FrameTarget,
  type TerminalFrame,
} from "./terminal";

// Rust serializes the same frames in `terminal.rs`; these replay them.
const frames = (
  ipcContractJson as unknown as {
    terminalFrames: Record<"snapshot" | "output" | "exit", TerminalFrame>;
  }
).terminalFrames;

/** A target that records what a frame did to it, in order. */
function recorder() {
  const calls: string[] = [];
  const written: number[][] = [];
  const target: FrameTarget = {
    reset: () => calls.push("reset"),
    resize: (cols, rows) => calls.push(`resize ${cols}x${rows}`),
    write: (data) => {
      calls.push("write");
      written.push([...data]);
    },
  };
  return { target, calls, written };
}

describe("a pane's output frames (LC-291a)", () => {
  it("repaints from a snapshot on a fresh terminal of its size", () => {
    const { target, calls, written } = recorder();
    expect(applyFrame(target, frames.snapshot)).toBe("open");
    expect(calls).toEqual(["reset", "resize 80x24", "write"]);
    expect(written).toEqual([[27, 91, 50, 74, 36, 32]]);
  });

  it("writes output bytes as they came, a split character included", () => {
    const { target, calls, written } = recorder();
    expect(applyFrame(target, frames.output)).toBe("open");
    expect(calls).toEqual(["write"]);
    expect(written).toEqual([[111, 107, 195]]);
  });

  it("ends the stream on exit and writes nothing", () => {
    const { target, calls } = recorder();
    expect(applyFrame(target, frames.exit)).toBe("exited");
    expect(calls).toEqual([]);
  });
});

describe("the terminal theme (LC-291a)", () => {
  const theme = terminalTheme((token) => `<${token}>`);

  it("paints its own fixed background and ink, the cursor included", () => {
    expect(theme.background).toBe("<terminal-background>");
    expect(theme.foreground).toBe("<terminal-foreground>");
    expect(theme.cursor).toBe("<terminal-foreground>");
    expect(theme.cursorAccent).toBe("<terminal-background>");
    expect(theme.selectionBackground).toBe("<terminal-selection>");
  });

  it("names the palette the tokens declare, in xterm's order", () => {
    expect(TERMINAL_COLOURS).toEqual(
      Object.keys(designTokens.color.terminal.colours),
    );
    expect(TERMINAL_COLOURS).toHaveLength(16);
  });

  it("takes all sixteen ANSI colours from their tokens", () => {
    expect(theme.black).toBe("<terminal-black>");
    expect(theme.red).toBe("<terminal-red>");
    expect(theme.white).toBe("<terminal-white>");
    expect(theme.brightBlack).toBe("<terminal-bright-black>");
    expect(theme.brightMagenta).toBe("<terminal-bright-magenta>");
    expect(theme.brightWhite).toBe("<terminal-bright-white>");
  });
});

describe("a link in a terminal (LC-291a)", () => {
  const click = (metaKey: boolean) => new MouseEvent("click", { metaKey });

  it("opens on ⌘-click", () => {
    const open = vi.fn();
    linkActivator(open)(click(true), "https://longclaw.io");
    expect(open).toHaveBeenCalledWith("https://longclaw.io");
  });

  it("does nothing on a plain click", () => {
    const open = vi.fn();
    linkActivator(open)(click(false), "https://longclaw.io");
    expect(open).not.toHaveBeenCalled();
  });
});
