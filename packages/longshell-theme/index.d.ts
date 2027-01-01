/** What an element is drawn in. */
export type Appearance = "light" | "dark";

/** What a person can choose. "system" follows the system's own. */
export type AppearanceChoice = Appearance | "system";

/** A preset a control offers: `id` is the value of the preset attribute. */
export interface Preset {
  id: string;
  label: string;
}

/** The attribute that says which appearance an element is drawn in. */
export const APPEARANCE_ATTRIBUTE: "data-theme";

/** The attribute that selects a preset, unless the app's tokens name another. */
export const PRESET_ATTRIBUTE: "data-ls-theme";

/** What a person can choose, in the order a control lists them. */
export const APPEARANCE_CHOICES: readonly AppearanceChoice[];

/** What an element is drawn in when nothing has said. */
export const DEFAULT_APPEARANCE: Appearance;

/** Whether `value` is one of the three a person can choose. */
export function isAppearanceChoice(value: unknown): value is AppearanceChoice;

/** The appearance to draw for a choice. */
export function resolveAppearance(
  choice: AppearanceChoice,
  systemIsDark: boolean,
): Appearance;

/**
 * Tells `apply` the appearance to draw for `choice`, now and again each time
 * the system changes its own. Returns a function that stops it.
 */
export function followAppearance(
  choice: AppearanceChoice,
  apply: (appearance: Appearance) => void,
  view?: Pick<Window, "matchMedia">,
): () => void;

/** The appearance `element` says it is drawn in. The page's root by default. */
export function appearanceOf(element?: Element): string;

/**
 * Draws `element` in `appearance`. Returns what it was drawn in before, or
 * null if nothing had said.
 */
export function setAppearance(
  appearance: Appearance,
  element?: Element,
): string | null;

/**
 * Selects `preset` on `element`. Returns the preset it had before, or null if
 * it had none.
 */
export function setPreset(
  preset: string,
  element?: Element,
  attribute?: string,
): string | null;

/**
 * Calls `onChange` each time anything writes the appearance on `element`.
 * Returns a function that stops it.
 */
export function watchAppearance(
  onChange: () => void,
  element?: Element,
): () => void;

/** The presets the base tokens come with. */
export const PRESETS: readonly Preset[];

/** The preset a page with none selected is drawn in. */
export const DEFAULT_PRESET: string;

/** Whether `value` is the id of one of `presets`. */
export function isPreset(value: unknown, presets?: readonly Preset[]): boolean;
