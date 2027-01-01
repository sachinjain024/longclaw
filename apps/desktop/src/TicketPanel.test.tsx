// @vitest-environment jsdom

/**
 * The panel's behaviour against a stubbed storage layer.
 *
 * These cover what the manual acceptance scenario can only assert with prose:
 * that the human's own tick is never dressed as an agent's, that a change landing
 * on an open draft raises the conflict instead of quietly winning, and that the
 * header says which bytes are on screen.
 */

import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalMark } from "./acknowledgement";
import { resetMutations } from "./mutations";
import { NO_PROPERTIES, startOfDay } from "./properties";
import { TicketPanel } from "./TicketPanel";
import { ToastStack } from "./WriteFeedback";
import type {
  ActivityEvent,
  Attachment,
  ChecklistItem,
  Label,
  OrphanAttachment,
  PropertiesConfig,
  TicketDetail,
  TicketReference,
  WriteResult,
} from "./types";

vi.mock("./api", () => ({
  readTicket: vi.fn(),
  editTicket: vi.fn(),
  openTicketFile: vi.fn(),
  openAttachment: vi.fn(),
  revealAttachment: vi.fn(),
  reattachAttachment: vi.fn(),
  chooseReference: vi.fn(),
  addChosenReference: vi.fn(),
  openReference: vi.fn(),
  revealReference: vi.fn(),
  attachSource: vi.fn(),
  chooseFilesToAttach: vi.fn(),
}));

const {
  addChosenReference,
  chooseReference,
  openReference,
  revealReference,
  attachSource,
  chooseFilesToAttach,
  editTicket,
  openAttachment,
  openTicketFile,
  readTicket,
  reattachAttachment,
  revealAttachment,
} = await import("./api");
const readTicketMock = vi.mocked(readTicket);
const editTicketMock = vi.mocked(editTicket);
const openTicketFileMock = vi.mocked(openTicketFile);
const openAttachmentMock = vi.mocked(openAttachment);
const revealAttachmentMock = vi.mocked(revealAttachment);
const reattachAttachmentMock = vi.mocked(reattachAttachment);
const attachSourceMock = vi.mocked(attachSource);
const chooseReferenceMock = vi.mocked(chooseReference);
const addChosenReferenceMock = vi.mocked(addChosenReference);
const openReferenceMock = vi.mocked(openReference);
const revealReferenceMock = vi.mocked(revealReference);
const chooseFilesToAttachMock = vi.mocked(chooseFilesToAttach);

const NOW = Date.parse("2026-07-30T12:00:00Z");

/**
 * What the store hands the panel when the watcher reports a change — the other
 * half of a reload signal. The acknowledgement is per-attribution now, so a
 * checklist tick has to arrive with an actor to be dressed as anybody's.
 */
function externalTick(
  actorType: ExternalMark["actorType"] = "agent",
): ExternalMark {
  return {
    actorType,
    actorLabel: actorType === "agent" ? "Claude Code" : "actor unknown",
    at: NOW,
  };
}

function agentEvent(): ActivityEvent {
  return {
    id: "evt_agent",
    kind: "update",
    occurredAt: "2026-07-30T11:59:00Z",
    actor: { type: "agent", id: "claude-code", name: "Claude Code" },
    changes: [{ field: "status", from: "todo", to: "in_progress" }],
    body: "### Claude Code updated this ticket\n\nTicked the first task.",
  };
}

function humanEvent(): ActivityEvent {
  return {
    id: "evt_human",
    kind: "comment",
    occurredAt: "2026-07-30T11:58:00Z",
    actor: { type: "human", id: "local" },
    changes: [],
    body: "### You commented\n\nStarting on this.",
  };
}

function detail(options?: {
  key?: string;
  contentHash?: string;
  title?: string;
  description?: string;
  labels?: string[];
  checklist?: ChecklistItem[];
  activity?: ActivityEvent[];
  /** The registry, and the two broken states the read reports (LC-206). */
  attachments?: Attachment[];
  missingAttachments?: string[];
  orphanAttachments?: OrphanAttachment[];
  unopenableAttachments?: string[];
  outsideReferences?: string[];
  references?: TicketReference[];
  /** The four opt-in properties, as raw as a ticket carries them (LC-227). */
  properties?: Partial<
    Pick<TicketDetail["ticket"] & object, "type" | "due" | "start" | "estimate">
  >;
}): TicketDetail {
  const key = options?.key ?? "LC-1";
  return {
    key,
    relativePath: `.longclaw/tickets/${key}/ticket.md`,
    contentHash: options?.contentHash ?? "hash-1",
    byteLength: 400,
    readOnly: false,
    raw: "",
    rawTruncated: false,
    missingAttachments: options?.missingAttachments ?? [],
    orphanAttachments: options?.orphanAttachments ?? [],
    missingReferences: [],
    unopenableAttachments: options?.unopenableAttachments ?? [],
    outsideReferences: options?.outsideReferences ?? [],
    ticket: {
      id: "019c8c7e",
      key,
      title: options?.title ?? "Prove the agent round trip",
      status: "todo",
      priority: "p2",
      labels: options?.labels ?? [],
      ...options?.properties,
      createdAt: "2026-07-30T11:00:00Z",
      updatedAt: "2026-07-30T11:59:00Z",
      description:
        options?.description ?? "Check whether the round trip holds.",
      checklist: options?.checklist ?? [
        { id: "ck_1", text: "Let an agent read this ticket", checked: false },
        { id: "ck_2", text: "Review what it changed", checked: false },
      ],
      attachments: options?.attachments ?? [],
      references: options?.references ?? [],
      activity: options?.activity ?? [humanEvent()],
      historyIncomplete: false,
      unknownKeys: [],
      recordDiagnostics: [],
    },
  };
}

function degradedDetail(options?: {
  readOnly?: boolean;
  raw?: string;
  message?: string;
  line?: number;
}): TicketDetail {
  return {
    key: "LC-1",
    relativePath: ".longclaw/tickets/LC-1/ticket.md",
    contentHash: "hash-degraded",
    byteLength: options?.raw?.length ?? 120,
    readOnly: options?.readOnly ?? false,
    raw:
      options?.raw ??
      "---\nkey: LC-1\nschema_version: 99\n---\n# Future ticket\n",
    rawTruncated: false,
    missingAttachments: [],
    orphanAttachments: [],
    missingReferences: [],
    outsideReferences: [],
    unopenableAttachments: [],
    diagnostic: {
      code: options?.readOnly ? "unsupported_version" : "parse_failed",
      message:
        options?.message ??
        (options?.readOnly
          ? "Ticket schema version 99 is newer than this build supports"
          : "Frontmatter is missing a required title"),
      line: options?.line,
    },
  };
}

function writeResult(): WriteResult {
  return {
    ticket: {
      state: "indexed",
      key: "LC-1",
      id: "019c8c7e",
      title: "Prove the agent round trip",
      status: "todo",
      priority: "p2",
      labels: [],
      createdAt: "2026-07-30T11:00:00Z",
      updatedAt: "2026-07-30T12:00:00Z",
      checkedCount: 1,
      checklistCount: 2,
      commentCount: 0,
      attachmentCount: 0,
      contentHash: "hash-2",
      relativePath: ".longclaw/tickets/LC-1/ticket.md",
    },
    generation: 2,
    changes: [],
  };
}

const noop = () => {};
const failOnError = (error: { message: string }) => {
  throw new Error(`unexpected error: ${error.message}`);
};

/** The project root as the header shows it: tilde-abbreviated, for display. */
const PROJECT_PATH = "~/dev/longclaw";

/** What `longclaw.yaml` defines in these tests. Tickets carry only the slugs. */
const DEFINITIONS: Record<string, Label> = {
  backend: { name: "Backend", color: "blue" },
  reliability: { name: "Reliability", color: "amber" },
};

function panel(props?: {
  ticketKey?: string;
  reloadSignal?: number;
  removedSignal?: number;
  onClose?: () => void;
  archived?: boolean;
  /** What a degraded row tells the panel before its own read comes back. */
  degradedPath?: string;
  shortcutsActive?: boolean;
  /**
   * The unreviewed external change, as `App.tsx:1586` hands it over. A reload
   * signal is only half of what the watcher produces — the store writes the mark
   * on the same event — and the acknowledgement is the half that says *who*, so
   * a test raising the signal alone is describing something the app never does.
   */
  mark?: ExternalMark;
  /** What the project has turned on. Off by default: most cases predate them. */
  properties?: PropertiesConfig;
  onArchive?: (archived: boolean) => void;
  onWrite?: (result: WriteResult) => void;
  onReparsed?: () => void;
  /** Mounted behind another tab (LC-291a 3.4). */
  hidden?: boolean;
  /** Beside a terminal (LC-291a 3.4). */
  docked?: boolean;
  dockCloseActive?: boolean;
}) {
  return (
    <TicketPanel
      hidden={props?.hidden}
      docked={props?.docked}
      dockCloseActive={props?.dockCloseActive}
      projectId="project-1"
      ticketKey={props?.ticketKey ?? "LC-1"}
      projectPath={PROJECT_PATH}
      labels={DEFINITIONS}
      properties={props?.properties ?? NO_PROPERTIES}
      mark={props?.mark}
      reloadSignal={props?.reloadSignal ?? 0}
      removedSignal={props?.removedSignal ?? 0}
      now={NOW}
      today={startOfDay(NOW).getTime()}
      archived={props?.archived ?? false}
      degradedPath={props?.degradedPath}
      shortcutsActive={props?.shortcutsActive ?? true}
      onClose={props?.onClose ?? noop}
      onArchive={props?.onArchive ?? noop}
      onWrite={props?.onWrite ?? noop}
      onReparsed={props?.onReparsed ?? noop}
      onError={failOnError}
    />
  );
}

/** The panel plus the toast surface its destructive-adjacent writes raise. */
function surface(props?: {
  reloadSignal?: number;
  removedSignal?: number;
  mark?: ExternalMark;
  onWrite?: (result: WriteResult) => void;
  onReparsed?: () => void;
}) {
  return (
    <>
      {panel(props)}
      <ToastStack />
    </>
  );
}

/** The panel's meta rows are menus now, so a change is opened and picked. */
function metaTrigger(field: "Status" | "Priority" | "Labels"): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`^${field}: `) });
}

/** The panel, once the file it is reading has arrived. */
function ready() {
  return screen.findByRole("button", { name: /^Status: / });
}

/**
 * Opens a meta menu and picks a row, with nothing awaited in between: an
 * optimistic value is only observable before the write's promise settles.
 */
function pick(field: "Status" | "Priority", option: string) {
  fireEvent.click(metaTrigger(field));
  fireEvent.click(screen.getByRole("menuitemradio", { name: option }));
}

/** The labels menu ticks rather than picks, so it stays open between rows. */
function tick(option: string) {
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: option }));
}

function checklistRow(text: string): HTMLElement {
  const row = screen.getByText(text).closest("li");
  if (!row) throw new Error(`no checklist row for ${text}`);
  return row;
}

/** The mono count a heading carries, where that heading is a tab (LC-211). */
function tabCount(tab: "Activity" | "Comments"): string | undefined {
  return (
    screen
      .getByRole("tab", { name: new RegExp(`^${tab}`) })
      .querySelector(".section-count")?.textContent ?? undefined
  );
}

beforeEach(() => {
  resetMutations();
  readTicketMock.mockReset();
  editTicketMock.mockReset();
  openTicketFileMock.mockReset();
  openTicketFileMock.mockResolvedValue(undefined);
  openAttachmentMock.mockReset();
  openAttachmentMock.mockResolvedValue(undefined);
  revealAttachmentMock.mockReset();
  revealAttachmentMock.mockResolvedValue(undefined);
  attachSourceMock.mockReset();
  chooseReferenceMock.mockReset();
  addChosenReferenceMock.mockReset();
  openReferenceMock.mockReset();
  openReferenceMock.mockResolvedValue(undefined);
  revealReferenceMock.mockReset();
  revealReferenceMock.mockResolvedValue(undefined);
  chooseFilesToAttachMock.mockReset();
  readTicketMock.mockResolvedValue(detail());
});

afterEach(cleanup);
// jsdom does not define it, and the app's calls are guarded for that reason
// (`addRow.ts`). A test that installs one hands the next suite a stub that lies
// about what this environment can do, so it goes back afterwards.
afterEach(() => {
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

describe("who a checklist tick belongs to", () => {
  /**
   * LC-220. `states.md:62` names **check** as one of the mutations that raises
   * **Undo ⌘Z**, and it was the one that could never run: a checkbox is an
   * `<input>`, the guard asked for `input` whole, and clicking a box leaves
   * focus on it. The most-offered undo in the app, dead on the most common
   * gesture in the panel.
   */
  it("reaches undo from ⌘Z with focus still on the box that was ticked", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());

    const box = await screen.findByLabelText("Review what it changed");
    box.focus();
    fireEvent.click(box);
    await screen.findByText("LC-1 checked · Review what it changed");

    fireEvent.keyDown(box, { key: "z", metaKey: true });

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: { checklist: [{ itemId: "ck_2", checked: false }] },
    });
  });

  it("shows the human's own tick as an ordinary checked box", async () => {
    const ticked = [
      { id: "ck_1", text: "Let an agent read this ticket", checked: true },
      { id: "ck_2", text: "Review what it changed", checked: false },
    ];
    readTicketMock
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(
        detail({ contentHash: "hash-2", checklist: ticked }),
      );
    editTicketMock.mockResolvedValue(writeResult());
    render(panel());

    const box = await screen.findByLabelText("Let an agent read this ticket");
    fireEvent.click(box);

    await waitFor(() => expect(readTicketMock).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        checklistRow("Let an agent read this ticket").className,
      ).not.toContain("acknowledged"),
    );
    expect(screen.queryByText("❯ just now")).toBeNull();
  });

  it("shows a tick that arrived from disk as the agent's", async () => {
    const ticked = [
      { id: "ck_1", text: "Let an agent read this ticket", checked: true },
      { id: "ck_2", text: "Review what it changed", checked: false },
    ];
    readTicketMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce(
      detail({
        contentHash: "hash-2",
        checklist: ticked,
        activity: [humanEvent(), agentEvent()],
      }),
    );
    const view = render(panel());
    await screen.findByLabelText("Let an agent read this ticket");

    // The watcher reported a change to this ticket.
    view.rerender(panel({ reloadSignal: 7, mark: externalTick() }));

    await waitFor(() =>
      expect(checklistRow("Let an agent read this ticket").className).toContain(
        "acknowledged",
      ),
    );
    expect(checklistRow("Let an agent read this ticket").className).toContain(
      "acknowledged-agent",
    );
    expect(screen.getByText("❯ just now")).toBeTruthy();
    // Nothing was written to reach that state.
    expect(editTicketMock).not.toHaveBeenCalled();
  });

  /**
   * D-62's second half. The panel raises a warn banner for a change nothing
   * claimed, and then dressed the rows that change ticked — and the fraction and
   * the meter beside them — in agent green underneath it, because the rows come
   * from a before/after diff of the checklist that never sees an actor. One
   * surface, both vocabularies, which is the finding verbatim (LC-148).
   */
  it("never lends the agent's green to a tick nothing claimed", async () => {
    const ticked = [
      { id: "ck_1", text: "Let an agent read this ticket", checked: true },
      { id: "ck_2", text: "Review what it changed", checked: false },
    ];
    readTicketMock
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(
        detail({ contentHash: "hash-2", checklist: ticked }),
      );
    const view = render(panel());
    await screen.findByLabelText("Let an agent read this ticket");

    view.rerender(panel({ reloadSignal: 7, mark: externalTick("unknown") }));

    const row = () => checklistRow("Let an agent read this ticket");
    await waitFor(() => expect(row().className).toContain("acknowledged"));
    expect(row().className).toContain("acknowledged-unknown");
    expect(row().className).not.toContain("acknowledged-agent");
    // The trailing note carries the actor's own glyph, not the agent's chevron.
    expect(screen.getByText("⚠ just now")).toBeTruthy();
    expect(screen.queryByText("❯ just now")).toBeNull();

    // And the two surfaces the tick also colours, which read the same mark.
    const count = document.querySelector(".section-count.acknowledged");
    expect(count?.className).toContain("acknowledged-unknown");
    expect(
      document.querySelector(".panel-progress.acknowledged")?.className,
    ).toContain("acknowledged-unknown");

    // The banner above them says it in full: this surface has room for the
    // sentence the card had to abbreviate (LC-147).
    expect(document.querySelector(".panel-acknowledgement")?.textContent).toBe(
      "⚠ file changed on disk — actor unknown · just now",
    );
  });
});

/**
 * D-3D. The cards have carried this meter since the board shipped; the panel —
 * the surface the checklist is actually worked in — had the fraction alone,
 * pushed to the far edge of a 560px row.
 */
describe("the checklist meter in the panel", () => {
  const meter = () =>
    document.querySelector<HTMLElement>(".panel-progress > i");

  it("fills to the fraction beside it, and moves as a box is ticked", async () => {
    readTicketMock.mockResolvedValue(
      detail({
        checklist: [
          { id: "ck_1", text: "One", checked: true },
          { id: "ck_2", text: "Two", checked: false },
          { id: "ck_3", text: "Three", checked: false },
          { id: "ck_4", text: "Four", checked: false },
        ],
      }),
    );
    editTicketMock.mockReturnValue(new Promise<WriteResult>(() => {}));
    render(panel());
    await screen.findByLabelText("Two");

    expect(screen.getByText("1/4")).toBeTruthy();
    expect(meter()?.style.width).toBe("25%");

    // Optimistic, like the tick itself: it reads the same value the fraction
    // does, so it cannot disagree with it while a write is out.
    fireEvent.click(screen.getByLabelText("Two"));

    expect(screen.getByText("2/4")).toBeTruthy();
    expect(meter()?.style.width).toBe("50%");
  });

  it("wears the agent's accent while a row is acknowledged, and is not read aloud", async () => {
    const ticked = [
      { id: "ck_1", text: "Let an agent read this ticket", checked: true },
      { id: "ck_2", text: "Review what it changed", checked: false },
    ];
    readTicketMock
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(
        detail({ contentHash: "hash-2", checklist: ticked }),
      );
    const view = render(panel());
    await screen.findByLabelText("Let an agent read this ticket");

    const bar = () => document.querySelector(".panel-progress");
    expect(bar()?.className).not.toContain("acknowledged");
    // The fraction beside it says the same thing in words.
    expect(bar()?.getAttribute("aria-hidden")).toBe("true");

    view.rerender(panel({ reloadSignal: 7, mark: externalTick() }));

    await waitFor(() => expect(bar()?.className).toContain("acknowledged"));
    // The accent is the attribution's, not a default (LC-148).
    expect(bar()?.className).toContain("acknowledged-agent");
  });

  it("draws no meter for a ticket with no checklist", async () => {
    readTicketMock.mockResolvedValue(detail({ checklist: [] }));
    render(panel());
    await screen.findByLabelText("Add a checklist item");

    expect(document.querySelector(".panel-progress")).toBeNull();
  });
});

/**
 * Rearranging the list (LC-185). Both gestures write the same edit, so what is
 * asserted here is the *anchor* each one picks — the row the moved one now
 * follows — because that is the whole of what the file will settle, and an index
 * off by one is a row that lands beside where it was let go rather than in it.
 */
describe("rearranging the checklist (LC-185)", () => {
  const three: ChecklistItem[] = [
    { id: "ck_1", text: "First", checked: false },
    { id: "ck_2", text: "Second", checked: false },
    { id: "ck_3", text: "Third", checked: false },
  ];

  /** The rows as they read, top to bottom. */
  function order(): string[] {
    return [...document.querySelectorAll(".checklist-row label span")].map(
      (node) => node.textContent ?? "",
    );
  }

  /**
   * A drag from one row to an edge of another. jsdom lays nothing out and has
   * no `DragEvent`, so the target's box and the pointer are both stated — the
   * same shape `IssueList.test.tsx` uses.
   */
  function dragOnto(from: string, onto: string, edge: "above" | "below") {
    const target = checklistRow(onto);
    target.getBoundingClientRect = () =>
      ({ top: 0, bottom: 20, height: 20 }) as DOMRect;
    fireEvent.dragStart(checklistRow(from));
    for (const type of ["dragOver", "drop"] as const) {
      const event = createEvent[type](target);
      Object.defineProperty(event, "clientY", {
        value: edge === "below" ? 15 : 5,
      });
      fireEvent(target, event);
    }
  }

  beforeEach(() => {
    readTicketMock.mockResolvedValue(detail({ checklist: three }));
    editTicketMock.mockResolvedValue(writeResult());
  });

  it("writes the row a drop landed under, and shows the new order at once", async () => {
    render(surface());
    await screen.findByLabelText("First");

    dragOnto("First", "Third", "below");

    // Before any write has come back: the panel is showing the human's order.
    expect(order()).toEqual(["Second", "Third", "First"]);
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toMatchObject({
      edit: { moveChecklistItem: { itemId: "ck_1", after: "ck_3" } },
    });
  });

  it("reads the top edge of the first row as the top of the list", async () => {
    render(surface());
    await screen.findByLabelText("Third");

    dragOnto("Third", "First", "above");

    expect(order()).toEqual(["Third", "First", "Second"]);
    await waitFor(() =>
      expect(editTicketMock.mock.calls[0][0]).toMatchObject({
        edit: { moveChecklistItem: { itemId: "ck_3", after: null } },
      }),
    );
  });

  it("writes nothing for a row let go where it already was", async () => {
    render(surface());
    await screen.findByLabelText("Second");

    dragOnto("Second", "Second", "below");
    dragOnto("Second", "First", "below");

    expect(order()).toEqual(["First", "Second", "Third"]);
    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("moves a row one place on ⌥↓ and keeps the row focused", async () => {
    render(surface());
    const box = await screen.findByLabelText("First");
    box.focus();

    fireEvent.keyDown(box, { key: "ArrowDown", altKey: true });

    expect(order()).toEqual(["Second", "First", "Third"]);
    expect(document.activeElement).toBe(screen.getByLabelText("First"));
    await waitFor(() =>
      expect(editTicketMock.mock.calls[0][0]).toMatchObject({
        edit: { moveChecklistItem: { itemId: "ck_1", after: "ck_2" } },
      }),
    );
  });

  /**
   * A second press while the first write is still out is dropped, not queued —
   * `save` refuses to start a write against a hash another is already using.
   * What matters is that dropping it is *quiet and whole*: one write goes out,
   * the list reads the order that write made, and nothing is left claiming a
   * place the file does not hold. Holding the key down is V0's limit here.
   */
  it("drops a second press made while the first write is still out", async () => {
    let land: (result: WriteResult) => void = () => {};
    editTicketMock.mockReturnValueOnce(
      new Promise<WriteResult>((settle) => {
        land = settle;
      }),
    );
    render(surface());
    const box = await screen.findByLabelText("First");

    fireEvent.keyDown(box, { key: "ArrowDown", altKey: true });
    expect(order()).toEqual(["Second", "First", "Third"]);
    fireEvent.keyDown(screen.getByLabelText("First"), {
      key: "ArrowDown",
      altKey: true,
    });

    expect(editTicketMock).toHaveBeenCalledTimes(1);
    land(writeResult());
    await waitFor(() => expect(readTicketMock).toHaveBeenCalledTimes(2));
    // The file's own order, once it answers — not a second move nobody wrote.
    expect(order()).toEqual(["First", "Second", "Third"]);
  });

  it("has nowhere to send the first row on ⌥↑, and writes nothing", async () => {
    render(surface());
    const box = await screen.findByLabelText("First");

    fireEvent.keyDown(box, { key: "ArrowUp", altKey: true });

    expect(order()).toEqual(["First", "Second", "Third"]);
    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("leaves the arrow keys to the page when they are pressed alone", async () => {
    render(surface());
    const box = await screen.findByLabelText("First");

    fireEvent.keyDown(box, { key: "ArrowDown" });

    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("takes a move back under the row it came from", async () => {
    render(surface());
    await screen.findByLabelText("First");

    dragOnto("First", "Third", "below");
    await screen.findByText("LC-1 moved · First");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: { moveChecklistItem: { itemId: "ck_1", after: null } },
    });
  });

  /**
   * A task an agent appended as plain Markdown has no id, so no row can name it
   * as the one it landed under. The list waits for the adoption the next write
   * performs rather than offering a gesture half of whose landings it could not
   * write down.
   */
  it("does not reorder a list holding a task with no id", async () => {
    readTicketMock.mockResolvedValue(
      detail({
        checklist: [
          { id: "ck_1", text: "First", checked: false },
          { text: "Appended by an agent", checked: false },
        ],
      }),
    );
    render(surface());
    const box = await screen.findByLabelText("First");

    fireEvent.keyDown(box, { key: "ArrowDown", altKey: true });
    dragOnto("First", "Appended by an agent", "below");

    expect(order()).toEqual(["First", "Appended by an agent"]);
    expect(editTicketMock).not.toHaveBeenCalled();
    expect(checklistRow("First").getAttribute("draggable")).toBe("false");
    // And nothing advertises the gesture, on hover or on focus: a grip that
    // appeared and then did nothing is worse than no grip.
    expect(document.querySelector(".row-grip")).toBeNull();
  });
});

/**
 * Rewording and removing a row (LC-215). The two gestures the checklist was
 * missing: until now a typo was fixed by deleting the ticket's line in the file
 * by hand, and a row added in error stayed on the list for good.
 */
describe("editing and removing a checklist row (LC-215)", () => {
  function edit(text: string) {
    fireEvent.click(screen.getByRole("button", { name: `Edit ${text}` }));
    return screen.getByRole("textbox", { name: `Edit ${text}` });
  }

  beforeEach(() => {
    editTicketMock.mockResolvedValue(writeResult());
  });

  it("writes the new wording, keyed by the id the row keeps", async () => {
    render(surface());
    await screen.findByLabelText("Let an agent read this ticket");

    const field = edit("Let an agent read this ticket");
    fireEvent.change(field, { target: { value: "Let an agent read it" } });
    fireEvent.submit(field.closest("form")!);

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toMatchObject({
      edit: {
        editChecklistItem: { itemId: "ck_1", text: "Let an agent read it" },
      },
    });
  });

  it("takes the rewording back through the ordinary write path", async () => {
    render(surface());
    await screen.findByLabelText("Let an agent read this ticket");

    const field = edit("Let an agent read this ticket");
    fireEvent.change(field, { target: { value: "Let an agent read it" } });
    fireEvent.submit(field.closest("form")!);
    await screen.findByText(/LC-1 reworded/);
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: {
        editChecklistItem: {
          itemId: "ck_1",
          text: "Let an agent read this ticket",
        },
      },
    });
  });

  /**
   * Committing moves focus off the field, so the blur arrives after the submit
   * that caused it. Both are ways of leaving the field and only one of them is
   * a write.
   */
  it("writes once when the commit is followed by the blur it caused", async () => {
    render(surface());
    await screen.findByLabelText("Let an agent read this ticket");

    const field = edit("Let an agent read this ticket");
    fireEvent.change(field, { target: { value: "Let an agent read it" } });
    fireEvent.submit(field.closest("form")!);
    fireEvent.blur(field);

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock).toHaveBeenCalledTimes(1);
  });

  it("leaves the row alone when the field is closed with Escape", async () => {
    render(surface());
    await screen.findByLabelText("Let an agent read this ticket");

    const field = edit("Let an agent read this ticket");
    fireEvent.change(field, { target: { value: "Something else" } });
    fireEvent.keyDown(field, { key: "Escape" });

    expect(editTicketMock).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Let an agent read this ticket")).toBeTruthy();
  });

  it("writes nothing for a field committed with the text it opened on", async () => {
    render(surface());
    await screen.findByLabelText("Let an agent read this ticket");

    const field = edit("Let an agent read this ticket");
    fireEvent.submit(field.closest("form")!);

    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("removes a row and offers the row itself back, in the place it sat", async () => {
    render(surface());
    await screen.findByLabelText("Review what it changed");

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Review what it changed" }),
    );

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toMatchObject({
      edit: { removeChecklistItem: "ck_2" },
    });
    await screen.findByText(/LC-1 removed · Review what it changed/);

    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    // The row it followed, not an index: what comes back has to land where it
    // was, and by the time this runs the list may have grown a row.
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: {
        restoreChecklistItem: {
          text: "Review what it changed",
          after: "ck_1",
          checked: false,
        },
      },
    });
  });

  /**
   * Closing the field unmounts what holds focus, and focus that lands on
   * nothing lands on `<body>` — the end of the keyboard's path through the
   * list.
   */
  it("puts focus back on the row's own button after a commit", async () => {
    render(surface());
    await screen.findByLabelText("Let an agent read this ticket");

    const field = edit("Let an agent read this ticket");
    fireEvent.change(field, { target: { value: "Let an agent read it" } });
    fireEvent.submit(field.closest("form")!);

    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Edit Let an agent read this ticket",
      ),
    );
  });

  it("puts focus on the add-row after a removal, not on the floor", async () => {
    render(surface());
    await screen.findByLabelText("Review what it changed");

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Review what it changed" }),
    );

    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Add a checklist item",
    );
  });

  /**
   * LC-220. The add-row the removal hands focus to is a field, and `⌘Z` used to
   * stand down for any focused field — so the one gesture in the panel that
   * *moves* the caret into a box was also the one whose Undo the key could not
   * reach. Nothing has been typed there, so the offer on screen is the only
   * undo in play.
   */
  it("still reaches undo from ⌘Z with the caret parked in the add-row", async () => {
    render(surface());
    await screen.findByLabelText("Review what it changed");

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Review what it changed" }),
    );
    await screen.findByText(/LC-1 removed · Review what it changed/);

    fireEvent.keyDown(screen.getByLabelText("Add a checklist item"), {
      key: "z",
      metaKey: true,
    });

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: {
        restoreChecklistItem: {
          text: "Review what it changed",
          after: "ck_1",
          checked: false,
        },
      },
    });
  });

  /**
   * A restore names the row it followed. An agent's plain Markdown task has no
   * id to be named by, so a removal under one cannot say where the row goes
   * back — and "top of the list" would be a place it never was.
   */
  it("removes without offering undo when the row above cannot be named", async () => {
    readTicketMock.mockResolvedValue(
      detail({
        checklist: [
          { text: "Appended by an agent", checked: false },
          { id: "ck_2", text: "Review what it changed", checked: false },
        ],
      }),
    );
    render(surface());
    await screen.findByLabelText("Review what it changed");

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Review what it changed" }),
    );

    await screen.findByText(/LC-1 removed · Review what it changed/);
    expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
  });

  it("names no neighbour when the row that went was the first one", async () => {
    render(surface());
    await screen.findByLabelText("Let an agent read this ticket");

    fireEvent.click(
      screen.getByRole("button", {
        name: "Remove Let an agent read this ticket",
      }),
    );
    await screen.findByText(/LC-1 removed/);
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: { restoreChecklistItem: { after: null } },
    });
  });

  it("restores a checked row as checked", async () => {
    readTicketMock.mockResolvedValue(
      detail({
        checklist: [
          { id: "ck_1", text: "Let an agent read this ticket", checked: false },
          { id: "ck_2", text: "Review what it changed", checked: true },
        ],
      }),
    );
    render(surface());
    await screen.findByLabelText("Review what it changed");

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Review what it changed" }),
    );
    await screen.findByText(/LC-1 removed/);
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: { restoreChecklistItem: { checked: true } },
    });
  });

  /**
   * An item an agent appended as a plain Markdown task has no id until the next
   * app write adopts it, and neither gesture can name a row it cannot address.
   */
  it("offers neither gesture on a row the file has not minted an id for", async () => {
    readTicketMock.mockResolvedValue(
      detail({
        checklist: [
          { id: "ck_1", text: "Let an agent read this ticket", checked: false },
          { text: "Appended by an agent", checked: false },
        ],
      }),
    );
    render(surface());
    await screen.findByLabelText("Appended by an agent");

    expect(
      screen.queryByRole("button", { name: "Edit Appended by an agent" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Remove Appended by an agent" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "Edit Let an agent read this ticket",
      }),
    ).toBeTruthy();
  });
});

/**
 * Activity and Comments as two tabs over one record (LC-211). Comments used to
 * be entries in the merged stream, where a run of agent status changes buried
 * the one thing a person wrote.
 */
describe("the activity and comments tabs (LC-211)", () => {
  function tab(name: "Activity" | "Comments") {
    return screen.getByRole("tab", { name: new RegExp(`^${name}`) });
  }

  /**
   * Comments opens and Activity is the tab beside it: the conversation is what
   * a ticket is usually opened for, and the record is one click away rather
   * than gone. The composer belongs to the section rather than to either tab,
   * so it is under both either way.
   */
  it("opens on Comments, with Activity first and one click away", async () => {
    render(surface());
    await ready();

    expect(tab("Comments").getAttribute("aria-selected")).toBe("true");
    expect(tab("Activity").getAttribute("aria-selected")).toBe("false");
    // First in the DOM, so it is first in the reading order and first by Tab.
    const names = [...document.querySelectorAll('[role="tab"]')].map((one) =>
      one.textContent?.replace(/\d+$/, ""),
    );
    expect(names).toEqual(["Activity", "Comments"]);
    expect(screen.getByLabelText("Comment")).toBeTruthy();
  });

  it("keeps every entry under Activity, with a comment as one line", async () => {
    readTicketMock.mockResolvedValue(
      detail({ activity: [humanEvent(), agentEvent()] }),
    );
    render(surface());
    await ready();
    fireEvent.click(tab("Activity"));

    // Both records are here — the change in full, the comment as the line that
    // says one happened, which is what a log of what happened owes it.
    expect(screen.getByText(/In Progress/)).toBeTruthy();
    expect(screen.getByText("commented")).toBeTruthy();
    // And not its body: that is what the other tab is for.
    expect(screen.queryByText("Starting on this.")).toBeNull();
    expect(tabCount("Activity")).toBe("2");
  });

  it("shows the comment bodies under Comments and nothing else", async () => {
    readTicketMock.mockResolvedValue(
      detail({ activity: [humanEvent(), agentEvent()] }),
    );
    render(surface());
    await ready();

    // The person's words, in full — this is the tab the panel opens on.
    expect(screen.getByText("Starting on this.")).toBeTruthy();
    // The agent's status change is not a comment and is not here.
    expect(screen.queryByText(/In Progress/)).toBeNull();
    expect(tabCount("Comments")).toBe("1");
  });

  it("keeps the composer under both tabs", async () => {
    render(surface());
    await ready();

    fireEvent.click(tab("Activity"));

    expect(screen.getByLabelText("Comment")).toBeTruthy();
  });

  it("keeps a typed draft across a trip through the other tab", async () => {
    render(surface());
    await ready();

    fireEvent.change(screen.getByLabelText("Comment"), {
      target: { value: "Halfway through a thought" },
    });
    fireEvent.click(tab("Activity"));
    fireEvent.click(tab("Comments"));

    expect(
      (screen.getByLabelText("Comment") as HTMLTextAreaElement).value,
    ).toBe("Halfway through a thought");
  });

  /**
   * A comment on its way to the file is on screen before the file has it, so it
   * has to be on screen under whichever tab is open — a count that named an
   * entry the reader cannot see is the argument LC-109 settled.
   */
  it("shows the posting comment under Activity, as the line it will become", async () => {
    editTicketMock.mockReturnValue(new Promise<WriteResult>(() => {}));
    render(surface());
    await ready();

    const field = screen.getByLabelText("Comment");
    fireEvent.change(field, { target: { value: "Posting under Activity." } });
    fireEvent.keyDown(field, { key: "Enter", metaKey: true });
    fireEvent.click(tab("Activity"));

    const pending = document.querySelector(".timeline-entry.pending");
    expect(pending).toBeTruthy();
    // Compact, like every other comment on this tab — drawn with its body it
    // would stand full-height among one-liners and then collapse into one the
    // moment the file came back.
    expect(pending?.className).toContain("change");
    expect(pending?.textContent).not.toContain("Posting under Activity.");
    expect(tabCount("Activity")).toBe("2");
    expect(tabCount("Comments")).toBe("2");
  });

  it("moves between the tabs with the arrow keys", async () => {
    render(surface());
    await ready();

    tab("Comments").focus();
    fireEvent.keyDown(tab("Comments"), { key: "ArrowLeft" });

    expect(tab("Activity").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("Activity"));

    fireEvent.keyDown(tab("Activity"), { key: "ArrowRight" });
    expect(tab("Comments").getAttribute("aria-selected")).toBe("true");
  });

  /**
   * One Tab stop for the pair, which is what a tablist is: the selected tab
   * carries it and the arrows move between them (`keyboard-focus-map.md:11-12`).
   */
  it("puts one Tab stop on the pair rather than one on each", async () => {
    render(surface());
    await ready();

    expect(tab("Comments").getAttribute("tabindex")).toBe("0");
    expect(tab("Activity").getAttribute("tabindex")).toBe("-1");
  });

  /**
   * "Inside the comments section, user should be able to write markdown
   * content" (LC-211). The timeline has always rendered a comment as Markdown;
   * nothing on the way in said so until the composer got the six buttons the
   * description editor has.
   */
  it("offers the formatting buttons under the composer, always reachable", async () => {
    render(surface());
    await ready();

    const toolbar = document.querySelector(".composer-toolbar");
    expect(toolbar).toBeTruthy();
    // Mounted whether or not the field has focus. It is quiet until the
    // composer is in use, and that is the stylesheet's job — a group that
    // unmounted on blur would be one Tab could never enter, because the blur
    // that would carry focus into it takes the group off the page first.
    // The six formatting buttons, then Attach after its hairline (LC-206).
    expect(toolbar?.querySelectorAll("button")).toHaveLength(7);
    expect(
      toolbar
        ?.querySelector('button[tabindex="0"]')
        ?.getAttribute("aria-label"),
    ).toBe("Bold");
  });

  it("wraps the composer's selection rather than the rest of the draft", async () => {
    render(surface());
    await ready();

    const field = screen.getByLabelText("Comment") as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: "make this bold please" } });
    field.setSelectionRange(10, 14);
    fireEvent.focus(field);
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));

    expect(
      (screen.getByLabelText("Comment") as HTMLTextAreaElement).value,
    ).toBe("make this **bold** please");
  });

  it("posts what the toolbar wrote", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    const field = screen.getByLabelText("Comment") as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: "todo" } });
    field.setSelectionRange(0, 4);
    fireEvent.focus(field);
    fireEvent.click(screen.getByRole("button", { name: "Task list" }));
    fireEvent.keyDown(screen.getByLabelText("Comment"), {
      key: "Enter",
      metaKey: true,
    });

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0].edit).toEqual({
      comment: "- [ ] todo",
    });
  });

  it("says the ticket's history is incomplete under Activity, where the record is", async () => {
    const incomplete = detail();
    incomplete.ticket!.historyIncomplete = true;
    readTicketMock.mockResolvedValue(incomplete);
    render(surface());
    await ready();

    expect(screen.queryByText(/history is incomplete/)).toBeNull();
    fireEvent.click(tab("Activity"));
    expect(screen.getByText(/history is incomplete/)).toBeTruthy();
  });
});

describe("a change that lands while a draft is open", () => {
  async function withDirtyTitleDraft() {
    readTicketMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce(
      detail({
        contentHash: "hash-agent",
        title: "Renamed by the agent",
        activity: [humanEvent(), agentEvent()],
      }),
    );
    const view = render(panel());
    const title = await screen.findByLabelText("Title");
    fireEvent.change(title, { target: { value: "My unsaved title" } });

    view.rerender(panel({ reloadSignal: 3 }));
    await screen.findByText("⚠ Changed on disk while you were editing");
    return view;
  }

  it("raises the conflict as the change lands, and keeps the draft", async () => {
    await withDirtyTitleDraft();

    expect(screen.getByLabelText("Title")).toHaveProperty(
      "value",
      "My unsaved title",
    );
    expect(screen.getByText("Reload file")).toBeTruthy();
    expect(screen.getByText("Keep mine")).toBeTruthy();
    // The banner names who changed the file, from the file's own record.
    expect(screen.getByText(/Claude Code \(agent\)/)).toBeTruthy();
    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("states the conflict in the same words any other surface would", async () => {
    await withDirtyTitleDraft();

    // V0-29: one composer for one typed error. The banner used to render Rust's
    // own copy while the board composed its own, so the same conflict read two
    // ways depending on where it surfaced.
    //
    // Written out rather than computed from `conflictMessage`: an expectation
    // built by calling the function it pins passes for any implementation of it.
    expect(
      screen.getByText(
        "LC-1 changed on disk while you were editing. Your unsaved edit is " +
          "preserved either way. Last edited by Claude Code (agent).",
      ),
    ).toBeTruthy();
  });

  it("refuses other saves until the human chooses", async () => {
    await withDirtyTitleDraft();

    fireEvent.click(screen.getByLabelText("Review what it changed"));

    await waitFor(() => expect(editTicketMock).not.toHaveBeenCalled());
    expect(
      screen.getByText("⚠ Changed on disk while you were editing"),
    ).toBeTruthy();
  });

  it("keeps mine by writing the draft over the newer file", async () => {
    await withDirtyTitleDraft();
    editTicketMock.mockResolvedValue(writeResult());
    readTicketMock.mockResolvedValue(
      detail({ contentHash: "hash-mine", title: "My unsaved title" }),
    );

    fireEvent.click(screen.getByText("Keep mine"));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toMatchObject({
      ticketKey: "LC-1",
      // The hash of the file as it is now, so the write is not refused again.
      expectedHash: "hash-agent",
      edit: { title: "My unsaved title" },
    });
  });

  it("reloads by taking the file and dropping the draft", async () => {
    const view = await withDirtyTitleDraft();
    readTicketMock.mockResolvedValue(
      detail({ contentHash: "hash-agent", title: "Renamed by the agent" }),
    );

    fireEvent.click(screen.getByText("Reload file"));

    await waitFor(() =>
      expect(screen.getByLabelText("Title")).toHaveProperty(
        "value",
        "Renamed by the agent",
      ),
    );
    expect(
      screen.queryByText("⚠ Changed on disk while you were editing"),
    ).toBeNull();
    expect(editTicketMock).not.toHaveBeenCalled();
    view.unmount();
  });
});

describe("a ticket that disappears while the panel is open", () => {
  it("V0-28: preserves an unsaved draft and offers explicit next actions", async () => {
    readTicketMock.mockResolvedValue(detail());
    const onClose = vi.fn();
    const view = render(panel({ onClose }));
    const title = await screen.findByLabelText("Title");
    fireEvent.change(title, { target: { value: "My unsaved title" } });
    fireEvent.change(screen.getByLabelText("Comment"), {
      target: { value: "Do not lose this comment." },
    });
    fireEvent.change(screen.getByLabelText("Add a checklist item"), {
      target: { value: "Remember this checklist line" },
    });

    view.rerender(panel({ removedSignal: 4, onClose }));

    await screen.findByText("Ticket file is no longer available");
    expect(screen.getByText(/deleted or renamed on disk/)).toBeTruthy();
    expect(screen.getByText("Unsaved draft kept in this panel")).toBeTruthy();
    expect(screen.getByText("Title: My unsaved title")).toBeTruthy();
    expect(screen.getByText("Comment: Do not lose this comment.")).toBeTruthy();
    expect(
      screen.getByText("Checklist item: Remember this checklist line"),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Try reading again" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close panel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("V0-28: keeps an in-flight comment visible when the file disappears", async () => {
    readTicketMock.mockResolvedValue(detail());
    editTicketMock.mockReturnValue(new Promise<WriteResult>(() => {}));
    const view = render(panel());
    const field = await screen.findByLabelText("Comment");
    fireEvent.change(field, { target: { value: "Already submitted." } });
    fireEvent.keyDown(field, { key: "Enter", metaKey: true });

    view.rerender(panel({ removedSignal: 4 }));

    await screen.findByText("Ticket file is no longer available");
    expect(
      screen.getByText("Posting comment: Already submitted."),
    ).toBeTruthy();
    expect(editTicketMock).toHaveBeenCalledTimes(1);
  });

  it("V0-28: retrying adopts the file again if it reappears", async () => {
    readTicketMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce(
      detail({
        contentHash: "hash-restored",
        title: "Restored on disk",
      }),
    );
    const view = render(panel());
    await screen.findByLabelText("Title");
    view.rerender(panel({ removedSignal: 5 }));

    fireEvent.click(
      await screen.findByRole("button", { name: "Try reading again" }),
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Title")).toHaveProperty(
        "value",
        "Restored on disk",
      ),
    );
    expect(screen.queryByText("Ticket file is no longer available")).toBeNull();
  });

  it("V0-28: does not carry one ticket's removal signal into another ticket", async () => {
    readTicketMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce(
      detail({
        key: "LC-2",
        contentHash: "hash-lc-2",
        title: "Second ticket",
      }),
    );
    const view = render(panel());
    await screen.findByLabelText("Title");
    view.rerender(panel({ removedSignal: 6 }));
    await screen.findByText("Ticket file is no longer available");

    view.rerender(panel({ ticketKey: "LC-2", removedSignal: 6 }));

    await waitFor(() =>
      expect(screen.getByLabelText("Title")).toHaveProperty(
        "value",
        "Second ticket",
      ),
    );
    expect(screen.queryByText("Ticket file is no longer available")).toBeNull();
  });
});

describe("the panel's honesty about the file", () => {
  it("V0-26: shows a newer-version ticket as read-only raw content with no mutation controls", async () => {
    readTicketMock.mockResolvedValue(
      degradedDetail({
        readOnly: true,
        line: 3,
        raw: "---\nkey: LC-1\nschema_version: 99\n---\n# Future ticket\n",
      }),
    );
    const onArchive = vi.fn();
    render(panel({ onArchive }));

    await screen.findByText(/Newer format, shown read-only/);

    expect(screen.getByText(/schema version 99/)).toBeTruthy();
    expect(screen.getByText(/will not rewrite it/i)).toBeTruthy();
    expect(screen.getByText(/schema_version: 99/)).toBeTruthy();
    expect(screen.queryByLabelText("Title")).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Status: / })).toBeNull();
    expect(editTicketMock).not.toHaveBeenCalled();
    expect(onArchive).not.toHaveBeenCalled();
  });

  it("V0-26: keeps ordinary parse failures in the repairable degraded state", async () => {
    readTicketMock.mockResolvedValue(
      degradedDetail({
        raw: "---\nkey: LC-1\nstatus: blocked\n---\n# Broken ticket\n",
        message: "status must be one of the supported values",
        line: 3,
      }),
    );
    render(panel());

    await screen.findByText(/Shown without repair/);

    expect(screen.getByText(/Fix it in an editor/)).toBeTruthy();
    expect(screen.queryByText(/will not rewrite it/i)).toBeNull();
    expect(screen.getByText(/status: blocked/)).toBeTruthy();
    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("must-pass 1: a tick appears before the write returns, and the indicator says so", async () => {
    let settle: (result: WriteResult) => void = () => {};
    readTicketMock.mockResolvedValue(detail({ contentHash: "hash-1" }));
    editTicketMock.mockReturnValue(
      new Promise<WriteResult>((resolve) => {
        settle = resolve;
      }),
    );
    render(panel());
    const box = await screen.findByLabelText("Review what it changed");

    fireEvent.click(box);

    // The tick shows before the write lands, and the header says what is
    // happening — naming the file, as `states.md:180` writes it, with the key
    // that says which ticket's `ticket.md` it is.
    expect(box).toHaveProperty("checked", true);
    await screen.findByText(/writing tickets\/LC-1\/ticket\.md/);

    settle(writeResult());

    await screen.findByText("✓ tickets/LC-1/ticket.md");
  });

  it("D-39: names the file in a chip that holds still while the disk moves", async () => {
    let settle: (result: WriteResult) => void = () => {};
    readTicketMock.mockResolvedValue(detail());
    editTicketMock.mockReturnValue(
      new Promise<WriteResult>((resolve) => {
        settle = resolve;
      }),
    );
    render(panel());
    const box = await screen.findByLabelText("Review what it changed");

    // Quiet: the chip is the only thing naming the file, and it carries the
    // folder glyph the prototype pairs with a path.
    const chip = () => document.querySelector(".panel-header .path-chip");
    expect(chip()?.textContent).toBe("tickets/LC-1/ticket.md");
    expect(chip()?.querySelector(".folder-glyph")).toBeTruthy();
    expect(document.querySelector(".panel-header .disk-path")).toBeNull();

    fireEvent.click(box);

    // Writing: the indicator appears beside the chip rather than replacing it,
    // which is the whole of the split — the path never flickers.
    await screen.findByText(/writing tickets\/LC-1\/ticket\.md/);
    expect(chip()?.textContent).toBe("tickets/LC-1/ticket.md");

    settle(writeResult());

    await screen.findByText("✓ tickets/LC-1/ticket.md");
    expect(chip()?.textContent).toBe("tickets/LC-1/ticket.md");
  });

  it("D-38: copies the key from the header chip and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    readTicketMock.mockResolvedValue(detail());
    render(surface());
    await ready();

    fireEvent.click(screen.getByRole("button", { name: "Copy LC-1" }));

    expect(writeText).toHaveBeenCalledWith("LC-1");
    await screen.findByText("LC-1 copied");
  });

  it("D-38: says the copy failed rather than pretending it worked", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.assign(navigator, { clipboard: { writeText } });
    readTicketMock.mockResolvedValue(detail());
    render(surface());
    await ready();

    fireEvent.click(screen.getByRole("button", { name: "Copy LC-1" }));

    await screen.findByText("Could not copy LC-1");
  });

  it("shows the actor of every record, and marks only the agent's", async () => {
    readTicketMock.mockResolvedValue(
      detail({ activity: [humanEvent(), agentEvent()] }),
    );
    render(panel());
    await ready();
    // Under Activity, which is where an agent's change entry lives: Comments
    // is the tab the panel opens on and holds comment bodies alone (LC-211).
    fireEvent.click(screen.getByRole("tab", { name: /^Activity/ }));

    // The agent's record is an `update`, so it is a change entry: the rail and
    // the provenance, its status change as a sentence, and its note below.
    const agentEntry = (await screen.findByText("Claude Code")).closest(
      ".timeline-entry",
    );
    expect(agentEntry?.className).toContain("agent");
    expect(agentEntry?.textContent).toContain("via file edit");
    expect(agentEntry?.textContent).toContain("moved this to In Progress");
    expect(agentEntry?.textContent).toContain("Ticked the first task.");
    // The record's own heading is not repeated as prose.
    expect(agentEntry?.textContent).not.toContain("### Claude Code");

    const humanEntry = screen.getByText("You").closest(".timeline-entry");
    expect(humanEntry?.className).not.toContain("agent");
    expect(humanEntry?.textContent).not.toContain("AGENT");
    expect(humanEntry?.textContent).not.toContain("via file edit");
  });

  /**
   * ADR 0001's clause, pinned so a future change cannot quietly reintroduce an
   * assignee by way of the timeline. Agents are actors on entries and nothing
   * else; the human avatars in the stream and the composer are actor identity
   * and are the spec's own anatomy.
   */
  it("must-pass: an agent is an actor and never an assignee", async () => {
    readTicketMock.mockResolvedValue(
      detail({ activity: [humanEvent(), agentEvent()] }),
    );
    render(panel());
    await ready();
    fireEvent.click(screen.getByRole("tab", { name: /^Activity/ }));

    // The panel offers no assignee anywhere: not as a meta row, not as a
    // control, not as a word.
    const aside = document.querySelector(".ticket-panel");
    expect(aside?.textContent).not.toMatch(/assign/i);
    expect(screen.queryByRole("button", { name: /assign/i })).toBeNull();

    // The rail is exactly the three rows a project with no properties turned
    // on has, and the agent is in none of them — it exists only in the timeline.
    const meta = document.querySelector(".panel-rail");
    expect(
      [...(meta?.querySelectorAll(".rail-label") ?? [])].map(
        (cell) => cell.textContent,
      ),
    ).toEqual(["Status", "Priority", "Labels"]);
    expect(meta?.textContent).not.toContain("Claude Code");
    expect(screen.getByText("Claude Code").closest(".timeline")).toBeTruthy();

    // And the avatars that are correct are still there.
    expect(document.querySelectorAll(".composer .actor-tile")).toHaveLength(1);
  });

  /**
   * The panel used to end its meta grid with `Updated` and the ticket's
   * `updatedAt` verbatim. A UTC string in the product's most-read surface reads
   * as debug output, and the age it was standing in for is already on screen in
   * the app's own relative form — the list row's `2h`, and every timeline entry.
   *
   * Held across the whole panel rather than the grid alone: the row above
   * already pins the grid to three cells, and what this one is really about is
   * that no surface here prints a machine timestamp at a human.
   */
  it("shows no raw timestamp (LC-102)", async () => {
    readTicketMock.mockResolvedValue(
      detail({ activity: [humanEvent(), agentEvent()] }),
    );
    render(panel());
    await ready();

    const aside = document.querySelector(".ticket-panel");
    expect(aside?.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it("posts a comment optimistically, and puts it back if the write fails", async () => {
    let reject: (error: unknown) => void = () => {};
    readTicketMock.mockResolvedValue(detail());
    editTicketMock.mockReturnValue(
      new Promise<WriteResult>((_resolve, settle) => {
        reject = settle;
      }),
    );
    render(surface());
    await ready();

    const field = screen.getByLabelText("Comment");
    fireEvent.change(field, { target: { value: "Looks right to me." } });
    fireEvent.keyDown(field, { key: "Enter", metaKey: true });

    // On screen before the write returns, and honest that it is not a record.
    const pending = document.querySelector(".timeline-entry.pending");
    expect(pending?.textContent).toContain("Looks right to me.");
    expect(pending?.textContent).toContain("posting");
    expect(field).toHaveProperty("value", "");

    reject({ code: "io", message: "Disk full", recoverable: true });

    // The entry goes, the text comes back, and the failure is said out loud.
    await waitFor(() =>
      expect(document.querySelector(".timeline-entry.pending")).toBeNull(),
    );
    expect(screen.getByLabelText("Comment")).toHaveProperty(
      "value",
      "Looks right to me.",
    );
    expect(
      screen.getByText("Disk full. The file was left as it was."),
    ).toBeTruthy();
  });

  it("closes on Escape from anywhere in the window", async () => {
    readTicketMock.mockResolvedValue(detail());
    const onClose = vi.fn();
    render(panel({ onClose }));
    await screen.findByLabelText("Title");

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // LC-291a 3.4: Board's panel stays mounted behind a terminal tab. Escape in
  // the shell is the shell's, not a close for a panel nobody can see.
  it("leaves Escape alone while it is hidden behind another tab", async () => {
    readTicketMock.mockResolvedValue(detail());
    const onClose = vi.fn();
    render(panel({ onClose, hidden: true }));
    await screen.findByLabelText("Title");

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).not.toHaveBeenCalled();
  });

  // LC-291a 3.4: beside a terminal, Escape is the shell's and the fields'. ⌘L
  // closes the docked panel, and is taken before the shell can see it.
  it("closes a docked panel on ⌘L and never on Escape", async () => {
    readTicketMock.mockResolvedValue(detail());
    const onClose = vi.fn();
    render(panel({ onClose, docked: true, dockCloseActive: true }));
    await screen.findByLabelText("Title");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    const shell = document.createElement("textarea");
    document.body.appendChild(shell);
    const reachedShell = vi.fn();
    shell.addEventListener("keydown", reachedShell);
    const event = new KeyboardEvent("keydown", {
      key: "l",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    shell.dispatchEvent(event);
    shell.remove();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(reachedShell).not.toHaveBeenCalled();
    expect(
      screen
        .getByRole("button", { name: "Close ticket" })
        .getAttribute("aria-keyshortcuts"),
    ).toBe("Meta+L");
  });

  it("leaves ⌘L alone while App says a layer is up", async () => {
    readTicketMock.mockResolvedValue(detail());
    const onClose = vi.fn();
    render(panel({ onClose, docked: true, dockCloseActive: false }));
    await screen.findByLabelText("Title");

    fireEvent.keyDown(document, { key: "l", metaKey: true });

    expect(onClose).not.toHaveBeenCalled();
  });

  // The viewer, a confirm and the links menu are portalled out of the panel,
  // so App does not know they are up. Closing the dock under one strands it.
  it("leaves ⌘L alone while a dialog or a menu is open", async () => {
    readTicketMock.mockResolvedValue(detail());
    const onClose = vi.fn();
    render(panel({ onClose, docked: true, dockCloseActive: true }));
    await screen.findByLabelText("Title");

    for (const role of ["dialog", "menu"]) {
      const layer = document.createElement("div");
      layer.setAttribute("role", role);
      document.body.appendChild(layer);
      fireEvent.keyDown(document, { key: "l", metaKey: true });
      layer.remove();
    }

    expect(onClose).not.toHaveBeenCalled();
  });

  // ⌘L has its own switch: turning `S`/`P` off does not turn it off.
  it("keeps ⌘L when S and P are off", async () => {
    readTicketMock.mockResolvedValue(detail());
    const onClose = vi.fn();
    render(
      panel({
        onClose,
        docked: true,
        dockCloseActive: true,
        shortcutsActive: false,
      }),
    );
    await screen.findByLabelText("Title");

    fireEvent.keyDown(document, { key: "l", metaKey: true });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // `keyboard-focus-map.md:75-78`: "`S`/`P` still work (they target the open
  // ticket)". Focus is in the panel, so neither surface's own binding sees them.
  it("opens the status and priority menus on S and P", async () => {
    render(panel());
    await ready();

    fireEvent.keyDown(document, { key: "s" });
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(6);
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.keyDown(document, { key: "p" });
    expect(screen.getByRole("menu", { name: "Priority" })).toBeTruthy();
  });

  it("suspends S and P while a field has focus", async () => {
    render(panel());
    await ready();
    const title = screen.getByLabelText("Title");
    title.focus();

    fireEvent.keyDown(title, { key: "s" });

    expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
  });

  it("stands S and P down while a modal is above the panel", async () => {
    render(panel({ shortcutsActive: false }));
    await ready();

    fireEvent.keyDown(document, { key: "s" });

    expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
  });
});

describe("the status menu (V0-14 closed V0-08's open edge)", () => {
  it("gives every row the status dot the status wears everywhere", async () => {
    render(surface());
    await ready();

    fireEvent.click(metaTrigger("Status"));

    // `screen-specs.md:334-335` — every menu row carries the option's own glyph, and
    // the status menu's glyph is the coloured dot. V0-08 shipped without one
    // because the app had no status dot at all.
    const rows = screen.getAllByRole("menuitemradio");
    expect(rows).toHaveLength(6);
    expect(
      rows.map((row) =>
        row.querySelector(".status-dot")?.getAttribute("class"),
      ),
    ).toEqual([
      "status-dot status-backlog",
      "status-dot status-todo",
      "status-dot status-in-progress",
      "status-dot status-in-review",
      "status-dot status-done",
      "status-dot status-canceled",
    ]);
  });

  it("shows the dot on the trigger, beside the value it names", async () => {
    render(surface());
    await ready();

    expect(
      metaTrigger("Status").querySelector(".status-dot.status-todo"),
    ).toBeTruthy();
  });

  /**
   * D-3B. Without the chevron these read as static chips until the pointer is
   * on them, which is no help to anyone who has not put it there. It is
   * decorative — `aria-haspopup` is what says the same thing to assistive
   * technology, and says it better.
   */
  it("D-3B: marks each meta value as a menu trigger, in both channels", async () => {
    render(surface());
    await ready();

    for (const field of ["Status", "Priority"] as const) {
      const trigger = metaTrigger(field);
      const chevron = trigger.querySelector(".menu-chevron");
      expect(chevron).toBeTruthy();
      expect(chevron?.getAttribute("aria-hidden")).toBe("true");
      expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    }
  });
});

describe("taking back a rewrite of the ticket's own prose (LC-220)", () => {
  it("offers the old title back after a rename", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    const title = screen.getByLabelText("Title");
    fireEvent.change(title, {
      target: { value: "Prove the agent round trips" },
    });
    fireEvent.blur(title);

    await screen.findByText(/renamed · Prove the agent round trips/);
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toEqual({
      projectId: "project-1",
      ticketKey: "LC-1",
      // The hash the rename left behind, not the one it started from.
      expectedHash: "hash-2",
      edit: { title: "Prove the agent round trip" },
    });
    await screen.findByText(/title restored · Prove the agent round trip/);
  });

  it("offers the old description back after the editor saves over it", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    readTicketMock.mockResolvedValue(detail({ description: "Before." }));
    render(surface());
    await ready();

    fireEvent.click(screen.getByRole("button", { name: /Edit description/ }));
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "After." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

    await screen.findByText("LC-1 description updated");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    // The prose the file held, byte for byte — the one thing the app cannot get
    // back for the human once the editor has written over it.
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      expectedHash: "hash-2",
      edit: { description: "Before." },
    });
    await screen.findByText("LC-1 description restored");
  });

  it("runs both from ⌘Z, with the caret left where the save left it", async () => {
    // The rename's own field still has focus when the toast goes up, and the
    // draft in it is now what the file says — so the field has nothing of its
    // own to take back and ⌘Z is the app's (LC-220).
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    const title = screen.getByLabelText("Title");
    fireEvent.change(title, { target: { value: "Renamed once" } });
    fireEvent.blur(title);
    await screen.findByText(/renamed · Renamed once/);

    fireEvent.keyDown(document.body, { key: "z", metaKey: true });

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: { title: "Prove the agent round trip" },
    });
  });

  it("says nothing and writes nothing when the title comes back unchanged", async () => {
    render(surface());
    await ready();

    const title = screen.getByLabelText("Title");
    fireEvent.change(title, {
      target: { value: "Prove the agent round trip" },
    });
    fireEvent.blur(title);

    expect(editTicketMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
  });
});

describe("a destructive-adjacent change and taking it back", () => {
  it("shows the new status and raises a toast with Undo before the write lands", async () => {
    let settle: (result: WriteResult) => void = () => {};
    editTicketMock.mockReturnValue(
      new Promise<WriteResult>((resolve) => {
        settle = resolve;
      }),
    );
    render(surface());
    await ready();

    pick("Status", "In Progress");

    expect(metaTrigger("Status").getAttribute("aria-label")).toBe(
      "Status: In Progress",
    );
    settle(writeResult());
    await screen.findByText("LC-1 → In Progress");
    expect(screen.getByRole("button", { name: /Undo/ })).toBeTruthy();
  });

  it("must-pass 3: undo restores the previous file content through the ordinary write path", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    pick("Status", "In Progress");
    await screen.findByText("LC-1 → In Progress");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    // An ordinary edit_ticket against the hash the first write returned — there
    // is no undo IPC command and there must not be one.
    expect(editTicketMock.mock.calls[1][0]).toEqual({
      projectId: "project-1",
      ticketKey: "LC-1",
      expectedHash: "hash-2",
      edit: { status: "todo" },
    });
    await screen.findByText("LC-1 back to Todo");
  });

  it("runs undo from ⌘Z as well as the toast button", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    pick("Status", "In Progress");
    await screen.findByText("LC-1 → In Progress");
    fireEvent.keyDown(document.body, { key: "z", metaKey: true });

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: { status: "todo" },
    });
  });

  it("must-pass 2: a failed write reverts the optimistic state and says so", async () => {
    editTicketMock.mockRejectedValue({
      code: "io",
      message: "No space left on device",
      recoverable: true,
    });
    render(surface());
    await ready();

    pick("Status", "In Progress");

    expect(metaTrigger("Status").getAttribute("aria-label")).toBe(
      "Status: In Progress",
    );
    await waitFor(() =>
      expect(metaTrigger("Status").getAttribute("aria-label")).toBe(
        "Status: Todo",
      ),
    );
    expect(screen.getByText(/No space left on device/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    // A reverted write offers no Undo: there is nothing on disk to take back.
    expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
  });

  /**
   * LC-319p 1.1b. When two saves land inside one, the one that is not the
   * ticket now is kept beside it, and the only place a person learns where is
   * this banner. Rust's half is `storage_integration.rs`, which reads the
   * first save from the path this sentence names.
   */
  it("names the recovered file when a second save was kept beside the ticket", async () => {
    const recovered =
      "/projects/app/.longclaw/tickets/LC-1/.ticket.md.longclaw-recovered-7f3a.bak";
    editTicketMock.mockRejectedValue({
      code: "conflict",
      message:
        "LC-1 changed on disk. Your version was not written over it. " +
        `Another change that landed while you were saving was kept at ${recovered}.`,
      recoverable: true,
      context: {
        ticketKey: "LC-1",
        recoveredPath: recovered,
        conflictingActorType: "agent",
        conflictingActorName: "Claude",
      },
    });
    render(surface());
    await ready();

    pick("Status", "In Progress");

    await screen.findByText("⚠ Changed on disk while you were editing");
    expect(
      screen.getByText(
        "LC-1 changed on disk. Your version was not written over it. " +
          `Another change that landed while you were saving was kept at ${recovered}. ` +
          "Last edited by Claude (agent).",
      ),
    ).toBeTruthy();
  });

  it("keeps a conflict on the conflict banner rather than the failure toast", async () => {
    editTicketMock.mockRejectedValue({
      code: "conflict",
      message: "The file changed on disk",
      recoverable: true,
      context: {
        conflictingActorType: "agent",
        conflictingActorName: "Claude",
      },
    });
    const onWrite = vi.fn();
    render(surface({ onWrite }));
    await ready();

    pick("Status", "In Progress");

    await screen.findByText("⚠ Changed on disk while you were editing");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.getByText("Keep mine")).toBeTruthy();
    // Plan 23 gave a conflict raised outside the panel an Open ticket offer.
    // In here the banner is the offer, and nothing was reverted or toasted.
    expect(screen.queryByRole("button", { name: "Open ticket" })).toBeNull();
    expect(onWrite).not.toHaveBeenCalled();
  });

  /**
   * V0-29. A refused write left `detail` holding the hash Rust had just
   * rejected, so Keep mine re-sent it and was refused identically — unless the
   * watcher's own event happened to land first and reload the panel. The offer
   * worked by race.
   */
  it("keeps mine against the file it re-read, not the hash that was just refused", async () => {
    readTicketMock.mockResolvedValueOnce(detail());
    editTicketMock.mockRejectedValueOnce({
      code: "conflict",
      message: "LC-1 changed on disk. Your version was not written over it.",
      recoverable: true,
      context: {
        ticketKey: "LC-1",
        conflictingActorType: "agent",
        conflictingActorName: "Claude",
      },
    });
    render(surface());
    await ready();
    // What the panel finds when it goes back to the file the write was refused
    // for: somebody else's newer bytes.
    readTicketMock.mockResolvedValue(
      detail({ contentHash: "hash-agent", title: "Renamed by the agent" }),
    );

    pick("Status", "In Progress");
    await screen.findByText("⚠ Changed on disk while you were editing");
    await waitFor(() => expect(readTicketMock).toHaveBeenCalledTimes(2));

    editTicketMock.mockResolvedValue(writeResult());
    fireEvent.click(screen.getByText("Keep mine"));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      // The hash of the content the human was shown when they chose.
      expectedHash: "hash-agent",
      edit: { status: "in_progress" },
    });
  });

  /**
   * V0-29, review follow-up. Re-reading on refusal is not enough on its own:
   * the banner goes up while the read is still in flight, so a fast hand could
   * press Keep mine against the hash that was just refused.
   */
  it("waits for the re-read before keeping mine, rather than racing it", async () => {
    let arrive: () => void = () => {};
    readTicketMock.mockResolvedValueOnce(detail()).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          arrive = () => resolve(detail({ contentHash: "hash-agent" }));
        }),
    );
    editTicketMock.mockRejectedValueOnce({
      code: "conflict",
      message: "LC-1 changed on disk. Your version was not written over it.",
      recoverable: true,
      context: { ticketKey: "LC-1" },
    });
    render(surface());
    await ready();

    pick("Status", "In Progress");
    await screen.findByText("⚠ Changed on disk while you were editing");

    // The read has not come back yet, and the human is already clicking.
    editTicketMock.mockResolvedValue(writeResult());
    fireEvent.click(screen.getByText("Keep mine"));
    expect(editTicketMock).toHaveBeenCalledTimes(1);

    arrive();

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      expectedHash: "hash-agent",
    });
  });

  /**
   * V0-29. The inverse mutation carried no `handles`, so a conflict on Undo
   * fell through to the ordinary danger toast — a fact and a dismissal — while
   * the same conflict on the forward save got the banner and a choice.
   */
  it("takes a conflict on Undo to the banner, like any other refused write", async () => {
    readTicketMock
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(detail())
      .mockResolvedValue(detail({ contentHash: "hash-agent" }));
    editTicketMock.mockResolvedValueOnce(writeResult()).mockRejectedValueOnce({
      code: "conflict",
      message: "LC-1 changed on disk. Your version was not written over it.",
      recoverable: true,
      context: { ticketKey: "LC-1" },
    });
    render(surface());
    const box = await screen.findByLabelText("Review what it changed");

    fireEvent.click(box);
    await screen.findByText("LC-1 checked · Review what it changed");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await screen.findByText("⚠ Changed on disk while you were editing");
    // The panel resolves its own conflicts, in both directions.
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Open ticket" })).toBeNull();

    editTicketMock.mockResolvedValue(writeResult());
    fireEvent.click(screen.getByText("Keep mine"));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(3));
    expect(editTicketMock.mock.calls[2][0]).toMatchObject({
      expectedHash: "hash-agent",
      // The edit Undo was refused for, re-applied over the newer file.
      edit: { checklist: [{ itemId: "ck_2", checked: false }] },
    });
  });

  it("offers undo for a checklist tick", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    const box = await screen.findByLabelText("Review what it changed");

    fireEvent.click(box);

    await screen.findByText("LC-1 checked · Review what it changed");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: { checklist: [{ itemId: "ck_2", checked: false }] },
    });
  });
});

describe("priority in the panel (V0-08)", () => {
  it("shows the priority the file carries, as a named glyph", async () => {
    render(surface());

    expect(
      (await screen.findByRole("button", { name: /^Priority: / })).getAttribute(
        "aria-label",
      ),
    ).toBe("Priority: P2");
    // The panel tab order is status → priority → labels
    // (`keyboard-focus-map.md:65`), so priority follows status in the document.
    const triggers = screen.getAllByRole("button", {
      name: /^(Status|Priority): /,
    });
    expect(
      triggers.map((trigger) => trigger.getAttribute("aria-label")),
    ).toEqual(["Status: Todo", "Priority: P2"]);
  });

  it("must-pass 1: writes the picked priority and offers to take it back", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    pick("Priority", "Urgent");

    expect(metaTrigger("Priority").getAttribute("aria-label")).toBe(
      "Priority: Urgent",
    );
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toEqual({
      projectId: "project-1",
      ticketKey: "LC-1",
      expectedHash: "hash-1",
      edit: { priority: "urgent" },
    });

    await screen.findByText("LC-1 → Urgent");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toEqual({
      projectId: "project-1",
      ticketKey: "LC-1",
      expectedHash: "hash-2",
      edit: { priority: "p2" },
    });
    await screen.findByText("LC-1 back to P2");
  });

  it("puts the priority back when the write fails", async () => {
    editTicketMock.mockRejectedValue({
      code: "io",
      message: "No space left on device",
      recoverable: true,
    });
    render(surface());
    await ready();

    pick("Priority", "Urgent");

    expect(metaTrigger("Priority").getAttribute("aria-label")).toBe(
      "Priority: Urgent",
    );
    await waitFor(() =>
      expect(metaTrigger("Priority").getAttribute("aria-label")).toBe(
        "Priority: P2",
      ),
    );
  });

  it("writes nothing when the priority already set is picked again", async () => {
    render(surface());
    await ready();

    pick("Priority", "P2");

    expect(editTicketMock).not.toHaveBeenCalled();
  });
});

describe("labels in the panel (V0-10)", () => {
  /** The chips the ticket carries. The `+ add` chip beside them is the control. */
  const chips = () =>
    Array.from(
      document.querySelectorAll(".meta-labels .label-chip:not(.addable)"),
    ).map((chip) => chip.textContent);

  it("shows a chip per slug, and follows priority in the tab order", async () => {
    readTicketMock.mockResolvedValue(detail({ labels: ["backend"] }));
    render(surface());
    await ready();

    expect(chips()).toEqual(["Backend"]);
    // status → priority → labels (`keyboard-focus-map.md:65`).
    const triggers = screen.getAllByRole("button", {
      name: /^(Status|Priority|Labels): /,
    });
    expect(
      triggers.map((trigger) => trigger.getAttribute("aria-label")),
    ).toEqual(["Status: Todo", "Priority: P2", "Labels: Backend"]);
  });

  /**
   * D-3C. The row was one button with the chips inside it, so the empty state
   * said `None` — a word reporting an absence where the prototype puts an
   * invitation — and every chip was a click target for the same menu.
   */
  it("D-3C: offers + add whether or not the ticket carries labels", async () => {
    readTicketMock.mockResolvedValue(detail({ labels: [] }));
    const view = render(surface());
    await ready();

    const add = () => metaTrigger("Labels");
    expect(add().textContent).toBe("add");
    expect(add().classList.contains("addable")).toBe(true);
    expect(chips()).toEqual([]);
    // The absence is no longer narrated as a control.
    expect(document.querySelector(".meta-labels")?.textContent).not.toContain(
      "None",
    );

    view.unmount();
    readTicketMock.mockResolvedValue(detail({ labels: ["backend"] }));
    render(surface());
    await ready();

    expect(chips()).toEqual(["Backend"]);
    expect(add().textContent).toBe("add");
    // And it still opens the menu that both adds and takes off.
    fireEvent.click(add());
    expect(screen.getByRole("menu", { name: "Labels" })).toBeTruthy();
  });

  it("must-pass 3: renders a slug this project does not define, as itself", async () => {
    readTicketMock.mockResolvedValue(detail({ labels: ["legacy-thing"] }));
    render(surface());
    await ready();

    expect(chips()).toEqual(["legacy-thing"]);
    // And it is on the menu, so it can be taken off again.
    fireEvent.click(metaTrigger("Labels"));
    expect(
      screen
        .getAllByRole("menuitemcheckbox")
        .map((row) => [
          row.querySelector(".menu-label")?.textContent,
          row.getAttribute("aria-checked"),
        ]),
    ).toEqual([
      ["Backend", "false"],
      ["Reliability", "false"],
      ["legacy-thing", "true"],
    ]);
  });

  it("must-pass 1: writes the whole list and offers to take it back", async () => {
    readTicketMock.mockResolvedValue(detail({ labels: ["backend"] }));
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    fireEvent.click(metaTrigger("Labels"));
    tick("Reliability");

    expect(chips()).toEqual(["Backend", "Reliability"]);
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toEqual({
      projectId: "project-1",
      ticketKey: "LC-1",
      expectedHash: "hash-1",
      edit: { labels: ["backend", "reliability"] },
    });

    await screen.findByText("LC-1 labeled Reliability");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    // The inverse of a whole-list replace is the whole previous list.
    expect(editTicketMock.mock.calls[1][0]).toEqual({
      projectId: "project-1",
      ticketKey: "LC-1",
      expectedHash: "hash-2",
      edit: { labels: ["backend"] },
    });
    await screen.findByText("LC-1 unlabeled Reliability");
  });

  it("must-pass 3: carries an undefined slug through a write untouched", async () => {
    readTicketMock.mockResolvedValue(detail({ labels: ["legacy-thing"] }));
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    fireEvent.click(metaTrigger("Labels"));
    tick("Backend");

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toMatchObject({
      edit: { labels: ["legacy-thing", "backend"] },
    });
  });

  it("takes a label off, and stays open while it does", async () => {
    readTicketMock.mockResolvedValue(
      detail({ labels: ["backend", "reliability"] }),
    );
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    fireEvent.click(metaTrigger("Labels"));
    tick("Backend");

    // Multi-select ticks and stays open (`screen-specs.md:331-339`).
    expect(screen.getByRole("menu", { name: "Labels" })).toBeTruthy();
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toMatchObject({
      edit: { labels: ["reliability"] },
    });
    await screen.findByText("LC-1 unlabeled Backend");
  });

  it("puts the chips back when the write fails", async () => {
    editTicketMock.mockRejectedValue({
      code: "io",
      message: "No space left on device",
      recoverable: true,
    });
    readTicketMock.mockResolvedValue(detail({ labels: ["backend"] }));
    render(surface());
    await ready();

    fireEvent.click(metaTrigger("Labels"));
    tick("Reliability");

    expect(chips()).toEqual(["Backend", "Reliability"]);
    await waitFor(() => expect(chips()).toEqual(["Backend"]));
  });
});

describe("the labels menu while it stays open (V0-10)", () => {
  it("keeps an unticked undefined slug on the menu, so it can go back", async () => {
    // The rows are the project's definitions plus whatever this ticket carries.
    // Unticking an undefined slug would otherwise delete the row out from under
    // the pointer, and take the only way of putting it back with it.
    readTicketMock.mockResolvedValue(detail({ labels: ["legacy-thing"] }));
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    fireEvent.click(metaTrigger("Labels"));
    tick("legacy-thing");

    expect(
      screen.getByRole("menuitemcheckbox", { name: "legacy-thing" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("menuitemcheckbox", { name: "legacy-thing" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });
});

describe("the archive button in the header (V0-11)", () => {
  it("names the action it would take and asks for the flip", async () => {
    // The panel never writes this one: archiving closes the panel, so the
    // mutation is raised by whatever outlives it.
    const onArchive = vi.fn();
    render(panel({ onArchive }));
    await ready();

    fireEvent.click(screen.getByRole("button", { name: "Archive" }));

    expect(onArchive).toHaveBeenCalledWith(true);
    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("says Unarchive, and wears the chip, on a ticket that is archived", async () => {
    const onArchive = vi.fn();
    render(panel({ archived: true, onArchive }));
    await ready();

    expect(screen.getByText("archived")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unarchive" }));

    expect(onArchive).toHaveBeenCalledWith(false);
  });

  it("offers nothing on a file this build could not read", async () => {
    readTicketMock.mockResolvedValue({
      ...detail(),
      ticket: undefined,
      diagnostic: {
        code: "parse_failed",
        message: "mapping values are not allowed here",
        line: 4,
      },
      raw: "title: [",
    });
    render(panel());

    await screen.findByText(/Shown without repair/);
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
  });
});

/**
 * The raw file view (`screen-specs.md:363-370`, `states.md:95-104`): the one
 * screen a human gets when the file will not parse, so every part of it has to
 * carry its weight — where the file is, which line broke it, and the two ways
 * out.
 */
describe("the raw file view (LC-135 → LC-138)", () => {
  const BROKEN = [
    "---",
    "format: longclaw.ticket/v1",
    "key: LC-1",
    "status: not_a_real_status",
    "---",
    "",
    "The body survives.",
  ].join("\n");

  const MESSAGE =
    "status must be one of backlog, todo, …; found not_a_real_status";

  function broken(): TicketDetail {
    return degradedDetail({ raw: BROKEN, message: MESSAGE, line: 4 });
  }

  const FULL_PATH = `${PROJECT_PATH}/.longclaw/tickets/LC-1/ticket.md`;

  /** The view, once the file it could not read has arrived. */
  function shown() {
    return screen.findByRole("heading", { name: /ticket\.md$/ });
  }

  /**
   * The button the view opens on, once it has focus. The view focuses it in an
   * effect, which on a slow machine runs after the heading is found (LC-310t).
   */
  function opensOn(name: string) {
    return waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name })),
    );
  }

  function rawLines(): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>(".raw-line")];
  }

  it("D-58: titles the view with the full path and leaves the reassurance to the body", async () => {
    readTicketMock.mockResolvedValue(broken());
    render(panel());

    const heading = await shown();

    // The whole path, not the project-relative half the header chip shows:
    // this is the screen read just before opening the file somewhere else
    // (`screen-specs.md:365`).
    expect(heading.textContent).toBe(FULL_PATH);
    expect(screen.getByText(/Shown without repair/)).toBeTruthy();
  });

  it("gives Retry parse the focus the view opens with", async () => {
    readTicketMock.mockResolvedValue(broken());
    render(panel());
    await shown();

    await opensOn("Retry parse");
  });

  it("D-52: reads the parse error as file:line, not as bare prose", async () => {
    readTicketMock.mockResolvedValue(broken());
    render(panel());
    await shown();

    expect(screen.getByRole("alert").textContent).toContain(
      `ticket.md:4 — ${MESSAGE}`,
    );
  });

  it("D-52: still shows the error when the parser could not place it", async () => {
    readTicketMock.mockResolvedValue(
      degradedDetail({ raw: BROKEN, message: MESSAGE }),
    );
    render(panel());
    await shown();

    const banner = screen.getByRole("alert").textContent ?? "";
    expect(banner).toContain(MESSAGE);
    expect(banner).not.toContain("ticket.md:");
  });

  it("D-53: numbers every line and marks the one the parser named", async () => {
    readTicketMock.mockResolvedValue(broken());
    render(panel());
    await shown();

    const lines = rawLines();
    expect(lines).toHaveLength(7);
    expect(lines[0].textContent).toBe("1---");
    const flagged = lines.filter((line) =>
      line.className.includes("offending"),
    );
    expect(flagged).toHaveLength(1);
    expect(flagged[0].textContent).toBe("4status: not_a_real_status");
  });

  it("D-53: numbers the file even when nothing points at a line", async () => {
    readTicketMock.mockResolvedValue(
      degradedDetail({ raw: BROKEN, message: MESSAGE }),
    );
    render(panel());
    await shown();

    expect(rawLines()).toHaveLength(7);
    expect(
      rawLines().filter((line) => line.className.includes("offending")),
    ).toHaveLength(0);
  });

  it("D-54: Retry parse re-reads the file and gives back the ticket", async () => {
    readTicketMock
      .mockResolvedValueOnce(broken())
      .mockResolvedValueOnce(detail());
    const onReparsed = vi.fn();
    render(surface({ onReparsed }));
    await shown();

    fireEvent.click(screen.getByRole("button", { name: "Retry parse" }));

    await ready();
    expect(readTicketMock).toHaveBeenCalledTimes(2);
    // The card the human left behind is still degraded until somebody re-reads
    // the project, and waiting for the watcher is the recovery this button
    // exists to replace (`states.md:102-104`).
    expect(onReparsed).toHaveBeenCalledTimes(1);
    expect(screen.getByText("LC-1 parsed")).toBeTruthy();
  });

  it("D-54: a retry that still fails says so rather than looking like a no-op", async () => {
    readTicketMock.mockResolvedValue(broken());
    const onReparsed = vi.fn();
    render(surface({ onReparsed }));
    await shown();

    fireEvent.click(screen.getByRole("button", { name: "Retry parse" }));

    await screen.findByText("LC-1 still does not parse");
    expect(await shown()).toBeTruthy();
    expect(onReparsed).not.toHaveBeenCalled();
  });

  it("D-54: Open in editor names the ticket, never a path", async () => {
    readTicketMock.mockResolvedValue(broken());
    render(surface());
    await shown();

    fireEvent.click(screen.getByRole("button", { name: "Open in editor" }));

    expect(openTicketFileMock).toHaveBeenCalledWith("project-1", "LC-1");
  });

  it("D-54: says why when the system declines to open the file", async () => {
    readTicketMock.mockResolvedValue(broken());
    openTicketFileMock.mockRejectedValue({
      code: "io",
      message: "macOS would not open the file",
      recoverable: true,
    });
    render(surface());
    await shown();

    fireEvent.click(screen.getByRole("button", { name: "Open in editor" }));

    await screen.findByText(/macOS would not open the file/);
  });

  it("offers no retry on a newer-format file, where there is nothing to fix", async () => {
    readTicketMock.mockResolvedValue(degradedDetail({ readOnly: true }));
    render(panel());
    await shown();

    expect(screen.getByText(/Newer format, shown read-only/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry parse" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open in editor" })).toBeTruthy();
  });

  it("does not claim to show the whole file when the read was cut short", async () => {
    readTicketMock.mockResolvedValue({ ...broken(), rawTruncated: true });
    render(panel());
    await shown();

    expect(screen.getByText(/too large to show whole/i)).toBeTruthy();
  });

  /**
   * D-51 / LC-134: the spec draws a modal, and the panel drew a 560px column of
   * a surface built for editing a ticket there is none of. On the modal layer
   * the file is also unpaintable-through by construction, which is the half of
   * D-51 a `z-index` fixed and this makes structural.
   */
  describe("as the modal the spec draws (D-51)", () => {
    it("opens on the modal layer rather than inside the ticket panel", async () => {
      readTicketMock.mockResolvedValue(broken());
      render(panel());
      await shown();

      const dialog = screen.getByRole("dialog");
      expect(dialog.className).toContain("raw-file-view");
      expect(dialog.getAttribute("aria-modal")).toBe("true");
      expect(dialog.closest(".modal-scrim")).toBeTruthy();
      // Not a panel that happens to hold a file: there is no panel at all, and
      // so none of the controls that write to a ticket.
      expect(document.querySelector(".ticket-panel")).toBeNull();
      expect(screen.queryByLabelText("Title")).toBeNull();
    });

    it("says which file it is reading before the file arrives", async () => {
      let settle: (detail: TicketDetail) => void = () => {};
      readTicketMock.mockReturnValue(
        new Promise<TicketDetail>((resolve) => {
          settle = resolve;
        }),
      );
      // What the board knew when the card was clicked. Without it the panel
      // would open first and become a modal a moment later.
      render(panel({ degradedPath: ".longclaw/tickets/LC-1/ticket.md" }));

      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(document.querySelector(".ticket-panel")).toBeNull();
      expect(screen.getByText(/Reading LC-1 from disk/)).toBeTruthy();
      // The heading is the full path from the first frame
      // (`screen-specs.md:365`), taken from the row the card was drawn from —
      // a directory name that grows into a path when the read lands would be
      // the modal changing its mind about which file it is showing.
      expect((await shown()).textContent).toBe(FULL_PATH);

      settle(broken());
      expect((await shown()).textContent).toBe(FULL_PATH);
    });

    // LC-291a 3.4: Board's panel stays mounted behind a terminal tab, and an
    // agent there can break the very file it holds. The modal must not come
    // up over the terminal, where nothing could close it; it waits for Board.
    it("draws nothing while it is hidden behind another tab", async () => {
      readTicketMock.mockResolvedValue(broken());
      const path = ".longclaw/tickets/LC-1/ticket.md";
      const { rerender } = render(panel({ degradedPath: path, hidden: true }));
      await waitFor(() => expect(readTicketMock).toHaveBeenCalled());

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.querySelector(".raw-file-view")).toBeNull();

      rerender(panel({ degradedPath: path }));
      expect((await shown()).textContent).toBe(FULL_PATH);
    });

    // Docked, the raw file view is the panel drawn as a modal. Escape is not
    // the dock's close key, so ⌘L has to reach through it.
    it("closes a docked panel's raw file view on ⌘L", async () => {
      readTicketMock.mockResolvedValue(broken());
      const onClose = vi.fn();
      render(
        panel({
          degradedPath: ".longclaw/tickets/LC-1/ticket.md",
          docked: true,
          dockCloseActive: true,
          onClose,
        }),
      );
      await shown();

      fireEvent.keyDown(document, { key: "Escape" });
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.keyDown(document, { key: "l", metaKey: true });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("closes on the scrim and on its own close button", async () => {
      readTicketMock.mockResolvedValue(broken());
      const onClose = vi.fn();
      render(panel({ onClose }));
      await shown();

      fireEvent.click(screen.getByRole("button", { name: "Close raw file" }));
      expect(onClose).toHaveBeenCalledTimes(1);

      // Clicking past a modal is the same answer as closing it; clicking the
      // file itself is not a click past it.
      fireEvent.click(screen.getByRole("dialog"));
      expect(onClose).toHaveBeenCalledTimes(1);
      const scrim = screen.getByRole("dialog").closest(".modal-scrim");
      fireEvent.click(scrim as HTMLElement);
      expect(onClose).toHaveBeenCalledTimes(2);
    });

    it("holds Tab inside the dialog, file content included", async () => {
      readTicketMock.mockResolvedValue(broken());
      render(panel());
      await shown();

      const dialog = screen.getByRole("dialog");
      const stops = [
        screen.getByRole("button", { name: "Close raw file" }),
        screen.getByLabelText("File content"),
        screen.getByRole("button", { name: "Open in editor" }),
      ];
      await opensOn("Retry parse");
      // Round the ring from the last stop and back to it: nothing behind the
      // scrim is reachable by Tab (`keyboard-focus-map.md:16-23`).
      for (const stop of stops) {
        fireEvent.keyDown(dialog, { key: "Tab" });
        expect(document.activeElement).toBe(stop);
      }
      fireEvent.keyDown(dialog, { key: "Tab" });
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Retry parse" }),
      );
    });

    it("skips the retry button while a retry is out rather than dropping focus", async () => {
      let settle: (detail: TicketDetail) => void = () => {};
      readTicketMock.mockResolvedValueOnce(broken()).mockReturnValueOnce(
        new Promise<TicketDetail>((resolve) => {
          settle = resolve;
        }),
      );
      render(surface());
      await shown();

      fireEvent.click(screen.getByRole("button", { name: "Retry parse" }));
      // The read has not come back, so `Retry parse` is disabled — and focusing
      // a disabled button is a no-op that would leave focus on `<body>`, behind
      // the scrim, which is the one thing the trap exists to prevent.
      const dialog = screen.getByRole("dialog");
      fireEvent.keyDown(dialog, { key: "Tab" });
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Close raw file" }),
      );

      settle(broken());
      await screen.findByText("LC-1 still does not parse");
    });

    it("hands focus to the panel when the file parses under it", async () => {
      readTicketMock
        .mockResolvedValueOnce(broken())
        .mockResolvedValueOnce(detail());
      render(surface());
      await shown();

      fireEvent.click(screen.getByRole("button", { name: "Retry parse" }));
      await ready();

      // The modal is gone and so is the button focus was on. Focus follows the
      // layer rather than falling to the floor (`keyboard-focus-map.md:16-18`).
      expect(document.activeElement).toBe(screen.getByLabelText("Ticket LC-1"));
    });

    it("opens with Close focused when there is no retry to offer", async () => {
      readTicketMock.mockResolvedValue(degradedDetail({ readOnly: true }));
      render(panel());
      await shown();

      await opensOn("Close raw file");
    });
  });
});

/**
 * Markdown a careless editor would tidy: a setext heading, three bullet markers
 * in one list, a four-space indent, a trailing-space hard break, constructs the
 * subset does not render, and a fence whose interior spacing is load-bearing.
 *
 * Nothing here is a reserved heading, so it is a legal description
 * (`ticket.rs:738-750`).
 */
const NON_CANONICAL = [
  "Setext heading",
  "===",
  "",
  "*   a star bullet with loose spacing",
  "-  a dash bullet",
  "    - a four-space indent",
  "+ and a plus",
  "",
  "Trailing spaces here  ",
  "make the line above a hard break.",
  "",
  "> a block quote the subset does not render",
  "",
  "1. an ordered item the subset does not render",
  "",
  "```js",
  "const spacing = '  load   bearing  ';",
  "```",
  "",
  "\tA tab-indented line.",
].join("\n");

async function openTheEditor(description: string) {
  readTicketMock.mockResolvedValue(detail({ description }));
  render(surface());
  await ready();
  fireEvent.click(screen.getByRole("button", { name: /Edit description/ }));
  return screen.getByLabelText("Description") as HTMLTextAreaElement;
}

describe("the description editor (V0-12)", () => {
  it("shows Write and Preview tabs, six formatting buttons and Attach", async () => {
    const textarea = await openTheEditor("Check whether the round trip holds.");

    // Scoped to the editor's own tablist: the record below it has a pair of its
    // own now (LC-211), and `getAllByRole` reaches the whole panel.
    expect(
      [
        ...screen
          .getByRole("tablist", { name: "Description view" })
          .querySelectorAll('[role="tab"]'),
      ].map((tab) => tab.textContent),
    ).toEqual(["Write", "Preview"]);
    expect(screen.getByRole("tab", { name: "Write" })).toHaveProperty(
      "ariaSelected",
      "true",
    );
    // Six, no more and no fewer (`screen-specs.md:248-249`), and then Attach
    // after a hairline (LC-206). Scoped to the editor's own: the composer
    // below has the same seven now (LC-211).
    const toolbar = document.querySelector(".editor-toolbar")!;
    expect(
      Array.from(toolbar.querySelectorAll("button")).map((button) =>
        button.getAttribute("aria-label"),
      ),
    ).toEqual([
      "Bold",
      "Italic",
      "Code",
      "Bulleted list",
      "Task list",
      "Link",
      "Attach files",
    ]);
    expect(textarea.value).toBe("Check whether the round trip holds.");
  });

  it("previews the markdown as elements, and never as markup", async () => {
    await openTheEditor(
      "A **bold** claim\n\n- one\n- two\n\n<img src=x onerror=alert(1)>",
    );

    fireEvent.click(screen.getByRole("tab", { name: "Preview" }));

    const preview = screen.getByRole("tabpanel", { name: "Preview" });
    expect(preview.querySelector("strong")?.textContent).toBe("bold");
    expect(preview.querySelectorAll("li")).toHaveLength(2);
    // The one rule that matters: injected HTML is text, not DOM.
    expect(preview.querySelector("img")).toBeNull();
    expect(preview.textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("must-pass 2: hands the bytes the human typed to the write, untouched", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    const textarea = await openTheEditor(NON_CANONICAL);
    expect(textarea.value).toBe(NON_CANONICAL);

    // One word changes. Everything else must survive the round trip through the
    // editor, including a pass through the preview and back.
    const edited = NON_CANONICAL.replace("Trailing", "Trailingg");
    fireEvent.change(textarea, { target: { value: edited } });
    fireEvent.click(screen.getByRole("tab", { name: "Preview" }));
    fireEvent.click(screen.getByRole("tab", { name: "Write" }));
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0].edit.description).toBe(edited);
  });

  it("saves on ⌘↵ and cancels on Esc without closing the panel", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    const onClose = vi.fn();
    readTicketMock.mockResolvedValue(detail({ description: "Before." }));
    render(
      <>
        {panel({ onClose })}
        <ToastStack />
      </>,
    );
    await ready();
    fireEvent.click(screen.getByRole("button", { name: /Edit description/ }));

    const textarea = screen.getByLabelText("Description");
    fireEvent.change(textarea, { target: { value: "Cancelled." } });
    fireEvent.keyDown(textarea, { key: "Escape" });

    // Esc is the editor's, not the panel's (`keyboard-focus-map.md:91`).
    expect(onClose).not.toHaveBeenCalled();
    expect(editTicketMock).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Description")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Edit description/ }));
    const reopened = screen.getByLabelText("Description");
    // The cancelled draft is gone, not kept.
    expect(reopened).toHaveProperty("value", "Before.");
    fireEvent.change(reopened, { target: { value: "Saved by ⌘↵." } });
    fireEvent.keyDown(reopened, { key: "Enter", metaKey: true });

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0].edit).toEqual({
      description: "Saved by ⌘↵.",
    });
  });

  it("refuses to send a description the file already has", async () => {
    await openTheEditor("Check whether the round trip holds.");

    // `TicketDocument::apply` refuses an edit that changes nothing, so the
    // editor must not offer to send one.
    expect(screen.getByRole("button", { name: /^Save/ })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("wraps the selection a toolbar button is pressed on, and nothing else", async () => {
    const textarea = await openTheEditor("alpha beta gamma");
    textarea.setSelectionRange(6, 10);

    // The editor's Bold, not the composer's: both are on screen (LC-211).
    fireEvent.click(
      document.querySelector<HTMLButtonElement>(
        '.editor-toolbar button[aria-label="Bold"]',
      )!,
    );

    expect(textarea.value).toBe("alpha **beta** gamma");
  });

  it("renders the description as markdown before it is opened", async () => {
    readTicketMock.mockResolvedValue(
      detail({ description: "## Approach\n\n- first\n- second" }),
    );
    render(surface());
    await ready();

    const view = document.querySelector(".description-view");
    expect(view?.querySelectorAll("li")).toHaveLength(2);
    // A `##` under the panel's own `<h3>Description</h3>` is an h5, not a
    // second-level heading in the panel's outline.
    expect(view?.querySelector("h5")?.textContent).toBe("Approach");
  });

  it("hangs the Edit affordance off the section header, not the body (LC-99)", async () => {
    readTicketMock.mockResolvedValue(
      detail({ description: "The pairs that the panel already holds." }),
    );
    render(surface());
    await ready();

    // D-04: it was absolutely positioned over the rendered markdown, so it
    // painted itself across the first line of the body. The header row has
    // room, and nothing of the ticket's own text is under it there.
    const edit = screen.getByRole("button", { name: /Edit description/ });
    expect(edit.closest(".description-view")).toBeNull();
    expect(edit.closest("h3")?.textContent).toContain("Description");
    // And it is the only way in: the body is not a second click target.
    expect(
      screen.getAllByRole("button", { name: /description/i }),
    ).toHaveLength(1);
  });

  it("leaves an empty description its own invitation, and no second one (LC-99)", async () => {
    readTicketMock.mockResolvedValue(detail({ description: "" }));
    render(surface());
    await ready();

    // An empty description is its own invitation, so the header stays bare —
    // two affordances for one editor would be two Tab stops for one job.
    expect(
      screen.queryByRole("button", { name: /Edit description/ }),
    ).toBeNull();
    const add = screen.getByRole("button", { name: /Add a description/ });
    expect(
      screen.getAllByRole("button", { name: /description/i }),
    ).toHaveLength(1);
    fireEvent.click(add);
    expect(screen.getByLabelText("Description")).toHaveProperty("value", "");
  });
});

/**
 * The panel's own fields, against the prototype they were drawn from:
 * `cc_screens_diff.md` D-3E through D-3I, filed as LC-106 → LC-110.
 *
 * Each of these is a piece of the same claim — the panel's inputs should read
 * as the record continuing, not as a form bolted under it — so they are held
 * together rather than one per section.
 */
describe("the panel's fields read as the record, not as a form", () => {
  it("draws the add-row as the checklist's next row (LC-106)", async () => {
    render(surface());
    await ready();

    const boxes = document.querySelectorAll<HTMLInputElement>(
      ".checklist-add input",
    );
    const [box, field] = boxes;
    // The box is drawn and never offered: the same control the rows above
    // carry, so the column lines up, but disabled — no Tab stop — and hidden
    // from assistive technology, which has the field's own name to go on.
    expect(box.type).toBe("checkbox");
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    expect(box.getAttribute("aria-hidden")).toBe("true");
    expect(field).toBe(screen.getByLabelText("Add a checklist item"));
  });

  it("appends on Enter and leaves focus in the field (LC-106)", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    const field = screen.getByLabelText<HTMLInputElement>(
      "Add a checklist item",
    );
    field.focus();
    fireEvent.change(field, { target: { value: "Walk the panel" } });
    fireEvent.submit(field.form!);

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0].edit).toEqual({
      addChecklistItems: ["Walk the panel"],
    });
    // Cleared and still focused, which is what makes a list typeable in one
    // pass (`keyboard-focus-map.md:67`).
    expect(field.value).toBe("");
    expect(document.activeElement).toBe(field);
  });

  /**
   * And rapid entry is what that focus is *for*, so the second item of it has to
   * survive the first item's round trip. One hash means one edit at a time, and
   * until LC-193 that meant the second Enter was refused in silence — the field
   * had already been cleared, so the text was simply gone. It queues now, and
   * goes as one edit the moment the disk is free.
   */
  it("keeps an item typed while the first one's write is out (LC-193)", async () => {
    let land: (result: WriteResult) => void = () => {};
    editTicketMock.mockReturnValueOnce(
      new Promise<WriteResult>((resolve) => {
        land = resolve;
      }),
    );
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    const field = screen.getByLabelText<HTMLInputElement>(
      "Add a checklist item",
    );
    field.focus();
    fireEvent.change(field, { target: { value: "First" } });
    fireEvent.submit(field.form!);
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));

    // The disk still has the first one. This is the keystroke that used to
    // vanish: the field clears, and nothing was written.
    fireEvent.change(field, { target: { value: "Second" } });
    fireEvent.submit(field.form!);
    fireEvent.change(field, { target: { value: "Third" } });
    fireEvent.submit(field.form!);
    expect(field.value).toBe("");
    expect(editTicketMock).toHaveBeenCalledTimes(1);

    land(writeResult());
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    // Both of them, in the order they were typed, and in one write — the queue
    // is what the disk was busy with, not two round trips.
    expect(editTicketMock.mock.calls[1][0].edit).toEqual({
      addChecklistItems: ["Second", "Third"],
    });
  });

  /**
   * The other half of that promise, and the half LC-193 was filed about: the
   * appended row lands where the field was standing, so the field moves a row
   * down a pane that does not follow it, and one Enter can put it under the
   * bottom edge. jsdom lays nothing out, so what is held here is the call and
   * the condition on it — `perf/checklist-probe.mjs` is what measures the boxes.
   */
  it("brings the add-row back into view as the list grows (LC-193)", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    readTicketMock.mockResolvedValueOnce(detail()).mockResolvedValue(
      detail({
        checklist: [
          ...detail().ticket!.checklist,
          { id: "ck_3", text: "Walk the panel", checked: false },
        ],
      }),
    );
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    const field = screen.getByLabelText<HTMLInputElement>(
      "Add a checklist item",
    );
    field.focus();
    fireEvent.change(field, { target: { value: "Walk the panel" } });
    fireEvent.submit(field.form!);

    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    expect(scrolled.mock.instances[0]).toBe(field);
    expect(scrolled.mock.calls[0][0]).toEqual({ block: "nearest" });
  });

  it("leaves the scroll alone when a list grows under somebody else (LC-193)", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    readTicketMock.mockResolvedValue(detail());
    const { rerender } = render(surface());
    await ready();

    // The field is not where the human is; an item an external write appended
    // must not move the page under whatever they are reading.
    readTicketMock.mockResolvedValue(
      detail({
        checklist: [
          ...detail().ticket!.checklist,
          { id: "ck_3", text: "Appended by an agent", checked: false },
        ],
      }),
    );
    rerender(surface({ reloadSignal: 2 }));

    await screen.findByText("Appended by an agent");
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("holds the Comment button back until there is a comment (LC-107)", async () => {
    render(surface());
    await ready();

    // A disabled button over an empty field was a control that could never be
    // pressed and a Tab stop that led nowhere. ⌘↵ is the way in until there is
    // something to post.
    expect(screen.queryByRole("button", { name: "Comment" })).toBeNull();

    const field = screen.getByLabelText("Comment");
    fireEvent.change(field, { target: { value: "Looks right to me." } });
    expect(screen.getByRole("button", { name: "Comment" })).toBeTruthy();

    // Whitespace is not something to post, and the button says so by leaving.
    fireEvent.change(field, { target: { value: "   " } });
    expect(screen.queryByRole("button", { name: "Comment" })).toBeNull();
  });

  it("still posts on ⌘↵ with no button on screen (LC-107)", async () => {
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();

    const field = screen.getByLabelText("Comment");
    fireEvent.change(field, { target: { value: "Posted by ⌘↵." } });
    fireEvent.keyDown(field, { key: "Enter", metaKey: true });

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0].edit).toEqual({
      comment: "Posted by ⌘↵.",
    });
  });

  /*
   * The other half of LC-107 and LC-108 — that neither field draws a native
   * resize grabber — is a declaration rather than a rendered node, and jsdom
   * loads no stylesheet, so `getComputedStyle` here would report the initial
   * value whichever way the file reads. `scripts/field-guard.mjs` holds it.
   */

  it("counts the activity entries on its tab (LC-109)", async () => {
    readTicketMock.mockResolvedValue(
      detail({ activity: [humanEvent(), agentEvent()] }),
    );
    // Never settles, so the optimistic entry stays on screen to be counted.
    editTicketMock.mockReturnValue(new Promise<WriteResult>(() => {}));
    render(surface());
    await ready();

    expect(tabCount("Activity")).toBe("2");

    const field = screen.getByLabelText("Comment");
    fireEvent.change(field, { target: { value: "One more." } });
    fireEvent.keyDown(field, { key: "Enter", metaKey: true });

    // Posting is optimistic, so the entry is on screen before the file has it —
    // and a tab that said one fewer than the reader can see would be the one
    // place the panel argued with itself.
    expect(document.querySelector(".timeline-entry.pending")).toBeTruthy();
    expect(tabCount("Activity")).toBe("3");
  });

  it("strikes a settled tick through, and leaves an acknowledged one alone (LC-110)", async () => {
    const opened = [
      { id: "ck_1", text: "Let an agent read this ticket", checked: true },
      { id: "ck_2", text: "Review what it changed", checked: false },
    ];
    const both = [
      opened[0],
      { id: "ck_2", text: "Review what it changed", checked: true },
    ];
    readTicketMock
      .mockResolvedValueOnce(detail({ checklist: opened }))
      .mockResolvedValueOnce(
        detail({ contentHash: "hash-2", checklist: both }),
      );
    const view = render(panel());
    await ready();

    // Checked on disk when the panel opened, so it is settled: `ink-3` and a
    // line through it (`components.md:218`).
    expect(checklistRow("Let an agent read this ticket").className).toContain(
      "checked",
    );
    expect(checklistRow("Review what it changed").className).not.toContain(
      "checked",
    );

    // The watcher reported a change to this ticket.
    view.rerender(panel({ reloadSignal: 4, mark: externalTick() }));

    await waitFor(() =>
      expect(checklistRow("Review what it changed").className).toContain(
        "acknowledged",
      ),
    );
    // Both modifiers are true and the stylesheet lets the acknowledgement win: a row an
    // agent ticked while the human was looking at it is news to read rather
    // than a line to skip (`components.md:219`).
    expect(checklistRow("Review what it changed").className).toContain(
      "checked",
    );
    expect(
      checklistRow("Let an agent read this ticket").className,
    ).not.toContain("acknowledged");
  });
});

/**
 * The properties rail (LC-227).
 *
 * A project turns each of the four on for itself, so the rail's shape is the
 * project's and not the panel's — and the rule underneath every case here is
 * that a ticket carrying a value for a property the project has *off* keeps it.
 * Nothing on this surface writes a file to tidy one up.
 */
describe("the properties rail", () => {
  const withAll: PropertiesConfig = {
    type: {
      enabled: true,
      values: { bug: { name: "Bug", color: "red" } },
    },
    due: { enabled: true, attentionDays: 7 },
    start: { enabled: true },
    estimate: {
      ...NO_PROPERTIES.estimate,
      enabled: true,
      values: ["xs", "s", "m", "l", "xl"],
    },
  };

  function railRows() {
    return [...document.querySelectorAll(".panel-rail .rail-label")].map(
      (label) => label.textContent,
    );
  }

  it("shows only the properties the project turned on", async () => {
    render(
      panel({
        properties: {
          ...NO_PROPERTIES,
          due: { enabled: true, attentionDays: 7 },
        },
      }),
    );
    await ready();
    expect(railRows()).toEqual(["Status", "Priority", "Due Date", "Labels"]);
  });

  it("reads in one order: what it is, what kind of work, when, then the free axis", async () => {
    // Labels last because they are the only row that grows — a list of chips at
    // the foot of a rail costs nothing when it wraps, and the same list in the
    // middle moves everything under it. Start above Due: chronological, and the
    // pair the forward-only rule is a trade for.
    render(panel({ properties: withAll }));
    await ready();
    expect(railRows()).toEqual([
      "Status",
      "Priority",
      "Type",
      "Estimate",
      "Start Date",
      "Due Date",
      "Labels",
    ]);
  });

  it("draws none of the four for a project that has turned them all off", async () => {
    readTicketMock.mockResolvedValue(
      detail({ properties: { due: "2026-09-28", type: "bug" } }),
    );
    render(panel());
    await ready();
    expect(railRows()).toEqual(["Status", "Priority", "Labels"]);
    // Off is not gone: nothing here offered to remove what the file carries.
    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("writes a date in the shape the format stores, whatever was typed", async () => {
    readTicketMock.mockResolvedValue(detail());
    editTicketMock.mockResolvedValue(writeResult());
    render(panel({ properties: withAll }));
    await ready();

    const due = screen.getByLabelText("Due Date") as HTMLInputElement;
    fireEvent.change(due, { target: { value: "28 Sep" } });
    fireEvent.keyDown(due, { key: "Enter" });

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0].edit).toEqual({ due: "2026-09-28" });
  });

  it("sends null for a clear, because absent and cleared are one thing on disk", async () => {
    // The distinction lives in the edit command; this is the surface that has
    // to draw it.
    readTicketMock.mockResolvedValue(
      detail({ properties: { due: "2026-09-28" } }),
    );
    editTicketMock.mockResolvedValue(writeResult());
    render(panel({ properties: withAll }));
    await ready();

    const due = screen.getByLabelText("Due Date") as HTMLInputElement;
    fireEvent.change(due, { target: { value: "" } });
    fireEvent.keyDown(due, { key: "Enter" });

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0].edit).toEqual({ due: null });
  });

  it("writes an estimate as the slug the project stores", async () => {
    readTicketMock.mockResolvedValue(detail());
    editTicketMock.mockResolvedValue(writeResult());
    render(panel({ properties: withAll }));
    await ready();

    fireEvent.click(screen.getByRole("button", { name: "XL" }));
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0].edit).toEqual({ estimate: "xl" });
  });

  it("offers a way back out of a type, which is a clear and not a value", async () => {
    readTicketMock.mockResolvedValue(detail({ properties: { type: "bug" } }));
    editTicketMock.mockResolvedValue(writeResult());
    render(panel({ properties: withAll }));
    await ready();

    fireEvent.click(screen.getByRole("button", { name: "Type: Bug" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "None" }));
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0].edit).toEqual({ type: null });
  });

  it("shows a type slug the project does not define, rather than nothing", async () => {
    // Invariant 16 in the rail: a slug an agent wrote is preserved and rendered
    // as itself. The alternative is a row that reads as empty on a ticket that
    // is not.
    readTicketMock.mockResolvedValue(detail({ properties: { type: "epic" } }));
    render(panel({ properties: withAll }));
    await ready();
    expect(screen.getByRole("button", { name: "Type: epic" })).toBeTruthy();
  });

  it("keeps a date it cannot read, and says so rather than writing over it", async () => {
    readTicketMock.mockResolvedValue(
      detail({ properties: { due: "28 Sep 2026" } }),
    );
    render(panel({ properties: withAll }));
    await ready();

    const due = screen.getByLabelText("Due Date") as HTMLInputElement;
    expect(due.value).toBe("28 Sep 2026");
    // A blur is not an edit. Normalising here would be the panel correcting a
    // file on a gesture nobody meant as a change.
    fireEvent.blur(due);
    expect(editTicketMock).not.toHaveBeenCalled();
  });

  it("names the property in the toast, and takes it back", async () => {
    readTicketMock.mockResolvedValue(detail());
    editTicketMock.mockResolvedValue(writeResult());
    render(
      <>
        {panel({ properties: withAll })}
        <ToastStack />
      </>,
    );
    await ready();

    const start = screen.getByLabelText("Start Date") as HTMLInputElement;
    fireEvent.change(start, { target: { value: "2026-10-20" } });
    fireEvent.keyDown(start, { key: "Enter" });

    expect(await screen.findByText("LC-1 Start → 2026-10-20")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0].edit).toEqual({ start: null });
  });

  it("takes it back with the key the toast names, not only the button", async () => {
    // The half a rail full of text fields nearly lost. `Enter` commits without
    // moving the caret, so `⌘Z` is pressed inside a field still holding the
    // text that was typed — and `keyboard-focus-map.md:13-15` gives the key to
    // the OS wherever a field has an edit of its own to give back. The offer
    // would have been on screen and unreachable, which is LC-220 exactly
    // (`fieldUndo.ts`).
    readTicketMock.mockResolvedValue(detail());
    editTicketMock.mockResolvedValue(writeResult());
    render(
      <>
        {panel({ properties: withAll })}
        <ToastStack />
      </>,
    );
    await ready();

    const start = screen.getByLabelText("Start Date") as HTMLInputElement;
    start.focus();
    // `input` rather than `change`: the tracker watches the event typing fires,
    // and a test that skipped it would pass with or without the fix.
    fireEvent.input(start, { target: { value: "2026-10-20" } });
    fireEvent.keyDown(start, { key: "Enter" });

    expect(await screen.findByText("LC-1 Start → 2026-10-20")).toBeTruthy();
    fireEvent.keyDown(start, { key: "z", metaKey: true });
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0].edit).toEqual({ start: null });
  });
});

/**
 * Rewording and withdrawing a comment, as writes (LC-241q).
 *
 * `Timeline.test.tsx` holds which entries carry the two buttons and what a
 * commit hands back. This holds what reaches the file, and the half that only
 * the panel knows: the inverse each gesture is offered back by.
 */
describe("a comment the human wrote", () => {
  function edited(): ActivityEvent {
    return {
      ...humanEvent(),
      editedAt: "2026-07-30T11:59:30Z",
    };
  }

  function openEditor() {
    fireEvent.click(screen.getByRole("button", { name: "Edit your comment" }));
    return screen.getByLabelText("Edit your comment") as HTMLTextAreaElement;
  }

  beforeEach(() => {
    editTicketMock.mockResolvedValue(writeResult());
  });

  it("writes the new words against the record they replace", async () => {
    render(surface());
    await ready();

    const field = openEditor();
    fireEvent.change(field, { target: { value: "Started on this." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toMatchObject({
      expectedHash: "hash-1",
      edit: {
        editComment: { eventId: "evt_human", text: "Started on this." },
      },
    });
  });

  it("offers the words it replaced back", async () => {
    render(surface());
    await ready();

    const field = openEditor();
    fireEvent.change(field, { target: { value: "Started on this." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/LC-1 comment edited/);
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: {
        editComment: { eventId: "evt_human", text: "Starting on this." },
      },
    });
  });

  it("withdraws the record it names", async () => {
    render(surface());
    await ready();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete your comment" }),
    );

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(1));
    expect(editTicketMock.mock.calls[0][0]).toMatchObject({
      edit: { removeComment: "evt_human" },
    });
  });

  /**
   * The instant, not a fresh comment. A re-post would land at the end of the
   * stream, and the comment that was withdrawn was in the middle of one — the
   * same argument a removed checklist row's restore makes for naming the row it
   * followed instead of appending.
   */
  it("puts a withdrawn comment back where it was said", async () => {
    render(surface());
    await ready();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete your comment" }),
    );
    await screen.findByText(/LC-1 comment deleted/);
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: {
        restoreComment: {
          text: "Starting on this.",
          occurredAt: "2026-07-30T11:58:00Z",
        },
      },
    });
  });

  it("carries an edit back with the comment it was made on", async () => {
    readTicketMock.mockResolvedValue(detail({ activity: [edited()] }));
    render(surface());
    await ready();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete your comment" }),
    );
    await screen.findByText(/LC-1 comment deleted/);
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0]).toMatchObject({
      edit: { restoreComment: { editedAt: "2026-07-30T11:59:30Z" } },
    });
  });

  it("says an edited comment was edited, beside its age", async () => {
    readTicketMock.mockResolvedValue(detail({ activity: [edited()] }));
    render(surface());
    await ready();

    expect(screen.getByText(/· edited$/)).toBeTruthy();
  });

  it("leaves an agent's comment alone", async () => {
    readTicketMock.mockResolvedValue(
      detail({
        activity: [
          {
            id: "evt_said",
            kind: "comment",
            occurredAt: "2026-07-30T11:57:00Z",
            actor: { type: "agent", id: "claude-code", name: "Claude Code" },
            changes: [],
            body: "### Claude Code commented\n\nPicked this up.",
          },
        ],
      }),
    );
    render(surface());
    await ready();

    expect(screen.getByText("Picked this up.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /your comment/ })).toBeNull();
  });

  /**
   * The banner, not a toast — a comment edit is refused for the same reason
   * every other write is, and V0-29's argument does not stop at state.
   */
  it("raises the conflict banner when the file moved under it", async () => {
    editTicketMock.mockRejectedValue({
      code: "conflict",
      message: "The file changed on disk",
      recoverable: true,
    });
    render(surface());
    await ready();

    const field = openEditor();
    fireEvent.change(field, { target: { value: "Started on this." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await screen.findByRole("button", { name: /Keep mine/ });
  });
});

/**
 * The handle's own behaviour is `PanelResizeHandle.test.tsx`. What matters here
 * is that the panel has one, first, because the Tab order matches the visual
 * order and the handle is the panel's leftmost edge
 * (`keyboard-focus-map.md:65`).
 */
describe("the panel's width", () => {
  it("opens with the resize handle as its first stop", async () => {
    render(surface());
    await ready();

    const handle = screen.getByRole("separator", { name: "Panel width" });
    const panel = handle.closest(".ticket-panel");
    expect(panel?.firstElementChild).toBe(handle);
  });
});

/** A registered attachment, as the registry holds one (LC-206). */
function attachment(
  id: string,
  name: string,
  mediaType: string,
  size: number,
): Attachment {
  return {
    id,
    file: `attachments/${id}-${name}`,
    name,
    mediaType,
    size,
    addedAt: "2026-07-30T11:00:00Z",
    addedBy: { type: "human", id: "local" },
  };
}

/**
 * LC-206, slice 4: a link into the ticket's own `attachments/` renders as the
 * file it names, in the description and in a comment. Which node a link
 * becomes is `markdown.test.ts`; this is what each one does on screen.
 */
describe("attachments where the text links them (LC-206)", () => {
  const SHOT = attachment(
    "att_8e31",
    "failure-state.png",
    "image/png",
    2_400_000,
  );
  const FILM = attachment(
    "att_1c07",
    "drag-repro.mov",
    "video/quicktime",
    8_700_000,
  );
  const LOG = attachment("att_7d2a", "console.log", "text/plain", 48_000);
  const GONE = attachment("att_42bf", "before.png", "image/png", 1_100_000);

  function withAttachments(description: string, activity?: ActivityEvent[]) {
    return detail({
      description,
      activity,
      attachments: [SHOT, FILM, LOG, GONE],
      missingAttachments: [GONE.id],
      orphanAttachments: [
        {
          file: "attachments/att_9a10-notes.txt",
          size: 3000,
          mediaType: "text/plain",
        },
      ],
    });
  }

  const DESCRIPTION = [
    "![Failure state](./attachments/att_8e31-failure-state.png)",
    "",
    "[drag-repro.mov](./attachments/att_1c07-drag-repro.mov)",
    "",
    "See [console.log](./attachments/att_7d2a-console.log), [notes](./attachments/att_9a10-notes.txt) and ![before](./attachments/att_42bf-before.png).",
  ].join("\n");

  it("draws each link as its file, through the scheme Rust owns", async () => {
    readTicketMock.mockResolvedValue(withAttachments(DESCRIPTION));
    render(surface());
    await ready();

    const image = screen.getByRole("button", {
      name: "Failure state, image. Open full size",
    });
    expect(image.querySelector("img")?.getAttribute("src")).toBe(
      "longclaw-attachment://localhost/project-1/LC-1/attachments/att_8e31-failure-state.png",
    );

    const video = screen.getByLabelText("drag-repro.mov, video");
    expect(video.tagName).toBe("VIDEO");
    expect(video.hasAttribute("controls")).toBe(true);
    expect(video.hasAttribute("autoplay")).toBe(false);

    const chip = screen.getByRole("button", {
      name: "console.log, text/plain, 48 KB. Opens in its default app",
    });
    expect(chip.textContent).toBe("console.logtext/plain · 48 KB");

    expect(
      screen.getByRole("img", {
        name: "att_9a10-notes.txt, removed from this ticket",
      }).textContent,
    ).toBe("Removed");
    expect(
      screen.getByRole("img", { name: "before.png, unavailable" }).textContent,
    ).toBe("Unavailable");
  });

  it("still draws an archived ticket's attachments (story 39)", async () => {
    const base = withAttachments(DESCRIPTION);
    readTicketMock.mockResolvedValue({
      ...base,
      ticket: { ...base.ticket!, archivedAt: "2026-10-01T09:00:00Z" },
    });
    render(
      <>
        {panel({ archived: true })}
        <ToastStack />
      </>,
    );
    await ready();
    screen.getByText("archived");

    const image = screen.getByRole("button", {
      name: "Failure state, image. Open full size",
    });
    expect(image.querySelector("img")?.getAttribute("src")).toBe(
      "longclaw-attachment://localhost/project-1/LC-1/attachments/att_8e31-failure-state.png",
    );
    screen.getByRole("button", {
      name: "console.log, text/plain, 48 KB. Opens in its default app",
    });
  });

  it("offers Show in Finder, not Open, for a file macOS might run", async () => {
    const SCRIPT = attachment("att_5c11", "fix.command", "text/plain", 120);
    readTicketMock.mockResolvedValue(
      detail({
        description: "Run [fix.command](./attachments/att_5c11-fix.command).",
        attachments: [SCRIPT],
        unopenableAttachments: [SCRIPT.id],
      }),
    );
    render(surface());
    await ready();

    const chip = screen.getByRole("button", {
      name: "fix.command, text/plain, 120 B. Shows in Finder",
    });
    expect(chip.getAttribute("title")).toBe("Show in Finder");
    fireEvent.click(chip);
    expect(revealAttachmentMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      SCRIPT.file,
    );
    expect(openAttachmentMock).not.toHaveBeenCalled();

    // Its References row has no Open either: Show in Finder is the way to it.
    fireEvent.click(screen.getByRole("button", { name: /^References/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Actions for fix.command" }),
    );
    const menu = screen.getByRole("menu", { name: "Actions for fix.command" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Show in Finder", "RemoveFile kept"]);
  });

  it("opens an image in the viewer, and Esc puts focus back on it", async () => {
    readTicketMock.mockResolvedValue(withAttachments(DESCRIPTION));
    render(surface());
    await ready();

    const image = screen.getByRole("button", {
      name: "Failure state, image. Open full size",
    });
    image.focus();
    fireEvent.click(image);

    const viewer = screen.getByRole("dialog", { name: "failure-state.png" });
    expect(viewer.textContent).toContain("image/png · 2.4 MB");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Close" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(openAttachmentMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      SHOT.file,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show in Finder" }));
    expect(revealAttachmentMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      SHOT.file,
    );

    fireEvent.keyDown(viewer, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(image);
  });

  it("opens a chip in its default app, and says so when macOS will not", async () => {
    readTicketMock.mockResolvedValue(withAttachments(DESCRIPTION));
    openAttachmentMock.mockRejectedValueOnce({
      code: "unsupported_media_type",
      message: "console.log isn’t opened from LongClaw.",
      recoverable: true,
    });
    render(surface());
    await ready();

    fireEvent.click(
      screen.getByRole("button", { name: /^console\.log, text\/plain/ }),
    );
    expect(openAttachmentMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      LOG.file,
    );
    await screen.findByText("console.log isn’t opened from LongClaw.");
  });

  it("draws an image a comment links, and opens the same viewer", async () => {
    const comment: ActivityEvent = {
      ...humanEvent(),
      body: "### You commented\n\n![Failure state](./attachments/att_8e31-failure-state.png)",
    };
    readTicketMock.mockResolvedValue(
      withAttachments("Plain words.", [comment]),
    );
    render(surface());
    await ready();
    fireEvent.click(screen.getByRole("tab", { name: /^Comments/ }));

    fireEvent.click(
      screen.getByRole("button", {
        name: "Failure state, image. Open full size",
      }),
    );
    screen.getByRole("dialog", { name: "failure-state.png" });
  });
});

/**
 * LC-206, slice 5: the References section, between Description and Checklist.
 * Collapsed until asked for or until a file lands; five rows, then View all;
 * one ⋮ per row with every action the row has.
 */
describe("the References section (LC-206)", () => {
  const SHOT = attachment(
    "att_8e31",
    "failure-state.png",
    "image/png",
    2_400_000,
  );
  const LOG = {
    ...attachment("att_7d2a", "console.log", "text/plain", 48_000),
    addedBy: { type: "agent" as const, id: "claude-code", name: "Claude Code" },
  };
  const GONE = attachment("att_42bf", "before.png", "image/png", 1_100_000);
  const SPEC: TicketReference = {
    id: "ref_1a2b",
    path: "docs/specs/LC-1-round-trip.md",
    addedAt: "2026-07-30T10:00:00Z",
    addedBy: { type: "agent", id: "claude-code", name: "Claude Code" },
  };
  /** A removal the activity recorded, which is what made the orphan below. */
  const REMOVAL: ActivityEvent = {
    id: "evt_removed",
    kind: "update",
    occurredAt: "2026-07-30T11:30:00Z",
    actor: { type: "human", id: "local" },
    changes: [{ field: "attachments.att_9a10.removed", from: "notes.txt" }],
    body: "### You updated this ticket",
  };

  function withFiles(options?: Parameters<typeof detail>[0]) {
    return detail({
      attachments: [SHOT, LOG, GONE],
      missingAttachments: [GONE.id],
      orphanAttachments: [
        {
          file: "attachments/att_9a10-notes.txt",
          size: 3000,
          mediaType: "text/plain",
        },
      ],
      references: [SPEC],
      activity: [humanEvent(), REMOVAL],
      ...options,
    });
  }

  function toggle() {
    return screen.getByRole("button", { name: /^References/ });
  }

  function rowMenu(name: string) {
    fireEvent.click(
      screen.getByRole("button", { name: `Actions for ${name}` }),
    );
    return screen.getByRole("menu", { name: `Actions for ${name}` });
  }

  it("sits collapsed between Description and Checklist, with its count", async () => {
    readTicketMock.mockResolvedValue(withFiles());
    render(surface());
    await ready();

    const headings = screen
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    const at = headings.findIndex((text) => text?.startsWith("References"));
    expect(headings[at - 1]).toMatch(/^Description/);
    expect(headings[at + 1]).toMatch(/^Checklist/);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().textContent).toBe("References5");
    expect(screen.queryByText("failure-state.png")).toBeNull();
  });

  it("lists files, then the not-attached, then docs, each with its facts", async () => {
    readTicketMock.mockResolvedValue(withFiles());
    render(surface());
    await ready();
    fireEvent.click(toggle());

    const rows = screen
      .getAllByRole("listitem")
      .filter((row) => row.classList.contains("attachment-row"));
    expect(rows.map((row) => row.querySelector("strong")?.textContent)).toEqual(
      [
        "failure-state.png",
        "console.log",
        "before.png",
        "notes.txt",
        "LC-1-round-trip.md",
      ],
    );
    expect(rows[0].textContent).toContain("image/png · 2.4 MB · You · 1h");
    expect(rows[1].textContent).toContain(
      "text/plain · 48 KB · Claude Code · 1h",
    );
    expect(rows[2].textContent).toContain("missing");
    expect(rows[2].textContent).toContain(
      "File not found · image/png · You · 1h",
    );
    expect(rows[3].textContent).toContain("not attached");
    expect(rows[3].textContent).toContain(
      "Removed 30m — file kept · text/plain · 3 KB",
    );
    expect(rows[4].textContent).toContain("docs/specs/ · Claude Code · 2h");
  });

  it("says what belongs there when there is nothing", async () => {
    render(surface());
    await ready();
    expect(toggle().textContent).toBe("References0");
    fireEvent.click(toggle());
    screen.getByText(/^Nothing here yet\. Paste or drop a file/);
  });

  it("shows five rows, then View all, then Show fewer", async () => {
    const many = Array.from({ length: 7 }, (_, index) =>
      attachment(`att_${index}0`, `shot-${index}.png`, "image/png", 1000),
    );
    readTicketMock.mockResolvedValue(
      detail({ attachments: many, activity: [humanEvent()] }),
    );
    render(surface());
    await ready();
    fireEvent.click(toggle());

    const rowCount = () => document.querySelectorAll(".attachment-row").length;
    expect(rowCount()).toBe(5);
    fireEvent.click(screen.getByRole("button", { name: "View all 7" }));
    expect(rowCount()).toBe(7);
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(rowCount()).toBe(5);
  });

  it("opens by itself when a file lands, and shows it past the five", async () => {
    const five = Array.from({ length: 5 }, (_, index) =>
      attachment(`att_${index}0`, `shot-${index}.png`, "image/png", 1000),
    );
    const landed = attachment("att_ff", "new.png", "image/png", 1000);
    readTicketMock
      .mockResolvedValueOnce(detail({ attachments: five }))
      .mockResolvedValueOnce(detail({ attachments: [...five, landed] }));
    const { rerender } = render(surface());
    await ready();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");

    rerender(surface({ reloadSignal: 1 }));
    await screen.findByText("new.png");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelectorAll(".attachment-row").length).toBe(6);
  });

  it("gives each kind of row the menu it has", async () => {
    readTicketMock.mockResolvedValue(withFiles());
    render(surface());
    await ready();
    fireEvent.click(toggle());

    const labels = (menu: HTMLElement) =>
      Array.from(menu.querySelectorAll('[role="menuitem"]')).map(
        (row) => row.textContent,
      );
    expect(labels(rowMenu("failure-state.png"))).toEqual([
      "View",
      "Show in Finder",
      "RemoveFile kept",
    ]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(labels(rowMenu("console.log"))).toEqual([
      "Open",
      "Show in Finder",
      "RemoveFile kept",
    ]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(labels(rowMenu("before.png"))).toEqual(["RemoveFile kept"]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(labels(rowMenu("notes.txt"))).toEqual([
      "Show in Finder",
      "Re-attach",
    ]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(labels(rowMenu("LC-1-round-trip.md"))).toEqual([
      "Open",
      "Show in Finder",
      "Remove",
    ]);
  });

  it("views an image and reveals a file from its menu", async () => {
    readTicketMock.mockResolvedValue(withFiles());
    render(surface());
    await ready();
    fireEvent.click(toggle());

    fireEvent.click(
      within(rowMenu("failure-state.png")).getByRole("menuitem", {
        name: "View",
      }),
    );
    screen.getByRole("dialog", { name: "failure-state.png" });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    fireEvent.click(
      within(rowMenu("notes.txt")).getByRole("menuitem", {
        name: "Show in Finder",
      }),
    );
    expect(revealAttachmentMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      "attachments/att_9a10-notes.txt",
    );
  });

  it("removes without asking, and Undo puts the record back where it was", async () => {
    readTicketMock.mockResolvedValue(withFiles());
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();
    fireEvent.click(toggle());

    fireEvent.click(
      within(rowMenu("console.log")).getByRole("menuitem", { name: /^Remove/ }),
    );
    await screen.findByText("LC-1 removed · console.log");
    expect(editTicketMock.mock.calls[0][0]).toMatchObject({
      expectedHash: "hash-1",
      edit: { removeAttachment: "att_7d2a" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0].edit).toEqual({
      restoreAttachment: {
        id: "att_7d2a",
        file: LOG.file,
        name: "console.log",
        addedAt: LOG.addedAt,
        addedBy: LOG.addedBy,
        after: "att_8e31",
      },
    });
  });

  it("removes a doc reference the same way", async () => {
    readTicketMock.mockResolvedValue(withFiles());
    editTicketMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();
    fireEvent.click(toggle());

    fireEvent.click(
      within(rowMenu("LC-1-round-trip.md")).getByRole("menuitem", {
        name: /^Remove/,
      }),
    );
    await screen.findByText("LC-1 removed · LC-1-round-trip.md");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await waitFor(() => expect(editTicketMock).toHaveBeenCalledTimes(2));
    expect(editTicketMock.mock.calls[1][0].edit).toEqual({
      restoreReference: {
        id: SPEC.id,
        path: SPEC.path,
        addedAt: SPEC.addedAt,
        addedBy: SPEC.addedBy,
      },
    });
  });

  it("re-attaches a file that is not attached", async () => {
    readTicketMock.mockResolvedValue(withFiles());
    reattachAttachmentMock.mockResolvedValue(writeResult());
    render(surface());
    await ready();
    fireEvent.click(toggle());

    fireEvent.click(
      within(rowMenu("notes.txt")).getByRole("menuitem", { name: "Re-attach" }),
    );
    await screen.findByText("LC-1 re-attached · notes.txt");
    expect(reattachAttachmentMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      "attachments/att_9a10-notes.txt",
      "hash-1",
    );
  });

  it("takes a file that came in through a comment to that comment", async () => {
    const comment: ActivityEvent = {
      ...humanEvent(),
      id: "evt_with_log",
      body: "### You commented\n\nConsole: [console.log](./attachments/att_7d2a-console.log)",
    };
    readTicketMock.mockResolvedValue(withFiles({ activity: [comment] }));
    render(surface());
    await ready();
    fireEvent.click(screen.getByRole("tab", { name: /^Activity/ }));
    fireEvent.click(toggle());

    expect(
      screen.queryByRole("button", {
        name: "Go to the comment that added failure-state.png",
      }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Go to the comment that added console.log",
      }),
    );
    expect(
      screen
        .getByRole("tab", { name: /^Comments/ })
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      document
        .querySelector('[data-event="evt_with_log"]')
        ?.classList.contains("reference-target"),
    ).toBe(true);
  });
});

/**
 * LC-206, slice 6: a file pasted, dropped or chosen into the description
 * editor or the composer is written into the ticket, and its link lands where
 * the caret was. What the core does with the bytes is `tests/attachments.rs`.
 */
describe("attaching where it is written about (LC-206)", () => {
  const SHOT = attachment("att_8e31", "failure-state.png", "image/png", 2_400);
  const NOTES = attachment("att_9a10", "notes.txt", "text/plain", 300);

  function attached(record: Attachment) {
    return { attachment: record, written: writeResult() };
  }

  function png(name = "failure-state.png", size = 2_400) {
    return new File([new Uint8Array(size)], name, { type: "image/png" });
  }

  function paste(field: HTMLElement, files: File[]) {
    fireEvent.paste(field, {
      clipboardData: { files, types: ["Files"], getData: () => "" },
    });
  }

  function drop(target: HTMLElement, files: File[]) {
    const dataTransfer = { files, types: ["Files"], dropEffect: "none" };
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });
  }

  function composer() {
    return screen.getByLabelText("Comment") as HTMLTextAreaElement;
  }

  it("pastes a file into the description as an image link, at the caret", async () => {
    attachSourceMock.mockResolvedValue(attached(SHOT));
    const field = await openTheEditor("Before after");
    fireEvent.change(field, { target: { value: "Before  after" } });
    field.setSelectionRange(7, 7);

    paste(field, [png()]);
    expect(field.value).toBe("Before ![Attaching failure-state.png…]() after");
    screen.getByText("Attaching failure-state.png · 2 KB…");

    await screen.findByText("Attached failure-state.png");
    expect(attachSourceMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      "hash-1",
      expect.objectContaining({ kind: "file", name: "failure-state.png" }),
    );
    expect(field.value).toBe(
      "Before ![failure-state.png](./attachments/att_8e31-failure-state.png) after",
    );
  });

  it("holds Save while a file is still copying, so no placeholder is saved", async () => {
    let land: (value: ReturnType<typeof attached>) => void = () => {};
    attachSourceMock.mockReturnValue(
      new Promise((resolve) => {
        land = resolve;
      }),
    );
    const field = await openTheEditor("Words");
    fireEvent.change(field, { target: { value: "Words " } });
    field.setSelectionRange(6, 6);
    paste(field, [png()]);

    const save = screen.getByRole("button", { name: /^Save/ });
    expect(save).toHaveProperty("disabled", true);
    land(attached(SHOT));
    await screen.findByText("Attached failure-state.png");
    expect(save).toHaveProperty("disabled", false);
  });

  it("leaves a paste of plain text to the field", async () => {
    const field = await openTheEditor("Words");
    paste(field, []);
    expect(attachSourceMock).not.toHaveBeenCalled();
  });

  it("keeps the description being written when the file lands", async () => {
    attachSourceMock.mockResolvedValue(attached(SHOT));
    const field = await openTheEditor("Saved words");
    fireEvent.change(field, { target: { value: "Unsaved words " } });
    field.setSelectionRange(14, 14);
    paste(field, [png()]);
    await screen.findByText("Attached failure-state.png");
    // The read after the attach must not put the file's description back.
    await waitFor(() => expect(readTicketMock).toHaveBeenCalledTimes(2));
    expect(field.value).toBe(
      "Unsaved words ![failure-state.png](./attachments/att_8e31-failure-state.png)",
    );
  });

  it("takes a drop on the Preview tab, back in Write at the caret", async () => {
    attachSourceMock.mockResolvedValue(attached(SHOT));
    const field = await openTheEditor("Before after");
    field.setSelectionRange(7, 7);
    fireEvent.click(screen.getByRole("tab", { name: "Preview" }));

    drop(screen.getByRole("tabpanel", { name: "Preview" }), [png()]);

    expect(
      screen.getByRole("tab", { name: "Write" }).getAttribute("aria-selected"),
    ).toBe("true");
    await waitFor(() =>
      expect(field.value).toBe(
        "Before ![failure-state.png](./attachments/att_8e31-failure-state.png)after",
      ),
    );
  });

  it("drops several files into a comment, lands those that pass and says so once", async () => {
    attachSourceMock.mockResolvedValue(attached(NOTES));
    render(surface());
    await ready();
    const field = composer();

    drop(field.closest("form")!, [
      png("full-session.png", 23_600_000),
      new File(["notes"], "notes.txt", { type: "text/plain" }),
    ]);

    await screen.findByText("Attached notes.txt");
    // Refused before it crossed the bridge: one write, not two.
    expect(attachSourceMock).toHaveBeenCalledTimes(1);
    expect(field.value).toBe("[notes.txt](./attachments/att_9a10-notes.txt)");
    screen.getByText(
      "full-session.png is 23.6 MB. Attachments can be up to 10 MB.",
    );
    screen.getByText(
      "Trim or compress it, or put it somewhere else and link to it.",
    );
    await screen.findByText("1 of 2 files attached. 1 could not be.");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/full-session\.png is/)).toBeNull();
  });

  it("says what a refusal means and takes the placeholder back out", async () => {
    attachSourceMock.mockRejectedValue({
      code: "unsupported_media_type",
      message:
        "trace.png can’t be attached. Only images, text files and videos are supported.",
      recoverable: true,
    });
    render(surface());
    await ready();
    const field = composer();
    paste(field, [png("trace.png")]);

    await screen.findByText(
      "trace.png can’t be attached. Only images, text files and videos are supported.",
    );
    screen.getByText(
      "LongClaw checks what a file contains, not just its name.",
    );
    expect(field.value).toBe("");
  });

  it("names the ticket when it moved underneath the attach", async () => {
    attachSourceMock.mockRejectedValue({
      code: "conflict",
      message: "The file changed on disk",
      recoverable: true,
    });
    render(surface());
    await ready();
    paste(composer(), [png()]);
    await screen.findByText(
      "LC-1 changed on disk before failure-state.png could be added.",
    );
    screen.getByText(
      "The file stays on disk. You can re-attach it from References later.",
    );
  });

  it("attaches what the toolbar's open panel answers with", async () => {
    chooseFilesToAttachMock.mockResolvedValue([
      { token: "tok-1", name: "notes.txt", size: 300 },
    ]);
    attachSourceMock.mockResolvedValue(attached(NOTES));
    render(surface());
    await ready();

    const button = within(
      document.querySelector<HTMLElement>(".composer-toolbar")!,
    ).getByRole("button", { name: "Attach files" });
    // Inside the group's roving stop, not a stop of its own.
    expect(button.getAttribute("tabindex")).toBe("-1");
    expect(button.getAttribute("title")).toBe(
      "Attach files - Paste or Drag & Drop into the field",
    );
    fireEvent.click(button);

    await screen.findByText("Attached notes.txt");
    expect(chooseFilesToAttachMock).toHaveBeenCalledWith("LC-1");
    // A token, never a path: the panel was handed nothing else to name it by.
    expect(attachSourceMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      "hash-1",
      expect.objectContaining({ kind: "chosen", token: "tok-1", size: 300 }),
    );
    screen.getByText("Attached notes.txt");
    expect(composer().value).toBe(
      "[notes.txt](./attachments/att_9a10-notes.txt)",
    );
  });

  it("says where a dragged file will go while it is over the field", async () => {
    render(surface());
    await ready();
    const form = composer().closest("form")!;
    fireEvent.dragOver(form, {
      dataTransfer: { files: [], types: ["Files"], dropEffect: "none" },
    });
    expect(form.classList.contains("drop-active")).toBe(true);
    screen.getByText(/Drop to attach to LC-1/);
  });
});

/**
 * LC-206, slice 7: docs written for a ticket are references — listed with its
 * files, opened where they are, and added from the section's Add menu.
 */
describe("doc references (LC-206)", () => {
  function reference(id: string, path: string): TicketReference {
    return {
      id,
      path,
      addedAt: "2026-07-30T10:00:00Z",
      addedBy: { type: "agent", id: "claude-code", name: "Claude Code" },
    };
  }
  const SPEC = reference("ref_1", "docs/specs/LC-1-round-trip.md");
  const OLD = reference("ref_2", "docs/specs/LC-1-old.md");
  const FLOWS = reference("ref_3", "/Users/sam/Design/flows v2.pdf");

  async function openSection(options?: Parameters<typeof detail>[0]) {
    readTicketMock.mockResolvedValue(
      detail({ references: [SPEC, OLD, FLOWS], ...options }),
    );
    render(surface());
    await ready();
    fireEvent.click(screen.getByRole("button", { name: /^References/ }));
  }

  function row(name: string) {
    return screen.getByText(name, { selector: "strong" }).closest("li")!;
  }

  function menuOf(name: string) {
    fireEvent.click(
      screen.getByRole("button", { name: `Actions for ${name}` }),
    );
    return screen.getByRole("menu", { name: `Actions for ${name}` });
  }

  it("says which doc has moved, and which lives outside the project", async () => {
    readTicketMock.mockResolvedValue({
      ...detail({ references: [SPEC, OLD, FLOWS] }),
      missingReferences: ["ref_2"],
      outsideReferences: ["ref_3"],
    });
    render(surface());
    await ready();
    fireEvent.click(screen.getByRole("button", { name: /^References/ }));

    expect(row("LC-1-old.md").textContent).toContain("missing");
    expect(row("LC-1-old.md").textContent).toContain(
      "File not found · docs/specs/LC-1-old.md",
    );
    const outside = within(row("flows v2.pdf")).getByText("outside project");
    expect(outside.getAttribute("title")).toBe(
      "This file is not in the project folder, so agents and other machines may not find it.",
    );
    expect(row("LC-1-round-trip.md").textContent).not.toContain(
      "outside project",
    );

    const labels = (menu: HTMLElement) =>
      Array.from(menu.querySelectorAll('[role="menuitem"]')).map(
        (item) => item.textContent,
      );
    expect(labels(menuOf("LC-1-old.md"))).toEqual(["Remove"]);
  });

  it("opens a doc and shows it in Finder by its id", async () => {
    await openSection();
    fireEvent.click(
      within(menuOf("LC-1-round-trip.md")).getByRole("menuitem", {
        name: "Open",
      }),
    );
    expect(openReferenceMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      "ref_1",
    );
    fireEvent.click(
      within(menuOf("LC-1-round-trip.md")).getByRole("menuitem", {
        name: "Show in Finder",
      }),
    );
    expect(revealReferenceMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      "ref_1",
    );
  });

  it("offers attaching and referencing from the heading's Add menu", async () => {
    await openSection();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const menu = screen.getByRole("menu", { name: "Add" });
    expect(
      Array.from(menu.querySelectorAll('[role="menuitem"]')).map(
        (item) => item.textContent,
      ),
    ).toEqual([
      "Attach a file…Copied into the ticket",
      "Add a reference…Linked where it is",
    ]);
  });

  it("adds a reference to a file the open panel answered with", async () => {
    chooseReferenceMock.mockResolvedValue([
      { token: "tok-9", name: "flows.pdf", size: 1200 },
    ]);
    addChosenReferenceMock.mockResolvedValue(writeResult());
    await openSection();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Add a reference/ }));

    await screen.findByText("LC-1 referenced · flows.pdf");
    expect(chooseReferenceMock).toHaveBeenCalledWith("LC-1");
    expect(addChosenReferenceMock).toHaveBeenCalledWith(
      "project-1",
      "LC-1",
      "tok-9",
      "hash-1",
    );
  });

  it("attaches files from the Add menu, with no field to link them from", async () => {
    chooseFilesToAttachMock.mockResolvedValue([
      { token: "tok-1", name: "notes.txt", size: 300 },
    ]);
    attachSourceMock.mockResolvedValue({
      attachment: attachment("att_9a10", "notes.txt", "text/plain", 300),
      written: writeResult(),
    });
    await openSection();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Attach a file/ }));

    await waitFor(() =>
      expect(attachSourceMock).toHaveBeenCalledWith(
        "project-1",
        "LC-1",
        "hash-1",
        expect.objectContaining({ kind: "chosen", token: "tok-1" }),
      ),
    );
  });
});
