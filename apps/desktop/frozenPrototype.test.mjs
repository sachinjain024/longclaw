/**
 * xterm.js under a frozen `Object.prototype`, the way Tauri's `freezePrototype`
 * leaves the window (LC-291a 7.2c).
 *
 * Each case loads the real, installed module in a child Node whose first line
 * is Tauri's own script, `Object.freeze(Object.prototype)`: the vitest worker
 * cannot freeze its own realm and keep running. The untouched module must
 * throw there, or this realm is not the one that blanked the window and the
 * passing half proves nothing; the rewritten one must load.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { decode } from "@jridgewell/sourcemap-codec";
import {
  rewriteFrozenPrototypeAssignments,
  transformFrozenPrototype,
} from "./frozenPrototype";

const require = createRequire(import.meta.url);
const scratch = mkdtempSync(join(tmpdir(), "longclaw-frozen-prototype-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** The ES module the bundler takes for a package: its `module` field. */
function esmSource(name) {
  const manifest = require.resolve(`${name}/package.json`);
  const { module } = JSON.parse(readFileSync(manifest, "utf8"));
  return readFileSync(join(manifest, "..", module), "utf8");
}

/** `index` in `text` as a zero-based line and column. */
function lineColumn(text, index) {
  const before = text.slice(0, index).split("\n");
  return [before.length - 1, before[before.length - 1].length];
}

/**
 * Where `map` says the generated `index` came from, as a line and column of
 * the original: the nearest segment at or before it on its line, moved on by
 * the distance between them.
 */
function originalOf(map, generated, index) {
  const [line, column] = lineColumn(generated, index);
  const segments = decode(map.mappings)[line];
  const segment = segments.filter((s) => s[0] <= column).at(-1);
  return [segment[2], segment[3] + column - segment[0]];
}

/** Imports `code` with the prototype frozen; the error's message, or null. */
function loadFrozen(code, file) {
  const path = join(scratch, file);
  writeFileSync(path, code);
  const probe = [
    "Object.freeze(Object.prototype);",
    `import(${JSON.stringify(pathToFileURL(path).href)})`,
    '.then(() => process.stdout.write("loaded"))',
    ".catch((error) => process.stdout.write(`${error.name}: ${error.message}`));",
  ].join("\n");
  const out = execFileSync(
    process.execPath,
    ["--input-type=module", "-e", probe],
    {
      encoding: "utf8",
    },
  );
  return out === "loaded" ? null : out;
}

const PACKAGES = [
  "@xterm/xterm",
  "@xterm/addon-fit",
  "@xterm/addon-search",
  "@xterm/addon-unicode11",
  "@xterm/addon-web-links",
  "@xterm/addon-webgl",
];

describe("xterm under Tauri's freezePrototype", () => {
  it.each(["@xterm/xterm", "@xterm/addon-webgl"])(
    "%s throws as shipped, which is the blank window",
    (name) => {
      expect(
        loadFrozen(esmSource(name), `${name.split("/")[1]}-raw.mjs`),
      ).toMatch(/^TypeError: .*read.?only property 'toString'/);
    },
  );

  it.each(PACKAGES)("%s loads once rewritten", (name) => {
    const source = esmSource(name);
    const code = rewriteFrozenPrototypeAssignments(source, name) ?? source;
    expect(loadFrozen(code, `${name.split("/")[1]}.mjs`)).toBeNull();
  });

  it("rewrites the namespace's assignment into a definition of the same value", () => {
    expect(
      rewriteFrozenPrototypeAssignments(
        "(o=>{function s(){}o.toString=s;o.fromString=t})(Q||(Q={}));",
        "fixture",
      ),
    ).toBe(
      '(o=>{function s(){}Object.defineProperty(o,"toString",{value:s,writable:true,enumerable:true,configurable:true});o.fromString=t})(Q||(Q={}));',
    );
  });

  it.each([
    ["a return", "function f(o,s){return o.toString=s;}"],
    ["an assignment's value", "function f(o,s){let a;a = o.toString=s;}"],
    ["a `for` header's condition", "for(;o.toString=s;)x();"],
    [
      "a `for` header's condition after its init",
      "for(i=f(0);o.toString=s;)x();",
    ],
    ["a template's interpolation", "const t=`${o.toString=s}`;"],
    // Not the lookbehind: the lookahead already refused this before 13.2.
    [
      "an argument (a neighbour, refused by the lookahead)",
      "g(o, o.toString=s);",
    ],
  ])("refuses %s rather than change its value to the object", (_, code) => {
    expect(() => rewriteFrozenPrototypeAssignments(code, "fixture")).toThrow(
      /fixture: .*throws under Tauri's freezePrototype/,
    );
  });

  // The `for` test's known over-refusals: real statements, refused because
  // no `;` comes between them and the `for(`. A red build, never a changed value.
  it.each([
    ["a one-line `for` body", "for(x of a)g(x);o.toString=s;"],
    ["a `for…in` block body", "for(k in o){g(k);o.toString=s;}"],
    ["a `for…of` block body", "for(const k of a){g(k);o.toString=s}"],
  ])("fails closed on a statement after %s", (_, code) => {
    expect(() => rewriteFrozenPrototypeAssignments(code, "fixture")).toThrow(
      /fixture: .*throws under Tauri's freezePrototype/,
    );
  });

  it.each([
    ["the start of the module", "o.toString=s;"],
    ["a `;`", "x();o.toString=s;"],
    ["a `{`", "{o.toString=s}"],
    ["a `}`", "function g(){}o.toString=s;"],
    ["a finished `for` loop's block", "for(;;){break}o.toString=s;"],
    ["a call to `Symbol.for`", "k=Symbol.for(n);o.toString=s;"],
    ["a call to a method named `for`", "a.for(1);o.toString=s;"],
    ["a call to a function named `$for`", "$for(1);o.toString=s;"],
  ])("still rewrites a statement after %s", (_, code) => {
    expect(rewriteFrozenPrototypeAssignments(code, "fixture")).toContain(
      'Object.defineProperty(o,"toString",{value:s,',
    );
  });

  it("refuses a module with an assignment it cannot rewrite", () => {
    expect(() =>
      rewriteFrozenPrototypeAssignments("a.b.valueOf=function(){};", "fixture"),
    ).toThrow(/fixture: .*throws under Tauri's freezePrototype/);
  });

  // A `null` map told the dev server the code had not moved, so every column
  // after a rewrite pointed past the code it named (13.3).
  it("maps code after a rewrite back to where it was", () => {
    const code = "(o=>{function s(){}o.toString=s;o.fromString=t})(Q||(Q={}));";
    const { code: out, map } = transformFrozenPrototype(code, "fixture");
    expect(originalOf(map, out, out.indexOf("o.fromString"))).toEqual([
      0,
      code.indexOf("o.fromString"),
    ]);
  });

  it.each(["@xterm/xterm", "@xterm/addon-webgl"])(
    "%s keeps its columns after the rewrite",
    (name) => {
      const code = esmSource(name);
      const { code: out, map } = transformFrozenPrototype(code, name);
      const after =
        out.lastIndexOf("configurable:true})") + "configurable:true})".length;
      const tail = out.slice(after, after + 60);
      const was = code.lastIndexOf(tail);
      expect(was).toBeGreaterThan(-1);
      expect(originalOf(map, out, after)).toEqual(lineColumn(code, was));
    },
  );
});
