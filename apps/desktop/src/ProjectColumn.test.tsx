// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProjectColumn } from "./ProjectColumn";

afterEach(cleanup);

const actions = {
  terminals: [],
  unreachable: false,
  onNewTerminal: () => {},
  onSelect: () => {},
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
