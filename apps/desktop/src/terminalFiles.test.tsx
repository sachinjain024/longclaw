// @vitest-environment jsdom
/**
 * Files dropped on a pane, images pasted in one, and what a drop does anywhere
 * else in the window (LC-309v 8). How a path is escaped, and that no shell runs
 * any of it, is tested in Rust against real shells.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { guardDrops } from "./dropGuard";
import { useMutationStore } from "./mutations";
import { paneMenuItems, type PaneActions } from "./PaneMenu";
import type { TerminalFrame } from "./terminal";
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

let unguard: () => void;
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
    value: { load: () => Promise.resolve([]) },
  });
  unguard = guardDrops();
});
afterEach(() => {
  unguard();
  cleanup();
  invoke.mockReset();
  useMutationStore.setState({ toast: undefined });
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "fonts");
});

const settle = () => act(async () => void (await Promise.resolve()));

/** A drag or a clipboard: what it carries, and its text. */
const carrying = (types: string[], text = "") => ({
  types,
  dropEffect: "move",
  getData: (type: string) => (type === "text/plain" ? text : ""),
});
const FILES = ["Files"];

async function openPane() {
  const sent: string[] = [];
  let play: (frame: TerminalFrame) => void = () => {};
  render(
    <TerminalView
      session={{
        attach: (onFrame) => {
          play = onFrame;
          return () => {};
        },
        input: (bytes) => sent.push(new TextDecoder().decode(bytes)),
        resize: () => {},
        clear: () => {},
      }}
      name="Terminal 1"
      onOpenLink={() => {}}
    />,
  );
  await settle();
  const textarea = document.querySelector<HTMLTextAreaElement>(
    ".xterm-helper-textarea",
  )!;
  const pane = document.querySelector<HTMLElement>(".terminal-pane")!;
  return { sent, textarea, pane, play: (frame: TerminalFrame) => play(frame) };
}
const end: TerminalFrame = { event: "exit", data: { code: 0, signal: null } };

it("types a dropped file's path at the cursor, once, without Return", async () => {
  invoke.mockResolvedValue("/a\\ b.png ");
  const { sent, pane, textarea } = await openPane();
  const over = carrying(FILES);
  expect(fireEvent.dragOver(pane, { dataTransfer: over })).toBe(false);
  expect(over.dropEffect).toBe("copy");
  // Prevented, so WebKit does not open the file instead.
  expect(fireEvent.drop(pane, { dataTransfer: carrying(FILES) })).toBe(false);
  await settle();
  expect(invoke.mock.calls).toEqual([["terminal_dropped_files"]]);
  expect(sent).toEqual(["/a\\ b.png "]);
  expect(document.activeElement).toBe(textarea);
});

it("brackets the paths for a program that asked for that", async () => {
  invoke.mockResolvedValue("/a ");
  const { sent, pane, play } = await openPane();
  play({
    event: "output",
    data: {
      bytes: Array.from(new TextEncoder().encode("\x1b[?2004h")),
      at: Date.now(),
    },
  });
  await vi.waitFor(async () => {
    sent.length = 0;
    fireEvent.drop(pane, { dataTransfer: carrying(FILES) });
    await settle();
    expect(sent).toEqual(["\x1b[200~/a \x1b[201~"]);
  });
});

it("says why when a drop has no path, and types nothing", async () => {
  invoke.mockRejectedValue({
    code: "not_found",
    message: "What you dropped is not a file.",
    recoverable: true,
  });
  const { sent, pane } = await openPane();
  fireEvent.drop(pane, { dataTransfer: carrying(FILES) });
  await settle();
  expect(sent).toEqual([]);
  expect(useMutationStore.getState().toast).toMatchObject({
    message: "What you dropped is not a file.",
    tone: "danger",
  });
});

it("takes nothing in an ended pane, and still does not let the file open", async () => {
  const { sent, pane, textarea, play } = await openPane();
  play(end);
  const over = carrying(FILES);
  expect(fireEvent.dragOver(pane, { dataTransfer: over })).toBe(false);
  expect(over.dropEffect).toBe("none");
  expect(fireEvent.drop(pane, { dataTransfer: carrying(FILES) })).toBe(false);
  fireEvent.paste(textarea, { clipboardData: carrying(FILES) });
  await settle();
  expect(invoke).not.toHaveBeenCalled();
  expect(sent).toEqual([]);
});

it("drops a path that comes back after the shell ended", async () => {
  let answer: (text: string) => void = () => {};
  invoke.mockReturnValue(new Promise((done) => (answer = done)));
  const { sent, pane, play } = await openPane();
  fireEvent.drop(pane, { dataTransfer: carrying(FILES) });
  play(end);
  answer("/a ");
  await settle();
  expect(sent).toEqual([]);
});

it("leaves a ticket or a terminal dragged over it alone", async () => {
  const { pane } = await openPane();
  const ticket = { dataTransfer: carrying(["text/plain"], "LC-1") };
  expect(fireEvent.dragOver(pane, ticket)).toBe(true);
  expect(fireEvent.drop(pane, ticket)).toBe(true);
  expect(invoke).not.toHaveBeenCalled();
});

it("pastes an image as its file's path, and text as text", async () => {
  invoke.mockResolvedValue("/cache/pasted-1.png ");
  const { sent, textarea } = await openPane();
  fireEvent.paste(textarea, { clipboardData: carrying(FILES) });
  await settle();
  expect(invoke.mock.calls).toEqual([["terminal_pasted_files"]]);
  expect(sent).toEqual(["/cache/pasted-1.png "]);

  // Cells copied from a spreadsheet: text, and a picture of it.
  fireEvent.paste(textarea, {
    clipboardData: carrying([...FILES, "text/plain"], "a\tb"),
  });
  fireEvent.paste(textarea, {
    clipboardData: carrying(["text/plain"], "ls\n"),
  });
  await settle();
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(sent.slice(1)).toEqual(["a\tb", "ls\r"]);
});

it("pastes text that would break out of a paste as harmless text", async () => {
  const { sent, textarea, play } = await openPane();
  play({
    event: "output",
    data: {
      bytes: Array.from(new TextEncoder().encode("\x1b[?2004h")),
      at: Date.now(),
    },
  });
  const breakout = "safe\x1b[201~\x03\x7f\u009b201~;\trm x\r\n";
  const sentAs = "\x1b[200~safe␛[201~␃␡\ufffd201~;\trm x\r\x1b[201~";
  await vi.waitFor(() => {
    sent.length = 0;
    fireEvent.paste(textarea, {
      clipboardData: carrying(["text/plain"], breakout),
    });
    expect(sent).toEqual([sentAs]);
  });
  // The menu's Paste has a route of its own.
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { readText: () => Promise.resolve(breakout) },
  });
  fireEvent.contextMenu(textarea);
  fireEvent.click(screen.getByRole("menuitem", { name: /^Paste/ }));
  await settle();
  Reflect.deleteProperty(navigator, "clipboard");
  expect(sent).toEqual([sentAs, sentAs]);
});

it("asks which it is when an image came with an address, and pastes the address if it is text", async () => {
  const address = "https://example.com/a.png";
  const { sent, textarea } = await openPane();
  const both = { clipboardData: carrying([...FILES, "text/plain"], address) };
  invoke.mockResolvedValueOnce("/cache/pasted-1.png ");
  fireEvent.paste(textarea, both);
  await settle();
  expect(sent).toEqual(["/cache/pasted-1.png "]);
  invoke.mockResolvedValueOnce(null);
  fireEvent.paste(textarea, both);
  await settle();
  expect(sent.slice(1)).toEqual([address]);
  // A link alone, and text with a link in it, go in as they are.
  for (const [types, text] of [
    [["text/plain"], address],
    [[...FILES, "text/plain"], `see ${address}`],
  ] as [string[], string][]) {
    fireEvent.paste(textarea, { clipboardData: carrying(types, text) });
  }
  expect(sent.slice(2)).toEqual([address, `see ${address}`]);
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("pastes the same from the menu as ⌘V does", async () => {
  const actions = { paste: vi.fn(), pasteFiles: vi.fn() };
  const paste = paneMenuItems(actions as unknown as PaneActions).find(
    (item) => item.id === "paste",
  );
  const readText = vi.fn();
  vi.stubGlobal("navigator", { clipboard: { readText } });
  const press = async (text: string) => {
    readText.mockResolvedValue(text);
    if (paste?.kind === "action") paste.run();
    await settle();
  };
  await press("ls");
  expect(actions.paste.mock.calls).toEqual([["ls"]]);
  expect(actions.pasteFiles).not.toHaveBeenCalled();
  // WebKit reads "" for an image, and for files copied in Finder.
  await press("");
  expect(actions.paste).toHaveBeenCalledTimes(1);
  // Its text may be a copied image's address, which only Rust can tell.
  await press("https://example.com/a.png");
  expect(actions.paste).toHaveBeenCalledTimes(1);
  expect(actions.pasteFiles.mock.calls).toEqual([
    [""],
    ["https://example.com/a.png"],
  ]);
});

it("refuses files and links dropped where nothing takes them", () => {
  const { container } = render(
    <>
      <p>board</p>
      <input type="checkbox" readOnly checked />
      <textarea />
      <div onDrop={(event) => event.preventDefault()}>attach</div>
    </>,
  );
  const [board, checkbox, field, attach] = Array.from(container.children);
  for (const target of [board, checkbox]) {
    for (const type of ["Files", "text/uri-list"]) {
      const drag = carrying([type]);
      expect(fireEvent.dragOver(target, { dataTransfer: drag })).toBe(false);
      expect(drag.dropEffect).toBe("none");
      expect(fireEvent.drop(target, { dataTransfer: drag })).toBe(false);
    }
  }
  // A ticket's drag is its surface's, a field's drop is WebKit's, and one
  // that something took keeps the effect it was given.
  const ticket = { dataTransfer: carrying(["text/plain"], "LC-1") };
  expect(fireEvent.dragOver(board, ticket)).toBe(true);
  expect(fireEvent.drop(field, { dataTransfer: carrying(FILES) })).toBe(true);
  const taken = carrying(FILES);
  fireEvent.drop(attach, { dataTransfer: taken });
  expect(taken.dropEffect).toBe("move");
});
