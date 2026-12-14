// @vitest-environment jsdom
import { Terminal } from "@xterm/xterm";
import { describe, expect, it, vi } from "vitest";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import designTokens from "./tokens/design-tokens.json";
import {
  framePlayer,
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
    write: (data, drawn) => {
      calls.push("write");
      written.push([...data]);
      pending.push(() => drawn?.());
    },
  };
  /** Finishes xterm's parse of every write so far, in order. */
  const draw = () => pending.splice(0).forEach((done) => done());
  const pending: (() => void)[] = [];
  return { target, calls, written, draw };
}

describe("a pane's output frames (LC-291a)", () => {
  it("repaints from a snapshot on a fresh terminal of its size", () => {
    const { target, calls, written } = recorder();
    const player = framePlayer(target, () => calls.push("fit"));
    expect(player.play(frames.snapshot)).toBe("open");
    expect(calls).toEqual(["reset", "resize 80x24", "write"]);
    expect(written).toEqual([[27, 91, 50, 74, 36, 32]]);
  });

  it("fits only once the snapshot is drawn, and holds every fit until then", () => {
    const { target, calls, draw } = recorder();
    const player = framePlayer(target, () => calls.push("fit"));
    player.play(frames.snapshot);
    player.fit();
    expect(calls).not.toContain("fit");
    draw();
    expect(calls.at(-1)).toBe("fit");
    player.fit();
    expect(calls.filter((call) => call === "fit")).toHaveLength(2);
  });

  it("draws a snapshot at the host's width before fitting a narrower pane", async () => {
    // The host's repaint of an alternate screen positions every row: drawn at
    // 100 columns, row 1 is 90 Xs and row 2 a lone Y. Fitted to 80 before the
    // parse, row 1's tail lands on row 2.
    const term = new Terminal({ cols: 100, rows: 5, allowProposedApi: true });
    const fitted = new Promise<void>((done) => {
      const player = framePlayer(
        {
          reset: () => term.reset(),
          resize: (cols, rows) => term.resize(cols, rows),
          write: (data, drawn) => term.write(data, drawn),
        },
        () => {
          term.resize(80, 5);
          done();
        },
      );
      const repaint = `\x1b[?1049h\x1b[1;1H${"X".repeat(90)}\x1b[2;1HY`;
      player.play({
        event: "snapshot",
        data: {
          cols: 100,
          rows: 5,
          bytes: [...new TextEncoder().encode(repaint)],
        },
      });
      player.fit();
    });
    await fitted;
    await new Promise<void>((done) => term.write("", done));
    const row = (y: number) =>
      term.buffer.active.getLine(y)?.translateToString(true);
    expect(row(1)).toBe("Y");
    term.dispose();
  });

  it("writes output bytes as they came, a split character included", () => {
    const { target, calls, written } = recorder();
    expect(framePlayer(target, () => {}).play(frames.output)).toBe("open");
    expect(calls).toEqual(["write"]);
    expect(written).toEqual([[111, 107, 195]]);
  });

  it("ends the stream on exit and writes nothing", () => {
    const { target, calls } = recorder();
    expect(framePlayer(target, () => {}).play(frames.exit)).toBe("exited");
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
