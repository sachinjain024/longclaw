// @vitest-environment jsdom
/**
 * Where the keys go while a pane waits for its fonts (LC-309v 4), and what
 * Return, ⇧Return (LC-309v 5) and ⌥ (LC-309v 6) send. What xterm draws is
 * `npm run matrix`'s, in a real WebKit; this needs only its textarea.
 */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  rememberOptionAsAlt,
  resetDevicePreferences,
} from "./devicePreferences";
import {
  PARSING_LIMIT,
  type TerminalFrame,
  type TerminalSession,
} from "./terminal";
import { Terminal } from "@xterm/xterm";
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
  resetDevicePreferences();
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

it("gives a pane that let go nothing it held, and one that attaches again a whole snapshot (LC-309v 12)", async () => {
  const writes: { bytes: number; drawn: () => void }[] = [];
  const write = vi
    .spyOn(Terminal.prototype, "write")
    .mockImplementation((data, drawn) => {
      if (typeof data !== "string")
        writes.push({ bytes: data.length, drawn: drawn ?? (() => {}) });
    });
  let play: (frame: TerminalFrame) => void = () => {};
  const held: TerminalSession = {
    ...session,
    attach: (onFrame) => {
      play = onFrame;
      return () => {};
    },
  };
  const pane = (
    <TerminalView session={held} name="T" active onOpenLink={() => {}} />
  );
  const output = (length: number) =>
    play({
      event: "output",
      data: { bytes: new Uint8Array(length), at: Date.now() },
    });
  const first = render(pane);
  await loadFonts();
  output(PARSING_LIMIT);
  output(1);
  first.unmount();
  writes[0].drawn();
  expect(writes.map(({ bytes }) => bytes)).toEqual([PARSING_LIMIT]);

  render(pane);
  await loadFonts();
  const bytes = Array.from({ length: PARSING_LIMIT + 1 }, () => 32);
  play({ event: "snapshot", data: { cols: 80, rows: 24, bytes } });
  output(2);
  writes[1].drawn();
  expect(writes.slice(1).map(({ bytes }) => bytes)).toEqual([bytes.length, 2]);
  write.mockRestore();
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
  const textarea = document.querySelector<HTMLTextAreaElement>(
    ".xterm-helper-textarea",
  )!;
  const press = (init: KeyboardEventInit) => {
    const key = { key: "Enter", keyCode: 13, ...init };
    // A browser sends no keypress after a keydown that was prevented. ⇧Return
    // gets one anyway: it must not send a second sequence either.
    if (fireEvent.keyDown(textarea, key) || key.shiftKey) {
      fireEvent.keyPress(textarea, { ...key, charCode: 13 });
    }
    fireEvent.keyUp(textarea, key);
  };
  return { sent, press, textarea, play: (frame: TerminalFrame) => play(frame) };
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

// xterm does not think jsdom is a Mac, and sends ⌥B as Alt+B itself. A dead ⌥`
// it leaves alone, so what is sent for it is the pane's own.
const deadBackquote = {
  key: "Dead",
  code: "Backquote",
  keyCode: 229,
  altKey: true,
};

it("applies the setting at once to a pane already open", async () => {
  const { sent, textarea } = await typing();
  expect(fireEvent.keyDown(textarea, deadBackquote)).toBe(true);
  expect(sent).toEqual([]);
  rememberOptionAsAlt("on");
  // Prevented, so WebKit types nothing after it.
  expect(fireEvent.keyDown(textarea, deadBackquote)).toBe(false);
  fireEvent.keyUp(textarea, deadBackquote);
  expect(sent).toEqual(["\x1b`"]);
  rememberOptionAsAlt("off");
  expect(fireEvent.keyDown(textarea, deadBackquote)).toBe(true);
  expect(sent).toEqual(["\x1b`"]);
});

it("undoes the accent a dead key has begun", async () => {
  const { sent, textarea } = await typing();
  rememberOptionAsAlt("on");
  fireEvent.compositionStart(textarea);
  textarea.value = "´";
  const deadE = { key: "Dead", code: "KeyE", keyCode: 229, altKey: true };
  expect(fireEvent.keyDown(textarea, { ...deadE, isComposing: true })).toBe(
    false,
  );
  expect(textarea.value).toBe("");
  expect(sent).toEqual(["\x1be"]);
});

it.each(["on", "off"] as const)(
  "sends the arrows, Delete and Return with ⌥ as it always has, set %s",
  async (option) => {
    const { sent, textarea } = await typing();
    rememberOptionAsAlt(option);
    for (const [key, keyCode, shiftKey] of [
      ["ArrowLeft", 37, false],
      ["ArrowRight", 39, false],
      ["Backspace", 8, false],
      ["Enter", 13, false],
      ["Enter", 13, true],
    ] as const) {
      fireEvent.keyDown(textarea, {
        key,
        code: key,
        keyCode,
        shiftKey,
        altKey: true,
      });
    }
    expect(sent).toEqual([
      "\x1b[1;3D",
      "\x1b[1;3C",
      "\x1b\x7f",
      "\x1b\r",
      "\x1b\r",
    ]);
  },
);

it("leaves ⌥⌘ and an arrow, and ⌥⌘Q, to the app as Alt too", async () => {
  const { sent, textarea } = await typing();
  rememberOptionAsAlt("on");
  const chord = { altKey: true, metaKey: true };
  fireEvent.keyDown(textarea, {
    key: "ArrowLeft",
    code: "ArrowLeft",
    keyCode: 37,
    ...chord,
  });
  fireEvent.keyDown(textarea, {
    key: "œ",
    code: "KeyQ",
    keyCode: 81,
    ...chord,
  });
  expect(sent).toEqual([]);
});
