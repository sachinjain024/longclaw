// The presets the base tokens come with, for a control that lists them.
//
// They are written out here, and not read from `tokens/base.json`, so that a
// page with no build step can load this file as it is. A test holds the two
// to each other.
//
// An app with presets of its own lists those itself, in the same shape.

/** Each preset: `id` is the value of the preset attribute, `label` its name. */
export const PRESETS = [
  { id: "indigo", label: "Indigo" },
  { id: "clay", label: "Clay" },
  { id: "slate", label: "Slate" },
  { id: "plum", label: "Plum" },
  { id: "graphite", label: "Graphite" },
];

/** The preset a page with none selected is drawn in. */
export const DEFAULT_PRESET = "indigo";

/** Whether `value` is the id of one of `presets`. */
export function isPreset(value, presets = PRESETS) {
  return presets.some((preset) => preset.id === value);
}
