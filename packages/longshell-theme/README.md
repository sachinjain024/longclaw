# @longshell/theme

Design tokens for a desktop app, and the build that turns them into a
stylesheet.

There are base tokens here, and an app adds a file of its own in the same
format. The build merges the two. It stops, and says why, when a token has no
value, when the app sets a base token without saying it meant to, and when a
text colour is too faint to read.

The switch between light, dark and the system's appearance, and the theme
picker, are not in this package yet.

## Use it

```js
import { buildTokens, renderCss } from "@longshell/theme/tokens";
import { readFileSync, writeFileSync } from "node:fs";

const app = JSON.parse(readFileSync("tokens.json", "utf8"));
const { blocks } = buildTokens({ app });
writeFileSync("tokens.css", renderCss(blocks));
```

`buildTokens()` with no app file builds the base tokens alone.

A failed build throws a `TokenBuildError`. Its message lists every problem, and
`error.problems` has them one by one, each with a `kind`: `missing`,
`override`, `contrast` or `format`.

## What the base tokens cover

Type, space, size, radius, border, motion, elevation, the neutral colours, the
feedback colours, and one accent for each preset. They are written under the
prefix `--ls-`, which is fixed, so the styles of a package can rely on them.

The fonts are the system's own. An app with its own faces overrides
`font.display`, `font.ui` and `font.mono`.

## An app's file

```json
{
  "$meta": {
    "prefix": "--my-",
    "presetAttribute": "data-my-theme",
    "overrides": ["font.ui"]
  },
  "font": { "ui": "Inter, sans-serif" },
  "size": { "badge": 18 },
  "color": {
    "badge": {
      "fill": { "light": "#12946A", "dark": "#66D4A1" },
      "mark": { "light": "#FFFFFF", "dark": "#101116" }
    }
  },
  "derived": {
    "badge-soft": "color-mix(in oklab, {badge-fill} {mix-soft}, {surface})"
  },
  "contrast": [
    { "of": "badge-mark", "on": "badge-fill", "min": 3 },
    { "of": "badge-fill", "on": "surface", "min": 3 }
  ]
}
```

This gives `--my-size-badge`, `--my-badge-fill`, `--my-badge-mark` and
`--my-badge-soft`, and replaces the value of `--ls-font-ui`.

### The sections

| Section                               | What a token is called                                            | Where it is set                                      |
| ------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------- |
| `font`                                | `font-<key>`                                                      | the root                                             |
| `type`                                | `type-<key>-font`, `-size`, `-weight`, `-leading`, `-tracking`    | the root                                             |
| `space`, `size`, `radius`, `border`   | `<section>-<key>`; a plain number is in pixels                    | the root                                             |
| `motion`, and any section of your own | `<section>-<key>`, as written                                     | the root                                             |
| `elevation.light`, `elevation.dark`   | `shadow-<key>`                                                    | each appearance                                      |
| `mix.light`, `mix.dark`               | `mix-<key>`                                                       | each appearance                                      |
| `color.<group>`                       | `<group>-<key>`, or `<$prefix><key>` if the group has a `$prefix` | each appearance, or the root for a colour given once |
| `themes.<preset>`                     | the key, such as `accent`                                         | each preset and appearance                           |
| `derived`                             | the key                                                           | every element with an appearance                     |

A colour is `{ "light": …, "dark": … }`. A colour given as one string is the
same in both appearances.

A key called `note`, or one that starts with `$`, describes its group and is
not a token. Other fields beside `light` and `dark`, such as `role`, are yours
to use.

### References

A reference is written in `derived` and nowhere else. A `{name}` in a colour
or in any other token is an error that names the token.

In `derived`, `{name}` stands for the token of that name, whichever file it is
in. It is written as `var(…)` with that token's prefix, so a derived token
follows the preset and appearance of the element it is used on.

### Overrides

Setting a token the base already has is an error, unless its path is listed in
`$meta.overrides`. The path is the one in the file: `font.ui`,
`color.neutral.surface`, `themes.indigo.accent`, `mix.soft`. An override
replaces the whole token and keeps the base's name, so the styles of a package
pick it up.

A path in the list that the base does not have, or that your file does not
set, is an error too.

What a base group or preset says of itself is marked the same way: `$exempt` on
a base colour group is `color.<group>.$exempt`, and `default` on a base preset
is `themes.<preset>.default`. The same holds for every other value a base
preset has, such as `label`. A marked `default` makes that preset the default.

### Contrast

Each entry of `contrast` is a pair that must stay readable:

- `of` and `on` are token names. Either may be a list, and the pair is checked
  for every combination. `{ "group": "<colour group>" }` stands for every
  colour of that group, apart from those the group lists in `$exempt`.
- `min` is the ratio the pair must reach: 4.5 for text, 3 for glyphs and
  fills. It may be the name of a token that holds a number.
- `only` holds the pair to `"light"` or `"dark"`.
- `label` is what the pair is called in a message. `{of}` and `{on}` stand for
  the two names.
- `kind` is yours, for sorting the results. It is `text` at 4.5 and above and
  `non-text` below, unless you give one.

The pairs of both files are checked over the merged set, in every preset and
both appearances. So a pair of the base's is checked again against a surface
your file overrides, and a pair of yours may put your colour on a base
surface. A colour made with `color-mix(in oklab, …)` is worked out as a browser
would draw it. A colour with transparency cannot be checked, and a pair that
names one is an error.

`buildTokens` returns every pair it checked, with its two colours and its
ratio, as `checks`.

### The stylesheet

`buildTokens` returns `blocks`: each has a `selector` and its `declarations`,
and each declaration says whether its token is the `base`'s or the `app`'s. An
app that needs more in a block, such as its own name for a base token, adds
lines to the block before `renderCss`. A name that stands for a base token has
to be added in every block that sets the token, and not only on the root: a
custom property is worked out where it is declared, so one declared on the
root keeps the root's value inside an element that selects another preset.

An appearance is selected with `data-theme="light"` or `"dark"`. A preset is
selected with `data-ls-theme`, or the attribute `$meta.presetAttribute` names.
Both go on the same element.

## Tests

```sh
npm test
```
