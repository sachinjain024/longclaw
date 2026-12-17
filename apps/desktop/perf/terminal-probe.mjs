/**
 * `npm run probe:terminal` — the terminal host against real processes over
 * real time (LC-291a, spec § Testing Decisions). The cases live in
 * `src-tauri/terminal-host/tests/terminal_probe.rs`; this picks the builds
 * they run against. Quote each run in the PR. The launchd case loads a job in
 * your own `gui` domain, under a label of its own, and boots it out after.
 *
 *   --old <path>   the host build handing over in the handover case
 *                  (default: this checkout's)
 *   --new <path>   the host build receiving, in every case (default: this
 *                  checkout's)
 *   --baseline <commit or path>
 *                  the host the -from-baseline cases hand over from (7.2):
 *                  a host build, or a commit whose host is built in a
 *                  temporary git worktree, debug, and kept under
 *                  `target/probe-baseline/<sha>/` so the next run reuses it.
 *                  Default: `BASELINE`, below. Nothing is downloaded: the
 *                  commit must be in this clone, and the build runs
 *                  `--offline`.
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
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The host an update hands over from, for the -from-baseline cases (LC-291a
 * 7.2). No release has shipped a terminal host — release builds compile the
 * `terminals` feature out — so there is no released host to hand over from
 * yet. Until there is, this is 7.1's merge (#157), the first host with the
 * frozen `hello`, which every later host must still hand over from.
 *
 * **Move it to a release tag** once a release ships terminals: the baseline
 * is then the last released host, and it moves again with each release that
 * changes the host. A pin left behind is a probe of an update no one makes.
 */
const BASELINE = "5ef64108d02958a7ea982e628be0c7c44b184e6e";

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
env.LONGCLAW_PROBE_BASELINE_HOST = baselineHost(
  option("--baseline") ?? BASELINE,
);

/**
 * The baseline host's build: `spec` itself when it names a file, otherwise the
 * host built at commit `spec`. Built debug, as `--self-test`'s sabotage needs,
 * in a worktree that is removed whether the build worked or not.
 */
function baselineHost(spec) {
  if (existsSync(spec)) return resolve(spec);
  const git = (...gitArgs) =>
    spawnSync("git", ["-C", tauriRoot, ...gitArgs], { encoding: "utf8" });
  const sha = git(
    "rev-parse",
    "--verify",
    "--quiet",
    `${spec}^{commit}`,
  ).stdout.trim();
  if (!sha) {
    console.error(
      `probe:terminal: the baseline ${spec} is not a commit in this clone, and the ` +
        `probe fetches nothing. Fetch it yourself, or pass --baseline <host build>.`,
    );
    process.exit(1);
  }
  const kept = join(
    tauriRoot,
    "target",
    "probe-baseline",
    sha,
    "longclaw-terminal-host",
  );
  if (existsSync(kept)) {
    console.log(
      `probe:terminal: baseline host ${sha.slice(0, 7)}, built before: ${kept}`,
    );
    return kept;
  }
  console.log(
    `probe:terminal: building the baseline host at ${sha.slice(0, 7)}`,
  );
  const tree = mkdtempSync(join(tmpdir(), "lc-probe-baseline-"));
  try {
    const added = git("worktree", "add", "--detach", tree, sha);
    if (added.status !== 0) {
      console.error(
        `probe:terminal: git worktree add failed:\n${added.stderr}`,
      );
      process.exit(1);
    }
    const built = spawnSync(
      "cargo",
      [
        "build",
        "--locked",
        "--offline",
        "--manifest-path",
        join(tree, "apps/desktop/src-tauri/Cargo.toml"),
        "-p",
        "longclaw-terminal-host",
        "--bin",
        "longclaw-terminal-host",
      ],
      {
        // One target folder across baselines, so a new pin builds only what
        // changed; the worktree itself goes.
        env: {
          ...process.env,
          CARGO_TARGET_DIR: join(
            tauriRoot,
            "target",
            "probe-baseline",
            "target",
          ),
        },
        stdio: "inherit",
      },
    );
    if (built.status !== 0) {
      console.error(
        `probe:terminal: the baseline host at ${sha.slice(0, 7)} did not build. ` +
          `--offline needs its crates in Cargo's cache; \`cargo fetch\` in a ` +
          `checkout of it puts them there.`,
      );
      process.exit(1);
    }
    mkdirSync(dirname(kept), { recursive: true });
    copyFileSync(
      join(
        tauriRoot,
        "target",
        "probe-baseline",
        "target",
        "debug",
        "longclaw-terminal-host",
      ),
      kept,
    );
    chmodSync(kept, 0o755);
    return kept;
  } finally {
    git("worktree", "remove", "--force", tree);
    rmSync(tree, { recursive: true, force: true });
    git("worktree", "prune");
  }
}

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
