/**
 * Stands in for `@tauri-apps/api/core` so the real `App` renders in a browser.
 *
 * Only the commands the board path uses answer; anything else throws, so a
 * measurement can never quietly pass through a command this harness invented.
 *
 * `?rw=1` adds the write commands, and nothing else changes: the accessibility
 * audit (plan 41) has to complete the ticket lifecycle — create, edit, archive,
 * undo, retry — and every one of those is a write. It is a query flag rather
 * than a second stub file so the strict default above stays the default: a perf
 * or matrix run never asks for it, so a measurement still cannot pass through a
 * command that was invented for the audit. `?fail=edit` makes the first edit
 * fail, which is the only way to reach the Retry the gate asks about, and
 * `?fail=parse` degrades every read, which is the only way to reach the raw
 * file view. `?slow=N` holds a write open, which is the only way to see the
 * screen the app shows while one is in flight. `?update=available` serves a
 * pending release, which is the only way to reach the Updates pane's two
 * presses, the sidebar footer's link and the held `Restart to update` — none of
 * which a build with no updater draws at all (LC-256a).
 */

import type { TerminalFrame } from "../../src/terminal";
import { bridge, markLoaded } from "../bridge";
import { PROJECT, detail, snapshot, ticket } from "../fixture";
import type {
  ChecklistItem,
  CreateTicketRequest,
  ProjectReference,
  EditTicketRequest,
  IndexedTicket,
  TicketDetail,
  UpdateProgress,
  UpdateStatus,
  VisibleUiProbe,
  WriteResult,
} from "../../src/types";

const params = new URLSearchParams(window.location.search);

/**
 * `?tickets=N` shrinks the board, so a number can be shown to scale with it.
 * `?tickets=0` is the empty project (LC-86), which is a designed state and not
 * a degenerate size — the guide card is only reachable here.
 */
const requested = params.get("tickets");
const size = requested === null ? Number.NaN : Number(requested);
const board = snapshot(
  requested !== "" && Number.isFinite(size) && size >= 0 ? size : undefined,
);

/**
 * `?refs=1`: every ticket carries one doc reference (LC-206), so the
 * References section has a row whose `⋮` and Remove a keyboard can reach.
 * Removing it under `?rw=1` takes it out of the next read.
 */
const REFS = params.get("refs") === "1";
const removedReferences = new Set<string>();
/** The pickers raised so far, by command — they open nothing here. */
const raised: string[] = [];
(window as unknown as { __longclawRaised: string[] }).__longclawRaised = raised;

/** `?rw=1`: serve the write commands as well as the read ones. */
const WRITABLE = params.get("rw") === "1";
/** `?fail=edit`: the next `edit_ticket` fails once, recoverably. */
let failNextEdit = params.get("fail") === "edit";
/**
 * `?fail=parse`: every `read_ticket` comes back degraded, so the raw file view
 * can be driven.
 *
 * A read rather than a fixture row: a degraded ticket in `board.tickets` would
 * land in every screenshot the theme matrix and the board shots take, and in
 * the counts the perf budgets are measured against. What the keyboard contract
 * needs is only the panel's side of it.
 */
const FAIL_PARSE = params.get("fail") === "parse";
/**
 * `?slow=N`: a ticket write stays unsettled for N milliseconds before it lands.
 *
 * `create_ticket` and `edit_ticket` only — the two the mutation store reports
 * on. Nothing else here writes: `write_preferences` returns without a receipt
 * and `update_project_name` is refused by this harness on purpose.
 *
 * The disk-state indicator is on screen only while a write is in flight
 * (`WriteFeedback.tsx`), and this stub settles a write in a microtask, so
 * without this the harness can never look at the header the way LC-149's
 * reporter did. It delays the *answer*, not the request: everything the app
 * does optimistically still happens at once, which is the point — the state
 * being held is "written, not yet confirmed", not "the app is stalled".
 */
let slowWriteMs = Number(params.get("slow") ?? 0);
/**
 * `?update=available` (or `=uptodate`): what the update path reports.
 *
 * Off by default, and `unavailable` is what off means — the truthful answer for
 * a page that is not an installed bundle, and the one every measured surface
 * wants, since it is the answer that schedules no check and draws no version
 * line. The accessibility audit is the caller that needs otherwise: the pane's
 * two presses, the footer's link and the held restart button exist only while
 * something is on offer, so a keyboard path to them cannot be driven without
 * this (`a11y-audit.mjs`, row A7).
 *
 * **Nothing here touches the network, in any state.** The release below is a
 * literal, the download is a timer, and `install_update` never restarts
 * anything: ADR 0014 lets the installed app make one request, and lets this
 * harness make none.
 */
const UPDATE = params.get("update");
const settling = () =>
  slowWriteMs > 0
    ? new Promise<void>((wake) => setTimeout(wake, slowWriteMs))
    : Promise.resolve();
// The same delay, turned on for one step of a run rather than for all of it
// (`bridge.ts`). `checklist-probe` needs a single write held open while it types
// through it, and paying `?slow` for every write of the run instead would be
// minutes of waiting to reach the one that matters.
if (WRITABLE) bridge.holdWrites = (ms: number) => void (slowWriteMs = ms);

/**
 * `?projects=N`: a sidebar of N projects rather than the fixture's one, so the
 * reorder gesture has something to reorder (LC-260j).
 *
 * One is the default and stays the default: every other run here measures or
 * screenshots a surface that draws this list, and a longer sidebar would change
 * what they are looking at. The two starred entries are what make a drag
 * *inside* Starred mean anything — it needs two rows to be let go between — and
 * they are deliberately not adjacent in Local, because the whole question that
 * section asks is what an unstarred row in between does.
 */
const STARRED_IN_HARNESS = [1, 4];
const projects: ProjectReference[] = Array.from(
  { length: Math.max(1, Number(params.get("projects") ?? 1) || 1) },
  (_, index) =>
    index === 0
      ? { ...PROJECT, order: 0 }
      : {
          ...PROJECT,
          id: `${PROJECT.id.slice(0, -2)}${String(index).padStart(2, "0")}`,
          name: `Fixture ${String(index + 1).padStart(2, "0")}`,
          key: `P${String(index + 1).padStart(2, "0")}`,
          rootPath: `${PROJECT.rootPath}-${index}`,
          starred: STARRED_IN_HARNESS.includes(index),
          order: index,
        },
);

/**
 * The sidebar rewritten in place, the way `RegistryStore::move_after` does it:
 * the row is taken out, put back after the one it was dropped under, and every
 * entry's place is restated as its index. The app draws the list this answers
 * with, so a probe that reads the sidebar back is reading the registry's answer
 * rather than the optimistic frame.
 *
 * Every refusal happens before anything is moved, which the real one also
 * promises: a harness that emptied a row out of its list and *then* threw would
 * answer the rest of the run from a sidebar nothing had asked for, and the run
 * after the refusal is the one that would carry the lie.
 */
function moveProjectAfter(projectId: string, after: string | null) {
  const from = projects.findIndex((project) => project.id === projectId);
  if (from < 0) throw new Error(`Unknown project id: ${projectId}`);
  if (after === projectId) {
    throw new Error("A project cannot be placed after itself");
  }
  const rest = projects.filter((_, index) => index !== from);
  const at =
    after === null ? 0 : rest.findIndex((project) => project.id === after) + 1;
  if (after !== null && at === 0) {
    throw new Error(`Unknown project id: ${after}`);
  }
  rest.splice(at, 0, projects[from]);
  projects.splice(0, projects.length, ...rest);
  projects.forEach((project, index) => (project.order = index));
  return projects.map((project) => ({ ...project }));
}

export class Channel<T> {
  onmessage: (message: T) => void = () => {};
}

/**
 * The mutable half of the fixture. `board.tickets` is the array the snapshot
 * handed the store, and the writes below edit these rows in place so a re-read
 * — the panel opening, a search — sees what the last write did.
 */
const rows = new Map(
  board.tickets.map((row) => [row.key, row as IndexedTicket]),
);
let generation = board.generation;
let created = 0;

function write(row: IndexedTicket): WriteResult {
  generation += 1;
  row.contentHash = `hash-${generation}`;
  row.updatedAt = new Date(Date.UTC(2026, 7, 4, generation)).toISOString();
  return { ticket: { ...row }, generation, changes: [] };
}

function createTicket(request: CreateTicketRequest): WriteResult {
  created += 1;
  const row: IndexedTicket = {
    ...(ticket(board.tickets.length + created) as IndexedTicket),
    key: `PF-NEW${created}`,
    id: `perf-new-${created}`,
    title: request.title,
    status: request.status ?? "todo",
    priority: request.priority ?? "none",
    labels: request.labels ?? [],
    checklistCount: request.checklist?.length ?? 0,
    checkedCount: 0,
  };
  row.relativePath = `.longclaw/tickets/${row.key}/ticket.md`;
  rows.set(row.key, row);
  return write(row);
}

function editTicket(request: EditTicketRequest): WriteResult {
  const row = rows.get(request.ticketKey);
  if (!row) {
    throw Object.assign(new Error(`no ticket ${request.ticketKey}`), {
      code: "ticket_not_found",
      recoverable: false,
    });
  }
  const { edit } = request;
  if (edit.title !== undefined) row.title = edit.title;
  if (edit.status !== undefined) row.status = edit.status;
  if (edit.priority !== undefined) row.priority = edit.priority;
  if (edit.labels !== undefined) row.labels = edit.labels;
  // `null` clears it, which is what an undone first drag sends (`types.ts`).
  // Without this a Manual drag settles back to the rank it started with, and a
  // harness watching where a card landed would be watching the optimistic
  // update decay rather than the write — which is the one thing `drag-probe`
  // exists to tell apart.
  if (edit.rank !== undefined) row.rank = edit.rank ?? undefined;
  if (edit.removeReference) removedReferences.add(request.ticketKey);
  if (edit.archived !== undefined) {
    row.archivedAt = edit.archived
      ? new Date(Date.UTC(2026, 7, 4)).toISOString()
      : undefined;
  }
  if (edit.addChecklistItems?.length) {
    row.checklistCount += edit.addChecklistItems.length;
    // The item lands in the list the next read serves, not only in the card's
    // count. A stub that moved the number and left the list alone would let a
    // probe type into the add-field and never see the row it made — and the
    // panel's re-render around that new row is exactly what LC-193 is about.
    const key = request.ticketKey;
    const items = [...(checklists.get(key) ?? baseChecklist(key))];
    for (const text of edit.addChecklistItems) {
      appended += 1;
      items.push({ id: `ck_add${appended}`, text, checked: false });
    }
    checklists.set(key, items);
  }
  // The order the write settled on, kept so the next read serves it. Without
  // this a probe watching where a checklist row landed would be watching the
  // panel's optimistic order decay back to the fixture's — the same trap the
  // rank above is kept for, and the one `drag-probe` exists to tell apart.
  if (edit.moveChecklistItem) {
    const { itemId, after } = edit.moveChecklistItem;
    const key = request.ticketKey;
    const items = [...(checklists.get(key) ?? baseChecklist(key))];
    const from = items.findIndex((item) => item.id === itemId);
    const anchor =
      after === null ? -1 : items.findIndex((item) => item.id === after);
    if (from >= 0 && (after === null || anchor >= 0)) {
      const [moved] = items.splice(from, 1);
      items.splice(anchor > from ? anchor : anchor + 1, 0, moved);
      checklists.set(key, items);
    }
  }
  return write(row);
}

/** Checklists a write has reordered or appended to, by ticket key. */
const checklists = new Map<string, ChecklistItem[]>();
/** Ids for appended items, unique across the run the way LongClaw's are. */
let appended = 0;

const baseChecklist = (key: string): ChecklistItem[] =>
  detail(key).ticket?.checklist ?? [];

/** The panel's view of a row, so an edit made on the board is visible in it. */
function ticketDetail(key: string): TicketDetail {
  const base = detail(key);
  if (FAIL_PARSE) {
    return {
      ...base,
      ticket: undefined,
      raw: [
        "---",
        "format: longclaw.ticket/v1",
        `key: ${key}`,
        "status: not_a_real_status",
        "---",
        "",
        "The body survives.",
      ].join("\n"),
      diagnostic: {
        code: "parse_failed",
        message:
          "status must be one of backlog, todo, …; found not_a_real_status",
        line: 4,
      },
    };
  }
  const row = rows.get(key);
  if (!row || !base.ticket) return base;
  return {
    ...base,
    contentHash: row.contentHash,
    ticket: {
      ...base.ticket,
      checklist: checklists.get(key) ?? base.ticket.checklist,
      title: row.title,
      status: row.status,
      priority: row.priority,
      labels: row.labels,
      archivedAt: row.archivedAt,
      references:
        REFS && !removedReferences.has(key)
          ? [
              {
                id: "ref_spec",
                path: `docs/specs/${key}-storage.md`,
                addedAt: "2026-07-29T09:00:00Z",
                addedBy: { type: "human", id: "sachin", name: "Sachin" },
              },
            ]
          : base.ticket.references,
    },
  };
}

/* ----------------------------------------------------------------- updates */

/**
 * The release `?update=available` puts on offer. A literal, not a fetch.
 *
 * Its notes are in the grouped shape `renderManifest` writes (LC-271h, D9),
 * and long enough — v0.1.0's leads — that at the smallest window the notes box
 * has to scroll inside itself, which is what `a11y:audit` A7 drives.
 */
const RELEASE = {
  version: "0.2.0",
  date: "2026-09-19",
  notes: [
    "The local core: you plan, coding agents execute, and both of you read and write the same tickets.",
    "",
    "## New",
    "",
    "- **Tickets on a board and a list.**",
    "- **Comments you can reword or withdraw.**",
    "- **Ticket properties, per project.**",
    "- **Due dates the way you say them.**",
    "- **Search, filter and a command palette.**",
    "- **Edits from agents appear as they happen.**",
    "- **Recovery you can see.**",
    "",
    "## Improved",
    "",
    "- **The board remembers where it was scrolled to.**",
    "- **Five themes, light and dark.**",
    "",
    "## Fixed",
    "",
    "- **The `longclaw` command, with one press.**",
    "- **Signed and notarized.**",
    "",
    "## Security",
    "",
    "- **Local only.**",
  ].join("\n"),
};

/** Set by a finished `download_update`, which is what unlocks the second press. */
let downloaded = false;

function updateStatus(): UpdateStatus {
  if (UPDATE === "available") {
    return {
      state: "available",
      currentVersion: "0.1.0",
      available: RELEASE,
      downloaded,
    };
  }
  if (UPDATE === "uptodate") {
    return {
      state: "upToDate",
      currentVersion: "0.1.0",
      available: null,
      downloaded: false,
    };
  }
  return {
    state: "unavailable",
    currentVersion: "0.0.0-harness",
    available: null,
    downloaded: false,
  };
}

/**
 * The first press, as frames rather than bytes.
 *
 * Real frames on a real channel (ADR 0007), because the progress bar and the
 * `{received} of {total}` line are drawn from them — a download that resolved
 * in one step would leave the audit with nothing on screen to find.
 */
async function downloadUpdate(
  channel: Channel<UpdateProgress>,
): Promise<UpdateStatus> {
  const total = 18 * 1024 * 1024;
  channel.onmessage({
    event: "started",
    data: { version: RELEASE.version, total },
  });
  for (const part of [0.25, 0.6, 1]) {
    await new Promise<void>((wake) => setTimeout(wake, 120));
    channel.onmessage({
      event: "progress",
      data: { received: Math.round(total * part), total },
    });
  }
  channel.onmessage({
    event: "finished",
    data: { version: RELEASE.version },
  });
  downloaded = true;
  return updateStatus();
}

/**
 * The second press, refused while a write is outstanding.
 *
 * The refusal is Rust's — a count kept around the atomic write seams, not
 * anything the webview said (ADR 0009) — so the harness keeps a count of its
 * own around the two commands that write. Without it the held button could be
 * looked at but never pressed, and what the press is for is the sentence it
 * announces.
 *
 * It never restarts anything. A harness that replaced its own page mid-run
 * would take the run with it.
 */
async function installUpdate(): Promise<void> {
  if (writesInFlight > 0) {
    // The tagged shape ADR 0010 sends, with the reason the pane switches on.
    throw Object.assign(new Error("a save is still in flight"), {
      code: "io",
      recoverable: true,
      context: { reason: "writeInFlight" },
    });
  }
}

/** Writes this harness has accepted and not yet answered (`storage.rs`). */
let writesInFlight = 0;

async function writing<T>(work: () => Promise<T> | T): Promise<T> {
  writesInFlight += 1;
  try {
    await settling();
    return await work();
  } finally {
    writesInFlight -= 1;
  }
}

let terminalCount = 0;

/**
 * `?handover=failed` (LC-291a 7.1): an update could not hand the terminals to
 * this version's host, so every terminal command is refused as the client
 * refuses it, until _Restart Terminals_ ends the previous version's host.
 */
let handoverFailed = params.get("handover") === "failed";

export async function invoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  // The terminal host's commands, served on every run: the app has terminals
  // in every build since LC-291a 8.3, and starts asking the host at launch.
  {
    if (command === "terminal_restart_host") {
      handoverFailed = false;
      const counted = window as unknown as { restartHost?: number };
      counted.restartHost = (counted.restartHost ?? 0) + 1;
      return undefined as T;
    }
    if (
      handoverFailed &&
      (command === "terminal_create" || command === "terminal_list")
    ) {
      throw {
        code: "unsupported_version",
        message: "Your terminals are still running on the previous version.",
        recoverable: false,
        context: { appProtocol: "9", handover: "failed", hostProtocol: "8" },
      };
    }
    if (
      command === "terminal_create" &&
      projects.some((project) => project.id === args?.projectId)
    ) {
      // In a lost shell's place, resuming its agent where `a11y:audit` set
      // one (6.3): what was resumed is kept for it to read.
      const resuming = window as unknown as {
        terminalAgent?: Record<string, { agent: string }>;
        terminalResumed?: string[];
      };
      const replaces = args?.replaces as string | null | undefined;
      const agent =
        args?.resume && replaces
          ? resuming.terminalAgent?.[replaces]?.agent
          : undefined;
      if (agent && replaces) (resuming.terminalResumed ??= []).push(replaces);
      return {
        id: `t${++terminalCount}`,
        pid: terminalCount,
        resumed: agent ?? null,
      } as T;
    }
    // A shell that went with a crashed host, whose agent `a11y:audit` set,
    // is one the host could resume (6.3).
    if (command === "terminal_resumable") {
      const held = window as unknown as {
        terminalAgent?: Record<string, { agent: string }>;
        terminalLost?: string[];
        terminalResumed?: string[];
      };
      return (held.terminalLost ?? [])
        .filter(
          (id) =>
            held.terminalAgent?.[id] &&
            held.terminalAgent[id].agent !== "antigravity" &&
            !(held.terminalResumed ?? []).includes(id),
        )
        .map((id) => ({ id, agent: held.terminalAgent?.[id]?.agent })) as T;
    }
    if (command === "terminal_attach") {
      // A shell that went with a crashed host is unknown to the one after
      // it, which refuses the attach as the real host does (4.2).
      if (
        (
          (window as unknown as { terminalLost?: string[] }).terminalLost ?? []
        ).includes(args?.id as string)
      )
        throw Object.assign(new Error("unknown terminal"), {
          code: "notFound",
          message: "The terminal host has no terminal by that id.",
          recoverable: false,
        });
      const channel = args?.onFrame as Channel<TerminalFrame>;
      // How `a11y:audit` ends a shell (3.8): the exit frame down its pane's
      // stream, and the code in `terminal_list` from then on.
      const ending = window as unknown as {
        terminalExited?: Record<string, number | null>;
        endTerminal?: (id: string, code: number | null) => void;
        terminalChannels?: Record<string, Channel<TerminalFrame>>;
      };
      (ending.terminalChannels ??= {})[args?.id as string] = channel;
      ending.endTerminal ??= (id, code) => {
        (ending.terminalExited ??= {})[id] = code;
        ending.terminalChannels?.[id]?.onmessage({
          event: "exit",
          data: { code, signal: code === null ? 9 : null },
        });
      };
      // How `a11y:audit` crashes the host (4.2): every pane's stream closes
      // with no exit, and the host launchd starts again holds none of them.
      const crashing = window as unknown as {
        terminalLost?: string[];
        crashHost?: () => void;
      };
      crashing.crashHost ??= () => {
        for (const [id, open] of Object.entries(
          ending.terminalChannels ?? {},
        )) {
          (crashing.terminalLost ??= []).push(id);
          open.onmessage({ event: "lost" });
        }
        ending.terminalChannels = {};
      };
      // One line of output, so ⌘F has scrollback to find in (3.5).
      channel.onmessage({
        event: "snapshot",
        data: {
          cols: 80,
          rows: 24,
          bytes: Array.from(new TextEncoder().encode("ready\r\n$ ")),
        },
      });
      return terminalCount as T;
    }
    // What reached the shell, so `a11y:audit` can say a key went there (3.5).
    if (command === "terminal_input") {
      const sent = window as unknown as { terminalInput?: number[][] };
      (sent.terminalInput ??= []).push(args?.bytes as number[]);
      return undefined as T;
    }
    if (command === "terminal_resize") {
      const told = window as unknown as { terminalSizes?: unknown[] };
      (told.terminalSizes ??= []).push([args?.cols, args?.rows]);
      return undefined as T;
    }
    if (command === "terminal_detach" || command === "terminal_clear")
      return undefined as T;
    // ⌘W and ⌥⌘Q (3.6): what was closed, and whether the app asked to quit,
    // for `a11y:audit` to read; `terminalRunning` is the ids it set running.
    const harness = window as unknown as {
      terminalRunning?: string[];
      terminalClosed?: string[];
      quitAndStop?: number;
      terminalExited?: Record<string, number | null>;
      terminalAgent?: Record<string, { agent: string; status: string | null }>;
      agentHooks?: { agent: string; on: boolean }[];
    };
    // Settings → Agents (6.2): every agent installed and hooked, its switch
    // kept here for `a11y:audit` to read.
    if (command === "agent_hooks_read" || command === "agent_hooks_set") {
      const files: Record<string, string> = {
        claude: "~/.claude/settings.json",
        codex: "~/.codex/hooks.json",
        grok: "~/.grok/hooks/longclaw.json",
        gemini: "~/.gemini/settings.json",
        antigravity: "~/.gemini/config/hooks.json",
      };
      harness.agentHooks ??= Object.keys(files).map((agent) => ({
        agent,
        on: true,
      }));
      if (command === "agent_hooks_set")
        harness.agentHooks = harness.agentHooks.map((one) =>
          one.agent === args?.agent ? { ...one, on: Boolean(args?.on) } : one,
        );
      return [
        ...harness.agentHooks.map(({ agent, on }) => ({
          agent,
          hookable: true,
          installed: true,
          on,
          file: files[agent],
          unreadable: false,
        })),
        {
          agent: "cursor",
          hookable: false,
          installed: false,
          on: false,
          file: null,
          unreadable: false,
        },
      ] as T;
    }
    if (command === "terminal_close") {
      (harness.terminalClosed ??= []).push(args?.id as string);
      return undefined as T;
    }
    // _Remove from app_ (LC-291a 3.9): the reference goes, and the app stops
    // the project's terminals, which `terminalClosed` records.
    if (command === "remove_project") {
      const at = projects.findIndex((one) => one.id === args?.projectId);
      if (at >= 0) projects.splice(at, 1);
      return undefined as T;
    }
    // The crash banner's Show Log (4.2), counted for `a11y:audit`.
    if (command === "terminal_show_log") {
      const shown = window as unknown as { logShown?: number };
      shown.logShown = (shown.logShown ?? 0) + 1;
      return undefined as T;
    }
    if (command === "terminal_quit_and_stop") {
      harness.quitAndStop = (harness.quitAndStop ?? 0) + 1;
      return undefined as T;
    }
    // A shell at its prompt, each with a command line of its own so their
    // automatic names (`shell-1 zsh`), which are the command alone since
    // 19.3, tell them apart. A closed one is gone.
    if (command === "terminal_list")
      return Array.from({ length: terminalCount }, (_, index) => {
        const id = `t${index + 1}`;
        const exited = harness.terminalExited ?? {};
        return {
          id,
          exited: id in exited,
          title: null,
          cwd: `/tmp/shell-${index + 1}`,
          command: `shell-${index + 1} zsh`,
          running:
            (harness.terminalRunning ?? []).includes(id) ||
            id in (harness.terminalAgent ?? {}),
          exitCode: exited[id] ?? null,
          // What `a11y:audit` says an agent's hook reported (6.2).
          agent: harness.terminalAgent?.[id] ?? null,
        };
      }).filter(
        (one) =>
          !(harness.terminalClosed ?? []).includes(one.id) &&
          !(
            (window as unknown as { terminalLost?: string[] }).terminalLost ??
            []
          ).includes(one.id),
      ) as T;
  }
  // The real command supplies the native user's home for display-only tilde
  // abbreviation. This fixture project lives under /tmp, so the concrete stub
  // value does not alter what the performance surfaces render.
  if (command === "home_dir") return "/Users/longclaw" as T;
  if (command === "list_projects")
    return projects.map((one) => ({ ...one })) as T;
  // A harness that carried preferences between runs would carry a view mode or
  // a filter into a measurement that did not ask for one, so this device
  // remembers nothing: every run starts on the launch defaults, and what the
  // app writes goes nowhere.
  if (command === "read_preferences") return {} as T;
  if (command === "write_preferences") return undefined as T;
  // The terminals a launch reopens (LC-291a 4.1), forgotten for the same
  // reason: every run starts with no terminals, and none is kept.
  if (command === "terminal_store_read")
    return { version: 1, projects: {} } as T;
  if (command === "terminal_store_write") return undefined as T;
  // The `longclaw` command is not this harness's subject, and the first-launch
  // offer is a modal that would stand over every measured surface. Served
  // rather than left to throw: a run whose correctness rests on a rejection
  // being swallowed is a run that changes the day somebody stops swallowing it
  // (LC-233). `unavailable` is also the truth here — this build has no bundle.
  if (command === "command_line_status") {
    return {
      state: "unavailable",
      sourcePath: null,
      linkPath: "/usr/local/bin/longclaw",
      currentTarget: null,
      manualCommand: null,
    } as T;
  }
  // Same reasoning as `command_line_status` above, and the same answer unless
  // `?update` asks for another. The update path is not this harness's subject,
  // and `unavailable` is the truth here twice over: this build has no bundle to
  // replace, and a harness must make no network request at all (LC-256a, ADR
  // 0014, D10). Served rather than left to throw, so no run's correctness rests
  // on a rejection being swallowed. With that answer the app schedules no check
  // and the sidebar footer draws no version line, which is what a measured
  // surface should be.
  if (command === "update_status") return updateStatus() as T;
  // `force` is ignored: this check answers from the flag and asks nothing, so
  // there is no slot for a second request to fall inside (`update.rs`).
  if (command === "check_for_update") return updateStatus() as T;
  if (command === "download_update") {
    return downloadUpdate(args?.onProgress as Channel<UpdateProgress>) as T;
  }
  if (command === "install_update") return installUpdate() as T;
  // The real command opens a browser. Nothing here does, and nothing may: a
  // harness that opened a page would be a run with a second window in it.
  if (command === "open_download_page") return undefined as T;
  if (command === "open_release_notes") return undefined as T;
  if (command === "open_project" || command === "rebuild_index") {
    // A folder a driver has taken away (LC-291a 3.9, `a11y:audit` A16) stays
    // gone: a read of it fails the way the engine's does, rather than
    // answering rows that would say the folder is back.
    const gone = (window as unknown as { goneProjects?: string[] })
      .goneProjects;
    if (gone?.includes(args?.projectId as string))
      throw Object.assign(new Error("The project folder is missing"), {
        code: "project_unavailable",
        recoverable: true,
      });
    return { ...board, tickets: [...rows.values()], generation } as T;
  }
  // The pickers are macOS panels; a harness has none to raise. Each answers
  // _cancelled_ and says it was asked, which is what a keyboard row checks.
  if (command === "choose_files_to_attach" || command === "choose_reference") {
    raised.push(command);
    return [] as T;
  }
  // The theme matrix (V0-37) opens the panel and raises the error banner.
  if (command === "read_ticket")
    return ticketDetail(args?.ticketKey as string) as T;
  if (command === "update_project_name") {
    throw Object.assign(
      new Error("Project file is read-only in this harness"),
      { code: "permission_denied", recoverable: true },
    );
  }
  if (command === "report_visible_ui") {
    bridge.probes.push({
      at: performance.now(),
      probe: args?.probe as VisibleUiProbe,
    });
    markLoaded();
    return undefined as T;
  }

  if (WRITABLE) {
    // The sidebar's own write, and the only one here that is not about a ticket
    // (LC-260j). Under `?rw=1` with the rest: a drag is a write, and a run that
    // did not ask for the write commands must not be able to reorder anything.
    if (command === "move_project_after") {
      return (await writing(() =>
        moveProjectAfter(
          args?.projectId as string,
          (args?.afterProjectId as string | null) ?? null,
        ),
      )) as T;
    }
    // The theme picker's write (LC-319p 1.3b), which `a11y:audit` A25 drives
    // by keyboard. Answered with the whole project, as the command answers,
    // so the app wears the theme the registry says it has.
    if (command === "update_project_theme") {
      return (await writing(() => {
        const project = projects.find((one) => one.id === args?.projectId);
        if (!project) throw new Error(`Unknown project id: ${args?.projectId}`);
        project.theme = args?.theme as string;
        return { ...project };
      })) as T;
    }
    // The create surfaces' define row (LC-236e), which `probe:labels` drives
    // (LC-288m). A project write, answered with the whole project the way
    // `add_project_label` answers, so the app redraws from the registry's reply.
    if (command === "add_project_label") {
      return (await writing(() => {
        const project = projects.find((one) => one.id === args?.projectId);
        if (!project) throw new Error(`Unknown project id: ${args?.projectId}`);
        const slug = args?.slug as string;
        if (project.labels[slug]) {
          throw Object.assign(new Error(`The ${slug} label already exists`), {
            code: "conflict",
            recoverable: true,
          });
        }
        project.labels = {
          ...project.labels,
          [slug]: {
            name: args?.name as string,
            color: (args?.color as string) ?? "blue",
          },
        };
        return { ...project };
      })) as T;
    }
    if (command === "create_ticket") {
      return (await writing(() =>
        createTicket(args?.request as CreateTicketRequest),
      )) as T;
    }
    if (command === "edit_ticket") {
      return (await writing(() => {
        if (failNextEdit) {
          failNextEdit = false;
          // The shape `failure.ts` reads: a cause it knows, and a path, so the
          // danger toast carries a recovery sentence and a Retry rather than a
          // bare code.
          throw Object.assign(
            new Error("Permission denied writing ticket.md"),
            {
              code: "permission_denied",
              recoverable: true,
              context: {
                cause: "readOnly",
                path: `.longclaw/tickets/${(args?.request as EditTicketRequest).ticketKey}/ticket.md`,
              },
            },
          );
        }
        return editTicket(args?.request as EditTicketRequest);
      })) as T;
    }
    if (command === "search_tickets") {
      const query = String(args?.query ?? "").toLowerCase();
      const tickets = [...rows.values()]
        .filter(
          (row) =>
            row.key.toLowerCase().includes(query) ||
            row.title.toLowerCase().includes(query),
        )
        .slice(0, 100);
      return { tickets, elapsedMs: 0 } as T;
    }
  }

  throw new Error(`the performance harness does not serve ${command}`);
}
