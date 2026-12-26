/**
 * Files dropped on a pane, and images pasted into one (LC-309v 8).
 *
 * WebKit shows the page a file's name and never its path, so Rust answers for
 * what was just dropped or is on the clipboard, with paths already escaped for
 * the shell (`terminal/files.rs`). They go in as a paste: at the cursor, and
 * without Return.
 *
 * A paste with text of its own goes in as that text. A spreadsheet copies its
 * cells as text and as a picture of them, and the text is what a terminal is
 * for. The one text that gives way is an image's own web address,
 * which some apps copy with it. Rust says whether that is what it is.
 */

import { readDroppedFiles, readPastedFiles } from "./api";
import { carriesFiles } from "./dropGuard";
import { normalizeError } from "./errors";
import { useMutationStore } from "./mutations";

/** The part of a pane that files go into. */
export interface FilePane {
  /** False once its shell has ended, when there is nothing to type into. */
  takes(): boolean;
  /** Pastes the text into the shell. */
  insert(text: string): void;
  focus(): void;
}

/** Whether text on the clipboard may be no more than an image's address. */
export function mayBeImage(text: string): boolean {
  return text === "" || /^https?:\/\/\S+$/i.test(text.trim());
}

/**
 * Text that is safe to paste. xterm sends a paste as it is, between marks that
 * tell the shell not to run it, and two characters in it can end that early:
 * ESC, which can spell the closing mark, and ⌃C, which stops zsh reading. A
 * line after either one runs at once (LC-313c). So every control character but
 * tab and the line ends is shown as its picture, such as ␛, or as � where it
 * has none, and not sent.
 */
export function pasteable(text: string): string {
  return text.replace(/[^\P{Cc}\t\n\r]/gu, (control) => {
    const code = control.charCodeAt(0);
    if (code < 0x20) return String.fromCharCode(0x2400 + code);
    return code === 0x7f ? "\u2421" : "\ufffd";
  });
}

/** `otherwise` goes in when there is nothing to read. */
async function insert(
  read: () => Promise<string | null>,
  pane: FilePane,
  otherwise = "",
): Promise<void> {
  if (!pane.takes()) return;
  try {
    const text = (await read()) || otherwise;
    if (text && pane.takes()) pane.insert(text);
  } catch (error) {
    useMutationStore
      .getState()
      .raise({ message: normalizeError(error).message, tone: "danger" });
  }
}

/**
 * The menu's _Paste_ and ⌘V, for a clipboard whose `text` `mayBeImage`. The
 * text goes in after all when the clipboard holds no image of that address.
 */
export function pasteFiles(pane: FilePane, text: string): Promise<void> {
  return insert(readPastedFiles, pane, text);
}

/**
 * Takes the files dropped on `area` and everything pasted in it, ahead of
 * xterm, whose own paste sends text as it is. Returns the function that stops it.
 */
export function takeFiles(area: HTMLElement, pane: FilePane): () => void {
  // ⌘F's field floats over the pane, and is a field like any other.
  const inField = (event: Event) => event.target instanceof HTMLInputElement;
  const over = (event: DragEvent) => {
    if (!carriesFiles(event.dataTransfer) || inField(event)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = pane.takes() ? "copy" : "none";
    }
  };
  const drop = (event: DragEvent) => {
    if (!carriesFiles(event.dataTransfer) || inField(event)) return;
    event.preventDefault();
    if (!pane.takes()) return;
    pane.focus();
    void insert(readDroppedFiles, pane);
  };
  const paste = (event: ClipboardEvent) => {
    const data = event.clipboardData;
    if (!data || inField(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const text = data.getData("text/plain");
    if (carriesFiles(data) && mayBeImage(text)) void pasteFiles(pane, text);
    else if (text) pane.insert(text);
  };
  area.addEventListener("dragover", over);
  area.addEventListener("drop", drop);
  // xterm answers a paste on its textarea, below this.
  area.addEventListener("paste", paste, { capture: true });
  return () => {
    area.removeEventListener("dragover", over);
    area.removeEventListener("drop", drop);
    area.removeEventListener("paste", paste, { capture: true });
  };
}
