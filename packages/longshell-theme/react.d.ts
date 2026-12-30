import type { ReactElement, ReactNode } from "react";

import type { Preset } from "./index.js";

/** The appearance the page's root is drawn in, kept up to date. */
export function useResolvedAppearance(): string;

export interface ThemeSwatchProps {
  /** The id of the preset to show. */
  preset: string;
  /** The attribute the app's tokens select a preset with. */
  presetAttribute?: string;
  /** "small" for a row of a menu, "large" as in the picker. */
  size?: "small" | "large";
  /** Drawn after the accent, for an app that shows a second colour. */
  children?: ReactNode;
}

/** A preset's accent, as a small block of colour. */
export function ThemeSwatch(props: ThemeSwatchProps): ReactElement;

export interface ThemePickerProps {
  /** The presets to offer. The base tokens' own by default. */
  presets?: readonly Preset[];
  /** The id of the chosen preset. */
  value: string;
  /** Told the id of the preset a person picks. */
  onPick: (preset: string) => void;
  /** The group's name. "Theme" by default. */
  label?: string;
  /** The attribute the app's tokens select a preset with. */
  presetAttribute?: string;
  /** Draws a preset's swatch, where the app has its own. */
  swatch?: (preset: string) => ReactNode;
}

/** The theme picker: one card for each preset, chosen with the arrow keys. */
export function ThemePicker(props: ThemePickerProps): ReactElement;
