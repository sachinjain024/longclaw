// @vitest-environment jsdom
/** xterm that throws as it opens, which is after React has drawn (LC-300i). */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import { createRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TerminalSurface } from "./TerminalSurface";
import type { TerminalViewHandle } from "./TerminalView";

const invoke = vi.hoisted(() => vi.fn(() => Promise.resolve(null)));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<object>()),
  invoke,
  Channel: class {},
}));
vi.mock("@xterm/addon-webgl", () => ({
  WebglAddon: class {
    constructor() {
      throw new Error("no WebGL in jsdom");
    }
  },
}));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { load: () => Promise.resolve([]) },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "fonts");
});

it("shows the note when xterm throws as it opens, leaves nothing of it behind, and opens on Try Again", async () => {
  const open = vi.spyOn(Terminal.prototype, "open");
  const dispose = vi.spyOn(Terminal.prototype, "dispose");
  open.mockImplementationOnce(() => {
    throw new Error("xterm broke");
  });
  const handle = createRef<TerminalViewHandle>();
  render(
    <TerminalSurface
      id="t1"
      name="zsh"
      active
      handle={handle}
      onError={() => {}}
      running
      split={false}
      onCloseFailed={() => {}}
    />,
  );
  const retry = await screen.findByRole("button", { name: "Try Again" });
  expect(dispose).toHaveBeenCalledTimes(1);
  // The button is drawn, and then given the keyboard in an effect.
  await vi.waitFor(() => expect(document.activeElement).toBe(retry));
  retry.blur();
  act(() => handle.current?.focus());
  expect(document.activeElement).toBe(retry);

  fireEvent.click(retry);
  expect(await screen.findByRole("group", { name: "zsh" })).toBeTruthy();
  await vi.waitFor(() =>
    expect(document.activeElement?.className).toContain(
      "xterm-helper-textarea",
    ),
  );
  expect(screen.queryByRole("alert")).toBeNull();
  expect(open).toHaveBeenCalledTimes(2);
});
