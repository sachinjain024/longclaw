import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { frozenPrototype } from "../frozenPrototype";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Builds the board harness as a plain web page: the app's own bundle with the
 * three Tauri modules swapped for stubs. Production React, because a development
 * build double-renders under StrictMode and would measure work the product never
 * does.
 */
export default defineConfig({
  root: here,
  plugins: [frozenPrototype(), react()],
  resolve: {
    // As in `../vite.config.ts`: the linked `@longshell/theme` imports the
    // React that is installed here.
    dedupe: ["react", "react-dom"],
    alias: {
      "@tauri-apps/api/core": resolve(here, "stubs/core.ts"),
      "@tauri-apps/api/event": resolve(here, "stubs/event.ts"),
      "@tauri-apps/plugin-dialog": resolve(here, "stubs/dialog.ts"),
    },
  },
  build: {
    outDir: resolve(here, "../dist-perf"),
    emptyOutDir: true,
    // The board harness, one terminal pane for the matrix, and twenty for
    // `perf:terminal` (LC-291a).
    rollupOptions: {
      input: {
        main: resolve(here, "index.html"),
        terminal: resolve(here, "terminal.html"),
        terminalTrace: resolve(here, "terminal-trace.html"),
      },
    },
  },
  // Only for a preview started by hand: every harness passes its own `--port`,
  // because a fixed one is a port another checkout can already be serving on
  // (LC-157, `perf/preview-server.mjs`). `strictPort` is what keeps a busy 4173
  // from sliding quietly to 4174 here too.
  preview: {
    port: 4173,
    strictPort: true,
  },
});
