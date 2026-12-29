// @vitest-environment jsdom
import { Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import designTokens from "./tokens/design-tokens.json";
import {
  findClearing,
  frameFrom,
  framePlayer,
  FONT_WAIT_MS,
  linkActivator,
  openWithFonts,
  PARSING_LIMIT,
  TERMINAL_COLOURS,
  terminalTheme,
  type FrameTarget,
  type TerminalFrame,
} from "./terminal";

// Rust serializes the same frames in `terminal.rs`; these replay them.
const frames = (
  ipcContractJson as unknown as {
    terminalFrames: Record<
      "snapshot" | "output" | "cleared" | "exit" | "lost",
      TerminalFrame
    >;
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
    clear: () => calls.push("clear"),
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

  it("signals a drawn snapshot only after parsing and fitting it (4.3a)", () => {
    const { target, calls, draw } = recorder();
    const player = framePlayer(
      target,
      () => calls.push("fit"),
      () => calls.push("drawn"),
    );
    player.fit();
    player.play(frames.snapshot);
    expect(calls).not.toContain("drawn");
    draw();
    expect(calls.slice(-2)).toEqual(["fit", "drawn"]);
    player.fit();
    expect(calls.filter((call) => call === "drawn")).toHaveLength(1);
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
          clear: () => term.clear(),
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

  it("reads output's bytes off the channel, and any other frame as it is", () => {
    const { terminalOutputMessage } = ipcContractJson;
    const { buffer } = Uint8Array.from(terminalOutputMessage);
    const frame = frameFrom(buffer);
    if (frame.event !== "output" || frames.output.event !== "output")
      throw new Error("not output");
    expect([...frame.data.bytes]).toEqual(frames.output.data.bytes);
    expect(frame.data.at).toBe(frames.output.data.at);
    expect(frameFrom(frames.cleared)).toBe(frames.cleared);
    // Tauri's postMessage fallback answers bytes as an array of numbers.
    expect(frameFrom(terminalOutputMessage)).toEqual(frame);
  });

  it("says so when a frame is none it knows, and goes on", () => {
    const { target, written } = recorder();
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const player = framePlayer(target, () => {});
    const unknown = { event: "resized" } as unknown as TerminalFrame;
    expect(player.play(unknown)).toBe("open");
    expect(said).toHaveBeenCalledOnce();
    player.play(frames.output);
    expect(written).toHaveLength(1);
    said.mockRestore();
  });

  it("holds output xterm is too far behind for, and gives it in order", () => {
    const { target, calls, written, draw } = recorder();
    const player = framePlayer(target, () => {});
    const at = Date.now();
    const play = (bytes: Uint8Array) =>
      player.play({ event: "output", data: { bytes, at } });
    play(new Uint8Array(PARSING_LIMIT));
    play(Uint8Array.of(1));
    play(Uint8Array.of(2));
    player.play(frames.cleared);
    play(Uint8Array.of(3));
    expect(written).toHaveLength(1);
    draw();
    expect(written.slice(1)).toEqual([[1], [2], [], [3]]);
    expect(calls).not.toContain("clear");
    expect(player.live()).toBe(true);
    draw();
    expect(calls.at(-1)).toBe("clear");
    expect(player.live()).toBe(false);
  });

  it("clears only once the output before it is drawn (LC-291a 3.3)", () => {
    const { target, calls, draw } = recorder();
    const player = framePlayer(target, () => {});
    player.play(frames.output);
    expect(player.play(frames.cleared)).toBe("open");
    expect(calls).not.toContain("clear");
    draw();
    expect(calls.at(-1)).toBe("clear");
  });

  /** A real xterm behind a player, and what its rows read. */
  function realPane(rows: number) {
    const term = new Terminal({ cols: 20, rows, allowProposedApi: true });
    const player = framePlayer(
      {
        reset: () => term.reset(),
        resize: (cols, rows) => term.resize(cols, rows),
        write: (data, drawn) => term.write(data, drawn),
        clear: () => term.clear(),
      },
      () => {},
    );
    const output = (text: string) =>
      player.play({
        event: "output",
        data: { bytes: [...new TextEncoder().encode(text)], at: Date.now() },
      });
    const drawn = () => new Promise<void>((done) => term.write("", done));
    const row = (y: number) =>
      term.buffer.active.getLine(y)?.translateToString(true);
    return { term, player, output, drawn, row };
  }

  it("leaves a sequence a read cut in half to finish after a clear", async () => {
    const pane = realPane(3);
    pane.output("old\r\n$ \x1b[3");
    pane.player.play(frames.cleared);
    pane.output("1mRED");
    await pane.drawn();
    expect(pane.row(0)).toBe("$ RED");
    // Red: the 31 of `ESC [ 31 m`, not the text `1m`.
    expect(pane.term.buffer.active.getLine(0)?.getCell(2)?.getFgColor()).toBe(
      1,
    );
    pane.term.dispose();
  });

  it("keeps only the cursor's line, blanking the lines below it", async () => {
    const pane = realPane(4);
    pane.output("one\r\ntwo\r\nthree\x1b[A");
    pane.player.play(frames.cleared);
    await pane.drawn();
    expect([0, 1, 2, 3].map(pane.row)).toEqual(["two", "", "", ""]);
    pane.term.dispose();
  });

  it("ends the stream on exit and writes nothing", () => {
    const { target, calls } = recorder();
    expect(framePlayer(target, () => {}).play(frames.exit)).toBe("exited");
    expect(calls).toEqual([]);
  });

  it("ends the stream when the host goes first, keeping the screen (4.2)", () => {
    const { target, calls } = recorder();
    expect(framePlayer(target, () => {}).play(frames.lost)).toBe("lost");
    // Nothing is reset or written: the screen stays as it was.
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
    expect(theme.selectionForeground).toBe("<terminal-selection-foreground>");
  });

  it("names the palette the tokens declare, in xterm's order", () => {
    expect(TERMINAL_COLOURS).toEqual(
      Object.keys(designTokens.color["terminal-colours"]).filter(
        (name) => name !== "note" && !name.startsWith("$"),
      ),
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

describe("what ⌘F's search clears (LC-291a 3.5)", () => {
  function fakes() {
    const search = { clearDecorations: vi.fn() };
    const term = { clearSelection: vi.fn() };
    return {
      search,
      term,
      ...findClearing(
        () => search,
        () => term,
      ),
    };
  }

  it("keeps the selected match when the bar closes, so ⌘C can copy it", () => {
    const { search, term, clearFind } = fakes();
    clearFind();
    expect(search.clearDecorations).toHaveBeenCalledOnce();
    expect(term.clearSelection).not.toHaveBeenCalled();
  });

  it("drops the match when the query is emptied", () => {
    const { search, term, dropMatch } = fakes();
    dropMatch();
    expect(search.clearDecorations).toHaveBeenCalledOnce();
    expect(term.clearSelection).toHaveBeenCalledOnce();
  });

  it("does nothing before the pane has opened", () => {
    const { clearFind, dropMatch } = findClearing(
      () => null,
      () => null,
    );
    expect(() => {
      clearFind();
      dropMatch();
    }).not.toThrow();
  });
});

describe("opening a pane with its fonts (LC-309v 4)", () => {
  /** A font set whose loads are settled by hand. */
  function fontSet() {
    const loads: { text?: string; done(): void; fail(): void }[] = [];
    return {
      loads,
      load: (_font: string, text?: string) =>
        new Promise<FontFace[]>((resolve, reject) =>
          loads.push({
            text,
            done: () => resolve([]),
            fail: () => reject(new Error("no font")),
          }),
        ),
    };
  }
  const settled = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens once the text and the icon faces are in, and draws once", async () => {
    const fonts = fontSet();
    const pane = { open: vi.fn(), redraw: vi.fn() };
    openWithFonts(fonts, "14px mono", pane);
    // An icon has to be named: a face is loaded only for text in its range.
    expect(fonts.loads.map((load) => load.text)).toEqual([undefined, "\ue0a0"]);

    fonts.loads[0].done();
    await settled();
    expect(pane.open).not.toHaveBeenCalled();
    fonts.loads[1].done();
    await settled();
    expect(pane.open).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(FONT_WAIT_MS * 2);
    expect(pane.open).toHaveBeenCalledOnce();
    expect(pane.redraw).not.toHaveBeenCalled();
  });

  it("opens at once when a face fails to load", async () => {
    const fonts = fontSet();
    const pane = { open: vi.fn(), redraw: vi.fn() };
    openWithFonts(fonts, "14px mono", pane);
    fonts.loads[0].done();
    fonts.loads[1].fail();
    await settled();
    expect(pane.open).toHaveBeenCalledOnce();
  });

  it("opens without a face that is late, and redraws when it comes", async () => {
    const fonts = fontSet();
    const pane = { open: vi.fn(), redraw: vi.fn() };
    openWithFonts(fonts, "14px mono", pane);
    fonts.loads[0].done();
    await vi.advanceTimersByTimeAsync(FONT_WAIT_MS - 1);
    expect(pane.open).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(pane.open).toHaveBeenCalledOnce();
    expect(pane.redraw).not.toHaveBeenCalled();

    fonts.loads[1].done();
    await settled();
    expect(pane.open).toHaveBeenCalledOnce();
    expect(pane.redraw).toHaveBeenCalledOnce();
  });

  it("does nothing once the pane has gone", async () => {
    const fonts = fontSet();
    const pane = { open: vi.fn(), redraw: vi.fn() };
    openWithFonts(fonts, "14px mono", pane)();
    await vi.advanceTimersByTimeAsync(FONT_WAIT_MS);
    fonts.loads.forEach((load) => load.done());
    await settled();
    expect(pane.open).not.toHaveBeenCalled();
    expect(pane.redraw).not.toHaveBeenCalled();
  });
});
