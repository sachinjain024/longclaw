// What a page needs to switch theme: the presets, and light, dark and the
// system's own. The React components are in `./react`, and the build that
// makes the tokens is in `./tokens`.

export {
  APPEARANCE_ATTRIBUTE,
  APPEARANCE_CHOICES,
  DEFAULT_APPEARANCE,
  PRESET_ATTRIBUTE,
  appearanceOf,
  followAppearance,
  isAppearanceChoice,
  resolveAppearance,
  setAppearance,
  setPreset,
  watchAppearance,
} from "./appearance.js";
export { DEFAULT_PRESET, PRESETS, isPreset } from "./presets.js";
