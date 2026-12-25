// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  altSequence,
  appKeepsTerminalKey,
  fenceTerminalKeys,
  insideTerminal,
  isCloseChord,
  isFindChord,
  isNewLineKey,
  isQuitAndStopChord,
  isRestartKey,
  lineEditSequence,
  NEW_LINE,
  paneChord,
  splitChord,
  xtermSkipsKey,
  type KeyPress,
} from "./terminalKeys";

function key(
  name: string,
  modifiers: Partial<Omit<KeyPress, "key">> = {},
): KeyPress {
  return {
    key: name,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...modifiers,
  };
}

const cmd = (name: string, more: Partial<KeyPress> = {}) =>
  key(name, { metaKey: true, ...more });

describe("the keys a terminal pane leaves to the app (LC-291a 3.5)", () => {
  it("keeps the fixed list", () => {
    const kept = [
      ...["k", "t", "w", "d", "q", "c", "v", "a", "f", "l"].map((k) => cmd(k)),
      cmd("D", { shiftKey: true }),
      ...["1", "5", "9"].map((k) => cmd(k)),
      cmd("}", { shiftKey: true, code: "BracketRight" }),
      cmd("{", { shiftKey: true, code: "BracketLeft" }),
      key("Tab", { ctrlKey: true }),
      key("Tab", { ctrlKey: true, shiftKey: true }),
      cmd("œ", { altKey: true, code: "KeyQ" }),
      cmd("=", {}),
      cmd("+", { shiftKey: true }),
      cmd("-"),
      cmd("0"),
      ...["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].map((k) =>
        cmd(k, { altKey: true }),
      ),
    ];
    for (const press of kept) {
      expect(appKeepsTerminalKey(press), JSON.stringify(press)).toBe(true);
    }
  });

  it("gives every ⌃+letter to the shell: Ctrl is not ⌘ there", () => {
    for (const letter of "abcdefghijklmnopqrstuvwxyz") {
      expect(appKeepsTerminalKey(key(letter, { ctrlKey: true }))).toBe(false);
    }
    for (const other of ["1", "9", "-", "=", "0", "[", "]"]) {
      expect(appKeepsTerminalKey(key(other, { ctrlKey: true }))).toBe(false);
    }
  });

  it("gives Esc, ⌥+key and plain keys to the shell", () => {
    expect(appKeepsTerminalKey(key("Escape"))).toBe(false);
    expect(appKeepsTerminalKey(key("é", { altKey: true, code: "KeyE" }))).toBe(
      false,
    );
    expect(appKeepsTerminalKey(key("ArrowUp", { altKey: true }))).toBe(false);
    expect(appKeepsTerminalKey(key("c"))).toBe(false);
    expect(appKeepsTerminalKey(key("Tab"))).toBe(false);
  });

  it("gives the shell the app's other chords", () => {
    for (const press of [
      cmd(","),
      cmd("z"),
      cmd("Enter"),
      cmd("p"),
      cmd("F", { shiftKey: true }),
      cmd("k", { ctrlKey: true }),
      cmd("ArrowUp"),
      cmd("x", { altKey: true, code: "KeyX" }),
    ]) {
      expect(appKeepsTerminalKey(press), JSON.stringify(press)).toBe(false);
    }
  });
});

describe("what xterm leaves alone", () => {
  it("leaves a kept chord to the app, so ⌥⌘← is not also an arrow", () => {
    expect(xtermSkipsKey(cmd("ArrowLeft", { altKey: true }))).toBe(true);
    expect(xtermSkipsKey(cmd("k"))).toBe(true);
    expect(xtermSkipsKey(key("Tab", { ctrlKey: true }))).toBe(true);
  });

  it("keeps Select All, Copy and Paste, which xterm answers itself", () => {
    for (const k of ["a", "c", "v"]) expect(xtermSkipsKey(cmd(k))).toBe(false);
  });

  it("handles everything that is the shell's", () => {
    expect(xtermSkipsKey(key("c", { ctrlKey: true }))).toBe(false);
    expect(xtermSkipsKey(key("Escape"))).toBe(false);
  });
});

describe("⌘F in a terminal", () => {
  it("is ⌘F alone", () => {
    expect(isFindChord(cmd("f"))).toBe(true);
    expect(isFindChord(key("f", { ctrlKey: true }))).toBe(false);
    expect(isFindChord(cmd("F", { shiftKey: true }))).toBe(false);
  });
});

describe("the pane's fence", () => {
  let cleanup: (() => void)[] = [];
  afterEach(() => {
    for (const undo of cleanup) undo();
    cleanup = [];
    document.body.innerHTML = "";
  });

  function pane() {
    const view = document.createElement("div");
    view.className = "terminal-view";
    const textarea = document.createElement("textarea");
    view.append(textarea);
    document.body.append(view);
    cleanup.push(fenceTerminalKeys(view));
    const heard = vi.fn();
    document.addEventListener("keydown", heard);
    cleanup.push(() => document.removeEventListener("keydown", heard));
    const press = (init: KeyboardEventInit) =>
      textarea.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, ...init }),
      );
    return { textarea, heard, press };
  }

  it("stops the shell's keys before the app hears them", () => {
    const { heard, press } = pane();
    press({ key: "k", ctrlKey: true });
    press({ key: "Escape" });
    press({ key: ",", metaKey: true });
    press({ key: "1", ctrlKey: true });
    expect(heard).not.toHaveBeenCalled();
  });

  it("lets the kept chords through", () => {
    const { heard, press } = pane();
    press({ key: "k", metaKey: true });
    press({ key: "Tab", ctrlKey: true });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("says what is inside a terminal", () => {
    const { textarea } = pane();
    expect(insideTerminal(textarea)).toBe(true);
    expect(insideTerminal(document.body)).toBe(false);
    expect(insideTerminal(null)).toBe(false);
  });
});

describe("the close and quit chords (LC-291a 3.6)", () => {
  it("reads ⌘W, and only ⌘W, as close", () => {
    expect(isCloseChord(cmd("w"))).toBe(true);
    expect(isCloseChord(cmd("W"))).toBe(true);
    expect(isCloseChord(key("w", { ctrlKey: true }))).toBe(false);
    expect(isCloseChord(cmd("w", { shiftKey: true }))).toBe(false);
    expect(isCloseChord(cmd("w", { altKey: true }))).toBe(false);
  });

  it("reads ⌥⌘Q by its key, whatever ⌥ makes of it", () => {
    expect(isQuitAndStopChord(cmd("œ", { altKey: true, code: "KeyQ" }))).toBe(
      true,
    );
    expect(isQuitAndStopChord(cmd("q"))).toBe(false);
    expect(
      isQuitAndStopChord(
        cmd("œ", { altKey: true, shiftKey: true, code: "KeyQ" }),
      ),
    ).toBe(false);
  });
});

describe("the split chords (LC-291a 5.1)", () => {
  it("reads ⌘D as side by side and ⇧⌘D as stacked, and nothing else", () => {
    expect(splitChord(cmd("d"))).toBe("vertical");
    expect(splitChord(cmd("D", { shiftKey: true }))).toBe("horizontal");
    expect(splitChord(key("d", { ctrlKey: true }))).toBeUndefined();
    expect(splitChord(cmd("d", { altKey: true }))).toBeUndefined();
    expect(splitChord(cmd("e"))).toBeUndefined();
    // Both leave the pane for the app, and the shell never sees them.
    expect(xtermSkipsKey(cmd("d"))).toBe(true);
    expect(xtermSkipsKey(cmd("D", { shiftKey: true }))).toBe(true);
  });

  it("reads ⌥⌘ + an arrow as the pane on that side", () => {
    expect(paneChord(cmd("ArrowLeft", { altKey: true }))).toBe("left");
    expect(paneChord(cmd("ArrowDown", { altKey: true }))).toBe("down");
    expect(paneChord(cmd("ArrowLeft"))).toBeUndefined();
    expect(paneChord(key("ArrowLeft", { altKey: true }))).toBeUndefined();
    expect(xtermSkipsKey(cmd("ArrowUp", { altKey: true }))).toBe(true);
  });
});

describe("Return and ⇧Return (LC-309v 5)", () => {
  const enter = (more: Partial<KeyPress> = {}) => key("Enter", more);

  it("adds a line on ⇧Return, with the bytes of ⌥Return", () => {
    expect(isNewLineKey(enter({ shiftKey: true }))).toBe(true);
    expect(isNewLineKey(enter({ shiftKey: true, code: "NumpadEnter" }))).toBe(
      true,
    );
    expect(NEW_LINE).toBe("\x1b\r");
  });

  it("leaves plain Return, and ⇧Return with ⌘, ⌃ or ⌥, to xterm", () => {
    expect(isNewLineKey(enter())).toBe(false);
    for (const held of ["metaKey", "ctrlKey", "altKey"] as const) {
      const press = enter({ shiftKey: true, [held]: true });
      expect(isNewLineKey(press), held).toBe(false);
    }
    expect(isNewLineKey(key("a", { shiftKey: true }))).toBe(false);
  });

  it("restarts an ended shell on Return alone", () => {
    expect(isRestartKey(enter())).toBe(true);
    expect(isRestartKey(enter({ code: "NumpadEnter" }))).toBe(true);
    for (const held of ["shiftKey", "metaKey", "ctrlKey", "altKey"] as const) {
      expect(isRestartKey(enter({ [held]: true })), held).toBe(false);
    }
  });

  it("does neither while an input method is composing", () => {
    for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
      expect(isRestartKey(enter(composing))).toBe(false);
      expect(isNewLineKey(enter({ shiftKey: true, ...composing }))).toBe(false);
    }
  });
});

describe("⌘←, ⌘→ and ⌘Delete (LC-309v 10)", () => {
  const prompt = { fullScreen: false, applicationCursorKeys: false };

  it("moves and deletes at a prompt with the control characters", () => {
    expect(lineEditSequence(cmd("ArrowLeft"), prompt)).toBe("\x01");
    expect(lineEditSequence(cmd("ArrowRight"), prompt)).toBe("\x05");
    expect(lineEditSequence(cmd("Backspace"), prompt)).toBe("\x15");
  });

  it("sends Home and End to a full-screen program: ⌃A edits a file in vim", () => {
    const vim = { fullScreen: true, applicationCursorKeys: false };
    expect(lineEditSequence(cmd("ArrowLeft"), vim)).toBe("\x1b[H");
    expect(lineEditSequence(cmd("ArrowRight"), vim)).toBe("\x1b[F");
    expect(lineEditSequence(cmd("Backspace"), vim)).toBe("\x15");
  });

  it("sends the application Home and End to a program that asked for them", () => {
    for (const fullScreen of [true, false]) {
      const asked = { fullScreen, applicationCursorKeys: true };
      expect(lineEditSequence(cmd("ArrowLeft"), asked)).toBe("\x1bOH");
      expect(lineEditSequence(cmd("ArrowRight"), asked)).toBe("\x1bOF");
      expect(lineEditSequence(cmd("Backspace"), asked)).toBe("\x15");
    }
  });

  it("is ⌘ alone, so ⌥⌘ and an arrow stays the app's", () => {
    for (const name of ["ArrowLeft", "ArrowRight", "Backspace"]) {
      expect(lineEditSequence(key(name), prompt)).toBeUndefined();
      for (const held of ["altKey", "ctrlKey", "shiftKey"] as const) {
        const press = cmd(name, { [held]: true });
        expect(lineEditSequence(press, prompt), held).toBeUndefined();
      }
      // Neither is an app chord, so nothing above the pane hears it.
      expect(appKeepsTerminalKey(cmd(name))).toBe(false);
    }
    for (const name of ["ArrowUp", "ArrowDown", "Delete", "a"]) {
      expect(lineEditSequence(cmd(name), prompt)).toBeUndefined();
    }
  });

  it("leaves the key to an input method that is composing", () => {
    for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
      const press = cmd("ArrowLeft", composing);
      expect(lineEditSequence(press, prompt)).toBeUndefined();
    }
  });
});

describe("what ⌥ and a key send as Alt (LC-309v 6)", () => {
  const alt = (name: string, code: string, more: Partial<KeyPress> = {}) =>
    altSequence(key(name, { altKey: true, code, ...more }));

  it("sends the letter on the key, not the character macOS composed", () => {
    expect(alt("∫", "KeyB", { keyCode: 66 })).toBe("\x1bb");
    expect(alt("ƒ", "KeyF", { keyCode: 70 })).toBe("\x1bf");
    expect(alt("∂", "KeyD", { keyCode: 68 })).toBe("\x1bd");
    expect(alt("ı", "KeyB", { keyCode: 66, shiftKey: true })).toBe("\x1bB");
  });

  it("sends a dead key's letter", () => {
    for (const [letter, name] of [
      ["e", "Dead"],
      ["n", "Dead"],
      ["u", "¨"],
      ["i", "ˆ"],
    ]) {
      const code = `Key${letter.toUpperCase()}`;
      expect(alt(name, code, { keyCode: 229 })).toBe(`\x1b${letter}`);
      expect(alt(name, code, { keyCode: 229, shiftKey: true })).toBe(
        `\x1b${letter.toUpperCase()}`,
      );
    }
    expect(alt("Dead", "Backquote", { keyCode: 229 })).toBe("\x1b`");
  });

  it("sends digits and punctuation from the key and ⇧", () => {
    for (const [name, code, plain, shifted] of [
      ["¡", "Digit1", "1", "!"],
      ["º", "Digit0", "0", ")"],
      ["≥", "Period", ".", ">"],
      ["≤", "Comma", ",", "<"],
      ["–", "Minus", "-", "_"],
      ["÷", "Slash", "/", "?"],
      ["“", "BracketLeft", "[", "{"],
      ["«", "Backslash", "\\", "|"],
      ["æ", "Quote", "'", '"'],
    ]) {
      expect(alt(name, code)).toBe(`\x1b${plain}`);
      expect(alt(name, code, { shiftKey: true })).toBe(`\x1b${shifted}`);
    }
    expect(alt("\u00a0", "Space", { keyCode: 32 })).toBe("\x1b ");
    expect(alt("5", "Numpad5", { keyCode: 101 })).toBe("\x1b5");
  });

  it("takes a letter the layout has moved from the layout", () => {
    // Dvorak's B is on a US keyboard's N.
    expect(alt("∫", "KeyN", { keyCode: 66 })).toBe("\x1bb");
    // German types [ with ⌥5, and WebKit gives it [ 's key code.
    expect(alt("[", "Digit5", { keyCode: 219 })).toBe("\x1b5");
  });

  it("sends a control character with ⌃", () => {
    expect(alt("∫", "KeyB", { keyCode: 66, ctrlKey: true })).toBe("\x1b\x02");
    expect(alt("\u00a0", "Space", { ctrlKey: true })).toBe("\x1b\x00");
    for (const [code, shiftKey, control] of [
      ["Digit2", true, "\x00"],
      ["BracketLeft", false, "\x1b"],
      ["Backslash", false, "\x1c"],
      ["BracketRight", false, "\x1d"],
      ["Digit6", true, "\x1e"],
      ["Minus", true, "\x1f"],
    ] as const) {
      expect(alt("Dead", code, { shiftKey, ctrlKey: true }), code).toBe(
        `\x1b${control}`,
      );
    }
    // These have none, and send what they type.
    expect(alt("≥", "Period", { ctrlKey: true })).toBe("\x1b.");
    expect(alt("¡", "Digit1", { ctrlKey: true })).toBe("\x1b1");
  });

  it("leaves xterm the keys that type nothing", () => {
    for (const [name, code] of [
      ["ArrowLeft", "ArrowLeft"],
      ["Backspace", "Backspace"],
      ["Enter", "Enter"],
      ["Tab", "Tab"],
      ["F7", "F7"],
      ["Alt", "AltLeft"],
    ]) {
      expect(alt(name, code)).toBeUndefined();
    }
  });
});
