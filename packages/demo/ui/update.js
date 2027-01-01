// Updates: which version is running, whether a newer one is on offer, and
// the two presses that install it.
//
// The updater plugin asks the server, checks the signature and replaces the
// app. The updater package holds the calls to it and the words. This page
// names no address and no file: the app set those in Rust.
//
// The markup in index.html is the package's class names, written by hand.
// The package's own pane is a React component, and this page has no build
// step to load React with. An app that has one imports
// `@longshell/updater/react` and writes none of this.

import {
  DEFAULT_WORDING as WORDS,
  createUpdater,
  failureReason,
  failureSentence,
  isUnsupported,
  refusedByApp,
} from "./updater/index.js";

const { invoke, Channel } = window.__TAURI__.core;
const updater = createUpdater({ invoke, Channel });

const versionLine = document.querySelector("#update-version");
const checkButton = document.querySelector("#update-check");
const release = document.querySelector("#update-release");
const title = document.querySelector("#update-title");
const date = document.querySelector("#update-date");
const notes = document.querySelector("#update-notes");
const action = document.querySelector("#update-action");
const closes = document.querySelector("#update-closes");
const closesNote = document.querySelector("#update-closes-note");
const address = document.querySelector("#update-address");
const stateLine = document.querySelector("#update-state");

/** What the plugin last answered. */
let status;
/** True while a check, a download or an install is running. */
let busy = false;

/**
 * The sentence for a failure. A copy that cannot install says so, and an app
 * that refused a restart gave its own reason.
 */
function sentence(error) {
  if (isUnsupported(error)) return WORDS.unavailable;
  const refused = refusedByApp(error);
  if (refused) return refused;
  return failureSentence(WORDS, failureReason(error));
}

function draw(said) {
  versionLine.textContent = WORDS.version(status.currentVersion);
  const unavailable = status.state === "unavailable";
  checkButton.hidden = unavailable;
  checkButton.textContent = WORDS.check;
  checkButton.disabled = busy;

  const offered = status.state === "available" ? status.available : null;
  release.hidden = !offered;
  if (offered) {
    title.textContent = WORDS.availableTitle(offered.version);
    date.textContent = offered.date ? WORDS.availableDate(offered.date) : "";
    notes.textContent = offered.notes ?? "";
    notes.hidden = !offered.notes;
    notes.setAttribute("aria-label", WORDS.notesAria(offered.version));
    action.textContent = status.downloaded ? WORDS.restart : WORDS.download;
    action.disabled = busy;
    // Where to install the app from, for as long as a restart is on offer.
    // The plugin gives an address only where the app closes to update.
    closes.hidden = !(status.downloaded && status.downloadPage);
    closesNote.textContent = WORDS.closesNote;
    address.textContent = status.downloadPage ?? "";
    if (closes.hidden) action.removeAttribute("aria-describedby");
    else action.setAttribute("aria-describedby", closes.id);
  }

  if (said !== undefined) stateLine.textContent = said;
  else if (unavailable) stateLine.textContent = WORDS.unavailable;
  else if (offered && status.downloaded) stateLine.textContent = WORDS.ready;
  else if (offered) stateLine.textContent = "";
  else stateLine.textContent = WORDS.upToDate;
}

/** Runs one call to the plugin, with the buttons held while it runs. */
async function run(saying, work) {
  busy = true;
  draw(saying);
  try {
    const answered = await work();
    if (answered) status = answered;
    busy = false;
    draw();
  } catch (error) {
    busy = false;
    draw(sentence(error));
  }
}

checkButton.addEventListener("click", () =>
  run(WORDS.checking, () => updater.checkNow()),
);

action.addEventListener("click", () => {
  if (!status.downloaded) {
    // The first press: download and verify. Nothing is installed yet.
    return run(WORDS.progress("0 KB", "…"), () =>
      updater.download((frame) => {
        if (frame.event !== "progress") return;
        const total = frame.data.total;
        stateLine.textContent = WORDS.progress(
          WORDS.bytes(frame.data.received),
          total === null ? "…" : WORDS.bytes(total),
        );
      }),
    );
  }
  // The second press: install, and restart. The app ends here if it works.
  return run(WORDS.restarting, () => updater.install());
});

updater.status().then(
  (answered) => {
    status = answered;
    draw();
  },
  (error) => (stateLine.textContent = sentence(error)),
);
