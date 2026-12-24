/**
 * The pane's cursor (LC-309v): a blinking block until a program sets its own,
 * and never blinking under Reduce Motion.
 *
 * xterm keeps what a program asks for beside its options, and its WebGL
 * renderer reads blinking again only when an option changes, so a program's
 * steady cursor went on blinking. The requests are answered here instead and
 * reach xterm as options, which every renderer follows.
 */

import type { ITerminalOptions, Terminal } from "@xterm/xterm";

type CursorStyle = NonNullable<ITerminalOptions["cursorStyle"]>;

/** DECSCUSR's shapes: 1 and 2 are the block, then two each; odd ones blink. */
const SHAPES: CursorStyle[] = ["block", "underline", "bar"];

/** The part of `matchMedia`'s answer this reads. */
export type MotionQuery = Pick<
  MediaQueryList,
  "matches" | "addEventListener" | "removeEventListener"
>;

/** Drives `term`'s cursor until the returned function is called. */
export function followCursor(
  term: Pick<Terminal, "options" | "parser">,
  reduceMotion: MotionQuery,
): () => void {
  let style: CursorStyle = "block";
  let blinking = true;
  // Whether a program has set the cursor, so that it is no longer the pane's.
  let requested = false;

  const apply = () => {
    term.options.cursorStyle = style;
    term.options.cursorBlink = blinking && !reduceMotion.matches;
  };
  const reset = () => {
    style = "block";
    blinking = true;
    requested = false;
    apply();
  };
  // Mode 12 is cursor blinking, and it changes only a cursor a program has
  // set. "Normal cursor" in the terminfo the host names turns it off, so vim,
  // tmux and every curses program would otherwise end the pane's own blinking
  // for the rest of the shell. The host's snapshot holds the same rule. xterm
  // sets its option from the mode as well, after these handlers, so ours goes
  // on once this run of the parser is over.
  const onMode = (blinks: boolean) => (params: (number | number[])[]) => {
    if (params.includes(12)) {
      if (requested) blinking = blinks;
      queueMicrotask(apply);
    }
    return false;
  };

  const handlers = [
    term.parser.registerCsiHandler(
      { intermediates: " ", final: "q" },
      ([request]) => {
        if (request === 0) reset();
        else if (typeof request === "number" && request <= 6) {
          style = SHAPES[Math.floor((request - 1) / 2)];
          blinking = request % 2 === 1;
          requested = true;
          apply();
        }
        return true;
      },
    ),
    term.parser.registerCsiHandler({ prefix: "?", final: "h" }, onMode(true)),
    term.parser.registerCsiHandler({ prefix: "?", final: "l" }, onMode(false)),
    // A full reset and a soft one, which xterm does the rest of.
    term.parser.registerEscHandler({ final: "c" }, () => {
      reset();
      return false;
    }),
    term.parser.registerCsiHandler({ intermediates: "!", final: "p" }, () => {
      reset();
      return false;
    }),
  ];
  reduceMotion.addEventListener("change", apply);
  apply();

  return () => {
    reduceMotion.removeEventListener("change", apply);
    for (const handler of handlers) handler.dispose();
  };
}
