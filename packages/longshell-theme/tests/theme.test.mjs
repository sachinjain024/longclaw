/**
 * Presets, and light, dark and the system's appearance, through what a page
 * calls. No browser is needed: the page and the system are small stand-ins
 * written here.
 *
 * The last tests hold the files this package ships to each other: the list of
 * presets to the base tokens, the stylesheet of base tokens to the build, and
 * the picker's styles to the tokens they read.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  APPEARANCE_ATTRIBUTE,
  APPEARANCE_CHOICES,
  DEFAULT_PRESET,
  PRESET_ATTRIBUTE,
  PRESETS,
  appearanceOf,
  followAppearance,
  isAppearanceChoice,
  isPreset,
  resolveAppearance,
  setAppearance,
  setPreset,
} from "../index.js";
import * as tokens from "../tokens/index.mjs";

const read = (name) =>
  readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

/** An element, as far as its attributes go. */
function element() {
  const attributes = new Map();
  return {
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, String(value)),
    writes: () => attributes.size,
  };
}

/** The system: light or dark, and able to change while the app is open. */
function system(dark) {
  const listeners = new Set();
  const asked = [];
  return {
    asked,
    listening: () => listeners.size,
    change(next) {
      dark = next;
      for (const listener of listeners) listener({ matches: next });
    },
    matchMedia(query) {
      asked.push(query);
      return {
        get matches() {
          return dark;
        },
        addEventListener: (_, listener) => listeners.add(listener),
        removeEventListener: (_, listener) => listeners.delete(listener),
      };
    },
  };
}

test("a person can choose the system's appearance, light or dark", () => {
  assert.deepEqual(APPEARANCE_CHOICES, ["system", "light", "dark"]);
  for (const choice of APPEARANCE_CHOICES)
    assert.equal(isAppearanceChoice(choice), true);
  for (const other of ["auto", "", undefined, null, 1])
    assert.equal(isAppearanceChoice(other), false);
});

test("light and dark are drawn as chosen, whatever the system is in", () => {
  assert.equal(resolveAppearance("light", true), "light");
  assert.equal(resolveAppearance("dark", false), "dark");
});

test("the system's appearance is drawn when the choice is system", () => {
  assert.equal(resolveAppearance("system", true), "dark");
  assert.equal(resolveAppearance("system", false), "light");
});

test("a choice of system follows the system while the app is open", () => {
  const os = system(false);
  const drawn = [];

  const stop = followAppearance("system", (next) => drawn.push(next), os);
  os.change(true);
  os.change(false);

  assert.deepEqual(os.asked, ["(prefers-color-scheme: dark)"]);
  assert.deepEqual(drawn, ["light", "dark", "light"]);
  stop();
});

test("a choice of dark stays dark when the system changes", () => {
  const os = system(false);
  const drawn = [];

  const stop = followAppearance("dark", (next) => drawn.push(next), os);
  os.change(true);
  os.change(false);

  assert.deepEqual(new Set(drawn), new Set(["dark"]));
  stop();
});

test("nothing is told after following is stopped", () => {
  const os = system(false);
  const drawn = [];

  const stop = followAppearance("system", (next) => drawn.push(next), os);
  stop();
  os.change(true);

  assert.deepEqual(drawn, ["light"]);
  assert.equal(os.listening(), 0);
});

test("an element is light until something says otherwise", () => {
  assert.equal(appearanceOf(element()), "light");
});

test("setting the appearance writes it, and says what was there before", () => {
  const root = element();

  assert.equal(setAppearance("dark", root), null);
  assert.equal(root.getAttribute(APPEARANCE_ATTRIBUTE), "dark");
  assert.equal(appearanceOf(root), "dark");
  assert.equal(setAppearance("light", root), "dark");
  assert.equal(setAppearance("light", root), "light");
});

test("setting a preset writes it, and says what was there before", () => {
  const root = element();

  assert.equal(setPreset("plum", root), null);
  assert.equal(root.getAttribute(PRESET_ATTRIBUTE), "plum");
  assert.equal(setPreset("clay", root), "plum");
});

test("a preset is written on the attribute the app's tokens were built with", () => {
  const root = element();

  setPreset("plum", root, "data-my-theme");

  assert.equal(root.getAttribute("data-my-theme"), "plum");
  assert.equal(root.getAttribute(PRESET_ATTRIBUTE), null);
});

test("the appearance and the preset are two attributes of one element", () => {
  const root = element();

  setAppearance("dark", root);
  setPreset("slate", root);

  assert.equal(root.writes(), 2);
  assert.equal(root.getAttribute(APPEARANCE_ATTRIBUTE), "dark");
  assert.equal(root.getAttribute(PRESET_ATTRIBUTE), "slate");
});

test("a value is a preset only if it is the id of one", () => {
  assert.equal(isPreset("plum"), true);
  assert.equal(isPreset("Plum"), false);
  assert.equal(isPreset(undefined), false);
  assert.equal(isPreset("ember", [{ id: "ember", label: "Ember" }]), true);
  assert.equal(isPreset("plum", [{ id: "ember", label: "Ember" }]), false);
});

/* ---------- the files this package ships, held to each other ---------- */

test("the list of presets is the base tokens' own, in their order", () => {
  const base = tokens.readBaseTokens();
  const build = tokens.buildTokens();

  assert.deepEqual(
    PRESETS,
    build.presets.map((id) => ({ id, label: base.themes[id].label })),
  );
  assert.equal(DEFAULT_PRESET, build.defaultPreset);
});

test("the attributes a page writes are the ones the tokens select by", () => {
  assert.equal(APPEARANCE_ATTRIBUTE, tokens.APPEARANCE_ATTRIBUTE);
  assert.equal(PRESET_ATTRIBUTE, tokens.DEFAULT_PRESET_ATTRIBUTE);
  assert.deepEqual(
    APPEARANCE_CHOICES.filter((choice) => choice !== "system"),
    tokens.APPEARANCES,
  );
});

test("tokens.css is what the build makes of the base tokens today", () => {
  assert.equal(
    read("tokens.css").replaceAll("\r\n", "\n"),
    tokens.baseCss(),
    "run `npm run tokens` in this package and commit tokens.css",
  );
});

test("the picker's styles read base tokens that exist, and no colour of their own", () => {
  const css = read("styles.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const known = new Set(
    tokens
      .buildTokens()
      .blocks.flatMap((block) => block.declarations)
      .filter((line) => !line.property)
      .map((line) => `${line.prefix}${line.name}`),
  );

  const used = [...css.matchAll(/var\((--[a-z0-9-]+)/g)].map(
    (match) => match[1],
  );
  assert.ok(used.length > 0);
  for (const name of used) {
    assert.ok(name.startsWith("--ls-"), `${name} is not a base token`);
    assert.ok(known.has(name), `${name} does not exist`);
  }
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(css, /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(/);
});

test("every rule of the picker's styles starts with one class of this package", () => {
  const css = read("styles.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((match) =>
    match[1].trim(),
  );

  assert.ok(selectors.length > 0);
  for (const selector of selectors)
    assert.match(
      selector,
      /^\.ls-theme-[a-z-]+(:has\(\.ls-theme-[a-z:-]+\))?$/,
    );
});
