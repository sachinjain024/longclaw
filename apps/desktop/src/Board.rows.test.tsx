// @vitest-environment jsdom

/**
 * The board with the `terminals` flag on (LC-291a 3.7): the card's rebuilt
 * status and labels rows (review of scene L), and the ticket's terminal rows
 * at the top of its right-click menu (review of scene C).
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Board } from "./Board";
import { CARD_STRIDE, CARD_STRIDE_TWO_ROWS } from "./boardGeometry";
import { NO_PROPERTIES } from "./properties";
import type { TicketTerminalMenu } from "./ticketTerminalMenu";
import type { Label, PropertiesConfig, TicketRow } from "./types";

vi.mock("./features", () => ({
  TERMINALS: true,
  loadTerminalPane: undefined,
}));

afterEach(cleanup);

const NOW = 1_800_000_000_000;
const noop = () => {};

const LABELS: Record<string, Label> = {
  frontend: { name: "Frontend", color: "blue" },
  storage: { name: "Storage", color: "amber" },
  design: { name: "Design", color: "pink" },
  release: { name: "Release Blocker", color: "red" },
};

const PROPERTIES: PropertiesConfig = {
  ...NO_PROPERTIES,
  type: {
    enabled: true,
    values: {
      bug: { name: "Bug", color: "red" },
      spike: { name: "Spike", color: "purple" },
    },
  },
  estimate: { ...NO_PROPERTIES.estimate, enabled: true, system: "fibonacci" },
};

function row(over: Partial<Extract<TicketRow, { state: "indexed" }>>) {
  return {
    state: "indexed",
    key: "LC-1",
    id: "019c8c7e",
    title: "Prove the agent round trip",
    status: "todo",
    priority: "p2",
    labels: [],
    createdAt: "2026-07-30T11:00:00Z",
    updatedAt: "2026-07-30T11:00:00Z",
    checkedCount: 0,
    checklistCount: 0,
    commentCount: 0,
    attachmentCount: 0,
    contentHash: "hash",
    relativePath: ".longclaw/tickets/LC-1/ticket.md",
    ...over,
  } as TicketRow;
}

function board(
  tickets: TicketRow[],
  terminalMenu?: (key: string) => TicketTerminalMenu,
) {
  return render(
    <Board
      tickets={tickets}
      marks={{}}
      labels={LABELS}
      properties={PROPERTIES}
      ordering="priority"
      now={NOW}
      onSelect={noop}
      onChangePriority={noop}
      onChangeStatus={noop}
      onChangeProperty={noop}
      onArchive={noop}
      onCopyPath={noop}
      onMoveTicket={noop}
      onCreateInStatus={noop}
      terminalMenu={terminalMenu}
    />,
  );
}

function card(key: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    `.ticket-row[data-ticket-key="${key}"]`,
  );
  if (!element) throw new Error(`no card for ${key}`);
  return element;
}

describe("the card's status row (scene L)", () => {
  it("reads type icon, points as 3pt, then the checklist and its pie", () => {
    board([
      row({
        type: "bug",
        estimate: "3",
        checkedCount: 1,
        checklistCount: 4,
      }),
    ]);
    const status = card("LC-1").querySelector(".card-status");
    expect(status).not.toBeNull();
    const icon = screen.getByRole("img", { name: "Type: Bug" });
    expect(icon.getAttribute("title")).toBe("Bug");
    expect(icon.classList).toContain("type-red");
    expect(
      Array.from(status!.children).map((child) => child.getAttribute("class")),
    ).toEqual(["type-icon type-red", "estimate", "fraction", "progress-pie"]);
    expect(status!.textContent).toBe("3pt1/4");
    // The properties row and the meter are today's card, not this one.
    expect(card("LC-1").querySelector(".card-second")).toBeNull();
    expect(card("LC-1").querySelector(".progress")).toBeNull();
  });

  it("draws no pie for a finished checklist", () => {
    board([row({ checkedCount: 31, checklistCount: 31 })]);
    expect(card("LC-1").querySelector(".fraction")?.textContent).toBe("31/31");
    expect(card("LC-1").querySelector(".progress-pie")).toBeNull();
  });

  it("gives a project's own type the diamond, and a foreign estimate as written", () => {
    board([row({ type: "spike", estimate: "4h" })]);
    expect(screen.getByRole("img", { name: "Type: Spike" })).toBeTruthy();
    const estimate = card("LC-1").querySelector(".estimate");
    expect(estimate?.textContent).toBe("4h");
    expect(estimate?.classList).toContain("foreign");
  });
});

describe("the card's labels row (scene L)", () => {
  it("holds up to three labels on their own row, under the status", () => {
    board([
      row({
        type: "bug",
        labels: ["frontend", "storage", "design", "release"],
      }),
    ]);
    const labels = card("LC-1").querySelector(".card-labels");
    expect(labels?.classList).not.toContain("alone");
    expect(
      Array.from(labels!.querySelectorAll(".label-name")).map(
        (name) => name.textContent,
      ),
    ).toEqual(["Frontend", "Storage", "Design"]);
    expect(card("LC-1").classList).toContain("has-two-rows");
    expect(card("LC-1").style.top).toBe("0px");
  });

  it("stands where the status row would be when there is no status", () => {
    board([row({ labels: ["frontend"] })]);
    expect(card("LC-1").querySelector(".card-status")).toBeNull();
    expect(card("LC-1").querySelector(".card-labels")?.classList).toContain(
      "alone",
    );
    expect(card("LC-1").classList).not.toContain("has-two-rows");
  });

  it("keeps today's empty row on a card with neither", () => {
    board([row({})]);
    const metas = card("LC-1").querySelectorAll(".ticket-meta");
    expect(metas).toHaveLength(1);
    expect(metas[0].childElementCount).toBe(0);
  });

  it("places the card under a taller one by the arithmetic height", () => {
    board([
      row({
        key: "LC-1",
        type: "bug",
        labels: ["frontend"],
        priority: "urgent",
      }),
      row({ key: "LC-2", labels: ["frontend"], priority: "p1" }),
      row({ key: "LC-3", type: "bug", priority: "p2" }),
    ]);
    expect(card("LC-2").style.top).toBe(`${CARD_STRIDE_TWO_ROWS}px`);
    expect(card("LC-3").style.top).toBe(
      `${CARD_STRIDE_TWO_ROWS + CARD_STRIDE}px`,
    );
  });
});

describe("a card's right-click menu leads with the ticket's terminals (scene C)", () => {
  it("is New Terminal, the open terminals, a rule, then the ticket's rows", () => {
    const onNew = vi.fn();
    const onOpen = vi.fn();
    const terminalMenu = vi.fn((key: string) => ({
      terminals: [
        {
          id: "t1",
          name: `${key} · Prove the agent round trip`,
          status: "Idle",
        },
        {
          id: "t2",
          name: `${key} · Prove the agent round trip 2`,
          status: "exited",
          base: `${key} · Prove the agent round trip`,
        },
      ],
      onNew,
      onOpen,
    }));
    board([row({})], terminalMenu);
    fireEvent.contextMenu(card("LC-1"));
    const menu = screen.getByRole("menu", { name: "LC-1 actions" });
    const rows = Array.from(menu.querySelectorAll('[role="menuitem"]'));
    expect(rows[0].textContent).toBe("New Terminal");
    expect(rows[1].getAttribute("aria-label")).toBe(
      "LC-1 · Prove the agent round trip, Idle",
    );
    // The key goes inside the ticket's own menu; the number stays whole.
    expect(rows[2].querySelector(".menu-label")?.textContent).toBe(
      "Prove the agent round trip",
    );
    expect(rows[2].querySelector(".menu-label-tail")?.textContent).toBe("2");
    expect(rows[3].textContent).toContain("Move to");
    fireEvent.click(rows[2]);
    expect(onOpen).toHaveBeenCalledWith("t2");
    fireEvent.contextMenu(card("LC-1"));
    fireEvent.click(screen.getByRole("menuitem", { name: "New Terminal" }));
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it("offers no terminal rows without a terminal menu, as in a release", () => {
    board([row({})]);
    fireEvent.contextMenu(card("LC-1"));
    expect(screen.queryByRole("menuitem", { name: "New Terminal" })).toBeNull();
  });
});
