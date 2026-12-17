/**
 * `npm run probe:terminal` — the terminal host against real processes over
 * real time (LC-291a, spec § Testing Decisions). The cases live in
 * `src-tauri/terminal-host/tests/terminal_probe.rs`; this picks the builds
 * they run against. Quote each run in the PR. The launchd case loads a job in
 * your own `gui` domain, under a label of its own, and boots it out after.
 *
 *   --old <path>   the host build handing over (default: this checkout's)
 *   --new <path>   the host build receiving (default: this checkout's)
 *   --self-test    the old host closes each PTY before sending it, the
 *                  close case's host closes a shell alone and misses its
 *                  background job, and the restart case runs against a host
 *                  that closes a terminal's PTY when the app's connection
 *                  goes and then one whose snapshot drops the scrollback,
 *                  and the agent-resume case runs against a host that
 *                  resumes beside a shell still running; passes only if the
 *                  probe sees each shell lost, the job left behind, the
 *                  scrollback missing from the screen and the resume made
 *                  while the original shell ran.
 *                  Needs debug builds, since release builds ignore the
 *                  sabotage.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tauriRoot = join(
  resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  "src-tauri",
);
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

const env = { ...process.env };
for (const [flag, variable] of [
  ["--old", "LONGCLAW_PROBE_OLD_HOST"],
  ["--new", "LONGCLAW_PROBE_NEW_HOST"],
]) {
  const path = option(flag);
  if (path === undefined) continue;
  if (!existsSync(path)) {
    console.error(`probe:terminal: no host build at ${path}.`);
    process.exit(1);
  }
  env[variable] = resolve(path);
}
if (args.includes("--self-test")) env.LONGCLAW_PROBE_SELF_TEST = "1";

const run = spawnSync(
  "cargo",
  [
    "test",
    "--manifest-path",
    join(tauriRoot, "Cargo.toml"),
    "-p",
    "longclaw-terminal-host",
    "--test",
    "terminal_probe",
    "--",
    "--ignored",
    "--nocapture",
    "--test-threads=1",
  ],
  { env, stdio: "inherit" },
);
process.exit(run.status ?? 1);
