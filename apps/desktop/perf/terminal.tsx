/**
 * One `TerminalView` over a stub session, for `npm run matrix` (LC-291a,
 * checklist 3.1). To test the palette independently of the board, this page
 * mounts the real view, with the real tokens and styles, and stands in for the host.
 *
 * The stub's snapshot is a test card: one row per ANSI colour, a block of its
 * background and then its name in its foreground, so the matrix can read each
 * colour back off the rendered pixels. Typing echoes, as a shell would.
 *
 * `?theme=&appearance=` stamp an axis on `<html>` before the view mounts, so
 * the matrix can mount it under every theme and appearance. `&unfocused` puts
 * the view in a split whose keys go to another pane (LC-309v). `&icons` draws
 * the prompt icons (`promptIcons.ts`) in place of the colours. `&family=` and
 * `&size=` choose the font before it mounts, as a restart does.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { rememberTerminalFont } from "../src/devicePreferences";
import { TerminalView } from "../src/TerminalView";
import {
  TERMINAL_COLOURS,
  type TerminalFrame,
  type TerminalSession,
  type TerminalSize,
} from "../src/terminal";
import { ICON_CARD, ICON_CELLS } from "./promptIcons";
// As in `src/main.tsx`: the theme picker's rules, before LongClaw's own.
import "@longshell/theme/styles.css";
import "@longshell/updater/styles.css";
import "../src/styles.css";

/** Columns of each colour's background block at the start of its row. */
const BLOCK = 6;

const axis = new URLSearchParams(location.search);

const colours = TERMINAL_COLOURS.map((name, index) => {
  const base = index < 8 ? index : index - 8;
  const [fg, bg] = index < 8 ? [30 + base, 40 + base] : [90 + base, 100 + base];
  return `\x1b[${bg}m${" ".repeat(BLOCK)}\x1b[0m \x1b[${fg}m${name}\x1b[0m`;
}).join("\r\n");
const card = axis.has("icons") ? ICON_CARD : `${colours}\r\n$ `;

const harness = {
  /** The pane's size, as the view last reported it or the snapshot set it. */
  size: { cols: 80, rows: 24 } as TerminalSize,
  /** Every size the view has told the host. */
  resizes: [] as TerminalSize[],
  /** Settings → Terminal's font and size (LC-309v 7). */
  setFont: rememberTerminalFont,
  inputs: [] as string[],
  block: BLOCK,
  links: [] as string[],
  /** What was ⌘-clicked as a file; only `src/App.tsx` is one (LC-309v 11). */
  opened: [] as string[],
  /** Looks up the files; the matrix puts one that is slow, or never ends, here. */
  find: async (paths: string[]) => paths.map((path) => path === "src/App.tsx"),
  /** Output from the shell. */
  write: (text: string) =>
    listener?.({
      event: "output",
      data: { bytes: bytes(text), at: Date.now() },
    }),
  icons: ICON_CELLS,
};
declare global {
  interface Window {
    __longclawTerminal: typeof harness;
  }
}
window.__longclawTerminal = harness;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const bytes = (text: string) => [...encoder.encode(text)];

/** The view's listener while it is attached. */
let listener: ((frame: TerminalFrame) => void) | undefined;

const session: TerminalSession = {
  attach(onFrame) {
    listener = onFrame;
    onFrame({
      event: "snapshot",
      data: { ...harness.size, bytes: bytes(card) },
    });
    return () => {
      listener = undefined;
    };
  },
  input(data) {
    const text = decoder.decode(data);
    harness.inputs.push(text);
    listener?.({
      event: "output",
      data: { bytes: bytes(text), at: Date.now() },
    });
  },
  resize(size) {
    harness.size = size;
    harness.resizes.push(size);
  },
  clear() {
    listener?.({ event: "cleared" });
  },
};

const root = document.documentElement;
root.dataset.lcTheme = axis.get("theme") ?? root.dataset.lcTheme;
root.dataset.theme = axis.get("appearance") ?? root.dataset.theme;

rememberTerminalFont({
  family: axis.get("family") ?? undefined,
  size: Number(axis.get("size")) || undefined,
});

const view = (
  <TerminalView
    session={session}
    name="Terminal 1"
    onOpenLink={(uri) => harness.links.push(uri)}
    fileLinks={{
      find: (paths) => harness.find(paths),
      open: (path, position) =>
        harness.opened.push(`${path}:${position?.line}`),
    }}
  />
);

// The view reads its tokens as it mounts, and WebKit can run this module
// before the stylesheet that holds them is in. The app mounts a terminal long
// after its own.
if (document.readyState !== "complete") {
  await new Promise((loaded) =>
    window.addEventListener("load", loaded, { once: true }),
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div style={{ display: "flex", height: "100vh" }}>
      {axis.has("unfocused") ? (
        <div className="terminal-splits" data-split="">
          <div className="terminal-cell" style={{ inset: 0 }}>
            {view}
          </div>
        </div>
      ) : (
        view
      )}
    </div>
  </StrictMode>,
);
