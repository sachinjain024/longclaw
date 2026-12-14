/**
 * How a project is drawn in the sidebar, shared by today's rows and the
 * LC-291a rail. Here rather than in either, so the release sidebar does not
 * import from a module that only the `terminals` flag mounts.
 */

/**
 * What a project row or tile advertises to a screen reader: its `⌘n` where it
 * has one, and the two keys that move it where there is somewhere to move it.
 *
 * Both in one attribute rather than two channels, for the reason the chord is
 * in this one at all — a row may not say a key it does not answer, and these
 * are the keys this row answers.
 */
export function keyshortcutsFor(
  chord: number | undefined,
  reorderable: boolean,
) {
  const keys = [
    ...(chord === undefined ? [] : [`Meta+${chord}`]),
    ...(reorderable ? ["Alt+ArrowUp", "Alt+ArrowDown"] : []),
  ];
  return keys.length === 0 ? undefined : keys.join(" ");
}

/**
 * A project's first letter, for its tile.
 *
 * `Array.from` rather than `charAt`, because the first character of a name is
 * not always the first code unit of one — a project called `🦉 Owl` has a
 * surrogate pair there, and half of one renders as the replacement glyph.
 */
export function projectInitial(name: string): string {
  return (Array.from(name.trim())[0] ?? "").toUpperCase();
}
