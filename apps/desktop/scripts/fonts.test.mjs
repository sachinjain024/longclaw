import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every `@font-face` in a stylesheet: what it is called, and where it is. */
function faces(path) {
  const css = readFileSync(resolve(src, path), "utf8");
  return [...css.matchAll(/@font-face\s*{[^}]*}/g)].map(([block]) => ({
    name: `${/font-family:\s*"?([^;"]+)/.exec(block)?.[1]} ${/font-weight:\s*(\d+)/.exec(block)?.[1]}`,
    url: /url\("?([^")]+)/.exec(block)?.[1] ?? "",
  }));
}

const file = (url) => readFileSync(resolve(src, url));

describe("the app's fonts (LC-328y)", () => {
  const app = faces("fonts.css");

  it("are files, which the CSP allows and a data: URL is not", () => {
    for (const { name, url } of [...app, ...faces("terminalFont.css")]) {
      expect(url, name).toMatch(/^\.\/fonts\/[\w-]+\.woff2$/);
      // Vite embeds a file under 4 KB, as a `data:` URL.
      expect(file(url).length, name).toBeGreaterThan(4_096);
    }
  });

  it("are the ones the design proof embeds", () => {
    const proof = faces("../../../docs/design/foundations/proof/fonts.css");
    expect(
      app.map(({ name, url }) => [name, file(url).toString("base64")]),
    ).toEqual(proof.map(({ name, url }) => [name, url.split(",")[1]]));
    expect(app).toHaveLength(8);
  });
});
