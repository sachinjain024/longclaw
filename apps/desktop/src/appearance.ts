/**
 * The appearance in force, and the attribute a preset is selected by.
 *
 * Both are Longshell's now (`@longshell/theme`, LC-319p 1.3b): the hook that
 * reads the root's `data-theme` and *subscribes* to it, and the switch itself.
 * What is LongClaw's is the name of its preset attribute, which its tokens
 * were built with (`design-tokens.json` `$meta.presetAttribute`).
 *
 * Theme accents are published on compound `[data-theme][data-lc-theme]`
 * blocks (`tokens/design-tokens.css`), so anything drawing a theme that is
 * not the one in force — a preset swatch, a project's theme dot — has to carry
 * **both** attributes itself. One alone matches no block and silently inherits
 * the active project's accent, which looks exactly like working.
 *
 * `App` restamps `data-theme` on the root when the preference or the
 * system setting changes, and a live macOS appearance switch restamps it
 * without a React render. Anything that read it once would show yesterday's
 * appearance until something unrelated re-rendered it, so the hook observes
 * the attribute instead.
 */
export { useResolvedAppearance } from "@longshell/theme/react";

/** The attribute LongClaw's tokens select a preset by. */
export const THEME_ATTRIBUTE = "data-lc-theme";
