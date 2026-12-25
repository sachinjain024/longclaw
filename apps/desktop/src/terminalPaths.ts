/**
 * File paths in a pane that ⌘-click opens (LC-309v 11).
 *
 * This finds the text that could be a path and where it is on screen. Rust
 * says which of them are files, and opens them (`terminal/file_links.rs`).
 *
 * xterm asks every kind of link about a line as the pointer comes to it, and
 * shows none of them until all have answered, so this one answers at once.
 * Text that has yet to be looked up is given as a **stand-in**: a link that
 * shows nothing and does nothing, but that xterm asks about again when its row
 * is drawn. When the disk has answered, the pane is drawn again, and xterm asks
 * from where the pointer is and what the row says by then.
 *
 * xterm also asks again when the line under the pointer is redrawn. So one look
 * at the disk is asked for at a time, once the line has been the same for
 * 50 ms. What was found is good for two seconds. After that it still shows
 * while the disk is asked again, so a link does not come and go.
 */

import type { IBuffer, IBufferRange, ILink, ILinkProvider } from "@xterm/xterm";
import { linkActivator } from "./terminal";

/** A place in a file, from 1. */
export interface FilePosition {
  line: number;
  column?: number;
}

/** What a pane asks about the paths in it. */
export interface PaneFiles {
  /** Which of these are files or folders on this Mac, in order. */
  find(paths: string[]): Promise<boolean[]>;
  open(path: string, position?: FilePosition): void;
}

/** One reading of part of a line as a path: `text.slice(start, end)`. */
export interface PathReading {
  start: number;
  end: number;
  path: string;
  position?: FilePosition;
}

/** Rust's own limit, for one line of a pane (`file_links.rs`). */
const MAX_PATHS = 64;
const MAX_PATH = 1024;

/** `:42`, `:42:7`, `:42-50`, `(42)` or `(42,7)`, at the end or before a `:`. */
const POSITION =
  /(?::(\d{1,7})(?::(\d{1,7})|-\d{1,7})?|\((\d{1,7})(?:[,:](\d{1,7}))?\))(?=:|$)/;
/** The same after a closing quote. */
const AFTER_QUOTE =
  /^["'`](?::(\d{1,7})(?::(\d{1,7}))?|\((\d{1,7})(?:,(\d{1,7}))?\))/;

/**
 * A run with no space, quote, `<`, `>`, `|`, box drawing or prompt icon in it.
 * A backslash keeps the character after it, as the shell reads one.
 */
const TOKEN = /(?:\\.|[^\s"'`<>|\\\u2500-\u259f\ue000-\uf8ff])+/gu;
/** From one quote to the next of its kind; the lookahead lets them overlap. */
const QUOTED = /(?=(["'`])((?:(?!\1).)+)\1)/gu;

const PAIRS = ["()", "[]", "{}"];

const place = (match: RegExpMatchArray | null): FilePosition | undefined => {
  if (!match) return undefined;
  const [line, column] = [match[1] ?? match[3], match[2] ?? match[4]];
  return { line: Number(line), ...(column && { column: Number(column) }) };
};

/** Whether text is worth asking about: a word alone is not, `Makefile:3` is. */
const mayBePath = ({ path, position }: PathReading): boolean =>
  path.length <= MAX_PATH &&
  /[\p{L}\p{N}]/u.test(path) &&
  (/\/|^\.\w|[^.]\.[\p{L}\p{N}]/u.test(path) ||
    (position !== undefined && /\p{L}/u.test(path)));

/** Leaves off the punctuation and brackets a sentence puts around a path. */
function bare(text: string): { from: number; to: number } {
  let [from, to] = [0, text.length];
  // Text is any program's: a page of brackets must not hold the window up.
  for (let round = 0; round < 8; round += 1) {
    const inner = text.slice(from, to);
    const stop = /[.,;:!?…]+$/u.exec(inner);
    if (stop && stop.index > 0) {
      to -= stop[0].length;
      continue;
    }
    const [starts, ends] = PAIRS.reduce(
      ([starts, ends], [open, close]) => {
        // How many of the pair are open after each character.
        let depth = 0;
        const depths = [...inner].map(
          (char) => (depth += Number(char === open) - Number(char === close)),
        );
        const [first, last] = [inner[0] === open, inner.endsWith(close)];
        // One pair around the whole: open until the last character.
        const around =
          first &&
          last &&
          depth === 0 &&
          depths.indexOf(0) === depths.length - 1;
        return [
          starts || around || (first && depth > 0),
          ends || around || (last && depth < 0),
        ];
      },
      [false, false],
    );
    if (!starts && !ends) break;
    from += Number(starts);
    to -= Number(ends);
  }
  return { from, to };
}

/**
 * Every way to read a path in a line, best first: quoted names, which may have
 * spaces, and then the rest from left to right. Readings can overlap.
 */
export function pathsIn(text: string): PathReading[] {
  const readings: PathReading[] = [];
  const add = (reading: PathReading) => {
    if (!mayBePath(reading)) return;
    readings.push(reading);
    // `git diff` names the two sides of a file so.
    if (/^[ab]\//.test(reading.path))
      readings.push({ ...reading, path: reading.path.slice(2) });
  };

  for (const match of text.matchAll(QUOTED)) {
    const path = match[2];
    if (!/\s/.test(path) || path !== path.trim() || path.includes("://"))
      continue;
    const start = match.index + 1;
    const end = start + path.length;
    const after = AFTER_QUOTE.exec(text.slice(end, end + 20));
    add({
      start,
      end: end + (after?.[0].length ?? 0),
      path,
      position: place(after),
    });
  }

  for (const match of text.matchAll(TOKEN)) {
    const token = match[0];
    // A web address is the web links' own.
    if (token.includes("://") || token.length > 2 * MAX_PATH) continue;
    const { from, to } = bare(token);
    const start = match.index + from;
    const inner = token.slice(from, to);
    const read = (length: number, end: number, position?: FilePosition) =>
      add({
        start,
        end: start + end,
        path: inner.slice(0, length).replace(/\\(.)/gu, "$1"),
        position,
      });

    const found = POSITION.exec(inner);
    const after =
      to === token.length
        ? AFTER_QUOTE.exec(text.slice(match.index + to, match.index + to + 20))
        : null;
    if (found && found.index > 0)
      read(found.index, found.index + found[0].length, place(found));
    else
      read(inner.length, inner.length + (after?.[0].length ?? 0), place(after));
    // `grep` puts what it found straight after the name.
    const colon = inner.indexOf(":");
    if (colon > 0 && colon !== found?.index) read(colon, colon);
  }
  return readings;
}

/** A line as the program wrote it, and the cell each of its characters is in. */
export interface WrittenLine {
  text: string;
  cells: { x: number; y: number; width: number }[];
}

/** How many cells to either side of the asked row a wrapped line is read for. */
const REACH = 2048;

/** The whole line that row `y` is part of, across the rows it wraps over. */
export function lineAt(buffer: IBuffer, y: number): WrittenLine {
  const line: WrittenLine = { text: "", cells: [] };
  const width = buffer.getLine(y)?.length;
  if (!width) return line;
  const rows = Math.ceil(REACH / width);
  let top = y;
  while (top > 0 && y - top < rows && buffer.getLine(top)?.isWrapped) top -= 1;
  const cell = buffer.getNullCell();
  for (let row = top; row <= y + rows; row += 1) {
    const cells = buffer.getLine(row);
    if (!cells || (row > top && !cells.isWrapped)) break;
    for (let x = 0; x < cells.length; x += 1) {
      cells.getCell(x, cell);
      const wide = cell.getWidth();
      // The second half of a wide character.
      if (wide === 0) continue;
      const chars = cell.getChars();
      // A wide character that did not fit left this cell empty and went to
      // the next row.
      if (!chars && x === cells.length - 1) {
        const next = buffer.getLine(row + 1);
        if (next?.isWrapped && next.getCell(0)?.getWidth() === 2) continue;
      }
      line.text += chars || " ";
      for (let i = 0; i < (chars.length || 1); i += 1)
        line.cells.push({ x, y: row, width: wide });
    }
  }
  return line;
}

/** xterm's range for part of a line: from 1, with its last cell in it. */
function rangeOf(
  { cells }: WrittenLine,
  from: number,
  to: number,
): IBufferRange {
  const [first, last] = [cells[from], cells[to - 1]];
  return {
    start: { x: first.x + 1, y: first.y + 1 },
    end: { x: last.x + last.width, y: last.y + 1 },
  };
}

/** The part of a range on row `y`. */
function onlyRow(range: IBufferRange, y: number, width: number): IBufferRange {
  return {
    start: range.start.y < y ? { x: 1, y } : range.start,
    end: range.end.y > y ? { x: width, y } : range.end,
  };
}

/** The runs of cells that some reading covers, each once. */
function spans(readings: PathReading[]): { start: number; end: number }[] {
  const merged: { start: number; end: number }[] = [];
  for (const { start, end } of [...readings].sort(
    (a, b) => a.start - b.start,
  )) {
    const last = merged.at(-1);
    if (last && start < last.end) last.end = Math.max(last.end, end);
    else merged.push({ start, end });
  }
  return merged;
}

/** How long a line stays the same before the disk is asked. */
export const SETTLE_MS = 50;
/** How long an answer is used before the disk is asked again. */
export const FRESH_MS = 2_000;

/** The part of xterm this reads and has drawn again. */
export interface PathScreen {
  buffer(): IBuffer;
  /** Draws every row again, after which xterm asks for links again. */
  redraw(): void;
}

/** The pane's file links. `dispose` drops a question still out. */
export function filePathLinks(
  screen: PathScreen,
  files: PaneFiles,
): ILinkProvider & { dispose(): void } {
  let asking: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> = Promise.resolve();
  let known: { key: string; at: number; found: Set<string> } | undefined;
  /** The question that the link or stand-in under the pointer came from. */
  let hovered: string | undefined;

  const isKnown = (key: string) =>
    known?.key === key && Date.now() - known.at < FRESH_MS;

  /** What row `y` says now, and the question it comes to. */
  const read = (y: number) => {
    const line = lineAt(screen.buffer(), y - 1);
    const onRow = ({ start, end }: { start: number; end: number }) => {
      const range = rangeOf(line, start, end);
      return range.start.y <= y && range.end.y >= y;
    };
    const readings = pathsIn(line.text).filter(onRow);
    const paths = [...new Set(readings.map(({ path }) => path))].slice(
      0,
      MAX_PATHS,
    );
    return { line, readings, paths, key: paths.join("\0") };
  };

  const ask = (key: string, paths: string[]) => {
    // A line drawn many times a second is still asked about.
    if (asking === key) return;
    asking = key;
    clearTimeout(timer);
    timer = setTimeout(() => {
      running = running.then(async () => {
        // The pointer, or the line, has moved on.
        if (asking !== key) return;
        // A host that will not answer leaves the text as text.
        const exists = await files.find(paths).catch(() => []);
        if (asking !== key) return;
        asking = undefined;
        const found = new Set(paths.filter((_, index) => exists[index]));
        const before = known?.key === key ? known.found : new Set<string>();
        known = { key, at: Date.now(), found };
        const changed =
          found.size !== before.size || [...found].some((p) => !before.has(p));
        if (changed && hovered === key) screen.redraw();
      });
    }, SETTLE_MS);
  };

  return {
    provideLinks(y, callback) {
      const { line, readings, paths, key } = read(y);
      hovered = undefined;
      if (paths.length === 0) {
        asking = undefined;
        return callback(undefined);
      }
      const leave = () => {
        hovered = undefined;
      };

      const found = known?.key === key ? known.found : new Set<string>();
      const chosen: PathReading[] = [];
      const isFree = ({ start, end }: PathReading) =>
        chosen.every((l) => end <= l.start || start >= l.end);
      for (const reading of readings) {
        if (found.has(reading.path) && isFree(reading)) chosen.push(reading);
      }
      const links: ILink[] = chosen.map(({ start, end, path, position }) => {
        const text = line.text.slice(start, end);
        // xterm keeps a line's links while the pointer is on its row, so the
        // row may be written over by now, and what a link opens has to be what
        // the row says when it is clicked.
        const isThere = () => {
          const now = read(y);
          return (
            now.line.text.slice(start, end) === text &&
            now.readings.some(
              (reading) =>
                reading.start === start &&
                reading.end === end &&
                reading.path === path,
            )
          );
        };
        return {
          range: rangeOf(line, start, end),
          text,
          activate: linkActivator(() => {
            if (isThere()) files.open(path, position);
          }),
          hover: () => {
            hovered = key;
            if (!isThere()) screen.redraw();
          },
          leave,
        };
      });

      if (!isKnown(key)) {
        ask(key, paths);
        const width = screen.buffer().getLine(y - 1)?.length ?? 1;
        for (const { start, end } of spans(readings.filter(isFree))) {
          links.push({
            // One row of it: xterm asks again only about a link that is
            // wholly in view.
            range: onlyRow(rangeOf(line, start, end), y, width),
            text: line.text.slice(start, end),
            decorations: { underline: false, pointerCursor: false },
            activate: () => {},
            hover: () => {
              hovered = key;
              // Kept in the same way, and an answer may be in by now.
              const answered = known?.key === key && known.found !== found;
              if (
                read(y).line.text !== line.text ||
                (answered && known?.found.size)
              )
                screen.redraw();
              else if (!isKnown(key)) ask(key, paths);
            },
            leave,
          });
        }
      }
      callback(links.length > 0 ? links : undefined);
    },
    dispose() {
      asking = undefined;
      hovered = undefined;
      clearTimeout(timer);
    },
  };
}
