import { createInterface } from "node:readline";

// report_visible_ui prints the probe and its timing on stdout. Drain stderr
// separately so a worker diagnostic can't split a line or supply a timing.
export function measureStartup(child, projectId) {
  return new Promise((resolve, reject) => {
    let rows;
    let settled = false;
    const finish = (error, sample) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill("SIGTERM");
      if (error) reject(error);
      else resolve(sample);
    };
    const observation = () => {
      if (rows === undefined) return "no probe for staged project";
      return rows === 0
        ? "empty frames only"
        : "missing timing for first populated frame";
    };
    const timer = setTimeout(
      () => finish(new Error("60s timeout: " + observation())),
      60_000,
    );
    child.on("error", (error) => finish(error));
    child.on("close", (code, signal) =>
      finish(new Error(`early exit (${signal ?? code}): ${observation()}`)),
    );
    child.stderr.resume();
    const output = createInterface({ input: child.stdout });
    output.on("line", (line) => {
      if (settled) return;
      const probe = line.match(
        /^LONGCLAW_LOCAL_DIAGNOSTIC visible_ui_probe=(.*)$/,
      );
      if (probe) {
        // Any new probe ends the previous pairing, even for another project.
        if (rows > 0) return finish(new Error(observation()));
        let frame;
        try {
          frame = JSON.parse(probe[1]);
        } catch {
          return finish(new Error("invalid probe"));
        }
        if (
          frame?.projectId === projectId &&
          Number.isSafeInteger(frame.rowCount) &&
          frame.rowCount >= 0
        )
          rows = frame.rowCount;
        return;
      }
      const elapsed = line.match(
        /^LONGCLAW_LOCAL_DIAGNOSTIC startup_to_rendered_ms=(\d+(?:\.\d+)?)$/,
      );
      if (
        rows > 0 &&
        line.startsWith("LONGCLAW_LOCAL_DIAGNOSTIC startup_to_rendered_ms=")
      ) {
        if (!elapsed || !Number.isFinite(Number(elapsed[1])))
          return finish(new Error(observation()));
        finish(null, { ms: Number(elapsed[1]), rows });
      }
    });
  });
}

/** Step 4 budgets (`docs/architecture-spike-report.md` § Performance budgets). */
export const FIRST_BUDGET_MS = 1_500;
export const WARM_BUDGET_MS = 750;

/**
 * The budgets are p95 (`architecture-spike-report.md`, "Budgets are p95 …"),
 * and a p95 needs enough samples to leave a tail. With nearest rank, 20 warm
 * samples put p95 at the 19th, so one slow launch is the tail p95 excludes. Two
 * are not. Below 20, p95 is the maximum, which is the stricter check this used
 * to apply by accident and which a busy machine fails at random (LC-298t 2.1).
 */
export const WARM_SAMPLES_FOR_P95 = 20;

/** Nearest-rank percentile of an ascending list. */
export function percentile(sorted, fraction) {
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

/**
 * The verdict on one run's samples, first launch first. The first launch is a
 * single sample and is held to its budget as it stands. The warm launches are
 * held to theirs at p95, and a run with too few to have a p95 is refused rather
 * than judged.
 */
export function startupVerdict(samples) {
  const [first, ...warm] = samples;
  const sorted = [...warm].sort((left, right) => left - right);
  const stats = sorted.length
    ? {
        p50: percentile(sorted, 0.5),
        p95: percentile(sorted, 0.95),
        min: sorted[0],
        max: sorted[sorted.length - 1],
      }
    : undefined;
  if (sorted.length < WARM_SAMPLES_FOR_P95) {
    return {
      first,
      warm: stats,
      over: [],
      refused: `p95 needs ${WARM_SAMPLES_FOR_P95} warm launches; this run has ${sorted.length}`,
    };
  }
  const over = [];
  if (stats.p95 > WARM_BUDGET_MS) over.push("warm p95");
  if (first > FIRST_BUDGET_MS) over.push("first launch");
  return { first, warm: stats, over };
}
