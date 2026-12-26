/**
 * One terminal pane: xterm.js over a `TerminalSession` (LC-291a, checklist
 * 3.1; spec § Modules, the terminal tab).
 *
 * xterm.js is bundled, with the WebGL renderer and the fit, search, Unicode 11
 * and web-links add-ons, so the CSP is unchanged. The WebGL renderer falls
 * back to xterm's DOM renderer where a context cannot be had or is lost; the
 * pane says which it is drawing with in `data-renderer`.
 *
 * The palette is the `--lc-terminal-*` tokens: one fixed dark theme, the same
 * whatever the app's theme or appearance, so the pane reads them once.
 *
 * The keyboard is the shell's (3.5, `terminalKeys.ts`): only a fixed list of
 * app chords leaves the pane, every other key is stopped at it, and xterm
 * leaves the kept chords alone so the shell does not see them too. ⌘F opens
 * the scrollback search over the pane. Once the shell has ended, Return
 * starts a new one in its place (3.8), as the header says. A host that goes
 * first (4.2) leaves the screen as it was, for the app to say why.
 *
 * There is deliberately no seam between this and xterm.js (spec § Testing
 * Decisions): the renderer is a library, checked in a real WebKit by `npm run
 * matrix` over `perf/terminal.tsx`. What can be tested without one is in
 * `terminal.ts`.
 */

import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import "./terminalFont.css";
import { PaneMenu, type PaneActions } from "./PaneMenu";
import { TerminalFind } from "./TerminalFind";
import type { Point } from "./popover";
import {
  findClearing,
  framePlayer,
  linkActivator,
  openWithFonts,
  terminalTheme,
  type TerminalSession,
} from "./terminal";
import { followCursor } from "./terminalCursor";
import { followTerminalFont, readTerminalFont } from "./devicePreferences";
import { followOptionKey } from "./optionAsAlt";
import { loadFamily, terminalFamily } from "./terminalFont";
import {
  altSequence,
  fenceTerminalKeys,
  isFindChord,
  isNewLineKey,
  isRestartKey,
  lineEditSequence,
  NEW_LINE,
  TERMINAL_VIEW_CLASS,
  xtermSkipsKey,
} from "./terminalKeys";
import { copyFromProgram } from "./terminalClipboard";
import { filePathLinks, type PaneFiles } from "./terminalPaths";
import {
  pasteable,
  pasteFiles,
  takeFiles,
  type FilePane,
} from "./terminalFiles";
import type { SplitDirection } from "./terminalLayout";

/**
 * How long after the last change to the font or size the panes take it. A
 * person stepping through sizes would otherwise resize each program at every
 * step, and one that draws the whole screen loses what a smaller grid cuts off
 * if the grid is back at its old size before the program has heard of it.
 */
const FONT_SETTLE_MS = 150;

/** What a pane offers the header and the keys that will drive it. */
export interface TerminalViewHandle {
  focus(): void;
  /**
   * Finds `query` in the scrollback, forwards or back; false when it is not
   * there. `incremental` grows the match it is on as the query is typed.
   */
  find(
    query: string,
    direction: "next" | "previous",
    options?: { incremental: boolean },
  ): boolean;
  clearFind(): void;
  /** _Clear Terminal_, from the palette or the pane's menu. */
  clear(): void;
}

export function TerminalView(props: {
  session: TerminalSession;
  /** The terminal's name: the scrollback search's (`term.find.aria`). */
  name: string;
  /**
   * The pane's own label: the name alone unsplit (`term.pane.aria.single`),
   * `{name}, pane {n} of {total}` in a split (`term.pane.aria`; 5.1).
   */
  label?: string;
  /** Opens a ⌘-clicked link. The allow-list is the opener's. */
  onOpenLink: (uri: string) => void;
  /** The file paths in it, and what ⌘-click does with one (LC-309v 11). */
  fileLinks?: PaneFiles;
  /**
   * The open tab. Becoming it focuses the shell, at once or, while the pane
   * is still waiting for its fonts, as it opens. It is not a dependency of
   * the mount: a tab switch must not dispose the terminal, or the scroll
   * the spec keeps would go with it.
   */
  active?: boolean;
  /** The pane menu's _Close Pane_ (3.6). */
  onClose?: () => void;
  /** The pane menu's splits (5.1). */
  onSplit?: (direction: SplitDirection) => void;
  /** Return in an ended shell: a new shell in its place (3.8). Absent for a
   *  dead shell, which never starts again (3.9). */
  onRestart?: () => void;
  /**
   * The host went before the shell did (4.2): it crashed, or handed over.
   * The pane keeps its screen and takes no more input; the app asks the
   * host whether it still holds the shell, and says what happened.
   */
  onLost?: () => void;
  ref?: Ref<TerminalViewHandle>;
}) {
  const { session, onOpenLink, ref, active } = props;
  const fileLinks = useRef(props.fileLinks);
  fileLinks.current = props.fileLinks;
  // Read as the pane opens: a dependency would re-run the mount and drop the
  // scrollback.
  const activeNow = useRef(active);
  activeNow.current = active;
  const pane = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  // xterm opens after React has drawn, where no boundary would see it throw.
  const [broken, setBroken] = useState<{ error: unknown }>();
  const search = useRef<SearchAddon | null>(null);
  // The opener may change identity on every render; the add-on keeps the
  // handler it was built with, so it calls through this.
  const openLink = useRef(onOpenLink);
  openLink.current = onOpenLink;
  const restart = useRef(props.onRestart);
  restart.current = props.onRestart;
  const lostHandler = useRef(props.onLost);
  lostHandler.current = props.onLost;

  const find: TerminalViewHandle["find"] = (query, direction, options) =>
    (direction === "next"
      ? search.current?.findNext(query, options)
      : search.current?.findPrevious(query, options)) ?? false;
  // Closing keeps the selected match for ⌘C; emptying the query drops it.
  const { clearFind, dropMatch } = findClearing(
    () => search.current,
    () => terminal.current,
  );
  useImperativeHandle(
    ref,
    () => ({
      focus: () => terminal.current?.focus(),
      find,
      clearFind,
      clear: () => session.clear(),
    }),
    [session],
  );
  const [menuAt, setMenuAt] = useState<Point>();
  const [finding, setFinding] = useState(false);
  // ⌘F again, with the bar already open, goes back to its field.
  const findField = useRef<HTMLInputElement>(null);
  // Every paste goes through here: xterm's own would send text as it is.
  const paste = (text: string) => terminal.current?.paste(pasteable(text));
  const files: FilePane = {
    // xterm types nothing for an ended shell, or one whose host went.
    takes: () => terminal.current?.options.disableStdin === false,
    insert: paste,
    focus: () => terminal.current?.focus(),
  };
  const paneActions: PaneActions = {
    selection: () => terminal.current?.getSelection() ?? "",
    paste,
    pasteFiles: (text) => void pasteFiles(files, text),
    selectAll: () => terminal.current?.selectAll(),
    clear: () => session.clear(),
    close: props.onClose,
    split: props.onSplit,
  };

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const priority = snapshotPriority(element);
    const tokens = tokenReader(element);
    let refont: (() => void) | undefined;
    // This Mac's choice over the terminal's own type (LC-309v 7).
    const type = () => {
      const chosen = readTerminalFont();
      return {
        family: terminalFamily(chosen.family, tokens.value("font-terminal")),
        size: chosen.size ?? parseFloat(tokens.value("type-terminal-size")),
      };
    };

    // Undone last first, as the pane goes or as soon as opening it throws.
    const undo: (() => void)[] = [];
    const mount = () => {
      const { family, size } = type();
      const term = new Terminal({
        allowProposedApi: true, // the Unicode 11 width tables
        fontFamily: family,
        fontSize: size,
        fontWeight: parseFloat(tokens.value("type-terminal-weight")),
        fontWeightBold: parseFloat(tokens.value("type-terminal-weight-bold")),
        lineHeight: parseFloat(tokens.value("type-terminal-leading")),
        // With focus, the cursor is `followCursor`'s.
        cursorInactiveStyle: "outline",
        // Lifts dim text, bright black above all, to a readable ink.
        minimumContrastRatio: parseFloat(tokens.value("terminal-min-contrast")),
        // Spec § Terminals: 10,000 lines per pane in the app.
        scrollback: 10_000,
        theme: terminalTheme(tokens.colour),
      });
      undo.push(() => {
        terminal.current = null;
        search.current = null;
        term.dispose();
      });
      const unfollowCursor = followCursor(
        term,
        window.matchMedia("(prefers-reduced-motion: reduce)"),
      );
      undo.push(unfollowCursor);
      const option = followOptionKey();
      undo.push(() => option.dispose());
      const fitAddon = new FitAddon();
      const searchAddon = new SearchAddon();
      term.loadAddon(fitAddon);
      term.loadAddon(searchAddon);
      term.loadAddon(new Unicode11Addon());
      term.unicode.activeVersion = "11";
      term.loadAddon(
        new WebLinksAddon(linkActivator((uri) => openLink.current(uri))),
      );
      const paths = filePathLinks(
        {
          buffer: () => term.buffer.active,
          redraw: () => term.refresh(0, term.rows - 1),
        },
        {
          find: async (paths) => fileLinks.current?.find(paths) ?? [],
          open: (path, position) => fileLinks.current?.open(path, position),
        },
      );
      undo.push(() => paths.dispose());
      term.registerLinkProvider(paths);
      // Whether the stream is over: Return then restarts the shell (3.8).
      let ended = false;
      // Whether the host went first (4.2): the pane is a screen, Tab leaves
      // it for the banner over it, and Return restarts the shell once the
      // app has found it stopped.
      let lost = false;
      // A kept chord is the app's alone: ⌥⌘← must not also be an arrow.
      term.attachCustomKeyEventHandler((event) => {
        if (ended && isRestartKey(event)) {
          if (event.type === "keydown") restart.current?.();
          return false;
        }
        // A dead shell (3.9) has nothing to restart and nothing to type to,
        // so the pane lets Tab and ⇧Tab move focus rather than keeping them
        // for the shell: ⇧Tab reaches its banner's Close Terminal (Close
        // Pane in a split), the one control it has.
        if (ended && !restart.current && event.key === "Tab") return false;
        // A stopped shell restarts on Return as an ended one does (4.2); the
        // app ignores it while it is still asking whether the host holds it.
        if (lost && isRestartKey(event)) {
          if (event.type === "keydown") restart.current?.();
          return false;
        }
        if (isNewLineKey(event)) {
          if (event.type === "keydown") {
            // Keeps the line break out of xterm's own textarea.
            event.preventDefault();
            term.input(NEW_LINE);
          }
          return false;
        }
        const edit = lineEditSequence(event, {
          fullScreen: term.buffer.active.type === "alternate",
          applicationCursorKeys: term.modes.applicationCursorKeysMode,
        });
        if (edit !== undefined) {
          if (event.type === "keydown") {
            // Keeps WebKit from moving or deleting in xterm's own textarea.
            event.preventDefault();
            term.input(edit);
          }
          return false;
        }
        const isAlt = option.isAlt(event);
        // For the keys left to xterm, such as F7.
        term.options.macOptionIsMeta = isAlt;
        const alt = isAlt ? altSequence(event) : undefined;
        if (alt !== undefined) {
          if (event.type === "keydown") {
            event.preventDefault();
            // A dead key such as ⌥E has put its accent in the textarea by now.
            // Emptying it ends the composition, and WebKit then has macOS
            // forget the accent, which would join the next letter typed.
            if (event.isComposing && term.textarea) term.textarea.value = "";
            term.input(alt);
          }
          return false;
        }
        if (lost) return event.key === "Tab" ? false : !xtermSkipsKey(event);
        return !xtermSkipsKey(event);
      });
      term.open(element);
      element.dataset.renderer = loadWebgl(term, element) ? "webgl" : "dom";
      // xterm draws no cursor until a terminal has had focus, so the other
      // panes of a restored split had none. Leaving the alternate screen, which
      // a new terminal is not on, changes nothing but that.
      term.write("\x1b[?1047l");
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

      // Every fit goes through the player, which holds it while a snapshot
      // is drawing at the host's size and fits once it is drawn.
      const player = framePlayer(term, () => fitAddon.fit(), priority.drawn);
      undo.push(() => {
        player.stop();
        typed.dispose();
        binary.dispose();
        resized.dispose();
      });
      // A program copying text (LC-309v 9). The host's model ignores these, so
      // this is the one place that acts on them. Only a pane its window is
      // showing copies, not one in another tab. The window may be covered or
      // minimised: a copy followed at once by ⌘Tab must still land.
      term.parser.registerOscHandler(52, (data) => {
        if (player.live() && !element.closest("[hidden]"))
          copyFromProgram(data);
        return true;
      });
      const detach = session.attach((frame) => {
        const played = player.play(frame);
        if (played !== "open") priority.release?.();
        if (played === "exited") {
          term.options.disableStdin = true;
          ended = true;
        } else if (played === "lost") {
          term.options.disableStdin = true;
          lost = true;
          lostHandler.current?.();
        }
      }, priority.after);
      undo.push(detach);
      // A tab that is not showing is `display: none`. Fitting it would tell
      // the host the pane is 0×0 and throw away the size it comes back to.
      const fitIfShown = () => {
        if (element.offsetWidth === 0 || element.offsetHeight === 0) return;
        player.fit();
      };
      fitIfShown();
      if (activeNow.current) term.focus();

      const resizing = new ResizeObserver(fitIfShown);
      resizing.observe(element);
      undo.push(() => resizing.disconnect());

      // A hidden pane takes the font now and its new size as it is shown.
      refont = () => {
        const { family, size } = type();
        term.options.fontFamily = family;
        term.options.fontSize = size;
        term.clearTextureAtlas();
        fitIfShown();
      };
    };
    const unmount = () => {
      refont = undefined;
      while (undo.length) undo.pop()?.();
    };

    // xterm measures its cell once and keeps every glyph it has drawn: opened
    // while a face is still loading, it would keep the fallback's.
    const font = `${tokens.value("type-terminal-size")} ${tokens.value("font-terminal")}`;
    const cancelOpen = openWithFonts(
      document.fonts,
      font,
      {
        open: () => {
          try {
            mount();
          } catch (error) {
            setBroken({ error });
            unmount();
          }
        },
        redraw: () => refont?.(),
      },
      loadChosen(),
    );
    let settling: ReturnType<typeof setTimeout> | undefined;
    const unfollowFont = followTerminalFont(() => {
      clearTimeout(settling);
      settling = setTimeout(() => {
        void loadChosen().then(() => refont?.());
      }, FONT_SETTLE_MS);
    });

    return () => {
      clearTimeout(settling);
      unfollowFont();
      cancelOpen();
      priority.release?.();
      unmount();
      tokens.dispose();
    };
  }, [session]);

  useEffect(() => {
    if (active) terminal.current?.focus();
  }, [active]);

  // Every key the app does not keep stops at the pane, ⌃+letter and Esc
  // included, so no app listener above it hears the shell's keys.
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    return fenceTerminalKeys(element);
  }, []);

  useEffect(() => {
    const element = pane.current;
    if (!element) return;
    return takeFiles(element, files);
  }, []);

  const closeFind = () => {
    clearFind();
    setFinding(false);
    terminal.current?.focus();
  };

  if (broken) throw broken.error;
  return (
    <>
      <div
        className="terminal-pane"
        ref={pane}
        role="group"
        aria-label={props.label ?? props.name}
        onKeyDown={(event) => {
          if (!isFindChord(event)) return;
          // The scrollback's, not the board's filter behind the tab.
          event.preventDefault();
          event.stopPropagation();
          if (!finding) setFinding(true);
          else {
            findField.current?.focus();
            findField.current?.select();
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuAt({ x: event.clientX, y: event.clientY });
        }}
      >
        <div className={TERMINAL_VIEW_CLASS} ref={host} />
        {finding && (
          <div className="terminal-find-anchor">
            <TerminalFind
              ref={findField}
              name={props.name}
              onFind={find}
              onClear={dropMatch}
              onClose={closeFind}
            />
          </div>
        )}
      </div>
      {menuAt && (
        <PaneMenu
          point={menuAt}
          actions={paneActions}
          onClose={() => {
            setMenuAt(undefined);
            terminal.current?.focus();
          }}
        />
      )}
    </>
  );
}

/** The chosen font's faces, where the app is what bundles them. */
async function loadChosen(): Promise<void> {
  const { family } = readTerminalFont();
  if (family) await loadFamily(family);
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

// All panes in the visible split get a paint before hidden tabs start
// parsing their Channel messages. Register before waiting for fonts, then
// read the set in a microtask so the order of sibling effects doesn't matter.
const painting = new Set<Promise<void>>();
function snapshotPriority(element: HTMLElement) {
  if (element.closest("[hidden]")) {
    return { after: Promise.resolve().then(() => Promise.all(painting)) };
  }

  let finish!: () => void;
  const painted = new Promise<void>((done) => (finish = done));
  painting.add(painted);
  const release = () => {
    clearTimeout(timeout);
    painting.delete(painted);
    finish();
  };
  // An attach can be refused without a frame, or a background window
  // can stop receiving animation frames. Neither should strand other tabs.
  const timeout = setTimeout(release, 2000);
  // xterm queues its own render on an animation frame after parsing.
  const drawn = () =>
    requestAnimationFrame(() => requestAnimationFrame(release));
  return { release, drawn };
}
