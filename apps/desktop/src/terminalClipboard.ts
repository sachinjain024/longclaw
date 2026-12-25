/**
 * What a program in a terminal may put on the clipboard (LC-309v 9): the OSC
 * 52 sequence vim, tmux and programs over SSH copy text with.
 *
 * Any output can hold one, a file shown with `cat` included, so:
 *
 * - It only writes. A program that asks what is on the clipboard gets no
 *   answer, and one that sends nothing, which clears it elsewhere, clears
 *   nothing here.
 * - Only UTF-8 text in strict base64 counts, up to `MAX_ENCODED`. Anything
 *   else is ignored, and the output after it is drawn as usual.
 * - The clipboard is written at most every `GAP_MS`, with the latest copy.
 *
 * Which output may copy at all is the pane's to say: `TerminalView` for the
 * panes its window is showing, and `framePlayer` for output that is not old.
 */

import { copyFromTerminal } from "./api";

/** The most base64 one copy may be: 1.05 MB of text. */
export const MAX_ENCODED = 1_400_000;

/** The least time between two writes, whichever panes they come from. */
export const GAP_MS = 250;

/** Ends a bracketed paste: what follows it is read as typed. */
const PASTE_END = "\x1b[201~";

/**
 * The text of one copy, `<where>;<base64>`, or nothing when it is not one.
 *
 * `where` names the X11 selections it is for. `c` is the clipboard and `s` the
 * one the terminal is set to use, which is also what an empty list means, as
 * tmux sends. A copy for the others alone, such as `p`, what the mouse last
 * selected, is not for the clipboard, and the Mac has nowhere else to put it.
 */
export function copiedText(data: string): string | undefined {
  const split = data.indexOf(";");
  const where = data.slice(0, split);
  const encoded = data.slice(split + 1);
  if (split < 0 || !/^(?:[pq0-7]*[cs][cpqs0-7]*)?$/.test(where)) return;
  if (encoded.length > MAX_ENCODED || encoded.length % 4 !== 0) return;
  // A read, `?`, stops here, as does an empty copy.
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return;
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return;
  }
  // Pasted back, the rest would run as if it had been typed.
  return text.includes(PASTE_END) ? undefined : text;
}

/**
 * Writes the copies it is given one at a time, `GAP_MS` apart. Copies that
 * come faster replace the one waiting, so the last always gets there and a
 * flood of them costs no more than a few writes a second.
 */
export function clipboardWriter(
  write: (text: string) => Promise<unknown>,
): (text: string) => void {
  let waiting: string | undefined;
  let writing = false;
  const drain = async () => {
    writing = true;
    while (waiting !== undefined) {
      const text = waiting;
      waiting = undefined;
      try {
        await write(text);
      } catch {
        // The program is told nothing either way, so neither is the person.
      }
      await new Promise((done) => setTimeout(done, GAP_MS));
    }
    writing = false;
  };
  return (text) => {
    waiting = text;
    if (!writing) void drain();
  };
}

/** One for every pane: they share one clipboard. */
const writeClipboard = clipboardWriter(copyFromTerminal);

/** Copies what a program sent, if it is a copy. */
export function copyFromProgram(data: string): void {
  const text = copiedText(data);
  if (text !== undefined) writeClipboard(text);
}
