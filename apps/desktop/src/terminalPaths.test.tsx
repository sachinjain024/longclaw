// @vitest-environment jsdom
/**
 * File paths ⌘-clicked in a pane (LC-309v 11): what is read as a path, where
 * it is on screen, and when the disk is asked, through the real xterm. Tauri is
 * a stand-in, so nothing here opens a file.
 */
import { Terminal, type ILink } from "@xterm/xterm";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TerminalPane from "./TerminalPane";
import {
  filePathLinks,
  FRESH_MS,
  pathsIn,
  SETTLE_MS,
  type PaneFiles,
} from "./terminalPaths";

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

/** Each reading as `[text on screen, path, line, column]`. */
const read = (text: string) =>
  pathsIn(text).map(({ start, end, path, position }) => [
    text.slice(start, end),
    path,
    ...(position ? [position.line] : []),
    ...(position?.column ? [position.column] : []),
  ]);

describe("what is read as a path", () => {
  it.each([
    ["src/App.tsx:42", "src/App.tsx", 42],
    ["src/App.tsx:42:7", "src/App.tsx", 42, 7],
    ["src/App.tsx(42)", "src/App.tsx", 42],
    ["src/App.tsx(42,7)", "src/App.tsx", 42, 7],
    ["src/App.tsx:42-50", "src/App.tsx", 42],
    ["src/App.tsx", "src/App.tsx"],
    ["/etc/hosts", "/etc/hosts"],
    ["~/notes.md", "~/notes.md"],
    ["../a/", "../a/"],
    [".gitignore", ".gitignore"],
    ["package.json", "package.json"],
    ["Makefile:3", "Makefile", 3],
    ["app/(group)/[id]/page.tsx:9", "app/(group)/[id]/page.tsx", 9],
    ["日本/ファイル.ts:3", "日本/ファイル.ts", 3],
    ["two\\ words/a.ts:3", "two words/a.ts", 3],
  ])("%s", (text, ...reading) => {
    expect(read(text)).toEqual([[text, ...reading]]);
    // And with what a sentence, a compiler or a frame puts around it.
    for (const [before, after] of [
      ["see ", ", then"],
      ["(", ")."],
      ["[", "]"],
      ['"', '"'],
      ["`", "`"],
      ["it's '", "'!"],
      ["│", "│"],
      ["--> ", ": error"],
    ])
      expect(read(before + text + after), before).toContainEqual([
        text,
        ...reading,
      ]);
  });

  it("leaves words, numbers and web addresses alone", () => {
    expect(
      read(
        "and then - 12:30 / .. ... https://a.io/b.ts:3 file:///etc/hosts (http://a/b)",
      ),
    ).toEqual([]);
    expect(read(`a/${"b".repeat(1024)}`)).toEqual([]);
  });

  it("is quick with text made to be slow", () => {
    for (const text of [
      "(",
      "[a",
      ")",
      ".,",
      "'",
      `"'\``,
      "a:1",
      "\\",
      "a/(",
    ]) {
      const started = performance.now();
      pathsIn(text.repeat(5000 / text.length));
      expect(performance.now() - started, text).toBeLessThan(250);
    }
  });

  it("reads a name with spaces only in quotes, and its line after them", () => {
    expect(read(`open "my files/a b.ts":42`)[0]).toEqual([
      `my files/a b.ts":42`,
      "my files/a b.ts",
      42,
    ]);
    expect(read(`"src/a.ts":42:7`)).toEqual([
      [`src/a.ts":42:7`, "src/a.ts", 42, 7],
    ]);
    // An apostrophe is no quote: the path after it is still read.
    expect(read("don't open src/a.ts, it's old")).toContainEqual([
      "src/a.ts",
      "src/a.ts",
    ]);
  });

  it("tries git's names without their side, and grep's without its match", () => {
    expect(read("+++ b/src/a.ts")).toEqual([
      ["b/src/a.ts", "b/src/a.ts"],
      ["b/src/a.ts", "src/a.ts"],
    ]);
    expect(read("src/a.ts:import")).toEqual([
      ["src/a.ts:import", "src/a.ts:import"],
      ["src/a.ts", "src/a.ts"],
    ]);
    expect(read("src/a.ts:42:import")).toEqual([
      ["src/a.ts:42", "src/a.ts", 42],
    ]);
  });
});

describe("a pane's file links", () => {
  /** A terminal of `cols` with `text` on it, and files that exist. */
  async function pane(text: string, files: string[], cols = 80) {
    const term = new Terminal({ cols, rows: 24, allowProposedApi: true });
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = "11";
    await new Promise<void>((drawn) => term.write(text, drawn));
    const find = vi.fn(async (paths: string[]) =>
      paths.map((path) => files.includes(path)),
    );
    const open = vi.fn<PaneFiles["open"]>();
    const redraw = vi.fn();
    const links = filePathLinks(
      { buffer: () => term.buffer.active, redraw },
      { find, open },
    );
    /** What xterm is given for row `y`, from 1: at once, whatever it is. */
    const ask = (y = 1) => {
      const answer = vi.fn<(found: ILink[] | undefined) => void>();
      links.provideLinks(y, answer);
      expect(answer).toHaveBeenCalledTimes(1);
      return answer.mock.calls[0][0];
    };
    const write = (text: string) =>
      new Promise<void>((drawn) => term.write(text, drawn));
    /** What the pointer finds on row `y` once the disk has answered. */
    const hover = async (y = 1) => {
      const drawn = redraw.mock.calls.length;
      const [standIn] = ask(y)!;
      enter(standIn);
      await vi.waitFor(() =>
        expect(redraw.mock.calls.length).toBeGreaterThan(drawn),
      );
      return ask(y);
    };
    return { find, open, links, ask, hover, redraw, write };
  }
  const enter = (link: ILink) =>
    link.hover?.(new MouseEvent("mousemove"), link.text);
  const click = (link: ILink, init: MouseEventInit = { metaKey: true }) =>
    link.activate(new MouseEvent("mouseup", init), link.text);
  const settled = () => new Promise((done) => setTimeout(done, SETTLE_MS * 2));
  const where = (links: ILink[] | undefined) =>
    links?.map(({ text, range: { start, end } }) => [
      text,
      start.x,
      start.y,
      end.x,
      end.y,
    ]);

  it("links only what exists, and the longest reading of it", async () => {
    const { hover, find } = await pane("a.ts b.ts:3 'c d.ts' c b/e.ts", [
      "b.ts",
      "c d.ts",
      "d.ts",
      "e.ts",
    ]);
    const links = await hover();
    expect(where(links)?.sort()).toEqual([
      ["b.ts:3", 6, 1, 11, 1],
      ["b/e.ts", 24, 1, 29, 1],
      ["c d.ts", 14, 1, 19, 1],
    ]);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("opens on ⌘-click, at the line, and on no other click", async () => {
    const { hover, open } = await pane("src/a.ts:42:7", ["src/a.ts"]);
    const [link] = (await hover())!;
    click(link, {});
    click(link, { ctrlKey: true });
    expect(open).not.toHaveBeenCalled();
    click(link);
    expect(open.mock.calls).toEqual([["src/a.ts", { line: 42, column: 7 }]]);
  });

  it("follows a line over the rows it wraps on, from any of them", async () => {
    const text = `x ${"deep/".repeat(5)}a.ts:42 y`;
    const { hover, ask } = await pane(text, [`${"deep/".repeat(5)}a.ts`], 12);
    for (const row of [1, 2, 3])
      expect(where(row === 1 ? await hover(row) : ask(row))).toEqual([
        [`${"deep/".repeat(5)}a.ts:42`, 3, 1, 10, 3],
      ]);
  });

  it("counts cells, not characters, for wide names and early wraps", async () => {
    const wide = await pane("日本 🦉/本.ts:3 x", ["🦉/本.ts"]);
    expect(where(await wide.hover())).toEqual([["🦉/本.ts:3", 6, 1, 15, 1]]);
    // `本` does not fit in the ninth cell, and goes to the next row whole.
    const early = await pane("src/aaaa本.ts", ["src/aaaa本.ts"], 9);
    expect(where(await early.hover(2))).toEqual([
      ["src/aaaa本.ts", 1, 1, 5, 2],
    ]);
  });

  it("asks about a bounded number of paths in one line", async () => {
    const names = Array.from({ length: 300 }, (_, i) => `d/${i}`);
    const { hover, find } = await pane(names.join(" "), ["d/1"], 80);
    await hover(1);
    expect(find.mock.calls[0][0].length).toBeLessThanOrEqual(64);
    // Only those on the row asked for.
    expect(find.mock.calls[0][0]).not.toContain("d/299");
  });

  it("gives a stand-in that shows and does nothing until the disk answers", async () => {
    const { ask, find, open, redraw } = await pane(
      "x src/a.ts:42 'b c.ts'",
      [],
    );
    const standIns = ask()!;
    expect(where(standIns)).toEqual([
      ["src/a.ts:42", 3, 1, 13, 1],
      ["b c.ts", 16, 1, 21, 1],
    ]);
    for (const standIn of standIns) {
      expect(standIn.decorations).toEqual({
        underline: false,
        pointerCursor: false,
      });
      click(standIn);
    }
    enter(standIns[0]);
    await settled();
    // Nothing is there, so there is nothing to draw, or to stand in for.
    expect(find).toHaveBeenCalledTimes(1);
    expect(redraw).not.toHaveBeenCalled();
    expect(ask()).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it("asks once for a line redrawn under the pointer, until it is stale", async () => {
    const { hover, find, ask } = await pane("src/a.ts", ["src/a.ts"]);
    await hover();
    expect(where(ask())).toEqual([["src/a.ts", 1, 1, 8, 1]]);
    expect(find).toHaveBeenCalledTimes(1);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + FRESH_MS + 1);
    ask();
    await settled();
    expect(find).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  it("keeps a link while the disk is asked again, and drops it if it went", async () => {
    const { hover, find, ask, open, redraw } = await pane("src/a.ts src/b.ts", [
      "src/a.ts",
    ]);
    await hover();
    redraw.mockClear();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + FRESH_MS + 1);
    const [link, standIn] = ask()!;
    expect([link.text, standIn.text]).toEqual(["src/a.ts", "src/b.ts"]);
    expect(standIn.decorations?.underline).toBe(false);
    enter(link);
    click(link);
    expect(open).toHaveBeenCalledTimes(1);
    await settled();
    // The same answer changes nothing on screen.
    expect(redraw).not.toHaveBeenCalled();

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + FRESH_MS + 1);
    find.mockResolvedValue([false, false]);
    enter(ask()![0]);
    await settled();
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(ask()).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("does not draw again and again for text that is not a file", async () => {
    const { ask, hover, redraw } = await pane("src/a.ts src/b.ts", [
      "src/a.ts",
    ]);
    await hover();
    redraw.mockClear();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + FRESH_MS + 1);
    enter(ask()![1]);
    await settled();
    expect(redraw).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("stands in for the row the pointer is on alone", async () => {
    const { ask } = await pane("xxx src/a.ts:42 y", [], 8);
    expect([1, 2].map((row) => where(ask(row)))).toEqual([
      [["src/a.ts:42", 5, 1, 8, 1]],
      [["src/a.ts:42", 1, 2, 7, 2]],
    ]);
  });

  it("asks about a line that is redrawn faster than it settles", async () => {
    const { ask, find } = await pane("src/a.ts", ["src/a.ts"]);
    for (let i = 0; i < 12; i += 1) {
      ask();
      await new Promise((done) => setTimeout(done, SETTLE_MS / 5));
    }
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("asks for the line the pointer stops on, not for those it crosses", async () => {
    const { links, find, ask, hover } = await pane("d/1\r\nd/2\r\nd/3", [
      "d/3",
    ]);
    ask(1);
    ask(2);
    expect(where(await hover(3))).toEqual([["d/3", 1, 3, 3, 3]]);
    expect(find.mock.calls).toEqual([[["d/3"]]]);

    ask(1);
    links.dispose();
    await settled();
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("draws again only for the pointer that is waiting", async () => {
    const { ask, redraw } = await pane("src/a.ts", ["src/a.ts"]);
    const [standIn] = ask()!;
    enter(standIn);
    standIn.leave?.(new MouseEvent("mousemove"), standIn.text);
    await settled();
    expect(redraw).not.toHaveBeenCalled();
    // Back on it, with the answer in; and later, when that is stale.
    enter(standIn);
    expect(redraw).toHaveBeenCalledTimes(1);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + FRESH_MS + 1);
    enter(standIn);
    expect(redraw).toHaveBeenCalledTimes(2);
    expect(where(ask())).toEqual([["src/a.ts", 1, 1, 8, 1]]);
    vi.restoreAllMocks();
  });

  it.each([
    ["other text", "$ harmless text"],
    ["another line of the file", "src/a.ts:43"],
    ["a longer name", "src/a.ts:42x/b.ts"],
    ["the same, further on", "  src/a.ts:42"],
  ])("does not open what the row no longer says: %s", async (_, now) => {
    const { ask, hover, open, redraw, write } = await pane("src/a.ts:42", [
      "src/a.ts",
    ]);
    const [link] = (await hover())!;
    await write(`\r\x1b[2K${now}`);
    // xterm kept the link, and the pointer comes back to it.
    redraw.mockClear();
    enter(link);
    expect(redraw).toHaveBeenCalledTimes(1);
    click(link);
    expect(open).not.toHaveBeenCalled();

    await write("\r\x1b[2Ksrc/a.ts:42");
    click(ask()![0]);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("answers for what the row says once the disk has answered", async () => {
    const { ask, find, write } = await pane("src/a.ts", ["src/a.ts"]);
    let answer: (found: boolean[]) => void = () => {};
    find.mockReturnValueOnce(new Promise((done) => (answer = done)));
    enter(ask()![0]);
    await vi.waitFor(() => expect(find).toHaveBeenCalled());
    await write("\r\x1b[2Kharmless text");
    answer([true]);
    await settled();
    expect(ask()).toBeUndefined();
  });

  it("leaves text as text when the host does not answer", async () => {
    const { ask, find } = await pane("src/a.ts", ["src/a.ts"]);
    find.mockRejectedValueOnce(new Error("gone"));
    enter(ask()![0]);
    await settled();
    expect(ask()).toBeUndefined();
  });
});

describe("a terminal's pane", () => {
  beforeEach(() => {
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
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load: async () => [] },
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    invoke.mockReset();
    Reflect.deleteProperty(document, "fonts");
  });

  it("asks Rust with its own id, and says why a file did not open", async () => {
    const register = vi.spyOn(Terminal.prototype, "registerLinkProvider");
    invoke.mockImplementation(async (command: string) => {
      if (command === "terminal_find_files") return [true];
      if (command === "terminal_open_file")
        throw { code: "not_found", message: "Gone.", recoverable: true };
      return 1;
    });
    const onError = vi.fn();
    render(
      <TerminalPane id="t7" name="Terminal 1" onError={onError} hostless />,
    );
    await act(async () => {
      await new Promise((done) => setTimeout(done));
    });
    const term = register.mock.contexts.at(-1) as Terminal;
    const provider = register.mock.calls.at(-1)![0];
    await new Promise<void>((drawn) => term.write("src/a.ts:42", drawn));
    const ask = () => {
      let links: ILink[] | undefined;
      provider.provideLinks(1, (found) => (links = found));
      return links![0];
    };
    const redraw = vi.spyOn(term, "refresh");
    ask().hover!(new MouseEvent("mousemove"), "src/a.ts:42");
    await vi.waitFor(() => expect(redraw).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledWith("terminal_find_files", {
      id: "t7",
      paths: ["src/a.ts"],
    });
    ask().activate(new MouseEvent("mouseup", { metaKey: true }), "src/a.ts:42");
    expect(invoke).toHaveBeenCalledWith("terminal_open_file", {
      id: "t7",
      path: "src/a.ts",
      position: { line: 42 },
    });
    await vi.waitFor(() =>
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Gone." }),
      ),
    );
  });
});
