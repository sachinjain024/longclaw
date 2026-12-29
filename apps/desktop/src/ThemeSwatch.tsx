import { ThemeSwatch as PresetSwatch } from "@longshell/theme/react";
import { THEME_ATTRIBUTE, useResolvedAppearance } from "./appearance";

/**
 * The preset pair swatch: left ⅔ human accent, right ⅓ agent accent
 * (`components.md:292-297`, `screen-specs.md:126-132`). The palette's theme rows
 * carry the miniature of it (`screen-specs.md:327`); the theme picker wears it
 * at its large size.
 *
 * The swatch and its human two-thirds are Longshell's (`@longshell/theme`,
 * LC-319p 1.3b), which knows one accent per preset. The agent third is
 * LongClaw's, as the agent accent is, and is drawn after it.
 *
 * It draws no colour of its own: it carries both axes of the token contract and
 * lets the generated CSS resolve them — see `appearance.ts` for why both are
 * needed and why the appearance is subscribed to rather than read once.
 */
export function ThemeSwatch(props: {
  theme: string;
  size?: "small" | "large";
}) {
  return (
    <PresetSwatch
      preset={props.theme}
      presetAttribute={THEME_ATTRIBUTE}
      size={props.size}
    >
      <span className="swatch-agent" />
    </PresetSwatch>
  );
}

/**
 * The project's own theme, as a 6px dot beside its name in the side panel
 * (`components.md:251`, `screen-specs.md:71`) — the only place another
 * project's theme reaches this window. Same trick as the swatch, and the same
 * trap: with `data-lc-theme` alone every dot silently wears the *active* project's
 * accent, which is indistinguishable from working until two projects differ.
 */
export function ThemeDot(props: { theme: string }) {
  const appearance = useResolvedAppearance();
  return (
    <span
      className="theme-dot"
      data-lc-theme={props.theme}
      data-theme={appearance}
      aria-hidden="true"
    />
  );
}
