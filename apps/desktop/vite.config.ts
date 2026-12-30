import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { frozenPrototype } from "./frozenPrototype";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [frozenPrototype(), react()],
  clearScreen: false,
  // `@longshell/theme` is linked from `packages/`, outside this folder, and
  // has no `node_modules` of its own. Its import of React has to resolve to
  // the copy here: from its own path there is none to find, and a second copy
  // would break every hook in its picker (LC-319p 1.3b).
  resolve: {
    dedupe: ["react", "react-dom"],
  },
  // Each suite still declares its own environment with a `@vitest-environment`
  // pragma; this is only what the environment itself fails to provide.
  test: {
    setupFiles: ["./src/testSetup.ts"],
  },
  server: {
    host: host || false,
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
