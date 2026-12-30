import { describe, expect, it } from "vitest";
import styles from "./styles.css?raw";

/**
 * The theme picker's rules are Longshell's file, `@longshell/theme/styles.css`
 * (LC-319p 1.3b), and LongClaw's `styles.css` does not import it: an `@import`
 * there would move every line of a file that is cited by line. So each entry
 * point imports both, the package's first, so that a rule of LongClaw's wins a
 * tie.
 *
 * Nothing else would notice an entry point that left it out. The picker would
 * be drawn with no styles — a bare fieldset of radio buttons — and every test
 * that finds it by role would still pass.
 *
 * An entry point is found by what makes it one here: it imports `styles.css`.
 * The scripts of `src` and of `perf` are read, at the top of each folder,
 * which is where every one of them is.
 */
const sources = import.meta.glob<string>(
  ["./*.{ts,tsx}", "../perf/*.{ts,tsx}", "!./*.test.{ts,tsx}"],
  { query: "?raw", import: "default", eager: true },
);

const THEME_STYLES = /^import "@longshell\/theme\/styles\.css";$/m;
const APP_STYLES = /^import "(?:\.\/|\.\.\/src\/)styles\.css";$/m;

const entryPoints = Object.entries(sources)
  .filter(([, source]) => APP_STYLES.test(source))
  .map(([path, source]) => ({
    path: path.startsWith("../") ? path.slice(3) : `src/${path.slice(2)}`,
    source,
  }))
  .sort((a, b) => a.path.localeCompare(b.path));

describe("the theme package's stylesheet", () => {
  it("is looked for in every entry point there is", () => {
    // A new one belongs in this list, with the import the next test asks for.
    expect(entryPoints.map((entry) => entry.path)).toEqual([
      "perf/main.tsx",
      "perf/terminal-trace.tsx",
      "perf/terminal.tsx",
      "src/main.tsx",
    ]);
  });

  it.each(entryPoints)(
    "is imported by $path, before LongClaw's own",
    ({ path, source }) => {
      const theme = source.search(THEME_STYLES);
      const own = source.search(APP_STYLES);

      expect(theme, `${path} does not import it`).toBeGreaterThan(-1);
      expect(theme, `${path} imports it after styles.css`).toBeLessThan(own);
    },
  );

  it("is not imported by styles.css, whose lines are cited by number", () => {
    expect(styles).not.toMatch(/@import\s+["'][^"']*@longshell\//);
  });
});
