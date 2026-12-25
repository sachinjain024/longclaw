/**
 * Keeps a dropped file or link from replacing the app (LC-309v 8). WebKit
 * opens one that lands where nothing took it, and the window has no way back.
 *
 * It listens at the window, after everything that takes a drop has. A field
 * keeps what WebKit does there, which is to put the text in it.
 */

/** Whether a drag or a clipboard holds files. */
export function carriesFiles(data: DataTransfer | null): boolean {
  return Array.from(data?.types ?? []).includes("Files");
}

function refuse(event: DragEvent) {
  if (event.defaultPrevented) return;
  const link = event.dataTransfer?.types.includes("text/uri-list");
  if (!carriesFiles(event.dataTransfer) && !link) return;
  if (event.target instanceof Element && event.target.matches(":read-write")) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
}

/** Returns the function that takes it off again. */
export function guardDrops(): () => void {
  window.addEventListener("dragover", refuse);
  window.addEventListener("drop", refuse);
  return () => {
    window.removeEventListener("dragover", refuse);
    window.removeEventListener("drop", refuse);
  };
}
