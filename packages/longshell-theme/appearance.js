// Light, dark and the system's own: what a person chose, what is drawn, and
// how the two are written on the page.
//
// A person chooses one of three: "light", "dark" or "system". What is drawn is
// one of two, "light" or "dark", and it is an attribute on an element. The
// tokens are set by that attribute, so writing it is the whole switch. A
// preset is a second attribute, on the same element.
//
// Nothing here stores the choice. That is the app's job.
//
// This file is plain JavaScript with no imports, so a page with no build step
// can load it as it is.

/** The attribute that says which appearance an element is drawn in. */
export const APPEARANCE_ATTRIBUTE = "data-theme";

/** The attribute that selects a preset, unless the app's tokens name another. */
export const PRESET_ATTRIBUTE = "data-ls-theme";

/** What a person can choose, in the order a control lists them. */
export const APPEARANCE_CHOICES = ["system", "light", "dark"];

/** What an element is drawn in when nothing has said. */
export const DEFAULT_APPEARANCE = "light";

/** Whether `value` is one of the three a person can choose. */
export function isAppearanceChoice(value) {
  return APPEARANCE_CHOICES.includes(value);
}

/**
 * The appearance to draw for a choice: the choice itself, or for "system"
 * whichever the system is in.
 */
export function resolveAppearance(choice, systemIsDark) {
  if (choice === "light" || choice === "dark") return choice;
  return systemIsDark ? "dark" : "light";
}

/**
 * Tells `apply` the appearance to draw for `choice`, now and again each time
 * the system changes its own. Returns a function that stops it.
 *
 * "system" is followed while the app is open and is not read once at launch.
 * A choice of "light" or "dark" is told again on a system change too, with
 * the same answer, so the caller has one path for all three.
 */
export function followAppearance(choice, apply, view = globalThis) {
  const query = view.matchMedia("(prefers-color-scheme: dark)");
  const tell = () => apply(resolveAppearance(choice, query.matches));
  tell();
  query.addEventListener("change", tell);
  return () => query.removeEventListener("change", tell);
}

/**
 * The appearance `element` says it is drawn in. With no element given it is
 * the page's root.
 */
export function appearanceOf(element = globalThis.document.documentElement) {
  return element.getAttribute(APPEARANCE_ATTRIBUTE) ?? DEFAULT_APPEARANCE;
}

/**
 * Draws `element` in `appearance`. Returns what it was drawn in before, or
 * null if nothing had said, so a caller can tell a change from the first
 * time.
 */
export function setAppearance(
  appearance,
  element = globalThis.document.documentElement,
) {
  const before = element.getAttribute(APPEARANCE_ATTRIBUTE);
  if (before !== appearance)
    element.setAttribute(APPEARANCE_ATTRIBUTE, appearance);
  return before;
}

/**
 * Selects `preset` on `element`. Returns the preset it had before, or null if
 * it had none. `attribute` is the one the app's tokens were built with.
 */
export function setPreset(
  preset,
  element = globalThis.document.documentElement,
  attribute = PRESET_ATTRIBUTE,
) {
  const before = element.getAttribute(attribute);
  if (before !== preset) element.setAttribute(attribute, preset);
  return before;
}

/**
 * Calls `onChange` each time anything writes the appearance on `element`.
 * Returns a function that stops it.
 *
 * An element that shows a preset other than the page's, such as a swatch,
 * has to carry both attributes itself. It reads the appearance from the root,
 * and has to read it again when the root changes, or it goes on showing the
 * appearance the page had before.
 */
export function watchAppearance(
  onChange,
  element = globalThis.document.documentElement,
) {
  const observer = new globalThis.MutationObserver(() => onChange());
  observer.observe(element, {
    attributes: true,
    attributeFilter: [APPEARANCE_ATTRIBUTE],
  });
  return () => observer.disconnect();
}
