// The React components: the theme picker, the swatch it shows for each
// preset, and the appearance the page is drawn in, as a hook.
//
// Their styles are in `styles.css`, which the app imports itself. Nothing
// here adds a style at run time.
//
// Written with `createElement`, so the file runs as it is and the package
// needs no build step.

import { createElement, useId, useSyncExternalStore } from "react";

import {
  APPEARANCE_ATTRIBUTE,
  PRESET_ATTRIBUTE,
  appearanceOf,
  watchAppearance,
} from "./appearance.js";
import { PRESETS } from "./presets.js";

const rootAppearance = () => appearanceOf();

/**
 * The appearance the page's root is drawn in, kept up to date.
 *
 * The root's attribute can be written without a render, as when the system
 * changes its appearance while the app is open. A component that read it once
 * would go on showing the old one, so this watches the attribute.
 */
export function useResolvedAppearance() {
  return useSyncExternalStore(watchAppearance, rootAppearance);
}

/**
 * A preset's accent, as a small block of colour.
 *
 * It draws no colour of its own. It carries the preset and the appearance as
 * attributes, both of them, and the tokens do the rest. With the preset alone
 * it would match no block of the tokens and would show the page's accent,
 * which looks right until two presets differ.
 *
 * `children` are drawn after the accent, for an app that shows a second
 * colour beside it. `size` is "small", for a row of a menu, or "large", as in
 * the picker.
 */
export function ThemeSwatch({
  preset,
  presetAttribute = PRESET_ATTRIBUTE,
  size = "small",
  children,
}) {
  const appearance = useResolvedAppearance();
  return createElement(
    "span",
    {
      className:
        size === "large"
          ? "ls-theme-swatch ls-theme-swatch-large"
          : "ls-theme-swatch",
      [presetAttribute]: preset,
      [APPEARANCE_ATTRIBUTE]: appearance,
      // The words beside the swatch name the preset. The swatch repeats the
      // name in colour.
      "aria-hidden": "true",
    },
    createElement("span", { className: "ls-theme-swatch-accent" }),
    children,
  );
}

/**
 * The theme picker: one card for each preset, with its swatch and its name,
 * and a mark on the one that is chosen.
 *
 * The cards are radio buttons in a fieldset. So the arrow keys move the
 * choice and a screen reader hears the group's label, both from the browser.
 * Tab reaches the group once, at the chosen card: that card has a tab index
 * of 0 and the others -1.
 *
 * The picker stores nothing. `value` is the chosen preset and `onPick` is
 * told the next one. `label` is the group's name, and `swatch` draws a
 * preset's swatch where the app has its own.
 */
export function ThemePicker({
  presets = PRESETS,
  value,
  onPick,
  label = "Theme",
  presetAttribute = PRESET_ATTRIBUTE,
  swatch,
}) {
  const name = useId();
  // Tab stops on one card: the chosen one, or the first where none is chosen.
  const stop = presets.some((preset) => preset.id === value)
    ? value
    : presets[0]?.id;
  return createElement(
    "fieldset",
    { className: "ls-theme-picker" },
    createElement("legend", { className: "ls-theme-picker-label" }, label),
    createElement(
      "div",
      { className: "ls-theme-picker-options" },
      presets.map((preset) => {
        const chosen = preset.id === value;
        return createElement(
          "label",
          {
            key: preset.id,
            className: chosen
              ? "ls-theme-option ls-theme-option-chosen"
              : "ls-theme-option",
          },
          createElement("input", {
            className: "ls-theme-option-input",
            type: "radio",
            name,
            value: preset.id,
            checked: chosen,
            // Written out, since a WebKit window leaves a radio button with no
            // tab index out of the Tab order, as it does a button.
            tabIndex: preset.id === stop ? 0 : -1,
            onChange: () => onPick(preset.id),
          }),
          swatch
            ? swatch(preset.id)
            : createElement(ThemeSwatch, {
                preset: preset.id,
                presetAttribute,
                size: "large",
              }),
          createElement(
            "span",
            {
              className: chosen
                ? "ls-theme-option-name ls-theme-option-name-chosen"
                : "ls-theme-option-name",
            },
            preset.label,
          ),
          chosen &&
            createElement(
              "span",
              { className: "ls-theme-option-check", "aria-hidden": "true" },
              "✓",
            ),
        );
      }),
    ),
  );
}
