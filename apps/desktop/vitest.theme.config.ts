import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));
const theme = resolve(here, "../../packages/longshell-theme");

/**
 * Runs `@longshell/theme`'s component tests (LC-319p 1.3b).
 *
 * The tests are the package's and live in it, since they leave with it. What
 * they need to run — React, a DOM, Testing Library and Vitest — the package
 * does not install: it has no `node_modules` here, and a second copy of React
 * beside LongClaw's would break every hook the picker uses. So they run from
 * here, on LongClaw's copies. `dedupe` is what points an import written in a
 * file under `packages/` at this folder's `node_modules`.
 *
 * The package's other tests need no DOM and run under `node --test`.
 */
export default defineConfig({
  resolve: {
    dedupe: ["react", "react-dom", "@testing-library/react", "vitest"],
  },
  server: {
    fs: { allow: [here, theme] },
  },
  test: {
    dir: theme,
    include: ["tests/dom/**/*.test.js"],
  },
});
