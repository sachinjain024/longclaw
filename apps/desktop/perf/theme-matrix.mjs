#!/usr/bin/env node
/**
 * The visual regression matrix (V0-37): the real `App` over the perf harness's
 * stubbed IPC, driven through the core states in every theme preset × both
 * appearances, with rendered-style checks that fail the run — not a timing
 * job, so it holds on a shared CI runner where the interaction budgets cannot
 * (see ci.yml's note on the removed perf job).
 *
 * Two kinds of probe, per state:
 *   - contrast: computed text color against the effective (composited)
 *     background must clear WCAG AA 4.5:1. `scripts/a11y-check.mjs` proves the
 *     tokens can; this proves the components paired them correctly.
 *   - token: the element renders exactly the token named — the
 *     actor-distinction contract. An agent-attributed element carrying the
 *     human accent is a one-line CSS mistake no other check can see.
 * A probe that matches nothing fails: a renamed class must not hollow the
 * matrix silently.
 *
 * Screenshots of every state × axis land in dist-matrix/ as the visual
 * record; the exit code is the gate.
 *
 * Usage: npm run matrix   (vite build --config perf/vite.config.ts first)
 */

import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { webkit } from "playwright-core";

import { startPreview } from "./preview-server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, "../dist-matrix");
mkdirSync(OUT, { recursive: true });

const THEMES = ["indigo", "clay", "slate", "plum"];
const APPEARANCES = ["light", "dark"];
/** Small board: the matrix checks colors, not scale. */
const TICKETS = 24;
const AA_TEXT = 4.5;
/** The two accents must stay visibly apart once rendered. */
const MIN_ACCENT_DELTA_E = 10;
/** Summed RGB movement a hover/press/focus must produce to count as feedback. */
const MIN_FEEDBACK_DELTA = 6;

/* ---------- color math (node side) ---------- */

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]) =>
  0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** CIE76 ΔE over Lab, enough to assert "not the same color". */
const deltaE = (a, b) => {
  const toLab = ([r, g, b2]) => {
    const [x, y, z] = (() => {
      const [lr, lg, lb] = [r, g, b2].map((v) => lin(v / 255));
      return [
        0.4124 * lr + 0.3576 * lg + 0.1805 * lb,
        0.2126 * lr + 0.7152 * lg + 0.0722 * lb,
        0.0193 * lr + 0.1192 * lg + 0.9505 * lb,
      ];
    })();
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const [fx, fy, fz] = [x / 0.95047, y / 1, z / 1.08883].map(f);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  };
  const [l1, a1, b1] = toLab(a);
  const [l2, a2, b2] = toLab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
};

/* ---------- probes ---------- */

/**
 * `contrast` probes: text color vs effective background ≥ AA. `token` probes:
 * the property renders exactly the named `--lc-*` value. `distinct` pairs are
 * checked per state after sampling.
 */
/**
 * The interaction probes run on the board, where every control the design
 * system gives a hover or a press is on screen at once: the primary action, a
 * secondary, a card, and the one text field in the header.
 *
 * They name *variants*, not the screens the variants happen to sit on, so a
 * probe should be repointed rather than dropped when a control moves. The
 * secondary below has moved once already (LC-163).
 */
const BOARD_FEEDBACK = [
  {
    selector: ".content-header .primary",
    property: "background-color",
    action: "hover",
  },
  {
    selector: ".content-header .primary",
    property: "background-color",
    action: "press",
  },
  {
    // The rail's + tile (LC-291a 1.2), which replaced the side panel's
    // `Create project` / `Open folder` pair this probe watched since LC-163:
    // transparent at rest, `raised-hover` under the pointer, and a hover that
    // did not move it would be an add button that never answers.
    selector: ".rail-add .project-tile",
    property: "background-color",
    action: "hover",
  },
  {
    // The card's hover is a border in light and a fill in dark; the border is
    // the channel present in both. `:not(.acknowledged)` because the first card
    // wears the external-update acknowledgement, whose border deliberately
    // outranks hover — an acknowledged card keeps saying an agent touched it
    // while you point at it, so probing that one would assert the opposite of
    // the design.
    selector: ".ticket-row:not(.acknowledged)",
    property: "border-top-color",
    action: "hover",
  },
  {
    // `components.md:30` — focus is the ring *and* an accent border on the
    // control, and the border is the half a computed style can read.
    selector: ".filter-field",
    property: "border-top-color",
    action: "focus",
  },
];

const STATES = [
  {
    name: "board",
    contrast: [
      ".ticket-row strong",
      ".ticket-row .ticket-key",
      ".ticket-row.acknowledged-agent .actor",
      ".ticket-row.acknowledged-unknown .actor",
      ".board-column h3",
      // The project column's Board tab (LC-291a 1.3), which replaced the
      // side panel's project rows as the list of where you can be.
      ".tab-link .tab-name",
      // Was `.eyebrow` — the `LOCAL PROJECT` one, which the one-row header
      // dropped — then `.project-path`, until LC-68 made the path a chip, and
      // it left the header for the side panel's identity block with everything
      // else that named the project (LC-239w). It is still the shell's quiet
      // text, which is the pairing this probe exists to prove — and in the
      // panel it is `ink-3` against `--lc-bg`, which is the harder pair of the
      // two, not the easier.
      ".project-identity .path-chip",
      ".identity-text h1",
      ".content-header .primary",
      // Both halves of the view segment, which say which surface you are
      // looking at in ink alone since LC-243d took the accent fill off them:
      // the pressed one in `--lc-accent-human-text`, the other in `ink-3`, both
      // on the pill's own surface. The pressed half is also where the fill
      // coming back would show — `accent-human-text` over `accent-human` is the
      // same hue over itself, so this probe reads about 1:1 and fails hard,
      // which no probe on the fill's own token could do once the fill is gone.
      ".view-segment button.selected",
      ".view-segment button:not(.selected)",
    ],
    token: [
      {
        selector: ".content-header .primary",
        property: "background-color",
        token: "--lc-accent-human",
      },
      {
        // The ink itself, not just its contrast: a pressed half that drifted to
        // plain `ink` or to `accent-human` would still clear AA and would no
        // longer be the control LC-243d settled — the first says nothing about
        // being pressed, and the second is the fill's own token borrowed as
        // text, which on four of these ten axes is not the colour drawn to be
        // read on a surface. Those four are the ones this probe is for.
        selector: ".view-segment button.selected",
        property: "color",
        token: "--lc-accent-human-text",
      },
      {
        // The trace strip is dev-only chrome (devChrome.ts) and this build is
        // a release build, so the agent-accent contract is proven on the
        // designed element instead: the acknowledged card's footer.
        selector: ".ticket-row.acknowledged-agent .actor",
        property: "color",
        token: "--lc-accent-agent-text",
      },
      {
        // And the other half of the same contract: a change nothing claimed
        // wears `warn`, not the agent's green (LC-148).
        selector: ".ticket-row.acknowledged-unknown .actor",
        property: "color",
        token: "--lc-warn",
      },
    ],
    distinct: [
      {
        label: "human accent vs agent accent",
        a: {
          selector: ".content-header .primary",
          property: "background-color",
        },
        b: {
          selector: ".ticket-row.acknowledged-agent .actor",
          property: "color",
        },
      },
      {
        // The row that used to fail: an unattributed change wore the full agent
        // treatment *and* the warn triangle. Two cards side by side, one
        // attributed and one not, must not read as the same event kind — in
        // every theme, since a theme swaps the agent's hue but never `warn`'s.
        label: "agent accent vs unattributed warn",
        a: {
          selector: ".ticket-row.acknowledged-agent .actor",
          property: "color",
        },
        b: {
          selector: ".ticket-row.acknowledged-unknown .actor",
          property: "color",
        },
      },
    ],
  },
  {
    name: "list",
    contrast: [
      ".list-row strong",
      ".list-row-key",
      ".list-group-header",
      ".project-identity .path-chip",
    ],
    token: [],
    distinct: [],
  },
  {
    name: "panel",
    contrast: [
      ".panel-title",
      ".entry-heading strong",
      ".timeline-entry.agent .entry-heading strong",
      ".agent-badge",
      ".entry-meta",
      ".checklist label",
      // LC-97 and LC-98: both took `--lc-tile`, the one background token that
      // is near-black in *both* appearances, and left their ink to
      // inheritance — so every backtick in a description painted itself. The
      // matrix was green throughout, because no probe read a code surface.
      // These do, in every preset and both appearances — including code inside
      // a link, which keeps the link's accent rather than the code ink and so
      // is the one pairing naming that ink could have broken.
      ".markdown code",
      ".markdown-code",
      ".markdown a code",
      // The prompt glyph is the agent accent's only appearance on the tile now
      // that the tile is `--lc-tile` rather than a fill (components.md:179), so
      // it has to clear AA against that near-black in every preset.
      ".timeline .actor-tile.agent",
    ],
    token: [
      {
        // Was the tile's `background-color` while the tile was a fill; the
        // accent moved to the glyph, so the probe follows it rather than
        // being dropped.
        selector: ".timeline .actor-tile.agent",
        property: "color",
        token: "--lc-accent-agent",
      },
      {
        selector: ".agent-badge",
        property: "color",
        token: "--lc-accent-agent-text",
      },
      {
        // Contrast alone would pass a link that had quietly become body ink:
        // `code-ink` on `code-surface` is a fine ratio and the wrong colour.
        // This pins the affordance rather than the legibility.
        selector: ".markdown a code",
        property: "color",
        token: "--lc-accent-human-text",
      },
    ],
    distinct: [
      {
        // The human accent used to be read off the composer's `Comment`
        // button. That button is `secondary` now and only exists once there is
        // something to post (LC-107), so it carries neither the accent nor a
        // guaranteed presence in this state. The description's link carries
        // `--lc-accent-human-text` and is already probed for contrast two
        // entries up, so the pair is read off a surface this state is known to
        // render rather than off one that comes and goes.
        label: "agent tile vs human accent",
        a: {
          selector: ".timeline .actor-tile.agent",
          property: "color",
        },
        b: { selector: ".markdown a", property: "color" },
      },
    ],
  },
  {
    // The other half of the panel's timeline (LC-211). A change entry's
    // anatomy — the actor name in its own accent, the badge beside it — is
    // drawn under Activity, and the message anatomy above is drawn under
    // Comments, so neither tab can report on both and the states are two.
    name: "panel-activity",
    contrast: [".change-actor", ".agent-badge", ".entry-meta"],
    token: [
      {
        // The agent's own, not any actor's: `.change-actor` is the name on
        // every change entry and a person's wears ink (`styles.css:4465`).
        // The accent contract is about the one the agent wrote.
        selector: ".timeline-entry.agent .change-actor",
        property: "color",
        token: "--lc-accent-agent-text",
      },
    ],
    distinct: [],
  },
  {
    name: "menu",
    contrast: [".menu-popover .menu-label"],
    token: [],
    distinct: [],
  },
  {
    name: "ordering-menu",
    contrast: [".menu-popover .menu-label"],
    token: [],
    distinct: [],
  },
  {
    name: "palette",
    contrast: [
      ".command-palette input",
      ".palette-label",
      ".command-palette footer",
    ],
    token: [],
    distinct: [],
  },
  {
    name: "quick-create",
    contrast: [".quick-create-modal .eyebrow", ".quick-create-modal .primary"],
    token: [],
    distinct: [],
  },
  {
    // The gear's menu (LC-208), which is the first surface a person meets on
    // the way to settings and takes ink of its own: rows, the quiet right-hand
    // hints, and the captions that say which theme axis is which.
    name: "settings-menu",
    contrast: [".menu-popover .menu-label", ".menu-popover .menu-hint"],
    token: [],
    distinct: [],
  },
  {
    name: "theme-submenu",
    contrast: [".menu-sub .menu-label", ".menu-sub .menu-caption"],
    token: [],
    distinct: [],
  },
  {
    name: "settings",
    contrast: [
      ".ls-theme-option-name",
      ".settings-panel label",
      // Both halves of the Appearance segment. Nothing measured this control
      // while it was an accent fill — the header's segment was the only one any
      // run reached, and the fill's own focus rule was reached by none — so the
      // pair it says `pressed` with since LC-243d is measured here, the way the
      // board state measures the header's.
      ".appearance-segment button.selected",
      ".appearance-segment button:not(.selected)",
    ],
    token: [
      {
        // The fill coming back is what this catches: `accent-human-text` over
        // `accent-human` is one hue over itself, which the contrast probe above
        // reads at about 1:1, and this one names the token it drifted from.
        selector: ".appearance-segment button.selected",
        property: "color",
        token: "--lc-accent-human-text",
      },
    ],
    distinct: [],
  },
  {
    name: "error",
    contrast: [".error-banner strong", ".error-banner span"],
    token: [],
    distinct: [],
  },
];

/* ---------- the in-page sampler ---------- */

/** Serialized into the page: samples computed colors and effective background. */
const SAMPLER = `(() => {
  const parse = (value) => {
    let match = value.match(/rgba?\\(([^)]+)\\)/);
    if (match) {
      const parts = match[1].split(",").map((part) => parseFloat(part));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    }
    match = value.match(/color\\(srgb ([\\d.]+) ([\\d.]+) ([\\d.]+)(?: \\/ ([\\d.]+))?\\)/);
    if (match) {
      return {
        r: parseFloat(match[1]) * 255,
        g: parseFloat(match[2]) * 255,
        b: parseFloat(match[3]) * 255,
        a: match[4] === undefined ? 1 : parseFloat(match[4]),
      };
    }
    // color-mix() serializes as oklab() in WebKit, and every hover, press,
    // soft and wash token in this system is a color-mix — so without this a
    // probe on any of them reads as unparseable rather than as a colour.
    match = value.match(/oklab\\(([-\\d.]+) ([-\\d.]+) ([-\\d.]+)(?: \\/ ([\\d.]+))?\\)/);
    if (match) {
      const [L, A, B] = [1, 2, 3].map((index) => parseFloat(match[index]));
      const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
      const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
      const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
      const linear = [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
      ];
      const encode = (channel) => {
        const clamped = Math.min(1, Math.max(0, channel));
        const srgb =
          clamped <= 0.0031308
            ? 12.92 * clamped
            : 1.055 * clamped ** (1 / 2.4) - 0.055;
        return srgb * 255;
      };
      return {
        r: encode(linear[0]),
        g: encode(linear[1]),
        b: encode(linear[2]),
        a: match[4] === undefined ? 1 : parseFloat(match[4]),
      };
    }
    if (value === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    return undefined;
  };
  const over = (top, under) => ({
    r: top.r * top.a + under.r * (1 - top.a),
    g: top.g * top.a + under.g * (1 - top.a),
    b: top.b * top.a + under.b * (1 - top.a),
    a: 1,
  });
  const effectiveBackground = (element) => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color && color.a > 0) {
        layers.push(color);
        if (color.a === 1) break;
      }
    }
    let result = { r: 255, g: 255, b: 255, a: 1 };
    while (layers.length) result = over(layers.pop(), result);
    return result;
  };
  window.__matrixSample = (selector, property) => {
    const element = document.querySelector(selector);
    if (!element) return { missing: true };
    const style = getComputedStyle(element);
    // getPropertyValue, not indexed access: CSSStyleDeclaration exposes
    // camelCase keys, so style["border-top-color"] is undefined and every
    // dashed probe would read as unparseable.
    const raw = style.getPropertyValue(property);
    const value = parse(raw);
    if (!value) return { unparsed: raw || "(empty)" };
    const composited = property === "background-color" && value.a < 1
      ? undefined
      : value;
    return {
      value: composited ?? value,
      background: effectiveBackground(
        property === "background-color" ? element.parentElement ?? element : element,
      ),
      disabled: element.matches(":disabled, [aria-disabled='true']"),
    };
  };
  /*
   * A token resolved the way the page would paint it, which __matrixToken
   * cannot do: half this system's surface tokens are color-mix(), and
   * getPropertyValue hands those back unresolved. Painting one on a throwaway
   * element and reading it back is what turns it into channels.
   *
   * No backticks and no interpolation in here: this whole block is a template
   * literal on the Node side, so either would be read at build time.
   */
  window.__matrixColor = (token) => {
    const probe = document.createElement("span");
    probe.style.position = "fixed";
    probe.style.width = "1px";
    probe.style.height = "1px";
    probe.style.pointerEvents = "none";
    probe.style.backgroundColor = "var(" + token + ")";
    document.body.appendChild(probe);
    const value = parse(getComputedStyle(probe).backgroundColor);
    probe.remove();
    return value ? { value } : { raw: token };
  };
  window.__matrixToken = (token) => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    const hex = raw.match(/^#([0-9a-fA-F]{6})$/);
    if (!hex) return { raw };
    const value = parseInt(hex[1], 16);
    return { value: { r: value >> 16, g: (value >> 8) & 255, b: value & 255, a: 1 } };
  };
})()`;

/* ---------- the terminal palette (LC-291a) ----------
 * No surface in `App` opens a terminal until ⌘T lands, so this drives the
 * real `TerminalView` on its own page (`perf/terminal.tsx`), whose stub
 * snapshot is a test card: row i is ANSI colour i, a block of its background
 * and then its name. What is checked is what xterm.js **drew** — the pixels,
 * read back off a screenshot — against the palette's hex in the token file.
 * The palette is one fixed dark theme, so the expectation is the same on every
 * axis: a palette that started following the theme or the appearance, a token
 * xterm could not parse, or a renderer that fell back all fail here.
 *
 * The block is what is read, not the name beside it: a glyph's pixels are
 * antialiased into the background, while a block is the palette entry solid.
 * Both are the same entry (`\e[31m` and `\e[41m` are colour 1). The ink may
 * not be: xterm lifts text to the palette's `min-contrast` (LC-309v), so the
 * name is read too, by its most contrasting pixel, and that is what shows the
 * lift reached the two colours declared under the floor. */

const TERMINAL_TOKENS = JSON.parse(
  readFileSync(resolve(here, "../src/tokens/design-tokens.json"), "utf8"),
);
/** The background, the ink and the selection. */
const TERMINAL_PALETTE = TERMINAL_TOKENS.color.terminal;
/** The ANSI colours, with what the group says of itself (`$prefix`, `note`). */
const TERMINAL_GROUP = TERMINAL_TOKENS.color["terminal-colours"];
/** The sixteen, in xterm's order: the card's rows, as the tokens declare them. */
const TERMINAL_COLOURS = Object.keys(TERMINAL_GROUP).filter(
  (name) => name !== "note" && !name.startsWith("$"),
);
/** WebGL blends at the edges; a cell's middle is within a step or two. */
const PIXEL_TOLERANCE = 3;
/** What xterm lifts text to. */
const TERMINAL_FLOOR = TERMINAL_TOKENS.terminal["min-contrast"];
/** Drawn at 2x a stroke holds its own colour, give or take a rounding step. */
const INK_FLOOR = TERMINAL_FLOOR - 0.05;
const TERMINAL_SCALE = 2;
/** Declared under the floor, and lifted when drawn as text. */
const TERMINAL_EXEMPT = new Set(TERMINAL_GROUP.$exempt);
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The screenshot's pixel at each point, read in the page through a canvas. */
const PIXELS = `async (args) => {
  const image = new Image();
  image.src = "data:image/png;base64," + args.png;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return args.points.map(([x, y]) => {
    const [r, g, b] = context.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    return [r, g, b];
  });
}`;

/** Two frames: xterm draws on the one after a change. */
const terminalDrawn = (page) =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );

/**
 * Waits for the pane to be fitted and drawn; false if it never is. xterm
 * reports its new rows some 60 ms before the screen has their height, and a
 * read in between takes the cells to be shorter than they are. Fitted, the
 * screen leaves less than one row of its box over. The pane fits only once its
 * snapshot is parsed, so the card is on it by then too.
 */
async function terminalSettled(page) {
  await page.waitForSelector(".terminal-view[data-renderer] .xterm-screen", {
    timeout: 5_000,
  });
  const fitted = await page
    .waitForFunction(
      () => {
        const view = document.querySelector(".terminal-view");
        const { height } = view
          .querySelector(".xterm-screen")
          .getBoundingClientRect();
        const over = parseFloat(getComputedStyle(view).height) - height;
        return over < height / window.__longclawTerminal.size.rows;
      },
      undefined,
      { timeout: 5_000 },
    )
    .then(
      () => true,
      () => false,
    );
  await terminalDrawn(page);
  return fitted;
}

/** `pane` is "" for a terminal alone, "unfocused" for one the keys are not in. */
async function checkTerminal(theme, appearance, pane) {
  const axis = `${theme}-${appearance}`;
  const label = (what) => `${axis} ${pane && `${pane} `}terminal — ${what}`;
  const page = await browser.newPage({
    viewport: { width: 900, height: 600 },
    deviceScaleFactor: TERMINAL_SCALE,
    reducedMotion: "reduce",
  });
  try {
    // The page stamps the axis on `<html>` before the pane mounts, so the pane
    // reads its tokens under it: a palette that took any value from the theme
    // or the appearance draws differently somewhere.
    await page.goto(
      `${preview.origin}/terminal.html?theme=${theme}&appearance=${appearance}&${pane}`,
    );
    if (!(await terminalSettled(page))) {
      failures.push(label("the pane never fitted its box"));
    }

    const layout = await page.evaluate(() => {
      const view = document.querySelector(".terminal-view");
      const screen = view
        .querySelector(".xterm-screen")
        .getBoundingClientRect();
      const { size, block } = window.__longclawTerminal;
      return {
        renderer: view.dataset.renderer,
        screen: {
          left: screen.left,
          top: screen.top,
          width: screen.width,
          height: screen.height,
        },
        size,
        block,
      };
    });

    if (layout.renderer !== "webgl") {
      failures.push(
        label(`drew with the ${layout.renderer} renderer, not WebGL`),
      );
    }
    const cellWidth = layout.screen.width / layout.size.cols;
    const cellHeight = layout.screen.height / layout.size.rows;
    const cell = (column, row) => [
      layout.screen.left + cellWidth * (column + 0.5),
      layout.screen.top + cellHeight * (row + 0.5),
    ];
    // Each colour's block, and a cell on the first row well past its name,
    // which is the background itself.
    const points = [
      ...TERMINAL_COLOURS.map((_, row) =>
        cell(Math.floor(layout.block / 2), row),
      ),
      cell(layout.size.cols - 2, 0),
    ];
    // Every pixel of the first three letters of each colour's name.
    const inkPoints = TERMINAL_COLOURS.map((_, row) => {
      const [left, top] = [
        layout.screen.left + cellWidth * (layout.block + 1),
        layout.screen.top + cellHeight * row,
      ];
      const inside = [];
      const step = 1 / TERMINAL_SCALE;
      for (let y = 1; y < cellHeight - 1; y += step)
        for (let x = 0; x < cellWidth * 3; x += step)
          inside.push([left + x, top + y]);
      return inside;
    });
    // The cell after the prompt on the row under the card. Nothing here has had
    // focus, so its cursor must be an outline: ink at the edge, none inside.
    const cursorAt = cell(2, TERMINAL_COLOURS.length);
    const cursorPoints = [cursorAt];
    for (let x = -0.5; x <= 0.5; x += 0.05)
      cursorPoints.push([cursorAt[0] + x * cellWidth, cursorAt[1]]);
    const png = await page.screenshot({
      path: resolve(OUT, `${axis}-terminal${pane && `-${pane}`}.png`),
    });
    const drawn = await page.evaluate(
      `(${PIXELS})(${JSON.stringify({
        png: png.toString("base64"),
        points: [...points, ...cursorPoints, ...inkPoints.flat()].map(
          ([x, y]) => [x * TERMINAL_SCALE, y * TERMINAL_SCALE],
        ),
      })})`,
    );
    const inks = drawn.splice(points.length);
    const [middle, ...across] = inks.splice(0, cursorPoints.length);

    const near = (a, b) =>
      a.every((channel, i) => Math.abs(channel - b[i]) <= PIXEL_TOLERANCE);
    const background = hexRgb(TERMINAL_PALETTE.background);
    if (!near(drawn.at(-1), background)) {
      failures.push(
        label(`the pane is ${drawn.at(-1)}, not the background ${background}`),
      );
    }
    const cursorInk = hexRgb(TERMINAL_PALETTE.foreground);
    if (
      !near(middle, background) ||
      !across.some((pixel) => near(pixel, cursorInk))
    ) {
      failures.push(label("the cursor without focus is not an outline"));
    }
    TERMINAL_COLOURS.forEach((name, row) => {
      const want = hexRgb(TERMINAL_GROUP[name]);
      const got = drawn[row];
      const ink = Math.max(
        ...inks
          .splice(0, inkPoints[row].length)
          .map((pixel) => contrast(pixel, background)),
      );
      if (ink < INK_FLOOR) {
        failures.push(
          label(
            `${name} as text is ${ink.toFixed(2)}:1, under the ${TERMINAL_FLOOR} floor`,
          ),
        );
      }
      if (!near(got, want)) {
        failures.push(label(`${name} drew ${got}, but the palette is ${want}`));
      }
      if (TERMINAL_EXEMPT.has(name)) return;
      const ratio = contrast(got, background);
      if (ratio < TERMINAL_FLOOR) {
        failures.push(
          label(
            `${name} is ${ratio.toFixed(2)}:1 on the background, under ${TERMINAL_FLOOR}`,
          ),
        );
      }
    });
  } finally {
    await page.close();
  }
  console.log(`${axis}: checked the ${pane && `${pane} `}terminal palette`);
}

/* ---------- the terminal's prompt icons (LC-309v 4) ----------
 * The same view over the icon card (`perf/promptIcons.ts`), which prints every
 * symbol Powerlevel10k and Starship are documented to print. A missing symbol
 * draws nothing or a placeholder, so each one's cell is compared with cells
 * holding code points no font has. The terminal draws the same on every axis,
 * so the card is drawn once per state of the font instead:
 *
 *   - loaded: every symbol draws inside its row, and no wider than its cell
 *     and the space that follows an icon in a prompt;
 *   - blocked: the pane opens all the same, its text and its cells are to the
 *     pixel what they were, and the symbols are missing. That last part is the
 *     check's own inversion: a check that still passed here would be blind;
 *   - late: the pane opens without the font and draws the symbols when it
 *     comes. */

const ICON_FONT = "**/SymbolsNerdFontMono*.woff2";

/** Powerline Extra's separators reach a pixel over their edge on purpose, so
 *  that no seam shows between two segments. */
const isSeparator = (symbol) => /^e0[cd]/.test(symbol);

/** What is drawn in each box of a screenshot: its ink, counted in pixels that
 *  are not the background, and a key two boxes share when they look the same. */
const BOXES = `async (args) => {
  const image = new Image();
  image.src = "data:image/png;base64," + args.png;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return args.boxes.map((box) => {
    const { data } = context.getImageData(...box.map(Math.round));
    let ink = 0;
    const seen = [];
    for (let i = 0; i < data.length; i += 4) {
      const off = Math.max(
        ...args.background.map((channel, c) => Math.abs(channel - data[i + c])),
      );
      if (off > args.tolerance) ink += 1;
      seen.push(data[i], data[i + 1], data[i + 2]);
    }
    return { ink, key: seen.join() };
  });
}`;

/** Reads the icon card back off the screen. */
async function readIcons(page, name) {
  const layout = await page.evaluate(() => {
    const view = document.querySelector(".terminal-view");
    const { left, top, width, height } = view
      .querySelector(".xterm-screen")
      .getBoundingClientRect();
    const { size, icons } = window.__longclawTerminal;
    return { left, top, width, height, size, icons };
  });
  const cell = {
    width: layout.width / layout.size.cols,
    height: layout.height / layout.size.rows,
  };
  const box = (column, row, columns = 1, rows = 1) =>
    [
      layout.left + column * cell.width,
      layout.top + row * cell.height,
      columns * cell.width,
      rows * cell.height,
    ].map((value) => value * TERMINAL_SCALE);
  const { icons } = layout;
  const symbols = [...icons.missing, ...icons.drawn, ...icons.fromFont];
  const png = await page.screenshot({
    path: resolve(OUT, `terminal-icons-${name}.png`),
  });
  const [text, ...boxes] = await page.evaluate(
    `(${BOXES})(${JSON.stringify({
      png: png.toString("base64"),
      background: hexRgb(TERMINAL_PALETTE.background),
      tolerance: PIXEL_TOLERANCE,
      boxes: [
        box(0, icons.textRow, layout.size.cols),
        ...symbols.map(({ column, row }) => box(column, row, 2)),
        // The same, and the empty cells around them.
        ...symbols.map(({ column, row }) => box(column - 1, row - 1, 3, 3)),
      ],
    })})`,
  );
  const cells = boxes.slice(0, symbols.length);
  const placeholders = new Set(
    cells.slice(0, icons.missing.length).map(({ key }) => key),
  );
  const missing = [];
  const outside = [];
  symbols.forEach(({ symbol }, index) => {
    if (index < icons.missing.length) return;
    const { ink, key } = cells[index];
    if (ink === 0 || placeholders.has(key)) missing.push(symbol);
    else if (!isSeparator(symbol) && boxes[symbols.length + index].ink !== ink)
      outside.push(symbol);
  });
  return { cell, text, missing, outside, icons };
}

async function checkTerminalIcons() {
  const fail = (what) => failures.push(`terminal icons — ${what}`);
  /** Opens the card with the font's request handled by `route`. */
  const open = async (route) => {
    const page = await browser.newPage({
      viewport: { width: 900, height: 600 },
      deviceScaleFactor: TERMINAL_SCALE,
      reducedMotion: "reduce",
    });
    const requests = [];
    await page.route(ICON_FONT, (request) => {
      requests.push(request);
      return route(request);
    });
    await page.goto(`${preview.origin}/terminal.html?icons`, {
      waitUntil: "commit",
    });
    if (!(await terminalSettled(page))) fail("the pane never fitted its box");
    return { page, requests };
  };
  const isMissing = ({ missing, icons }) =>
    missing.length > icons.fromFont.length / 2;

  const loaded = await open((route) => route.continue());
  const whole = await readIcons(loaded.page, "loaded");
  await loaded.page.close();
  if (whole.missing.length > 0) fail(`missing: ${whole.missing.join(" ")}`);
  if (whole.outside.length > 0)
    fail(`drawn outside its cell and the next: ${whole.outside.join(" ")}`);

  const blocked = await open((route) => route.abort());
  const without = await readIcons(blocked.page, "blocked");
  await blocked.page.close();
  if (blocked.requests.length === 0) fail("the font was never asked for");
  if (!isMissing(without)) fail("the check passes with the font blocked");
  const needed = without.icons.drawn
    .map(({ symbol }) => symbol)
    .filter((symbol) => without.missing.includes(symbol));
  if (needed.length > 0)
    fail(`xterm did not draw these itself: ${needed.join(" ")}`);
  if (without.text.key !== whole.text.key)
    fail("the icon font changed how ordinary text is drawn");
  if (
    without.cell.width !== whole.cell.width ||
    without.cell.height !== whole.cell.height
  )
    fail("the icon font changed the size of a cell");

  const late = await open(() => {});
  if (!isMissing(await readIcons(late.page, "waiting")))
    fail("the late font was not late");
  await Promise.all(late.requests.map((request) => request.continue()));
  // A font that never comes is reported below, as missing symbols.
  await late.page
    .waitForFunction(
      () =>
        [...document.fonts].some(
          ({ family, status }) =>
            family.includes("Symbols Nerd Font Mono") && status === "loaded",
        ),
      undefined,
      { timeout: 5_000 },
    )
    .catch(() => {});
  await terminalDrawn(late.page);
  const after = await readIcons(late.page, "late");
  await late.page.close();
  if (after.missing.length > 0)
    fail(`missing after a late font: ${after.missing.join(" ")}`);

  console.log(
    `terminal: checked ${whole.icons.drawn.length + whole.icons.fromFont.length} prompt icons, with the font loaded, blocked (${without.missing.length} missing) and late`,
  );
}

/* ---------- the terminal's font settings (LC-309v 7) ----------
 * What a chosen font and size do to a real pane: from its first measurement
 * after a restart, and to one that is already open. The icon card is the
 * screen that must survive, and it says the icons still draw. */

async function checkTerminalFont() {
  const fail = (what) => failures.push(`terminal font — ${what}`);
  const open = async (query) => {
    const page = await browser.newPage({
      // Room for the whole card at 20px, so its icons can be read back.
      viewport: { width: 1_400, height: 1_000 },
      deviceScaleFactor: TERMINAL_SCALE,
      reducedMotion: "reduce",
    });
    await page.goto(`${preview.origin}/terminal.html?icons&${query}`);
    if (!(await terminalSettled(page))) fail(`${query} never fitted its box`);
    return page;
  };
  const resizes = (page) =>
    page.evaluate(() => window.__longclawTerminal.resizes);
  /** Chooses each font in turn, 30 ms apart, and waits for the pane. */
  const choose = async (page, ...fonts) => {
    await page.evaluate(async (fonts) => {
      for (const font of fonts) {
        window.__longclawTerminal.setFont(font);
        await new Promise((done) => setTimeout(done, 30));
      }
      await new Promise((done) => setTimeout(done, 400));
    }, fonts);
    if (!(await terminalSettled(page)))
      fail(`${JSON.stringify(fonts.at(-1))} never fitted its box`);
  };
  const same = (a, b) =>
    a.cell.width === b.cell.width &&
    a.cell.height === b.cell.height &&
    a.text.key === b.text.key;

  const page = await open("");
  const first = await readIcons(page, "font-default");
  const opened = (await resizes(page)).length;

  // A burst of sizes, as from a held key, is one new size for the program.
  await choose(
    page,
    ...[15, 16, 17, 18, 19, 20].map((size) => ({
      family: "Courier New",
      size,
    })),
  );
  const live = await readIcons(page, "font-chosen");
  const told = (await resizes(page)).length - opened;
  if (told !== 1) fail(`six quick sizes resized the program ${told} times`);
  // Courier New's cell is 0.6 of its size, and the pane rounds to a pixel.
  if (Math.abs(live.cell.width - 12) > 1 / TERMINAL_SCALE)
    fail(`Courier New at 20px has cells ${live.cell.width}px wide`);
  if (live.missing.length > 0)
    fail(`missing with a chosen font: ${live.missing.join(" ")}`);

  // The first measurement after a restart is the chosen font's.
  const restarted = await open("family=Courier%20New&size=20");
  if (!same(await readIcons(restarted, "font-restarted"), live))
    fail("a pane opened with the font chosen differs from one it was given");
  if ((await resizes(restarted)).length !== 1)
    fail("a pane opened with the font chosen was fitted more than once");
  await restarted.close();

  // Through a size at which the card wraps, and back to where it was.
  await choose(page, { size: 30 });
  await choose(page, {});
  if (!same(await readIcons(page, "font-reset"), first))
    fail("the screen did not come back with the default font");
  // Changed and changed back before it settles, the program hears nothing.
  const before = (await resizes(page)).length;
  await choose(page, { size: 30 }, {});
  if ((await resizes(page)).length !== before)
    fail("a size chosen and taken back resized the program");

  // The app's own web font, which is not loaded until it is chosen.
  await choose(page, { family: "JetBrains Mono" });
  if ((await readIcons(page, "font-bundled")).text.key === first.text.key)
    fail("JetBrains Mono, which the app bundles, was not used");

  for (const family of ["No Such Font", "Helvetica", 'a"; } \\']) {
    await choose(page, { family });
    if (!same(await readIcons(page, "font-refused"), first))
      fail(`${family} did not fall back to the default`);
  }

  // A pane in a hidden tab keeps its size until it is shown, then fits.
  const shown = await resizes(page);
  const display = (value) =>
    page.evaluate((value) => {
      document.getElementById("root").style.display = value;
    }, value);
  await display("none");
  await page.evaluate(async () => {
    window.__longclawTerminal.setFont({ family: "Courier New", size: 20 });
    await new Promise((done) => setTimeout(done, 400));
  });
  if ((await resizes(page)).length !== shown.length)
    fail("a hidden pane resized its program");
  await display("");
  await terminalSettled(page);
  if (!same(await readIcons(page, "font-hidden"), live))
    fail("a pane hidden through the change is not as one that was shown");
  await page.close();
  console.log(
    "terminal: checked its font settings, open, hidden and restarted",
  );
}

/**
 * File paths under a real mouse (LC-309v 11). The one that exists is a link
 * over its own cells, and ⌘-click alone opens it, at its line. xterm decides
 * when to ask for links and which to keep, so what it does with a slow answer,
 * and with a row written over, shows only here.
 */
async function checkFileLinks() {
  const fail = (what) => failures.push(`terminal file links — ${what}`);
  const page = await browser.newPage({
    viewport: { width: 900, height: 600 },
    reducedMotion: "reduce",
  });
  await page.goto(`${preview.origin}/terminal.html`);
  await terminalSettled(page);
  const screen = await page.locator(".xterm-screen").boundingBox();
  const size = await page.evaluate(() => window.__longclawTerminal.size);
  // The prompt's row, under the sixteen colours.
  const move = (column, row = 16) =>
    page.mouse.move(
      screen.x + (screen.width / size.cols) * (column + 0.5),
      screen.y + (screen.height / size.rows) * (row + 0.5),
    );
  const isLink = () =>
    page.evaluate(
      () => document.querySelector(".xterm-cursor-pointer") !== null,
    );
  const click = async (key) => {
    if (key) await page.keyboard.down(key);
    await page.mouse.down();
    await page.mouse.up();
    if (key) await page.keyboard.up(key);
  };
  /** What has been opened since the last time this was asked. */
  const opened = () =>
    page.evaluate(() => {
      const { opened, links } = window.__longclawTerminal;
      return [...opened.splice(0), ...links.splice(0)].join();
    });
  const say = async (text) => {
    await page.evaluate(
      (text) => window.__longclawTerminal.write(`\r\x1b[2K${text}`),
      text,
    );
    await terminalDrawn(page);
  };
  const lookUp = (how) =>
    page.evaluate((how) => {
      window.__longclawTerminal.find = (paths) =>
        new Promise((done) => {
          if (how !== "never")
            setTimeout(
              () => done(paths.map((path) => path === "src/App.tsx")),
              how,
            );
        });
    }, how);
  const PATH = "src/App.tsx:42";
  const SLOW = 300;

  await say(`$ ${PATH} src/gone.ts:1`);
  for (const [column, link] of [
    [1, false],
    [2, true],
    [15, true],
    [16, false],
    [20, false],
  ]) {
    await move(column);
    await page.waitForTimeout(200);
    if ((await isLink()) !== link)
      fail(`cell ${column} is ${link ? "not " : ""}a link`);
  }
  await move(5);
  await click();
  if (await opened()) fail("a plain click opened it");
  await click("Meta");
  const got = await opened();
  if (got !== PATH) fail(`⌘-click opened "${got}"`);

  // The pointer reaches the row, moves on along it and stops, all before the
  // answer: the link is where it stopped.
  await move(5, 2);
  await lookUp(SLOW);
  await say(`$ ${PATH} # moved`);
  await move(30);
  await move(8);
  await page.waitForTimeout(SLOW + 200);
  if (!(await isLink())) fail("no link under a pointer that had stopped");

  // The row is written over while the disk is asked.
  await move(5, 2);
  // The second path makes it a new question: the last answer is still fresh.
  await say(`$ ${PATH} src/over.ts`);
  await move(8);
  await page.waitForTimeout(150);
  await say("$ harmless text here");
  await page.waitForTimeout(SLOW + 200);
  if (await isLink()) fail("text written over a path is a link");
  await click("Meta");
  if (await opened()) fail("text written over a path opened it");

  // It is written over while the pointer is beside the path, on its row.
  for (const now of ["$ harmless text here", "$ src/App.tsx:43"]) {
    await move(5, 2);
    await lookUp(0);
    await say(`$ ${PATH} # ${now.length}`);
    await move(8);
    await page.waitForTimeout(200);
    if (!(await isLink())) fail("no link to leave");
    await move(40);
    await say(now);
    await move(8);
    // The press itself, with no time for xterm to ask again.
    await click("Meta");
    const stale = await opened();
    if (stale && stale !== now.slice(2))
      fail(`"${now}" opened ${stale}, which it no longer says`);
  }

  // A web address on the same line answers for itself, whatever the disk does.
  const web = "https://a.io/b";
  await lookUp("never");
  await move(5, 2);
  await say(`$ ${web} src/gone.ts`);
  await move(8);
  if (!(await isLink())) fail("a web link waits for the disk");
  await click("Meta");
  const address = await opened();
  if (address !== web) fail(`⌘-click on a web link opened "${address}"`);
  let missed = 0;
  for (let i = 0; i < 40; i += 1) {
    await say(`$ ${web} src/gone.ts ${i}`);
    if (!(await isLink())) missed += 1;
  }
  if (missed) fail(`a web link was gone in ${missed} of 40 redraws`);

  // A link beside a spinner stays while its answer, good for 2 s, is renewed.
  await lookUp(200);
  await move(5, 2);
  await say(`$ ${PATH} 0`);
  await move(8);
  await page.waitForTimeout(500);
  let gone = 0;
  const until = Date.now() + 2_800;
  for (let i = 0; Date.now() < until; i += 1) {
    await say(`$ ${PATH} ${i}`);
    if (!(await isLink())) gone += 1;
  }
  if (gone) fail(`a link beside a spinner was gone in ${gone} redraws`);

  // A path that goes on past the bottom of the view, on its first row.
  await move(5, 2);
  await say(
    `${"\r\n".repeat(size.rows)}${"x".repeat(size.cols - 6)} src/App.tsx`,
  );
  await page.mouse.wheel(0, -screen.height / size.rows);
  await page.waitForTimeout(300);
  await lookUp(100);
  await move(size.cols - 3, size.rows - 1);
  await page.waitForTimeout(500);
  if (!(await isLink())) fail("a path cut off by the view is not a link");
  await page.close();
  console.log("terminal: checked file paths under a real mouse");
}

/**
 * Settings → Terminal under a real mouse. A press on a control commits the
 * name being typed, and a note that then moved the control would lose the
 * click; jsdom has no layout to see that in. The button is held as a finger
 * holds it, from the narrowest window the app allows to a wide one, where every
 * control has to be whole: both its ends show and take the press.
 */
async function checkFontControls(width) {
  const fail = (what) =>
    failures.push(`terminal font settings at ${width}px — ${what}`);
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  await page.goto(`${preview.origin}/?tickets=50`);
  await page.click(".settings-button");
  await page.click('.menu-popover .menu-row:has-text("All settings")');
  await page.click('.settings-nav-row:has-text("Terminal")');
  const field = page.locator(".settings-section input");
  const press = async (name) => {
    const button = page.getByRole("button", { name, exact: true });
    const { x, y, width, height } = await button.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.waitForTimeout(90);
    await page.mouse.up();
    await page.waitForTimeout(90);
  };
  const size = () => page.locator(".size-segment output").textContent();
  const tops = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".settings-section button")]
        .map((button) => button.getBoundingClientRect().top)
        .join(),
    );

  const cut = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".settings-section :is(button, input)")]
        .filter((control) => {
          const { left, right, top, height } = control.getBoundingClientRect();
          return ![left + 2, right - 2].every((x) =>
            control.contains(document.elementFromPoint(x, top + height / 2)),
          );
        })
        .map((control) => control.ariaLabel || control.textContent || "Font"),
    );

  const first = await tops();
  // Each name's note takes the place of a different one.
  for (const name of [
    "No Such Font",
    "Helvetica",
    "Courier New",
    "W".repeat(100),
    "",
    "Helvetica",
    "",
  ]) {
    await field.fill(name);
    const before = await size();
    await press("Larger");
    if ((await size()) === before)
      fail(`the click on + that committed "${name}" was lost`);
    if ((await tops()) !== first) fail(`"${name}" moved the controls`);
    const hidden = await cut();
    if (hidden.length > 0) fail(`cut off with "${name}": ${hidden.join(", ")}`);
  }
  await field.fill("No Such Font");
  await press("Reset font and size");
  if ((await field.inputValue()) !== "" || (await size()) !== "14 px")
    fail("the click on the reset that committed a name was lost");
  await field.fill("No Such Font");
  await press("On");
  const on = page.getByRole("button", { name: "On", exact: true });
  if ((await on.getAttribute("aria-pressed")) !== "true")
    fail("the click on Option as Alt that committed a name was lost");
  await page.screenshot({
    path: resolve(OUT, `terminal-font-settings-${width}.png`),
  });
  await page.close();
  console.log(
    `terminal: checked its font settings under a mouse at ${width}px`,
  );
}

/* ---------- the app's own fonts (LC-328y) ----------
 * Nothing else here is served with the app's CSP, so this run drew fonts the
 * real window refused. This page is, and it says which faces that leaves. */

async function checkAppFonts() {
  const fail = (what) => failures.push(`app fonts — ${what}`);
  const { app } = JSON.parse(
    readFileSync(resolve(here, "../src-tauri/tauri.conf.json"), "utf8"),
  );
  const page = await browser.newPage();
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch();
    return route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "content-security-policy": app.security.csp,
      },
    });
  });
  await page.goto(`${preview.origin}/?tickets=${TICKETS}`);
  await page.waitForSelector(".ticket-row");
  // The control: a font as the app's used to be. If it loads, this page is not
  // held to the policy and says nothing about the others.
  const embedded = readFileSync(
    resolve(here, "../src/fonts/Geist.woff2"),
    "base64",
  );
  const { faces, control } = await page.evaluate(async (embedded) => {
    const settle = async (face) => {
      await face.load().catch(() => {});
      return { name: `${face.family} ${face.weight}`, status: face.status };
    };
    return {
      faces: await Promise.all([...document.fonts].map(settle)),
      control: await settle(
        new window.FontFace(
          "Embedded",
          `url(data:font/woff2;base64,${embedded})`,
        ),
      ),
    };
  }, embedded);
  await page.close();
  if (control.status !== "error") fail("the page is not held to the app's CSP");
  if (faces.length !== 8) fail(`${faces.length} faces declared, not 8`);
  for (const { name, status } of faces)
    if (status !== "loaded") fail(`${name}: ${status}`);
  console.log(`app fonts: checked ${faces.length} faces under the app's CSP`);
}

/* ---------- drive ---------- */

const preview = await startPreview();

const failures = [];
/** Probes exempted from the AA gate, reported so the exemption is never silent. */
const exempt = [];
const rgb = (c) => [Math.round(c.r), Math.round(c.g), Math.round(c.b)];

const browser = await webkit.launch();
try {
  for (const theme of THEMES) {
    for (const appearance of APPEARANCES) {
      const axis = `${theme}-${appearance}`;
      const page = await browser.newPage({
        viewport: { width: 1_440, height: 900 },
        // The matrix checks colors, not motion, and it flips theme/appearance
        // from script: reduced motion zeroes the --lc-motion-* tokens, so a
        // transition can never be mid-flight when a probe samples it.
        reducedMotion: "reduce",
      });
      await page.goto(`${preview.origin}/?tickets=${TICKETS}`);
      await page.waitForFunction(
        () => document.querySelectorAll(".ticket-row").length > 0,
      );
      // The two attributes `App` actually stamps (`App.tsx:1649,1678`), in the
      // right order: the preset is `data-lc-theme` and the appearance is
      // `data-theme`, and the accent blocks are published on the **compound**
      // `[data-theme][data-lc-theme]` selector (`appearance.ts:9-13`).
      //
      // This used to write `data-theme = <preset>` and `data-appearance =
      // <light|dark>`. `data-appearance` is not a selector anywhere in the
      // product, and `[data-theme="clay"]` alone matches no accent block, so
      // every axis fell through to `:root` — light indigo. All eight rendered
      // byte-identically and the run reported "8 axes × 12 states clean" for
      // one axis checked eight times. Found while adding the settings menu's
      // states (LC-208), whose whole subject is preset swatches: they were the
      // one thing on screen that could not possibly have looked right.
      await page.evaluate(
        ([theme, appearance]) => {
          document.documentElement.dataset.lcTheme = theme;
          document.documentElement.dataset.theme = appearance;
        },
        [theme, appearance],
      );
      await page.evaluate(SAMPLER);

      // Two cards wearing the external-update acknowledgement, one per
      // vocabulary. The second carries no `attribution` at all, which is the
      // real shape of a change that appended no record — the case the app must
      // *not* dress in agent green (LC-148). Probing only the attributed card
      // would leave the warn treatment's contrast unmeasured in every theme,
      // and it is the pairing this change introduced.
      await page.evaluate(() => {
        // Consecutive envelope sequences, because a repeat is dropped as stale
        // and a skip asks the app to resync (`state.ts:190,198`).
        let envelope = 0;
        const emit = (key, attribution) => {
          const sequence = Number(key.replace("PF-", ""));
          window.__longclawPerf.emit({
            contractVersion: 1,
            sequence: ++envelope,
            projectId: "019c8ca0-0000-7000-8000-0000000000ff",
            emittedAt: "2026-07-31T00:00:00Z",
            event: {
              type: "ticketChanged",
              data: {
                source: "external",
                coalescedEvents: 1,
                detectedInMs: 1,
                ...(attribution ? { attribution } : {}),
                ticket: {
                  state: "indexed",
                  key,
                  id: `matrix-${sequence}`,
                  title: `Searchable storage ticket ${sequence}`,
                  status: "backlog",
                  priority: "none",
                  labels: ["storage"],
                  createdAt: "2026-07-29T00:00:00Z",
                  updatedAt: "2026-07-31T00:00:00Z",
                  checkedCount: 0,
                  checklistCount: 1,
                  commentCount: 0,
                  attachmentCount: 0,
                  contentHash: "hash-matrix",
                  relativePath: `.longclaw/tickets/${key}/ticket.md`,
                },
              },
            },
          });
        };
        const keys = [...document.querySelectorAll(".ticket-row")]
          .slice(0, 2)
          .map((row) => row.getAttribute("data-ticket-key") ?? "");
        emit(keys[0], {
          id: "evt_1",
          kind: "update",
          occurredAt: "2026-07-31T00:00:00Z",
          actor: { type: "agent", name: "Claude Code" },
        });
        emit(keys[1], undefined);
      });
      await page.waitForSelector(".ticket-row.acknowledged-agent", {
        timeout: 5_000,
      });
      await page.waitForSelector(".ticket-row.acknowledged-unknown", {
        timeout: 5_000,
      });

      const check = async (state) => {
        for (const selector of state.contrast) {
          const sample = await page.evaluate(
            ([selector]) => window.__matrixSample(selector, "color"),
            [selector],
          );
          if (sample.missing || sample.unparsed) {
            failures.push(
              `${axis} ${state.name}: probe ${selector} ${sample.missing ? "matched nothing" : `unparsed ${sample.unparsed}`}`,
            );
            continue;
          }
          const ratio = contrast(rgb(sample.value), rgb(sample.background));
          // WCAG 1.4.3 exempts an inactive component, and `--lc-ink-disabled`
          // on `--lc-wash` is the designed unavailable state (components.md:32)
          // — it is below AA on purpose, because that is what "you cannot use
          // this" looks like. The exemption is reported rather than silent: a
          // probe that goes disabled when it should not is a finding too, and a
          // quiet skip would hide it.
          if (sample.disabled) {
            exempt.push(
              `${axis} ${state.name}: ${selector} is disabled — contrast ${ratio.toFixed(2)} not held to AA`,
            );
            continue;
          }
          if (ratio < AA_TEXT) {
            failures.push(
              `${axis} ${state.name}: ${selector} contrast ${ratio.toFixed(2)} < ${AA_TEXT}`,
            );
          }
        }
        for (const probe of state.token) {
          const sample = await page.evaluate(
            ([selector, property]) => window.__matrixSample(selector, property),
            [probe.selector, probe.property],
          );
          const token = await page.evaluate(
            ([token]) => window.__matrixToken(token),
            [probe.token],
          );
          if (sample.missing || sample.unparsed || !token.value) {
            failures.push(
              `${axis} ${state.name}: token probe ${probe.selector} ${sample.missing ? "matched nothing" : "unreadable"}`,
            );
            continue;
          }
          const drift = Math.max(
            ...["r", "g", "b"].map((channel) =>
              Math.abs(sample.value[channel] - token.value[channel]),
            ),
          );
          if (drift > 2) {
            failures.push(
              `${axis} ${state.name}: ${probe.selector} ${probe.property} is not ${probe.token} (off by ${drift.toFixed(0)}/255)`,
            );
          }
        }
        for (const pair of state.distinct) {
          const a = await page.evaluate(
            ([selector, property]) => window.__matrixSample(selector, property),
            [pair.a.selector, pair.a.property],
          );
          const b = await page.evaluate(
            ([selector, property]) => window.__matrixSample(selector, property),
            [pair.b.selector, pair.b.property],
          );
          if (a.missing || b.missing || a.unparsed || b.unparsed) {
            failures.push(
              `${axis} ${state.name}: distinction probe (${pair.label}) matched nothing`,
            );
            continue;
          }
          const delta = deltaE(rgb(a.value), rgb(b.value));
          if (delta < MIN_ACCENT_DELTA_E) {
            failures.push(
              `${axis} ${state.name}: ${pair.label} ΔE ${delta.toFixed(1)} < ${MIN_ACCENT_DELTA_E}`,
            );
          }
        }
        await page.screenshot({
          path: `${OUT}/${state.name}-${axis}.png`,
          animations: "disabled",
        });
      };

      /**
       * The interaction axis (Step 16a review): hover, press and focus are
       * states the design system specifies and nothing was holding.
       *
       * It asserts *difference*, not a token value, and deliberately so. The
       * hover and press fills are `color-mix` derivations, which
       * `getPropertyValue` hands back unresolved, so a token probe cannot read
       * them. Difference is also the property that actually matters and the one
       * that was broken: in dark, `--lc-wash` and `--lc-raised` are the same
       * colour, so a secondary button and a popover row — both resting on
       * `raised` — hovered to their own resting colour and gave no feedback at
       * all. A token probe would have passed that; this fails it.
       */
      const feedback = async (probe) => {
        const sample = () =>
          page.evaluate(
            ([selector, property]) => window.__matrixSample(selector, property),
            [probe.selector, probe.property],
          );
        const label = `${axis} interaction: ${probe.selector} ${probe.property} on ${probe.action}`;

        const rest = await sample();
        if (rest.missing || rest.unparsed) {
          failures.push(`${label} — probe matched nothing at rest`);
          return;
        }

        if (probe.action === "focus") await page.focus(probe.selector);
        else await page.hover(probe.selector);
        if (probe.action === "press") await page.mouse.down();

        // Two frames before sampling. Reduced motion collapses transitions to
        // 0.01ms rather than removing them, so the computed value still needs a
        // tick to leave its start colour — sampling in the same turn reads the
        // resting fill and every probe reports no feedback.
        await page.evaluate(
          () =>
            new Promise((done) =>
              requestAnimationFrame(() => requestAnimationFrame(done)),
            ),
        );

        const acted = await sample();
        if (probe.action === "press") {
          // Release *off* the control. A down-then-up on the same element is a
          // click, and clicking the board's primary opens quick create — whose
          // scrim then swallows every probe after this one.
          await page.mouse.move(0, 0);
          await page.mouse.up();
        } else if (probe.action === "focus") {
          await page.evaluate(() => document.activeElement?.blur());
        } else {
          await page.mouse.move(0, 0);
        }

        if (acted.missing || acted.unparsed) {
          failures.push(`${label} — probe matched nothing after the action`);
          return;
        }
        const moved = ["r", "g", "b"].reduce(
          (total, channel) =>
            total + Math.abs(acted.value[channel] - rest.value[channel]),
          0,
        );
        // Six across three channels is about the smallest step a person can
        // see on an adjacent fill; zero is the bug this exists to catch.
        if (moved < MIN_FEEDBACK_DELTA) {
          failures.push(
            `${label} — no visible feedback (moved ${moved.toFixed(0)}/765)`,
          );
        }

        // A control that sits *inside* something with a hover of its own has a
        // second thing to prove: that its lit fill is not the same colour as
        // the fill its container is wearing underneath it. Moving off its own
        // resting value is not enough — the `⋮` moved from transparent to
        // `line-soft`, which in light is the very same colour as the `wash` its
        // row hovers to, so the control was invisible at the one moment it is
        // meant to be visible.
        //
        // Against the *tokens* rather than against the parent as rendered,
        // because a row can be wearing either of two fills and the harness only
        // ever shows one of them: its board has a single project, so the only
        // row on screen is the selected one (`accent-human-soft`) and a probe
        // that read the live parent would never see the unselected case
        // (`wash`) — which is the case that was broken.
        for (const token of probe.distinctFromTokens ?? []) {
          const other = await page.evaluate(
            ([name]) => window.__matrixColor(name),
            [token],
          );
          if (!other.value) {
            failures.push(`${label} — ${token} is ${other.raw || "unset"}`);
            continue;
          }
          const apart = ["r", "g", "b"].reduce(
            (total, channel) =>
              total + Math.abs(acted.value[channel] - other.value[channel]),
            0,
          );
          if (apart < MIN_FEEDBACK_DELTA) {
            failures.push(
              `${label} — its fill is ${token} (${apart.toFixed(0)}/765 apart), so it vanishes on a row wearing that`,
            );
          }
        }
      };

      const state = (name) => STATES.find((entry) => entry.name === name);

      await check(state("board"));
      for (const probe of BOARD_FEEDBACK) await feedback(probe);

      await page.click('.view-segment button:has-text("List")');
      await page.waitForSelector(".list-row");
      await check(state("list"));
      await feedback({
        selector: ".list-row",
        property: "background-color",
        action: "hover",
      });
      await page.click('.view-segment button:has-text("Board")');
      await page.waitForSelector(".ticket-row");

      await page.click(".ticket-row");
      // The panel opens on Comments (LC-211), which is where the message
      // anatomy is: the tile, the name heading, the body and its code.
      await page.waitForSelector(".timeline-entry.agent");
      await check(state("panel"));

      // And the change anatomy is under Activity — a comment is one line
      // there, so the actor name in the agent accent is on a change entry or
      // it is nowhere.
      await page.click('[role="tab"]:has-text("Activity")');
      await page.waitForSelector(".change-actor");
      await check(state("panel-activity"));
      await page.click('[role="tab"]:has-text("Comments")');

      // The rail, not `.meta-grid`: LC-227 replaced the panel's stacked meta
      // grid with a rail, and this selector went on naming a class only full
      // create still renders — so the run died here rather than reporting a
      // colour. `verify` cannot see it, because the matrix is a job of its own.
      await page.click(".panel-rail .menu-trigger");
      await page.waitForSelector(".menu-popover");
      await check(state("menu"));
      // The popover sits on `raised`, which is the other half of the dark
      // hover collision — its rows have to move too.
      await feedback({
        selector: ".menu-popover .menu-row",
        property: "background-color",
        action: "hover",
      });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape"); // and the panel

      await page.click(".ordering-control .menu-trigger");
      await page.waitForSelector(".menu-popover");
      await check(state("ordering-menu"));
      await page.keyboard.press("Escape");

      await page.keyboard.press("Meta+KeyK");
      await page.waitForSelector(".command-palette");
      await check(state("palette"));
      await page.keyboard.press("Escape");

      await page.click('button:has-text("New ticket")');
      await page.waitForSelector(".quick-create-modal");
      await check(state("quick-create"));
      await page.keyboard.press("Escape");

      // By class, not by text: the control is a gear icon button whose label is
      // an `aria-label`, so `:has-text()` cannot see it and the run died here
      // for two weeks (LC-70 → LC-163). It opens a menu since LC-208, and the
      // menu is a surface of its own — the rows, the captions and the swatches
      // all take colour, so it is checked before the panel it opens.
      await page.click(".settings-button");
      await page.waitForSelector(".menu-popover");
      await check(state("settings-menu"));

      // Into the theme submenu, which is where both accents are drawn side by
      // side in a popover rather than in a panel (LC-208).
      await page.click('.menu-popover .menu-row:has-text("Theme")');
      await page.waitForSelector(".menu-sub");
      await check(state("theme-submenu"));
      await page.keyboard.press("Escape");

      // `All settings…` is the row that opens the panel; the nav lands on
      // `Theme`, which is the section the picker lives in.
      await page.click('.menu-popover .menu-row:has-text("All settings")');
      await page.waitForSelector(".settings-panel");
      await page.click('.settings-nav-row:has-text("Theme")');
      await page.waitForSelector(".ls-theme-picker");
      await check(state("settings"));

      // Back to General for the rename, and by its row rather than by "the
      // first input in the panel": the section carries a disabled Key field,
      // and only one input in it is meant to be typed into.
      await page.click('.settings-nav-row:has-text("General")');
      await page.fill(".settings-identity input:not([disabled])", "Renamed");
      // It commits on `Enter` — the `Rename` button beside it went with LC-125,
      // because pressing `Done` with a typed name used to discard it silently.
      await page.keyboard.press("Enter");
      // The banner is on the main panel, behind the panel — `Esc` takes the
      // panel down so the error state is rendered as a user would meet it.
      await page.keyboard.press("Escape");
      await page.waitForSelector(".error-banner");
      await check(state("error"));

      await page.close();
      console.log(`${axis}: checked ${STATES.length} states`);
    }
  }

  for (const theme of THEMES) {
    for (const appearance of APPEARANCES)
      await Promise.all(
        ["", "unfocused"].map((pane) => checkTerminal(theme, appearance, pane)),
      );
  }
  await checkAppFonts();
  await checkTerminalIcons();
  await checkTerminalFont();
  await checkFileLinks();
  for (const width of [760, 980, 1_440]) await checkFontControls(width);
  for (const name of TERMINAL_EXEMPT) {
    exempt.push(
      `terminal ${name} — under the floor as declared, checked as lifted text instead (design-tokens.json)`,
    );
  }
} finally {
  await browser.close();
  await preview.close();
}

if (exempt.length > 0) {
  console.log(
    `\ntheme matrix: ${exempt.length} probe(s) exempt from the AA gate`,
  );
  for (const note of exempt) console.log(`  ${note}`);
}
if (failures.length > 0) {
  console.error(`\ntheme matrix: ${failures.length} failure(s)`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log(
  `\ntheme matrix: ${THEMES.length * APPEARANCES.length} axes × ${STATES.length} states and the terminal palette clean — renders in ${OUT}`,
);
