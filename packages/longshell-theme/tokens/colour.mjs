/**
 * The colour arithmetic the token build checks contrast with.
 *
 * Contrast is the WCAG 2.1 ratio. A mix is worked out the way a browser works
 * out `color-mix(in oklab, …)`, so the colour that is checked is the colour
 * that is drawn.
 */

const HEX = /^#[0-9a-f]{6}$/i;

/** Whether `value` is a colour this file can do arithmetic on. */
export const isHex = (value) => typeof value === "string" && HEX.test(value);

const channels = (hex) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

const toHex = (rgb) =>
  "#" +
  rgb
    .map((part) =>
      Math.round(Math.min(1, Math.max(0, part)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase();

const linear = (part) =>
  part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
const gamma = (part) =>
  part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055;

const luminance = (hex) => {
  const [r, g, b] = channels(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The WCAG contrast ratio of two `#RRGGBB` colours, from 1 to 21. */
export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const toOklab = (hex) => {
  const [r, g, b] = channels(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

const fromOklab = ([L, a, b]) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return toHex(
    [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map(gamma),
  );
};

/** `color-mix(in oklab, a share, b)`, where `share` is from 0 to 1. */
export function mixOklab(a, b, share) {
  const A = toOklab(a);
  const B = toOklab(b);
  return fromOklab(A.map((part, at) => part * share + B[at] * (1 - share)));
}

const MIX =
  /^color-mix\(in oklab,\s*(#[0-9a-f]{6})\s+([\d.]+)%\s*,\s*(#[0-9a-f]{6})\s*\)$/i;

/**
 * The `#RRGGBB` colour a value comes to, or `null` when it is not one this
 * file can work out: a colour with transparency, a shadow, a length.
 */
export function colourOf(value) {
  if (isHex(value)) return value.toUpperCase();
  const mix = typeof value === "string" ? MIX.exec(value.trim()) : null;
  if (mix) return mixOklab(mix[1], mix[3], parseFloat(mix[2]) / 100);
  return null;
}
