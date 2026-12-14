/**
 * One terminal pane: xterm.js over a `TerminalSession` (LC-291a, checklist
 * 3.1; spec § Modules, the terminal tab).
 *
 * xterm.js is bundled, with the WebGL renderer and the fit, search, Unicode 11
 * and web-links add-ons, so the CSP is unchanged. The WebGL renderer falls
 * back to xterm's DOM renderer where a context cannot be had or is lost; the
 * pane says which it is drawing with in `data-renderer`.
 *
 * The palette is the `--lc-terminal-*` tokens, which mix toward the theme's
 * accent in CSS, so the pane reads what they resolve to and reads again when
 * `App` re-stamps the theme or the appearance on `<html>` (`subscribeToTheme`).
 *
 * There is deliberately no seam between this and xterm.js (spec § Testing
 * Decisions): the renderer is a library, checked in a real WebKit by `npm run
 * matrix` over `perf/terminal.tsx`. What can be tested without one is in
 * `terminal.ts`.
 */

import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { subscribeToTheme } from "./appearance";
import {
  applyFrame,
  linkActivator,
  terminalTheme,
  type TerminalSession,
} from "./terminal";

/** What a pane offers the header and the keys that will drive it. */
export interface TerminalViewHandle {
  focus(): void;
  /** Finds `query` in the scrollback, forwards or back; false when it is not there. */
  find(query: string, direction: "next" | "previous"): boolean;
  clearFind(): void;
}

export function TerminalView(props: {
  session: TerminalSession;
  /** The terminal's name: the pane's label (`term.pane.aria.single`). */
  name: string;
  /** Opens a ⌘-clicked link. The allow-list is the opener's. */
  onOpenLink: (uri: string) => void;
  ref?: Ref<TerminalViewHandle>;
}) {
  const { session, onOpenLink, ref } = props;
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const search = useRef<SearchAddon | null>(null);
  // The opener may change identity on every render; the add-on keeps the
  // handler it was built with, so it calls through this.
  const openLink = useRef(onOpenLink);
  openLink.current = onOpenLink;

  useImperativeHandle(
    ref,
    () => ({
      focus: () => terminal.current?.focus(),
      find: (query, direction) =>
        (direction === "next"
          ? search.current?.findNext(query)
          : search.current?.findPrevious(query)) ?? false,
      clearFind: () => search.current?.clearDecorations(),
    }),
    [],
  );

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const tokens = tokenReader(element);
    let unmount: (() => void) | undefined;
    let gone = false;

    const mount = () => {
      const term = new Terminal({
        allowProposedApi: true, // the Unicode 11 width tables
        fontFamily: tokens.value("font-mono"),
        fontSize: parseFloat(tokens.value("type-code-size")),
        lineHeight: parseFloat(tokens.value("type-code-leading")),
        // Spec § Terminals: 10,000 lines per pane in the app.
        scrollback: 10_000,
        theme: terminalTheme(tokens.colour),
      });
      const fitAddon = new FitAddon();
      const searchAddon = new SearchAddon();
      term.loadAddon(fitAddon);
      term.loadAddon(searchAddon);
      term.loadAddon(new Unicode11Addon());
      term.unicode.activeVersion = "11";
      term.loadAddon(
        new WebLinksAddon(linkActivator((uri) => openLink.current(uri))),
      );
      term.open(element);
      element.dataset.renderer = loadWebgl(term, element) ? "webgl" : "dom";
      terminal.current = term;
      search.current = searchAddon;

      const encoder = new TextEncoder();
      const typed = term.onData((data) => session.input(encoder.encode(data)));
      // Mouse reports in the X10 encoding: one byte per character, not UTF-8.
      const binary = term.onBinary((data) =>
        session.input(Uint8Array.from(data, (c) => c.charCodeAt(0) & 0xff)),
      );
      const resized = term.onResize(({ cols, rows }) =>
        session.resize({ cols, rows }),
      );

      const detach = session.attach((frame) => {
        if (applyFrame(term, frame) === "exited") {
          term.options.disableStdin = true;
        } else if (frame.event === "snapshot") {
          // The snapshot is drawn at the host's size; the pane's own follows.
          fitAddon.fit();
        }
      });
      fitAddon.fit();

      const resizing = new ResizeObserver(() => fitAddon.fit());
      resizing.observe(element);
      const restyled = subscribeToTheme(() => {
        term.options.theme = terminalTheme(tokens.colour);
      });

      return () => {
        restyled();
        resizing.disconnect();
        detach();
        typed.dispose();
        binary.dispose();
        resized.dispose();
        terminal.current = null;
        search.current = null;
        term.dispose();
      };
    };

    // xterm measures its cell once, when it opens: opened while the mono face
    // is still loading, every cell would keep the fallback's width.
    const font = `${tokens.value("type-code-size")} ${tokens.value("font-mono")}`;
    const open = () => {
      if (!gone) unmount = mount();
    };
    // A face that fails to load leaves the fallback, and the pane opens anyway.
    void document.fonts.load(font).then(open, open);

    return () => {
      gone = true;
      unmount?.();
      tokens.dispose();
    };
  }, [session]);

  return (
    <div className="terminal-pane" role="group" aria-label={props.name}>
      <div className="terminal-view" ref={host} />
    </div>
  );
}

/**
 * Loads the WebGL renderer, or says it could not. A lost context drops back to
 * the DOM renderer rather than leaving a blank pane.
 */
function loadWebgl(term: Terminal, element: HTMLElement): boolean {
  try {
    const webgl = new WebglAddon();
    webgl.onContextLoss(() => {
      webgl.dispose();
      element.dataset.renderer = "dom";
    });
    term.loadAddon(webgl);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads tokens as the pane sees them. A colour is resolved by the browser and
 * then read back through a canvas, so a token that is a `color-mix()` arrives
 * as hex that xterm.js can parse whatever notation the computed value is in.
 */
function tokenReader(element: HTMLElement) {
  const probe = document.createElement("span");
  probe.hidden = true;
  element.appendChild(probe);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  return {
    value: (token: string) =>
      getComputedStyle(element).getPropertyValue(`--lc-${token}`).trim(),
    colour: (token: string) => {
      probe.style.color = `var(--lc-${token})`;
      const computed = getComputedStyle(probe).color;
      if (!context) return computed;
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = computed;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return `#${hex(r)}${hex(g)}${hex(b)}${a === 255 ? "" : hex(a)}`;
    },
    dispose: () => probe.remove(),
  };
}
