/**
 * A terminal pane's contract with the rest of the app (LC-291a, checklist
 * 3.1): the frames its output arrives in, the session it talks back through,
 * and the theme it paints with. `TerminalView` is the xterm.js view over
 * these; the host client that fills a session over a Tauri `Channel` lands
 * with 3.1b, and the stub in `perf/terminal.tsx` stands in for it until then.
 */

import type { ITheme } from "@xterm/xterm";

/**
 * One frame of a pane's output `Channel`, as `frameFrom` reads it: a
 * `snapshot` first, then `output`, then `exit` last. The bytes are raw
 * terminal output; a frame may end inside a UTF-8 character. `lost` ends the
 * stream instead of `exit` when the host went first (LC-291a 4.2): it crashed
 * or handed over, and only a list can say which.
 */
export type TerminalFrame =
  | {
      event: "snapshot";
      data: { cols: number; rows: number; bytes: number[] };
    }
  /** `at` is when the app had it from the host, in milliseconds since 1970. */
  | { event: "output"; data: { bytes: Uint8Array | number[]; at: number } }
  /** _Clear Terminal_ ran in the host (LC-291a 3.3). */
  | { event: "cleared" }
  | { event: "exit"; data: { code: number | null; signal: number | null } }
  | { event: "lost" };

/**
 * A `Channel` message as a frame, `into_message` in `terminal.rs` read back
 * (LC-309v 12). Output comes as bytes: `at` in eight, little-endian, then the
 * shell's own. Every other frame comes as itself, in JSON.
 *
 * Once an `ipc:` fetch has failed, Tauri sends everything by `postMessage`
 * until the page reloads, and the same bytes then come as an array of numbers.
 */
export function frameFrom(
  message: ArrayBuffer | number[] | TerminalFrame,
): TerminalFrame {
  const raw = Array.isArray(message)
    ? Uint8Array.from(message).buffer
    : message;
  if (!(raw instanceof ArrayBuffer)) return raw;
  const at = Number(new DataView(raw).getBigUint64(0, true));
  return { event: "output", data: { bytes: new Uint8Array(raw, 8), at } };
}

/** A size in cells, the host's own `Size`. */
export interface TerminalSize {
  cols: number;
  rows: number;
}

/** What a pane talks to: one terminal in the host, through the app's Rust side. */
export interface TerminalSession {
  /** Starts the pane's stream. Returns the function that stops it. */
  attach(
    onFrame: (frame: TerminalFrame) => void,
    after?: Promise<unknown>,
  ): () => void;
  /** Bytes for the shell, as typed or pasted. */
  input(bytes: Uint8Array): void;
  /** The pane's new size, after a fit. */
  resize(size: TerminalSize): void;
  /**
   * _Clear Terminal_ (LC-291a 3.3): the host clears its model and sends a
   * `cleared` frame on the stream, so the pane and a reattach agree.
   */
  clear(): void;
}

/** The part of an xterm.js `Terminal` a frame touches. */
export interface FrameTarget {
  reset(): void;
  resize(cols: number, rows: number): void;
  /** `drawn` runs once xterm has parsed the bytes, which is not on return. */
  write(data: Uint8Array, drawn?: () => void): void;
  /** xterm's own `clear`: the cursor's line at the top, and nothing else. */
  clear(): void;
}

/** Plays a pane's frames into xterm, and decides when the pane may fit. */
export interface FramePlayer {
  /** Applies one frame; `exited` says the shell is over, and `lost` that
   *  the stream is with the shell's fate unknown (4.2). */
  play(frame: TerminalFrame): "open" | "exited" | "lost";
  /** Fits the pane to its box, unless a snapshot is still being drawn. */
  fit(): void;
  /**
   * Whether the bytes xterm is parsing now have just come from the shell: not
   * a snapshot's, which repeats the past, nor output that has waited. For a
   * sequence that acts outside the pane (LC-309v 9).
   */
  live(): boolean;
  /**
   * The pane has let go: drops what xterm has not been given. xterm parses
   * what it has even once disposed, and each write it finishes would bring it
   * more. A pane that attaches again starts from the host's snapshot.
   */
  stop(): void;
}

/**
 * How old output may be and still copy. WebKit stops a window nobody can see,
 * and its output is drawn when the window is next shown: a copy in it would
 * replace whatever has been copied since.
 */
export const LIVE_MS = 5_000;

/**
 * How much xterm is given before it has parsed what it has. It drops output
 * once it is 50 MB behind, which a build log can reach in seconds, and the
 * throw that says so stops the pane's `Channel` for good. The rest is held
 * here and given as it catches up (LC-309v 12).
 */
export const PARSING_LIMIT = 4_000_000;

/**
 * The player for one pane. `fit` sizes xterm to its box, which tells the host.
 *
 * A snapshot repaints a fresh terminal **at the host's size**, and xterm
 * parses a write later than it returns. A fit before the parse would change
 * the grid under bytes that position the cursor for the old one — a snapshot
 * drawn at 100 columns and fitted to 80 halfway through leaves row 1's tail on
 * row 2 — so while one is drawing, every fit waits, and the snapshot's own
 * fit runs once it is drawn. `output` and `exit` need no such care: the
 * host sends them for the size it was last told.
 */
export function framePlayer(
  target: FrameTarget,
  fit: () => void,
  snapshotDrawn?: () => void,
): FramePlayer {
  let drawing = 0;
  // When each write xterm has yet to finish came: the first is the one it is
  // parsing. A snapshot's is no time at all.
  const times: number[] = [];
  // Bytes xterm has yet to parse, and the writes waiting for it to.
  let parsing = 0;
  const held: (() => void)[] = [];
  const write = (
    bytes: Uint8Array | number[],
    at: number,
    drawn?: () => void,
  ) => {
    const give = () => {
      times.push(at);
      parsing += bytes.length;
      const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
      target.write(data, () => {
        times.shift();
        parsing -= bytes.length;
        drawn?.();
        while (held.length > 0 && parsing < PARSING_LIMIT) held.shift()!();
      });
    };
    if (held.length > 0 || parsing >= PARSING_LIMIT) held.push(give);
    else give();
  };
  return {
    play(frame) {
      switch (frame.event) {
        case "snapshot":
          drawing += 1;
          target.reset();
          target.resize(frame.data.cols, frame.data.rows);
          write(frame.data.bytes, -Infinity, () => {
            drawing -= 1;
            if (drawing === 0) {
              fit();
              snapshotDrawn?.();
            }
          });
          return "open";
        case "output":
          write(frame.data.bytes, frame.data.at);
          return "open";
        case "cleared":
          // xterm's `clear` acts on the buffer at once, and its writes are
          // parsed later: an empty write's callback is where the output before
          // this frame is drawn. It goes through no parser, so a sequence a
          // read cut in half is finished by the next output as if nothing came
          // between — which is what the host's model does too.
          write([], -Infinity, () => target.clear());
          return "open";
        case "exit":
          return "exited";
        case "lost":
          return "lost";
        default:
          // Not one this build knows. A throw would stop the channel.
          console.error(
            "a terminal frame was not drawn",
            frame satisfies never,
          );
          return "open";
      }
    },
    fit() {
      if (drawing === 0) fit();
    },
    stop: () => void held.splice(0),
    live: () => times.length > 0 && Date.now() - times[0] < LIVE_MS,
  };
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
 * `--lc-` prefix) into a colour xterm can parse.
 *
 * The palette is one fixed dark theme, the same whatever the app's theme or
 * appearance (decided 2026-12-14); the cursor is the ink.
 */
export function terminalTheme(resolve: (token: string) => string): ITheme {
  const theme: ITheme = {
    background: resolve("terminal-background"),
    foreground: resolve("terminal-foreground"),
    cursor: resolve("terminal-foreground"),
    cursorAccent: resolve("terminal-background"),
    selectionBackground: resolve("terminal-selection"),
    selectionForeground: resolve("terminal-selection-foreground"),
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

/**
 * What ⌘F's search clears, in its two cases (LC-291a 3.5). Without the
 * `decorations` option the search add-on shows a match by selecting it.
 * Closing the bar clears the decorations only and keeps that selection, so
 * the match just found can still be copied with ⌘C. Emptying the query drops
 * the match as well: there is nothing to find, so nothing should be selected.
 */
export function findClearing(
  search: () => { clearDecorations(): void } | null,
  terminal: () => { clearSelection(): void } | null,
) {
  const clearFind = () => search()?.clearDecorations();
  return {
    clearFind,
    dropMatch: () => {
      clearFind();
      terminal()?.clearSelection();
    },
  };
}

/** How long a pane waits for its fonts before it opens without them. */
export const FONT_WAIT_MS = 500;

/** Powerline's branch, in the range of the bundled symbols font. */
const ICON = "\ue0a0";

/**
 * Opens a pane once the faces in `font` are loaded: the text's, and the
 * bundled symbols' (`terminalFont.css`), and once `chosen` settles, the load
 * of a font chosen in Settings. A face that fails, or that is not in
 * within `FONT_WAIT_MS`, does not hold the pane back; one that comes later is
 * drawn then, by `redraw`. Returns the function that cancels it.
 *
 * The icon is asked for by name because the browser loads a face only for text
 * in its range, and by default that text is a space.
 */
export function openWithFonts(
  fonts: Pick<FontFaceSet, "load">,
  font: string,
  pane: { open(): void; redraw(): void },
  chosen: Promise<unknown> = Promise.resolve(),
): () => void {
  let state: "waiting" | "open" | "gone" = "waiting";
  const open = () => {
    state = "open";
    pane.open();
  };
  const timer = setTimeout(open, FONT_WAIT_MS);
  void Promise.allSettled([
    fonts.load(font),
    fonts.load(font, ICON),
    chosen,
  ]).then(() => {
    clearTimeout(timer);
    if (state === "waiting") open();
    else if (state === "open") pane.redraw();
  });
  return () => {
    clearTimeout(timer);
    state = "gone";
  };
}
