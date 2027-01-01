/**
 * What LongClaw builds on Longshell's token build (LC-319p 1.3a): its own file
 * merged with the base, and the `--lc-` aliases.
 *
 * The build's own rules — a gap, an unmarked override, a faint pair — are
 * tested in the package (`packages/longshell-theme/tests/tokens.test.mjs`).
 * These are the things only LongClaw can get wrong.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { renderCss } from "@longshell/theme/tokens";
import { describe, expect, it } from "vitest";

import { customProperties, parseRules } from "./cascade.mjs";
import { aliasOf, buildLongClawTokens, withAliases } from "./tokens.mjs";

const build = buildLongClawTokens();
const shipped = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "design-tokens.css"),
  "utf8",
);
const rules = parseRules(shipped);

const at = (theme, appearance) => ({
  "data-theme": appearance,
  "data-lc-theme": theme,
});
const accentOf = (theme, appearance) =>
  build.tokens.themes[theme].accent[appearance].toLowerCase();

describe("LongClaw's tokens over Longshell's base", () => {
  it("builds: no gap, no unmarked override, no faint pair", () => {
    expect(build.checks.length).toBeGreaterThan(0);
    expect(build.checks.every((check) => check.pass)).toBe(true);
    expect(build.prefixes).toEqual({ base: "--ls-", app: "--lc-" });
    expect(build.presetAttribute).toBe("data-lc-theme");
  });

  it("keeps what is LongClaw's under --lc- alone", () => {
    for (const name of [
      "status-todo",
      "priority-urgent",
      "label-blue",
      "avatar-1-bg",
      "terminal-background",
      "terminal-red",
      "size-board-card",
      "accent-agent",
      "tile",
      "z-modal",
    ]) {
      expect(build.names.get(name)?.owner, name).toBe("app");
      expect(shipped).toContain(`--lc-${name}:`);
      expect(shipped).not.toContain(`--ls-${name}:`);
    }
  });

  it("gives the agent one accent for every preset, set with the appearance", () => {
    for (const block of build.blocks.filter((one) => one.kind === "preset")) {
      expect(block.declarations.map((line) => line.name)).toEqual([
        "accent",
        "accent-text",
        "on-accent",
      ]);
    }
    for (const theme of build.presets) {
      const tokens = customProperties(rules, [at(theme, "dark")]);
      expect(tokens.get("--lc-accent-agent")).toBe(
        build.tokens.color.agent["accent-agent"].dark.toLowerCase(),
      );
    }
  });

  it("puts its own faces in place of the base's system fonts, as marked overrides", () => {
    expect(build.tokens.$meta.overrides).toEqual([
      "font.display",
      "font.ui",
      "font.mono",
    ]);
    const tokens = customProperties(rules, [at("indigo", "light")]);
    expect(tokens.get("--ls-font-ui")).toMatch(/^Geist, /);
    expect(tokens.get("--lc-font-ui")).toBe(tokens.get("--ls-font-ui"));
    expect(tokens.get("--lc-font-terminal")).toMatch(/^"SF Mono"/);
  });
});

describe("the --lc- aliases", () => {
  it("names the preset's accent as the human accent, and every other base token as itself", () => {
    expect(aliasOf("accent")).toBe("accent-human");
    expect(aliasOf("accent-text")).toBe("accent-human-text");
    expect(aliasOf("on-accent")).toBe("on-accent-human");
    expect(aliasOf("accent-soft")).toBe("accent-human-soft");
    expect(aliasOf("surface")).toBe("surface");
    expect(aliasOf("space-4")).toBe("space-4");
  });

  it("follows every base token, in every block that sets it", () => {
    let aliased = 0;
    for (const block of withAliases(build)) {
      const lines = block.declarations;
      lines.forEach((line, index) => {
        if (line.owner !== "base") return;
        expect(lines[index + 1], `${block.selector} ${line.name}`).toEqual({
          name: aliasOf(line.name),
          owner: "alias",
          prefix: "--lc-",
          value: `var(--ls-${line.name})`,
        });
        aliased += 1;
      });
    }
    /* Each of the ten preset blocks alone sets three. */
    expect(aliased).toBeGreaterThan(30);
  });

  it("is what the shipped stylesheet has: each rule that sets --ls-<name> sets its --lc- name to it", () => {
    for (const rule of rules) {
      for (const name of rule.declarations.keys()) {
        if (!name.startsWith("--ls-")) continue;
        const alias = `--lc-${aliasOf(name.slice("--ls-".length))}`;
        expect(
          rule.declarations.get(alias),
          `${rule.selectors.join(", ")} ${name}`,
        ).toBe(`var(${name})`);
      }
    }
  });

  it("never declares an --lc- name twice in one block", () => {
    for (const block of withAliases(build)) {
      const names = block.declarations
        .filter((line) => line.name)
        .map((line) => line.prefix + line.name);
      expect(new Set(names).size, block.selector).toBe(names.length);
    }
  });

  /* The swatches in the theme menu and the dots in the rail set a preset on
     their own element, inside a document that wears the open project's. */
  it("gives a nested swatch its own preset's accent, not the open project's", () => {
    for (const appearance of ["light", "dark"]) {
      for (const theme of build.presets) {
        const swatch = customProperties(rules, [
          at("indigo", appearance),
          at(theme, appearance),
        ]);
        const accent = accentOf(theme, appearance);

        expect(swatch.get("--ls-accent")).toBe(accent);
        expect(swatch.get("--lc-accent-human")).toBe(accent);
        expect(swatch.get("--lc-status-done")).toBe(accent);
        expect(swatch.get("--lc-accent-human-soft")).toContain(accent);
        expect(swatch.get("--lc-accent-human-border")).toContain(accent);
        expect(swatch.get("--lc-focus-ring")).toContain(accent);
      }
    }
  });

  it("gives a nested element its own appearance's neutrals", () => {
    const tokens = customProperties(rules, [
      at("indigo", "light"),
      at("clay", "dark"),
    ]);

    expect(tokens.get("--lc-surface")).toBe(
      build.tokens.color.neutral.surface.dark.toLowerCase(),
    );
    expect(tokens.get("--lc-accent-human-soft")).toContain(
      build.tokens.color.neutral.surface.dark.toLowerCase(),
    );
  });

  /* The inversion: the same stylesheet with the aliases on the root only, which
     is the mistake the rule is there to prevent. If the test above still passed
     on this, it would be reading the file and not the cascade. */
  it("would hand a nested swatch the open project's accent if the aliases sat on the root alone", () => {
    const aliases = new Map();
    for (const block of withAliases(build)) {
      for (const line of block.declarations) {
        if (line.owner === "alias") aliases.set(line.name, line);
      }
    }
    const broken = parseRules(
      renderCss([
        ...build.blocks,
        { selector: ":root", declarations: [...aliases.values()] },
      ]).toLowerCase(),
    );
    const swatch = customProperties(broken, [
      at("indigo", "light"),
      at("clay", "light"),
    ]);

    expect(swatch.get("--ls-accent")).toBe(accentOf("clay", "light"));
    expect(swatch.get("--lc-accent-human")).toBe(accentOf("indigo", "light"));
  });
});
