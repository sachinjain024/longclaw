import { Channel, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { createUpdater, type UpdateSchedule } from "@longshell/updater";
import { createWindowCalls, type ZoomIntent } from "@longshell/window";
import type { AttachSource } from "./attaching";
import type { FilePosition } from "./terminalPaths";
import type { TerminalStoreDocument } from "./terminalStore";
import type {
  AttachedFile,
  ChosenFile,
  CommandLineStatus,
  CreateTicketRequest,
  EditTicketRequest,
  EstimateSystem,
  ProjectReference,
  ProjectSnapshot,
  SearchResult,
  StreamEnvelope,
  StreamFrame,
  TicketDetail,
  TicketProperty,
  UpdateProgress,
  UpdateStatus,
  VisibleUiProbe,
  WriteResult,
} from "./types";

const PROJECT_EVENT_NAME = "longclaw://project-event";

export async function listProjects(): Promise<ProjectReference[]> {
  return invoke("list_projects");
}

/**
 * The native folder picker on its own, answering with a path and creating
 * nothing. `null` is a cancelled picker — a normal answer, not a failure.
 *
 * One body under two names, because after LC-170 the title is the only thing
 * about a picker that may differ by the button that opened it: what happens to
 * the folder it answers with is a fact about the folder
 * (`screen-specs.md:113-115`). The choose-and-act pairs these replace — a picker
 * that registered, or created in, whatever it was handed — could not survive
 * that, because both now have to be able to end on either screen.
 */
function chooseFolder(title: string): Promise<string | null> {
  return open({ directory: true, multiple: false, title });
}

/**
 * First launch asks the folder before it asks anything else
 * (`screen-specs.md:111-120`, D-11): the create form shows the chosen path back
 * (D-13), which it cannot do while the picker is the last step rather than the
 * first.
 */
export async function chooseProjectFolder(): Promise<string | null> {
  return chooseFolder("Create a LongClaw project");
}

/** The same picker, under the title `Open a folder` asks for. */
export async function chooseOpenFolder(): Promise<string | null> {
  return chooseFolder("Open a LongClaw project");
}

/**
 * Whether a folder already holds a project, which is the question that decides
 * which screen a picked folder leads to. The frontend has no filesystem of its
 * own, so this is Rust's to answer, and it is the same predicate creation
 * refuses on (`storage.rs`, `holds_project`) — the two agreeing is what keeps
 * the create form off a folder that will not take one.
 */
export async function folderHoldsProject(rootPath: string): Promise<boolean> {
  return invoke("folder_holds_project", { rootPath });
}

/** Records a reference to a folder that already holds a project. Writes nothing. */
export async function registerProject(
  rootPath: string,
): Promise<ProjectReference> {
  return invoke("register_project", { rootPath });
}

/**
 * Everything a new project needs that the folder does not supply. The same
 * shape as `ProjectDraft`, and deliberately not that import: this is the IPC
 * request `create_project` deserializes, and the day the form grows a field the
 * backend does not take, the two should be allowed to disagree.
 */
export type NewProjectRequest = { name: string; key: string; theme: string };

export async function createProjectInFolder(
  rootPath: string,
  request: NewProjectRequest,
): Promise<ProjectReference> {
  return invoke("create_project", {
    request: { rootPath, ...request },
  });
}

export async function chooseAndRelocateProject(
  projectId: string,
): Promise<ProjectReference | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: "Locate the LongClaw project folder",
  });

  if (!selected) return null;
  return invoke("relocate_project", { projectId, rootPath: selected });
}

export async function setProjectStarred(
  projectId: string,
  starred: boolean,
): Promise<ProjectReference> {
  return invoke("set_project_starred", { projectId, starred });
}

/**
 * Puts a project row after another in the sidebar, or first when `after` is
 * `null` (LC-260j).
 *
 * A neighbour rather than an index, the way a checklist move names the row it
 * follows. The whole list comes back because a move renumbers every row between
 * the two ends of it, and `⌘1`–`⌘9` is that number.
 */
export async function moveProjectAfter(
  projectId: string,
  after: string | null,
): Promise<ProjectReference[]> {
  return invoke("move_project_after", {
    projectId,
    afterProjectId: after,
  });
}

export async function updateProjectTheme(
  projectId: string,
  theme: string,
): Promise<ProjectReference> {
  return invoke("update_project_theme", { projectId, theme });
}

export async function updateProjectName(
  projectId: string,
  name: string,
): Promise<ProjectReference> {
  return invoke("update_project_name", { projectId, name });
}

/**
 * Defines a label. Only the definition is written — a ticket carries the slug —
 * so this never touches a ticket file. `color` defaults to Rust's own preset.
 */
export async function addProjectLabel(request: {
  projectId: string;
  slug: string;
  name: string;
  color?: string;
}): Promise<ProjectReference> {
  return invoke("add_project_label", request);
}

/**
 * Renames a label, recolours it, or both. There is no slug edit: the slug is
 * what every ticket carrying the label stores.
 */
export async function updateProjectLabel(request: {
  projectId: string;
  slug: string;
  name?: string;
  color?: string;
}): Promise<ProjectReference> {
  return invoke("update_project_label", request);
}

/** Removes a definition. Tickets keep the slug and render it as itself. */
export async function removeProjectLabel(request: {
  projectId: string;
  slug: string;
}): Promise<ProjectReference> {
  return invoke("remove_project_label", request);
}

/**
 * Turns one of the four opt-in properties on or off (LC-227).
 *
 * Off hides and never deletes: every ticket keeps the value it carries, and the
 * project keeps what it configured. The same toggle puts it back, which is the
 * undo — and the reason this write asks nothing first.
 */
export async function setProjectPropertyEnabled(request: {
  projectId: string;
  property: TicketProperty;
  enabled: boolean;
}): Promise<ProjectReference> {
  return invoke("set_project_property_enabled", request);
}

/** The width of the approaching window, in days. `0` empties that rung. */
export async function setProjectDueWindow(request: {
  projectId: string;
  attentionDays: number;
}): Promise<ProjectReference> {
  return invoke("set_project_due_window", request);
}

/**
 * Moves the project to another estimate system. Nothing stored is rewritten —
 * a value written under the old one reads as unreadable until it switches back.
 */
export async function setProjectEstimateSystem(request: {
  projectId: string;
  system: EstimateSystem;
}): Promise<ProjectReference> {
  return invoke("set_project_estimate_system", request);
}

/** Both halves of the conversion at once, because it is one setting. */
export async function setProjectEstimateConversion(request: {
  projectId: string;
  hoursPerDay: number;
  daysPerWeek: number;
}): Promise<ProjectReference> {
  return invoke("set_project_estimate_conversion", request);
}

/** The t-shirt scale, whole and in order — the order is the scale. */
export async function setProjectEstimateScale(request: {
  projectId: string;
  values: string[];
}): Promise<ProjectReference> {
  return invoke("set_project_estimate_scale", request);
}

/** Defines a type value. Tickets store the slug, so this touches no ticket. */
export async function addProjectTypeValue(request: {
  projectId: string;
  slug: string;
  name: string;
  color?: string;
}): Promise<ProjectReference> {
  return invoke("add_project_type_value", request);
}

/** Renames a type value, recolours it, or both. The slug is not editable. */
export async function updateProjectTypeValue(request: {
  projectId: string;
  slug: string;
  name?: string;
  color?: string;
}): Promise<ProjectReference> {
  return invoke("update_project_type_value", request);
}

/** Removes a definition. Tickets keep the slug and render it as itself. */
export async function removeProjectTypeValue(request: {
  projectId: string;
  slug: string;
}): Promise<ProjectReference> {
  return invoke("remove_project_type_value", request);
}

export async function removeProject(projectId: string): Promise<void> {
  return invoke("remove_project", { projectId });
}

export async function openProject(projectId: string): Promise<ProjectSnapshot> {
  return invoke("open_project", { projectId });
}

/** Reads one ticket from disk, including the raw file when it will not parse. */
export async function readTicket(
  projectId: string,
  ticketKey: string,
): Promise<TicketDetail> {
  return invoke("read_ticket", { projectId, ticketKey });
}

/**
 * Hands one ticket's file to whatever the human opens Markdown with.
 *
 * The key rather than the path: this surface has no filesystem capability
 * (`capabilities/main.json`), and Rust resolves the path against the project it
 * already opened, so the request cannot become a reach outside it.
 */
export async function openTicketFile(
  projectId: string,
  ticketKey: string,
): Promise<void> {
  return invoke("open_ticket_file", { projectId, ticketKey });
}

/**
 * Opens one attachment in its default app (LC-206), from a file chip or the
 * viewer's **Open**. The webview names the record's `file` and nothing else;
 * Rust holds it to the ticket's registry and its `attachments/` folder, and
 * refuses a name macOS would run rather than show.
 */
export async function openAttachment(
  projectId: string,
  ticketKey: string,
  file: string,
): Promise<void> {
  return invoke("open_attachment", { projectId, ticketKey, file });
}

/**
 * The open panel the toolbar's Attach button raises (LC-206): files, several
 * at once, titled for the ticket they will land in. Rust raises it and keeps
 * the paths; what comes back is a token per file, with the name and size the
 * pending row says. An empty list is a cancelled panel, not a failure.
 */
export async function chooseFilesToAttach(
  ticketKey: string,
): Promise<ChosenFile[]> {
  return invoke("choose_files_to_attach", { ticketKey });
}

/**
 * Attaches a pasted or dropped file (LC-206). The bytes go as the request body
 * — not as JSON, which would spell ten megabytes as an array of numbers — and
 * the names as headers, percent-encoded so a file name in any script arrives
 * as it was.
 */
export async function attachBytes(
  projectId: string,
  ticketKey: string,
  expectedHash: string,
  file: File,
): Promise<AttachedFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return invoke("attach_bytes", bytes, {
    headers: {
      "x-project-id": encodeURIComponent(projectId),
      "x-ticket-key": encodeURIComponent(ticketKey),
      "x-expected-hash": encodeURIComponent(expectedHash),
      "x-file-name": encodeURIComponent(file.name),
    },
  });
}

/** Attaches a file the open panel answered with, by its token. */
export async function attachChosen(
  projectId: string,
  ticketKey: string,
  token: string,
  expectedHash: string,
): Promise<AttachedFile> {
  return invoke("attach_chosen", { projectId, ticketKey, token, expectedHash });
}

/**
 * The open panel **Add a reference…** raises (LC-206), titled for the ticket.
 * One file, as a token; empty when cancelled.
 */
export async function chooseReference(
  ticketKey: string,
): Promise<ChosenFile[]> {
  return invoke("choose_reference", { ticketKey });
}

/** Records the file a token names as a doc reference, where it is. */
export async function addChosenReference(
  projectId: string,
  ticketKey: string,
  token: string,
  expectedHash: string,
): Promise<WriteResult> {
  return invoke("add_chosen_reference", {
    projectId,
    ticketKey,
    token,
    expectedHash,
  });
}

/** Opens a doc reference in its default app, named by its id. */
export async function openReference(
  projectId: string,
  ticketKey: string,
  referenceId: string,
): Promise<void> {
  return invoke("open_reference", { projectId, ticketKey, referenceId });
}

/** Shows a doc reference selected in Finder, named by its id. */
export async function revealReference(
  projectId: string,
  ticketKey: string,
  referenceId: string,
): Promise<void> {
  return invoke("reveal_reference", { projectId, ticketKey, referenceId });
}

/** One file, whichever way it arrived — the one place that tells them apart. */
export function attachSource(
  projectId: string,
  ticketKey: string,
  expectedHash: string,
  source: AttachSource,
): Promise<AttachedFile> {
  return source.kind === "file"
    ? attachBytes(projectId, ticketKey, expectedHash, source.file)
    : attachChosen(projectId, ticketKey, source.token, expectedHash);
}

/**
 * Registers a file already in the ticket's `attachments/` — **Re-attach** on a
 * not-attached row (LC-206). Carries the hash the panel read, so a ticket that
 * moved underneath is refused as stale like any other edit.
 */
export async function reattachAttachment(
  projectId: string,
  ticketKey: string,
  file: string,
  expectedHash: string,
): Promise<WriteResult> {
  return invoke("reattach_attachment", {
    projectId,
    ticketKey,
    file,
    expectedHash,
  });
}

/** Shows one attachment selected in Finder (LC-206) — registered or not. */
export async function revealAttachment(
  projectId: string,
  ticketKey: string,
  file: string,
): Promise<void> {
  return invoke("reveal_attachment", { projectId, ticketKey, file });
}

/**
 * Saves a change. The request carries the hash the edit started from; a newer
 * file on disk comes back as a `conflict` and is never overwritten.
 */
export async function editTicket(
  request: EditTicketRequest,
): Promise<WriteResult> {
  return invoke("edit_ticket", { request });
}

/** Creates a ticket. Rust allocates the key from the project's own files. */
export async function createTicket(
  request: CreateTicketRequest,
): Promise<WriteResult> {
  return invoke("create_ticket", { request });
}

export async function rebuildIndex(
  projectId: string,
): Promise<ProjectSnapshot> {
  return invoke("rebuild_index", { projectId, reason: "manual" });
}

export async function reconcileProject(
  projectId: string,
): Promise<ProjectSnapshot> {
  return invoke("rebuild_index", { projectId, reason: "resume" });
}

export async function searchTickets(
  projectId: string,
  query: string,
): Promise<SearchResult> {
  return invoke("search_tickets", { projectId, query });
}

export async function listenForProjectEvents(
  handler: (event: StreamEnvelope) => void,
): Promise<UnlistenFn> {
  return listen<StreamEnvelope>(PROJECT_EVENT_NAME, ({ payload }) =>
    handler(payload),
  );
}

export async function runStreamProbe(
  handler: (frame: StreamFrame) => void,
): Promise<void> {
  const onEvent = new Channel<StreamFrame>();
  onEvent.onmessage = handler;
  await invoke("stream_probe", { onEvent });
}

/** A terminal the host has just started (LC-291a): its id, for a session. */
export interface CreatedTerminal {
  id: string;
  pid: number;
  /**
   * The agent resumed in it (6.3), when it took the place of a terminal
   * whose agent the host could resume and was asked to. Absent or `null`
   * for a plain shell.
   */
  resumed?: HookedAgent | null;
}

/**
 * Where a new shell goes (6.3): in the place of terminal `replaces`, one the
 * host may no longer hold, resuming its agent when `resume` asks and the host
 * holds a live record for it. Otherwise the host forgets that record.
 */
export interface ShellPlace {
  replaces: string;
  resume: boolean;
}

/**
 * Start a shell of this size in the terminal host, which the app starts first
 * when it is not running (LC-291a). Attach a pane with `terminalSession`.
 * `ticket` is the key of the ticket it is started from (3.7), which the shell
 * reads as `LONGCLAW_TICKET`.
 */
export async function createTerminal(
  projectId: string,
  size: {
    cols: number;
    rows: number;
  },
  ticket?: string,
  /**
   * The new shell's id is numbered above `t<floor>` (5.1): the highest id
   * the app's rows name (`idFloor`), so a fresh host never reissues one.
   */
  floor?: number,
  place?: ShellPlace,
): Promise<CreatedTerminal> {
  return invoke("terminal_create", {
    projectId,
    ...size,
    ticket: ticket ?? null,
    floor: floor ?? null,
    replaces: place?.replaces ?? null,
    resume: place?.resume ?? false,
  });
}

/** A terminal the host no longer holds whose agent it could resume (6.3). */
export interface ResumableTerminal {
  id: string;
  agent: HookedAgent;
}

/**
 * The terminals whose agent the host could resume (LC-291a 6.3): what a crash
 * banner offers _Resume {agent}_ for.
 */
export async function resumableTerminals(): Promise<ResumableTerminal[]> {
  return invoke("terminal_resumable");
}

/**
 * One terminal as `terminal_list` describes it (LC-291a 3.3): what its
 * automatic name is made of (`terminalNames.ts`), and whether its shell ended.
 */
export interface TerminalSummary {
  id: string;
  exited: boolean;
  /** The last title the shell set, if it set one. */
  title: string | null;
  /** The working folder of the process in the foreground. */
  cwd: string | null;
  /** The foreground process's command line: `zsh`, `npm run dev`. */
  command: string | null;
  /**
   * Whether anything besides the shell is on it, in front or behind (the
   * host's running rule, LC-291a 3.6): ⌘W asks before closing it.
   */
  running: boolean;
  /**
   * The code an ended shell exited with (3.8): the row's `exited N`. `null`
   * while it runs, and when a signal ended it or it was adopted in a handover.
   */
  exitCode: number | null;
  /**
   * The agent its hook last reported on it, and what that agent is doing
   * (6.2). `null` when no hook has reported, or its session ended. `status`
   * is `null` between a session's start and its first prompt.
   */
  agent: TerminalAgent | null;
}

/** An agent LongClaw has a hook for (spec § Agents). */
export type HookedAgent =
  "claude" | "codex" | "grok" | "gemini" | "antigravity";

/** What a terminal's agent is doing, as its hook last said (6.2). */
export type AgentStatus = "working" | "done" | "needsYou";

export interface TerminalAgent {
  agent: HookedAgent;
  status: AgentStatus | null;
}

/** Every terminal the host holds, across projects. */
export async function listTerminals(): Promise<TerminalSummary[]> {
  return invoke("terminal_list");
}

/**
 * The terminals the app last showed, per project (LC-291a 4.1): a file in
 * Application Support, read without waking the host.
 */
export async function readTerminalStore(): Promise<TerminalStoreDocument> {
  return invoke("terminal_store_read");
}

/** Replaces the stored terminals with what the sidebar shows now (4.1). */
export async function writeTerminalStore(
  document: TerminalStoreDocument,
): Promise<void> {
  return invoke("terminal_store_write", { document });
}

/**
 * Close a terminal: everything on it is stopped, the shell included, and the
 * host forgets it (LC-291a 3.6). Ask first when it is `running`.
 */
export async function closeTerminal(id: string): Promise<void> {
  return invoke("terminal_close", { id });
}

/**
 * _Quit and Stop All Terminals_ (LC-291a 3.6): stop every terminal, stop the
 * host, and quit. It does not come back.
 */
export async function quitAndStopTerminals(): Promise<void> {
  return invoke("terminal_quit_and_stop");
}

/**
 * _Restart Terminals_ (LC-291a 7.1): after an update whose handover failed,
 * end the previous version's terminal host and every shell in it, so the next
 * request starts this version's.
 */
export async function restartTerminalHost(): Promise<void> {
  return invoke("terminal_restart_host");
}

/** The native menu's _Quit and Stop All Terminals_ (`terminal/menu.rs`). */
const QUIT_AND_STOP_EVENT_NAME = "longclaw://quit-and-stop";

export async function listenForQuitAndStop(
  handler: () => void,
): Promise<UnlistenFn> {
  return listen(QUIT_AND_STOP_EVENT_NAME, () => handler());
}

/**
 * Open a link a pane was ⌘-clicked on. Rust opens only a web address
 * (`terminal::link_to_open`) and refuses anything else.
 */
export async function openTerminalLink(url: string): Promise<void> {
  return invoke("terminal_open_link", { url });
}

/**
 * Which of these paths, as terminal `id` shows them, are files or folders on
 * this Mac (`terminal/file_links.rs`). Rust reads them from the folder the
 * terminal is in.
 */
export async function findTerminalFiles(
  id: string,
  paths: string[],
): Promise<boolean[]> {
  return invoke("terminal_find_files", { id, paths });
}

/**
 * Opens one of them in an installed code editor, at `position` if it has one,
 * or shows it in Finder. Never runs it.
 */
export async function openTerminalFile(
  id: string,
  path: string,
  position?: FilePosition,
): Promise<void> {
  return invoke("terminal_open_file", { id, path, position });
}

/**
 * The crash banner's _Show Log_ (LC-291a 4.2): the terminal host's log, kept
 * in Application Support, opened in the app macOS opens a `.log` with.
 */
export async function showTerminalLog(): Promise<void> {
  return invoke("terminal_show_log");
}

/**
 * The files just dropped on the window, as shell words to paste. Rust noted
 * their paths as the drop came in, and answers once per drop.
 */
export async function readDroppedFiles(): Promise<string> {
  return invoke("terminal_dropped_files");
}

/**
 * The clipboard's copied files or image, as shell words to paste: an image is
 * saved as a file first. `null` when it holds neither.
 */
export async function readPastedFiles(): Promise<string | null> {
  return invoke("terminal_pasted_files");
}

/**
 * Puts text a program in a terminal copied on the clipboard
 * (`terminalClipboard.ts`). `navigator.clipboard` writes only during a click
 * or a key press, and a program's copy comes with neither.
 */
export async function copyFromTerminal(text: string): Promise<void> {
  return invoke("terminal_copy", { text });
}

/** Whether ⌥ is Alt under the Mac's keyboard layout (`terminal/option_key.rs`). */
export async function readOptionIsAlt(): Promise<boolean> {
  return invoke("terminal_option_is_alt");
}

const OPTION_IS_ALT_EVENT_NAME = "longclaw://option-is-alt";

/** The same answer, when a layout change changes it. */
export async function listenForOptionIsAlt(
  handler: (isAlt: boolean) => void,
): Promise<UnlistenFn> {
  return listen<boolean>(OPTION_IS_ALT_EVENT_NAME, ({ payload }) =>
    handler(payload),
  );
}

export async function reportVisibleUi(probe: VisibleUiProbe): Promise<void> {
  await invoke("report_visible_ui", { probe });
}

/**
 * The device's preferences, as the last process left them (`devicePreferences.ts`).
 *
 * Deliberately untyped past "an object": the shape is the frontend's, Rust keeps
 * the file without reading it, and the copy on disk may have been written by
 * another build or by hand. It is validated where it is adopted, not here.
 */
export async function readPreferences(): Promise<Record<string, unknown>> {
  return invoke("read_preferences");
}

/** Replaces the document on disk. */
export async function writePreferences(
  document: Record<string, unknown>,
): Promise<void> {
  await invoke("write_preferences", { document });
}

/**
 * What the webview may ask of the zoom: never a level (LC-258c). The ladder
 * and the step are the window plugin's (`tauri-plugin-longshell-window`,
 * LC-319p 1.2c). `@longshell/window` holds the typed calls and the event's
 * name, and this module re-exports them under the names the app has used.
 */
export type { ZoomIntent };

const windowCalls = createWindowCalls({ invoke, listen });

/** One step of zoom, answered with the level now in force, as a percentage. */
export async function zoomApp(intent: ZoomIntent): Promise<number> {
  return windowCalls.zoom(intent);
}

/**
 * Puts back a remembered level. `null` is a level this build's ladder does not
 * have, and nothing was applied for it.
 */
export async function restoreZoomLevel(level: number): Promise<number | null> {
  return windowCalls.restoreZoom(level);
}

/** What the View menu's zoom items ask for — the intent, as a chord names it. */
export async function listenForZoomRequests(
  handler: (intent: ZoomIntent) => void,
): Promise<UnlistenFn> {
  return windowCalls.onZoomRequest(handler);
}

/** The current user's home directory, for tilde-abbreviating paths in the UI. */
export async function homeDir(): Promise<string | null> {
  return invoke("home_dir");
}

/**
 * Whether the `longclaw` command is on `PATH`, and what it points at (LC-233).
 *
 * Read rather than remembered: another process can change the answer — a second
 * copy of the app, or a `sudo ln -s` run by hand — so a value cached across a
 * session would go stale exactly when it mattered.
 */
export async function commandLineStatus(): Promise<CommandLineStatus> {
  return invoke("command_line_status");
}

/**
 * Puts `longclaw` on `PATH`, and answers with the status that follows.
 *
 * No path crosses the wire, the same way none does for `openTicketFile`: this
 * surface has no filesystem capability, and Rust decides both where the link
 * goes and what it refuses to replace. A refused write rejects with the usual
 * tagged error; `manualCommand` on the status is the way out of it.
 */
export async function installCommandLine(): Promise<CommandLineStatus> {
  return invoke("install_command_line");
}

/**
 * The same install through macOS's administrator password sheet (LC-285r).
 *
 * Called only after `installCommandLine` was refused with `context.escalate`,
 * and a separate call rather than a retry flag so the surface can draw
 * *waiting for your password* before the sheet appears. It settles when a
 * person answers the sheet. Still no path crosses the wire.
 */
export async function installCommandLineAsAdmin(): Promise<CommandLineStatus> {
  return invoke("install_command_line_as_admin");
}

/**
 * The update commands (LC-256a, ADR 0014), which are the Longshell updater
 * plugin's since LC-319p 1.4c: `@longshell/updater` holds the typed calls and
 * this module re-exports them under the names the app has always used.
 *
 * **No URL crosses the wire**, the same way none does for `openTicketFile`:
 * this surface has no network capability, and Rust owns the host, the key and
 * the budget. The webview asks for a check and names nothing.
 */
const updater = createUpdater({ invoke, Channel });

/**
 * Whether a newer LongClaw exists.
 *
 * `force` is *Check now*, which always makes one request. A scheduled check
 * passes `false` and a `schedule`: the person's choice and when a check last
 * succeeded. Rust reads those before it decides, and makes a request only if
 * one is due — a day after the later of the last success and the last
 * attempt in this run (LC-319p, correction 3). Without a schedule nothing is
 * asked of the network.
 */
export async function checkForUpdate(
  force: boolean,
  schedule?: UpdateSchedule,
): Promise<UpdateStatus> {
  if (force) return updater.checkNow();
  return updater.checkScheduled(
    schedule ?? { automatic: false, lastSuccessAt: null },
  );
}

/**
 * How long until the next automatic check is due, in milliseconds, or null
 * if none will be made. It makes no request.
 */
export async function nextUpdateCheck(
  schedule: UpdateSchedule,
): Promise<number | null> {
  return updater.nextCheck(schedule);
}

/**
 * What the pane should draw, without asking the network anything.
 *
 * Safe on every render, and that is the point: a pane that is merely open must
 * not become a second schedule.
 */
export async function updateStatus(): Promise<UpdateStatus> {
  return updater.status();
}

/**
 * The first press. Fetches and verifies the pending version, reporting progress
 * on a channel (ADR 0007).
 *
 * A failure leaves the installed bundle untouched and keeps no partial file, so
 * losing the network halfway costs the download and nothing else.
 */
export async function downloadUpdate(
  onProgress: (frame: UpdateProgress) => void,
): Promise<UpdateStatus> {
  return updater.download(onProgress);
}

/**
 * The second press. Refuses while a ticket write is outstanding, with
 * `context.reason` of `writeInFlight`.
 *
 * The pane holds the button and says why; this refusal is the guarantee behind
 * that sentence, and it reads a count kept around the atomic write seams rather
 * than anything the webview told it (ADR 0009).
 */
export async function installUpdate(): Promise<void> {
  return updater.install();
}

/** The way out when the in-app update cannot finish. The webview names no URL. */
export async function openDownloadPage(): Promise<void> {
  return updater.openDownloadPage();
}

/**
 * *Full release notes* (LC-271h, D10): the pending release on
 * longclaw.io/changelog, in the browser. The webview names neither a URL nor a
 * version — Rust opens the entry for the version its last check left pending.
 */
export async function openReleaseNotes(): Promise<void> {
  return updater.openReleaseNotes();
}

/**
 * Opens the LongClaw repository on GitHub, in the default browser (LC-257s).
 *
 * The webview names no URL, the same way it names none for `openTicketFile` or
 * `openDownloadPage`: it asks for *the repository* and Rust holds the one it
 * means. A surface that could pass a URL here would be a network capability
 * spelled differently.
 */
export async function openRepository(): Promise<void> {
  return invoke("open_repository");
}

/**
 * The repository's star count, or `null` when there is nothing to say
 * (LC-257s, [ADR 0015](../../../docs/adr/0015-the-star-count-rides-the-update-path.md)).
 *
 * **`null` is an answer, never an error.** Offline, rate limited, refused by a
 * proxy, or asked again inside the same slot: all of them come back as `null`,
 * the control stays in its no-count state, and nothing is raised. Rust owns the
 * host and the slot — at most one request a day however often this is called —
 * so a caller cannot turn a re-render into a second request.
 */
export async function starCount(): Promise<number | null> {
  return invoke("star_count");
}

/**
 * One row of Settings → Agents (LC-291a 6.2): an agent LongClaw has a hook
 * for, or Cursor, which it lists without one.
 */
export interface AgentHookRow {
  agent: HookedAgent | "cursor";
  /** Whether LongClaw has a hook for it. */
  hookable: boolean;
  installed: boolean;
  /** The switch: on unless the person turned it off. */
  on: boolean;
  /** The settings file, as `~/.claude/settings.json`. */
  file: string | null;
  /** The file is not valid JSON, so LongClaw left it alone. */
  unreadable: boolean;
}

/** Every agent's hook, checked and repaired, and where each stands. */
export async function readAgentHooks(): Promise<AgentHookRow[]> {
  return invoke("agent_hooks_read");
}

/** Turns an agent's hook on (added) or off (LongClaw's lines removed). */
export async function setAgentHook(
  agent: HookedAgent,
  on: boolean,
): Promise<AgentHookRow[]> {
  return invoke("agent_hooks_set", { agent, on });
}

const AGENT_HOOKS_EVENT_NAME = "longclaw://agent-hooks";

/** A check after an agent's settings file changed while the app ran. */
export async function listenForAgentHooks(
  handler: (rows: AgentHookRow[]) => void,
): Promise<UnlistenFn> {
  return listen<AgentHookRow[]>(AGENT_HOOKS_EVENT_NAME, ({ payload }) =>
    handler(payload),
  );
}
