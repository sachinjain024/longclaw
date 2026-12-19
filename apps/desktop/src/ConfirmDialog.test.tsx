// @vitest-environment jsdom

/**
 * The confirm dialog against the focus map's rules for a modal
 * (`keyboard-focus-map.md:16-23`), because a dialog that leaks focus is a dialog
 * a keyboard user can answer without ever reading.
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog, RemoveProjectConfirm } from "./ConfirmDialog";
import { REMOVE_COPY } from "./terminalClose";
import type { ProjectReference } from "./types";

afterEach(cleanup);

function open(overrides: Partial<React.ComponentProps<typeof ConfirmDialog>>) {
  return render(
    <ConfirmDialog
      title="Remove “Away Project” from LongClaw?"
      body={<p>The folder stays on disk, untouched.</p>}
      confirmLabel="Remove from app"
      onConfirm={vi.fn()}
      onCancel={vi.fn()}
      {...overrides}
    />,
  );
}

describe("the confirm a destructive action goes behind", () => {
  it("opens on Cancel rather than on the destructive button", () => {
    open({});

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Cancel" }),
    );
  });

  it("holds focus until it is dismissed", () => {
    open({});
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const confirm = screen.getByRole("button", { name: "Remove from app" });

    fireEvent.keyDown(cancel, { key: "Tab" });
    expect(document.activeElement).toBe(confirm);

    // Off the last stop, focus comes round rather than landing on the screen
    // the dialog is asking about.
    fireEvent.keyDown(confirm, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);

    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(confirm);
  });

  it("returns focus to whatever opened it", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();

    const { unmount } = open({});
    expect(document.activeElement).not.toBe(opener);

    unmount();

    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("cancels on Esc and on a click past it, and stops Esc there", () => {
    const onCancel = vi.fn();
    const { unmount } = open({ onCancel });

    const escape = fireEvent.keyDown(screen.getByRole("dialog"), {
      key: "Escape",
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    // Consumed here rather than walking on to close the surface behind it.
    expect(escape).toBe(false);
    unmount();

    const clicked = open({ onCancel });
    fireEvent.click(clicked.container.querySelector(".modal-scrim")!);
    expect(onCancel).toHaveBeenCalledTimes(2);

    // A click inside the dialog is not a click past it.
    fireEvent.click(screen.getByRole("dialog"));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("does nothing until one of its two answers is given", () => {
    const onConfirm = vi.fn();
    open({ onConfirm });

    fireEvent.click(screen.getByRole("button", { name: "Remove from app" }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("Remove from app, and the terminals it closes (LC-291a 3.9)", () => {
  const project = {
    id: "p1",
    name: "Alpha",
    rootPath: "/tmp/Alpha",
  } as ProjectReference;

  it("says the files stay when it is handed no terminals at all", () => {
    render(
      <RemoveProjectConfirm
        project={project}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain(REMOVE_COPY.body);
    expect(dialog.textContent).not.toContain("active terminals");
  });

  it("says the files stay, and nothing about terminals when none are live", () => {
    render(
      <RemoveProjectConfirm
        project={project}
        terminals={{ shown: [], more: 0 }}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain(
      "Project files and tickets live in the directory. You can open the project anytime later.",
    );
    expect(dialog.textContent).not.toContain("active terminals");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("lists the live terminals that will close, and counts the rest", () => {
    render(
      <RemoveProjectConfirm
        project={project}
        terminals={{
          shown: [
            { id: "t1", name: "server", command: "npm run dev" },
            { id: "t2", name: "Alpha · zsh", command: null },
          ],
          more: 3,
        }}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(
      screen.getByText("The following active terminals will get closed:"),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["server · npm run dev", "Alpha · zsh", "and 3 more"]);
  });
});
