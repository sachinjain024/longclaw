import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));
const updater = resolve(here, "../../packages/longshell-updater");

/**
 * Runs `@longshell/updater`'s component tests (LC-319p 1.4c), the way
 * `vitest.theme.config.ts` runs the theme package's and for the same reason:
 * the tests are the package's and live in it, and what they need to run —
 * React, a DOM, Testing Library and Vitest — is LongClaw's copy, since a
 * second copy of React would break every hook the pane uses.
 *
 * The package's other tests need no DOM and run under `node --test`.
 */
export default defineConfig({
  resolve: {
    dedupe: ["react", "react-dom", "@testing-library/react", "vitest"],
  },
  server: {
    fs: { allow: [here, updater] },
  },
  test: {
    dir: updater,
    include: ["tests/dom/**/*.test.js"],
  },
});
