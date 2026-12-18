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
