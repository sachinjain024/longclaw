/**
 * A terminal pane's contract with the rest of the app (LC-291a, checklist
 * 3.1): the frames its output arrives in, the session it talks back through,
 * and the theme it paints with. `TerminalView` is the xterm.js view over
 * these; the host client that fills a session over a Tauri `Channel` lands
 * with 3.1b, and the stub in `perf/terminal.tsx` stands in for it until then.
 */

import type { ITheme } from "@xterm/xterm";

/**
 * One frame of a pane's output `Channel`, as `terminal.rs` serializes it: a
 * `snapshot` first, then `output`, then `exit` last. The bytes are raw
 * terminal output; a frame may end inside a UTF-8 character.
 */
export type TerminalFrame =
  | {
      event: "snapshot";
      data: { cols: number; rows: number; bytes: number[] };
    }
  | { event: "output"; data: { bytes: number[] } }
  | { event: "exit"; data: { code: number | null; signal: number | null } };

/** A size in cells, the host's own `Size`. */
export interface TerminalSize {
  cols: number;
  rows: number;
}

/** What a pane talks to: one terminal in the host, through the app's Rust side. */
export interface TerminalSession {
  /** Starts the pane's stream. Returns the function that stops it. */
  attach(onFrame: (frame: TerminalFrame) => void): () => void;
  /** Bytes for the shell, as typed or pasted. */
  input(bytes: Uint8Array): void;
  /** The pane's new size, after a fit. */
  resize(size: TerminalSize): void;
}

/** The part of an xterm.js `Terminal` a frame touches. */
export interface FrameTarget {
  reset(): void;
  resize(cols: number, rows: number): void;
  write(data: Uint8Array): void;
}

/**
 * Applies one frame. A snapshot repaints a fresh terminal of its size, which
 * the view then fits to the pane; `exit` writes nothing, and says the stream
 * is over so the view can stop taking input.
 */
export function applyFrame(
  target: FrameTarget,
  frame: TerminalFrame,
): "open" | "exited" {
  switch (frame.event) {
    case "snapshot":
      target.reset();
      target.resize(frame.data.cols, frame.data.rows);
      target.write(Uint8Array.from(frame.data.bytes));
      return "open";
    case "output":
      target.write(Uint8Array.from(frame.data.bytes));
      return "open";
    case "exit":
      return "exited";
  }
}

/** The sixteen ANSI colours, in xterm's order: `--lc-terminal-<name>`. */
export const TERMINAL_COLOURS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "bright-black",
  "bright-red",
  "bright-green",
  "bright-yellow",
  "bright-blue",
  "bright-magenta",
  "bright-cyan",
  "bright-white",
] as const;

/** One of the sixteen. */
export type TerminalColour = (typeof TERMINAL_COLOURS)[number];

/** A key of xterm's theme that holds one colour. */
type ThemeColourKey = {
  [K in keyof ITheme]-?: ITheme[K] extends string | undefined ? K : never;
}[keyof ITheme];

/** Each colour's key in xterm's theme: a key xterm renames fails to compile. */
const THEME_KEYS: Record<TerminalColour, ThemeColourKey> = {
  black: "black",
  red: "red",
  green: "green",
  yellow: "yellow",
  blue: "blue",
  magenta: "magenta",
  cyan: "cyan",
  white: "white",
  "bright-black": "brightBlack",
  "bright-red": "brightRed",
  "bright-green": "brightGreen",
  "bright-yellow": "brightYellow",
  "bright-blue": "brightBlue",
  "bright-magenta": "brightMagenta",
  "bright-cyan": "brightCyan",
  "bright-white": "brightWhite",
};

/**
 * The xterm.js theme, from the tokens. `resolve` turns a token's name (no
 * `--lc-` prefix) into a colour xterm can parse; the palette mixes toward the
 * theme's accent in CSS, so only the browser can say what a token is now.
 *
 * The pane is the tile, near-black in both appearances, and its ink is the
 * tile's, so the cursor is too (spec § Design tokens).
 */
export function terminalTheme(resolve: (token: string) => string): ITheme {
  const theme: ITheme = {
    background: resolve("tile"),
    foreground: resolve("tile-ink"),
    cursor: resolve("tile-ink"),
    cursorAccent: resolve("tile"),
    selectionBackground: resolve("terminal-selection"),
  };
  for (const name of TERMINAL_COLOURS) {
    theme[THEME_KEYS[name]] = resolve(`terminal-${name}`);
  }
  return theme;
}

/**
 * The web-links add-on's handler: a link opens on ⌘-click only, so a stray
 * click in a busy terminal never opens anything (spec story 46). `open` is
 * where the allow-list lives.
 */
export function linkActivator(open: (uri: string) => void) {
  return (event: MouseEvent, uri: string) => {
    if (event.metaKey) open(uri);
  };
}
