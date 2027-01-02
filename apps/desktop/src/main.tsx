import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { restoreDevicePreferences } from "./devicePreferences";
import { guardDrops } from "./dropGuard";
import { followKeyboardLayout } from "./optionAsAlt";
import { installZoom, restoreZoom } from "./zoom";
// The theme picker's and its swatch's rules are Longshell's (LC-319p 1.3b).
// Before LongClaw's own, so that a rule of LongClaw's wins a tie.
import "@longshell/theme/styles.css";
import "@longshell/updater/styles.css";
import "./styles.css";

// Before the first render, not after it: the appearance is stamped on the root
// and the open project is chosen from what this reads, so a document that
// arrives a tick late is a flash of the wrong theme and a frame of the wrong
// project (`devicePreferences.ts`). It resolves whatever the host answers, so
// nothing here can keep the window from coming up.
await restoreDevicePreferences();
// The zoom is the same kind of fact and the same kind of flash: a first frame
// at 100% that jumps to the remembered 150% (LC-258c). It reads the level the
// line above restored, so it has to come after it.
await restoreZoom();
installZoom();
guardDrops();
// Whether ⌥ is Alt in a terminal under this keyboard layout (LC-309v).
void followKeyboardLayout();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
// Throwaway commit 1 for LC-339y run 4; never merged.
// Throwaway commit 2 for LC-339y run 4; never merged.
