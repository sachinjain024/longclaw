// @vitest-environment jsdom
/**
 * Where the keys go while a pane waits for its fonts (LC-309v 4), and what
 * Return and ⇧Return send (LC-309v 5). What xterm draws is `npm run matrix`'s,
 * in a real WebKit; this needs only its textarea.
 */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TerminalFrame, TerminalSession } from "./terminal";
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

/** Opens a pane whose input is recorded; `press` is one whole key press. */
async function typing(onRestart?: () => void) {
  const sent: string[] = [];
  let play: (frame: TerminalFrame) => void = () => {};
  render(
    <TerminalView
      session={{
        ...session,
        attach: (onFrame) => {
          play = onFrame;
          return () => {};
        },
        input: (bytes) => sent.push(new TextDecoder().decode(bytes)),
      }}
      name="Terminal 1"
      active
      onOpenLink={() => {}}
      onRestart={onRestart}
    />,
  );
  await loadFonts();
  const textarea = document.querySelector(".xterm-helper-textarea")!;
  const press = (init: KeyboardEventInit) => {
    const key = { key: "Enter", keyCode: 13, ...init };
    // A browser sends no keypress after a keydown that was prevented. ⇧Return
    // gets one anyway: it must not send a second sequence either.
    if (fireEvent.keyDown(textarea, key) || key.shiftKey) {
      fireEvent.keyPress(textarea, { ...key, charCode: 13 });
    }
    fireEvent.keyUp(textarea, key);
  };
  return { sent, press, play: (frame: TerminalFrame) => play(frame) };
}

it("sends one sequence for each Return: ⇧ adds a line, plain submits", async () => {
  const { sent, press } = await typing();
  press({ shiftKey: true });
  expect(sent).toEqual(["\x1b\r"]);
  press({});
  expect(sent).toEqual(["\x1b\r", "\r"]);
});

it("restarts an ended shell on Return and not on ⇧Return", async () => {
  const restart = vi.fn();
  const { sent, press, play } = await typing(restart);
  play({ event: "exit", data: { code: 0, signal: null } });
  press({ shiftKey: true });
  expect(restart).not.toHaveBeenCalled();
  press({});
  expect(restart).toHaveBeenCalledTimes(1);
  expect(sent).toEqual([]);
});
