#!/usr/bin/env node
/**
 * LongClaw design-token accessibility checker.
 *
 * Reads the merged tokens (LongClaw's design-tokens.json over Longshell's base,
 * LC-319p 1.3a) and reports:
 *   1. WCAG 2.1 AA text contrast (≥ 4.5:1) for every text-bearing pair,
 *      across all theme presets × both appearances.
 *   2. WCAG 2.1 AA non-text contrast (≥ 3:1) for status/priority glyphs,
 *      focus indication, and accent fills.
 *   3. Human/agent accent distinction under normal vision and simulated
 *      protanopia, deuteranopia and tritanopia (Machado 2009, severity 1.0),
 *      reported as CIE76 ΔE with lightness deltas.
 *
 * The contrast pairs are no longer listed here. Each token file declares its
 * own under `contrast`, and the token build checks them over the merged set and
 * fails on a faint one, so 1 and 2 are that build's results, printed. Soft/tint
 * derivations are worked out there with the CSS color-mix(in oklab, …) math, so
 * the checked values are the values that ship. 3 is still checked here: the
 * agent is LongClaw's, and the build knows nothing of a second actor.
 *
 * Usage:  node scripts/a11y-check.mjs [--write]
 *   --write   regenerate ../accessibility.md from the results
 * Exits non-zero if any hard requirement fails.
 */

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildLongClawTokens } from "../../../../apps/desktop/src/tokens/tokens.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/* LC-192: the one token set. This used to read a fork under ../tokens/ that
   stopped tracking the shipped tokens at LC-183, so every AA number below was
   proved against values the app did not use. An explicit path may be passed to
   check a candidate for LongClaw's file before landing it. */
let build;
try {
  build = buildLongClawTokens(process.argv.find((a) => a.endsWith(".json")));
} catch (error) {
  if (error.name !== "TokenBuildError") throw error;
  console.error(error.message);
  process.exit(1);
}
const tokens = build.tokens;

/* ---------- color math ---------- */

const hex2rgb = (hex) => {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
};
const rgb2hex = (rgb) =>
  "#" + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const unlin = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

const luminance = (hex) => {
  const [r, g, b] = hex2rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/* CVD simulation — Machado, Oliveira & Fernandes (2009), severity 1.0, linear RGB */
const CVD = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
const simulate = (hex, kind) => {
  const rgb = hex2rgb(hex).map(lin);
  const m = CVD[kind];
  return rgb2hex(m.map((row) => row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]).map(unlin));
};

/* CIE Lab (D65) + ΔE76 */
const srgb2lab = (hex) => {
  const [r, g, b] = hex2rgb(hex).map(lin);
  const [x, y, z] = [
    (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883,
  ].map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116));
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const deltaE = (a, b) => {
  const A = srgb2lab(a), B = srgb2lab(b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
};

/* ---------- checks ---------- */

const APPEARANCES = ["light", "dark"];
const THEMES = build.presets;

const results = { text: [], terminal: [], nonText: [], cvd: [] };
let failures = 0;

/* Every pair the build checked, in the three tables this has always written.
   A build that got this far has no faint pair, so these all pass; the build is
   what fails on one. */
const BUCKET = { text: "text", terminal: "terminal", "non-text": "nonText" };
for (const check of build.checks) {
  const scope = check.preset
    ? `${check.preset} · ${check.appearance}`
    : check.appearance
      ? `system · ${check.appearance}`
      : "terminal";
  if (!check.pass) failures++;
  results[BUCKET[check.kind] ?? "nonText"].push({
    scope,
    label: check.label,
    fg: check.fg,
    bg: check.bg,
    ratio: check.ratio,
    min: check.min,
    pass: check.pass,
  });
}

/* human/agent distinction, per theme */
for (const theme of THEMES) {
  for (const app of APPEARANCES) {
    const scope = `${theme} · ${app}`;
    const human = tokens.themes[theme].accent[app];
    const agent = tokens.color.agent["accent-agent"][app];

    /* CVD distinction: the brand-critical pair */
    for (const kind of ["normal", "protanopia", "deuteranopia", "tritanopia"]) {
      const h = kind === "normal" ? human : simulate(human, kind);
      const a = kind === "normal" ? agent : simulate(agent, kind);
      const dE = deltaE(h, a);
      const dL = Math.abs(srgb2lab(h)[0] - srgb2lab(a)[0]);
      /* ΔE ≥ 20: clearly distinct. 12–20: acceptable only because shape/typography
         redundancy always accompanies the hue (circle vs tile, sans vs mono). */
      const pass = dE >= 20 || (dE >= 12 && dL >= 10);
      if (!pass) failures++;
      results.cvd.push({ scope, kind, human: h, agent: a, dE, dL, pass });
    }
  }
}

/* ---------- report ---------- */

const fmt = (n) => n.toFixed(2);
const failWord = (p) => (p ? "pass" : "**FAIL**");

for (const row of [...results.text, ...results.terminal, ...results.nonText]) {
  if (!row.pass)
    console.error(`FAIL  [${row.scope}] ${row.label}: ${row.fg} on ${row.bg} = ${fmt(row.ratio)} (needs ${row.min})`);
}
for (const row of results.cvd) {
  if (!row.pass)
    console.error(`FAIL  [${row.scope}] ${row.kind}: human/agent ΔE ${fmt(row.dE)} ΔL ${fmt(row.dL)}`);
}

console.log(
  `\n${results.text.length + results.terminal.length + results.nonText.length} contrast pairs, ${results.cvd.length} CVD pairs — ${
    failures === 0 ? "all pass" : failures + " failure(s)"
  }`
);

if (process.argv.includes("--write")) {
  const lines = [];
  lines.push("# Accessibility & contrast results");
  lines.push("");
  lines.push("> Generated by `scripts/a11y-check.mjs --write`. Do not edit by hand — rerun after any token change.");
  lines.push("");
  lines.push("## Method");
  lines.push("");
  lines.push("- **Text contrast** — WCAG 2.1 AA for normal text (≥ 4.5:1). LongClaw's UI type runs 10.5–17 px, all below the AA large-text threshold, so 4.5:1 is applied everywhere text appears, except the terminal's ANSI colours.");
  lines.push(`- **Terminal ANSI colours** — ≥ ${tokens.terminal["min-contrast"]}:1, the palette's \`min-contrast\` token, which is below AA for text of this size. xterm.js lifts text to the same floor as it draws, so ${tokens.color["terminal-colours"].$exempt.map((name) => `\`${name}\``).join(" and ")}, declared under it, are not listed; \`npm run matrix\` checks them as drawn. The terminal's default ink is held to 4.5:1 with the rest of the text.`);
  lines.push("- **Non-text contrast** — WCAG 2.1 AA for UI components and graphical objects (≥ 3:1): status and priority glyphs, accent fills, check marks, focus indication.");
  lines.push("- **Soft/tint surfaces** are computed with the same `color-mix(in oklab, …)` math the shipped CSS uses, so tested values are shipped values.");
  lines.push("- **Color-vision deficiency** — accents simulated with Machado, Oliveira & Fernandes (2009) matrices at severity 1.0 (protanopia, deuteranopia, tritanopia), compared as CIE76 ΔE and lightness delta ΔL.");
  lines.push("- **Pass rule for the human/agent pair** — ΔE ≥ 20, or ΔE ≥ 12 with ΔL ≥ 10. The relaxed tier is acceptable because hue is never the only channel: humans are circles set in the UI sans; agents are square terminal tiles set in mono with the ❯ prompt glyph and an `agent` badge. See components.md § Agent presence.");
  lines.push("");
  lines.push("## Text contrast (AA ≥ 4.5:1)");
  lines.push("");
  lines.push("| Scope | Pair | Colors | Ratio | Result |");
  lines.push("|---|---|---|---:|---|");
  for (const r of results.text)
    lines.push(`| ${r.scope} | ${r.label} | \`${r.fg}\` on \`${r.bg}\` | ${fmt(r.ratio)} | ${failWord(r.pass)} |`);
  lines.push("");
  lines.push(`## Terminal ANSI colours (≥ ${tokens.terminal["min-contrast"]}:1, not AA)`);
  lines.push("");
  lines.push("| Scope | Pair | Colors | Ratio | Result |");
  lines.push("|---|---|---|---:|---|");
  for (const r of results.terminal)
    lines.push(`| ${r.scope} | ${r.label} | \`${r.fg}\` on \`${r.bg}\` | ${fmt(r.ratio)} | ${failWord(r.pass)} |`);
  lines.push("");
  lines.push("## Non-text contrast (AA ≥ 3:1)");
  lines.push("");
  lines.push("| Scope | Pair | Colors | Ratio | Result |");
  lines.push("|---|---|---|---:|---|");
  for (const r of results.nonText)
    lines.push(`| ${r.scope} | ${r.label} | \`${r.fg}\` on \`${r.bg}\` | ${fmt(r.ratio)} | ${failWord(r.pass)} |`);
  lines.push("");
  lines.push("## Human/agent distinction under color-vision deficiency");
  lines.push("");
  lines.push("| Theme · appearance | Vision | Human → | Agent → | ΔE | ΔL | Result |");
  lines.push("|---|---|---|---|---:|---:|---|");
  for (const r of results.cvd)
    lines.push(`| ${r.scope} | ${r.kind} | \`${r.human}\` | \`${r.agent}\` | ${fmt(r.dE)} | ${fmt(r.dL)} | ${failWord(r.pass)} |`);
  lines.push("");
  lines.push("## Notes");
  lines.push("");
  lines.push("- Values adjusted from the approved visual reference to clear these gates are listed in `decisions.md` § Accessibility adjustments.");
  lines.push("- Label dots are reinforcement only (the chip text is the identifier) and are not held to 3:1; `ink-disabled` is used exclusively for disabled states, which WCAG exempts.");
  lines.push("- Backlog and Todo share a stroke color by design; the dash pattern is the distinction, which survives every CVD type.");
  lines.push("");
  writeFileSync(join(here, "../accessibility.md"), lines.join("\n"));
  console.log("wrote accessibility.md");
}

process.exit(failures === 0 ? 0 : 1);
