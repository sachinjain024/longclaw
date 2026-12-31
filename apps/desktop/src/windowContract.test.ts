/**
 * The types of `@longshell/window`, held to what the window plugin answers
 * (LC-319p 9.1).
 *
 * `index.d.ts` is written by hand, and `contract.json` is what the plugin's own
 * tests hold it to. **It takes both runs to check one against the other.** Each
 * value below is written out under the package's type, so `npm run typecheck`
 * fails when the types move; Vitest compares the same value with the contract,
 * so it fails when the plugin and its contract do.
 */

import type {
  Restored,
  WindowCalls,
  ZOOM_ACTUAL_SIZE,
  ZOOM_EVENT,
  ZoomIntent,
} from "@longshell/window";
import { expect, expectTypeOf, it } from "vitest";
import contract from "../../../packages/longshell-window/tests/contract.json";

it("types what a launch restored as the plugin answers it", () => {
  const restored: Required<Restored> = {
    saved: "restored",
    size: true,
    position: true,
    maximized: false,
    display: "Built-in",
  };
  const saved: Record<Restored["saved"], true> = {
    none: true,
    restored: true,
    displayGone: true,
  };

  expect(contract.restored).toEqual(restored);
  expect(contract.saved).toEqual(Object.keys(saved));
});

it("types each call, its arguments and its answer as the plugin takes them", () => {
  const calls: Record<keyof WindowCalls, true> = {
    restored: true,
    zoom: true,
    restoreZoom: true,
    onZoomRequest: true,
  };
  const intents: Record<ZoomIntent, true> = {
    in: true,
    out: true,
    reset: true,
  };

  expect(
    new Set([...contract.calls.map((call) => call.method), "onZoomRequest"]),
  ).toEqual(new Set(Object.keys(calls)));
  expect(contract.event.payloads).toEqual(Object.keys(intents));

  expectTypeOf<WindowCalls["restored"]>().toEqualTypeOf<
    () => Promise<Restored | null>
  >();
  expectTypeOf<WindowCalls["zoom"]>().toEqualTypeOf<
    (intent: ZoomIntent) => Promise<number>
  >();
  expectTypeOf<WindowCalls["restoreZoom"]>().toEqualTypeOf<
    (level: number) => Promise<number | null>
  >();
});

it("types the event and actual size as the values they are", () => {
  const event: typeof ZOOM_EVENT = "longshell-window://zoom";
  const actualSize: typeof ZOOM_ACTUAL_SIZE = 100;

  expect(contract.event.name).toBe(event);
  expect(contract.actualSize).toBe(actualSize);
});
