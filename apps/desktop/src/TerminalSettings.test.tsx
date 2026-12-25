// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readOptionAsAlt,
  readTerminalFont,
  rememberOptionAsAlt,
  rememberTerminalFont,
  resetDevicePreferences,
} from "./devicePreferences";
import { TerminalSection } from "./TerminalSettings";
import * as terminalFont from "./terminalFont";

beforeEach(resetDevicePreferences);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Settings → Terminal → Option as Alt (LC-309v 6)", () => {
  const options = () =>
    within(
      screen.getByRole("group", { name: "Option (⌥) as Alt" }),
    ).getAllByRole("button");
  const pressed = () =>
    options()
      .filter((one) => one.getAttribute("aria-pressed") === "true")
      .map((one) => one.textContent);

  it("offers the five, each a Tab stop, with Auto chosen", () => {
    render(<TerminalSection />);
    const buttons = options();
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

describe("Settings → Terminal → Font (LC-309v 7)", () => {
  const field = () => screen.getByRole<HTMLInputElement>("textbox");
  const press = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const type = (name: string) =>
    fireEvent.change(field(), { target: { value: name } });

  it("takes a typed name on Return, and on leaving the field", () => {
    render(<TerminalSection />);
    expect(field().value).toBe("");
    expect(field().placeholder).toBe("Menlo");
    type("  Fira Code ");
    expect(readTerminalFont().family).toBeUndefined();
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(readTerminalFont().family).toBe("Fira Code");
    expect(field().value).toBe("Fira Code");
    type("");
    fireEvent.blur(field());
    expect(readTerminalFont().family).toBeUndefined();
  });

  it("puts the name back on Esc, and leaves the next Esc to the panel", () => {
    const outer = vi.fn();
    rememberTerminalFont({ family: "Menlo" });
    render(
      <div onKeyDown={outer}>
        <TerminalSection />
      </div>,
    );
    type("Men");
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(field().value).toBe("Menlo");
    expect(outer).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it("says which font is used when the chosen one cannot be", async () => {
    vi.spyOn(terminalFont, "fontProblem").mockImplementation((name) =>
      name === "Nope"
        ? "missing"
        : name === "Helvetica"
          ? "proportional"
          : undefined,
    );
    rememberTerminalFont({ family: "Nope" });
    render(<TerminalSection />);
    const says = (text: string) =>
      waitFor(() =>
        expect(
          screen
            .getAllByRole("status")
            .some((status) => status.textContent === text),
        ).toBe(true),
      );
    const described = () =>
      document.getElementById(field().getAttribute("aria-describedby")!)
        ?.textContent;
    await says("This font is not installed. Terminals use Menlo.");
    expect(described()).toBe(
      "This font is not installed. Terminals use Menlo.",
    );
    type("Helvetica");
    expect(described()).toMatch(/^The name of a monospaced font/);
    fireEvent.blur(field());
    await says("This font is not monospaced. Terminals use Menlo.");
    type("Monaco");
    fireEvent.blur(field());
    await says("");
  });

  it("keeps the saved font from a paste with invisible characters", () => {
    rememberTerminalFont({ family: "Monaco" });
    render(<TerminalSection />);
    type("\u200b");
    fireEvent.blur(field());
    expect(field().value).toBe("Monaco");
    expect(readTerminalFont().family).toBe("Monaco");
    type("Menlo\u200b");
    fireEvent.blur(field());
    expect(field().value).toBe("Menlo");
    expect(readTerminalFont().family).toBe("Menlo");
  });

  it("steps the size a pixel at a time, and stops at 8 and 32", () => {
    rememberTerminalFont({ size: 31 });
    render(<TerminalSection />);
    press("Larger");
    press("Larger");
    expect(readTerminalFont().size).toBe(32);
    expect(screen.getByText("32 px")).toBeTruthy();
    const larger = screen.getByRole("button", { name: "Larger" });
    expect(larger.getAttribute("aria-disabled")).toBe("true");
    for (let step = 0; step < 30; step += 1) press("Smaller");
    expect(readTerminalFont().size).toBe(8);
  });

  it("resets both, leaving Option as Alt", () => {
    rememberOptionAsAlt("on");
    rememberTerminalFont({ family: "Menlo", size: 20 });
    render(<TerminalSection />);
    press("Reset font and size");
    expect(readTerminalFont()).toEqual({});
    expect(field().value).toBe("");
    expect(screen.getByText("14 px")).toBeTruthy();
    expect(readOptionAsAlt()).toBe("on");
  });
});
