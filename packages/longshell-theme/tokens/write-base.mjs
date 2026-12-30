#!/usr/bin/env node
// Writes tokens.css, the base tokens alone as a stylesheet.
//
// Usage: node tokens/write-base.mjs

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { baseCss } from "./index.mjs";

const css = baseCss();
writeFileSync(fileURLToPath(new URL("../tokens.css", import.meta.url)), css);
console.log(`wrote tokens.css (${css.split("\n").length} lines)`);
