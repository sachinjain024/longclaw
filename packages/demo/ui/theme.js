// The theme: light, dark or the system's appearance, and a preset.
//
// The theme package decides which appearance a choice means, follows the
// system, and writes both on the page. Its tokens and the picker's styles do
// the drawing. Storing the choice is the app's job, as it is for the zoom
// level.
//
// The picker below is the package's markup and class names, written by hand.
// The package's own picker is a React component, and this page has no build
// step to load React with. An app that has one imports
// `@longshell/theme/react` and writes none of this.

import {
  DEFAULT_PRESET,
  PRESETS,
  PRESET_ATTRIBUTE,
  APPEARANCE_ATTRIBUTE,
  appearanceOf,
  followAppearance,
  isAppearanceChoice,
  isPreset,
  setAppearance,
  setPreset,
  watchAppearance,
} from "./theme/index.js";

// Every string a person reads here, so the words can be read in one place.
// The names of the presets are the package's, and the words beside the
// appearance buttons are in index.html.
const COPY = {
  drawn: (preset, appearance) =>
    `The page is drawn in ${preset}, ${appearance}.`,
  drawnAsSystem: (preset, appearance) =>
    `The page is drawn in ${preset}, and ${appearance} as the system is.`,
  // The mark on the chosen card. It is hidden from a screen reader, which
  // hears the radio button.
  chosenMark: "✓",
};

const { invoke } = window.__TAURI__.core;

const themeLine = document.querySelector("#theme");
const options = document.querySelector("#presets .ls-theme-picker-options");

/** What a person chose. Until they choose, the system's and the default. */
let choice = { appearance: "system", preset: DEFAULT_PRESET };

/** The sentence for a failure. The app sends one a person can read. */
function sentence(error) {
  return typeof error?.message === "string" ? error.message : String(error);
}

const element = (tag, className) => {
  const made = document.createElement(tag);
  if (className) made.className = className;
  return made;
};

/** One card of the picker for each preset, as the package's picker draws it. */
function drawPicker() {
  for (const preset of PRESETS) {
    const card = element("label", "ls-theme-option");
    card.dataset.preset = preset.id;

    const radio = element("input", "ls-theme-option-input");
    radio.type = "radio";
    radio.name = "preset";
    radio.value = preset.id;
    radio.addEventListener("change", () => choose({ preset: preset.id }));

    // A swatch shows a preset that may not be the page's, so it carries the
    // preset and the appearance itself.
    const swatch = element("span", "ls-theme-swatch ls-theme-swatch-large");
    swatch.setAttribute(PRESET_ATTRIBUTE, preset.id);
    swatch.setAttribute("aria-hidden", "true");
    swatch.append(element("span", "ls-theme-swatch-accent"));

    const name = element("span", "ls-theme-option-name");
    name.textContent = preset.label;

    const mark = element("span", "ls-theme-option-check");
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = COPY.chosenMark;
    mark.hidden = true;

    card.append(radio, swatch, name, mark);
    options.append(card);
  }
}

/** Marks the chosen card and the chosen appearance, and says what is drawn. */
function show() {
  const appearance = appearanceOf();
  for (const card of options.children) {
    const chosen = card.dataset.preset === choice.preset;
    card.classList.toggle("ls-theme-option-chosen", chosen);
    const radio = card.querySelector("input");
    radio.checked = chosen;
    // Tab stops on the chosen card alone. A WebKit window leaves a radio
    // button with no tab index out of the Tab order, as it does a button.
    radio.tabIndex = chosen ? 0 : -1;
    card
      .querySelector(".ls-theme-option-name")
      .classList.toggle("ls-theme-option-name-chosen", chosen);
    card.querySelector(".ls-theme-option-check").hidden = !chosen;
    card
      .querySelector(".ls-theme-swatch")
      .setAttribute(APPEARANCE_ATTRIBUTE, appearance);
  }
  for (const radio of document.querySelectorAll('input[name="appearance"]')) {
    radio.checked = radio.value === choice.appearance;
    radio.tabIndex = radio.checked ? 0 : -1;
  }

  const label =
    PRESETS.find((preset) => preset.id === choice.preset)?.label ??
    choice.preset;
  // What was chosen and what is drawn, for a test to read beside the sentence.
  themeLine.dataset.choice = choice.appearance;
  themeLine.dataset.appearance = appearance;
  themeLine.dataset.preset = choice.preset;
  themeLine.textContent =
    choice.appearance === "system"
      ? COPY.drawnAsSystem(label, appearance)
      : COPY.drawn(label, appearance);
}

let stopFollowing = () => {};

/** Draws the page as chosen, and keeps following the system if that is the choice. */
function apply() {
  stopFollowing();
  setPreset(choice.preset);
  stopFollowing = followAppearance(choice.appearance, (appearance) => {
    setAppearance(appearance);
  });
  show();
}

/** A person's choice: drawn at once, and then stored. */
async function choose(change) {
  choice = { ...choice, ...change };
  apply();
  try {
    await invoke("save_theme", { choice });
  } catch (error) {
    themeLine.textContent = sentence(error);
  }
}

/** Puts back what was stored at the last launch, if it still means something. */
async function restore() {
  try {
    const stored = await invoke("read_theme");
    if (stored) {
      choice = {
        appearance: isAppearanceChoice(stored.appearance)
          ? stored.appearance
          : choice.appearance,
        preset: isPreset(stored.preset) ? stored.preset : choice.preset,
      };
    }
    apply();
  } catch (error) {
    apply();
    themeLine.textContent = sentence(error);
  }
}

for (const radio of document.querySelectorAll('input[name="appearance"]'))
  radio.addEventListener("change", () => choose({ appearance: radio.value }));

drawPicker();
// The swatches and the sentence follow the root, whoever writes it: a choice
// here, or the system changing while the app is open.
watchAppearance(show);
restore();
