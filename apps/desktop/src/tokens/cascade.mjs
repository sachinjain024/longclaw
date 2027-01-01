/**
 * Just enough of the cascade to say what a custom property is worth on an
 * element, for the token tests (LC-319p 1.3a).
 *
 * The generated stylesheet is `:root`, attribute selectors and custom
 * properties, so that is all this reads. It exists because the thing the tests
 * have to show is *where* a `var()` is worked out: on the element that declares
 * it, with the result inherited. An alias that is right on the root and wrong
 * on a nested theme swatch is invisible to a test that reads the file as text.
 */

/** `[{ selectors, declarations: Map }]`, top-level rules only, in order. */
export function parseRules(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf("{", at);
    if (open === -1) break;
    let depth = 1;
    let close = open + 1;
    while (depth > 0 && close < text.length) {
      if (text[close] === "{") depth++;
      if (text[close] === "}") depth--;
      close++;
    }
    const prelude = text.slice(at, open).trim();
    const body = text.slice(open + 1, close - 1);
    at = close;
    /* `@media` and `@keyframes` change nothing about what a token is worth in
       the cases these tests ask about. */
    if (prelude.startsWith("@")) continue;
    const declarations = new Map();
    for (const part of body.split(";")) {
      const colon = part.indexOf(":");
      if (colon === -1) continue;
      declarations.set(
        part.slice(0, colon).trim(),
        part
          .slice(colon + 1)
          .trim()
          .replace(/\s+/g, " "),
      );
    }
    rules.push({
      selectors: prelude.split(",").map((selector) => selector.trim()),
      declarations,
    });
  }
  return rules;
}

/** How many simple selectors of `selector` match, or 0 if it does not match. */
function matches(selector, element, isRoot) {
  let rest = selector;
  let count = 0;
  if (rest.startsWith(":root")) {
    if (!isRoot) return 0;
    rest = rest.slice(":root".length);
    count++;
  }
  for (const [, name, , value] of rest.matchAll(
    /\[([a-z-]+)(="([^"]*)")?\]/g,
  )) {
    if (!(name in element)) return 0;
    if (value !== undefined && element[name] !== value) return 0;
    count++;
  }
  return count;
}

const VAR = /var\((--[a-z0-9-]+)\)/g;

/**
 * Every custom property on the last element of `chain`, each element given as
 * its attributes, the root first: `[{ "data-theme": "light" }, { … }]`.
 */
export function customProperties(rules, chain) {
  let inherited = new Map();
  chain.forEach((element, depth) => {
    const declared = new Map();
    const weight = new Map();
    for (const rule of rules) {
      const specificity = Math.max(
        ...rule.selectors.map((selector) =>
          matches(selector, element, depth === 0),
        ),
      );
      if (specificity === 0) continue;
      for (const [name, value] of rule.declarations) {
        if (!name.startsWith("--")) continue;
        if ((weight.get(name) ?? 0) > specificity) continue;
        declared.set(name, value);
        weight.set(name, specificity);
      }
    }
    const computed = new Map(inherited);
    const done = new Set();
    const compute = (name) => {
      if (!declared.has(name) || done.has(name)) return computed.get(name);
      done.add(name);
      computed.set(
        name,
        declared
          .get(name)
          .replace(VAR, (_, reference) => compute(reference) ?? ""),
      );
      return computed.get(name);
    };
    for (const name of declared.keys()) compute(name);
    inherited = computed;
  });
  return inherited;
}
