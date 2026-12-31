// The window shows the saved note and saves a new one, says what the launch
// gave back of where it was left, and zooms its page. The window package
// holds the calls to the window plugin.
//
// Every string a person reads is in COPY, so the words can be read in one
// place.

import { ZOOM_ACTUAL_SIZE, createWindowCalls } from "./window/index.js";

const COPY = {
  empty: "No note saved yet.",
  loaded: "This is the saved note.",
  saving: "Saving…",
  saved: "Saved.",
  // What the launch restored of the window, under "This window".
  windowFirst:
    "Nothing was saved for this window, so it opened at its usual size.",
  windowBack: "It came back at the size and place it was left.",
  windowBackMaximized: "It came back maximized, as it was left.",
  windowSizeOnly:
    "It came back at the size it was left. This system chooses where a window opens.",
  windowDisplayGone:
    "The display it was left on is not connected, so it opened on this one.",
  windowUnknown: "What was restored could not be read.",
  // The size the page is drawn at, under "Zoom". The buttons' words are in
  // index.html, and the menu items' words are the window plugin's.
  zoomLevel: (level) => `The page is drawn at ${level}%.`,
};

/** The sentence for what the window plugin says the launch restored. */
function restoredSentence(restored) {
  if (!restored) return COPY.windowUnknown;
  if (restored.saved === "displayGone") return COPY.windowDisplayGone;
  if (restored.saved !== "restored") return COPY.windowFirst;
  if (!restored.position) return COPY.windowSizeOnly;
  return restored.maximized ? COPY.windowBackMaximized : COPY.windowBack;
}

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const windowCalls = createWindowCalls({ invoke, listen });

const form = document.querySelector("#note-form");
const note = document.querySelector("#note");
const status = document.querySelector("#status");
const windowLine = document.querySelector("#window");

/** The sentence for a failure. The app sends one a person can read. */
function sentence(error) {
  return typeof error?.message === "string" ? error.message : String(error);
}

async function load() {
  try {
    const text = await invoke("read_note");
    note.value = text;
    status.textContent = text === "" ? COPY.empty : COPY.loaded;
  } catch (error) {
    status.textContent = sentence(error);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  status.textContent = COPY.saving;
  try {
    await invoke("save_note", { text: note.value });
    status.textContent = COPY.saved;
  } catch (error) {
    status.textContent = sentence(error);
  }
});

async function showRestored() {
  try {
    const restored = await windowCalls.restored();
    // The plugin's answer as it came, for a test to read beside the sentence.
    windowLine.dataset.restored = JSON.stringify(restored);
    windowLine.textContent = restoredSentence(restored);
  } catch (error) {
    windowLine.textContent = sentence(error);
  }
}

// --- Zoom ---
//
// The page names an intent: "in", "out" or "reset". The window plugin
// decides the level and draws the page at it, and its answer is the level to
// store. Storing it is the app's job.

const zoomLine = document.querySelector("#zoom");

function showZoom(level) {
  // The level as a number, for a test to read beside the sentence.
  zoomLine.dataset.level = String(level);
  zoomLine.textContent = COPY.zoomLevel(level);
}

// One step at a time, so that the level stored last is the level the page
// is drawn at.
let zooming = Promise.resolve();

function zoom(intent) {
  zooming = zooming.then(async () => {
    try {
      const level = await windowCalls.zoom(intent);
      await invoke("save_zoom", { level });
      showZoom(level);
    } catch (error) {
      zoomLine.textContent = sentence(error);
    }
  });
  return zooming;
}

/**
 * Puts back the level stored at the last launch, if there is one. It goes
 * first in the same line as the steps, so a step asked for while it is
 * still being put back is taken from it and is not written over by it.
 */
function restoreZoom() {
  zooming = zooming.then(async () => {
    try {
      const stored = await invoke("read_zoom");
      if (stored === null) {
        showZoom(ZOOM_ACTUAL_SIZE);
        return;
      }
      const level = await windowCalls.restoreZoom(stored);
      // The plugin answers null for a level that is not on its ladder and
      // applies nothing, so the page is at actual size. The app drops what
      // it stored, by storing the level the page is at.
      if (level === null)
        await invoke("save_zoom", { level: ZOOM_ACTUAL_SIZE });
      showZoom(level ?? ZOOM_ACTUAL_SIZE);
    } catch (error) {
      zoomLine.textContent = sentence(error);
    }
  });
  return zooming;
}

document.querySelector("#zoom-in").addEventListener("click", () => zoom("in"));
document
  .querySelector("#zoom-out")
  .addEventListener("click", () => zoom("out"));
document
  .querySelector("#zoom-reset")
  .addEventListener("click", () => zoom("reset"));

// A zoom item in the menu sends the same intent a button does.
windowCalls.onZoomRequest(zoom);

load();
showRestored();
restoreZoom();
