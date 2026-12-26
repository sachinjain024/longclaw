// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TerminalSurface } from "./TerminalSurface";

/** The terminal's chunk fails as it loads, as in LC-291a 7.2c. */
vi.mock("./TerminalPane", () => {
  throw new Error("Attempted to assign to readonly property.");
});

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const surface = (props: { running?: boolean; split?: boolean } = {}) => {
  const close = vi.fn();
  render(
    <>
      <p>The board</p>
      <TerminalSurface
        id="t1"
        name="zsh"
        handle={createRef()}
        onError={() => {}}
        running={props.running ?? true}
        split={props.split ?? false}
        onCloseFailed={close}
      />
    </>,
  );
  return close;
};

it("keeps a terminal that cannot load to its pane, and says its shell runs on", async () => {
  const close = surface();
  expect((await screen.findByRole("alert")).textContent).toContain(
    "This terminal couldn't be shown. Its shell is still running. Try again, or quit LongClaw and open it again.",
  );
  expect(screen.getByText("The board")).toBeTruthy();
  // Still broken: the note comes back, and the window stays.
  fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close Terminal" }));
  expect(close).toHaveBeenCalledTimes(1);
});

it("claims no running shell where there is none, and closes one pane of a split", async () => {
  surface({ running: false, split: true });
  expect((await screen.findByRole("alert")).textContent).not.toContain(
    "still running",
  );
  expect(screen.getByRole("button", { name: "Close Pane" })).toBeTruthy();
});
