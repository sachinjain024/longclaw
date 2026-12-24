/**
 * ⌥ in a terminal pane: Alt for the shell, or the macOS characters (LC-309v 6).
 *
 * The setting is this Mac's (`devicePreferences.ts`) and is read at each press,
 * so a change applies to every open terminal at once. _Auto_ goes by the
 * keyboard layout, which WebKit cannot name: Rust reads it, follows its
 * changes and sends only the answer (`terminal/option_key.rs`).
 */

import { listenForOptionIsAlt, readOptionIsAlt } from "./api";
import { readOptionAsAlt } from "./devicePreferences";
import type { KeyPress, OptionAsAlt } from "./terminalKeys";

/** _Auto_'s answer. Until Rust gives one, ⌥ types characters. */
let layoutSaysAlt = false;

/** Reads the layout's answer, and follows it. Answers the way to stop. */
export async function followKeyboardLayout(): Promise<() => void> {
  try {
    const stop = await listenForOptionIsAlt((isAlt) => {
      layoutSaysAlt = isAlt;
    });
    layoutSaysAlt = await readOptionIsAlt();
    return stop;
  } catch {
    // No backend, as in a browser tab: ⌥ types characters.
    return () => {};
  }
}

type Side = "left" | "right";

/** Whether ⌥ is Alt under `setting`, with these ⌥ keys held. */
function actsAsAlt(
  setting: OptionAsAlt,
  layout: boolean,
  held: ReadonlySet<Side>,
): boolean {
  switch (setting) {
    case "auto":
      return layout;
    case "on":
      return true;
    case "off":
      return false;
    // The other ⌥ held as well asks for characters.
    case "left":
    case "right":
      return held.size === 1 && held.has(setting);
  }
}

export interface OptionKey {
  /** Whether this press has ⌥ held, and it is Alt. ⌘ makes a chord of it. */
  isAlt(event: KeyPress): boolean;
  dispose(): void;
}

/**
 * Follows the ⌥ keys, for one pane. A letter's own event says that ⌥ is held
 * but not which one, so the side is kept from ⌥'s own events.
 */
export function followOptionKey(target: Window = window): OptionKey {
  const held = new Set<Side>();
  // A dead key such as ⌥E starts its composition before its own keydown. That
  // one is the press's to undo, and an input method's, begun by an earlier
  // press, is not.
  let begun = false;
  let othersComposition = false;

  const onKey = (event: KeyboardEvent) => {
    if (event.type === "keydown") {
      othersComposition = event.isComposing && !begun;
      begun = false;
    }
    const side =
      event.code === "AltLeft"
        ? "left"
        : event.code === "AltRight"
          ? "right"
          : undefined;
    // With both held, WebKit reports letting one go as a second keydown. With
    // one held, a second keydown is a new press whose last release was not seen.
    if (side) {
      if (event.type === "keyup" || (held.has(side) && held.size === 2))
        held.delete(side);
      else held.add(side);
    }
    if (!event.altKey) held.clear();
  };
  const onComposition = () => {
    begun = true;
  };
  // Another window may see ⌥ let go.
  const onBlur = () => held.clear();

  target.addEventListener("keydown", onKey, true);
  target.addEventListener("keyup", onKey, true);
  target.addEventListener("compositionstart", onComposition, true);
  target.addEventListener("blur", onBlur);
  return {
    isAlt: (event) =>
      event.altKey &&
      !event.metaKey &&
      !othersComposition &&
      actsAsAlt(readOptionAsAlt(), layoutSaysAlt, held),
    dispose() {
      target.removeEventListener("keydown", onKey, true);
      target.removeEventListener("keyup", onKey, true);
      target.removeEventListener("compositionstart", onComposition, true);
      target.removeEventListener("blur", onBlur);
    },
  };
}
