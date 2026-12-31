/**
 * The token build.
 *
 * It takes the base tokens and, if an app has one, the app's own token file in
 * the same format, merges the two, and gives back the blocks of a stylesheet.
 * Base tokens are written under `--ls-`, so a package's own styles can rely on
 * them, and an app's under the prefix its file names.
 *
 * Three things stop the build, each with every case it found listed:
 *
 *   a gap        a token with no value for an appearance, a preset without a
 *                colour the other presets have, or a reference to a token that
 *                neither file has;
 *   an override  an app file that sets a base token without listing it in
 *                `$meta.overrides`, or lists one the base does not have;
 *   faint text   a pair in `contrast` whose two colours are closer than the
 *                pair allows, in any preset or appearance, worked out over the
 *                merged set.
 *
 * The format is in this package's README.
 */

import { readFileSync } from "node:fs";

import { colourOf, contrast } from "./colour.mjs";

/** The two appearances every colour is given for. */
export const APPEARANCES = ["light", "dark"];

/** The prefix of the base tokens. It is fixed, so packages can rely on it. */
export const BASE_PREFIX = "--ls-";

/** The attribute that selects a preset, unless the app's file names its own. */
export const DEFAULT_PRESET_ATTRIBUTE = "data-ls-theme";

/** The attribute that selects an appearance. */
export const APPEARANCE_ATTRIBUTE = "data-theme";

/** Groups whose plain numbers are lengths, written in pixels. */
const LENGTHS = new Set(["space", "size", "radius", "border"]);

/** Sections with a shape of their own. Any other section is a static group. */
const SHAPED = new Set([
  "$meta",
  "type",
  "elevation",
  "mix",
  "color",
  "themes",
  "derived",
  "contrast",
]);

/** How many levels of grouping sit above a token in each section. */
const GROUPING = { color: 2, themes: 2, elevation: 2, mix: 2 };

const TYPE_PARTS = [
  ["font", "font", (value) => `{font-${value}}`],
  ["size", "size", (value) => px(value)],
  ["weight", "weight", (value) => value],
  ["weightBold", "weight-bold", (value) => value],
  ["lineHeight", "leading", (value) => value],
  ["tracking", "tracking", (value) => value],
];
const OPTIONAL_TYPE_PARTS = new Set(["weightBold"]);

const DURATION = /^[\d.]+m?s$/;
const REFERENCE = /\{([a-z0-9-]+)\}/g;
const PREFIX = /^--[a-z][a-z0-9]*-$/;
const ATTRIBUTE = /^[a-z][a-z0-9-]*$/;
/** What a token may be called, so that its name is one a stylesheet takes. */
const NAME = /^[a-z0-9-]+$/;

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
/** Keys that describe a group and are not tokens. */
const isAbout = (key) => key === "note" || key.startsWith("$");
const isValue = (value) =>
  (typeof value === "string" && value !== "") ||
  (typeof value === "number" && Number.isFinite(value));
const px = (value) => (typeof value === "number" ? `${value}px` : value);
const clone = (value) =>
  value === undefined ? undefined : structuredClone(value);

/** What the build found wrong. `problems` has one entry for each. */
export class TokenBuildError extends Error {
  constructor(problems) {
    super(
      `The tokens did not build. ${problems.length} ${
        problems.length === 1 ? "problem" : "problems"
      }:\n${problems.map((problem) => `  - ${problem.message}`).join("\n")}`,
    );
    this.name = "TokenBuildError";
    this.problems = problems;
  }
}

/** The base tokens this package ships. */
export function readBaseTokens() {
  return JSON.parse(
    readFileSync(new URL("./base.json", import.meta.url), "utf8"),
  );
}

/* ---------- merging ---------- */

function mergeAt(under, over, depth) {
  if (depth === 0 || !isObject(over)) return clone(over);
  const merged = isObject(under) ? clone(under) : {};
  for (const [key, value] of Object.entries(over)) {
    merged[key] = mergeAt(merged[key], value, depth - 1);
  }
  return merged;
}

/**
 * The two files as one set, in the same format. A token of the app's replaces
 * the base's whole, and the app's new tokens follow the base's in each group.
 * Nothing is checked here: `buildTokens` does that.
 */
export function mergeTokens(base, app) {
  const merged = clone(base);
  if (!app) return merged;
  for (const [section, value] of Object.entries(app)) {
    if (section === "$meta") continue;
    if (section === "contrast") {
      merged.contrast = [base.contrast, value].flatMap((pairs) =>
        Array.isArray(pairs) ? clone(pairs) : [],
      );
      continue;
    }
    merged[section] = mergeAt(merged[section], value, GROUPING[section] ?? 1);
  }
  return merged;
}

/* ---------- reading a file as tokens ---------- */

/**
 * Every token entry of a file: where it is, what it is called and what it is
 * worth. One entry can write several names, as a type style does.
 */
function entriesOf(file) {
  const entries = [];
  const add = (path, scope, emits, extra = {}) =>
    entries.push({ path, scope, emits, ...extra });

  for (const [section, group] of Object.entries(file)) {
    if (SHAPED.has(section) || !isObject(group)) continue;
    for (const [key, value] of Object.entries(group)) {
      if (isAbout(key)) continue;
      add(`${section}.${key}`, "static", [
        {
          name: `${section}-${key}`,
          value: LENGTHS.has(section) ? px(value) : value,
        },
      ]);
    }
  }

  for (const [key, style] of Object.entries(file.type ?? {})) {
    if (isAbout(key)) continue;
    const emits = [];
    for (const [field, suffix, write] of TYPE_PARTS) {
      const value = isObject(style) ? style[field] : undefined;
      if (value === undefined && OPTIONAL_TYPE_PARTS.has(field)) continue;
      emits.push({
        name: `type-${key}-${suffix}`,
        value: value === undefined ? undefined : write(value),
        field,
      });
    }
    add(`type.${key}`, "static", emits);
  }

  for (const [section, short] of [
    ["elevation", "shadow"],
    ["mix", "mix"],
  ]) {
    const keys = new Set();
    for (const appearance of APPEARANCES) {
      for (const key of Object.keys(file[section]?.[appearance] ?? {})) {
        if (!isAbout(key)) keys.add(key);
      }
    }
    for (const key of keys) {
      add(`${section}.${key}`, "appearance", [
        {
          name: `${short}-${key}`,
          value: Object.fromEntries(
            APPEARANCES.map((appearance) => [
              appearance,
              file[section]?.[appearance]?.[key],
            ]),
          ),
        },
      ]);
    }
  }

  for (const [groupName, group] of Object.entries(file.color ?? {})) {
    if (isAbout(groupName) || !isObject(group)) continue;
    const prefix =
      typeof group.$prefix === "string" ? group.$prefix : `${groupName}-`;
    for (const [key, value] of Object.entries(group)) {
      if (isAbout(key)) continue;
      const fixed = !isObject(value);
      add(
        `color.${groupName}.${key}`,
        fixed ? "static" : "appearance",
        [
          {
            name: `${prefix}${key}`,
            value: fixed
              ? value
              : Object.fromEntries(
                  APPEARANCES.map((appearance) => [
                    appearance,
                    value[appearance],
                  ]),
                ),
          },
        ],
        { group: groupName, key },
      );
    }
  }

  for (const [preset, roles] of Object.entries(file.themes ?? {})) {
    if (isAbout(preset) || !isObject(roles)) continue;
    for (const [role, value] of Object.entries(roles)) {
      if (isAbout(role) || !isObject(value)) continue;
      add(
        `themes.${preset}.${role}`,
        "preset",
        [
          {
            name: role,
            value: Object.fromEntries(
              APPEARANCES.map((appearance) => [appearance, value[appearance]]),
            ),
          },
        ],
        { preset },
      );
    }
  }

  for (const [key, value] of Object.entries(file.derived ?? {})) {
    if (isAbout(key)) continue;
    add(`derived.${key}`, "derived", [
      { name: key, value: isObject(value) ? value.value : value },
    ]);
  }

  return entries;
}

const presetsOf = (file) =>
  Object.keys(file.themes ?? {}).filter(
    (preset) => !isAbout(preset) && isObject(file.themes[preset]),
  );

/* ---------- the build ---------- */

/**
 * Builds the merged token set.
 *
 * @param {{ base?: object, app?: object }} files  The base tokens, which are
 *   this package's own unless given, and the app's file if it has one.
 * @returns the merged set, the blocks of the stylesheet, and every contrast
 *   pair that was checked.
 * @throws {TokenBuildError} with every gap, unmarked override and faint pair.
 */
export function buildTokens({ base = readBaseTokens(), app } = {}) {
  const problems = [];
  const problem = (kind, message, detail = {}) =>
    problems.push({ kind, message, ...detail });
  const stop = () => {
    if (problems.length > 0) throw new TokenBuildError(problems);
  };

  /* The prefixes. */
  const prefixes = { base: base.$meta?.prefix, app: app?.$meta?.prefix };
  if (prefixes.base !== BASE_PREFIX) {
    problem(
      "format",
      `The base file's $meta.prefix must be "${BASE_PREFIX}". It is ${JSON.stringify(prefixes.base)}.`,
    );
  }
  if (app) {
    if (typeof prefixes.app !== "string" || !PREFIX.test(prefixes.app)) {
      problem(
        "format",
        `The app's file needs a $meta.prefix such as "--my-". It is ${JSON.stringify(prefixes.app)}.`,
      );
    } else if (prefixes.app === BASE_PREFIX) {
      problem(
        "format",
        `The app's file uses the prefix "${BASE_PREFIX}", which belongs to the base tokens. Give it a prefix of its own.`,
      );
    }
  }
  for (const [file, whose] of [
    [base, "The base file's"],
    [app, "The app's file's"],
  ]) {
    if (file?.contrast !== undefined && !Array.isArray(file.contrast))
      problem(
        "format",
        `${whose} contrast must be a list of pairs, in square brackets.`,
        { path: "contrast" },
      );
  }
  /* The shape of what each file says about itself, before any of it is
     used: a wrong shape is named here and not met later as a crash, or as
     a pair that nobody checks. */
  for (const [file, whose] of [
    [base, "The base file's"],
    [app, "The app's file's"],
  ]) {
    const attribute = file?.$meta?.presetAttribute;
    if (
      attribute !== undefined &&
      (typeof attribute !== "string" || !ATTRIBUTE.test(attribute))
    )
      problem(
        "format",
        `${whose} $meta.presetAttribute must be the name of an attribute, such as "data-my-theme". It is ${JSON.stringify(attribute)}.`,
        { path: "$meta.presetAttribute" },
      );
    for (const [groupName, group] of Object.entries(file?.color ?? {})) {
      if (!isObject(group)) continue;
      if (
        group.$prefix !== undefined &&
        (typeof group.$prefix !== "string" ||
          !/^[a-z0-9-]*$/.test(group.$prefix))
      )
        problem(
          "format",
          `${whose} color.${groupName}.$prefix must be text of small letters, digits and hyphens, such as "badge-", or "" for none. It is ${JSON.stringify(group.$prefix)}.`,
          { path: `color.${groupName}.$prefix` },
        );
      if (
        group.$exempt !== undefined &&
        !(
          Array.isArray(group.$exempt) &&
          group.$exempt.every((key) => typeof key === "string")
        )
      )
        problem(
          "format",
          `${whose} color.${groupName}.$exempt must be a list of the group's keys, in square brackets.`,
          { path: `color.${groupName}.$exempt` },
        );
    }
    if (!Array.isArray(file?.contrast)) continue;
    file.contrast.forEach((pair, at) => {
      const where = `${whose} contrast[${at}]`;
      const wrong = (message) =>
        problem("format", `${where} ${message}`, { path: "contrast" });
      if (!isObject(pair)) {
        wrong(
          `must be a pair, in curly brackets, with "of", "on" and "min". It is ${JSON.stringify(pair)}.`,
        );
        return;
      }
      for (const side of ["of", "on"]) {
        if (Array.isArray(pair[side]) && pair[side].length === 0)
          wrong(`has an empty "${side}" list, so it would check nothing.`);
      }
      for (const field of ["label", "kind"]) {
        if (pair[field] !== undefined && typeof pair[field] !== "string")
          wrong(`has a "${field}" that is not text.`);
      }
    });
  }
  if (
    app?.$meta?.overrides !== undefined &&
    !Array.isArray(app.$meta.overrides)
  )
    problem(
      "format",
      "The app's file's $meta.overrides must be a list of paths, in square brackets.",
      { path: "$meta.overrides" },
    );
  /* A group is a group in both files. A value that is not one, set where the
     base has a section, a colour group or a preset, would take the base's
     tokens away without a word. Set where the base has nothing, it would be
     left out itself. */
  const notAGroup = (path, theirs, mine) => {
    if (mine === undefined) return;
    if (!isObject(mine)) {
      problem(
        "format",
        isObject(theirs)
          ? `${path} is a group of tokens in the base file, and the app's file gives it ${JSON.stringify(mine)}. Give it a group, in curly brackets, or leave it out.`
          : `The app's file gives ${path} ${JSON.stringify(mine)}, and only a group of tokens goes there. Give it a group, in curly brackets, or leave it out.`,
        { path },
      );
      return;
    }
    if ((GROUPING[path] ?? 1) < 2) return;
    for (const [key, value] of Object.entries(mine)) {
      if (!isAbout(key)) notAGroup(`${path}.${key}`, theirs?.[key], value);
    }
  };
  for (const [section, value] of Object.entries(app ?? {})) {
    if (!isAbout(section) && section !== "contrast")
      notAGroup(section, base[section], value);
  }
  stop();

  /* Who has each token, and which of the app's replace a base token. */
  const basePaths = new Set(entriesOf(base).map((entry) => entry.path));
  const appPaths = new Set(
    app ? entriesOf(app).map((entry) => entry.path) : [],
  );
  const marked = new Set(app?.$meta?.overrides ?? []);
  const overridden = new Set();
  for (const path of appPaths) {
    if (!basePaths.has(path)) continue;
    if (marked.has(path)) overridden.add(path);
    else
      problem(
        "override",
        `${path} is already a base token, and the app's file sets it too. To replace it on purpose, add "${path}" to $meta.overrides in the app's file.`,
        { path },
      );
  }
  /* What a base group or preset says of itself is the base's too: which
     colours a pair over the group leaves out, which preset is the default. */
  const said = new Set();
  for (const [section, groups] of [
    ["color", app?.color],
    ["themes", app?.themes],
  ]) {
    for (const [groupName, group] of Object.entries(groups ?? {})) {
      if (!isObject(group) || !isObject(base[section]?.[groupName])) continue;
      for (const [key, value] of Object.entries(group)) {
        const about =
          section === "color"
            ? key.startsWith("$") && key !== "$prefix"
            : key !== "note" && !isObject(value);
        if (!about) continue;
        const path = `${section}.${groupName}.${key}`;
        said.add(path);
        if (!marked.has(path))
          problem(
            "override",
            `${section}.${groupName} is the base's, and the app's file sets its ${key}. To change it on purpose, add "${path}" to $meta.overrides in the app's file.`,
            { path },
          );
      }
    }
  }
  for (const path of marked) {
    if (said.has(path)) continue;
    if (!basePaths.has(path))
      problem(
        "override",
        `$meta.overrides lists ${path}, and the base has no such token. Take it off the list.`,
        { path },
      );
    else if (!appPaths.has(path))
      problem(
        "override",
        `$meta.overrides lists ${path}, and the app's file does not set it. Take it off the list.`,
        { path },
      );
  }
  for (const [groupName, group] of Object.entries(app?.color ?? {})) {
    const theirs = base.color?.[groupName]?.$prefix;
    if (
      isObject(group) &&
      typeof group.$prefix === "string" &&
      isObject(base.color?.[groupName]) &&
      group.$prefix !== (theirs ?? `${groupName}-`)
    )
      problem(
        "override",
        `color.${groupName} is a base group, and the app's file gives it another $prefix. Leave $prefix out of the app's file.`,
        { path: `color.${groupName}` },
      );
  }

  const tokens = mergeTokens(base, app);
  tokens.$meta = clone(app?.$meta ?? base.$meta);
  const entries = entriesOf(tokens);
  const ownerOf = (path) => (basePaths.has(path) ? "base" : "app");

  /* Every name, once. */
  const names = new Map();
  for (const entry of entries) {
    const owner = ownerOf(entry.path);
    for (const emit of entry.emits) {
      if (!NAME.test(emit.name))
        problem(
          "format",
          `${entry.path} would be written as ${emit.name}, which is not a name a stylesheet takes. Use small letters, digits and hyphens in its key.`,
          { path: entry.path },
        );
      const known = names.get(emit.name);
      if (!known) {
        names.set(emit.name, {
          name: emit.name,
          scope: entry.scope,
          owner,
          paths: [entry.path],
          value: entry.scope === "preset" ? undefined : emit.value,
          presets:
            entry.scope === "preset" ? { [entry.preset]: emit.value } : null,
          group: entry.group,
        });
      } else if (entry.scope === "preset" && known.scope === "preset") {
        known.presets[entry.preset] = emit.value;
        known.paths.push(entry.path);
        /* A colour of the presets is a base token if any base preset has it. */
        if (owner === "base") known.owner = "base";
      } else {
        problem(
          "format",
          `${entry.path} and ${known.paths[0]} would both be written as ${emit.name}. Rename one of them.`,
          { path: entry.path },
        );
      }
    }
  }

  const referencesIn = (value) =>
    typeof value === "string"
      ? [...value.matchAll(REFERENCE)].map((match) => match[1])
      : [];

  /* Gaps: a value that is not there. */
  const missing = (message, path) => problem("missing", message, { path });
  /* A reference is followed in derived, and nowhere else: a token there is
     set on every element with an appearance, and takes the scope of what it
     refers to. A colour that referred to another would do neither. */
  for (const entry of entries) {
    if (entry.scope === "derived") continue;
    for (const emit of entry.emits) {
      if (emit.field === "font") {
        /* The build writes the reference itself, from the font's key. */
        if (
          typeof emit.value === "string" &&
          !/^\{font-[a-z0-9-]+\}$/.test(emit.value)
        )
          problem(
            "format",
            `${entry.path} must name its font by a key of font, such as "ui". It has ${JSON.stringify(emit.value.slice("{font-".length, -1))}.`,
            { path: entry.path },
          );
        continue;
      }
      const given = isObject(emit.value)
        ? Object.values(emit.value)
        : [emit.value];
      if (given.some((value) => referencesIn(value).length > 0))
        problem(
          "format",
          `${entry.path} refers to another token with {…}, and only a token in derived may. Move it to derived.`,
          { path: entry.path },
        );
    }
  }
  for (const entry of entries) {
    for (const emit of entry.emits) {
      if (entry.scope === "static" || entry.scope === "derived") {
        if (!isValue(emit.value))
          missing(
            emit.field
              ? `${entry.path} has no ${emit.field}.`
              : `${entry.path} has no value.`,
            entry.path,
          );
      } else {
        for (const appearance of APPEARANCES) {
          if (!isValue(emit.value[appearance]))
            missing(`${entry.path} has no ${appearance} value.`, entry.path);
        }
      }
    }
  }
  const presets = presetsOf(tokens);
  if (presets.length === 0)
    missing("There is no preset. themes needs at least one.", "themes");
  const roles = [...names.values()].filter((token) => token.scope === "preset");
  for (const role of roles) {
    for (const preset of presets) {
      if (!role.presets[preset])
        missing(
          `themes.${preset} has no ${role.name}, which another preset has.`,
          `themes.${preset}.${role.name}`,
        );
    }
  }
  for (const entry of entries) {
    for (const emit of entry.emits) {
      if (entry.scope !== "derived" && emit.field !== "font") continue;
      for (const reference of referencesIn(emit.value)) {
        if (!names.has(reference))
          missing(
            `${entry.path} refers to {${reference}}, and no token has that name.`,
            entry.path,
          );
      }
    }
  }

  /* A token that is worked out from others takes the widest scope among them. */
  const WIDTH = { static: 0, appearance: 1, preset: 2 };
  const scopes = new Map();
  const scopeOf = (name, seen = []) => {
    if (scopes.has(name)) return scopes.get(name);
    const token = names.get(name);
    if (!token) return "static";
    if (seen.includes(name)) {
      problem(
        "format",
        `${token.paths[0]} refers to itself, through ${[...seen, name].join(", then ")}.`,
        { path: token.paths[0] },
      );
      return "static";
    }
    let scope = token.scope === "derived" ? "static" : token.scope;
    for (const reference of referencesIn(token.value)) {
      const theirs = scopeOf(reference, [...seen, name]);
      if (WIDTH[theirs] > WIDTH[scope]) scope = theirs;
    }
    scopes.set(name, scope);
    return scope;
  };
  for (const name of names.keys()) scopeOf(name);

  /* The pairs, spelled out one by one. */
  const baseCount = (base.contrast ?? []).length;
  const pairs = [];
  (tokens.contrast ?? []).forEach((pair, at) => {
    const file = at < baseCount ? "base" : "app";
    const where = `contrast[${file === "base" ? at : at - baseCount}] in ${
      file === "base" ? "the base file" : "the app's file"
    }`;
    if (pair.only !== undefined && !APPEARANCES.includes(pair.only)) {
      problem(
        "format",
        `${where} has "only": ${JSON.stringify(pair.only)}. It must be "light" or "dark", or left out.`,
        { path: "contrast" },
      );
      return;
    }
    const list = (side) => {
      const value = pair[side];
      if (isObject(value) && typeof value.group === "string") {
        const group = tokens.color?.[value.group];
        if (!isObject(group)) {
          missing(
            `${where} names the group ${value.group}, and color has no such group.`,
            "contrast",
          );
          return [];
        }
        const exempt = new Set(group.$exempt ?? []);
        return [...names.values()]
          .filter(
            (token) =>
              token.group === value.group &&
              !exempt.has(token.paths[0].split(".")[2]),
          )
          .map((token) => token.name);
      }
      const given = Array.isArray(value) ? value : [value];
      for (const name of given) {
        if (typeof name !== "string" || !names.has(name))
          missing(
            `${where} names ${JSON.stringify(name)} as "${side}", and no token has that name.`,
            "contrast",
          );
      }
      return given.filter((name) => names.has(name));
    };
    const of = list("of");
    const on = list("on");
    let min = pair.min;
    if (typeof min === "string") {
      const floor = names.get(min);
      if (!floor || typeof floor.value !== "number") {
        missing(
          `${where} takes its "min" from ${min}, and no token with a number has that name.`,
          "contrast",
        );
        return;
      }
      min = floor.value;
    }
    if (typeof min !== "number") {
      missing(`${where} has no "min".`, "contrast");
      return;
    }
    for (const background of on) {
      for (const foreground of of) {
        pairs.push({
          file,
          of: foreground,
          on: background,
          min,
          only: pair.only,
          kind: pair.kind ?? (min >= 4.5 ? "text" : "non-text"),
          label: (pair.label ?? "{of} on {on}")
            .replaceAll("{of}", foreground)
            .replaceAll("{on}", background),
        });
      }
    }
  });
  stop();

  /* ---------- what a token is worth, and how it is written ---------- */

  const prefixOf = (name) => prefixes[names.get(name).owner];
  const written = (value) =>
    typeof value === "string"
      ? value.replace(
          REFERENCE,
          (_, reference) => `var(${prefixOf(reference)}${reference})`,
        )
      : value;
  /** The value in one preset and appearance, with every reference followed. */
  const worth = (name, preset, appearance) => {
    const token = names.get(name);
    const value =
      token.scope === "preset"
        ? token.presets[preset][appearance]
        : token.scope === "appearance"
          ? token.value[appearance]
          : token.value;
    if (typeof value !== "string") return value;
    const followed = value.replace(REFERENCE, (_, reference) =>
      String(worth(reference, preset, appearance)),
    );
    return colourOf(followed) ?? followed;
  };
  /** Every file that has a say in a token's colour. */
  const sayOf = (name, into = new Set()) => {
    const token = names.get(name);
    for (const path of token.paths) {
      into.add(overridden.has(path) ? "both" : ownerOf(path));
    }
    for (const reference of referencesIn(token.value)) sayOf(reference, into);
    return into;
  };

  /* ---------- contrast, over the merged set ---------- */

  /* The app's choice of default, which it has to mark on a base preset, comes
     before the base's own. */
  const defaultPreset =
    presets.find((preset) => app?.themes?.[preset]?.default === true) ??
    presets.find((preset) => tokens.themes[preset].default === true) ??
    presets[0];
  const checks = [];
  for (const pair of pairs) {
    const width = Math.max(WIDTH[scopeOf(pair.of)], WIDTH[scopeOf(pair.on)]);
    const say = sayOf(pair.on, sayOf(pair.of, new Set([pair.file])));
    const where = say.size === 1 && !say.has("both") ? [...say][0] : "merged";
    for (const preset of width === WIDTH.preset ? presets : [null]) {
      for (const appearance of width === WIDTH.static ? [null] : APPEARANCES) {
        if (pair.only && appearance !== null && pair.only !== appearance)
          continue;
        const at = [preset ?? defaultPreset, appearance ?? APPEARANCES[0]];
        const colours = [pair.of, pair.on].map((name) =>
          colourOf(worth(name, ...at)),
        );
        const scope = [preset, appearance].filter(Boolean).join(", ");
        const unknown = [pair.of, pair.on].find((_, at) => !colours[at]);
        if (unknown) {
          problem(
            "contrast",
            `${pair.label} cannot be checked${scope ? ` in ${scope}` : ""}: ${unknown} is ${JSON.stringify(worth(unknown, ...at))}, which is not a solid colour. Check a pair of solid colours, or take this pair out of contrast.`,
            { where, pair },
          );
          continue;
        }
        const [fg, bg] = colours;
        const ratio = contrast(fg, bg);
        const pass = ratio >= pair.min;
        const check = {
          file: pair.file,
          where,
          kind: pair.kind,
          label: pair.label,
          of: pair.of,
          on: pair.on,
          preset,
          appearance,
          fg,
          bg,
          ratio,
          min: pair.min,
          pass,
        };
        checks.push(check);
        if (!pass) {
          const files = {
            base: "Both colours are in the base file.",
            app: "Both colours are in the app's file.",
            merged: "This shows only once the two files are merged.",
          }[where];
          problem(
            "contrast",
            `${pair.label} is too faint${scope ? ` in ${scope}` : ""}: ${fg} on ${bg} is ${ratio.toFixed(2)} to 1, and it needs ${pair.min} to 1. ${files}`,
            { where, check },
          );
        }
      }
    }
  }
  stop();

  /* ---------- the blocks ---------- */

  const declare = (name, value) => ({
    name,
    owner: names.get(name).owner,
    prefix: prefixOf(name),
    value: written(value),
  });
  const ordered = [...names.values()];
  const staticLines = ordered
    .filter((token) => token.scope === "static")
    .map((token) => declare(token.name, token.value));
  const appearanceLines = (appearance) => [
    { property: "color-scheme", value: appearance },
    ...ordered
      .filter((token) => token.scope === "appearance")
      .map((token) => declare(token.name, token.value[appearance])),
  ];
  const presetLines = (preset, appearance) =>
    roles.map((role) => declare(role.name, role.presets[preset][appearance]));
  const derivedLines = ordered
    .filter((token) => token.scope === "derived")
    .map((token) => declare(token.name, token.value));

  const presetAttribute =
    app?.$meta?.presetAttribute ??
    base.$meta?.presetAttribute ??
    DEFAULT_PRESET_ATTRIBUTE;

  const blocks = [
    { kind: "static", selector: ":root", declarations: staticLines },
    {
      kind: "fallback",
      comment: `Fallbacks, so a bare document is drawn as ${defaultPreset}, light.`,
      selector: ":root",
      declarations: [
        ...appearanceLines("light"),
        ...presetLines(defaultPreset, "light"),
      ],
    },
    ...APPEARANCES.map((appearance) => ({
      kind: "appearance",
      appearance,
      selector: `[${APPEARANCE_ATTRIBUTE}="${appearance}"]`,
      declarations: appearanceLines(appearance),
    })),
    ...presets.flatMap((preset) =>
      APPEARANCES.map((appearance) => ({
        kind: "preset",
        preset,
        appearance,
        selector: `[${APPEARANCE_ATTRIBUTE}="${appearance}"][${presetAttribute}="${preset}"]`,
        declarations: presetLines(preset, appearance),
      })),
    ),
    {
      kind: "derived",
      comment:
        "Worked out from the tokens above, against whichever preset and appearance an element has.",
      selector: `:root, [${APPEARANCE_ATTRIBUTE}]`,
      declarations: derivedLines,
    },
    {
      kind: "reduced-motion",
      media: "(prefers-reduced-motion: reduce)",
      selector: ":root",
      /* Every motion token that is a duration, found from the group and not
         from a list, so a new one cannot be left moving. */
      declarations: entries
        .filter(
          (entry) =>
            entry.path.startsWith("motion.") &&
            typeof entry.emits[0].value === "string" &&
            DURATION.test(entry.emits[0].value),
        )
        .map((entry) => declare(entry.emits[0].name, "0ms")),
    },
  ];

  return {
    tokens,
    prefixes,
    presets,
    defaultPreset,
    presetAttribute,
    names,
    blocks,
    checks,
  };
}

/* ---------- writing the stylesheet ---------- */

/**
 * The blocks as CSS. `header`, if given, is written first as it is, and
 * `footer` last.
 */
export function renderCss(blocks, { header = "", footer = "" } = {}) {
  const out = [];
  if (header) out.push(header, "");
  for (const block of blocks) {
    if (block.declarations.length === 0) continue;
    if (block.comment) out.push(`/* ${block.comment} */`);
    const pad = block.media ? "    " : "  ";
    const lines = block.declarations.map((line) =>
      line.property
        ? `${pad}${line.property}: ${line.value};`
        : `${pad}${line.prefix}${line.name}: ${line.value};`,
    );
    if (block.media) {
      out.push(`@media ${block.media} {`, `  ${block.selector} {`);
      out.push(...lines, "  }", "}", "");
    } else {
      out.push(`${block.selector} {`, ...lines, "}", "");
    }
  }
  if (footer) out.push(footer, "");
  return out.join("\n");
}

/**
 * The base tokens alone as a stylesheet: what `tokens.css` in this package
 * holds, for an app with no tokens of its own.
 */
export function baseCss() {
  const build = buildTokens();
  const header = [
    "/* The Longshell base tokens. This file is written by tokens/write-base.mjs",
    "   from tokens/base.json. Do not edit it.",
    "",
    `   Set data-theme to light or dark, and ${build.presetAttribute} to one of`,
    `   ${build.presets.join(", ")}, on the same element. An app with tokens of`,
    "   its own builds one stylesheet from both files and uses that in place of",
    "   this one. */",
  ].join("\n");
  return renderCss(build.blocks, { header });
}
