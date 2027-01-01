/**
 * What LongClaw's own zoom calls send across IPC (LC-319p 9.1).
 *
 * `api.ts` spells none of the window plugin's names: `@longshell/window` does,
 * and its tests and the plugin's hold the two halves to one contract. What is
 * left to show here is that LongClaw's three functions reach the right one of
 * its calls, and nothing else, since `zoom.test.ts` replaces all three.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { afterEach, expect, it, vi } from "vitest";
import { listenForZoomRequests, restoreZoomLevel, zoomApp } from "./api";

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<object>()),
  invoke: vi.fn(),
}));
vi.mock("@tauri-apps/api/event", async (original) => ({
  ...(await original<object>()),
  listen: vi.fn(),
}));

afterEach(() => {
  vi.resetAllMocks();
});

it("asks the window plugin for a step, and answers with its level", async () => {
  vi.mocked(invoke).mockResolvedValue(110);

  expect(await zoomApp("in")).toBe(110);

  expect(vi.mocked(invoke).mock.calls).toEqual([
    ["plugin:longshell-window|zoom", { intent: "in" }],
  ]);
});

it("hands the window plugin a remembered level, and answers null for one it refuses", async () => {
  vi.mocked(invoke).mockResolvedValue(null);

  expect(await restoreZoomLevel(105)).toBeNull();

  expect(vi.mocked(invoke).mock.calls).toEqual([
    ["plugin:longshell-window|restore_zoom", { level: 105 }],
  ]);
});

it("hears the event the View menu's zoom items send, and can stop", async () => {
  const stop = vi.fn();
  vi.mocked(listen).mockResolvedValue(stop);
  const asked: string[] = [];

  const unlisten = await listenForZoomRequests((intent) => asked.push(intent));

  expect(listen).toHaveBeenCalledTimes(1);
  const [name, handler] = vi.mocked(listen).mock.calls[0];
  expect(name).toBe("longshell-window://zoom");
  handler({ event: name, id: 1, payload: "out" });
  expect(asked).toEqual(["out"]);
  unlisten();
  expect(stop).toHaveBeenCalledTimes(1);
});
