// The window shows the saved note and saves a new one, and says what the
// launch gave back of where it was left.
//
// Every string a person reads is in COPY, so the words can be read in one
// place.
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
    const restored = await invoke("plugin:longshell-window|restored");
    // The plugin's answer as it came, for a test to read beside the sentence.
    windowLine.dataset.restored = JSON.stringify(restored);
    windowLine.textContent = restoredSentence(restored);
  } catch (error) {
    windowLine.textContent = sentence(error);
  }
}

load();
showRestored();
