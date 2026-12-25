// @vitest-environment jsdom
/** The terminal's font (LC-309v 7). What WebKit measures is `npm run
 *  matrix`'s; these say what is made of it. */
import { expect, it } from "vitest";
import designTokens from "./tokens/design-tokens.json";
import {
  cleanFamily,
  fontProblem,
  isTerminalFamily,
  isTerminalSize,
  quoteFamily,
  TERMINAL_SIZE_DEFAULT,
  terminalFamily,
  type MeasureText,
} from "./terminalFont";

const DEFAULTS = '"SF Mono", Menlo, "Symbols Nerd Font Mono", monospace';

/** Measures as a browser with these fonts would: the first it has decides. */
const having =
  (fonts: Record<string, { i: number; M: number }>): MeasureText =>
  (font, text) => {
    const all: typeof fonts = {
      ...fonts,
      monospace: { i: 60, M: 60 },
      serif: { i: 28, M: 89 },
    };
    const family = font
      .slice(font.indexOf(" ") + 1)
      .split(", ")
      .map((name) => name.replaceAll('"', ""))
      .find((name) => name in all)!;
    return [...text].reduce(
      (width, letter) => width + all[family][letter as "i" | "M"],
      0,
    );
  };

it("defaults to the size the type token says", () => {
  expect(TERMINAL_SIZE_DEFAULT).toBe(designTokens.type.terminal.size);
});

it("takes any name but an empty, padded, long or unprintable one", () => {
  for (const name of ["Menlo", 'Odd "name"', "源ノ角ゴシック Code", "3270"])
    expect(isTerminalFamily(name), name).toBe(true);
  for (const name of [
    "",
    " Menlo",
    "Men\nlo",
    "Men\u0000lo",
    "a".repeat(101),
    14,
    null,
    ["Menlo"],
  ])
    expect(isTerminalFamily(name), JSON.stringify(name)).toBe(false);
});

it("drops the characters nobody sees from a pasted name", () => {
  expect(cleanFamily("Menlo\u200b")).toBe("Menlo");
  expect(cleanFamily("\ufeff Fira\u00a0Code\n")).toBe("Fira Code");
  expect(cleanFamily("源ノ角ゴシック Code")).toBe("源ノ角ゴシック Code");
  expect(cleanFamily("\u200b")).toBe("");
});

it("takes whole sizes from 8 to 32", () => {
  expect([8, 14, 32].every(isTerminalSize)).toBe(true);
  for (const size of [7, 33, 14.5, "14", NaN, Infinity, null])
    expect(isTerminalSize(size), String(size)).toBe(false);
});

it("quotes a name so that it can only be one string", () => {
  expect(quoteFamily("Fira Code")).toBe('"Fira Code"');
  expect(quoteFamily('a"; } b\\')).toBe('"a\\"; } b\\\\"');
});

it("tells a missing font and a proportional one from a monospaced one", () => {
  const measure = having({
    "Fira Code": { i: 60, M: 60 },
    Wide: { i: 72, M: 72 },
    Helvetica: { i: 22, M: 83 },
  });
  expect(fontProblem("Fira Code", measure)).toBeUndefined();
  expect(fontProblem("Wide", measure)).toBeUndefined();
  expect(fontProblem("Helvetica", measure)).toBe("proportional");
  expect(fontProblem("No Such Font", measure)).toBe("missing");
});

it("puts a font it can use before the defaults, icons included", () => {
  expect(terminalFamily("Fira Code", DEFAULTS, () => undefined)).toBe(
    `"Fira Code", ${DEFAULTS}`,
  );
  expect(terminalFamily("Helvetica", DEFAULTS, () => "proportional")).toBe(
    DEFAULTS,
  );
  expect(terminalFamily("Nope", DEFAULTS, () => "missing")).toBe(DEFAULTS);
  expect(terminalFamily(undefined, DEFAULTS)).toBe(DEFAULTS);
});
