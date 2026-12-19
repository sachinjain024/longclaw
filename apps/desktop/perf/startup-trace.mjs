#!/usr/bin/env node
/**
 * The Step 4 startup budgets, measured against the packaged app.
 *
 * The app already carries the probe this needs, and has since Step 4: `run()`
 * stamps `PROCESS_STARTED` before the Tauri builder, the board reports
 * `reportVisibleUi` from inside a `requestAnimationFrame` callback once it has
 * rows, and `report_visible_ui` prints the elapsed time as
 * `LONGCLAW_LOCAL_DIAGNOSTIC startup_to_rendered_ms` (`src-tauri/src/lib.rs`).
 * `LONGCLAW_EXIT_AFTER_FIRST_PROBE` exists so the app quits the moment it has
 * reported. Nothing here is new instrumentation — this only drives it and reads
 * the number, which is the one thing Step 16b never did.
 *
 * It measures the **packaged binary**, not `npm run dev`, because the budget is
 * on the release bundle. `LONGCLAW_DEV_PROJECT` is `#[cfg(debug_assertions)]`
 * and therefore useless here, so a project is put in front of the app the way a
 * user's would be: a registry in the app-data directory. `HOME` is redirected to
 * a throwaway directory for the run, so the measurement can never read, write,
 * or reorder the real registry at
 * `~/Library/Application Support/io.longclaw.desktop`, and the project itself is
 * a copy — `fixtures/representative-project` is asserted to round-trip
 * byte-for-byte and must not be launched against in place.
 *
 * **On cold and warm.** Warm is what repeated launches measure and it is what
 * this reports. A true cold launch needs the page cache dropped — `sudo purge`,
 * or a reboot — which this cannot do unprivileged and cannot detect afterwards.
 * So the first launch is reported separately and, by default, labelled for what
 * it is: the first of this run, not a cold-boot number. Do not file it as one.
 *
 * `--cold` says you have just dropped the cache and that the first sample is
 * therefore a real cold launch. It is an assertion by the operator, not a
 * measurement — the harness has no way to check it, and labels the number as
 * asserted so a reader of the record knows which it is. Only the first sample
 * of such a run is cold; every launch after it has paged the binary back in.
 *
 * **On the verdict.** The budgets are p95 (`docs/architecture-spike-report.md`
 * § Performance budgets). The warm launches are held to theirs at p95, which
 * takes at least 20 of them, so a run with fewer is refused rather than judged.
 * The first launch is one sample and is held to its budget as it stands. Before
 * LC-298t 2.1 this took five launches and held the slowest warm one to 750 ms:
 * stricter than the budget, and on a developer Mac about one warm launch in
 * four or five lands over it with nothing changed, so the same bundle passed or
 * failed by chance.
 *
 * Usage, from `apps/desktop` — the repo-root wrapper is
 * `npm --prefix apps/desktop run perf:startup`, and npm swallows arguments
 * passed through it, so a flag given at the root is silently ignored rather
 * than rejected:
 *   npm run perf:startup                  # 21 launches: the first, then 20 warm
 *   npm run perf:startup -- --launches=41
 *   npm run perf:startup -- --project=/path/to/a/real/project
 *   sudo purge && npm run perf:startup -- --cold   # the cold budget
 */

import {
  FIRST_BUDGET_MS,
  measureStartup,
  startupVerdict,
  WARM_BUDGET_MS,
  WARM_SAMPLES_FOR_P95,
} from "./startup.mjs";
import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const repoRoot = resolve(here, "../../..");

const BINARY = join(
  appRoot,
  "src-tauri/target/release/bundle/macos/LongClaw.app/Contents/MacOS/longclaw-desktop",
);

const argument = (name, fallback) => {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const LAUNCHES = Number(argument("launches", String(WARM_SAMPLES_FOR_P95 + 1)));
/** The operator asserting they dropped the page cache immediately before this run. */
const COLD = process.argv.includes("--cold");
const PROJECT = resolve(
  argument("project", join(repoRoot, "fixtures/representative-project")),
);

/** The identity the registry row has to agree with, from the project's own file. */
function projectIdentity(root) {
  const text = readFileSync(join(root, ".longclaw/longclaw.yaml"), "utf8");
  const field = (name) =>
    text.match(new RegExp(`^${name}:\\s*(.+)$`, "m"))?.[1]?.trim();
  return {
    id: field("id"),
    name: field("name"),
    key: field("key"),
    theme: field("theme") ?? "indigo",
  };
}

/**
 * A throwaway `HOME` holding one registered project, so the app opens straight
 * onto a board and the probe has rows to report.
 */
function stage() {
  const home = mkdtempSync(join(tmpdir(), "longclaw-startup-"));
  const project = join(home, "project");
  cpSync(PROJECT, project, { recursive: true });

  const appData = join(home, "Library/Application Support/io.longclaw.desktop");
  mkdirSync(appData, { recursive: true });
  const identity = projectIdentity(project);
  writeFileSync(
    join(appData, "project-registry.json"),
    `${JSON.stringify([{ ...identity, rootPath: project, starred: false, reachable: true, labels: {} }])}\n`,
  );
  return { home, projectId: identity.id };
}

/**
 * One launch, resolved at the first frame that actually had rows on it.
 *
 * **Why this does not use `LONGCLAW_EXIT_AFTER_FIRST_PROBE`, which exists for
 * exactly this job.** `loadProject` sets the active project id before it awaits
 * `openProject` (`src/App.tsx:353`), so React can paint once with a project
 * selected and no tickets yet. The probe fires on that frame, reports
 * `rowCount: 0`, and the exit-after-first-probe affordance takes the app down
 * on it — yielding a startup number for an empty board. It is a race, so it
 * does not happen every launch, which is the worst way for it to behave: a run
 * of five can look clean and one number in it be for a board that had nothing
 * on it.
 *
 * So the app is left running and its stdout read until a probe reports rows,
 * and the `startup_to_rendered_ms` that follows *that* probe is the sample.
 * First interactive paint means paint with the project on it.
 */
function launch(home, projectId) {
  const child = spawn(BINARY, {
    env: { ...process.env, HOME: home },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return measureStartup(child, projectId);
}

async function main() {
  if (!existsSync(BINARY)) {
    console.error(
      `startup-trace: no packaged app at\n  ${BINARY}\nRun npm run build:app first — this budget is on the release bundle.`,
    );
    process.exit(1);
  }

  if (!(LAUNCHES > WARM_SAMPLES_FOR_P95)) {
    console.error(
      `startup-trace: --launches=${LAUNCHES} leaves fewer than ${WARM_SAMPLES_FOR_P95} warm launches, and the warm budget is a p95. Use at least ${WARM_SAMPLES_FOR_P95 + 1}.`,
    );
    process.exit(1);
  }

  const { home, projectId } = stage();
  const runs = [];
  try {
    for (let index = 0; index < LAUNCHES; index += 1) {
      try {
        runs.push(await launch(home, projectId));
      } catch (error) {
        console.error(
          `startup-trace: launch ${index + 1}/${LAUNCHES}: ${error.message}`,
        );
        process.exitCode = 1;
        return;
      }
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }

  const samples = runs.map((run) => run.ms);
  const verdict = startupVerdict(samples);
  const round = (value) => Math.round(value * 100) / 100;

  const build = statSync(BINARY).mtime.toISOString();
  console.log(
    `\nPERF-STARTUP project=${PROJECT} rows_rendered=${runs.map((run) => run.rows).join(",")} launches=${samples.length} bundle_built=${build}`,
  );
  console.log(`samples ms: ${samples.map(round).join(", ")}`);
  console.log(
    COLD
      ? `cold: ${round(verdict.first)} ms  (first launch, page cache asserted dropped via --cold; budget ≤ ${FIRST_BUDGET_MS}ms)`
      : `first launch of this run: ${round(verdict.first)} ms  (NOT a cold-boot number — see the docblock)`,
  );
  if (verdict.warm) {
    const { p50, p95, min, max } = verdict.warm;
    console.log(
      `warm (n=${samples.length - 1}): p50 ${round(p50)} ms, p95 ${round(p95)} ms, min ${round(min)} ms, max ${round(max)} ms`,
    );
  }

  if (verdict.refused) {
    console.log(`\nNO VERDICT: ${verdict.refused}`);
    process.exitCode = 1;
    return;
  }
  const over = verdict.over.map((which) =>
    which === "warm p95"
      ? `warm p95 ${round(verdict.warm.p95)}ms > ${WARM_BUDGET_MS}ms`
      : `first launch ${round(verdict.first)}ms > ${FIRST_BUDGET_MS}ms`,
  );
  if (over.length > 0) {
    console.log(`\nOVER BUDGET: ${over.join("; ")}`);
    process.exitCode = 1;
  } else {
    console.log(
      COLD
        ? `\nwithin budget: cold ≤ ${FIRST_BUDGET_MS}ms, warm p95 ≤ ${WARM_BUDGET_MS}ms`
        : `\nwithin budget: warm p95 ≤ ${WARM_BUDGET_MS}ms, first launch ≤ ${FIRST_BUDGET_MS}ms (cold budget, measured warm — an upper bound only)`,
    );
  }
}

await main();
