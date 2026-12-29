// The window's one job: show the saved note, and save a new one.
//
// Every string a person reads is in COPY, so the words can be read in one
// place.
const COPY = {
  empty: "No note saved yet.",
  loaded: "This is the saved note.",
  saving: "Saving…",
  saved: "Saved.",
};

const { invoke } = window.__TAURI__.core;

const form = document.querySelector("#note-form");
const note = document.querySelector("#note");
const status = document.querySelector("#status");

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

load();
