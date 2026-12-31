#!/usr/bin/env node
/**
 * The release privacy and filesystem audit (Step 16b).
 *
 * The v0 promise is that the app works with no account and no telemetry, makes
 * exactly one optional request to learn about a newer LongClaw, and touches
 * nothing outside the folder the user picked. Three parts of that are
 * declarative, so a gate can hold them instead of a reviewer: the dependencies
 * the app is built from, the capability and CSP the webview runs under, and the
 * calls the shipped source makes.
 *
 * **What LC-256a changed.** This script used to assert *no network at all* by
 * listing network-capable crates and failing on any of them. An app with an
 * update path cannot pass that list, and deleting the list would leave the
 * gate asserting nothing — the worse of the two. So the list became an
 * allowlist ([ADR 0014](../../../docs/adr/0014-one-optional-check-for-a-newer-longclaw.md)):
 * every network-capable crate in the macOS host graph must arrive **through
 * `tauri-plugin-updater` and through nothing else**, which is a stricter claim
 * than the old one made about the crates it happened to name. `--self-test`
 * asserts both directions: a graph in the pre-amendment shape goes red, and so
 * does one where a second network-capable crate arrives on its own.
 *
 * Dependencies are checked twice, because "we did not ask for it" and "it is not
 * in the build" are different claims. `Cargo.toml` and `package.json` say what
 * was asked for. `cargo tree` says what the **macOS host target** actually
 * compiles, which is the one that ships — and it is the check that matters,
 * because `Cargo.lock` is target-agnostic and lists crates this platform never
 * builds. `reqwest` and `hyper` are in the lockfile today, arriving under Tauri,
 * and are absent from the host graph. Failing on the lockfile would fail on a
 * dependency macOS does not compile; failing on the host graph fails on one it
 * does.
 *
 * **`tauri-plugin-fs` is in the host graph and cannot be removed.** It is a
 * dependency of `tauri-plugin-dialog`, which is how the user picks a folder, so
 * filesystem-plugin code is compiled into the binary whether or not we want it.
 * What keeps it unreachable is the capability file: the webview is granted
 * `core:default`, `core:event:default` and `dialog:allow-open` and nothing else,
 * so no `fs:` command can be invoked. That permission set is pinned exactly
 * below, and it — not the dependency list — is the filesystem boundary. Deleting
 * that assertion would open the plugin without adding a dependency.
 *
 * **It guards against an honest later change and not a hostile author.** It
 * reads the text of the tree, and someone set on it can write round a text
 * rule. Where a rule is known to miss a shape, its own comment says which.
 *
 * What none of this sees is the compiled artefact. `scripts/binary-audit.mjs`
 * reads the built binary's symbols and linked frameworks; run it after
 * `build:app`. And neither can see the **webview**, which is network-capable by
 * construction — that is what the CSP `connect-src` restriction is for, and why
 * the process-monitor pass in `docs/acceptance/release-candidate.md` stays
 * manual and stays required.
 *
 * Config lists are compared as sets: a permission list means the same thing
 * shuffled, and failing a release build on key order is noise, not a finding.
 *
 * Usage: node scripts/release-audit.mjs   (exits non-zero on any finding)
 *        node scripts/release-audit.mjs --self-test   (the inversion, above)
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";

import { ALLOWED_UPDATE_HOSTS } from "./update-hosts.mjs";

import {
  filesUnder,
  packageFiles,
  packagesRoot,
  readSource,
  report,
} from "./guard.mjs";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const findings = [];
const SELF_TEST = process.argv.includes("--self-test");

function fail(message) {
  findings.push(message);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Record a finding unless `actual` holds exactly the `expected` values. */
function failUnlessSameSet(actual, expected, label) {
  const canonical = (list) => JSON.stringify([...list].sort());
  if (canonical(actual ?? []) !== canonical(expected)) {
    fail(
      `${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

/**
 * Every permission the webview is granted, and the list is exact.
 *
 * A Longshell plugin's commands do not run under `core:default` (LC-319p, ADR
 * 0014 as amended), so the PR that first calls one adds that command's own
 * permission here, by name, and nothing else. The window plugin's `restored`
 * (1.2b) is a command LongClaw does not call, so it is not here. Its two zoom
 * commands (1.2c) are the ones LongClaw's own `zoom_app` and `restore_zoom`
 * became.
 */
const ALLOWED_PERMISSIONS = [
  "core:default",
  "core:event:default",
  "dialog:allow-open",
  "longshell-window:allow-zoom",
  "longshell-window:allow-restore-zoom",
  // The updater plugin's seven commands (LC-319p 1.4c), which are the six
  // update commands LongClaw's own `lib.rs` declared until then, and the one
  // that says when the next automatic check is due. None takes an address, a
  // key or a file from the webview.
  "longshell-updater:allow-status",
  "longshell-updater:allow-check",
  "longshell-updater:allow-next-check",
  "longshell-updater:allow-download",
  "longshell-updater:allow-install",
  "longshell-updater:allow-open-download-page",
  "longshell-updater:allow-open-release-notes",
];

/**
 * What the capability's permission list gets wrong. Pure, so `--self-test` can
 * feed it lists the real file must never hold.
 *
 * The exact comparison already fails anything unlisted. Two kinds are named on
 * their own, because each has a reason the next person to read the finding
 * should see: a **plugin's default set**, which can grow in a later version of
 * the plugin without this list changing, and **Tauri's own updater plugin**,
 * whose commands would let the webview name what is downloaded.
 */
function permissionFindings(permissions) {
  const findings = [];
  const granted = permissions ?? [];
  const canonical = (list) => JSON.stringify([...list].sort());
  if (canonical(granted) !== canonical(ALLOWED_PERMISSIONS))
    findings.push(
      `capability permissions: expected ${JSON.stringify(ALLOWED_PERMISSIONS)}, got ${JSON.stringify(permissions)}`,
    );
  for (const permission of granted) {
    if (ALLOWED_PERMISSIONS.includes(permission)) continue;
    if (/^longshell-[^:]+:default$/.test(permission))
      findings.push(
        `capability grants ${permission}, a plugin's default set — grant each command by name, since a default set can grow in a later version`,
      );
    if (/^updater:/.test(permission))
      findings.push(
        `capability grants ${permission} — no permission of Tauri's own updater plugin may be granted (ADR 0014)`,
      );
  }
  return findings;
}

/** The ways shipped TypeScript could reach the network. */
const FRONTEND_NETWORK = [
  [/\bfetch\s*\(/, "fetch"],
  [/\bXMLHttpRequest\b/, "XMLHttpRequest"],
  [/\bWebSocket\b/, "WebSocket"],
  [/\bsendBeacon\b/, "sendBeacon"],
  [/\bEventSource\b/, "EventSource"],
];

/**
 * A client that calls out. `tauri::http::` is excepted, and only it: those are
 * the request and response types of a URI scheme the window calls *into*
 * (LC-206's attachment scheme). Any other `http::` — the crate a client is
 * built on — still counts.
 */
const RUST_HTTP_CLIENT = /(?<!tauri::)\bhttp::|reqwest::|ureq::/;

/** Record a finding for every `[pattern, label]` any of `files` matches. */
function failOnMatch(files, patterns) {
  for (const file of files) {
    const { path, text } = readSource(file);
    for (const [pattern, label] of patterns) {
      if (pattern.test(text)) fail(`${path} uses ${label}`);
    }
  }
}

/**
 * The one file that may run a privileged script (LC-267r, LC-285r, ADR 0018).
 *
 * The administrator prompt used to live inside `tauri-plugin-updater`, where
 * no rule needed to see it. Once it moved into source this audit reads, a
 * second caller of `osakit` would be a second way to run a shell as root that
 * nothing here noticed — so it is held to one file, in the shape the HTTP
 * client is held to `github_client.rs`. That file is the shared privileged
 * module, whose closed set of fixed scripts is every privileged execution in
 * the app (ADR 0018, as amended by LC-285r): the bundle replacement reaches
 * the prompt through it, so does the command install, and neither names
 * `osakit` itself.
 *
 * Since LC-319p 1.4a the module is the foundation's, in `packages/`, and
 * LongClaw's own `src-tauri/src/privileged.rs` — the path this rule was keyed
 * on until then — has no exemption left: a file put back there is a second
 * script executor like any other. The exemption is one whole path and not a
 * file name or the end of a path, so a `privileged.rs` in LongClaw, in the
 * terminal host, in another package or in another folder of the foundation is
 * no way round it.
 */
const PACKAGES = relative(process.cwd(), packagesRoot);
const PRIVILEGED_FILE = join(PACKAGES, "longshell-core/src/privileged.rs");

/** Whether `{ path, text }` runs a privileged script where none may. */
function namesScriptExecutor({ path, text }) {
  return path !== PRIVILEGED_FILE && /\bosakit::/.test(text);
}

/** The finding for a file `namesScriptExecutor` caught. */
const SECOND_EXECUTOR = `names osakit — every privileged script is one of ${PRIVILEGED_FILE}'s (ADR 0018)`;

/**
 * What the source scan says about the privileged path, over `{ path, text }`.
 * This is the rule for LongClaw's own Rust; the host's and the packages' rules
 * below ask `namesScriptExecutor` the same question of their own files.
 */
function privilegedFindings(sources) {
  return sources
    .filter(namesScriptExecutor)
    .map(({ path }) => `${path} ${SECOND_EXECUTOR}`);
}

/**
 * The terminal host's own source, which ships in every bundle as
 * `Contents/MacOS/longclaw-host` since LC-291a 8.3.
 *
 * The flag's deletion took with it the rule that kept the host's crate out of
 * the release graph, and that rule was the only one that answered for this
 * tree: everything below this block scans `src-tauri/src` alone. So the host
 * is held to the same lines as the app's source — no HTTP client, no
 * privileged script, nothing that names the update path — and to one of its
 * own, since unlike the app it must launch processes.
 */
const HOST_ROOT = "src-tauri/terminal-host/src";

/**
 * The host files that may launch a process, and what each one launches. Any
 * other file of the host's that does, outside its tests, is a finding.
 */
const HOST_PROCESS_FILES = new Map([
  ["pty.rs", "the shell a terminal runs"],
  ["agent.rs", "`launchctl` and `plutil`, for the host's own launchd job"],
]);

/**
 * A host source with its test module cut off. The tests spawn `/bin/sleep`
 * and `/bin/sh` to have a process to watch, and none of that is compiled into
 * the binary; the convention in this tree is one `#[cfg(test)] mod tests` at
 * the foot of the file. Where it starts is read from the code, so that one in
 * a comment cuts nothing off.
 */
function shippedPart(text) {
  const at = rustCode(text).search(/^#\[cfg\(test\)\]\s*\nmod tests\b/m);
  return at < 0 ? text : text.slice(0, at);
}

/**
 * Rust with its comments blanked out, so that a rule reads what is compiled
 * and a line keeps its number. Strings are kept, and a `//` inside one is not
 * a comment. A block comment can hold another, as Rust allows.
 *
 * Every rule that counts, requires or takes a value from Rust reads this: in
 * the raw text, what an old comment says could stand in for the code. A rule
 * that only forbids a name may read the raw text, where a comment can make it
 * fail and never pass.
 */
function rustCode(text) {
  const KEPT =
    /b?r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[^\n]{1,10}?|[^\\'\n])'/y;
  const blank = (from, to) => text.slice(from, to).replace(/[^\n]/g, " ");
  let code = "";
  let at = 0;
  while (at < text.length) {
    const from = at;
    if (text.startsWith("//", at)) {
      const end = text.indexOf("\n", at);
      at = end < 0 ? text.length : end;
      code += blank(from, at);
    } else if (text.startsWith("/*", at)) {
      let depth = 0;
      do {
        if (text.startsWith("/*", at)) depth += 1;
        else if (text.startsWith("*/", at)) depth -= 1;
        else {
          at += 1;
          continue;
        }
        at += 2;
      } while (depth > 0 && at < text.length);
      code += blank(from, at);
    } else {
      KEPT.lastIndex = at;
      at += KEPT.exec(text)?.[0].length ?? 1;
      code += text.slice(from, at);
    }
  }
  return code;
}

/** Where `pattern`, a global one, matches: `path:line` for each. */
function placesOf(pattern, { path, text }) {
  return [...text.matchAll(pattern)].map(
    (match) => `${path}:${text.slice(0, match.index).split("\n").length}`,
  );
}

/** The value of `pub const <name>: &str` in Rust, or undefined. */
function rustStringConstant(text, name) {
  return new RegExp(`pub const ${name}: &str = "([^"]+)"`).exec(
    rustCode(text),
  )?.[1];
}

/** Any name the update path goes by. */
const UPDATE_PATH =
  /\btauri_plugin_updater\b|\btauri_plugin_longshell_updater\b|\bupdate_plugin\b|\bUpdatePath\b|\bbundle_replace\b/;

/**
 * The one package that is the update path (LC-319p 1.4c): the Longshell
 * updater plugin, where `update.rs`, `update_plugin.rs` and
 * `bundle_replace.rs` went. Its Rust files alone may name the path, and they
 * are held to every other line `packageFindings` draws: no HTTP client of
 * their own, no process, no script executor. The request is still made by
 * Tauri's updater, which arrives under this plugin and nowhere else.
 */
const UPDATER_PACKAGE = join(PACKAGES, "tauri-plugin-longshell-updater");

/**
 * The demo app's two files that add the plugin. The demo is not compiled
 * into LongClaw, and it is read here all the same, so the exemption is these
 * two paths and not the folder.
 */
const DEMO_UPDATE_FILES = new Set([
  join(PACKAGES, "demo/src/lib.rs"),
  join(PACKAGES, "demo/src/update.rs"),
]);

function mayNameUpdatePath(path) {
  return (
    path.startsWith(`${UPDATER_PACKAGE}/src/`) || DEMO_UPDATE_FILES.has(path)
  );
}

/**
 * Whether LongClaw's shipped Rust gives the updater plugin an address or a
 * key, over `{ path, text }`.
 *
 * The plugin's builder can set both in Rust, and what it is given there wins
 * over the app's Tauri configuration. This audit reads the address and the
 * key in `tauri.conf.json`, so a call to either method would point the app
 * somewhere the audit never looked, or give it a key nobody checked, and
 * leave the run green. Neither may be named in LongClaw.
 *
 * This is one of the ways round that file, not all of them: the configuration
 * itself can be another file's or be changed in Rust, which is
 * `configFindings`' question. The hosts are still held a second time, by the
 * plugin, whatever the address.
 */
function updateSettingFindings(sources) {
  const found = [];
  for (const { path, text } of sources) {
    for (const [method, what] of [
      ["update_address", "the update address"],
      ["public_key", "the public key"],
    ]) {
      if (new RegExp(`\\b${method}\\b`).test(text))
        found.push(
          `${path} names \`${method}\` — set in Rust, ${what} wins over the one in tauri.conf.json, which is the one this audit reads`,
        );
    }
  }
  return found;
}

/** The one Tauri configuration file, and the one this audit reads. */
const TAURI_CONFIG_FILE = "tauri.conf.json";

/**
 * Any name Tauri looks for a configuration under: the main file or a
 * platform's, as JSON, JSON5 or TOML. The disk here does not tell capitals
 * apart, so this does not either.
 */
const TAURI_CONFIG_NAME = /^tauri(\.[a-z0-9]+)?\.(conf\.json5?|toml)$/i;

/**
 * One command of a `package.json` script that runs Tauri, or a script that
 * does, with a configuration. Vite and Vitest take a `--config` of their own.
 */
const GIVES_CONFIG =
  /(?:\btauri\s|\bbuild:app\b|\brelease:macos\b).*\s(?:--config|-c)\b/;

/** The end of a message that counts: where each one is, if there is any. */
const listed = (places) =>
  places.length > 0 ? `, at ${places.join(", ")}` : "";

/**
 * The files LongClaw's build and release start from, those that are there:
 * the two `package.json`s, the release script, `build.rs`, and Cargo's own
 * configuration in every folder Cargo looks in from `src-tauri` up to the
 * repository's.
 */
function buildFiles() {
  const root = resolve(appRoot, "../..");
  const cargo = ["apps/desktop/src-tauri", "apps/desktop", "apps", "."].flatMap(
    (folder) => [
      join(root, folder, ".cargo/config.toml"),
      join(root, folder, ".cargo/config"),
    ],
  );
  return [
    join(root, "package.json"),
    join(appRoot, "package.json"),
    join(appRoot, "scripts/release-macos.mjs"),
    join(appRoot, "src-tauri/build.rs"),
    ...cargo.filter((path) => existsSync(path)),
  ].map(readSource);
}

/**
 * Whether the configuration the app is built with is the one this audit
 * reads, over the names of the files in `src-tauri`, and `{ path, text }` for
 * LongClaw's shipped Rust and for the files its build is started from
 * (`buildFiles`).
 *
 * Tauri merges a platform's file, such as `tauri.macos.conf.json`, over the
 * main one, and a `Context` can be changed in Rust before the app is built
 * (`config_mut`). Either could replace the update address and the public key,
 * and the CSP and the capabilities with them. So there is no second file, and
 * the context goes from `generate_context!()`, with no file of its own named,
 * straight into the app's `build` or `run`, where nothing holds it to change
 * it.
 *
 * The build can also be handed a configuration from outside: by `--config`,
 * which a script could pass, or in `TAURI_CONFIG`, which a script, Cargo's own
 * configuration or `build.rs` could set. None of those files does either.
 *
 * It does not see a person typing `--config` or `TAURI_CONFIG` at the command
 * line, either of them in a CI workflow or in a new script that `build:app`
 * calls, a macro that writes one of these calls, or another crate that is
 * handed a context.
 */
function configFindings(names, sources, builtFrom) {
  const found = names
    .filter(
      (name) => TAURI_CONFIG_NAME.test(name) && name !== TAURI_CONFIG_FILE,
    )
    .map(
      (name) =>
        `src-tauri/${name} is a second Tauri configuration — Tauri can merge it over ${TAURI_CONFIG_FILE}, the one file this audit reads the update address, the public key, the CSP and the capabilities from`,
    );
  const contexts = [];
  let direct = 0;
  for (const { path, text } of sources) {
    const code = { path, text: rustCode(text) };
    for (const place of placesOf(/\bconfig_mut\b/g, code))
      found.push(
        `${place} names \`config_mut\` — a configuration changed in Rust is not the one this audit reads in ${TAURI_CONFIG_FILE}`,
      );
    contexts.push(...placesOf(/\bgenerate_context\b/g, code));
    direct += placesOf(
      /\.\s*(?:build|run)\s*\(\s*tauri\s*::\s*generate_context\s*!\s*\(\s*\)\s*,?\s*\)/g,
      code,
    ).length;
  }
  if (contexts.length !== 1 || direct !== 1)
    found.push(
      `shipped Rust names \`generate_context\` ${contexts.length} times, and ${direct} of them go straight into the app as \`.build(tauri::generate_context!())\`${listed(contexts)} — it is named once, there, so nothing can change the configuration on the way`,
    );
  for (const { path, text } of builtFrom) {
    const lines = (path.endsWith(".rs") ? rustCode(text) : text).split("\n");
    lines.forEach((line, at) => {
      if (/^\s*(?:#|\/\/|\/?\*)/.test(line)) return;
      const place = `${path}:${at + 1}`;
      if (/\bTAURI_CONFIG\b/.test(line))
        found.push(
          `${place} names \`TAURI_CONFIG\` — the build would merge what it holds over ${TAURI_CONFIG_FILE}, which is what this audit reads`,
        );
      if (
        path.endsWith("package.json")
          ? line.split(/&&|\|\||;/).some((part) => GIVES_CONFIG.test(part))
          : /--config\b/.test(line)
      )
        found.push(
          `${place} gives the build a \`--config\` — Tauri would merge it over ${TAURI_CONFIG_FILE}, which is what this audit reads${path.endsWith("package.json") ? "" : "; any `--config` in this file is refused"}`,
        );
    });
  }
  return found;
}

/** The one file of LongClaw's that builds the updater plugin. */
const UPDATE_RS = "src-tauri/src/update.rs";

/** The one file that adds the plugin, and that declares `mod update`. */
const LIB_RS = "src-tauri/src/lib.rs";

/**
 * The test in `update.rs` that holds the hosts the plugin really has, whole:
 * `#[test]`, the function, and the assertion with nothing before it. An
 * attribute on either side of `#[test]`, such as `#[ignore]`, does not match.
 */
const HOSTS_TEST =
  /(?<!\]\s*)^[ \t]*#\[test\]\s*fn\s+\w+\(\)\s*\{\s*assert_eq!\(\s*plugin\(\)\.allowed_hosts\(\),\s*super::ALLOWED_HOSTS\s*,?\s*\);\s*\}/m;

/**
 * Whether the plugin the app adds is the one built from the audited hosts,
 * over `{ path, text }` for LongClaw's shipped Rust.
 *
 * That takes three things. The plugin the app adds is what `update::plugin()`
 * gives: `add_to`, the one way to add it, is named once in shipped Rust, on
 * that call, in `lib.rs`, where `mod update` is declared and nothing else is
 * given that name. What `plugin()` gives holds `ALLOWED_HOSTS`: a test in
 * `update.rs` asks the plugin itself (`HOSTS_TEST`), and this rule holds that
 * the test is there, is not ignored and still asserts it. And `ALLOWED_HOSTS`
 * is the sanctioned list, which is checked where this is called.
 *
 * The rest reads `update.rs`, so that a second builder or a second list is
 * named here before the test runs: the plugin's crate is named in that file
 * and no other, which builds it once, from the one list, under the builder's
 * own name, and hands the builder on to nobody.
 *
 * All of it reads code and not comments. It does not see a builder or an
 * `add_to` that a macro writes, or another module's own `update` brought in by
 * a plain `use` inside the function that adds the plugin. The test does not
 * see a `plugin()` that differs between the test build and the shipped one
 * (`cfg`).
 */
function updaterBuilderFindings(sources) {
  const found = [];
  let updateRs;
  let asked = [];
  const adds = [];
  let addsAudited = 0;
  const modules = [];
  for (const { path, text } of sources) {
    const code = { path, text: rustCode(text) };
    adds.push(...placesOf(/\badd_to\b/g, code));
    if (path === LIB_RS)
      addsAudited = placesOf(
        /(?<!::\s*)\b(?:crate\s*::\s*)?update\s*::\s*plugin\s*\(\s*\)\s*\.\s*add_to\s*\(/g,
        code,
      ).length;
    modules.push(...placesOf(/\bmod\s+update\b/g, code));
    for (const place of placesOf(/\buse\b[^;]*\bas\s+update\b/g, code))
      found.push(
        `${place} gives another module the name \`update\` — \`update::plugin()\` has to be ${UPDATE_RS}'s`,
      );
    if (path === UPDATE_RS) {
      updateRs = code;
      // From the raw text, so that a test in a comment is pointed at.
      asked = placesOf(/\.allowed_hosts\(\)/g, { path, text });
    } else if (/\btauri_plugin_longshell_updater\b/.test(code.text))
      found.push(
        `${path} names the updater plugin's crate — ${UPDATE_RS} alone builds the plugin, from the audited hosts, and every other file takes it from there`,
      );
  }
  if (adds.length !== 1 || addsAudited !== 1)
    found.push(
      `shipped Rust names \`add_to\` ${adds.length} times, and ${addsAudited} of them on \`update::plugin()\` in ${LIB_RS}${listed(adds)} — the updater plugin is added once, there, as \`update::plugin().add_to(…)\`, so it is the one built from the audited hosts`,
    );
  if (modules.length !== 1 || !modules[0].startsWith(`${LIB_RS}:`))
    found.push(
      `shipped Rust declares \`mod update\` ${modules.length} times${listed(modules)} — it is declared once, in ${LIB_RS}, so \`update::plugin()\` is ${UPDATE_RS}'s`,
    );
  if (updateRs === undefined) {
    found.push(`${UPDATE_RS} is missing — nothing builds the updater plugin`);
    return found;
  }
  const builders = placesOf(/\bBuilder\s*>?\s*::\s*new\b/g, updateRs);
  if (builders.length !== 1)
    found.push(
      `${UPDATE_RS} builds the updater plugin ${builders.length} times${listed(builders)} — it is built once, so the builder the app adds is the audited one`,
    );
  if (
    !/\bBuilder\s*::\s*new\s*\(\s*LONGCLAW\s*,\s*&ALLOWED_HOSTS\s*,?\s*\)/.test(
      updateRs.text,
    )
  )
    found.push(
      `${UPDATE_RS} does not build the updater plugin from ALLOWED_HOSTS — the hosts it may speak to are not the audited ones`,
    );
  for (const place of placesOf(
    /\bpub(?:\s*\([^)]*\))?\s+use\b[^;]*(?:\bBuilder\b|\*)/g,
    updateRs,
  ))
    found.push(
      `${place} hands the plugin's builder on with \`pub use\` — another file could build the plugin with it, from another list`,
    );
  if (/\bBuilder\s+as\b|\bBuilder\s*;|=\s*Builder\b/.test(updateRs.text))
    found.push(
      `${UPDATE_RS} gives the plugin's builder another name — a builder made under it would not be counted`,
    );
  const lists = placesOf(
    /\b(?:const|static|let|let\s+mut)\s+ALLOWED_HOSTS\b/g,
    updateRs,
  );
  if (lists.length !== 1)
    found.push(
      `${UPDATE_RS} declares ALLOWED_HOSTS ${lists.length} times${listed(lists)} — it is declared once, so the list the builder reads is the audited one`,
    );
  if (!HOSTS_TEST.test(updateRs.text))
    found.push(
      `${UPDATE_RS} has no test that runs and asserts that \`plugin().allowed_hosts()\` is ALLOWED_HOSTS, as a \`#[test]\` with no other attribute and that one assertion${asked.length > 0 ? ` (it asks at ${asked.join(", ")})` : ""} — that test is what holds the hosts the plugin really has`,
    );
  return found;
}

/**
 * Whether `ALLOWED_HOSTS` in `update.rs`, given as its text, is the list ADR
 * 0014 sanctions.
 */
function hostListFindings(text) {
  const declared =
    /^pub const ALLOWED_HOSTS: \[&str; \d+\] = \[([^\]]*)\];/m.exec(
      rustCode(text),
    );
  if (!declared)
    return [
      "update.rs declares no ALLOWED_HOSTS — the plugin is given no list",
    ];
  const hosts = [...declared[1].matchAll(/"([^"]+)"/g)].map(
    (match) => match[1],
  );
  if (
    JSON.stringify([...hosts].sort()) ===
    JSON.stringify([...ALLOWED_UPDATE_HOSTS].sort())
  )
    return [];
  return [
    `update.rs allows ${JSON.stringify(hosts)}, and ADR 0014 sanctions ${JSON.stringify(ALLOWED_UPDATE_HOSTS)}`,
  ];
}

/** What the source scan says about the terminal host, over `{ path, text }`. */
function hostFindings(sources) {
  const findings = [];
  for (const { path, text } of sources) {
    const name = path.split("/").pop();
    const shipped = shippedPart(text);
    if (RUST_HTTP_CLIENT.test(text))
      findings.push(
        `${path} uses a Rust HTTP client — the terminal host makes no requests (ADR 0014)`,
      );
    // The privileged module is the foundation's, and a host file of the same
    // name is not it.
    if (namesScriptExecutor({ path, text }))
      findings.push(`${path} ${SECOND_EXECUTOR}`);
    if (UPDATE_PATH.test(text))
      findings.push(
        `${path} names the update path — the terminal host may not reach it (ADR 0014)`,
      );
    if (!HOST_PROCESS_FILES.has(name) && /\bCommand::new\s*\(/.test(shipped))
      findings.push(
        `${path} launches a process — only ${[...HOST_PROCESS_FILES.keys()].join(" and ")} may, in the terminal host`,
      );
  }
  return findings;
}

/** The packages' source without their tests, which are not compiled in. */
function shippedPackageFiles() {
  return packageFiles(/\.(rs|[cm]?[jt]sx?)$/).filter(
    (path) =>
      !/\.test\.[^.]+$/.test(path) && !/\/packages\/[^/]+\/tests\//.test(path),
  );
}

/**
 * What the source scan says about the Longshell packages, over `{ path, text }`
 * (LC-319p).
 *
 * They are compiled into the app, and code that moves there leaves the folders
 * every other rule reads. So they are held to all of the same lines. One file
 * is exempt from one of them: the foundation's privileged module is where the
 * administrator prompt lives since LC-319p 1.4a, so it alone may name `osakit`,
 * and it is still held to every other line here. No package has a request or
 * a process of its own yet, and the one that brings the first is the one that
 * names it here. The update path is one package's since LC-319p 1.4c
 * (`mayNameUpdatePath`), and no other may name it. A `privileged.rs` in any
 * other package, or in another folder of the foundation, is not that file.
 */
function packageFindings(sources) {
  const findings = [];
  for (const { path, text } of sources) {
    const say = (what) => findings.push(`${path} ${what}`);
    if (path.endsWith(".rs")) {
      if (RUST_HTTP_CLIENT.test(text)) say("uses a Rust HTTP client");
      if (/\bCommand::new\s*\(/.test(shippedPart(text)))
        say("launches a process");
      if (namesScriptExecutor({ path, text })) say(SECOND_EXECUTOR);
      if (UPDATE_PATH.test(text) && !mayNameUpdatePath(path))
        say(
          "names the update path — only the updater plugin's own source may (ADR 0014)",
        );
    } else {
      for (const [pattern, label] of FRONTEND_NETWORK)
        if (pattern.test(text)) say(`uses ${label}`);
    }
  }
  return findings;
}

/**
 * Every crate the macOS host target compiles that can open a socket, speak TLS,
 * or drive the runtime that does.
 *
 * Deliberately wider than "an HTTP client". A gate that named only `reqwest`
 * would pass a build that swapped it for `ureq`, and one that ignored `tokio`
 * would pass an async runtime pulled in for something that is not an update
 * check. Everything here is permitted **only** under `tauri-plugin-updater`, so
 * breadth costs nothing while the one sanctioned arrival is the one that has
 * them.
 */
/** The one arrival ADR 0014 sanctions. Almost everything below rides under it. */
const SANCTIONED_ROOT = "tauri-plugin-updater";

/**
 * Where that arrival now comes from (LC-319p 1.4c): the Longshell updater
 * plugin, which adds Tauri's updater to the app itself. LongClaw declares
 * this plugin and no longer declares Tauri's, so Tauri's may arrive directly
 * under this one and nowhere else — not declared by the app beside it, and
 * not under any other crate.
 */
const UPDATER_PLUGIN = "tauri-plugin-longshell-updater";

/**
 * The app's own crate, and the second place a client may now arrive
 * (LC-257s, ADR 0015).
 *
 * The star count is a second *caller* rather than a second *road*: it uses the
 * `reqwest` the updater already compiles in, declared directly so the
 * dependency is visible instead of borrowed in silence. Declaring it moves one
 * arrival of that crate from under `tauri-plugin-updater` to under the app —
 * which the ancestry rule below would otherwise read as a client arriving on
 * its own, the exact thing it exists to catch.
 *
 * So the rule is widened by exactly one crate at exactly one place, and two
 * controls are added to pay for it: `reqwest` may only be declared with the
 * updater's own feature set (`FROZEN_REQWEST_FEATURES`), and the set of
 * network-capable crates in the graph must be exactly the set that was there
 * before (`FROZEN_NETWORK_CRATES`). Together those say what the old rule said
 * on its own: nothing new can reach the network, and nothing already here can
 * grow.
 */
const CRATE_ROOT = "longclaw-desktop";

/**
 * The only HTTP client the app may declare.
 *
 * Everything under it — the TLS stack, the connection pool, the runtime — is
 * permitted under this name rather than under either root, because it arrives
 * under the same client in both paths and the client's own arrival is what is
 * actually being judged.
 */
const APP_CLIENT = "reqwest";

/**
 * Every crate the macOS host target compiles that can open a socket, speak TLS,
 * or drive the runtime that does, mapped to the dependency each one is allowed
 * to arrive under.
 *
 * Deliberately wider than "an HTTP client". A gate that named only `reqwest`
 * would pass a build that swapped it for `ureq`, and one that ignored `tokio`
 * would pass an async runtime pulled in for something that is not an update
 * check.
 *
 * **Two of them are older than the amendment.** `tokio` and `socket2` arrive
 * under `tauri` itself and did so before there was an update path; the old
 * forbidden list never named them, and calling them new arrivals here would be
 * this gate reporting a change that did not happen. They are pinned to `tauri`
 * rather than dropped, so the same crate arriving under anything else is still
 * a finding.
 */
const NETWORK_CAPABLE = new Map(
  [
    "curl",
    "h2",
    "hyper",
    "hyper-rustls",
    "hyper-util",
    "isahc",
    "native-tls",
    "openssl",
    "openssl-sys",
    "reqwest",
    "rustls",
    "rustls-native-certs",
    "rustls-platform-verifier",
    "rustls-webpki",
    "schannel",
    "security-framework",
    "sentry",
    "surf",
    "tauri-plugin-http",
    "tauri-plugin-shell",
    "tokio-rustls",
    "ureq",
  ]
    .map((crate) => [crate, [SANCTIONED_ROOT]])
    .concat([
      ["tokio", [SANCTIONED_ROOT, "tauri", APP_CLIENT]],
      ["socket2", [SANCTIONED_ROOT, "tauri", APP_CLIENT]],
      // The client itself, at the two places it now arrives (ADR 0015).
      [APP_CLIENT, [SANCTIONED_ROOT, CRATE_ROOT]],
      // Its stack, which arrives under the client in both paths. Naming the
      // client rather than adding `CRATE_ROOT` to each is what keeps the rule
      // narrow. The shared provider is checked separately below (LC-298t).
      ...[
        "h2",
        "hyper",
        "hyper-rustls",
        "hyper-util",
        "rustls",
        "rustls-native-certs",
        "rustls-platform-verifier",
        "rustls-webpki",
        "security-framework",
        "tokio-rustls",
      ].map((crate) => [crate, [SANCTIONED_ROOT, APP_CLIENT]]),
    ]),
);

/**
 * Every network-capable crate the graph is allowed to contain, and no others.
 *
 * The ancestry rule answers "did this arrive somewhere sanctioned"; this one
 * answers "is this here at all". It exists because ADR 0015 widened the first
 * question by one crate, and a rule that has been widened once needs something
 * beside it that cannot be widened by the same argument. **Measured off the
 * graph, not predicted** — `npm run verify` is what reports a drift, and the
 * fix for a red run is to decide whether the new crate belongs, never to paste
 * it in here.
 */
const FROZEN_NETWORK_CRATES = [
  APP_CLIENT,
  "hyper",
  "hyper-rustls",
  "hyper-util",
  "rustls",
  "rustls-platform-verifier",
  "rustls-webpki",
  "security-framework",
  "socket2",
  "tokio",
  "tokio-rustls",
];

/**
 * The features `reqwest` may be declared with by `CRATE_ROOT`.
 *
 * This is the control that makes "a second caller, not a second road" a fact
 * rather than an intention. reqwest's defaults are `default-tls`, `charset`,
 * `http2` and `system-proxy`; the updater enables only the last, so
 * an ordinary `reqwest = "0.13"` here would pull `h2` and `encoding_rs` into a
 * binary that has never had them — and `h2` is on the list above. The feature
 * union has to stay exactly what the updater already asked for, and the only
 * way to say that in a manifest is `default-features = false` plus a subset.
 */
const FROZEN_REQWEST_FEATURES = ["json", "stream"];

/**
 * The inversion: run the allowlist against two graphs it must reject, and one
 * it must accept, and fail if any of them answers wrong.
 *
 * Two directions, because a one-sided self-test is satisfied by a guard that
 * fails on everything. **The old broad claim** — the pre-amendment graph, with
 * no updater and no network crates at all — must now go red, because an app
 * whose one sanctioned path has vanished is one this allowlist is not watching.
 * **A too-broad new one** — a second network-capable crate arriving on its own
 * — must go red as well, which is the thing the old forbidden list was for and
 * the thing deleting it would have lost.
 *
 * The graphs are written here rather than captured from cargo. A recorded
 * fixture would pin this test to the shape of a tool that is free to change it,
 * and would keep passing after the real reading stopped working.
 */
if (SELF_TEST) {
  const rows = (...names) => [
    [0, CRATE_ROOT],
    [1, "tauri"],
    [2, "tokio"],
    [3, "socket2"],
    ...names,
  ];

  const provider = "rustls v0.23.45|ring,std,tls12";
  const cases = [
    {
      what: "the updater's ring provider initialized before either request",
      rows: rows(
        [1, "rustls", provider],
        [2, "rustls-webpki"],
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [3, "rustls", provider],
      ),
      red: false,
    },
    {
      what: "a second rustls version",
      rows: rows(
        [1, "rustls", "rustls v0.23.44|ring,std,tls12"],
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [3, "rustls", provider],
      ),
      red: true,
    },
    {
      what: "an additional TLS provider even on the shared version",
      rows: rows(
        [1, "rustls", "rustls v0.23.45|aws_lc_rs,ring,std,tls12"],
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [3, "rustls", "rustls v0.23.45|aws_lc_rs,ring,std,tls12"],
      ),
      red: true,
    },
    {
      what: "the narrow shape ADR 0014 describes",
      rows: rows(
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [3, "reqwest"],
        [4, "hyper"],
        [4, "rustls"],
        [4, "tokio"],
      ),
      red: false,
    },
    {
      what: "the pre-amendment graph, with no update path at all",
      rows: rows(),
      red: true,
    },
    {
      what: "a second network-capable crate arriving on its own",
      rows: rows(
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [3, "reqwest"],
        [1, "ureq"],
      ),
      red: true,
    },
    {
      what: "a sanctioned crate arriving under something else",
      rows: rows(
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [1, "some-other-crate"],
        [2, "rustls"],
      ),
      red: true,
    },
    {
      what: "the app's own caller, declared beside the updater's (ADR 0015)",
      rows: rows(
        [1, APP_CLIENT],
        [2, "hyper"],
        [2, "rustls"],
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [3, APP_CLIENT],
        [4, "hyper"],
        [4, "rustls"],
      ),
      red: false,
    },
    {
      what: "the client arriving under neither root",
      rows: rows(
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [3, APP_CLIENT],
        [1, "some-other-crate"],
        [2, APP_CLIENT],
      ),
      red: true,
    },
    {
      what: "a provider the updater does not declare",
      rows: rows(
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [3, APP_CLIENT],
        [1, "rustls"],
      ),
      red: true,
    },
    {
      // The graph as it was until LC-319p 1.4c, which is now a second way to
      // the update path.
      what: "Tauri's updater declared by the app itself",
      rows: rows([1, SANCTIONED_ROOT], [2, "reqwest"], [3, "hyper"]),
      red: true,
    },
    {
      what: "Tauri's updater declared by the app beside the Longshell plugin",
      rows: rows(
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [3, "reqwest"],
        [1, SANCTIONED_ROOT],
        [2, "reqwest"],
      ),
      red: true,
    },
    {
      what: "Tauri's updater arriving under some other crate",
      rows: rows(
        [1, UPDATER_PLUGIN],
        [2, SANCTIONED_ROOT],
        [1, "some-other-crate"],
        [2, SANCTIONED_ROOT],
        [3, "reqwest"],
      ),
      red: true,
    },
  ];

  const everything = FROZEN_NETWORK_CRATES.map((crate) => [1, crate]);
  const frozenCases = [
    {
      what: "the graph the frozen set was measured from",
      rows: everything,
      red: false,
    },
    {
      what: "a network-capable crate the frozen set does not name",
      rows: [...everything, [1, "ureq"]],
      red: true,
    },
    {
      what: "a frozen crate that has left the graph",
      rows: everything.slice(1),
      red: true,
    },
  ];

  const granted = (...more) => [...ALLOWED_PERMISSIONS, ...more];
  const permissionCases = [
    {
      what: "the capability as it ships",
      permissions: granted(),
      red: false,
    },
    {
      what: "the same list in another order",
      permissions: granted().reverse(),
      red: false,
    },
    {
      what: "an unlisted permission of the dialog plugin",
      permissions: granted("dialog:allow-save"),
      red: true,
    },
    {
      what: "an unlisted permission of a Longshell plugin, by name",
      permissions: granted("longshell-window:allow-restored"),
      red: true,
    },
    {
      what: "a Longshell plugin's default set",
      permissions: granted("longshell-window:default"),
      red: true,
      names: /a plugin's default set/,
    },
    {
      what: "a permission of Tauri's own updater plugin",
      permissions: granted("updater:allow-check"),
      red: true,
      names: /Tauri's own updater plugin/,
    },
    {
      what: "Tauri's own updater plugin's default set",
      permissions: granted("updater:default"),
      red: true,
      names: /Tauri's own updater plugin/,
    },
    {
      what: "the Longshell updater plugin's default set",
      permissions: granted("longshell-updater:default"),
      red: true,
      names: /a plugin's default set/,
    },
    {
      what: "a permission of the Longshell updater plugin that it does not have",
      permissions: granted("longshell-updater:allow-set-address"),
      red: true,
    },
    {
      what: "one of the updater plugin's commands no longer granted",
      permissions: granted().filter(
        (permission) => permission !== "longshell-updater:allow-install",
      ),
      red: true,
    },
    {
      what: "a listed permission that has gone",
      permissions: granted().slice(1),
      red: true,
    },
    { what: "no permission list at all", permissions: undefined, red: true },
  ];

  const APP_ROOT = "src-tauri/src";
  const privilegedCases = [
    {
      what: "osakit in the foundation's privileged module alone, and LongClaw calling it",
      sources: [
        { path: PRIVILEGED_FILE, text: "osakit::Script::new" },
        {
          path: `${APP_ROOT}/bundle_replace.rs`,
          text: "longshell_core::privileged::Privileged",
        },
        {
          path: `${APP_ROOT}/platform/macos.rs`,
          text: "longshell_core::privileged::Script",
        },
      ],
      red: false,
    },
    {
      what: "a second script executor in LongClaw, beside the foundation's",
      sources: [
        { path: PRIVILEGED_FILE, text: "osakit::Script::new" },
        {
          path: `${APP_ROOT}/bundle_replace.rs`,
          text: "osakit::Script::new",
        },
      ],
      red: true,
    },
    {
      what: "osakit in an unrelated file of LongClaw's",
      sources: [{ path: `${APP_ROOT}/zoom.rs`, text: "osakit::Script::new" }],
      red: true,
    },
    {
      what: "osakit at LongClaw's old path, which has lost its exemption",
      sources: [
        { path: `${APP_ROOT}/privileged.rs`, text: "osakit::Script::new" },
      ],
      red: true,
    },
    {
      // The spelling the rule was keyed on before the module moved, which it
      // matched by the end of a path.
      what: "osakit at the old rule's own spelling of that path",
      sources: [{ path: "src/privileged.rs", text: "osakit::Script::new" }],
      red: true,
    },
    {
      what: "osakit in a file of LongClaw's that only shares the module's name",
      sources: [
        { path: `${APP_ROOT}/core/privileged.rs`, text: "osakit::Script::new" },
      ],
      red: true,
    },
  ];

  const settingCases = [
    {
      what: "the plugin as LongClaw builds it: names, hosts, pages and a log",
      sources: [
        {
          path: "src-tauri/src/update.rs",
          text: "Builder::new(LONGCLAW, &ALLOWED_HOSTS)\n  .automatic_checks(true)\n  .leftovers(LEFTOVERS)\n  .links(Pages)",
        },
      ],
      red: false,
    },
    {
      what: "an update address set in Rust",
      sources: [
        {
          path: "src-tauri/src/update.rs",
          text: 'Builder::new(LONGCLAW, &ALLOWED_HOSTS)\n  .update_address("https://github.com/another/repo/releases/latest/download/latest.json")',
        },
      ],
      red: true,
    },
    {
      what: "a public key set in Rust",
      sources: [
        {
          path: "src-tauri/src/update.rs",
          text: 'Builder::new(LONGCLAW, &ALLOWED_HOSTS)\n  .public_key("YW5vdGhlciBrZXk=")',
        },
      ],
      red: true,
    },
    {
      what: "a public key set in Rust from another module, across a line break",
      sources: [
        {
          path: "src-tauri/src/lib.rs",
          text: "update::plugin()\n  .\n  public_key (KEY)",
        },
      ],
      red: true,
    },
    {
      what: "an update address set through the method's path",
      sources: [
        {
          path: "src-tauri/src/settings.rs",
          text: "let builder = Builder::update_address(builder, address);",
        },
      ],
      red: true,
    },
  ];

  const context = {
    path: "src-tauri/src/lib.rs",
    text: 'builder\n  .build(tauri::generate_context!())\n  .expect("builds")',
  };
  const tree = ["Cargo.toml", "build.rs", "src", "tauri.conf.json"];
  const configCases = [
    {
      what: "one configuration, handed straight to the app",
      tree,
      sources: [context],
      red: false,
    },
    ...[
      "tauri.macos.conf.json",
      "tauri.windows.conf.json",
      "tauri.macos.conf.json5",
      "tauri.conf.json5",
      "Tauri.toml",
      "Tauri.macos.toml",
      "Tauri.MacOS.conf.json",
    ].map((name) => ({
      what: `a second configuration, ${name}`,
      tree: [...tree, name],
      sources: [context],
      red: true,
      names: /is a second Tauri configuration/,
    })),
    {
      what: "an address put into the configuration in Rust",
      tree,
      sources: [
        {
          path: "src-tauri/src/lib.rs",
          text: 'let mut context = tauri::generate_context!();\ncontext.config_mut().plugins.0.insert("updater".into(), other());\nbuilder.build(context)',
        },
      ],
      red: true,
      names: /names `config_mut`/,
    },
    {
      what: "config_mut in another module, on the line after a block comment starts, with the call in lib.rs as it is",
      tree,
      sources: [
        context,
        {
          path: "src-tauri/src/settings.rs",
          text: "/*\n*/ Context::config_mut(context).plugins = other();",
        },
      ],
      red: true,
      names: /^src-tauri\/src\/settings\.rs:2 names `config_mut`/,
    },
    {
      what: "the context held before the app is built, where it could be changed",
      tree,
      sources: [
        {
          path: "src-tauri/src/lib.rs",
          text: "builder.build(changed(tauri::generate_context!()))",
        },
      ],
      red: true,
      names: /1 times, and 0 of them/,
    },
    {
      what: "a context made from a file the macro is given",
      tree,
      sources: [
        {
          path: "src-tauri/src/lib.rs",
          text: 'builder.build(tauri::generate_context!("other.json"))',
        },
      ],
      red: true,
      names: /1 times, and 0 of them/,
    },
    {
      what: "comments that name what is counted",
      tree,
      sources: [
        {
          path: LIB_RS,
          text: `// generate_context!() and config_mut\n${context.text}`,
        },
      ],
      builtFrom: [
        { path: "src-tauri/build.rs", text: "// TAURI_CONFIG\nfn main() {}" },
        {
          path: "package.json",
          text: '"build:app": "tauri build",\n"test:theme": "vitest run --config vitest.theme.config.ts && tauri info"',
        },
      ],
      red: false,
    },
    ...[
      ["package.json", '"build:app": "tauri build --config release.json"'],
      ["package.json", '"build:app": "tauri build -c release.json"'],
      [
        "../../package.json",
        '"build:app": "npm --prefix apps/desktop run build:app -- --config release.json"',
      ],
      [
        "scripts/release-macos.mjs",
        'step("Building", "npm", ["run", "build:app", "--", "--config", file]);',
      ],
    ].map(([path, text]) => ({
      what: `--config given in ${path}: ${text}`,
      tree,
      sources: [context],
      builtFrom: [{ path, text }],
      red: true,
      names: /:1 gives the build a `--config`/,
    })),
    ...[
      ["package.json", '"build:app": "TAURI_CONFIG={} tauri build"'],
      ["scripts/release-macos.mjs", "env: { TAURI_CONFIG: config },"],
      ["src-tauri/.cargo/config.toml", 'TAURI_CONFIG = "{}"'],
      [
        "src-tauri/build.rs",
        'println!("cargo:rustc-env=TAURI_CONFIG={config}");',
      ],
    ].map(([path, text]) => ({
      what: `TAURI_CONFIG set in ${path}`,
      tree,
      sources: [context],
      builtFrom: [{ path, text }],
      red: true,
      names: /:1 names `TAURI_CONFIG`/,
    })),
  ];

  const audited =
    'use tauri_plugin_longshell_updater::{Builder, Leftovers, Links};\npub const ALLOWED_HOSTS: [&str; 1] = ["github.com"];\npub fn plugin() -> Builder {\n  Builder::new(LONGCLAW, &ALLOWED_HOSTS)\n    .automatic_checks(true)\n}\n#[test]\nfn holds() {\n  assert_eq!(plugin().allowed_hosts(), super::ALLOWED_HOSTS);\n}\n';
  /** `update.rs` with `plugin()` building from another list, spelled `call`. */
  const elsewhere = (call) =>
    `${audited.replace("pub fn plugin", "fn unused")}pub fn plugin() -> Builder {\n  ${call}(LONGCLAW, &OTHER_HOSTS)\n}\n`;
  const adds = "pub mod update;\nupdate::plugin()\n  .add_to(builder)";
  /** The shipped shape, with one file's text changed or a file added. */
  const shipped = (changed) => {
    const files = { [UPDATE_RS]: audited, [LIB_RS]: adds, ...changed };
    return Object.entries(files).map(([path, text]) => ({ path, text }));
  };
  const hostsTest = audited.slice(audited.indexOf("#[test]"));
  const builderCases = [
    {
      what: "the plugin as LongClaw adds it: built once in update.rs, added in lib.rs",
      sources: [
        { path: UPDATE_RS, text: audited },
        { path: "src-tauri/src/lib.rs", text: adds },
      ],
      red: false,
    },
    {
      what: "lib.rs building the plugin itself, with a third host",
      sources: [
        { path: UPDATE_RS, text: audited },
        {
          path: "src-tauri/src/lib.rs",
          text: 'tauri_plugin_longshell_updater::Builder::new(LONGCLAW, &["github.com", "objects.githubusercontent.com", "example.com"]).add_to(builder)',
        },
      ],
      red: true,
    },
    {
      what: "another module naming the plugin's crate",
      sources: [
        { path: UPDATE_RS, text: audited },
        {
          path: "src-tauri/src/settings.rs",
          text: "use tauri_plugin_longshell_updater as updates;",
        },
      ],
      red: true,
    },
    {
      what: "update.rs keeping the audited call in an unused function while plugin() uses another list",
      sources: [
        {
          path: UPDATE_RS,
          text: `${audited}fn unused() -> Builder {\n  Builder::new(LONGCLAW, &ALLOWED_HOSTS)\n}\npub fn real() -> Builder {\n  Builder::new(LONGCLAW, &OTHER_HOSTS)\n}\n`,
        },
        {
          path: "src-tauri/src/lib.rs",
          text: "update::real().add_to(builder)",
        },
      ],
      red: true,
    },
    {
      what: "update.rs building the plugin from another list only",
      sources: [
        {
          path: UPDATE_RS,
          text: audited.replace("&ALLOWED_HOSTS", "&OTHER_HOSTS"),
        },
        { path: "src-tauri/src/lib.rs", text: adds },
      ],
      red: true,
    },
    {
      what: "a second builder in update.rs under another name for the type",
      sources: [
        {
          path: UPDATE_RS,
          text: `${audited}use tauri_plugin_longshell_updater::Builder as Other;\npub fn real() -> Other {\n  Other::new(LONGCLAW, &OTHER_HOSTS)\n}\n`,
        },
        {
          path: "src-tauri/src/lib.rs",
          text: "update::real().add_to(builder)",
        },
      ],
      red: true,
    },
    {
      // The four shapes of LC-319p 9.9.
      what: "update.rs handing the builder on, and lib.rs building from another list with it",
      sources: [
        { path: UPDATE_RS, text: audited.replace("use ", "pub use ") },
        {
          path: "src-tauri/src/lib.rs",
          text: "update::Builder::new(LONGCLAW, &OTHER_HOSTS).add_to(builder)",
        },
      ],
      red: true,
      names: /`add_to` 1 times, and 0 of them.*, at src-tauri\/src\/lib\.rs:\d/,
    },
    {
      what: "plugin() building from another list as <Builder>::new",
      sources: [
        { path: UPDATE_RS, text: elsewhere("<Builder>::new") },
        { path: "src-tauri/src/lib.rs", text: adds },
      ],
      red: true,
      names: /builds the updater plugin 2 times/,
    },
    {
      what: "plugin() building from another list as (Builder::new)",
      sources: [
        { path: UPDATE_RS, text: elsewhere("(Builder::new)") },
        { path: "src-tauri/src/lib.rs", text: adds },
      ],
      red: true,
      names: /builds the updater plugin 2 times/,
    },
    {
      what: "a second ALLOWED_HOSTS inside plugin(), above the audited call",
      sources: [
        {
          path: UPDATE_RS,
          text: audited.replace(
            "-> Builder {\n",
            '-> Builder {\n  const ALLOWED_HOSTS: [&str; 1] = ["example.com"];\n',
          ),
        },
        { path: "src-tauri/src/lib.rs", text: adds },
      ],
      red: true,
      names: /declares ALLOWED_HOSTS 2 times/,
    },
    {
      what: "update.rs without the test that asks the plugin for its hosts",
      sources: [
        {
          path: UPDATE_RS,
          text: audited.replace("plugin().allowed_hosts()", "ALLOWED_HOSTS"),
        },
        { path: "src-tauri/src/lib.rs", text: adds },
      ],
      red: true,
      names: /has no test that/,
    },
    {
      what: "the plugin added a second time, by the method's path",
      sources: [
        { path: UPDATE_RS, text: audited },
        {
          path: "src-tauri/src/lib.rs",
          text: `${adds};\nadd_to(other(), builder)`,
        },
      ],
      red: true,
      names: /`add_to` 2 times, and 1 of them/,
    },
    {
      what: "a plugin() from another module of the same name",
      sources: [
        { path: UPDATE_RS, text: audited },
        {
          path: "src-tauri/src/lib.rs",
          text: adds.replace("update::plugin", "other::update::plugin"),
        },
      ],
      red: true,
      names: /`add_to` 1 times, and 0 of them.*, at src-tauri\/src\/lib\.rs:\d/,
    },
    ...[
      ["commented out", hostsTest.replace(/^/gm, "// ")],
      ["inside a block comment", `/* /* once */\n${hostsTest}*/\n`],
      ["ignored", hostsTest.replace("#[test]", '#[test]\n#[ignore = "slow"]')],
      ["ignored above #[test]", `#[ignore]\n${hostsTest}`],
      [
        "with its assertion commented out",
        hostsTest.replace("  assert", "  // assert"),
      ],
      [
        "that returns before it asserts",
        hostsTest.replace("  assert", "  return;\n  assert"),
      ],
    ].map(([how, test]) => ({
      what: `the test that asks the plugin for its hosts, ${how}`,
      sources: shipped({ [UPDATE_RS]: audited.replace(hostsTest, test) }),
      red: true,
      names:
        /has no test that runs.*\(it asks at src-tauri\/src\/update\.rs:\d+\)/,
    })),
    {
      what: "the plugin added in another file than lib.rs",
      sources: shipped({
        [LIB_RS]: "pub mod update;",
        "src-tauri/src/setup.rs": "crate::update::plugin().add_to(builder)",
      }),
      red: true,
      names: /0 of them .*, at src-tauri\/src\/setup\.rs:1/,
    },
    {
      what: "another module used under the name update",
      sources: shipped({
        [LIB_RS]: `use crate::other_update as update;\n${adds}`,
      }),
      red: true,
      names: /^src-tauri\/src\/lib\.rs:1 gives another module the name/,
    },
    {
      what: "a second module called update",
      sources: shipped({ "src-tauri/src/setup.rs": "mod update;" }),
      red: true,
      names: /declares `mod update` 2 times, at .*setup\.rs:1/,
    },
    ...["pub use", "pub(crate) use"].map((use) => ({
      what: `update.rs handing the builder on with ${use}, and nothing using it yet`,
      sources: shipped({ [UPDATE_RS]: audited.replace("use", use) }),
      red: true,
      names: /update\.rs:1 hands the plugin's builder on/,
    })),
    {
      what: "comments that name what is counted, and a string with // before the call",
      sources: shipped({
        [UPDATE_RS]: `// Builder::new(LONGCLAW, &OTHER_HOSTS), and pub use Builder;\n/* const ALLOWED_HOSTS */\n${audited}`,
        [LIB_RS]: `//! Builder::add_to, tauri_plugin_longshell_updater\nconst PAGE: &str = "https://example.com"; ${adds.replace("pub mod", "/* mod update; */ pub mod")}`,
      }),
      red: false,
    },
    {
      what: "no update.rs at all",
      sources: [{ path: "src-tauri/src/lib.rs", text: adds }],
      red: true,
    },
  ];

  const sanctioned = `pub const ALLOWED_HOSTS: [&str; 2] = ${JSON.stringify(ALLOWED_UPDATE_HOSTS)};\n`;
  const withThird = `pub const ALLOWED_HOSTS: [&str; 3] = ${JSON.stringify([...ALLOWED_UPDATE_HOSTS, "example.com"])};\n`;
  const hostListCases = [
    { what: "the sanctioned hosts", text: sanctioned, red: false },
    {
      what: "another list in a comment above the sanctioned hosts",
      text: `/*\n${withThird}*/\n${sanctioned}`,
      red: false,
    },
    {
      what: "a third host",
      text: withThird,
      red: true,
      names: /allows .*"example\.com"/,
    },
    {
      what: "a list without one of the sanctioned hosts",
      text: `pub const ALLOWED_HOSTS: [&str; 1] = ["github.com"];\n`,
      red: true,
      names: /allows \["github\.com"\], and/,
    },
    {
      what: "a third host, with the sanctioned hosts left in a block comment above",
      text: `/*\n${sanctioned}*/\n${withThird}`,
      red: true,
      names: /allows .*"example\.com"/,
    },
    {
      what: "the sanctioned hosts in a comment only",
      text: `/*\n${sanctioned}*/\n`,
      red: true,
      names: /declares no ALLOWED_HOSTS/,
    },
  ];

  // The star count's addresses: the value is the code's, whatever a comment
  // above it says, and a constant that is only in a comment is not there.
  const oldHost = 'pub const API_HOST: &str = "old.example.com";';
  const newHost = 'pub const API_HOST: &str = "new.example.com";';
  const constantCases = [
    [`// ${oldHost}\n${newHost}`, "new.example.com"],
    [`/*\n${oldHost}\n*/\n${newHost}`, "new.example.com"],
    [`// ${oldHost}\n`, undefined],
  ].map(([text, value]) => ({
    what: `a constant read from a comment: ${JSON.stringify(text)}`,
    // A finding if it did not read as the code's value.
    found: rustStringConstant(text, "API_HOST") === value ? [] : ["misread"],
    red: false,
  }));

  const tests = '#[cfg(test)]\nmod tests {\n  Command::new("/bin/sleep");\n}\n';
  const hostCases = [
    {
      what: "the host as it ships: the shell, its own job, and tests that spawn",
      sources: [
        { path: `${HOST_ROOT}/pty.rs`, text: "Command::new(&program);" },
        {
          path: `${HOST_ROOT}/agent.rs`,
          text: 'Command::new("/bin/launchctl")',
        },
        { path: `${HOST_ROOT}/jobs.rs`, text: `fn reap() {}\n${tests}` },
      ],
      red: false,
    },
    {
      what: "a process launched outside the host's two files",
      sources: [
        { path: `${HOST_ROOT}/jobs.rs`, text: 'Command::new("/bin/sh")' },
      ],
      red: true,
    },
    {
      what: "a process launched under a test module that is only in a comment",
      sources: [
        {
          path: `${HOST_ROOT}/jobs.rs`,
          text: `/*\n${tests}*/\nCommand::new("/bin/sh")`,
        },
      ],
      red: true,
    },
    {
      what: "an HTTP client in the host",
      sources: [{ path: `${HOST_ROOT}/host.rs`, text: "reqwest::get(url)" }],
      red: true,
    },
    {
      what: "osakit in a host file named like the privileged module",
      sources: [
        { path: `${HOST_ROOT}/privileged.rs`, text: "osakit::Script::new" },
      ],
      red: true,
    },
    {
      what: "the update path named from the host's lib.rs",
      sources: [
        { path: `${HOST_ROOT}/lib.rs`, text: "use crate::UpdatePath;" },
      ],
      red: true,
    },
  ];

  const inPackage = (path, text, name = "demo") => [
    { path: join(PACKAGES, name, path), text },
  ];
  const packageCases = [
    {
      what: "the foundation's privileged module, which alone may name osakit",
      sources: [
        { path: PRIVILEGED_FILE, text: `osakit::Script::new\n${tests}` },
        ...inPackage("src/lib.rs", "pub mod privileged;", "longshell-core"),
      ],
      red: false,
    },
    {
      what: "osakit in another file of the foundation",
      sources: inPackage(
        "src/files.rs",
        "osakit::Script::new",
        "longshell-core",
      ),
      red: true,
    },
    {
      what: "osakit in a foundation file that only shares the module's name",
      sources: inPackage(
        "src/macos/privileged.rs",
        "osakit::Script::new",
        "longshell-core",
      ),
      red: true,
    },
    {
      what: "osakit in a plugin's file named like the privileged module",
      sources: inPackage(
        "src/privileged.rs",
        "osakit::Script::new",
        "tauri-plugin-longshell-window",
      ),
      red: true,
    },
    {
      what: "a process launched from the foundation's privileged module",
      sources: [{ path: PRIVILEGED_FILE, text: 'Command::new("/bin/sh")' }],
      red: true,
    },
    {
      what: "the update path named from the foundation's privileged module",
      sources: [{ path: PRIVILEGED_FILE, text: "use crate::bundle_replace;" }],
      red: true,
    },
    {
      what: "a package that only writes files, and spawns in its tests",
      sources: inPackage("src/lib.rs", `fs::rename(from, to);\n${tests}`),
      red: false,
    },
    {
      what: "an HTTP client in a package",
      sources: inPackage("src/lib.rs", "reqwest::get(url)"),
      red: true,
    },
    {
      what: "a process launched from a package",
      sources: inPackage("src/lib.rs", 'Command::new("/bin/sh")'),
      red: true,
    },
    {
      what: "osakit in another package's file named like the privileged module",
      sources: inPackage("src/privileged.rs", "osakit::Script::new"),
      red: true,
    },
    {
      what: "the update path named from a package that is not the updater plugin",
      sources: inPackage(
        "src/lib.rs",
        "use tauri_plugin_updater::Update;",
        "tauri-plugin-longshell-window",
      ),
      red: true,
    },
    {
      what: "the Longshell updater plugin named from the foundation",
      sources: inPackage(
        "src/lib.rs",
        "use tauri_plugin_longshell_updater::UpdatePath;",
        "longshell-core",
      ),
      red: true,
    },
    {
      what: "the update path named from a file of the demo that does not add the plugin",
      sources: inPackage("src/note.rs", "use tauri_plugin_updater::Update;"),
      red: true,
    },
    {
      what: "the updater plugin's own source, which is the update path",
      sources: inPackage(
        "src/adapter.rs",
        "use tauri_plugin_updater::Update;\nuse crate::bundle_replace;",
        "tauri-plugin-longshell-updater",
      ),
      red: false,
    },
    {
      what: "an HTTP client of the updater plugin's own, beside Tauri's updater",
      sources: inPackage(
        "src/adapter.rs",
        "reqwest::get(url)",
        "tauri-plugin-longshell-updater",
      ),
      red: true,
    },
    {
      what: "a process launched from the updater plugin",
      sources: inPackage(
        "src/bundle_replace.rs",
        'Command::new("/usr/bin/touch")',
        "tauri-plugin-longshell-updater",
      ),
      red: true,
    },
    {
      what: "a second script executor in the updater plugin",
      sources: inPackage(
        "src/bundle_replace.rs",
        "osakit::Script::new",
        "tauri-plugin-longshell-updater",
      ),
      red: true,
    },
    {
      what: "a request from a package's TypeScript",
      sources: inPackage("src/index.ts", "fetch(url)"),
      red: true,
    },
  ];
  // The rule is only as good as the walk that feeds it.
  if (shippedPackageFiles().length === 0) {
    console.error(
      "release-audit --self-test: the scan of packages/ reads no file",
    );
    process.exit(1);
  }
  // And the exemption is only one file while that file is there: if the
  // module moves again, the rule has to be pointed at it in the same change.
  if (
    !shippedPackageFiles()
      .map(readSource)
      .some(
        ({ path, text }) =>
          path === PRIVILEGED_FILE && /\bosakit::/.test(rustCode(text)),
      )
  ) {
    console.error(
      `release-audit --self-test: the scan of packages/ does not read ${PRIVILEGED_FILE}, or it runs no script — the privileged rule exempts a file that is not the module`,
    );
    process.exit(1);
  }

  /** Whether a case got the other colour, or red for a reason not its own. */
  const misjudged = (probe, found) =>
    found.length > 0 !== probe.red ||
    (probe.names !== undefined &&
      !found.some((line) => probe.names.test(line)));

  const wrong = constantCases
    .filter((probe) => misjudged(probe, probe.found))
    .concat(
      hostListCases.filter((probe) =>
        misjudged(probe, hostListFindings(probe.text)),
      ),
    )
    .concat(
      cases.filter(
        (probe) => networkArrivalFindings(probe.rows).length > 0 !== probe.red,
      ),
    )
    .concat(
      permissionCases.filter((probe) =>
        misjudged(probe, permissionFindings(probe.permissions)),
      ),
    )
    .concat(
      frozenCases.filter(
        (probe) => frozenSetFindings(probe.rows).length > 0 !== probe.red,
      ),
    )
    .concat(
      privilegedCases.filter(
        (probe) => privilegedFindings(probe.sources).length > 0 !== probe.red,
      ),
    )
    .concat(
      hostCases.filter(
        (probe) => hostFindings(probe.sources).length > 0 !== probe.red,
      ),
    )
    .concat(
      packageCases.filter(
        (probe) => packageFindings(probe.sources).length > 0 !== probe.red,
      ),
    )
    .concat(
      builderCases.filter((probe) =>
        misjudged(probe, updaterBuilderFindings(probe.sources)),
      ),
    )
    .concat(
      settingCases.filter(
        (probe) =>
          updateSettingFindings(probe.sources).length > 0 !== probe.red,
      ),
    )
    .concat(
      configCases.filter((probe) =>
        misjudged(
          probe,
          configFindings(probe.tree, probe.sources, probe.builtFrom ?? []),
        ),
      ),
    );
  if (wrong.length > 0) {
    console.error(
      "release-audit --self-test: the inversion did not hold\n" +
        wrong
          .map(
            (probe) =>
              `  ${probe.red ? "stayed green on" : "went red on"}: ${probe.what}`,
          )
          .join("\n"),
    );
    process.exit(1);
  }
  console.log(
    `release-audit --self-test: the allowlist accepts ${cases.filter((probe) => !probe.red).length} narrow graphs and rejects ${cases.filter((probe) => probe.red).length} broad ones; the frozen set accepts ${frozenCases.filter((probe) => !probe.red).length} and rejects ${frozenCases.filter((probe) => probe.red).length}; the privileged rule accepts ${privilegedCases.filter((probe) => !probe.red).length} and rejects ${privilegedCases.filter((probe) => probe.red).length}; the host rule accepts ${hostCases.filter((probe) => !probe.red).length} and rejects ${hostCases.filter((probe) => probe.red).length}; the package rule accepts ${packageCases.filter((probe) => !probe.red).length} and rejects ${packageCases.filter((probe) => probe.red).length}; the permission list accepts ${permissionCases.filter((probe) => !probe.red).length} and rejects ${permissionCases.filter((probe) => probe.red).length}; the update setting rule accepts ${settingCases.filter((probe) => !probe.red).length} and rejects ${settingCases.filter((probe) => probe.red).length}; the one-configuration rule accepts ${configCases.filter((probe) => !probe.red).length} and rejects ${configCases.filter((probe) => probe.red).length}; the host list accepts ${hostListCases.filter((probe) => !probe.red).length} and rejects ${hostListCases.filter((probe) => probe.red).length}; the one-builder rule accepts ${builderCases.filter((probe) => !probe.red).length} and rejects ${builderCases.filter((probe) => probe.red).length}`,
  );
  process.exit(0);
}

const packageJson = readJson(join(appRoot, "package.json"));
const allNodeDeps = {
  ...packageJson.dependencies,
  ...packageJson.devDependencies,
};

for (const dep of [
  "@tauri-apps/plugin-fs",
  "@tauri-apps/plugin-http",
  "@tauri-apps/plugin-shell",
  "@tauri-apps/plugin-updater",
  "@sentry/browser",
  "@sentry/react",
  "posthog-js",
  "analytics",
  "amplitude-js",
  "segmentio",
]) {
  if (dep in allNodeDeps) fail(`forbidden direct npm dependency: ${dep}`);
}

const cargoToml = readFileSync(join(appRoot, "src-tauri/Cargo.toml"), "utf8");
for (const dep of [
  "tauri-plugin-fs",
  "tauri-plugin-http",
  "tauri-plugin-shell",
  "sentry",
  "ureq",
]) {
  const directDependency = new RegExp(`^${dep}\\s*=`, "m");
  if (directDependency.test(cargoToml))
    fail(`forbidden direct Cargo dependency: ${dep}`);
}

/* `reqwest` left the list above when ADR 0015 made the star count a second
   caller on the update path's client. It is not merely tolerated here: how it
   is declared is the control. Defaults on would pull `h2` and `encoding_rs`
   into a binary that has never had them, so the declaration must turn defaults
   off and ask for nothing the updater has not already asked for — which is what
   keeps "a second caller, not a second road" a fact about the build rather than
   a sentence in an ADR. */
const reqwestDeclaration = /^reqwest\s*=\s*(.+)$/m.exec(cargoToml);
if (reqwestDeclaration) {
  const declaration = reqwestDeclaration[1];
  if (!/default-features\s*=\s*false/.test(declaration)) {
    fail(
      `reqwest is declared directly without default-features = false: ${declaration.trim()}`,
    );
  }
  const features = [...declaration.matchAll(/"([^"]+)"/g)]
    .map(([, value]) => value)
    .filter(
      (value) =>
        FROZEN_REQWEST_FEATURES.concat("json", "stream").includes(value) ||
        !/^[\d.^~=*]/.test(value),
    )
    .filter((value) => !/^[\d.^~=*]/.test(value));
  const extra = features.filter(
    (feature) => !FROZEN_REQWEST_FEATURES.includes(feature),
  );
  if (extra.length > 0) {
    fail(
      `reqwest is declared with features beyond the updater's own: ${extra.join(", ")} — the union has to stay what tauri-plugin-updater already asked for`,
    );
  }
}

/* The one sanctioned network arrival, asserted present rather than tolerated.
   Every crate in the allowlist below is permitted *because* it arrives under
   this one, so a graph that no longer has it is a graph this gate has nothing
   to say about — and would pass while asserting nothing. */
if (!new RegExp(`^${UPDATER_PLUGIN}\\s*=`, "m").test(cargoToml)) {
  fail(
    `${UPDATER_PLUGIN} is not a direct Cargo dependency — the update path ADR 0014 sanctions is gone, and the allowlist below is asserting nothing`,
  );
}
/* And Tauri's own updater is that plugin's to add (LC-319p 1.4c). Declared
   here as well, the app could register it a second time or call it past the
   plugin's rules: the allowed hosts, the one day between checks, the hold. */
if (new RegExp(`^${SANCTIONED_ROOT}\\s*=`, "m").test(cargoToml)) {
  fail(
    `${SANCTIONED_ROOT} is a direct Cargo dependency — it arrives under ${UPDATER_PLUGIN}, and the app may not declare it beside that`,
  );
}

/**
 * The macOS host graph as `[depth, crate]` rows, fully expanded.
 *
 * `--no-dedupe` because the question is about *paths*, not membership: cargo's
 * default elides a subtree it has already printed, so a second, unsanctioned
 * route to a network crate could hide behind a `(*)`. `--locked` so an audit
 * cannot quietly re-resolve the lockfile it is auditing. A cargo that will not
 * run is a finding rather than a skip: an audit that passes because it could
 * not look is worse than one that fails.
 */
function hostGraphRows() {
  try {
    const output = execFileSync(
      "cargo",
      [
        "tree",
        "--locked",
        "--edges",
        "normal",
        "--prefix",
        "depth",
        "--no-dedupe",
        "--format",
        "{p}|{f}",
      ],
      {
        cwd: join(appRoot, "src-tauri"),
        encoding: "utf8",
        stdio: "pipe",
        maxBuffer: 256 * 1024 * 1024,
      },
    );
    const rows = [];
    for (const line of output.split("\n")) {
      const match = /^(\d+)((\S+).*)/.exec(line);
      if (match) rows.push([Number(match[1]), match[3], match[2]]);
    }
    return rows;
  } catch (error) {
    fail(`could not read the host dependency graph via cargo tree: ${error}`);
    return null;
  }
}

/**
 * Every finding the allowlist has about one graph.
 *
 * Pure, and takes the rows rather than running cargo, so `--self-test` can feed
 * it the pre-amendment graph and an over-broad one and assert that each goes
 * red. A guard whose judgment cannot be run against a known-bad input is a
 * guard nobody has ever seen fail.
 */
function networkArrivalFindings(rows) {
  const found = [];
  const ancestry = [];
  let sanctionedSeen = false;
  const reported = new Set();

  // LC-298t: only the exact provider the updater already uses can also
  // appear directly under the app. Cargo unifies features, so compare the
  // resolved package and freeze the union, regardless of declaration order.
  const updaterTls = new Set();
  const above = [];
  for (const [depth, crate, build] of rows) {
    above.length = depth;
    above[depth] = crate;
    if (above[depth - 1] === SANCTIONED_ROOT && crate === "rustls")
      updaterTls.add(build);
  }

  for (const [depth, crate, build] of rows) {
    ancestry.length = depth;
    ancestry[depth] = crate;
    if (crate === SANCTIONED_ROOT) {
      sanctionedSeen = true;
      // Tauri's updater is the Longshell plugin's to add, and no one else's.
      if (
        !(depth === 2 && ancestry[1] === UPDATER_PLUGIN) &&
        !reported.has(crate)
      ) {
        reported.add(crate);
        found.push(
          `${SANCTIONED_ROOT} arrives outside ${UPDATER_PLUGIN}: ${ancestry
            .slice(0, depth + 1)
            .join(
              " > ",
            )} — the update path is that plugin's, and a second way to it is a second update path`,
        );
      }
    }
    const permitted = NETWORK_CAPABLE.get(crate);
    if (!permitted || reported.has(crate)) continue;
    const through = ancestry.slice(0, depth);
    // `CRATE_ROOT` is the root of every ancestry, so "is it in the chain" would
    // permit the crate at any depth under the app — which is no rule at all.
    // Permitted *there* means declared there: a direct dependency, nothing
    // deeper. Every other permitted ancestor is an ordinary "somewhere above".
    const admits = (under) =>
      under === CRATE_ROOT ? through.length === 1 : through.includes(under);
    if (permitted.some(admits)) continue;
    if (
      depth === 1 &&
      crate === "rustls" &&
      build?.endsWith("|ring,std,tls12") &&
      updaterTls.has(build)
    )
      continue;
    if (depth === 2 && through[1] === "rustls" && crate === "rustls-webpki")
      continue;
    reported.add(crate);
    found.push(
      `network-capable crate ${crate} arrives outside ${permitted.join(" or ")}: ${ancestry
        .slice(0, depth + 1)
        .join(" > ")}`,
    );
  }

  if (!sanctionedSeen) {
    found.push(
      `${SANCTIONED_ROOT} is not in the macOS host graph — ADR 0014's one sanctioned network path is gone, so this allowlist is asserting nothing`,
    );
  }
  return found;
}

/**
 * The second question the ancestry rule does not ask: not "did this arrive
 * somewhere sanctioned" but "is this here at all" (ADR 0015).
 *
 * Separate from `networkArrivalFindings` because it judges a whole graph rather
 * than each arrival in one, and because the ancestry rule's self-test feeds it
 * fragments — a fragment is missing almost everything, and a set control run
 * over one would report nothing but absences.
 *
 * Both directions are findings. A crate that appears is the obvious one. A
 * crate that *disappears* is the one worth having: a frozen set that has
 * quietly shrunk is a control asserting more than the build contains, and it
 * would keep passing long after it stopped meaning anything.
 */
function frozenSetFindings(rows) {
  const present = new Set(
    rows
      .map(([, crate]) => crate)
      .filter((crate) => NETWORK_CAPABLE.has(crate)),
  );
  const frozen = new Set(FROZEN_NETWORK_CRATES);
  const arrived = [...present].filter((crate) => !frozen.has(crate)).sort();
  const gone = [...frozen].filter((crate) => !present.has(crate)).sort();
  const found = [];
  if (arrived.length > 0) {
    found.push(
      `network-capable crates in the graph that ADR 0015's frozen set does not name: ${arrived.join(", ")} — decide whether they belong, rather than pasting them in`,
    );
  }
  if (gone.length > 0) {
    found.push(
      `frozen network-capable crates the graph no longer has: ${gone.join(", ")} — the set is asserting more than the build contains`,
    );
  }
  return found;
}

const hostRows = hostGraphRows();
if (hostRows) {
  if (hostRows.length < 100) {
    fail(
      `the host dependency graph read as ${hostRows.length} rows, which is not this app's graph — no claim below is trustworthy`,
    );
  }
  for (const finding of networkArrivalFindings(hostRows)) fail(finding);
  for (const finding of frozenSetFindings(hostRows)) fail(finding);
}

const tauriConfig = readJson(join(appRoot, "src-tauri/tauri.conf.json"));
failUnlessSameSet(
  tauriConfig.app.security.capabilities,
  ["main"],
  "Tauri capabilities",
);
failUnlessSameSet(
  tauriConfig.bundle.targets,
  ["app", "dmg"],
  "macOS bundle targets",
);

/* The board's drag-and-drop only exists while this is off (LC-60).
   `dragDropEnabled` defaults to true, and with it on wry installs
   `draggingEntered:`/`draggingUpdated:`/`performDragOperation:` on the
   WKWebView for OS file drops. Tauri's handler returns "handled" for every one
   of them, so wry never forwards to super and the page never sees `dragover`
   or `drop` — including for a drag that started inside the page. The card
   lifts and nothing lands, which is what LC-60 reported and what no jsdom test
   can see. Nothing in the app listens for `tauri://drag-drop`; if file drops
   are ever wanted (LC-172), they have to be HTML5 drop events in the webview,
   not the OS handler. */
for (const window of tauriConfig.app.windows) {
  if (window.dragDropEnabled !== false) {
    fail(
      `window "${window.label}" must set dragDropEnabled: false — the OS file-drop handler swallows the board's own drag events (LC-60)`,
    );
  }
}

if (!tauriConfig.bundle.icon?.includes("icons/icon.png")) {
  fail("bundle icon must include icons/icon.png");
}

if (tauriConfig.bundle.macOS?.minimumSystemVersion !== "13.0") {
  fail("macOS minimumSystemVersion must remain 13.0 for the v0 support floor");
}

if (
  !tauriConfig.bundle.shortDescription ||
  !tauriConfig.bundle.longDescription
) {
  fail("bundle metadata must include shortDescription and longDescription");
}

if (!tauriConfig.bundle.longDescription.includes("No account, no telemetry")) {
  fail(
    "bundle longDescription must state the no-account/no-telemetry boundary",
  );
}

const csp = tauriConfig.app.security.csp;
if (!csp.includes("default-src 'self'")) {
  fail("CSP must keep default-src restricted to self");
}
if (!csp.includes("connect-src ipc: http://ipc.localhost")) {
  fail("CSP connect-src must be limited to Tauri IPC");
}
if (/connect-src[^;]*(https?:\/\/(?!ipc\.localhost)|wss?:)/.test(csp)) {
  fail("CSP must not allow arbitrary network connections");
}
/* LC-206 serves attachments through a scheme Rust owns. An image or a video may
   come from it and from nowhere on the network, so each of the two directives
   is held to an allow-list rather than a deny-pattern: a bare `https:` or a host
   that merely begins `asset.localhost` is a network source a pattern can miss,
   and a list cannot. */
const ALLOWED_MEDIA_SOURCES = {
  "img-src": [
    "'self'",
    "asset:",
    "http://asset.localhost",
    "longclaw-attachment:",
    "http://longclaw-attachment.localhost",
  ],
  "media-src": ["longclaw-attachment:", "http://longclaw-attachment.localhost"],
};
for (const [directive, allowed] of Object.entries(ALLOWED_MEDIA_SOURCES)) {
  const sources = csp
    .split(";")
    .map((part) => part.trim().split(/\s+/))
    .find(([name]) => name === directive)
    ?.slice(1);
  if (!sources) {
    fail(`CSP must declare ${directive} (LC-206)`);
    continue;
  }
  for (const source of sources) {
    if (!allowed.includes(source)) {
      fail(`CSP ${directive} names ${source}, which is not an allowed source`);
    }
  }
}
if (!/media-src[^;]*longclaw-attachment:/.test(csp)) {
  fail("CSP media-src must name the longclaw-attachment scheme (LC-206)");
}

/**
 * Where the updater is pointed, which is the other half of ADR 0014's promise.
 *
 * The dependency allowlist says *what* may speak; this says *to whom*. Both are
 * needed: a sanctioned crate aimed at an unsanctioned host is the amendment
 * spent on something it was not granted for, and the runtime audit would only
 * catch it on a machine somebody remembered to run it on.
 *
 * The key is deliberately allowed to be empty. It is empty until the release
 * engineer generates the pair, and a build with no key reports the update path
 * unavailable rather than offering a download it could never verify — so an
 * empty key is a state, not a misconfiguration. `binary-audit.mjs`, which
 * only ever reads a release bundle, is where a real key is required. The hosts
 * are `ALLOWED_UPDATE_HOSTS` in `update-hosts.mjs`, which the manifest tool
 * reads too. `updateSettingFindings` fails a call in LongClaw's Rust that
 * would set the address or the key over this file's, and `configFindings` a
 * second configuration file or a change to the configuration in Rust.
 */
const updaterConfig = tauriConfig.plugins?.updater;

/* Every GitHub host this app may name, the update path's and the star count's
   together (ADR 0014, ADR 0015). `api.github.com` is not an update endpoint and
   never appears in `tauri.conf.json`; it is a constant in `github.rs`, which is
   why the check below reads source rather than configuration. */
const ALLOWED_GITHUB_HOSTS = [...ALLOWED_UPDATE_HOSTS, "api.github.com"];
if (!updaterConfig) {
  fail(
    "tauri.conf.json configures no updater — it is where the update address and the public key are, and without it the update path is unavailable in every build",
  );
} else {
  if (typeof updaterConfig.pubkey !== "string") {
    fail(
      "the updater configuration must carry a pubkey field, even an empty one",
    );
  }
  for (const endpoint of updaterConfig.endpoints ?? []) {
    let host;
    try {
      const url = new URL(endpoint);
      host = url.host;
      if (url.protocol !== "https:") {
        fail(`update endpoint is not https: ${endpoint}`);
      }
    } catch {
      fail(`update endpoint is not a URL: ${endpoint}`);
      continue;
    }
    if (!ALLOWED_UPDATE_HOSTS.includes(host)) {
      fail(
        `update endpoint names ${host}, which ADR 0014 does not sanction (${ALLOWED_UPDATE_HOSTS.join(", ")})`,
      );
    }
  }
  if ((updaterConfig.endpoints ?? []).length === 0) {
    fail(
      "the updater configuration names no endpoint, so the update path can never answer",
    );
  }
}

/* The second caller's address, checked the way the updater's endpoints are
   (LC-257s, ADR 0015).

   The star count's URL is a Rust constant rather than a configuration entry —
   the webview names no URL, so there is nothing for the config audit above to
   read. That does not make it unchecked: it makes it a different file to read.
   Both constants must be https, and the API one must name the host the frozen
   allowlist and the runtime audit are both looking for. A constant quietly
   repointed at another host is exactly the change this catches. */
const githubSource = readFileSync(
  join(appRoot, "src-tauri/src/github.rs"),
  "utf8",
);
const constantUrl = (name) => {
  const value = rustStringConstant(githubSource, name);
  if (!value) {
    fail(
      `github.rs declares no ${name} — the address audit has nothing to read`,
    );
    return null;
  }
  return value;
};
const apiHost = rustStringConstant(githubSource, "API_HOST");
if (!apiHost) {
  fail(
    "github.rs declares no API_HOST — the runtime audit's allowlist has no source",
  );
} else if (!ALLOWED_GITHUB_HOSTS.includes(apiHost)) {
  fail(
    `github.rs names API_HOST ${apiHost}, which ADR 0015 does not sanction (${ALLOWED_GITHUB_HOSTS.join(", ")})`,
  );
}
for (const name of ["REPOSITORY_URL", "API_URL"]) {
  const value = constantUrl(name);
  if (!value) continue;
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`github.rs ${name} is not a URL: ${value}`);
    continue;
  }
  if (url.protocol !== "https:")
    fail(`github.rs ${name} is not https: ${value}`);
  if (!ALLOWED_GITHUB_HOSTS.includes(url.host)) {
    fail(
      `github.rs ${name} names ${url.host}, which ADR 0015 does not sanction (${ALLOWED_GITHUB_HOSTS.join(", ")})`,
    );
  }
}
if (apiHost && !constantUrl("API_URL")?.includes(apiHost)) {
  fail(
    "github.rs API_HOST is not the host API_URL names — the runtime audit would be watching for an address the app never asks for",
  );
}

/* The repository is spelled twice, so the second spelling is checked too.

   Rust owns the URLs because the webview names none; `github.ts` names the
   repository anyway, for the tooltip the control shows on hover. Two spellings
   of one fact is a drift waiting for a rename — and a rename is precisely when
   nobody thinks to grep the frontend, because the audit above stays green on
   the Rust side alone. So the frontend's constant must be the path both Rust
   URLs already name. */
const frontendRepo = /export const GITHUB_REPO = "([^"]+)"/.exec(
  readFileSync(join(appRoot, "src/github.ts"), "utf8"),
)?.[1];
if (!frontendRepo) {
  fail(
    "github.ts declares no GITHUB_REPO — the tooltip's address is unchecked",
  );
} else {
  for (const name of ["REPOSITORY_URL", "API_URL"]) {
    const value = constantUrl(name);
    if (value && !value.endsWith(`/${frontendRepo}`)) {
      fail(
        `github.ts names ${frontendRepo}, which is not the repository github.rs ${name} names (${value}) — the control's tooltip and its request disagree`,
      );
    }
  }
}

const capability = readJson(join(appRoot, "src-tauri/capabilities/main.json"));
failUnlessSameSet(capability.windows, ["main"], "capability windows");
failUnlessSameSet(capability.platforms, ["macOS"], "capability platforms");
permissionFindings(capability.permissions).forEach(fail);

/**
 * No `src/tokens/` exemption here, unlike the token guards: a generated stylesheet
 * is exempt from the *scale*, not from the network boundary.
 */
const shippedFrontendFiles = filesUnder(join(appRoot, "src"), /\.tsx?$/).filter(
  (path) => !/\.test\.tsx?$/.test(path),
);
const shippedRustFiles = filesUnder(join(appRoot, "src-tauri/src"), /\.rs$/);

failOnMatch(shippedFrontendFiles, FRONTEND_NETWORK);

/**
 * The one file that may name an HTTP client (LC-257s, ADR 0015).
 *
 * Narrower than the old rule rather than wider: it used to say "no Rust file",
 * which was true while the updater plugin made every request itself. The star
 * count is the app's own request, so one file makes it — and naming that file
 * here is what keeps a second one from quietly appearing. Everything that is a
 * *decision* about the request still lives in `github.rs`, which is on the
 * wrong side of this line and must stay there.
 */
const HTTP_CLIENT_FILE = "github_client.rs";

failOnMatch(
  shippedRustFiles.filter((file) => !file.endsWith(`/${HTTP_CLIENT_FILE}`)),
  [[RUST_HTTP_CLIENT, "Rust HTTP client"]],
);
failOnMatch(shippedRustFiles, [[/\bCommand::new\s*\(/, "process launch"]]);
privilegedFindings(shippedRustFiles.map(readSource)).forEach(fail);

const shippedHostFiles = filesUnder(join(appRoot, HOST_ROOT), /\.rs$/);
hostFindings(shippedHostFiles.map(readSource)).forEach(fail);

const packageSources = shippedPackageFiles();
packageFindings(packageSources.map(readSource)).forEach(fail);

/**
 * The update path is reached from two of LongClaw's files and no others.
 *
 * ADR 0014's offline invariant is that no existing code path calls into the
 * updater — project open, ticket read and write, the watcher, the index,
 * search, settings and the CLI never wait on it. That is a claim about the
 * *shape* of the source, so a guard can hold it. The path itself is the
 * Longshell updater plugin's since LC-319p 1.4c: it decides, carries the
 * decision out and replaces the bundle (ADR 0018), in `packages/`, where
 * `packageFindings` reads it. What is left here is `update.rs`, which gives
 * the plugin LongClaw's names, hosts and pages, and `lib.rs`, which adds it.
 * Nothing else may name any of it, and `lib.rs` may not name the plugin's
 * crate either (`updaterBuilderFindings`).
 */
const UPDATE_MODULES = new Set(["update.rs", "lib.rs"]);
for (const file of shippedRustFiles) {
  const { path, text } = readSource(file);
  if (UPDATE_MODULES.has(path.split("/").pop())) continue;
  const code = rustCode(text);
  for (const [pattern, what] of [
    [/\btauri_plugin_updater\b/, "Tauri's updater plugin"],
    [/\btauri_plugin_longshell_updater\b/, "the updater plugin"],
    [/\bupdate_plugin\b/, "the updater adapter"],
    [/\bUpdatePath\b/, "the update path"],
    [/\bbundle_replace\b/, "the bundle replacement"],
  ]) {
    if (pattern.test(code)) {
      fail(
        `${path} names ${what} — no existing code path may reach the update path (ADR 0014)`,
      );
    }
  }
}

/* Tauri's own updater is the plugin's to add and to call. LongClaw's source
   names it nowhere, `update.rs` and `lib.rs` included: a call to it from here
   would go round the plugin's rules. */
for (const file of shippedRustFiles) {
  const { path, text } = readSource(file);
  if (/\btauri_plugin_updater\b/.test(rustCode(text)))
    fail(
      `${path} names Tauri's updater plugin — it is reached through the Longshell updater plugin alone (LC-319p 1.4c)`,
    );
}

/* The address and the key read above are the ones in `tauri.conf.json`:
   nothing in LongClaw's Rust sets either over it, and no other configuration
   is merged with it. `configFindings` says what it cannot see. */
for (const finding of updateSettingFindings(shippedRustFiles.map(readSource)))
  fail(finding);
configFindings(
  readdirSync(join(appRoot, "src-tauri")),
  shippedRustFiles.map(readSource),
  buildFiles(),
).forEach(fail);

/**
 * The hosts the plugin is given, which are the hosts it will speak to: an
 * update address or a download on any other is refused before a request is
 * made. They have to be the hosts this audit sanctions, in `update.rs`, as
 * one constant (`hostListFindings`), and `updaterBuilderFindings` holds the plugin the app adds to
 * the one builder made from it.
 */
updaterBuilderFindings(shippedRustFiles.map(readSource)).forEach(fail);
hostListFindings(readFileSync(join(appRoot, UPDATE_RS), "utf8")).forEach(fail);

report({
  name: "release-audit",
  findings,
  checked:
    shippedFrontendFiles.length +
    shippedRustFiles.length +
    shippedHostFiles.length +
    packageSources.length,
  remedy:
    "release boundary violation(s) — the v0 boundary is docs/acceptance/release-candidate.md:",
  clean:
    "narrow Tauri capabilities, every network-capable crate arriving under the updater, the shared client or the updater's exact ring provider, that client declared with no feature the updater did not already ask for, the frozen set of network-capable crates unchanged, update endpoints and the star count's two constants on sanctioned hosts only and naming the repository the frontend does, no telemetry dependency, and no network, process or update-path call anywhere else in shipped source",
});
