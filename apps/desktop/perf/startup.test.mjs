import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, expect, test, vi } from "vitest";
import { measureStartup } from "./startup.mjs";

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
