// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TerminalHeader } from "./TerminalHeader";

afterEach(cleanup);

function header(
  overrides: Partial<React.ComponentProps<typeof TerminalHeader>> = {},
) {
  const onRename = vi.fn();
  const onOpenTicket = vi.fn();
  const onClose = vi.fn();
  render(
    <TerminalHeader
      id="t1"
      name="longclaw · zsh"
      automatic="longclaw · zsh"
      state={{ kind: "idle" }}
      showTicketChip
      onRename={onRename}
      onOpenTicket={onOpenTicket}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { onRename, onOpenTicket, onClose };
}

describe("the terminal header (LC-291a 3.4)", () => {
  it("is one row: the name, and split and close", () => {
    header();
    const bar = document.querySelector(".terminal-header");
    expect(bar?.querySelector("h2")?.textContent).toBe("longclaw · zsh");
    expect(
      screen.getByRole("button", { name: "Split vertically" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Split horizontally" }),
    ).toBeTruthy();
    // No status on screen: an idle shell's word is read out only (3.8).
    expect(screen.getByText("Idle").className).toBe("visually-hidden");
  });

  it("leads with the running agent's mark, and the terminal glyph otherwise (19.1)", () => {
    header();
    const glyph = () => document.querySelector(".terminal-header .tab-glyph")!;
    expect(glyph().textContent).toBe("›_");
    cleanup();
    header({ agent: "gemini" });
    expect(glyph().getAttribute("data-agent")).toBe("gemini");
    expect(glyph().querySelector("svg")).not.toBeNull();
    expect(glyph().getAttribute("aria-hidden")).toBe("true");
  });

  it("closes the terminal as ⌘W does, and says so (3.6)", () => {
    const { onClose } = header();
    const close = screen.getByRole("button", { name: "Close terminal" });
    expect(close.getAttribute("aria-disabled")).toBeNull();
    expect(close.getAttribute("title")).toBe("Close Terminal ⌘W");
    expect(close.getAttribute("aria-keyshortcuts")).toBe("Meta+W");
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledWith("t1");
  });

  it("splits as ⌘D and ⇧⌘D do, and says so (5.1)", () => {
    const onSplit = vi.fn();
    header({ onSplit });
    const vertical = screen.getByRole("button", { name: "Split vertically" });
    expect(vertical.getAttribute("title")).toBe("Split Vertically ⌘D");
    expect(vertical.getAttribute("aria-keyshortcuts")).toBe("Meta+D");
    fireEvent.click(vertical);
    const horizontal = screen.getByRole("button", {
      name: "Split horizontally",
    });
    expect(horizontal.getAttribute("title")).toBe("Split Horizontally ⇧⌘D");
    fireEvent.click(horizontal);
    expect(onSplit.mock.calls).toEqual([["vertical"], ["horizontal"]]);
  });

  it("does not claim ⌘W for Close once the terminal is split (5.1)", () => {
    header({ split: true });
    const close = screen.getByRole("button", { name: "Close terminal" });
    expect(close.getAttribute("title")).toBe("Close Terminal");
    expect(close.getAttribute("aria-keyshortcuts")).toBeNull();
  });

  it("renames in place, and an empty name restores the automatic one", () => {
    const { onRename } = header({
      name: "dev server",
      automatic: "longclaw · zsh",
    });
    fireEvent.doubleClick(screen.getByText("dev server"));
    const field = screen.getByRole("textbox", { name: "Terminal name" });
    fireEvent.change(field, { target: { value: "build" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("t1", "build");

    fireEvent.doubleClick(screen.getByText("dev server"));
    const again = screen.getByRole("textbox", { name: "Terminal name" });
    fireEvent.change(again, { target: { value: "  " } });
    fireEvent.keyDown(again, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("t1", undefined);
  });

  it("cancels a rename on Esc and keeps the name", () => {
    const { onRename } = header();
    fireEvent.doubleClick(screen.getByText("longclaw · zsh"));
    const field = screen.getByRole("textbox", { name: "Terminal name" });
    fireEvent.change(field, { target: { value: "nope" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByText("longclaw · zsh")).toBeTruthy();
  });

  it("shows the ticket chip only when the window can dock, and it opens the ticket", () => {
    header({ ticketKey: "LC-291a", showTicketChip: false });
    expect(
      screen.queryByRole("button", { name: "Open ticket LC-291a" }),
    ).toBeNull();
    cleanup();

    const { onOpenTicket } = header({
      ticketKey: "LC-291a",
      showTicketChip: true,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Open ticket LC-291a" }),
    );
    expect(onOpenTicket).toHaveBeenCalledWith("LC-291a");
  });

  it("saves a rename onto the terminal the field was opened on", () => {
    const onRename = vi.fn();
    const props = {
      name: "longclaw · zsh",
      automatic: "longclaw · zsh",
      state: { kind: "idle" } as const,
      showTicketChip: false,
      onRename,
      onClose: vi.fn(),
    };
    const { rerender } = render(<TerminalHeader id="t1" {...props} />);
    fireEvent.doubleClick(screen.getByText("longclaw · zsh"));
    rerender(<TerminalHeader id="t2" {...props} />);
    const field = screen.getByRole("textbox", { name: "Terminal name" });
    fireEvent.change(field, { target: { value: "build" } });
    fireEvent.blur(field);
    expect(onRename).toHaveBeenCalledWith("t1", "build");
  });

  it("says on screen what Return does for an ended shell (3.8)", () => {
    header({ state: { kind: "exited", code: 3 } });
    const status = document.querySelector(".term-state");
    expect(status?.textContent).toBe(
      "The shell exited with code 3. Press Return to start a new one.",
    );
    expect(status?.querySelector(".visually-hidden")).toBeNull();
  });

  it("reads a running command and an idle shell out, showing nothing", () => {
    header({ state: { kind: "running", command: "npm run dev" } });
    const status = document.querySelector(".term-state .visually-hidden");
    expect(status?.textContent).toBe("npm run dev is running");
    cleanup();
    header();
    expect(
      document.querySelector(".term-state .visually-hidden")?.textContent,
    ).toBe("Idle");
  });
});
