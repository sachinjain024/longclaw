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
    const links = filePathLinks(() => term.buffer.active, { find, open });
    const answers: (ILink[] | undefined)[] = [];
    /** What the pointer finds on row `y`, from 1. */
    const hover = async (y = 1) => {
      const given = answers.length;
      links.provideLinks(y, (found) => answers.push(found));
      await vi.waitFor(() => expect(answers.length).toBeGreaterThan(given));
      return answers.at(-1);
    };
    return { find, open, links, answers, hover };
  }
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
    link.activate(new MouseEvent("mouseup"), link.text);
    link.activate(new MouseEvent("mouseup", { ctrlKey: true }), link.text);
    expect(open).not.toHaveBeenCalled();
    link.activate(new MouseEvent("mouseup", { metaKey: true }), link.text);
    expect(open.mock.calls).toEqual([["src/a.ts", { line: 42, column: 7 }]]);
  });

  it("follows a line over the rows it wraps on, from any of them", async () => {
    const text = `x ${"deep/".repeat(5)}a.ts:42 y`;
    const { hover } = await pane(text, [`${"deep/".repeat(5)}a.ts`], 12);
    for (const row of [1, 2, 3])
      expect(where(await hover(row)), `row ${row}`).toEqual([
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

  it("asks once for a line redrawn under the pointer, until it is stale", async () => {
    const { hover, find, links } = await pane("src/a.ts", ["src/a.ts"]);
    await hover();
    // At once: a wait would take the underline off at every redraw.
    const again = vi.fn();
    links.provideLinks(1, again);
    expect(again).toHaveBeenCalledWith([
      expect.objectContaining({ text: "src/a.ts" }),
    ]);
    expect(find).toHaveBeenCalledTimes(1);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + FRESH_MS + 1);
    await hover();
    expect(find).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  it("asks for the line the pointer stops on, not for those it crosses", async () => {
    const { links, find, answers, hover } = await pane("d/1\r\nd/2\r\nd/3", [
      "d/3",
    ]);
    links.provideLinks(1, (found) => answers.push(found));
    links.provideLinks(2, (found) => answers.push(found));
    expect(where(await hover(3))).toEqual([["d/3", 1, 3, 3, 3]]);
    expect(find.mock.calls).toEqual([[["d/3"]]]);
    expect(answers.length).toBe(1);

    links.provideLinks(1, (found) => answers.push(found));
    links.dispose();
    await new Promise((done) => setTimeout(done, SETTLE_MS * 2));
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("leaves text as text when the host does not answer", async () => {
    const { hover, find } = await pane("src/a.ts", ["src/a.ts"]);
    find.mockRejectedValueOnce(new Error("gone"));
    expect(await hover()).toBeUndefined();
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
    const links = await new Promise<ILink[] | undefined>((answer) =>
      provider.provideLinks(1, answer),
    );
    expect(invoke).toHaveBeenCalledWith("terminal_find_files", {
      id: "t7",
      paths: ["src/a.ts"],
    });
    links![0].activate(
      new MouseEvent("mouseup", { metaKey: true }),
      "src/a.ts:42",
    );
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
