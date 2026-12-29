#!/usr/bin/env node
/**
 * Generates design-tokens.css from LongClaw's tokens and Longshell's base.
 *
 * The build itself is Longshell's (`@longshell/theme/tokens`, LC-319p 1.3a):
 * it merges `design-tokens.json` with the base tokens and stops on a gap, an
 * unmarked override or a faint pair, naming each. What is added here is in
 * `tokens.mjs`: the `--lc-` aliases and the pulse's keyframes.
 *
 * Output contract (see also $meta.contract in the JSON):
 *   - Static tokens (type, space, size, radius, border, motion, z, and the
 *     terminal's palette, which is one dark theme whatever the appearance)
 *     live on :root.
 *   - Appearance tokens live on [data-theme="light|dark"]. The agent accent is
 *     one of them: it is the same in every preset.
 *   - A preset's accent lives on [data-theme][data-lc-theme] compound blocks.
 *   - Every soft/hover/ring/rail accent variant is DERIVED once via
 *     color-mix(in oklab, …), so a theme preset supplies only its accent
 *     values — switching theme or appearance swaps tokens and nothing else.
 *   - A base token is `--ls-<name>`, and is followed in the same block by
 *     `--lc-<name>: var(--ls-<name>)`, so the stylesheet keeps its names.
 *   - :root carries light/indigo fallbacks so a bare document still renders.
 *
 * Usage: node tokens/build.mjs
 */

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildLongClawTokens, stylesheet } from "./tokens.mjs";

const here = dirname(fileURLToPath(import.meta.url));

let build;
try {
  build = buildLongClawTokens();
} catch (error) {
  if (error.name !== "TokenBuildError") throw error;
  console.error(error.message);
  process.exit(1);
}

const css = stylesheet(build);
writeFileSync(join(here, "design-tokens.css"), css);
console.log(
  `wrote design-tokens.css (${css.split("\n").length} lines, ${build.presets.length} themes × 2 appearances, ${build.checks.length} contrast pairs)`,
);
