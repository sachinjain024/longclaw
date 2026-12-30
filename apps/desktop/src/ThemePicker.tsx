import { ThemePicker as PresetPicker } from "@longshell/theme/react";
import { THEME_ATTRIBUTE } from "./appearance";
import { ThemeSwatch } from "./ThemeSwatch";

/** A preset the picker (and any theme menu) offers: id is the token axis value. */
export type ThemeOption = { id: string; label: string };

/**
 * The theme picker `screen-specs.md:126-132` specifies for creation, settings,
 * and the palette's theme rows: pair swatches, the preset name in
 * micro type beside them, selected = `accent-human` border + focus ring. Five
 * presets, no custom-color affordance — the options are the props and nothing
 * here can mint one.
 *
 * The picker is Longshell's (`@longshell/theme`, LC-319p 1.3b), with its
 * styles: native radios in a fieldset, so the group label and the arrow-key
 * behavior are the platform's rather than re-implemented, and so is whether
 * Tab stops on it. What LongClaw gives it is the group's name, its preset
 * attribute, and its own swatch, which adds the agent third.
 */
export function ThemePicker(props: {
  themes: ThemeOption[];
  value: string;
  onPick: (theme: string) => void;
}) {
  return (
    <PresetPicker
      label="Theme"
      presets={props.themes}
      value={props.value}
      onPick={props.onPick}
      presetAttribute={THEME_ATTRIBUTE}
      swatch={(theme) => <ThemeSwatch theme={theme} size="large" />}
    />
  );
}
