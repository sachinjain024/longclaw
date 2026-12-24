// @vitest-environment jsdom
/**
 * Where the keys go while a pane waits for its fonts (LC-309v 4). What xterm
 * draws is `npm run matrix`'s, in a real WebKit; this needs only its textarea.
 */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TerminalSession } from "./terminal";
import { TerminalView } from "./TerminalView";

vi.mock("@xterm/addon-webgl", () => ({
  WebglAddon: class {
    constructor() {
      throw new Error("no WebGL in jsdom");
    }
  },
}));

const session: TerminalSession = {
  attach: () => () => {},
  input: () => {},
  resize: () => {},
  clear: () => {},
};

/** Lets the fonts the panes are waiting for in. */
let loadFonts: () => Promise<void>;

beforeEach(() => {
  const waiting: (() => void)[] = [];
  loadFonts = () =>
    act(async () => {
      waiting.forEach((done) => done());
    });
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
    value: {
      load: () =>
        new Promise<FontFace[]>((done) => waiting.push(() => done([]))),
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "fonts");
});

const view = (active: boolean) => (
  <TerminalView
    session={session}
    name="Terminal 1"
    active={active}
    onOpenLink={() => {}}
  />
);
const shellHasFocus = () =>
  document.activeElement?.classList.contains("xterm-helper-textarea") ?? false;

it("takes focus as it opens when it became the active pane while waiting", async () => {
  const { rerender } = render(view(false));
  rerender(view(true));
  expect(shellHasFocus()).toBe(false);
  await loadFonts();
  expect(shellHasFocus()).toBe(true);
});

it("leaves focus alone when it stopped being the active pane while waiting", async () => {
  const { rerender } = render(view(true));
  rerender(view(false));
  await loadFonts();
  expect(document.querySelector(".xterm-helper-textarea")).not.toBeNull();
  expect(shellHasFocus()).toBe(false);
});
