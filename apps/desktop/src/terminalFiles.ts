/**
 * Files dropped on a pane, and images pasted into one (LC-309v 8).
 *
 * WebKit shows the page a file's name and never its path, so Rust answers for
 * what was just dropped or is on the clipboard, with paths already escaped for
 * the shell (`terminal/files.rs`). They go in as a paste: at the cursor, and
 * without Return.
 *
 * A paste that carries any text is xterm's, as it always was. A spreadsheet
 * copies its cells as text and as a picture of them, and the text is what a
 * terminal is for.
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

async function insert(
  read: () => Promise<string | null>,
  pane: FilePane,
): Promise<void> {
  if (!pane.takes()) return;
  try {
    const text = await read();
    if (text && pane.takes()) pane.insert(text);
  } catch (error) {
    useMutationStore
      .getState()
      .raise({ message: normalizeError(error).message, tone: "danger" });
  }
}

/** The menu's _Paste_ and ⌘V, once the clipboard is known to hold no text. */
export function pasteFiles(pane: FilePane): Promise<void> {
  return insert(readPastedFiles, pane);
}

/**
 * Takes the files dropped on `area` and the images pasted in it, ahead of
 * xterm. Returns the function that stops it.
 */
export function takeFiles(area: HTMLElement, pane: FilePane): () => void {
  // ⌘F's field floats over the pane, and is a field like any other.
  const inField = (event: Event) => event.target instanceof HTMLInputElement;
  const over = (event: DragEvent) => {
    if (!carriesFiles(event) || inField(event)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = pane.takes() ? "copy" : "none";
    }
  };
  const drop = (event: DragEvent) => {
    if (!carriesFiles(event) || inField(event)) return;
    event.preventDefault();
    if (!pane.takes()) return;
    pane.focus();
    void insert(readDroppedFiles, pane);
  };
  const paste = (event: ClipboardEvent) => {
    const data = event.clipboardData;
    if (
      inField(event) ||
      !data?.types.includes("Files") ||
      data.getData("text/plain")
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    void pasteFiles(pane);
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
