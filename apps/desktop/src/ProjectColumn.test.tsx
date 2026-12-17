// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectColumn } from "./ProjectColumn";

afterEach(cleanup);

const actions = {
  terminals: [],
  unreachable: false,
  onNewTerminal: () => {},
  onSelect: () => {},
  onRenameTerminal: () => {},
  onMoveTerminal: () => {},
  onCloseTerminal: () => {},
  onOpenTicket: () => {},
  onRestartTerminal: async () => undefined,
};

function column() {
  return screen.getByRole("navigation", { name: "Moonbase" });
}

describe("the project column (LC-291a 1.3)", () => {
  it("is a landmark named for the project, with Board as the current tab", () => {
    render(<ProjectColumn {...actions} projectName="Moonbase" />);
    const board = within(column()).getByRole("button", { name: "Board" });
    expect(board.getAttribute("aria-current")).toBe("page");
    expect(board.tabIndex).toBe(0);
    expect(board.closest(".project-row")?.classList).toContain("selected");
  });

  it("has a Terminals section that says none are open", () => {
    render(<ProjectColumn {...actions} projectName="Moonbase" />);
    const heading = within(column()).getByRole("heading", {
      name: "Terminals",
    });
    expect(heading.tagName).toBe("H2");
    const section = heading.closest("section")!;
    expect(section.textContent).toContain("No terminals yet.");
  });

  it("puts Board before Terminals, followed by both launch controls", () => {
    render(<ProjectColumn {...actions} projectName="Moonbase" />);
    const nav = column();
    const board = within(nav).getByRole("button", { name: "Board" });
    const heading = within(nav).getByRole("heading", { name: "Terminals" });
    expect(
      board.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(nav)
        .getAllByRole("button")
        .map(
          (button) => button.getAttribute("aria-label") ?? button.textContent,
        ),
    ).toEqual(["Board", "New terminal", "New Terminal"]);
  });
});

describe("the terminal list (LC-291a 3.3)", () => {
  const rows = [
    { id: "t1", name: "longclaw · zsh", automatic: "longclaw · zsh" },
    { id: "t2", name: "api server", automatic: "longclaw · npm run dev" },
    { id: "t3", name: "longclaw · vim", automatic: "longclaw · vim" },
  ];

  function renderList(over: Partial<Parameters<typeof ProjectColumn>[0]> = {}) {
    const props = {
      ...actions,
      projectName: "Moonbase",
      terminals: rows,
      selected: "t2",
      onSelect: vi.fn(),
      onRenameTerminal: vi.fn(),
      onMoveTerminal: vi.fn(),
      onCloseTerminal: vi.fn(),
      ...over,
    };
    render(<ProjectColumn {...props} />);
    return props;
  }

  const row = (name: string) => within(column()).getByRole("button", { name });

  it("names each row, and is one Tab stop, on the open terminal", () => {
    renderList();
    expect(
      ["longclaw · zsh", "api server", "longclaw · vim"].map(
        (name) => row(name).tabIndex,
      ),
    ).toEqual([-1, 0, -1]);
    expect(row("api server").getAttribute("aria-current")).toBe("page");
  });

  it("moves between rows with the arrows, holding at the ends", () => {
    renderList();
    row("api server").focus();
    fireEvent.keyDown(row("api server"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(row("longclaw · vim"));
    fireEvent.keyDown(row("longclaw · vim"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(row("longclaw · vim"));
    fireEvent.keyDown(row("longclaw · vim"), { key: "Home" });
    expect(document.activeElement).toBe(row("longclaw · zsh"));
    expect(row("longclaw · zsh").tabIndex).toBe(0);
  });

  it("opens a terminal with a click", () => {
    const props = renderList();
    fireEvent.click(row("longclaw · zsh"));
    expect(props.onSelect).toHaveBeenCalledWith("t1");
  });

  it("renames inline with Return, saving with Return", () => {
    const props = renderList();
    row("longclaw · zsh").focus();
    fireEvent.keyDown(row("longclaw · zsh"), { key: "Enter" });
    const field = screen.getByRole("textbox", { name: "Terminal name" });
    expect(document.activeElement).toBe(field);
    expect((field as HTMLInputElement).value).toBe("longclaw · zsh");
    expect(field.getAttribute("placeholder")).toBe("longclaw · zsh");
    fireEvent.change(field, { target: { value: "  shell " } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(props.onRenameTerminal).toHaveBeenCalledExactlyOnceWith(
      "t1",
      "shell",
    );
    expect(document.activeElement).toBe(row("longclaw · zsh"));
  });

  it("restores the automatic name when the field is emptied", () => {
    const props = renderList();
    fireEvent.doubleClick(row("api server"));
    const field = screen.getByRole("textbox", { name: "Terminal name" });
    expect(field.getAttribute("placeholder")).toBe("longclaw · npm run dev");
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(props.onRenameTerminal).toHaveBeenCalledExactlyOnceWith(
      "t2",
      undefined,
    );
  });

  it("cancels with Esc, which goes no further than the field", () => {
    const props = renderList();
    const outside = vi.fn();
    document.addEventListener("keydown", outside);
    fireEvent.doubleClick(row("api server"));
    const field = screen.getByRole("textbox", { name: "Terminal name" });
    fireEvent.change(field, { target: { value: "other" } });
    fireEvent.keyDown(field, { key: "Escape" });
    document.removeEventListener("keydown", outside);
    expect(outside).not.toHaveBeenCalled();
    expect(props.onRenameTerminal).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(row("api server"));
  });

  it("saves when focus leaves the field, and leaves focus where it went", () => {
    const props = renderList();
    fireEvent.doubleClick(row("api server"));
    const field = screen.getByRole("textbox", { name: "Terminal name" });
    fireEvent.change(field, { target: { value: "worker" } });
    const board = within(column()).getByRole("button", { name: "Board" });
    board.focus();
    expect(props.onRenameTerminal).toHaveBeenCalledExactlyOnceWith(
      "t2",
      "worker",
    );
    expect(document.activeElement).toBe(board);
  });

  it("does not pin an automatic name saved as it was", () => {
    const props = renderList();
    fireEvent.doubleClick(row("longclaw · zsh"));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Terminal name" }), {
      key: "Enter",
    });
    expect(props.onRenameTerminal).not.toHaveBeenCalled();
  });

  it("moves a row with ⌥↑ and ⌥↓, not past the ends", () => {
    const props = renderList();
    fireEvent.keyDown(row("api server"), { key: "ArrowDown", altKey: true });
    expect(props.onMoveTerminal).toHaveBeenLastCalledWith("t2", 2);
    fireEvent.keyDown(row("longclaw · zsh"), { key: "ArrowUp", altKey: true });
    expect(props.onMoveTerminal).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["⇧F10", { key: "F10", shiftKey: true }],
    ["the context-menu key", { key: "ContextMenu" }],
  ])("opens the row's menu with %s, and Rename renames", (_, key) => {
    renderList();
    row("api server").focus();
    fireEvent.keyDown(row("api server"), key);
    const menu = screen.getByRole("menu", { name: "api server actions" });
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Rename/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: "Terminal name" }),
    );
  });

  it("opens the row's menu on right-click", () => {
    renderList();
    fireEvent.contextMenu(row("longclaw · vim"), { clientX: 40, clientY: 90 });
    expect(
      screen.getByRole("menu", { name: "longclaw · vim actions" }),
    ).toBeTruthy();
  });
});

describe("a failed update handover (LC-291a 7.1)", () => {
  it("is said once under the column, in a live region there before it", () => {
    const { rerender } = render(
      <ProjectColumn {...actions} projectName="Moonbase" />,
    );
    const region = screen.getByRole("status");
    expect(region.textContent).toBe("");
    const restart = vi.fn();
    rerender(
      <ProjectColumn
        {...actions}
        projectName="Moonbase"
        onRestartTerminals={restart}
      />,
    );
    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toContain(
      "Your terminals are still running on the previous version.",
    );
    const button = within(region).getByRole("button", {
      name: "Restart Terminals",
    });
    expect(button.tabIndex).toBe(0);
    fireEvent.click(button);
    expect(restart).toHaveBeenCalledTimes(1);
    // Under the column, not in it.
    expect(column().contains(region)).toBe(false);
  });
});
