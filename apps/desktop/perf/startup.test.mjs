import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, expect, test, vi } from "vitest";
import { measureStartup, percentile, startupVerdict } from "./startup.mjs";

function launch() {
  vi.useFakeTimers();
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(),
  });
  return { child, result: measureStartup(child, "staged") };
}

afterEach(() => vi.useRealTimers());

test("a silent launch fails at the 60 second deadline", async () => {
  const { child, result } = launch();
  vi.advanceTimersByTime(59999);
  expect(child.kill).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  await expect(result).rejects.toThrow(/no probe/);
  expect(child.kill).toHaveBeenCalledOnce();
});

const probe = (rowCount, projectId = "staged") =>
  "LONGCLAW_LOCAL_DIAGNOSTIC visible_ui_probe=" +
  JSON.stringify({ projectId, rowCount, rowTitles: ["private title"] }) +
  "\n";
const timing = (ms) =>
  "LONGCLAW_LOCAL_DIAGNOSTIC startup_to_rendered_ms=" + ms + "\n";

test("only the first populated staged frame supplies rows and elapsed time", async () => {
  const { child, result } = launch();
  child.stdout.write(
    probe(2, "elsewhere") +
      timing(2) +
      probe(0) +
      timing(4) +
      probe(5).slice(0, 20),
  );
  child.stderr.write(probe(3) + timing(6));
  child.stdout.write(probe(5).slice(20) + timing(8.25) + probe(7) + timing(9));
  vi.advanceTimersByTime(60000);
  await expect(result).resolves.toEqual({ rows: 5, ms: 8.25 });
});

test.each([
  [probe(0) + timing(3), "empty frames only"],
  [probe(4), "missing timing"],
  [probe(4) + probe(2, "elsewhere") + timing(3), "missing timing"],
  [probe(4) + probe(6) + timing(7), "missing timing"],
  [probe(4, "elsewhere") + timing(3), "no probe"],
  [
    "LONGCLAW_LOCAL_DIAGNOSTIC visible_ui_probe={private title\n",
    "invalid probe",
  ],
])("reports safe failures (%#)", async (output, reason) => {
  const { child, result } = launch();
  child.stdout.write(output);
  vi.advanceTimersByTime(60000);
  await expect(result).rejects.toThrow(reason);
  await expect(result).rejects.not.toThrow("private title");
});

test("early exit reports the exit code before the deadline", async () => {
  const { child, result } = launch();
  child.emit("close", 17, null);
  vi.advanceTimersByTime(60000);
  await expect(result).rejects.toThrow(/early exit.*17/);
});

const warm = (count, ms) => Array.from({ length: count }, () => ms);

test("the warm budget is held at p95, so one slow launch in twenty is the tail", () => {
  const verdict = startupVerdict([1200, ...warm(19, 700), 960]);
  expect(verdict.warm).toEqual({ p50: 700, p95: 700, min: 700, max: 960 });
  expect(verdict.over).toEqual([]);
});

test("two slow launches in twenty put p95 over the warm budget", () => {
  const verdict = startupVerdict([1200, ...warm(18, 700), 760, 960]);
  expect(verdict.warm.p95).toBe(760);
  expect(verdict.over).toEqual(["warm p95"]);
});

test("the first launch is one sample, held to its own budget", () => {
  expect(startupVerdict([1501, ...warm(20, 700)]).over).toEqual([
    "first launch",
  ]);
  expect(startupVerdict([1500, ...warm(20, 750)]).over).toEqual([]);
});

test("a run with too few warm launches for a p95 is refused, not judged", () => {
  const verdict = startupVerdict([900, ...warm(4, 700)]);
  expect(verdict.refused).toMatch(/20 warm launches.*has 4/);
  expect(verdict.over).toEqual([]);
});

test("nearest-rank percentiles", () => {
  const sorted = Array.from({ length: 20 }, (_, index) => index + 1);
  expect(percentile(sorted, 0.5)).toBe(10);
  expect(percentile(sorted, 0.95)).toBe(19);
  expect(percentile([5], 0.95)).toBe(5);
});
