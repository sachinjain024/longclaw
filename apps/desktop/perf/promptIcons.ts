/**
 * The icon card for `npm run matrix` (LC-309v 4): every symbol the two common
 * prompt themes are documented to print, two prompts built from them, and a
 * line of ordinary text beside them.
 *
 * The lists are the private-use code points in Powerlevel10k's `nerdfont-v3`
 * icons (`internal/icons.zsh`) and in Starship's Nerd Font presets, read on
 * 2026-12-24. They are what those themes print, not a run of them.
 */

const points = (list: string) =>
  list
    .trim()
    .split(/\s+/)
    .map((point) => String.fromCodePoint(parseInt(point, 16)));

/** Drawn by xterm.js itself, so they need no font: Powerline's own. */
const DRAWN = points(`
  e0a0 e0a1 e0a2 e0b0 e0b1 e0b2 e0b3 e0b4 e0b5 e0b6 e0b7 e0b8 e0b9 e0ba e0bb
  e0bc e0bd e0be e0bf
`);

/** Powerline Extra, the power symbols, then the two themes'. */
const FROM_FONT = points(`
  e0a3 e0c0 e0c1 e0c2 e0c3 e0c4 e0c5 e0c6 e0c7 e0c8 e0ca e0cc e0cd e0ce e0cf
  e0d0 e0d1 e0d2 e0d4 e0d6 e0d7 23fb 23fc 23fd 23fe 2b58
  e20f e266 e608 e614 e617 e61f e620 e624 e626 e62b e62d e703 e728 e729 e72d
  e737 e738 e73c e73f e755 e757 e769 e76e e779 e77f e7a8 e7b1 ebd8 ebe8 f00b
  f00c f00d f013 f015 f017 f01a f01b f01c f023 f02b f055 f059 f06a f073 f07c
  f080 f09c f0a0 f0ac f0ae f0c3 f0e4 f113 f115 f126 f16b f179 f17a f17b f17c
  f185 f188 f1bb f1bd f1d3 f1da f1db f1eb f219 f240 f252 f270 f296 f300 f301
  f303 f304 f305 f306 f307 f309 f30a f30c f30d f30e f310 f312 f313 f314 f315
  f317 f319 f31b f31d f31f f322 f325 f327 f32b f32e f330 f332 f339 f360 f361
  f461 f464 f489 f49b f4a0 f02ad f0378 f03d7 f10fe f111b
  e235 e256 e275 e28e e606 e613 e61d e61e e627 e62c e62f e630 e634 e64c e660
  e666 e674 e677 e67a e67e e69a e6a1 e6a9 e6ac e6af e70e e70f e715 e718 e754
  e76f e777 e791 e794 e7c0 e7de e7fb e856 e873 e8a6 e8aa e8cc e8d0 eaa2 eaf4
  eb01 eb29 ef01 f001 f005 f019 f024 f03e f0c2 f0e0 f0ef f10c f120 f12a f132
  f186 f197 f1cd f22d f23f f302 f308 f31a f321 f326 f328 f32a f32d f32f f331
  f337 f37f f380 f385 f412 f418 f432 f434 f43a f467 f49d f4b7 f0018 f0035
  f0037 f0079 f0083 f0084 f008e f0091 f01a5 f0219 f0238 f033d f033e f035b
  f0372 f043f f0537 f0548 f06f3 f075a f078c f07d4 f07e2 f08c7 f08da f08db
  f08e8 f08ed f0c8b f0e4d f0ea1 f11f6 f137c f158a f1617 f179c
`);

/** No font holds these: what a missing symbol looks like, in each plane. */
const MISSING = points("f8f0 f1fff");

/** Columns between symbols, and rows between lines of them: room to see one
 *  that runs out of its cell. */
const STEP = { column: 3, row: 2 };
const PER_ROW = 34;
/** The first row of symbols, under the text and the prompts. */
const FIRST_ROW = 7;

/** In a colour of its own: xterm warms its cache with ASCII in the default one
 *  before or after the first draw, and the two are smoothed differently. */
const TEXT = "Ag@ 0O {} -> ❯ ✔ ✘ ♥ │ ╭─┬─╮ ├─┤ ╰─┴─╯ █▓▒░ é ü ñ";

const sgr = (codes: string, text: string) => `\x1b[${codes}m${text}\x1b[0m`;
const PROMPTS = [
  // Powerlevel10k's rainbow style.
  sgr("30;47", " \uf179 ") +
    sgr("37;44", "\ue0b0") +
    sgr("97;44", " \uf115 ~/repo ") +
    sgr("34;42", "\ue0b0") +
    sgr("30;42", " \uf113 \uf126 main ") +
    sgr("32", "\ue0b0") +
    "      " +
    sgr("33", "\ue0b2") +
    sgr("30;43", " 3s \uf252 ") +
    sgr("37;43", "\ue0b2") +
    sgr("30;47", " 12:30 \uf017 "),
  // Starship's rounded preset.
  sgr("35", "\ue0b6") +
    sgr("30;45", "\uf302 ~/repo ") +
    sgr("35;46", "\ue0b0") +
    sgr("30;46", " \uf418 main ") +
    sgr("36;42", "\ue0b0") +
    sgr("30;42", " \ue718 v26 \ue7a8 1.97 ") +
    sgr("32", "\ue0b4"),
  "\x1b[1;32m❯\x1b[0m git status",
];

const all = [...MISSING, ...DRAWN, ...FROM_FONT];
const lines: string[] = [];
for (let start = 0; start < all.length; start += PER_ROW)
  lines.push(
    all
      .slice(start, start + PER_ROW)
      .map((symbol) => ` ${symbol} `)
      .join(""),
  );

const at = (index: number) => ({
  symbol: all[index].codePointAt(0)!.toString(16),
  column: (index % PER_ROW) * STEP.column + 1,
  row: FIRST_ROW + Math.floor(index / PER_ROW) * STEP.row,
});

/** Where each symbol is, for the matrix to read back. */
export const ICON_CELLS = {
  textRow: 0,
  missing: MISSING.map((_, index) => at(index)),
  drawn: DRAWN.map((_, index) => at(MISSING.length + index)),
  fromFont: FROM_FONT.map((_, index) =>
    at(MISSING.length + DRAWN.length + index),
  ),
};

export const ICON_CARD =
  [sgr("97", TEXT), "", PROMPTS[0], "", PROMPTS[1], PROMPTS[2], ""].join(
    "\r\n",
  ) +
  "\r\n" +
  lines.join("\r\n".repeat(STEP.row)) +
  "\x1b[?25l";
