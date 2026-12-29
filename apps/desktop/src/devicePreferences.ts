/**
 * Device-local preferences: the choices that belong to this machine rather than
 * to any project — the appearance in force, which project was open, and the
 * view, ordering and filter each project was last looked at with.
 *
 * They live in a file Rust owns (`src-tauri/src/preferences.rs`, ADR 0012).
 * They used to live in `localStorage`, which ADR 0006 allowed: set the
 * appearance to Light, quit, relaunch, and the control read `System` again
 * (LC-150), while startup fell back to the first registry entry however long
 * you had spent on the second (LC-151). Why the value did not come back was
 * never established — the ADR sets out what is and is not known — and the point
 * of moving is that it no longer has to be. A store the app cannot test is one
 * where every such question costs a manual relaunch to ask.
 *
 * **The document is read once, before the first render, and read synchronously
 * after that.** The appearance is stamped on the root and the workspace record
 * is the initial state of a `useState`, so a document that arrives a tick later
 * is a flash of the wrong theme and a frame of the wrong project — and every
 * reader here would have to be a promise for a value that has not changed since
 * launch. `main.tsx` awaits `restoreDevicePreferences`; anything else that
 * mounts `App` (`perf/main.tsx`, the suite) does the same.
 *
 * **Validation is here rather than in Rust.** The vocabulary is the frontend's:
 * view modes, ordering, a filter string. Rust keeps the file — where it is,
 * that a write lands or does not, that one nobody can parse is not thrown away
 * — and hands the object over whole. So the document is untrusted the way a
 * hand-edited file is untrusted: every field is checked against the vocabulary
 * this build knows, and one it does not is dropped rather than carried into the
 * store.
 */

import { readPreferences, writePreferences } from "./api";
import { isOrderingMode, type OrderingMode } from "./ordering";
import { PANEL_WIDTH_DEFAULT, isStoredPanelWidth } from "./panelWidth";
import { useLongClawStore, type Appearance } from "./state";
import {
  isTerminalFamily,
  isTerminalSize,
  TERMINAL_SIZE_DEFAULT,
  type TerminalFont,
} from "./terminalFont";
import { isOptionAsAlt, type OptionAsAlt } from "./terminalKeys";
import {
  forgetWebviewPreferences,
  webviewPreferences,
} from "./webviewPreferences";

/**
 * Actual size: the window plugin's `ZOOM_ACTUAL_SIZE`, and what an absent `zoom` means.
 * The one rung the frontend has to know, because it decides whether a level is
 * worth writing down; every other rung is Rust's alone.
 */
const ZOOM_ACTUAL_SIZE = 100;

export type ViewMode = "board" | "list";
export type ProjectWorkspace = {
  view?: ViewMode;
  ordering?: OrderingMode;
  filterQuery?: string;
  /**
   * The ticket Board's panel was open on, by id rather than key so a renumber
   * does not lose it (LC-279b D7). Never a degraded row's: it has no id.
   */
  openTicketId?: string;
  /** The ticket docked beside a terminal, by id (LC-279b D7; terminals). */
  dockedTicketId?: string;
};
export type ProjectWorkspacePatch = Partial<ProjectWorkspace>;

type DevicePreferences = {
  appearance?: Appearance;
  /**
   * An opaque selection hint and not a second project reference (ADR 0006):
   * startup revalidates it against Rust's registry before opening anything, so
   * no path and no reachability claim is stored here.
   */
  activeProjectId?: string;
  projectWorkspaces: Record<string, ProjectWorkspace>;
  /**
   * Whether this machine has already been offered the `longclaw` command
   * (LC-233). Set once the offer has been *answered*, either way, so a person
   * who said no is not asked again on every launch — settings is where it lives
   * after that.
   *
   * Device-local because the answer is: the command is installed for this Mac,
   * not for a project, and a person with the app on two machines has to be
   * asked on both.
   */
  commandLinePrompted?: boolean;
  /**
   * How wide the ticket panel was last left (LC-238s).
   *
   * Top-level rather than inside `ProjectWorkspace`: the panel is the same
   * panel in every project, and its width is a property of this screen and
   * this window rather than of the work — a person who drags it wide once
   * expects it wide everywhere.
   *
   * Stored unclamped. `styles.css` draws `min(var(--ticket-panel-width), 88vw)`,
   * so the window's cap is applied where the panel is painted; writing the
   * reduced width back here would cost a reader the width they chose on a
   * large display the first afternoon they spent on a laptop.
   */
  panelWidth?: number;
  /**
   * The update path's two device-local facts (LC-256a, ADR 0014).
   *
   * Device-local for the same reason the command-line offer is: the answer is
   * about this Mac. Turning the automatic check off on a work machine must not
   * turn it off at home.
   *
   * **There is no skipped-version field.** The spec had one and the UX review
   * removed `Skip this version` with it, so nothing would ever have written it
   * — and a stored field nothing sets is a field the next person has to work
   * out the meaning of. With no way to decline, an available update stays
   * announced in the footer until it is installed.
   */
  updates?: {
    /** Default on. Absent means on, so a launch that has chosen nothing writes
     *  nothing — the same rule the appearance follows. */
    automatic?: boolean;
    /** When the last *successful* check was, ISO-8601. A failed check does not
     *  move it: the pane's `Last checked` is a claim about what is known, and a
     *  failure knows nothing. */
    lastCheckedAt?: string;
  };

  /**
   * The repository's star count, as it was last known (LC-257s).
   *
   * Cached so that the control draws a number on the frame it mounts rather
   * than a frame after the network answers — a count that appears late reads as
   * a count that went up. Device-local rather than per project for the obvious
   * reason: it is a fact about LongClaw, and every project window would
   * otherwise fetch it again.
   *
   * **The pair is written together or not at all.** A count with no timestamp
   * is a number nothing can age out, and a timestamp with no count is a claim
   * that a fetch succeeded with nothing to show for it.
   */
  stars?: {
    /** What GitHub last said. */
    count: number;
    /** When it said it, ISO-8601. Only a success writes here. */
    fetchedAt: string;
  };

  /**
   * How large the app is drawn, as a percentage (LC-258c).
   *
   * Device-local because it is a fact about this screen and these eyes, not
   * about a project that may sit on a shared disk. Absent is actual size, so a
   * launch that has zoomed nothing writes nothing.
   *
   * **Checked twice, by the side that knows each half.** Here: that it is a
   * whole percentage at all. Rust: that it is a rung of this build's ladder
   * (the window plugin's), which is the only list of levels there is — a level it does
   * not recognise is refused at restore and dropped from here (`zoom.ts`).
   */
  zoom?: number;

  /**
   * Settings → Terminal (LC-309v): how every terminal on this Mac behaves.
   * A default is absent rather than written, as `updates.automatic` is.
   */
  terminal?: {
    /** Whether ⌥ is Alt for the shell. Absent, or not a value this build
     *  knows, is _Auto_. */
    optionAsAlt?: Exclude<OptionAsAlt, "auto">;
    /** The font's name, as typed. It may not be installed. */
    fontFamily?: string;
    /** Whole pixels, before app zoom. */
    fontSize?: number;
  };
};

/**
 * A launch that has restored nothing. A factory rather than a shared constant:
 * the workspace record is handed out by reference, and one caller writing into
 * a shared empty would leave it in every later "nothing was restored".
 */
const nothing = (): DevicePreferences => ({ projectWorkspaces: {} });

let held: DevicePreferences = nothing();

function isAppearance(value: unknown): value is Appearance {
  return value === "light" || value === "dark" || value === "system";
}

/**
 * A whole percentage a webview could be drawn at. The ladder is Rust's; this
 * only keeps out what could never be on it, so a string or a fraction is
 * dropped on read rather than handed across IPC.
 */
function isStoredZoom(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) > 0 &&
    (value as number) <= 1_000
  );
}

/** Every field this build knows, taken from a document it must not trust. */
function adopt(stored: unknown): DevicePreferences {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    return nothing();
  }
  const value = stored as Record<string, unknown>;
  const adopted: DevicePreferences = { projectWorkspaces: {} };
  if (isAppearance(value.appearance)) adopted.appearance = value.appearance;
  if (typeof value.activeProjectId === "string" && value.activeProjectId) {
    adopted.activeProjectId = value.activeProjectId;
  }
  if (value.commandLinePrompted === true) adopted.commandLinePrompted = true;
  if (isStoredPanelWidth(value.panelWidth))
    adopted.panelWidth = value.panelWidth;
  const updates = value.updates;
  if (updates && typeof updates === "object" && !Array.isArray(updates)) {
    const fields = updates as Record<string, unknown>;
    const kept: NonNullable<DevicePreferences["updates"]> = {};
    // Only an explicit `false` is carried: absent already means on, and a
    // stored `true` would be a second spelling of the default.
    if (fields.automatic === false) kept.automatic = false;
    if (
      typeof fields.lastCheckedAt === "string" &&
      !Number.isNaN(Date.parse(fields.lastCheckedAt))
    ) {
      kept.lastCheckedAt = fields.lastCheckedAt;
    }
    if (Object.keys(kept).length > 0) adopted.updates = kept;
  }
  const stars = value.stars;
  if (stars && typeof stars === "object" && !Array.isArray(stars)) {
    const fields = stars as Record<string, unknown>;
    // Both, or neither. A hand-edited half is the one shape that would let a
    // stale number live forever or an empty success be recorded.
    if (
      typeof fields.count === "number" &&
      Number.isFinite(fields.count) &&
      fields.count >= 0 &&
      typeof fields.fetchedAt === "string" &&
      !Number.isNaN(Date.parse(fields.fetchedAt))
    ) {
      adopted.stars = {
        count: Math.floor(fields.count),
        fetchedAt: fields.fetchedAt,
      };
    }
  }
  if (isStoredZoom(value.zoom)) adopted.zoom = value.zoom;
  const terminal = value.terminal;
  if (terminal && typeof terminal === "object" && !Array.isArray(terminal)) {
    const fields = terminal as Record<string, unknown>;
    const kept: NonNullable<DevicePreferences["terminal"]> = {};
    if (isOptionAsAlt(fields.optionAsAlt) && fields.optionAsAlt !== "auto") {
      kept.optionAsAlt = fields.optionAsAlt;
    }
    if (isTerminalFamily(fields.fontFamily))
      kept.fontFamily = fields.fontFamily;
    if (
      isTerminalSize(fields.fontSize) &&
      fields.fontSize !== TERMINAL_SIZE_DEFAULT
    ) {
      kept.fontSize = fields.fontSize;
    }
    if (Object.keys(kept).length > 0) adopted.terminal = kept;
  }
  const saved = value.projectWorkspaces;
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    for (const [projectId, candidate] of Object.entries(
      saved as Record<string, unknown>,
    )) {
      if (
        !candidate ||
        typeof candidate !== "object" ||
        Array.isArray(candidate)
      ) {
        continue;
      }
      const fields = candidate as Record<string, unknown>;
      const workspace: ProjectWorkspace = {};
      if (fields.view === "board" || fields.view === "list") {
        workspace.view = fields.view;
      }
      if (isOrderingMode(fields.ordering)) workspace.ordering = fields.ordering;
      if (typeof fields.filterQuery === "string") {
        workspace.filterQuery = fields.filterQuery;
      }
      if (isTicketId(fields.openTicketId)) {
        workspace.openTicketId = fields.openTicketId;
      }
      if (isTicketId(fields.dockedTicketId)) {
        workspace.dockedTicketId = fields.dockedTicketId;
      }
      if (Object.keys(workspace).length > 0) {
        adopted.projectWorkspaces[projectId] = workspace;
      }
    }
  }
  return adopted;
}

/** An id is only worth keeping if it could name a ticket (LC-279b D7). */
function isTicketId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * Whether this build recognises nothing in the document — which is what decides
 * that the one-shot migration out of webview storage should run.
 *
 * **Every field belongs in here.** A document holding only `commandLinePrompted`
 * would otherwise read as empty, the migration would replace it with whatever
 * the old storage held, and a person who declined the command-line offer would
 * be asked again on the next launch — a "don't ask again" that does not stay.
 */
function isEmpty(preferences: DevicePreferences) {
  return (
    preferences.appearance === undefined &&
    preferences.activeProjectId === undefined &&
    preferences.commandLinePrompted === undefined &&
    preferences.panelWidth === undefined &&
    preferences.updates === undefined &&
    preferences.stars === undefined &&
    preferences.zoom === undefined &&
    preferences.terminal === undefined &&
    Object.keys(preferences.projectWorkspaces).length === 0
  );
}

/** What is written to the file. Named for the noun rather than `document`,
 *  which is the global this module would otherwise shadow for its whole body. */
function serialized(): Record<string, unknown> {
  const written: Record<string, unknown> = {
    projectWorkspaces: held.projectWorkspaces,
  };
  if (held.appearance) written.appearance = held.appearance;
  if (held.activeProjectId) written.activeProjectId = held.activeProjectId;
  if (held.commandLinePrompted) written.commandLinePrompted = true;
  if (held.panelWidth !== undefined) written.panelWidth = held.panelWidth;
  if (held.updates) written.updates = held.updates;
  if (held.stars) written.stars = held.stars;
  if (held.zoom !== undefined) written.zoom = held.zoom;
  if (held.terminal) written.terminal = held.terminal;
  return written;
}

/**
 * Whether a write is out and whether another is owed.
 *
 * No debounce: a write leaves the moment a preference changes, because the last
 * thing a human does before quitting is often the thing they changed, and a
 * timer we introduced would be a way to lose exactly that. Bursts are coalesced
 * instead — the filter changes on every keystroke, and `App` already holds
 * those for 150ms before they reach here — so a change made while a write is in
 * flight sends one more write when it settles rather than queueing a write per
 * change.
 */
let writing = false;
let owed = false;

/** One write, awaited. `true` if the document reached the backend. */
async function write(): Promise<boolean> {
  writing = true;
  try {
    await writePreferences(serialized());
    return true;
  } catch {
    // The choice still works for this session. A failure to persist is not a
    // failure to apply, and there is no surface here to report it on.
    return false;
  } finally {
    writing = false;
    if (owed) {
      owed = false;
      flush();
    }
  }
}

function flush() {
  if (writing) {
    owed = true;
    return;
  }
  void write();
}

/**
 * Reads the document, once, before the first render, and puts the appearance
 * back where the store expects to find it.
 *
 * The appearance is pushed rather than pulled by an effect because an effect is
 * a paint late and, worse, a *write* late: `App`'s stamp effect would run its
 * first pass with the launch default still in the store and record `system`
 * over the `light` this just read, which is the very preference LC-150 is about
 * losing. Everything else here is read from the render that follows, so this is
 * the only value that needs pushing.
 *
 * A host with no backend — a browser tab, a harness that answers no commands —
 * degrades to a session that cannot restore and can still record: every reader
 * below answers with the launch defaults and every write is dropped where it is
 * refused. That is what webview storage did on a host without it, and it is the
 * one behaviour worth keeping from it.
 */
export async function restoreDevicePreferences(): Promise<void> {
  let stored: unknown;
  try {
    stored = await readPreferences();
  } catch {
    stored = undefined;
  }
  const adopted = adopt(stored);
  if (isEmpty(adopted)) {
    // Nothing this build recognises on disk. Whatever the last build left in
    // webview storage is the only copy of these choices there is, so it is
    // carried across and written where it will survive.
    //
    // **Once, and then the old keys go.** A document can be empty because it
    // was emptied — deleting it is the supported way to start over, and the
    // user guide says so — and a migration that ran on every empty document
    // would hand those choices back every time, which is a reset that does not
    // stay reset. Consuming the keys is also the honest end of the migration:
    // nothing writes there any more, so a value left behind is one nobody will
    // ever update again. They are only taken away once the write has landed —
    // on a host with no backend, storage that cannot be replaced must not be
    // emptied either (`webviewPreferences.ts`).
    const carried = adopt(webviewPreferences());
    held = carried;
    if (!isEmpty(carried) && (await write())) forgetWebviewPreferences();
  } else {
    held = adopted;
  }
  if (held.appearance) {
    useLongClawStore.getState().setAppearance(held.appearance);
  }
}

export function readAppearance(): Appearance | undefined {
  return held.appearance;
}

export function readActiveProjectId(): string | undefined {
  return held.activeProjectId;
}

/** The remembered width, or what a panel nobody has dragged opens at. */
export function readPanelWidth(): number {
  return held.panelWidth ?? PANEL_WIDTH_DEFAULT;
}

export function readProjectWorkspaces(): Record<string, ProjectWorkspace> {
  return held.projectWorkspaces;
}

export function rememberAppearance(appearance: Appearance) {
  if (held.appearance === appearance) return;
  // An absent value already means "follow the system", so a first launch that
  // has chosen nothing writes nothing: `App` records the appearance on every
  // mount, and without this every launch would file the default as a decision.
  if (held.appearance === undefined && appearance === "system") return;
  held = { ...held, appearance };
  flush();
}

export function rememberActiveProject(projectId: string) {
  if (held.activeProjectId === projectId) return;
  held = { ...held, activeProjectId: projectId };
  flush();
}

export function readCommandLinePrompted(): boolean {
  return held.commandLinePrompted === true;
}

/**
 * Records that the command-line offer has been answered, or takes that back.
 *
 * LC-233 wrote it once and gave it no way back, which made `Not now` on first
 * launch the last word a Mac ever had on the subject: the offer never opened
 * again and nothing on screen said the press had done anything at all. The
 * pane's `Ask again` checkbox is the way back (LC-249a), so this goes both
 * directions now.
 *
 * Clearing deletes the key rather than writing `false`, because absent is
 * already what "has not been asked" means — a document with an explicit `false`
 * in it would be a second spelling of one state, and `adopt` reads only `true`.
 */
export function rememberCommandLinePrompted(prompted = true) {
  if (readCommandLinePrompted() === prompted) return;
  const next = { ...held };
  if (prompted) next.commandLinePrompted = true;
  else delete next.commandLinePrompted;
  held = next;
  flush();
}

/**
 * Records the width a drag or an arrow press settled on.
 *
 * The default is not a decision, the way `system` is not one for the
 * appearance: a launch that has dragged nothing writes nothing, so the
 * document says what a reader chose rather than what this build opens at.
 */
export function rememberPanelWidth(width: number) {
  if (held.panelWidth === width) return;
  if (held.panelWidth === undefined && width === PANEL_WIDTH_DEFAULT) return;
  held = { ...held, panelWidth: width };
  flush();
}

export function rememberProjectWorkspaces(
  workspaces: Record<string, ProjectWorkspace>,
) {
  if (held.projectWorkspaces === workspaces) return;
  held = { ...held, projectWorkspaces: workspaces };
  flush();
}

/**
 * Drops what this process is holding, for the suite. Module state that outlives
 * a test is state one test hands to another — the same reason `testSetup.ts`
 * installs a fresh storage stub per test rather than one per run.
 */
export function resetDevicePreferences() {
  held = nothing();
  writing = false;
  owed = false;
}

/**
 * Whether the automatic update check is on. Absent means on (ADR 0014).
 */
export function readAutomaticUpdateCheck(): boolean {
  return held.updates?.automatic !== false;
}

/** When the last successful check was, or `undefined` if there has been none. */
export function readLastUpdateCheck(): string | undefined {
  return held.updates?.lastCheckedAt;
}

/**
 * Records the toggle.
 *
 * On deletes the key rather than writing `true`, the way `commandLinePrompted`
 * deletes rather than writing `false`: absent is already what on means, and an
 * explicit value would be a second spelling of one state.
 */
export function rememberAutomaticUpdateCheck(automatic: boolean) {
  if (readAutomaticUpdateCheck() === automatic) return;
  const updates = { ...held.updates };
  if (automatic) delete updates.automatic;
  else updates.automatic = false;
  held = {
    ...held,
    updates: Object.keys(updates).length > 0 ? updates : undefined,
  };
  flush();
}

/**
 * Records that a check succeeded, and when.
 *
 * Only a success. A failed check leaves this alone, so the pane's `Last
 * checked` stays the last time the app actually knew something — and a machine
 * that has been offline for a week reads as last checked a week ago rather
 * than as up to date a moment ago.
 */
export function rememberUpdateCheck(checkedAt = new Date().toISOString()) {
  held = { ...held, updates: { ...held.updates, lastCheckedAt: checkedAt } };
  flush();
}

/**
 * The star count as it was last known, and when (LC-257s).
 *
 * Returned whole so a caller cannot read one half without the other: the count
 * alone cannot be aged, and the timestamp alone says nothing.
 */
export function readStarCount():
  { count: number; fetchedAt: string } | undefined {
  return held.stars;
}

/**
 * Records a count GitHub actually returned.
 *
 * Only a success, for the same reason `rememberUpdateCheck` records only a
 * success: a failed fetch knows nothing, and moving the timestamp for one would
 * age out a number that is still the best thing the app has.
 */
export function rememberStarCount(
  count: number,
  fetchedAt = new Date().toISOString(),
) {
  held = { ...held, stars: { count, fetchedAt } };
  flush();
}

/** The level the app was last left at, or `undefined` for actual size. */
export function readZoom(): number | undefined {
  return held.zoom;
}

/**
 * Records the level a step landed on.
 *
 * Actual size deletes the key rather than writing `100`, the way on deletes
 * `updates.automatic`: absent already means it, and a second spelling of one
 * state is a thing the next reader has to work out. It also keeps a launch
 * that has zoomed nothing from writing anything.
 */
export function rememberZoom(level: number) {
  if (level === ZOOM_ACTUAL_SIZE) {
    forgetZoom();
    return;
  }
  if (held.zoom === level) return;
  held = { ...held, zoom: level };
  flush();
}

/** Drops the remembered level — actual size, or one this build refused. */
export function forgetZoom() {
  if (held.zoom === undefined) return;
  const next = { ...held };
  delete next.zoom;
  held = next;
  flush();
}

/** Whether ⌥ is Alt in a terminal. _Auto_ until a person chooses. */
export function readOptionAsAlt(): OptionAsAlt {
  return held.terminal?.optionAsAlt ?? "auto";
}

export function rememberOptionAsAlt(option: OptionAsAlt) {
  if (readOptionAsAlt() === option) return;
  rememberTerminal({ optionAsAlt: option === "auto" ? undefined : option });
}

/** What a terminal is drawn with. Absent is the default. */
export function readTerminalFont(): TerminalFont {
  return {
    family: held.terminal?.fontFamily,
    size: held.terminal?.fontSize,
  };
}

const fontFollowers = new Set<() => void>();

/** Runs `changed` whenever the terminal's font or size is chosen. */
export function followTerminalFont(changed: () => void): () => void {
  fontFollowers.add(changed);
  return () => fontFollowers.delete(changed);
}

export function rememberTerminalFont({ family, size }: TerminalFont) {
  const chosen = {
    fontFamily: isTerminalFamily(family) ? family : undefined,
    fontSize:
      isTerminalSize(size) && size !== TERMINAL_SIZE_DEFAULT ? size : undefined,
  };
  const now = readTerminalFont();
  if (now.family === chosen.fontFamily && now.size === chosen.fontSize) return;
  rememberTerminal(chosen);
  fontFollowers.forEach((changed) => changed());
}

/** Changes some of `terminal`. An undefined field is taken out of the file. */
function rememberTerminal(change: DevicePreferences["terminal"]) {
  const terminal = Object.fromEntries(
    Object.entries({ ...held.terminal, ...change }).filter(
      ([, value]) => value !== undefined,
    ),
  );
  held = {
    ...held,
    terminal: Object.keys(terminal).length > 0 ? terminal : undefined,
  };
  flush();
}
