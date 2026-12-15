// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TerminalFind } from "./TerminalFind";

afterEach(cleanup);

function setup(found = true) {
  const find = vi.fn(() => found);
  const clear = vi.fn();
  const close = vi.fn();
  render(
    <TerminalFind
      name="longclaw · zsh"
      onFind={find}
      onClear={clear}
      onClose={close}
    />,
  );
  const field = screen.getByRole("textbox", { name: "Find in longclaw · zsh" });
  const type = (value: string) =>
    fireEvent.change(field, { target: { value } });
  return { find, clear, close, field, type };
}

describe("finding in a terminal's scrollback (LC-291a 3.5)", () => {
  it("opens focused on a field named for the terminal", () => {
    const { field } = setup();
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("placeholder")).toBe("Find");
  });

  it("finds as the query is typed, from the match it is on", () => {
    const { find, type } = setup();
    type("npm");
    expect(find).toHaveBeenLastCalledWith("npm", "next", { incremental: true });
  });

  it("steps with Return and ⇧Return, and with the buttons", () => {
    const { find, field, type } = setup();
    type("err");
    find.mockClear();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(find).toHaveBeenLastCalledWith("err", "next");
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    expect(find).toHaveBeenLastCalledWith("err", "previous");
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(find).toHaveBeenLastCalledWith("err", "next");
    fireEvent.click(screen.getByRole("button", { name: "Previous match" }));
    expect(find).toHaveBeenLastCalledWith("err", "previous");
  });

  it("does not step on an empty query", () => {
    const { find, field } = setup();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(find).not.toHaveBeenCalled();
  });

  it("says when the scrollback has no match, and stops saying it when emptied", () => {
    const { clear, type } = setup(false);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    type("nothing");
    expect(status.textContent).toBe("No matches");
    type("");
    expect(status.textContent).toBe("");
    expect(clear).toHaveBeenCalled();
  });

  it("closes on Esc without the app hearing it, and from its button", () => {
    const { close, field } = setup();
    const heard = vi.fn();
    document.addEventListener("keydown", heard);
    fireEvent.keyDown(field, { key: "Escape" });
    document.removeEventListener("keydown", heard);
    expect(close).toHaveBeenCalledTimes(1);
    expect(heard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close find" }));
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("closes on Esc from any of its buttons, without the app hearing it", () => {
    const { close } = setup();
    const heard = vi.fn();
    document.addEventListener("keydown", heard);
    for (const name of ["Previous match", "Next match", "Close find"]) {
      const button = screen.getByRole("button", { name });
      button.focus();
      fireEvent.keyDown(button, { key: "Escape" });
    }
    document.removeEventListener("keydown", heard);
    expect(close).toHaveBeenCalledTimes(3);
    expect(heard).not.toHaveBeenCalled();
  });

  it("leaves Esc and Return to an IME that is composing", () => {
    const { close, find, field, type } = setup();
    type("日本");
    find.mockClear();
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    fireEvent.keyDown(field, { key: "Escape", isComposing: true });
    // WebKit's key that ends a composition: isComposing false, keyCode 229.
    fireEvent.keyDown(field, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(field, { key: "Escape", keyCode: 229 });
    expect(find).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(find).toHaveBeenCalledWith("日本", "next");
  });

  it("hands its field to a ref, so ⌘F can go back to it", () => {
    const field = createRef<HTMLInputElement>();
    render(
      <TerminalFind
        ref={field}
        name="zsh"
        onFind={() => true}
        onClear={() => {}}
        onClose={() => {}}
      />,
    );
    expect(field.current).toBe(
      screen.getByRole("textbox", { name: "Find in zsh" }),
    );
  });

  it("puts its buttons in the Tab order", () => {
    setup();
    for (const button of screen.getAllByRole("button")) {
      expect(button.getAttribute("tabindex")).toBe("0");
    }
  });
});
