import { describe, expect, it, vi } from "vitest";
import { ticketTerminalItems } from "./ticketTerminalMenu";
import {
  nameInTicketMenu,
  splitNumber,
  terminalStatusWords,
  ticketTerminalName,
} from "./ticketTerminals";

describe("a ticket terminal's name (copy deck term.name.ticket, .n)", () => {
  it("is the key and the title for the first", () => {
    expect(ticketTerminalName("LC-7", "Fix the drag", [])).toBe(
      "LC-7 · Fix the drag",
    );
  });

  it("takes the next free number for later ones", () => {
    const taken = ["LC-7 · Fix the drag", "LC-7 · Fix the drag 2"];
    expect(ticketTerminalName("LC-7", "Fix the drag", taken)).toBe(
      "LC-7 · Fix the drag 3",
    );
  });

  it("gives a freed name back, the lowest first", () => {
    expect(
      ticketTerminalName("LC-7", "Fix the drag", ["LC-7 · Fix the drag 2"]),
    ).toBe("LC-7 · Fix the drag");
    expect(
      ticketTerminalName("LC-7", "Fix the drag", [
        "LC-7 · Fix the drag",
        "LC-7 · Fix the drag 3",
      ]),
    ).toBe("LC-7 · Fix the drag 2");
  });

  it("ignores a renamed terminal of the same ticket", () => {
    expect(ticketTerminalName("LC-7", "Fix", ["agent"])).toBe("LC-7 · Fix");
  });
});

describe("keeping the number clear of the ellipsis", () => {
  const base = "LC-7 · Fix the drag";

  it("splits the number added to a ticket terminal's name", () => {
    expect(splitNumber("LC-7 · Fix the drag 12", base)).toEqual({
      text: base,
      number: "12",
    });
    expect(splitNumber(base, base)).toEqual({ text: base });
  });

  it("leaves a title's own number, and any other name, whole", () => {
    const node = "LC-8 · Upgrade to node 22";
    expect(splitNumber(node, node)).toEqual({ text: node });
    expect(splitNumber(`${node} 2`, node)).toEqual({ text: node, number: "2" });
    expect(splitNumber("longclaw · node 22", undefined)).toEqual({
      text: "longclaw · node 22",
    });
    expect(splitNumber("agent 2", base)).toEqual({ text: "agent 2" });
  });

  it("drops the key inside the ticket's own menu", () => {
    expect(nameInTicketMenu("LC-7 · Fix 2", "LC-7")).toBe("Fix 2");
    expect(nameInTicketMenu("agent", "LC-7")).toBe("agent");
  });
});

describe("a terminal's status in words (ticket.term.attached.aria)", () => {
  it("says an ended shell, a running command or an idle prompt", () => {
    expect(
      terminalStatusWords({
        exited: true,
        exitCode: 1,
        running: false,
        command: "zsh",
      }),
    ).toBe("exited 1");
    // No code to give: a signal ended it, or it was handed over.
    expect(
      terminalStatusWords({
        exited: true,
        exitCode: null,
        running: false,
        command: "zsh",
      }),
    ).toBe("exited");
    expect(
      terminalStatusWords({
        exited: false,
        exitCode: null,
        running: true,
        command: "npm run dev",
      }),
    ).toBe("npm run dev is running");
    expect(
      terminalStatusWords({
        exited: false,
        exitCode: null,
        running: false,
        command: "zsh",
      }),
    ).toBe("Idle");
    expect(terminalStatusWords(undefined)).toBe("Idle");
  });
});

describe("the ticket's terminal rows (scene C)", () => {
  const run = { onNew: vi.fn(), onOpen: vi.fn() };

  it("is New Terminal alone for a ticket with none", () => {
    const items = ticketTerminalItems("LC-7", { terminals: [], ...run });
    expect(items.map((item) => item.kind)).toEqual(["action"]);
    expect(items[0]).toMatchObject({ label: "New Terminal" });
  });

  it("lists the open terminals after a rule, numbered and read out whole", () => {
    const items = ticketTerminalItems(
      "LC-7",
      {
        terminals: [
          { id: "a", name: "LC-7 · Fix", status: "Idle", base: "LC-7 · Fix" },
          {
            id: "b",
            name: "LC-7 · Fix 2",
            status: "exited",
            base: "LC-7 · Fix",
          },
        ],
        ...run,
      },
      "Opens in ~/repo",
    );
    expect(items.map((item) => item.kind)).toEqual([
      "action",
      "rule",
      "action",
      "action",
      "rule",
      "note",
    ]);
    expect(items[3]).toMatchObject({
      label: "Fix",
      labelTail: "2",
      ariaLabel: "LC-7 · Fix 2, exited",
    });
    expect(items[5]).toMatchObject({ text: "Opens in ~/repo" });
    if (items[3].kind === "action") items[3].run();
    expect(run.onOpen).toHaveBeenCalledWith("b");
  });
});
