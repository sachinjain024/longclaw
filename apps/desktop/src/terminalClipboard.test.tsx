// @vitest-environment jsdom
/**
 * What a program in a pane may copy (LC-309v 9), through the real xterm
 * parser. Tauri is a stand-in, so nothing here reaches a real clipboard.
 */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIVE_MS, type TerminalFrame } from "./terminal";
import {
  clipboardWriter,
  copiedText,
  GAP_MS,
  MAX_ENCODED,
} from "./terminalClipboard";
import { TerminalView } from "./TerminalView";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<object>()),
  invoke,
}));
vi.mock("@xterm/addon-webgl", () => ({
  WebglAddon: class {
    constructor() {
      throw new Error("no WebGL in jsdom");
    }
  },
}));

const base64 = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const osc = (text: string, where = "c", end = "\x07") =>
  `\x1b]52;${where};${base64(text)}${end}`;

describe("what counts as a copy", () => {
  it("takes UTF-8 text for the clipboard, whichever way it is named", () => {
    const text = "two\nlines, 日本 🐾\ufeff";
    for (const where of ["c", "", "s", "s0", "pc", "cp"]) {
      expect(copiedText(`${where};${base64(text)}`), where).toBe(text);
    }
  });

  it("leaves the selections a Mac does not have, and names it does not know", () => {
    for (const where of ["p", "q", "0", "p7", "x", "cx", "c c"]) {
      expect(copiedText(`${where};${base64("a")}`), where).toBeUndefined();
    }
  });

  it("ignores a read, a clear and anything but strict base64", () => {
    for (const encoded of [
      "?",
      "????",
      "",
      "YQ",
      "YQ=",
      "YQ===",
      "=YQ=",
      "YQ==YQ==",
      "YW\nJj",
      " YWJj",
      "YWJj;",
      "YW-_",
      "YWJ\u00e9",
    ]) {
      expect(copiedText(`c;${encoded}`), encoded).toBeUndefined();
    }
    expect(copiedText("c")).toBeUndefined();
    expect(copiedText("")).toBeUndefined();
  });

  it("ignores bytes that are not UTF-8", () => {
    expect(copiedText(`c;${btoa("caf\xe9")}`)).toBeUndefined();
    expect(copiedText(`c;${btoa("\xed\xa0\x80")}`)).toBeUndefined();
  });

  it("takes a copy up to the limit, and decodes none past it", () => {
    expect(copiedText(`c;${"YWFh".repeat(MAX_ENCODED / 4)}`)).toHaveLength(
      (MAX_ENCODED / 4) * 3,
    );
    const decode = vi.spyOn(globalThis, "atob");
    expect(
      copiedText(`c;${"YWFh".repeat(MAX_ENCODED / 4 + 1)}`),
    ).toBeUndefined();
    expect(decode).not.toHaveBeenCalled();
    decode.mockRestore();
  });

  it("ignores text that would break out of a paste", () => {
    expect(copiedText(`c;${base64("a\x1b[201~rm x\n")}`)).toBeUndefined();
  });
});

describe("writing the clipboard", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("writes a flood a few times a second, and always the last", async () => {
    const wrote: string[] = [];
    const write = clipboardWriter(async (text) => void wrote.push(text));
    for (let copy = 0; copy < 1000; copy += 1) write(`first ${copy}`);
    expect(wrote).toEqual(["first 0"]);
    await vi.advanceTimersByTimeAsync(GAP_MS);
    expect(wrote).toEqual(["first 0", "first 999"]);
    await vi.advanceTimersByTimeAsync(GAP_MS);
    write("later");
    expect(wrote).toEqual(["first 0", "first 999", "later"]);
  });

  it("goes on after a write that failed", async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error("no"));
    const copy = clipboardWriter(write);
    copy("a");
    copy("b");
    await vi.advanceTimersByTimeAsync(GAP_MS);
    expect(write.mock.calls).toEqual([["a"], ["b"]]);
  });
});

describe("a pane", () => {
  beforeEach(() => {
    invoke.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }));
    // The tokens: without a size, xterm scrolls for ever after a snapshot.
    const style = window.getComputedStyle.bind(window);
    vi.stubGlobal("getComputedStyle", (element: Element) =>
      Object.assign(style(element), {
        getPropertyValue: (name: string) =>
          name.startsWith("--lc-type-terminal") ? "1" : "",
      }),
    );
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load: async () => [] },
    });
  });
  afterEach(async () => {
    cleanup();
    // The gap after the last write, which the next test would wait out.
    await new Promise((done) => setTimeout(done, GAP_MS + 20));
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, "fonts");
  });

  const bytes = (text: string) => [...new TextEncoder().encode(text)];
  const output = (text: string, at = Date.now()): TerminalFrame => ({
    event: "output",
    data: { bytes: bytes(text), at },
  });
  const snapshot = (text: string): TerminalFrame => ({
    event: "snapshot",
    data: { cols: 80, rows: 24, bytes: bytes(text) },
  });

  /** A pane given its frames by hand, in a tab that may be hidden. */
  async function open(hidden = false) {
    let play: (frame: TerminalFrame) => void = () => {};
    const sent: string[] = [];
    const session = {
      attach: (onFrame: (frame: TerminalFrame) => void) => {
        play = onFrame;
        return () => {};
      },
      input: (data: Uint8Array) => sent.push(new TextDecoder().decode(data)),
      resize: () => {},
      clear: () => {},
    };
    const tab = (hidden: boolean) => (
      <div hidden={hidden}>
        <TerminalView
          session={session}
          name="Terminal 1"
          onOpenLink={() => {}}
        />
      </div>
    );
    const { rerender } = render(tab(hidden));
    await act(async () => {
      await new Promise((done) => setTimeout(done));
    });
    return {
      sent,
      hide: (hidden: boolean) => rerender(tab(hidden)),
      /** Plays the frames, and waits until xterm answers a query after them. */
      async play(...frames: TerminalFrame[]) {
        sent.length = 0;
        frames.forEach((frame) => play(frame));
        play(output("\x1b[5n"));
        await vi.waitFor(() => expect(sent.at(-1)).toBe("\x1b[0n"));
      },
    };
  }
  const copied = () =>
    invoke.mock.calls
      .filter(([command]) => command === "terminal_copy")
      .map(([, args]) => (args as { text: string }).text);

  it("copies once, with either ending, from a sequence cut anywhere", async () => {
    const { play } = await open();
    const [first, second] = [osc("one"), osc("två 日本", "", "\x1b\\")];
    await play(...[...first].map((byte) => output(byte)));
    expect(copied()).toEqual(["one"]);
    await new Promise((done) => setTimeout(done, GAP_MS + 20));
    await play(...[...second].map((byte) => output(byte)));
    expect(copied()).toEqual(["one", "två 日本"]);
  });

  it("never answers a read", async () => {
    const { play, sent } = await open();
    await play(
      output("\x1b]52;c;?\x07\x1b]52;;?\x1b\\\x1b]52;p;?\x07\x1b]52;c;\x07"),
    );
    // The query `play` ends with, alone.
    expect(sent).toEqual(["\x1b[0n"]);
    expect(copied()).toEqual([]);
  });

  it("does not claim to have a clipboard to read", async () => {
    const { play, sent } = await open();
    await play(output("\x1b[c"));
    // 52 among the attributes would say so.
    expect(sent[0]).toBe("\x1b[?1;2c");
  });

  it("draws what follows a copy that is too large or cut off", async () => {
    const { play } = await open();
    await play(
      output(`\x1b]52;c;${"YWFh".repeat(MAX_ENCODED / 4 + 1)}\x07`),
      output("\x1b]52;c;YWJj\x18"),
      output(osc("after")),
    );
    expect(copied()).toEqual(["after"]);
  });

  it("makes no copy again from a snapshot, and one after it", async () => {
    const { play } = await open();
    await play(
      snapshot(
        `$ ${osc("old")}\x1b]2;name\u009c\u009d52;c;${base64("older")}\x07`,
      ),
    );
    expect(copied()).toEqual([]);
    await play(snapshot(`$ ${osc("old")}`), output(osc("new")));
    expect(copied()).toEqual(["new"]);
  });

  it("makes no copy from output that waited", async () => {
    const { play } = await open();
    await play(output(osc("old"), Date.now() - LIVE_MS));
    expect(copied()).toEqual([]);
    await play(output(osc("recent"), Date.now() - LIVE_MS + 1000));
    expect(copied()).toEqual(["recent"]);
  });

  it("copies only while it is on screen", async () => {
    const { play, hide } = await open(true);
    await play(output(osc("unseen")));
    hide(false);
    await play(output("$ "));
    expect(copied()).toEqual([]);
    await play(output(osc("seen")));
    expect(copied()).toEqual(["seen"]);
  });
});
