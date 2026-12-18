import { EventEmitter } from "node:events";
import { afterEach, expect, test, vi } from "vitest";
import { waitForExit } from "./childExit.mjs";

function child(exitCode = null, signalCode = null) {
  return Object.assign(new EventEmitter(), { exitCode, signalCode });
}

afterEach(() => {
  vi.useRealTimers();
});

test("resolves true when the child exits inside the bound", async () => {
  vi.useFakeTimers();
  const app = child();
  const exited = waitForExit(app, 3_000);
  vi.advanceTimersByTime(1_000);
  app.emit("exit", null, "SIGTERM");
  await expect(exited).resolves.toBe(true);
  expect(app.listenerCount("exit")).toBe(0);
});

test("resolves false when the bound passes first, and stops listening", async () => {
  vi.useFakeTimers();
  const app = child();
  const exited = waitForExit(app, 3_000);
  vi.advanceTimersByTime(2_999);
  app.emit("other");
  vi.advanceTimersByTime(1);
  await expect(exited).resolves.toBe(false);
  expect(app.listenerCount("exit")).toBe(0);
});

test.each([
  [0, null],
  [null, "SIGTERM"],
])(
  "a child that already exited (%s, %s) resolves true at once",
  async (code, signal) => {
    vi.useFakeTimers();
    await expect(waitForExit(child(code, signal), 3_000)).resolves.toBe(true);
  },
);
