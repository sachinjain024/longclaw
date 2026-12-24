import { Terminal } from "@xterm/xterm";
import { afterEach, describe, expect, it } from "vitest";
import { followCursor, type MotionQuery } from "./terminalCursor";

/** Over a real xterm, whose own handlers run beside these. */
function pane(reduced = false) {
  const listeners = new Set<() => void>();
  const motion = {
    matches: reduced,
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
  };
  const term = new Terminal({ allowProposedApi: true });
  const stop = followCursor(term, motion as unknown as MotionQuery);
  return {
    term,
    stop,
    listeners,
    cursor: () => [term.options.cursorStyle, term.options.cursorBlink],
    write: (data: string) =>
      new Promise<void>((done) => term.write(data, done)),
    reduce(matches: boolean) {
      motion.matches = matches;
      for (const listener of listeners) listener();
    },
  };
}

describe("the pane's cursor (LC-309v)", () => {
  let open: ReturnType<typeof pane> | undefined;
  const start = (reduced?: boolean) => (open = pane(reduced));
  afterEach(() => {
    open?.stop();
    open?.term.dispose();
  });

  it("is a blinking block until a program sets one", () => {
    expect(start().cursor()).toEqual(["block", true]);
  });

  it.each([
    [1, "block", true],
    [2, "block", false],
    [3, "underline", true],
    [4, "underline", false],
    [5, "bar", true],
    [6, "bar", false],
  ])("takes a program's request %i", async (request, style, blinks) => {
    const { write, cursor } = start();
    await write(`\x1b[${request} q`);
    expect(cursor()).toEqual([style, blinks]);
  });

  it.each(["\x1b[0 q", "\x1b[ q", "\x1bc", "\x1b[!p"])(
    "goes back to its own on %j",
    async (sequence) => {
      const { write, cursor } = start();
      await write("\x1b[6 q");
      await write(sequence);
      expect(cursor()).toEqual(["block", true]);
    },
  );

  it("ignores a request it does not know", async () => {
    const { write, cursor } = start();
    await write("\x1b[6 q\x1b[9 q");
    expect(cursor()).toEqual(["bar", false]);
  });

  it("keeps its own cursor blinking after a curses program", async () => {
    const { write, cursor } = start();
    // cvvis and cnorm in xterm-256color's terminfo, as vim sends them.
    await write("\x1b[?12;25h");
    await write("\x1b[?12l\x1b[?25h");
    expect(cursor()).toEqual(["block", true]);
  });

  it("follows the blinking mode for a program's own cursor", async () => {
    const { term, write, cursor } = start();
    await write("\x1b[5 q\x1b[?12;2004l");
    expect(cursor()).toEqual(["bar", false]);
    await write("\x1b[?12;2004h");
    expect(cursor()).toEqual(["bar", true]);
    // The modes beside it still reach xterm.
    expect(term.modes.bracketedPasteMode).toBe(true);
  });

  it("never blinks under Reduce Motion, whatever a program asks", async () => {
    const { write, cursor, reduce } = start(true);
    expect(cursor()).toEqual(["block", false]);
    await write("\x1b[5 q");
    expect(cursor()).toEqual(["bar", false]);
    await write("\x1b[?12h");
    expect(cursor()).toEqual(["bar", false]);
    // Turned off, the program's cursor blinks as it asked.
    reduce(false);
    expect(cursor()).toEqual(["bar", true]);
  });

  it("lets go of the setting when it stops", () => {
    const { stop, listeners } = start();
    stop();
    expect(listeners.size).toBe(0);
  });
});
