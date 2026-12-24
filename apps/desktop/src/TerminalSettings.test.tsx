// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  readOptionAsAlt,
  rememberOptionAsAlt,
  resetDevicePreferences,
} from "./devicePreferences";
import { TerminalSection } from "./TerminalSettings";

beforeEach(resetDevicePreferences);
afterEach(cleanup);

describe("Settings → Terminal → Option as Alt (LC-309v 6)", () => {
  const pressed = () =>
    screen
      .getAllByRole("button")
      .filter((one) => one.getAttribute("aria-pressed") === "true")
      .map((one) => one.textContent);

  it("offers the five, each a Tab stop, with Auto chosen", () => {
    render(<TerminalSection />);
    expect(
      screen.getByRole("group", { name: "Option (⌥) as Alt" }),
    ).toBeTruthy();
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((one) => one.textContent)).toEqual([
      "Auto",
      "On",
      "Off",
      "Left only",
      "Right only",
    ]);
    expect(buttons.every((one) => one.tabIndex === 0)).toBe(true);
    expect(pressed()).toEqual(["Auto"]);
  });

  it("remembers a choice, and opens on it", () => {
    const { unmount } = render(<TerminalSection />);
    fireEvent.click(screen.getByRole("button", { name: "Left only" }));
    expect(pressed()).toEqual(["Left only"]);
    expect(readOptionAsAlt()).toBe("left");
    unmount();
    rememberOptionAsAlt("off");
    render(<TerminalSection />);
    expect(pressed()).toEqual(["Off"]);
  });
});
