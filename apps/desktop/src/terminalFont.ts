/**
 * The terminal's font and size (LC-309v 7): what may be chosen, and the
 * `font-family` a pane draws with. The choice is this Mac's and is kept by
 * `devicePreferences.ts`; the default is the `terminal` type tokens.
 *
 * A chosen font goes before the default list and never replaces it, so the
 * bundled icon font stays behind every choice, and a font that is missing
 * falls through to the default.
 */

/** The `terminal` type token's size, which a choice of nothing means. */
export const TERMINAL_SIZE_DEFAULT = 14;
/** Whole CSS pixels at actual size. App zoom multiplies them. */
export const TERMINAL_SIZE_MIN = 8;
export const TERMINAL_SIZE_MAX = 32;
export const TERMINAL_FAMILY_MAX = 100;

/** What was chosen. Absent is the default. */
export interface TerminalFont {
  family?: string;
  size?: number;
}

/** One family's name, as a person typed it. It is quoted wherever it is used,
 *  so all it may not hold is what no name does: control characters. */
export function isTerminalFamily(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= TERMINAL_FAMILY_MAX &&
    value !== "" &&
    value === value.trim() &&
    !/\p{C}/u.test(value)
  );
}

/**
 * The family in what was typed or pasted. A name copied from a page can bring
 * characters nobody sees: a hard space is a space, and the rest are dropped.
 */
export function cleanFamily(typed: string): string {
  return typed
    .replace(/[\t\r\n\u00a0]+/g, " ")
    .replace(/\p{C}/gu, "")
    .trim();
}

export function isTerminalSize(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= TERMINAL_SIZE_MIN &&
    (value as number) <= TERMINAL_SIZE_MAX
  );
}

/** A family's name as a CSS string, whatever is in it. */
export function quoteFamily(family: string): string {
  return `"${family.replace(/["\\]/g, "\\$&")}"`;
}

/** How wide `text` is drawn in a CSS `font`. */
export type MeasureText = (font: string, text: string) => number;

let canvas: CanvasRenderingContext2D | null | undefined;
const measureOnCanvas = (): MeasureText | undefined => {
  canvas ??= document.createElement("canvas").getContext("2d");
  const context = canvas;
  if (!context) return undefined;
  return (font, text) => {
    context.font = font;
    return context.measureText(text).width;
  };
};

/** Why a terminal cannot draw with a font. */
export type FontProblem = "missing" | "proportional";

/**
 * What is wrong with `family` for a terminal, or `undefined`.
 *
 * WebKit answers `document.fonts.check` with true for a font that does not
 * exist, so the text is measured instead: a missing family takes the width of
 * whichever family follows it, and an installed one has its own after both.
 * A web font counts once it is loaded.
 */
export function fontProblem(
  family: string,
  measure = measureOnCanvas(),
): FontProblem | undefined {
  // Nothing to measure with: the CSS fallback still covers a missing font.
  if (!measure) return undefined;
  const width = (text: string, after: string) =>
    measure(`100px ${quoteFamily(family)}, ${after}`, text);
  const differ = (a: number, b: number) => Math.abs(a - b) > 0.5;
  if (differ(width("iiiiMMMM", "monospace"), width("iiiiMMMM", "serif")))
    return "missing";
  if (differ(width("iiii", "monospace"), width("MMMM", "monospace")))
    return "proportional";
  return undefined;
}

/** `chosen` before the default list, or the default alone where it is no use:
 *  a proportional font does not fit a grid of equal cells. */
export function terminalFamily(
  chosen: string | undefined,
  defaults: string,
  problem = fontProblem,
): string {
  return chosen === undefined || problem(chosen)
    ? defaults
    : `${quoteFamily(chosen)}, ${defaults}`;
}

/** The default's name: the first of the list that is on this Mac. */
export function defaultFontName(problem = fontProblem): string {
  const names = getComputedStyle(document.documentElement)
    .getPropertyValue("--lc-font-terminal")
    .split(",")
    .map((name) => name.trim().replace(/^"|"$/g, ""));
  // Menlo is on every Mac.
  return names.find((name) => name && !problem(name)) ?? "Menlo";
}

/** Loads the faces of a family the app itself bundles, such as JetBrains Mono.
 *  An installed font needs none of it and settles at once. */
export async function loadFamily(family: string): Promise<void> {
  const fonts = document.fonts as FontFaceSet | undefined;
  await Promise.allSettled(
    ["500", "700"].map((weight) =>
      fonts?.load(`${weight} 14px ${quoteFamily(family)}`),
    ),
  );
}
