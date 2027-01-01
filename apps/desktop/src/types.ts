/**
 * The IPC contract, mirroring `src-tauri/src/core/model.rs`.
 *
 * `tests/fixtures/ipc-contract.json` pins the wire shapes on the Rust side, so a
 * change there has to be reflected here.
 */

export type ErrorCode =
  | "cancelled"
  | "invalid_project"
  | "project_unavailable"
  | "ticket_not_found"
  | "parse_failed"
  | "unsupported_version"
  | "conflict"
  | "permission_denied"
  | "io"
  | "internal"
  | "too_large"
  | "unsupported_media_type"
  | "not_found";

/**
 * Why a filesystem operation failed, in the only terms the app acts on.
 *
 * A closed set like `ErrorCode`, and closed for the same reason: `failure.ts`
 * switches on it to offer a recovery, so it is behavior rather than prose.
 * `core::error::IoCause` is the Rust half and
 * `tests/fixtures/ipc-contract.json` § `writeFailureCauses` pins the two
 * together. A cause absent from `context` means nobody classified the failure,
 * and no recovery is offered — better than sending somebody to check
 * permissions on an ejected volume.
 *
 * The tuple is the source: the type is derived from it and so is the guard in
 * `failure.ts`, so there is one list to keep in step with Rust rather than
 * three to keep in step with each other. Wire order, to match the fixture.
 */
export const FAILURE_CAUSES = ["missing", "noSpace", "readOnly"] as const;

export type FailureCause = (typeof FAILURE_CAUSES)[number];

/** Expected failures cross IPC as a closed tagged shape (ADR 0010). */
export interface AppError {
  code: ErrorCode;
  message: string;
  recoverable: boolean;
  /**
   * Small string values for recovery UI: `ticketKey`, `path`, `fileName`,
   * `cause` (a `FailureCause`), `systemError`, `directory`, `temporaryPath`,
   * `recoveredPath`, `recoveredHash`, `alsoRecoveredPath`,
   * `alsoRecoveredHash`, `pathHolds`, `expectedHash`,
   * `actualHash`, `conflictingActorType`, `conflictingActorName`,
   * `conflictingAt`.
   */
  context?: Record<string, string>;
}

/**
 * A conflict travelling from the surface that raised it to the one that can
 * resolve it, with the edit the write was refused for.
 *
 * `ConflictBanner` is `TicketPanel` state, so a conflict raised on the board
 * cannot render it. `App` holds this instead and the panel seeds its banner from
 * it — the whole of what lets a board-raised conflict reach a two-way choice
 * (V0-29).
 */
export interface HeldConflict {
  ticketKey: string;
  error: AppError;
  edit: TicketEdit;
}

/** Why a file, or one record inside it, could not be read. */
export interface Diagnostic {
  code: ErrorCode;
  message: string;
  /** 1-based line in the file, for the raw-file view. */
  line?: number;
}

/** A project-scoped label definition. Tickets store the slug, never this. */
export interface Label {
  name: string;
  /** A preset id. Fall back to the default palette entry for an unknown one. */
  color: string;
}

/** The scale a project's estimates are on. It is on exactly one. */
export type EstimateSystem = "tshirt" | "fibonacci" | "duration";

/**
 * One of the four opt-in properties, named by the frontmatter key it writes —
 * which is also the key its configuration sits under in `longclaw.yaml`.
 */
export type TicketProperty = "type" | "due" | "start" | "estimate";

/** Type: one project-defined slug per ticket, shaped exactly like `labels`. */
export interface TypeConfig {
  enabled: boolean;
  values: Record<string, Label>;
}

export interface DueConfig {
  enabled: boolean;
  /**
   * How many days ahead count as approaching. `0` is legal and empties that
   * rung, leaving today and beyond; overdue and today are absolute, so this is
   * the only boundary a project can move.
   */
  attentionDays: number;
}

/** `enabled` is the only key every property has, and start has nothing else. */
export interface StartConfig {
  enabled: boolean;
}

export interface EstimateConfig {
  enabled: boolean;
  system: EstimateSystem;
  /**
   * The t-shirt scale, in order, read only under `tshirt`. A sequence rather
   * than a record because a scale has an order and a record does not.
   */
  values: string[];
  /** Read only under `duration`, and what makes `4h` and `1d` comparable. */
  hoursPerDay: number;
  daysPerWeek: number;
}

/**
 * How a project configures the four opt-in ticket properties (ADR 0013).
 *
 * All four ship off. A project file with no `properties:` block — every one
 * written before this build — reads as this with `enabled` false throughout.
 */
export interface PropertiesConfig {
  type: TypeConfig;
  due: DueConfig;
  start: StartConfig;
  estimate: EstimateConfig;
}

export interface ProjectReference {
  id: string;
  name: string;
  rootPath: string;
  /** The immutable prefix of every ticket key in this project. */
  key: string;
  theme: string;
  starred: boolean;
  /** False when the folder has moved or gone. The project stays listed. */
  reachable: boolean;
  /**
   * Where the row sits in the sidebar: registration order, held as a stored
   * fact rather than derived from the name (LC-259y). `⌘1`–`⌘9` is a row's
   * position in **Local**, so a project whose place moved took somebody's
   * shortcut with it — which is what sorting by name did on every registration
   * and every rename.
   *
   * The registry is the one authority. Nothing on this side sorts by name, and
   * the only sort left is by this.
   */
  order: number;
  /**
   * Label definitions from `longclaw.yaml`, keyed by slug. Read fresh from the
   * project file on every list, find, and open. A slug a ticket carries that is
   * not defined here is preserved on disk and rendered as itself.
   */
  labels: Record<string, Label>;
  /**
   * The property configuration, carried for the reason `labels` is: a surface
   * holding a project reference has to know which properties exist and what
   * their values mean before it can draw one.
   */
  properties: PropertiesConfig;
}

export type ActorType = "human" | "agent" | "unknown";

export interface Actor {
  type: ActorType;
  id?: string;
  name?: string;
}

export type TicketStatus =
  "backlog" | "todo" | "in_progress" | "in_review" | "done" | "canceled";

export type TicketPriority = "urgent" | "p1" | "p2" | "p3" | "p4" | "none";

export type ActivityKind =
  "create" | "update" | "comment" | "external_change" | (string & {});

export interface FieldChange {
  field: string;
  from?: string;
  to?: string;
}

export interface ActivitySummary {
  id: string;
  kind: ActivityKind;
  occurredAt: string;
  actor: Actor;
}

export interface ActivityEvent extends ActivitySummary {
  /**
   * When a comment's words were last rewritten by their author, absent until
   * they are (LC-241q). Only a comment carries one.
   *
   * It never replaces `occurredAt`, which is what the timeline sorts on: a
   * comment that jumped to the end of the stream every time a typo was fixed
   * would rearrange a conversation to report an edit to one line of it.
   *
   * Here rather than on the summary above, because `core/model.rs`'s
   * `ActivitySummary` is four fields and this is not one of them: a board row's
   * `lastActivity` can never carry it, and a type that offered it there would
   * be describing a wire value that does not exist.
   */
  editedAt?: string;
  changes: FieldChange[];
  body: string;
}

export interface ChecklistItem {
  /** Absent until LongClaw adopts a task an agent appended. */
  id?: string;
  text: string;
  checked: boolean;
}

/**
 * A row's new place in the checklist, as a neighbour rather than an index: the
 * item it now follows, or `null` for the top, which is the one landing with no
 * item above it to name (`core/ticket.rs`, `ChecklistMove`).
 */
export interface ChecklistMove {
  itemId: string;
  after: string | null;
}

/**
 * New words for one row, keyed by the id that stays behind them: the box keeps
 * its state and the history keeps its subject (`core/ticket.rs`,
 * `ChecklistTextEdit`).
 */
export interface ChecklistTextEdit {
  itemId: string;
  text: string;
}

/**
 * A removed row, put back. It carries no id — the old one left with the line —
 * so what comes back is the row rather than the identifier (`core/ticket.rs`,
 * `ChecklistRestore`).
 */
export interface ChecklistRestore {
  text: string;
  after: string | null;
  checked: boolean;
}

export interface Attachment {
  id: string;
  file: string;
  name: string;
  mediaType: string;
  size: number;
  addedAt: string;
  addedBy: Actor;
}

/**
 * A doc the ticket points at without owning it (LC-206). `path` is relative to
 * the project, or absolute when the file is outside it; the name shown is the
 * path's last segment, never stored.
 */
export interface TicketReference {
  id: string;
  path: string;
  addedAt: string;
  addedBy: Actor;
}

/** A readable ticket row. */
export interface IndexedTicket {
  state: "indexed";
  key: string;
  id: string;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  labels: string[];
  // No assignee: local projects have none and no v0 surface renders one
  // (ADR 0001). The field is preserved on disk, not carried on the row.
  rank?: string;
  /**
   * The four opt-in properties, as raw as the ticket carries them. A value the
   * project's configuration cannot interpret is preserved rather than corrected
   * (`file_format.md` invariant 16), so these are strings and never parsed
   * values — `properties.ts` reads them where a surface needs them to mean
   * something.
   */
  type?: string;
  due?: string;
  start?: string;
  estimate?: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  checkedCount: number;
  checklistCount: number;
  commentCount: number;
  attachmentCount: number;
  lastActivity?: ActivitySummary;
  /** The hash an edit must carry back to be saved. */
  contentHash: string;
  relativePath: string;
  /** Embedded records that could not be read. The ticket is still usable. */
  recordDiagnostics?: Diagnostic[];
}

/** A ticket file that could not be read. It keeps its place in the project. */
export interface DegradedTicket {
  state: "degraded";
  /** The ticket directory's name: a degraded file has no trustworthy key. */
  key: string;
  contentHash: string;
  relativePath: string;
  byteLength: number;
  /** True for a newer format version, where there is nothing to fix. */
  readOnly: boolean;
  /**
   * The status this directory last read as, when the index has seen it parse.
   *
   * Not a field of the file — the file is what could not be read — but the seat
   * the row keeps on both surfaces, so a ticket that breaks stays in the column
   * it was in instead of moving to the end of the board (`grouping.ts`, D-50).
   * Absent on a directory this session has only ever seen unreadable.
   */
  lastKnownStatus?: TicketStatus;
  diagnostic: Diagnostic;
}

export type TicketRow = IndexedTicket | DegradedTicket;

/**
 * One file the open panel answered with (LC-206): a token for the path Rust
 * kept, and what the pending row says. Never the path itself.
 */
export interface ChosenFile {
  token: string;
  name: string;
  size: number;
}

/** What attaching one file answers with (LC-206): its record, and the write. */
export interface AttachedFile {
  attachment: Attachment;
  written: WriteResult;
}

/**
 * A file in `attachments/` that no record names — what a removal leaves, or an
 * interrupted attach (LC-206). `mediaType` is sniffed from its bytes, and
 * absent when it is none the format attaches or too big to have been read.
 */
export interface OrphanAttachment {
  file: string;
  size: number;
  mediaType?: string;
}

/** The full record behind the ticket panel, read fresh from disk. */
export interface TicketDetail {
  key: string;
  relativePath: string;
  contentHash: string;
  byteLength: number;
  readOnly: boolean;
  ticket?: Ticket;
  diagnostic?: Diagnostic;
  /** The file as it is on disk, for the raw-file view. */
  raw: string;
  rawTruncated: boolean;
  /** Registry entries whose bytes are gone; their metadata is preserved. */
  missingAttachments: string[];
  /** Files with no registry entry. Recoverable, never deleted. */
  orphanAttachments: OrphanAttachment[];
  /** References whose path does not resolve, by id. The record is kept. */
  missingReferences: string[];
  /** References whose file lies outside the project, by id — decided in
   *  Rust from where the path leads, not from its shape. */
  outsideReferences: string[];
  /** Records whose file macOS might run rather than show, by id: Open
   * refuses them, so their chip offers Show in Finder instead. */
  unopenableAttachments: string[];
}

export interface Ticket {
  id: string;
  key: string;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignee?: string;
  labels: string[];
  rank?: string;
  /** The four opt-in properties, raw. See `IndexedTicket`. */
  type?: string;
  due?: string;
  start?: string;
  estimate?: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  description: string;
  checklist: ChecklistItem[];
  attachments: Attachment[];
  references: TicketReference[];
  activity: ActivityEvent[];
  /**
   * True when the ticket's state is newer than its newest activity entry: someone
   * changed it without narrating the change. State stands; the history is simply
   * incomplete and is never rolled back to match.
   */
  historyIncomplete: boolean;
  /** Frontmatter keys this build does not interpret and preserves. */
  unknownKeys: string[];
  recordDiagnostics: Diagnostic[];
}

export interface ProjectSnapshot {
  project: ProjectReference;
  tickets: TicketRow[];
  generation: number;
  rebuiltInMs: number;
  /**
   * The event sequence these rows are current as of, so a frontend recovering
   * from a dropped event knows which incremental events the snapshot already
   * accounts for. Rust reads it before the rows, so it can only be too low — a
   * redundant re-apply, never a skipped change.
   */
  sequence: number;
}

export interface SearchResult {
  tickets: TicketRow[];
  elapsedMs: number;
}

/** Absent fields are left alone, which is what keeps a write from touching them. */
export interface TicketEdit {
  title?: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  labels?: string[];
  /**
   * Absent leaves the rank alone; `null` clears it. A rank is written only by
   * manual reordering (ADR 0003), and `null` has exactly one caller: taking
   * back a drop that gave a card its first rank. **Switching the board out of
   * Manual sends nothing** — the ordering choice is a view preference and never
   * rewrites a file.
   */
  rank?: string | null;
  /**
   * Absent leaves the property alone; `null` removes the key. On disk absent
   * and cleared are the same thing — a ticket carries a property only when it
   * has a value — so the distinction lives here, and it is what lets the Clear
   * row every property menu carries mean something to send.
   */
  type?: string | null;
  due?: string | null;
  start?: string | null;
  estimate?: string | null;
  archived?: boolean;
  description?: string;
  checklist?: { itemId: string; checked: boolean }[];
  /** One row's new place, named by the row it now follows (LC-185). */
  moveChecklistItem?: ChecklistMove;
  /** One row's new wording. The id stays, so the box and the history do (LC-215). */
  editChecklistItem?: ChecklistTextEdit;
  /** The row to take out, by id. Its text is kept in the recorded change. */
  removeChecklistItem?: string;
  /** A removed row put back where it was, which is what undoes a removal. */
  restoreChecklistItem?: ChecklistRestore;
  addChecklistItems?: string[];
  comment?: string;
  /** New words for one comment already in the history (LC-241q). */
  editComment?: CommentTextEdit;
  /** The comment to withdraw, by record id. Its words go into the change. */
  removeComment?: string;
  /** A withdrawn comment put back at the instant it was said, which undoes it. */
  restoreComment?: CommentRestore;
  /** The attachment to unregister (LC-206). Its bytes stay, as an orphan. */
  removeAttachment?: string;
  /** A removed attachment put back where it was; its file is read again. */
  restoreAttachment?: AttachmentRestore;
  /** A doc to point at, by path: relative to the project, or absolute. */
  addReference?: string;
  /** The reference to take out, by id. The file is never touched. */
  removeReference?: string;
  /** A removed reference put back where it was. */
  restoreReference?: ReferenceRestore;
}

/**
 * New words for one comment, keyed by the record id that stays behind them: the
 * entry keeps its place in the stream, its instant, and its author
 * (`core/ticket.rs`, `CommentTextEdit`).
 */
export interface CommentTextEdit {
  eventId: string;
  text: string;
}

/**
 * A withdrawn comment, put back. It carries the instant it was first said
 * rather than an id — the id left with the record — and the instant is what the
 * timeline orders on, so this puts the comment back into the conversation where
 * it was rather than at the end of it (`core/ticket.rs`, `CommentRestore`).
 */
export interface CommentRestore {
  text: string;
  occurredAt: string;
  editedAt?: string;
}

/**
 * What a removed attachment's record said, sent back by its undo. The media
 * type and size are not here: Rust reads them off the file again.
 */
export interface AttachmentRestore {
  id: string;
  file: string;
  name: string;
  addedAt: string;
  addedBy: Actor;
  /** The attachment it sat after; absent is the top. */
  after?: string;
}

/** A removed reference, put back where it was with the attribution it had. */
export interface ReferenceRestore {
  id: string;
  path: string;
  addedAt: string;
  addedBy: Actor;
  after?: string;
}

export interface EditTicketRequest {
  projectId: string;
  ticketKey: string;
  /** The hash the edit started from. A different hash on disk is a conflict. */
  expectedHash: string;
  edit: TicketEdit;
}

/**
 * One row of a create's checklist, before there is a file to put it in.
 *
 * Text alone was enough while every row a create could produce was open by
 * construction. That held only for a ticket filed before its work began; one
 * filed over work already half done has finished rows to describe, and asking
 * the human to tick them again once the file lands is asking them to restate
 * what they just typed (LC-242h).
 *
 * There is no id. Ids are minted by the render in Rust, which is the only place
 * that can promise they are unique in the file — which is also why the create
 * panel keys these rows by position rather than by anything they carry.
 */
export interface NewChecklistItem {
  text: string;
  checked: boolean;
}

/**
 * The opt-in properties a create asks for, keyed by the frontmatter key each
 * one writes (LC-227).
 *
 * Nested under one field rather than spread across the request, which is the
 * shape Rust deserializes (`core/storage.rs:1003-1007`) and for the reason it
 * gives: this is a request rather than a projection of a file, so a caller says
 * what it wants set and a caller that wants none of them sends an empty object.
 *
 * Derived from `TicketProperty` rather than written out, so a fifth property
 * cannot join the union and quietly fail to be creatable.
 */
export type NewTicketProperties = Partial<Record<TicketProperty, string>>;

export interface CreateTicketRequest {
  projectId: string;
  title: string;
  description?: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  labels?: string[];
  properties?: NewTicketProperties;
  checklist?: NewChecklistItem[];
}

/**
 * What **Open full editor →** carries from quick create to full create.
 *
 * Named once because it travels through three places — the door's argument,
 * `App`'s held draft, and the create panel's opening state — and three
 * restatements of the same six fields is three chances for them to disagree
 * about which are optional. They did: the door sent all five it had then, `App`
 * held three of them optional, and the panel took five separate `initial…`
 * props.
 *
 * Every field is required here. A draft is what the human had typed at the
 * moment they asked for more room, and "nothing typed yet" is `""`, `[]` or
 * `{}` rather than absent — the same reason the create request sends an empty
 * description instead of omitting it. The checklist is not in it: it is the one
 * field quick create does not offer, so there is never one to carry.
 *
 * The properties are, because quick create offers whichever of them the project
 * turned on (LC-227) — and the door is the one place a field must not quietly
 * go missing, which is what makes the narrow surface honest.
 */
export interface TicketDraft {
  title: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  labels: string[];
  properties: NewTicketProperties;
}

export interface WriteResult {
  ticket: TicketRow;
  generation: number;
  changes: FieldChange[];
}

export type ProjectEvent =
  | {
      type: "ticketChanged";
      data: {
        ticket: TicketRow;
        source: "external";
        coalescedEvents: number;
        detectedInMs: number;
        /**
         * The record that explains this change. Absent means actor unknown —
         * nothing in the file describes what just happened, which is what a hand
         * edit in an editor looks like.
         *
         * Not the same as `ticket.lastActivity`, which is only the newest record
         * in the file and belongs to whoever wrote last. Reading that one is how
         * an agent gets credit for a person's edit.
         */
        attribution?: ActivitySummary;
      };
    }
  | {
      type: "ticketRemoved";
      data: { ticketKey: string; source: "external" };
    }
  | {
      type: "indexRebuilt";
      data: {
        snapshot: ProjectSnapshot;
        /**
         * Every variant `RebuildReason` has (`core/model.rs`). `overflow` was
         * missing here while Rust had been sending it, and `recovered` is the
         * folder answering again after an unreachable stretch (LC-141).
         */
        reason: "manual" | "resume" | "overflow" | "recovered";
      };
    }
  | {
      type: "projectUnavailable";
      data: { rootPath: string };
    };

export interface StreamEnvelope {
  contractVersion: 1;
  sequence: number;
  projectId: string;
  emittedAt: string;
  event: ProjectEvent;
}

export type StreamFrame =
  | {
      event: "started";
      data: { streamId: string; kind: "architecture-probe" };
    }
  | {
      event: "chunk";
      data: { streamId: string; sequence: number; bytes: number[] };
    }
  | {
      event: "finished";
      data: { streamId: string; exitCode: number };
    };

export interface VisibleUiProbe {
  projectId: string;
  rowCount: number;
  rowTitles: string[];
  lastSequence: number;
  viewportWidth: number;
  viewportHeight: number;
}

/**
 * What the OS currently offers under the name `longclaw` (LC-233).
 *
 * `platform/command_line.rs` is the other half of this pair. The set is closed
 * and each member is a different sentence and a different button, which is why
 * it crosses the wire as a state rather than as two booleans.
 */
export type CommandLineState =
  /** Installed, and resolving to this build's own binary. */
  | "linked"
  /** Installed and pointing somewhere else — an older or moved copy of the app. */
  | "stale"
  /** Something that is not a link is in the way, and is never replaced. */
  | "occupied"
  | "absent"
  /** A build with no CLI beside it — a dev window rather than a bundle. */
  | "unavailable";

/**
 * Where the update path stands, as a closed set the pane switches on
 * ([ADR 0014](../../../docs/adr/0014-one-optional-check-for-a-newer-longclaw.md)).
 *
 * `unavailable` is the resting answer on anything that is not an installed
 * bundle — a `npm run dev` window, the perf harness, a `vitest` render — and it
 * is a state rather than a failure, exactly as `CommandLineState`'s own
 * `unavailable` is.
 */
export type UpdateState = "unavailable" | "upToDate" | "available";

/**
 * Why the update path could not do what was asked.
 *
 * The tuple is the source, the way `FAILURE_CAUSES` is: the type is derived
 * from it and so is the guard in `updates.ts`, so there is one list to keep in
 * step with Rust rather than three to keep in step with each other. Wire order,
 * to match `tests/fixtures/ipc-contract.json` § `updateFailureReasons`.
 *
 * It travels on the error's `context.reason` rather than in `code`: ADR 0010's
 * code says what kind of failure it is, and this says which one — which is what
 * decides the sentence and, for two of them, the pair of buttons.
 */
export const UPDATE_FAILURE_REASONS = [
  "offline",
  "blocked",
  "badManifest",
  "badSignature",
  "corruptDownload",
  "installFailed",
  "unavailable",
  "writeInFlight",
] as const;

export type UpdateFailureReason = (typeof UPDATE_FAILURE_REASONS)[number];

/** The version on offer, as the manifest describes it. */
export interface UpdateRelease {
  version: string;
  /** `YYYY-MM-DD`, or absent where the manifest carried no date. */
  date: string | null;
  /** The release notes, Markdown, taken from `docs/release-notes`. Not copy. */
  notes: string | null;
}

/** Everything the pane and the sidebar footer need, in one answer. */
export interface UpdateStatus {
  state: UpdateState;
  /** The running bundle's version. Present in every state. */
  currentVersion: string;
  /** Absent unless `state` is `available`. */
  available: UpdateRelease | null;
  /** Whether the pending version is downloaded and verified — the second press. */
  downloaded: boolean;
  /**
   * Whether the app turned automatic checks on (LC-319p 1.4c). LongClaw
   * does, so the pane shows a person their own choice.
   */
  automatic: boolean;
  /**
   * When a check last succeeded in this run of the app, in milliseconds
   * since 1970, or null if none has. A failed check never changes it; the
   * frontend stores it as *Last checked*.
   */
  lastSuccessAt: number | null;
}

/**
 * The download, as it happens, on a channel rather than the project-event topic
 * (ADR 0007): it is an ordered stream belonging to one caller, and it is
 * neither a project change nor something a second window should be told about.
 *
 * `total` is `null` where the host did not say. A bar drawn against a total
 * nobody has is a lie about a number.
 */
export type UpdateProgress =
  | { event: "started"; data: { version: string; total: number | null } }
  | { event: "progress"; data: { received: number; total: number | null } }
  | { event: "finished"; data: { version: string } };

export interface CommandLineStatus {
  state: CommandLineState;
  /** The app's own copy of the CLI. Absent only when `state` is `unavailable`. */
  sourcePath: string | null;
  /** Where the command goes on this platform: `/usr/local/bin/longclaw`. */
  linkPath: string;
  /** What is installed now, written as the link itself writes it. */
  currentTarget: string | null;
  /** The one line that installs it from a terminal, with the paths filled in. */
  manualCommand: string | null;
}
