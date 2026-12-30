/**
 * The real `App`, mounted the way `src/main.tsx` mounts it, over stubbed Tauri
 * commands that serve a 5,000-ticket project. Everything above the IPC boundary
 * — the store, its fifteen subscriptions, the board — is the shipping code.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../src/App";
import { guardDrops } from "../src/dropGuard";
import { restoreDevicePreferences } from "../src/devicePreferences";
import { bridge } from "./bridge";
// As in `src/main.tsx`: the theme picker's rules, before LongClaw's own.
import "@longshell/theme/styles.css";
import "@longshell/updater/styles.css";
import "../src/styles.css";

window.__longclawPerf = bridge;

// `src/main.tsx` awaits this before it renders, and the harness measures what
// the app does rather than what the harness does: a first render that skipped
// it would be one this app never performs.
await restoreDevicePreferences();
guardDrops();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
