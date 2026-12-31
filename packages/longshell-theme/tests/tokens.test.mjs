/**
 * The token build, through what an app calls: `buildTokens` and `renderCss`.
 *
 * Each test builds two small files written here, so that what fails is the one
 * thing the test changed. The last tests build the base tokens this package
 * ships.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { colourOf, contrast, mixOklab } from "../tokens/colour.mjs";
import {
  buildTokens,
  mergeTokens,
  readBaseTokens,
  renderCss,
  TokenBuildError,
} from "../tokens/index.mjs";

/** A base file with one of everything, that builds on its own. */
const baseFile = () => ({
  $meta: { prefix: "--ls-" },
  font: { ui: "system-ui, sans-serif" },
  type: {
    body: {
      font: "ui",
      size: 13.5,
      weight: 400,
      lineHeight: 1.5,
      tracking: "0",
    },
  },
  space: { 1: 4 },
  motion: { fast: "80ms", ease: "linear" },
  elevation: { light: { card: "0 1px 2px #0001" }, dark: { card: "none" } },
  mix: { light: { soft: "10%" }, dark: { soft: "15%" } },
  color: {
    neutral: {
      $prefix: "",
      surface: { light: "#FFFFFF", dark: "#16171E" },
      ink: { light: "#171923", dark: "#E9EAF2" },
    },
  },
  themes: {
    indigo: {
      label: "Indigo",
      default: true,
      accent: { light: "#5B4DEF", dark: "#887DF2" },
      "on-accent": { light: "#FFFFFF", dark: "#101116" },
    },
    clay: {
      label: "Clay",
      accent: { light: "#A9482C", dark: "#DD8A6C" },
      "on-accent": { light: "#FFFFFF", dark: "#101116" },
    },
  },
  derived: {
    "accent-soft": "color-mix(in oklab, {accent} {mix-soft}, {surface})",
  },
  contrast: [
    { of: "ink", on: "surface", min: 4.5 },
    { of: "on-accent", on: "accent", min: 4.5, label: "label on accent" },
  ],
});

/** An app's file: a badge of its own, drawn on the base's surface. */
const appFile = () => ({
  $meta: { prefix: "--my-" },
  size: { badge: 18 },
  color: {
    badge: {
      fill: { light: "#12946A", dark: "#66D4A1" },
      mark: { light: "#FFFFFF", dark: "#101116" },
    },
  },
  derived: {
    "badge-soft": "color-mix(in oklab, {badge-fill} {mix-soft}, {surface})",
  },
  contrast: [{ of: "badge-mark", on: "badge-fill", min: 3 }],
});

/** The problems a build stops with, or an empty list if it does not stop. */
function problemsOf(files) {
  try {
    buildTokens(files);
    return [];
  } catch (error) {
    assert.ok(error instanceof TokenBuildError, String(error));
    return error.problems;
  }
}

const cssOf = (files) => renderCss(buildTokens(files).blocks);

/* ---------- the merge ---------- */

test("the two files build as one set, each token under its own prefix", () => {
  const css = cssOf({ base: baseFile(), app: appFile() });

  assert.match(css, /--ls-surface: #FFFFFF;/);
  assert.match(css, /--ls-space-1: 4px;/);
  assert.match(css, /--my-badge-fill: #12946A;/);
  assert.match(css, /--my-size-badge: 18px;/);
  assert.doesNotMatch(css, /--my-surface/);
  assert.doesNotMatch(css, /--ls-badge/);
});

test("an app token may refer to a base token, and is written with the base's prefix for it", () => {
  const css = cssOf({ base: baseFile(), app: appFile() });

  assert.match(
    css,
    /--my-badge-soft: color-mix\(in oklab, var\(--my-badge-fill\) var\(--ls-mix-soft\), var\(--ls-surface\)\);/,
  );
});

test("the base builds with no app file at all", () => {
  const css = cssOf({ base: baseFile() });

  assert.match(css, /--ls-accent: #5B4DEF;/);
  assert.doesNotMatch(css, /--my-/);
});

test("the merged set is in the format of the files, with the app's tokens after the base's", () => {
  const merged = mergeTokens(baseFile(), appFile());

  assert.deepEqual(Object.keys(merged.color), ["neutral", "badge"]);
  assert.deepEqual(merged.size, { badge: 18 });
  assert.equal(merged.contrast.length, 3);
});

/* ---------- gaps ---------- */

test("a value missing from the merged set stops the build: an app colour with no dark value", () => {
  const app = appFile();
  delete app.color.badge.fill.dark;

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.message]),
    [["missing", "color.badge.fill has no dark value."]],
  );
});

test("a value missing from the merged set stops the build: a reference to a token neither file has", () => {
  const app = appFile();
  app.derived["badge-soft"] = "color-mix(in oklab, {badge-fill} 10%, {paper})";

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.message]),
    [
      [
        "missing",
        "derived.badge-soft refers to {paper}, and no token has that name.",
      ],
    ],
  );
});

test("a value missing from the merged set stops the build: an app preset without a colour the base's presets have", () => {
  const app = appFile();
  app.themes = { moss: { accent: { light: "#3F6B3A", dark: "#9CC796" } } };

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.message]),
    [["missing", "themes.moss has no on-accent, which another preset has."]],
  );
});

test("a gap in the base file stops the build too, and every gap is listed at once", () => {
  const base = baseFile();
  delete base.color.neutral.ink.light;
  delete base.type.body.size;
  delete base.mix.dark.soft;

  const problems = problemsOf({ base });

  assert.deepEqual(
    problems.map((problem) => problem.message),
    [
      "type.body has no size.",
      "mix.soft has no dark value.",
      "color.neutral.ink has no light value.",
    ],
  );
  assert.ok(problems.every((problem) => problem.kind === "missing"));
});

test("a pair that names a token neither file has is a gap", () => {
  const app = appFile();
  app.contrast.push({ of: "badge-mark", on: "badge-fil", min: 3 });

  const [problem, ...rest] = problemsOf({ base: baseFile(), app });

  assert.equal(rest.length, 0);
  assert.equal(problem.kind, "missing");
  assert.match(problem.message, /names "badge-fil" as "on"/);
});

/* ---------- overrides ---------- */

test("a base token set again by the app, and not marked as an override, stops the build", () => {
  const app = appFile();
  app.color.neutral = { surface: { light: "#FAFAF7", dark: "#16171E" } };

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.path]),
    [["override", "color.neutral.surface"]],
  );
  assert.equal(
    problems[0].message,
    "color.neutral.surface is already a base token, and the app's file sets it too. To replace it on purpose, add \"color.neutral.surface\" to $meta.overrides in the app's file.",
  );
});

test("the same holds for a token that is not a colour, and for a preset's accent", () => {
  const app = appFile();
  app.space = { 1: 6 };
  app.themes = { clay: { accent: { light: "#8F3B22", dark: "#DD8A6C" } } };

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.path]),
    [
      ["override", "space.1"],
      ["override", "themes.clay.accent"],
    ],
  );
});

test("a marked override passes, and the app's value is written under the base's name", () => {
  const app = appFile();
  app.$meta.overrides = ["color.neutral.surface", "font.ui"];
  app.color.neutral = { surface: { light: "#FAFAF7", dark: "#16171E" } };
  app.font = { ui: "Inter, sans-serif" };

  const css = cssOf({ base: baseFile(), app });

  assert.match(css, /--ls-surface: #FAFAF7;/);
  assert.match(css, /--ls-font-ui: Inter, sans-serif;/);
  assert.doesNotMatch(css, /#FFFFFF;\n  --ls-ink/);
  assert.doesNotMatch(css, /--my-surface|--my-font-ui/);
});

test("a mark for a token the base does not have, or that the app does not set, stops the build", () => {
  const app = appFile();
  app.$meta.overrides = ["color.neutral.paper", "color.neutral.ink"];

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.path]),
    [
      ["override", "color.neutral.paper"],
      ["override", "color.neutral.ink"],
    ],
  );
});

test("an app file may not take the base's prefix, and must name one", () => {
  const taken = appFile();
  taken.$meta.prefix = "--ls-";
  const none = appFile();
  delete none.$meta.prefix;

  assert.equal(problemsOf({ base: baseFile(), app: taken })[0].kind, "format");
  assert.equal(problemsOf({ base: baseFile(), app: none })[0].kind, "format");
});

test("the app may not change what a base group or preset says of itself, unless it is marked", () => {
  const base = baseFile();
  base.color.neutral.$exempt = [];
  const app = appFile();
  app.color.neutral = { $exempt: ["ink"] };
  app.themes = { clay: { default: true } };

  const problems = problemsOf({ base, app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.path]),
    [
      ["override", "color.neutral.$exempt"],
      ["override", "themes.clay.default"],
    ],
  );
  assert.equal(
    problems[1].message,
    "themes.clay is the base's, and the app's file sets its default. To change it on purpose, add \"themes.clay.default\" to $meta.overrides in the app's file.",
  );

  app.$meta.overrides = ["color.neutral.$exempt", "themes.clay.default"];
  assert.equal(buildTokens({ base, app }).defaultPreset, "clay");
});

test("a pair over a base group still covers every colour of it when the app lists some as exempt without a mark", () => {
  const base = baseFile();
  base.contrast = [{ of: { group: "neutral" }, on: "surface", min: 4.5 }];
  base.color.neutral = {
    $prefix: "",
    surface: { light: "#FFFFFF", dark: "#16171E" },
    ink: { light: "#DDDDDD", dark: "#E9EAF2" },
  };
  base.color.neutral.$exempt = ["surface"];
  const app = appFile();
  app.color.neutral = { $exempt: ["surface", "ink"] };

  const kinds = problemsOf({ base, app }).map((problem) => problem.kind);

  /* It stops on the mark, before the faint ink could go unseen. */
  assert.deepEqual(kinds, ["override"]);
  assert.deepEqual(
    problemsOf({ base }).map((problem) => problem.kind),
    ["contrast"],
  );
});

/* ---------- references ---------- */

test("a reference in a colour is refused, and the message says where it belongs", () => {
  const app = appFile();
  app.color.badge.chip = { light: "{accent}", dark: "{accent}" };
  app.contrast.push({ of: "badge-mark", on: "badge-chip", min: 3 });

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.message]),
    [
      [
        "format",
        "color.badge.chip refers to another token with {…}, and only a token in derived may. Move it to derived.",
      ],
    ],
  );
});

test("so is one in a colour given once, in a preset, and in a token that is not a colour", () => {
  const app = appFile();
  app.color.badge.word = "{ink}";
  app.size.badge = "{space-1}";
  app.themes = {
    moss: {
      accent: { light: "{badge-fill}", dark: "#9CC796" },
      "on-accent": { light: "#FFFFFF", dark: "#101116" },
    },
  };

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.path]),
    [
      ["format", "size.badge"],
      ["format", "color.badge.word"],
      ["format", "themes.moss.accent"],
    ],
  );
});

test("a reference in a colour to a token neither file has is a problem with a name, not a crash", () => {
  const app = appFile();
  app.color.badge.chip = { light: "{nope}", dark: "#000000" };

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.path]),
    [["format", "color.badge.chip"]],
  );
});

test("the same colour written in derived is checked in every preset", () => {
  const app = appFile();
  app.derived["badge-chip"] = "{accent}";
  app.contrast.push({ of: "ink", on: "badge-chip", min: 4.5, only: "light" });

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.check.preset]),
    [
      ["contrast", "indigo"],
      ["contrast", "clay"],
    ],
  );
});

test("a contrast section that is not a list is a problem with a name, not a crash", () => {
  const app = appFile();
  app.contrast = { of: "badge-mark", on: "badge-fill", min: 3 };

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.message]),
    [
      [
        "format",
        "The app's file's contrast must be a list of pairs, in square brackets.",
      ],
    ],
  );
});

test("a pair held to an appearance that is misspelt is a problem, and not a pair nobody checks", () => {
  const app = appFile();
  app.color.badge.word = { light: "#FEFEFE", dark: "#FEFEFE" };
  app.contrast.push({
    of: "badge-word",
    on: "surface",
    min: 4.5,
    only: "lgiht",
  });

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.message]),
    [
      [
        "format",
        'contrast[1] in the app\'s file has "only": "lgiht". It must be "light" or "dark", or left out.',
      ],
    ],
  );
});

test("a value that is not a group, set where the base has one, is refused and takes no base token away", () => {
  for (const [change, path] of [
    [(app) => (app.space = null), "space"],
    [(app) => (app.type = "none"), "type"],
    [(app) => (app.color.neutral = null), "color.neutral"],
    [(app) => (app.themes = { clay: null }), "themes.clay"],
    [(app) => (app.themes = { indigo: "x" }), "themes.indigo"],
    [(app) => (app.mix = { dark: null }), "mix.dark"],
  ]) {
    const app = appFile();
    change(app);

    const problems = problemsOf({ base: baseFile(), app });

    assert.deepEqual(
      problems.map((problem) => [problem.kind, problem.path]),
      [["format", path]],
      path,
    );
  }
  assert.equal(
    problemsOf({ base: baseFile(), app: { ...appFile(), space: null } })[0]
      .message,
    "space is a group of tokens in the base file, and the app's file gives it null. Give it a group, in curly brackets, or leave it out.",
  );
});

test("a value that is not a group is refused where the base has nothing, and what describes a group is not", () => {
  for (const [change, path, given] of [
    [(app) => (app.gap = 5), "gap", "5"],
    [(app) => (app.gap = [4, 8]), "gap", "[4,8]"],
    [(app) => (app.color.chip = "#12946A"), "color.chip", '"#12946A"'],
    [(app) => (app.themes = { moss: null }), "themes.moss", "null"],
  ]) {
    const app = appFile();
    change(app);

    const problems = problemsOf({ base: baseFile(), app });

    assert.deepEqual(
      problems.map(({ kind, path, message }) => [kind, path, message]),
      [
        [
          "format",
          path,
          `The app's file gives ${path} ${given}, and only a group of tokens goes there. Give it a group, in curly brackets, or leave it out.`,
        ],
      ],
    );
  }

  const app = appFile();
  app.note = "Ours.";
  app.$source = "a design file";
  app.color.note = "The badge is the only colour of ours.";
  app.color.$source = "a design file";
  assert.deepEqual(problemsOf({ base: baseFile(), app }), []);
});

test("a type style names its font by key, and a reference written there is refused", () => {
  const app = appFile();
  app.type = {
    mine: {
      font: "{font-ui}",
      size: 12,
      weight: 400,
      lineHeight: 1.4,
      tracking: "0",
    },
  };

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.message]),
    [
      [
        "format",
        'type.mine must name its font by a key of font, such as "ui". It has "{font-ui}".',
      ],
    ],
  );
});

test("overrides that are not a list are a problem with a name, not one for each letter", () => {
  const app = appFile();
  app.$meta.overrides = "font.ui";

  const problems = problemsOf({ base: baseFile(), app });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.path]),
    [["format", "$meta.overrides"]],
  );
});

test("a file that says something about itself in the wrong shape is refused by name", () => {
  for (const [change, path, words] of [
    [
      (app) => (app.contrast = [null]),
      "contrast",
      /contrast\[0\] must be a pair/,
    ],
    [
      (app) => (app.contrast = ["badge-mark"]),
      "contrast",
      /contrast\[0\] must be a pair/,
    ],
    [
      (app) => (app.contrast = [{ of: [], on: "surface", min: 3 }]),
      "contrast",
      /contrast\[0\] has an empty "of" list, so it would check nothing\./,
    ],
    [
      (app) => (app.contrast = [{ of: "badge-mark", on: [], min: 3 }]),
      "contrast",
      /has an empty "on" list/,
    ],
    [
      (app) => (app.contrast[0].label = 5),
      "contrast",
      /has a "label" that is not text\./,
    ],
    [
      (app) => (app.$meta.presetAttribute = 'data-x"] *, [y'),
      "$meta.presetAttribute",
      /must be the name of an attribute/,
    ],
    [
      (app) => (app.$meta.presetAttribute = 5),
      "$meta.presetAttribute",
      /It is 5\./,
    ],
    [
      (app) => (app.$meta.presetAttribute = true),
      "$meta.presetAttribute",
      /must be the name of an attribute.* It is true\./,
    ],
    [
      (app) => (app.$meta.presetAttribute = null),
      "$meta.presetAttribute",
      /must be the name of an attribute.* It is null\./,
    ],
    [
      (app) => (app.color.neutral = { $prefix: 5 }),
      "color.neutral.$prefix",
      /^The app's file's color\.neutral\.\$prefix must be text/,
    ],
    [
      (app) => (app.color.badge.$prefix = "my badge "),
      "color.badge.$prefix",
      /small letters, digits and hyphens/,
    ],
    [
      (app) => (app.color.badge.$exempt = "fill"),
      "color.badge.$exempt",
      /must be a list of the group's keys/,
    ],
    [
      (app) =>
        (app.color.badge["Big Fill"] = { light: "#000000", dark: "#FFFFFF" }),
      "color.badge.Big Fill",
      /would be written as badge-Big Fill, which is not a name a stylesheet takes/,
    ],
  ]) {
    const app = appFile();
    change(app);

    const problems = problemsOf({ base: baseFile(), app });

    assert.deepEqual(
      problems.map((problem) => [problem.kind, problem.path]),
      [["format", path]],
      String(words),
    );
    assert.match(problems[0].message, words);
  }
});

test("the base file is held to the same shapes", () => {
  const base = baseFile();
  base.contrast.push(null);
  base.color.neutral.$prefix = 5;

  const problems = problemsOf({ base });

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.path]),
    [
      ["format", "color.neutral.$prefix"],
      ["format", "contrast"],
    ],
  );
  assert.match(
    problems[1].message,
    /^The base file's contrast\[2\] must be a pair/,
  );
});

/* ---------- contrast ---------- */

test("faint text inside the base file stops the build, with or without an app", () => {
  const base = baseFile();
  base.color.neutral.ink.dark = "#4A4E60";

  for (const files of [{ base }, { base, app: appFile() }]) {
    const problems = problemsOf(files);

    assert.equal(problems.length, 1);
    assert.equal(problems[0].kind, "contrast");
    assert.equal(problems[0].where, "base");
    assert.equal(
      problems[0].message,
      "ink on surface is too faint in dark: #4A4E60 on #16171E is 2.17 to 1, and it needs 4.5 to 1. Both colours are in the base file.",
    );
  }
});

test("a faint pair inside the app's file stops the build", () => {
  const app = appFile();
  app.color.badge.mark.light = "#3FB58B";

  const problems = problemsOf({ base: baseFile(), app });

  assert.equal(problems.length, 1);
  assert.equal(problems[0].kind, "contrast");
  assert.equal(problems[0].where, "app");
  assert.match(
    problems[0].message,
    /^badge-mark on badge-fill is too faint in light: #3FB58B on #12946A is [\d.]+ to 1, and it needs 3 to 1\. Both colours are in the app's file\.$/,
  );
});

test("a faint pair that appears only once the two are merged stops the build: an app colour on a base surface", () => {
  const base = baseFile();
  const app = appFile();
  app.color.badge.label = { light: "#8A8FA3", dark: "#A6AABC" };
  app.contrast.push({ of: "badge-label", on: "surface", min: 4.5 });

  /* Neither file is at fault alone: the base builds, and the pair needs both. */
  assert.deepEqual(problemsOf({ base }), []);
  const problems = problemsOf({ base, app });

  assert.equal(problems.length, 1);
  assert.equal(problems[0].kind, "contrast");
  assert.equal(problems[0].where, "merged");
  assert.match(
    problems[0].message,
    /^badge-label on surface is too faint in light: #8A8FA3 on #FFFFFF is [\d.]+ to 1, and it needs 4\.5 to 1\. This shows only once the two files are merged\.$/,
  );
});

test("a faint pair that appears only once the two are merged stops the build: a marked override under the base's own text", () => {
  const base = baseFile();
  const app = appFile();
  app.$meta.overrides = ["color.neutral.surface"];
  app.color.neutral = { surface: { light: "#FFFFFF", dark: "#C9CCDA" } };

  assert.deepEqual(problemsOf({ base }), []);
  const problems = problemsOf({ base, app });

  /* The pair is the base's and so is the ink. Only the surface under it moved. */
  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.where, problem.check.of]),
    [["contrast", "merged", "ink"]],
  );
  assert.equal(problems[0].check.file, "base");
  assert.equal(problems[0].check.appearance, "dark");
});

test("a pair on a colour that is mixed is checked against the mix a browser would draw", () => {
  const base = baseFile();
  base.contrast.push({ of: "accent", on: "accent-soft", min: 3 });

  const { checks } = buildTokens({ base });
  const check = checks.find(
    (one) =>
      one.on === "accent-soft" &&
      one.preset === "indigo" &&
      one.appearance === "light",
  );

  assert.equal(check.bg, mixOklab("#5B4DEF", "#FFFFFF", 0.1));
  assert.equal(check.ratio, contrast("#5B4DEF", check.bg));
});

test("a pair is checked in every preset and both appearances, and a faint one names where", () => {
  const base = baseFile();
  base.themes.clay["on-accent"].dark = "#DDDDDD";

  const problems = problemsOf({ base });

  assert.equal(problems.length, 1);
  assert.match(
    problems[0].message,
    /^label on accent is too faint in clay, dark: /,
  );
  assert.equal(buildTokens({ base: baseFile() }).checks.length, 2 + 2 * 2);
});

test("a pair may be held to one appearance, take its floor from a token, and cover a group but for its exempt colours", () => {
  const app = appFile();
  app.screen = { floor: 3 };
  app.color.screen = { paper: "#282C34" };
  app.color.inks = {
    $prefix: "screen-",
    $exempt: ["black"],
    black: "#1D1F21",
    red: "#CC6666",
    white: "#C5C8C6",
  };
  app.contrast = [
    {
      of: { group: "inks" },
      on: "screen-paper",
      min: "screen-floor",
      kind: "screen",
    },
    { of: "badge-fill", on: "surface", min: 3, only: "dark" },
  ];

  const { checks } = buildTokens({ base: baseFile(), app });
  const mine = checks.filter((check) => check.file === "app");

  assert.deepEqual(
    mine.map((check) => [check.of, check.appearance, check.min, check.kind]),
    [
      ["screen-red", null, 3, "screen"],
      ["screen-white", null, 3, "screen"],
      ["badge-fill", "dark", 3, "non-text"],
    ],
  );
});

test("a pair on a colour with transparency cannot be checked, and says so", () => {
  const base = baseFile();
  base.derived["accent-ring"] =
    "color-mix(in oklab, {accent} 14%, transparent)";
  base.contrast.push({ of: "ink", on: "accent-ring", min: 3 });

  const problems = problemsOf({ base });

  assert.equal(problems[0].kind, "contrast");
  assert.match(
    problems[0].message,
    /^ink on accent-ring cannot be checked in indigo, light: accent-ring is /,
  );
});

test("the arithmetic: black on white is 21 to 1, and a mix of all of one colour is that colour", () => {
  assert.equal(Math.round(contrast("#000000", "#FFFFFF")), 21);
  assert.equal(mixOklab("#5B4DEF", "#FFFFFF", 1), "#5B4DEF");
  assert.equal(mixOklab("#5B4DEF", "#FFFFFF", 0), "#FFFFFF");
  assert.equal(colourOf("rgba(0, 0, 0, 0.4)"), null);
});

/* ---------- the stylesheet ---------- */

test("a preset's colours are set where the preset is selected, and the first block draws the default", () => {
  const { blocks, defaultPreset } = buildTokens({ base: baseFile() });

  assert.equal(defaultPreset, "indigo");
  assert.deepEqual(
    blocks.map((block) => block.selector),
    [
      ":root",
      ":root",
      '[data-theme="light"]',
      '[data-theme="dark"]',
      '[data-theme="light"][data-ls-theme="indigo"]',
      '[data-theme="dark"][data-ls-theme="indigo"]',
      '[data-theme="light"][data-ls-theme="clay"]',
      '[data-theme="dark"][data-ls-theme="clay"]',
      ":root, [data-theme]",
      ":root",
    ],
  );
  const clayDark = blocks.find(
    (block) => block.preset === "clay" && block.appearance === "dark",
  );
  assert.deepEqual(
    clayDark.declarations.map((line) => [line.prefix + line.name, line.value]),
    [
      ["--ls-accent", "#DD8A6C"],
      ["--ls-on-accent", "#101116"],
    ],
  );
});

test("the attribute that selects a preset is the app's to name", () => {
  const app = appFile();
  app.$meta.presetAttribute = "data-my-theme";

  const css = cssOf({ base: baseFile(), app });

  assert.match(css, /\[data-theme="dark"\]\[data-my-theme="clay"\] \{/);
  assert.doesNotMatch(css, /data-ls-theme/);
});

test("each line of a block says which file its token is from, so an app can add to it", () => {
  const { blocks } = buildTokens({ base: baseFile(), app: appFile() });
  const owners = new Set(
    blocks.flatMap((block) =>
      block.declarations
        .filter((line) => line.name)
        .map((line) => `${line.owner} ${line.prefix}`),
    ),
  );

  assert.deepEqual([...owners].sort(), ["app --my-", "base --ls-"]);
});

test("every duration is set to nothing when the system asks for less motion, and nothing else is", () => {
  const app = appFile();
  app.motion = { pulse: "1800ms", turns: "infinite" };

  const css = cssOf({ base: baseFile(), app });

  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\) \{\n  :root \{\n    --ls-motion-fast: 0ms;\n    --my-motion-pulse: 0ms;\n  \}\n\}/,
  );
});

/* ---------- the base tokens this package ships ---------- */

test("the shipped base tokens build on their own, every one under --ls-", () => {
  const { blocks, checks, presets } = buildTokens();
  const lines = blocks.flatMap((block) => block.declarations);

  assert.ok(lines.length > 0);
  assert.ok(lines.every((line) => line.property || line.prefix === "--ls-"));
  assert.ok(checks.length > 0);
  assert.ok(checks.every((check) => check.pass && check.where === "base"));
  assert.deepEqual(presets, readBaseTokens().$meta.axes.theme);
});

test("the shipped base tokens cover what a package's styles rely on", () => {
  const { names } = buildTokens();

  for (const name of [
    "font-ui",
    "type-body-size",
    "space-1",
    "size-control",
    "radius-control",
    "border-hairline",
    "motion-fast",
    "shadow-menu",
    "surface",
    "ink",
    "warn",
    "danger",
    "accent",
    "accent-text",
    "on-accent",
    "accent-soft",
    "focus-ring",
  ]) {
    assert.ok(names.has(name), name);
  }
});
