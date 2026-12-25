/**
 * Who a key pressed in a terminal pane belongs to (LC-291a 3.5; ticket
 * § Keyboard, `keyboard-focus-map.md`, the terminals section).
 *
 * Inside a pane every key is the shell's except one fixed list of app chords.
 * Everything else, every ⌃+letter and `Esc` included, goes to the shell and
 * never reaches an app handler: the Ctrl-as-⌘ rule (`isChord`) is off there,
 * and `Esc` never closes or clears app UI. ⌥+key types the macOS character, or
 * is Alt for the shell, as the setting says (`optionAsAlt.ts`).
 *
 * The list is written once, here, because two places ask it: xterm, which must
 * not also send a kept chord to the shell (⌥⌘← is an arrow to it), and the
 * pane's fence, which stops every other key before the app's listeners.
 */

import { isDockCloseChord, tabCycleDirection } from "./tabs";

/** What these questions read of a key event. */
export interface KeyPress {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/** ⌘ and a letter, with nothing else held. */
const COMMAND_LETTERS = new Set(["k", "t", "w", "d", "q", "c", "v", "a", "f"]);

/** ⌘+ / ⌘− / ⌘0, read as `zoomIntent` reads them: `+` is `⇧=` on a US layout. */
const ZOOM_KEYS = new Set(["=", "+", "-", "0"]);

const ARROWS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/**
 * The letter a chord names. With ⌥ held a Mac layout composes the key (⌥Q is
 * `œ`), so the physical key decides there.
 */
function letter(event: KeyPress): string {
  if (event.altKey && event.code?.startsWith("Key")) {
    return event.code.slice(3).toLowerCase();
  }
  return event.key.toLowerCase();
}

/**
 * Whether the app keeps this key while a terminal pane has focus: ⌘K, ⌘T, ⌘W,
 * ⌘D, ⇧⌘D, ⌘1–9, ⇧⌘[ / ⇧⌘], ⌃Tab / ⌃⇧Tab, ⌘Q, ⌥⌘Q, ⌘C / ⌘V / ⌘A, ⌘+ / ⌘− /
 * ⌘0, ⌥⌘ + arrows and ⌘F, and ⌘L, which closes a docked ticket (3.4).
 * Each is ⌘ itself, never ⌃ standing in for it, except ⌃Tab.
 */
export function appKeepsTerminalKey(event: KeyPress): boolean {
  if (tabCycleDirection(event) !== undefined) return true;
  if (isDockCloseChord(event)) return true;
  if (!event.metaKey || event.ctrlKey) return false;
  if (event.altKey) {
    if (event.shiftKey) return false;
    return ARROWS.has(event.key) || letter(event) === "q";
  }
  if (ZOOM_KEYS.has(event.key) || event.code === "Digit0") return true;
  const name = letter(event);
  if (event.shiftKey) return name === "d";
  return COMMAND_LETTERS.has(name) || /^[1-9]$/.test(event.key);
}

/**
 * Whether xterm should leave a key alone. A kept chord is the app's, so the
 * shell must not see it too — except ⌘A, which is xterm's own Select All, and
 * ⌘C / ⌘V, which arrive as the clipboard events xterm already answers.
 */
export function xtermSkipsKey(event: KeyPress): boolean {
  if (!appKeepsTerminalKey(event)) return false;
  if (event.metaKey && !event.altKey && !event.shiftKey && !event.ctrlKey) {
    return !["a", "c", "v"].includes(event.key.toLowerCase());
  }
  return true;
}

/**
 * Whether a press is an input method's: it is composing, or, as WebKit marks by
 * key code 229, this press has just ended the composition.
 */
function isComposition(event: KeyPress): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

/**
 * A Return the shell or the app may act on. While an input method is composing
 * it commits the candidate instead.
 */
function isReturn(event: KeyPress): boolean {
  return (
    event.key === "Enter" &&
    !isComposition(event) &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey
  );
}

/** Return alone: what restarts an ended shell (3.8). */
export function isRestartKey(event: KeyPress): boolean {
  return isReturn(event) && !event.shiftKey;
}

/** ⇧Return alone, which adds a line instead of submitting (LC-309v). */
export function isNewLineKey(event: KeyPress): boolean {
  return isReturn(event) && event.shiftKey;
}

/**
 * What ⇧Return sends: Esc+Return, the bytes of ⌥Return. xterm sends a plain
 * Return, so a program cannot tell the two apart. The agents and zsh add a line
 * for these bytes with nothing to negotiate, so there is no state for a
 * reattach to restore, as the Kitty keyboard protocol's would be. That
 * protocol's own `CSI 13;2u` prints `3;2u` in a shell that did not ask for it.
 */
export const NEW_LINE = "\x1b\r";

/** What the program in a pane has asked of the terminal. */
export interface PaneModes {
  /** It draws the whole screen: the alternate buffer. */
  fullScreen: boolean;
  /** It asked for the application's cursor keys (DECCKM). */
  applicationCursorKeys: boolean;
}

/**
 * What ⌘←, ⌘→ and ⌘Delete send (LC-309v 10): to the start of the line, to its
 * end, and delete back to its start. ⌘ alone; undefined for any other key.
 *
 * At a prompt the arrows are ⌃A and ⌃E, which zsh, bash and the agents take
 * with their default keys. Home does worse in zsh: `Esc [ H` does nothing, and
 * `Esc O H`, which macOS's `/etc/zshrc` binds, opens a new line and types an `H`
 * once a `~/.zshrc` has run `bindkey -v`. A program that draws the whole screen
 * gets Home and End instead, since ⌃A there adds one to a number in vim, and is
 * some people's tmux prefix. So does one that asked for the application's cursor
 * keys, in the form it asked for.
 *
 * ⌘Delete is ⌃U everywhere. zsh's own ⌃U deletes the whole line, not back to
 * the start, and a full-screen program may use ⌃U for something else: nano
 * pastes. No other sequence is right in zsh, in vi editing and in the agents.
 */
export function lineEditSequence(
  event: KeyPress,
  modes: PaneModes,
): string | undefined {
  if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
    return undefined;
  if (isComposition(event)) return undefined;
  const { fullScreen, applicationCursorKeys } = modes;
  const named = fullScreen || applicationCursorKeys;
  const lead = applicationCursorKeys ? "\x1bO" : "\x1b[";
  switch (event.key) {
    case "ArrowLeft":
      return named ? `${lead}H` : "\x01";
    case "ArrowRight":
      return named ? `${lead}F` : "\x05";
    case "Backspace":
      return "\x15";
    default:
      return undefined;
  }
}

/** Settings → Terminal → _Option as Alt_: which ⌥ is Alt for the shell. */
export type OptionAsAlt = "auto" | "on" | "off" | "left" | "right";

export function isOptionAsAlt(value: unknown): value is OptionAsAlt {
  return ["auto", "on", "off", "left", "right"].includes(value as string);
}

/** The keys beside the letters, plain and with ⇧, as a US layout has them. */
const US_KEYS: Record<string, string> = {
  Digit1: "1!",
  Digit2: "2@",
  Digit3: "3#",
  Digit4: "4$",
  Digit5: "5%",
  Digit6: "6^",
  Digit7: "7&",
  Digit8: "8*",
  Digit9: "9(",
  Digit0: "0)",
  Backquote: "`~",
  Minus: "-_",
  Equal: "=+",
  BracketLeft: "[{",
  BracketRight: "]}",
  Backslash: "\\|",
  Semicolon: ";:",
  Quote: "'\"",
  Comma: ",<",
  Period: ".>",
  Slash: "/?",
};

/**
 * What a key types without ⌥. macOS has already composed the event's own `key`
 * (⌥B is `∫`), so this reads the physical key and ⇧. A letter goes by `keyCode`
 * first, which WebKit takes from the layout, so ⌥ with the key marked B is Alt+B
 * on Dvorak too. A dead key has no letter there and goes by its place on a US
 * layout.
 */
function withoutOption(event: KeyPress): string | undefined {
  const { code = "", keyCode = 0, shiftKey } = event;
  const letter =
    keyCode >= 65 && keyCode <= 90
      ? String.fromCharCode(keyCode)
      : /^Key([A-Z])$/.exec(code)?.[1];
  if (letter) return shiftKey ? letter : letter.toLowerCase();
  if (code === "Space") return " ";
  if (US_KEYS[code]) return US_KEYS[code][shiftKey ? 1 : 0];
  // The number pad, whose keys ⌥ does not change.
  return event.key.length === 1 ? event.key : undefined;
}

/**
 * What ⌥ and a key send while ⌥ is Alt: Esc, then what the key types without
 * it, or its control character with ⌃ where it has one: a letter, Space and
 * `@ [ \ ] ^ _`. Undefined for a key that types nothing: xterm sends the
 * arrows, Delete and Return with ⌥ itself.
 */
export function altSequence(event: KeyPress): string | undefined {
  const typed = withoutOption(event);
  if (typed === undefined) return undefined;
  const control = event.ctrlKey && /^[@-_a-z ]$/.test(typed);
  return `\x1b${control ? String.fromCharCode(typed.charCodeAt(0) & 0x1f) : typed}`;
}

/** ⌘F, which in a terminal finds in the scrollback rather than the board. */
export function isFindChord(event: KeyPress): boolean {
  return (
    event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === "f"
  );
}

/** ⌘W, which closes the open terminal and does nothing on Board (3.6). */
export function isCloseChord(event: KeyPress): boolean {
  return (
    event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === "w"
  );
}

/**
 * ⌘D, which splits the focused pane side by side, and ⇧⌘D, which stacks it
 * (5.1; iTerm2's _Split Vertically_ and _Split Horizontally_).
 */
export function splitChord(
  event: KeyPress,
): "vertical" | "horizontal" | undefined {
  if (!event.metaKey || event.ctrlKey || event.altKey) return undefined;
  if (event.key.toLowerCase() !== "d") return undefined;
  return event.shiftKey ? "horizontal" : "vertical";
}

/** ⌥⌘ + an arrow, which moves to the pane on that side (5.1). */
export function paneChord(
  event: KeyPress,
): "left" | "right" | "up" | "down" | undefined {
  if (!event.metaKey || !event.altKey || event.ctrlKey || event.shiftKey)
    return undefined;
  switch (event.key) {
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    default:
      return undefined;
  }
}

/** ⌥⌘Q, _Quit and Stop All Terminals_ (3.6), by the physical key: ⌥Q is `œ`. */
export function isQuitAndStopChord(event: KeyPress): boolean {
  return (
    event.metaKey &&
    event.altKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    letter(event) === "q"
  );
}

/** The class of the box xterm draws a pane into: what "inside a terminal" means. */
export const TERMINAL_VIEW_CLASS = "terminal-view";

/** Whether a key event was aimed at a terminal pane's shell. */
export function insideTerminal(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(`.${TERMINAL_VIEW_CLASS}`) !== null
  );
}

/**
 * Stops every key the app does not keep at the pane, so no listener above it,
 * the document's, the window's or React's root, sees it bubble. A listener
 * that runs in capture runs first, and asks `insideTerminal` itself.
 * Returns the removal.
 */
export function fenceTerminalKeys(element: HTMLElement): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (!appKeepsTerminalKey(event)) event.stopPropagation();
  };
  element.addEventListener("keydown", onKey);
  return () => element.removeEventListener("keydown", onKey);
}
