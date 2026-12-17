#!/usr/bin/env node
/**
 * `npm run build:app:terminals` — a release bundle with the `terminals` flag
 * on, for `audit:network -- --terminals` (LC-291a 7.2). Not a release: release
 * builds compile terminals out, and this one exists only so the runtime audit
 * can watch a terminal host that the bundle it ships beside actually starts.
 *
 * It builds into a target folder of its own, `src-tauri/target/terminals`, so
 * the release bundle `build:app` leaves in `target/release` — the one
 * `audit:network` and `probe:update` audit by default — is never replaced by
 * one that has terminals in it. The app looks for its host beside itself
 * (`launchd.rs`), and Tauri does not bundle it, so the host is copied into
 * `Contents/MacOS` and the bundle signed again, ad hoc, as `build:app` signs.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tauriRoot = join(appRoot, "src-tauri");
const target = join(tauriRoot, "target", "terminals");
const env = {
  ...process.env,
  CARGO_TARGET_DIR: target,
  LONGCLAW_TERMINALS: "1",
};

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, {
    cwd: appRoot,
    env,
    stdio: "inherit",
    ...options,
  });
  if (result.status !== 0) {
    console.error(`build:app:terminals: ${command} ${args.join(" ")} failed`);
    process.exit(result.status ?? 1);
  }
};

run("cargo", [
  "build",
  "--release",
  "--manifest-path",
  join(tauriRoot, "Cargo.toml"),
  "-p",
  "longclaw-terminal-host",
  "--bin",
  "longclaw-terminal-host",
]);
run("npx", ["tauri", "build", "--features", "terminals", "--bundles", "app"]);

const app = join(target, "release/bundle/macos/LongClaw.app");
if (!existsSync(app)) {
  console.error(`build:app:terminals: Tauri left no bundle at ${app}`);
  process.exit(1);
}
copyFileSync(
  join(target, "release/longclaw-terminal-host"),
  join(app, "Contents/MacOS/longclaw-terminal-host"),
);
run("codesign", ["--force", "--deep", "--sign", "-", app]);
run("codesign", ["--verify", "--deep", "--strict", app]);
console.log(
  `build:app:terminals: ${app}\n  with its terminal host beside the app. Audit it with` +
    ` npm --prefix apps/desktop run audit:network -- --terminals --phase=offline`,
);
