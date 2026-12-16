import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  addProjectLabel,
  chooseAndRelocateProject,
  chooseOpenFolder,
  chooseProjectFolder,
  commandLineStatus,
  createProjectInFolder,
  closeTerminal,
  createTerminal,
  listenForQuitAndStop,
  listTerminals,
  quitAndStopTerminals,
  readTerminalStore,
  showTerminalLog,
  writeTerminalStore,
  createTicket,
  attachSource,
  editTicket,
  folderHoldsProject,
  homeDir,
  listProjects,
  listenForProjectEvents,
  moveProjectAfter,
  openProject,
  rebuildIndex,
  reconcileProject,
  registerProject,
  removeProject,
  reportVisibleUi,
  searchTickets,
  setProjectStarred,
  updateProjectName,
  updateProjectTheme,
  updateStatus,
  checkForUpdate,
  type TerminalSummary,
} from "./api";
import { Board } from "./Board";
import {
  propertyCounts,
  propertyToast,
  startOfDay,
  untilNextDay,
} from "./properties";
import { dropEdge, gapUnder, landingFor, reordered } from "./checklistOrder";
import { automaticName, UNNAMED } from "./terminalNames";
import {
  STOPPED_SHORT,
  terminalState,
  type TerminalState,
} from "./terminalStatus";
import { TerminalHeader } from "./TerminalHeader";
import { TerminalBanner } from "./TerminalBanner";
import {
  type TicketTerminalMenu,
  type TicketTerminalRow,
} from "./ticketTerminalMenu";
import {
  terminalStatusWords,
  ticketTerminalBase,
  ticketTerminalName,
} from "./ticketTerminals";
import {
  canDockTicketPanel,
  cycleTab,
  layerIsOpen,
  measureTerminalColumn,
  tabCycleDirection,
  TERMINAL_COLUMN_FALLBACK_PX,
} from "./tabs";
import type { TerminalViewHandle } from "./TerminalView";
import {
  closeNeedsWarning,
  quitStopLines,
  removalLines,
  tabAfterClose,
  type RunningLine,
} from "./terminalClose";
import {
  CloseTerminalConfirm,
  QuitAndStopConfirm,
} from "./TerminalCloseDialogs";
import { isCloseChord, isQuitAndStopChord } from "./terminalKeys";
import { classes } from "./classes";
import { TERMINALS, loadTerminalPane } from "./features";
import { copyToClipboard } from "./clipboard";
import { CommandPalette } from "./CommandPalette";
import {
  CommandLineOffer,
  UNREAD_COMMAND_LINE,
  commandLineHint,
  shouldOfferCommandLine,
} from "./CommandLineInstall";
import { ConfirmDialog, RemoveProjectConfirm } from "./ConfirmDialog";
import { CreatePanel } from "./CreatePanel";
import type { LabelDefinition } from "./LabelMenu";
import { CreateProjectForm, type ProjectDraft } from "./CreateProjectForm";
import { DEV_CHROME } from "./devChrome";
import {
  readActiveProjectId,
  readAutomaticUpdateCheck,
  readCommandLinePrompted,
  readLastUpdateCheck,
  readProjectWorkspaces,
  rememberActiveProject,
  rememberAppearance,
  rememberCommandLinePrompted,
  rememberProjectWorkspaces,
  rememberUpdateCheck,
  type ProjectWorkspace,
  type ProjectWorkspacePatch,
  type ViewMode,
} from "./devicePreferences";
import { normalizeError } from "./errors";
import {
  fromStoreDocument,
  latestWriter,
  notHeld,
  replaceTerminal,
  type TerminalPlace,
  storedTerminalIds,
  toStoreDocument,
  withStored,
  type ProjectTerminals,
  type TerminalStoreDocument,
} from "./terminalStore";
import {
  failureMessage,
  failurePath,
  failureTitle,
  isUnreachableFailure,
} from "./failure";
import { filterTickets, isFiltering } from "./filtering";
import { GearGlyph, KebabGlyph } from "./SettingsGlyphs";
import { IssueList } from "./IssueList";
import {
  chordDigit,
  isChord,
  PROJECT_CHORD_COUNT,
  singleKeyShortcutAllowed,
} from "./keyContext";
import { MenuButton } from "./Menu";
import { mutate, type Mutation, useMutationStore } from "./mutations";
import type { AttachSource } from "./attaching";
import { ORDERINGS, type OrderingMode } from "./ordering";
import { OwlMark } from "./OwlMark";
import { splitPath, tildeAbbreviate } from "./pathDisplay";
import { sectionMoveOf, type ProjectLanding } from "./projectOrder";
import { keyshortcutsFor, projectInitial } from "./projectDisplay";
import { MISSING_TERMINAL_FOLDER, ProjectColumn } from "./ProjectColumn";
import { ProjectRail } from "./ProjectRail";
import { ProjectSettings } from "./ProjectSettings";
import { QuickCreate } from "./QuickCreate";
import type { FocusRequest } from "./rovingFocus";
import { ProjectMenu, SettingsMenu } from "./SettingsMenu";
import { LANDING_SECTION, type SettingsSection } from "./settingsSections";
import type { TicketMove } from "./ticketMove";
import { useLongClawStore } from "./state";
import { ThemeDot } from "./ThemeSwatch";
import { TicketPanel } from "./TicketPanel";
import {
  isArchived,
  priorityLabel,
  provisionalTicket,
  provisionalTicketKey,
  statusLabel,
  ticketPath,
} from "./tickets";
import { UNREAD_UPDATE_STATUS } from "./UpdatesPane";
import { CHECK_INTERVAL_MS, isCheckDue } from "./updates";
import { StatusBar } from "./StatusBar";
import { useStarCount } from "./starCount";
import type {
  AppError,
  CommandLineStatus,
  CreateTicketRequest,
  HeldConflict,
  IndexedTicket,
  ProjectReference,
  TicketDraft,
  TicketEdit,
  TicketPriority,
  TicketProperty,
  TicketStatus,
  TicketRow,
  UpdateStatus,
  WriteResult,
} from "./types";
import { ViewGlyph } from "./ViewGlyph";
import { WarnGlyph } from "./WarnGlyph";
import { ToastStack, WriteIndicator } from "./WriteFeedback";

/**
 * One ticket's share of a gesture: the row it starts from, how it reads before
 * the write returns, and the two edits — the one being made and the one that
 * takes it back. Most gestures are one of these; a drop that had to give the
 * tickets above it a place is several (`editMutation`, LC-174).
 */
interface EditStep {
  ticket: IndexedTicket;
  optimistic: Partial<IndexedTicket>;
  edit: TicketEdit;
  inverse: TicketEdit;
}

/** Which of a step's two edits is being sent. The other one puts it back. */
type Direction = "make" | "take back";

/**
 * A create that was submitted into one project and would land in another,
 * waiting on the human to say which (LC-188).
 *
 * The request is held whole rather than re-read from the surface: the surface
 * stays mounted behind the dialog and its draft is still editable, and a create
 * must write the words that were on screen when **Create** was pressed.
 */
interface PendingCreate {
  request: Omit<CreateTicketRequest, "projectId">;
  /** Full create's ending, carried across the question (`screen-specs.md:284-285`). */
  openPanel: boolean;
  /**
   * Quick create's, when **Create more** is ticked (LC-201). Carried for the
   * same reason `openPanel` is: a run that crosses a project switch resumes
   * into the same loop after the confirm rather than being closed by it.
   */
  keepOpen: boolean;
  /** Files the draft held, for after the ticket exists (LC-206). */
  heldFiles: AttachSource[];
  /** Where the draft was composed, for the dialog's own words. */
  fromProjectId: string;
}

const THEMES = [
  { id: "indigo", label: "Indigo" },
  { id: "clay", label: "Clay" },
  { id: "slate", label: "Slate" },
  { id: "plum", label: "Plum" },
  { id: "graphite", label: "Graphite" },
];

/**
 * The file every settings write lands in, for the header's disk-state
 * indicator — which says `writing ticket.md…` by default and would otherwise
 * name a ticket for a write that never touched one.
 */
const PROJECT_FILE = "longclaw.yaml";

/** The note `screen-specs.md:338-339` puts under the ordering menu, verbatim. */
/**
 * Every row on every surface carries its ticket key, which is what lets one
 * selector serve the board's cards and the list's rows: the two never render at
 * once, and neither the focus call below nor the visible-UI probe cares which one
 * it found.
 */
const ROW = "[data-ticket-key]";

/**
 * Where focus goes when the row it came from is not there to go back to, which
 * is what archiving does to it. Both surfaces carry exactly one tab stop — the
 * card or row the arrows move from — so that is the sensible landing place, and
 * the create button is the fallback when nothing is left to stand on.
 */
function focusSurface() {
  requestAnimationFrame(() => {
    const row = document.querySelector<HTMLElement>(`${ROW}[tabindex="0"]`);
    const fallback = document.querySelector<HTMLElement>(
      ".content-header .primary",
    );
    (row ?? fallback)?.focus();
  });
}

/**
 * The 150ms crossfade a theme or appearance change wears
 * (`screen-specs.md:378`): the root briefly carries `theme-transition`, under
 * which `styles.css` transitions color-bearing properties only. The timeout
 * outlives the class by a little so the transition finishes before the rule
 * disappears; back-to-back changes just extend the window.
 */
const crossfade = (() => {
  let timer: number | undefined;
  return () => {
    document.documentElement.classList.add("theme-transition");
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      document.documentElement.classList.remove("theme-transition");
    }, 220);
  };
})();

const TerminalPane = loadTerminalPane ? lazy(loadTerminalPane) : null;

/**
 * The name a terminal of `group` would be shown with if nothing were given:
 * the ticket name it was started with, or the automatic one.
 */
function automaticFor(
  group: ProjectTerminals | undefined,
  id: string,
  summary: TerminalSummary | undefined,
): string {
  return group?.ticketNames?.[id] ?? automaticName(summary);
}

/**
 * A row's state (3.8, 3.9, 4.2): what the host last said of its shell, or,
 * for a shell the host no longer holds, stopped, or dead with no code where
 * its project's folder is missing.
 */
function rowState(
  summary: TerminalSummary | undefined,
  dead: boolean,
  gone: boolean,
): TerminalState {
  if (!gone) return terminalState(summary, dead);
  return dead
    ? { kind: "exited", code: null, dead: true }
    : { kind: "stopped" };
}

/** How often the sidebar asks the host what its terminals are running. */
const TERMINAL_NAMES_EVERY_MS = 1000;

/** How long a reattach waits to ask again while the host is reconnecting. */
const REATTACH_RETRY_MS = 1000;

/**
 * How many times a launch asks the host before it gives up and says why. A
 * host that cannot be started, or holds its lock and never answers, is
 * "recoverable" to every request, and would otherwise hold the stored panes
 * on _Reconnecting_ for the whole session.
 */
const REATTACH_ATTEMPTS = 5;

/** Whether a list says what `current` already holds, so a poll that changes
 *  nothing renders nothing. */
function sameSummaries(
  current: ReadonlyMap<string, TerminalSummary>,
  list: readonly TerminalSummary[],
) {
  return (
    current.size === list.length &&
    list.every((summary) => {
      const held = current.get(summary.id);
      return (
        held !== undefined &&
        held.exited === summary.exited &&
        held.title === summary.title &&
        held.cwd === summary.cwd &&
        held.command === summary.command &&
        // The row's status reads these two (3.8).
        held.running === summary.running &&
        held.exitCode === summary.exitCode
      );
    })
  );
}

/**
 * A set of terminal ids as state, with a ref that says what it holds now,
 * ahead of any render: the callbacks that read it answer to the host, after
 * the render that made them.
 */
function useIdSet() {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  // One handle for the component's life, so callbacks need not depend on it.
  const [handle] = useState(() => {
    const now: { current: ReadonlySet<string> } = { current: new Set() };
    return {
      now,
      has: (id: string) => now.current.has(id),
      change(add: readonly string[], remove: readonly string[] = []) {
        if (
          add.every((id) => now.current.has(id)) &&
          remove.every((id) => !now.current.has(id))
        )
          return;
        const next = new Set(now.current);
        for (const id of remove) next.delete(id);
        for (const id of add) next.add(id);
        now.current = next;
        setIds(next);
      },
    };
  });
  return [ids, handle] as const;
}

export function App() {
  const projects = useLongClawStore((state) => state.projects);
  const activeProjectId = useLongClawStore((state) => state.activeProjectId);
  const appearance = useLongClawStore((state) => state.appearance);
  const tickets = useLongClawStore((state) => state.tickets);
  const generation = useLongClawStore((state) => state.generation);
  const lastSequence = useLongClawStore((state) => state.lastSequence);
  const lastEvent = useLongClawStore((state) => state.lastEvent);
  const loading = useLongClawStore((state) => state.loading);
  const reconciling = useLongClawStore((state) => state.reconciling);
  const error = useLongClawStore((state) => state.error);
  const setProjects = useLongClawStore((state) => state.setProjects);
  const reorderProjects = useLongClawStore((state) => state.reorderProjects);
  const upsertProject = useLongClawStore((state) => state.upsertProject);
  const removeProjectReference = useLongClawStore(
    (state) => state.removeProjectReference,
  );
  const markProjectReachable = useLongClawStore(
    (state) => state.markProjectReachable,
  );
  const setActiveProjectId = useLongClawStore(
    (state) => state.setActiveProjectId,
  );
  const setAppearance = useLongClawStore((state) => state.setAppearance);
  const applySnapshot = useLongClawStore((state) => state.applySnapshot);
  const applyEvent = useLongClawStore((state) => state.applyEvent);
  const applyLocalWrite = useLongClawStore((state) => state.applyLocalWrite);
  const addProvisionalTicket = useLongClawStore(
    (state) => state.addProvisionalTicket,
  );
  const removeTicket = useLongClawStore((state) => state.removeTicket);
  const reconcileFailed = useLongClawStore((state) => state.reconcileFailed);
  const externalMarks = useLongClawStore((state) => state.externalMarks);
  const reviewTicket = useLongClawStore((state) => state.reviewTicket);
  const sweepMarks = useLongClawStore((state) => state.sweepMarks);
  const setLoading = useLongClawStore((state) => state.setLoading);
  const setError = useLongClawStore((state) => state.setError);

  const [selectedKey, setSelectedKey] = useState<string>();
  /**
   * Which create surface is up, if either (`screen-specs.md:267-285`). One at a
   * time: quick create's **Open full editor →** is a move between them, carrying
   * what has been typed rather than throwing it away.
   */
  const [createSurface, setCreateSurface] = useState<"quick" | "full">();
  /**
   * What the create surface opens with: what quick create had typed when
   * **Open full editor →** moved between the two, and the status a board
   * column's `+` preseeds. Cleared whenever create closes, either way.
   *
   * `priority` is optional because the two writers know different amounts: the
   * move between surfaces carries a priority somebody chose, while a column's
   * `+` chooses a status and nothing else (LC-186). Absent means "nobody said",
   * and each surface's own default answers it.
   */
  const [carriedDraft, setCarriedDraft] = useState<TicketDraft>();
  /**
   * The project the open create surface was raised in.
   *
   * A create surface outlives a project switch — the sidebar stays live behind
   * it — so the project a draft was composed against is the one that was on
   * screen when it opened, not the one `activeProjectId` holds by the time
   * **Create** is pressed. Reading it at submit is what filed the ticket in a
   * project the human was no longer looking at (LC-188).
   */
  const [createProjectId, setCreateProjectId] = useState<string>();
  /**
   * A create the sidebar moved out from under, held while the human answers
   * where it should land. The draft stays in the surface behind the dialog, so
   * cancelling costs nothing that was typed.
   */
  const [pendingCreate, setPendingCreate] = useState<PendingCreate>();
  /** Bumped when an external change lands for the open ticket. */
  const [panelReload, setPanelReload] = useState(0);
  /** Bumped when the open ticket disappears from disk. */
  const [panelRemoved, setPanelRemoved] = useState(0);
  /** The same two, for the panel docked beside a terminal (LC-291a 3.4). */
  const [dockReload, setDockReload] = useState(0);
  const [dockRemoved, setDockRemoved] = useState(0);
  /** Drives the acknowledgement age text and its decay. */
  const [now, setNow] = useState(() => Date.now());
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  /**
   * The rail's + tile, where the create form's Cancel puts focus back: the
   * form was what focus was on, and with the footer pair gone the + is the
   * control that opened it (LC-291a 1.2).
   */
  const railAddButton = useRef<HTMLButtonElement>(null);
  /**
   * The folder quick create was handed, which is only ever `Open folder`
   * falling through to it after the picker answered with a plain one (LC-170).
   * Its own button leaves this unset: that flow is form first, folder second,
   * and picks the folder at submit.
   */
  const [quickCreateFolder, setQuickCreateFolder] = useState<string>();
  /** Per-project workspace choices. Device-local, and never project data. */
  const [projectWorkspaces, setProjectWorkspaces] = useState<
    Record<string, ProjectWorkspace>
  >(readProjectWorkspaces);
  /**
   * Which settings section is open, and whether settings is open at all — one
   * piece of state, because they are one question (LC-208). A menu row names a
   * section, so opening the panel and choosing its pane is a single act.
   */
  const [settingsSection, setSettingsSection] = useState<SettingsSection>();
  const settingsOpen = settingsSection !== undefined;
  /** The gear's dropdown, which stands between the gear and the panel now. */
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  /**
   * The side-panel row whose `⋮` is open, and the button it hangs off.
   *
   * The **id**, not the project: this menu writes to the project it is open on
   * and stays up while the write lands, so a captured `ProjectReference` would
   * be a snapshot of the project as it was before its own edits. The theme
   * check would sit on the preset you just replaced, the star row would go on
   * offering `Unstar project` after unstarring — and, worse than either,
   * `toggleStar` reads `starred` off what it is handed, so a second press
   * would re-send the same value instead of putting it back.
   */
  const [projectMenu, setProjectMenu] = useState<{
    projectId: string;
    anchor: HTMLElement;
  }>();
  /** A removal raised from the `⋮` menu, waiting on the confirm that names it. */
  const [removingProject, setRemovingProject] = useState<ProjectReference>();
  /* Settings' own **Remove from app** waits on its answer inside the panel
     that offers it (`ProjectSettings.tsx`); the unreachable screen and the `⋮`
     menu keep their own. All three raise the same `RemoveProjectConfirm`. */
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteTicketKey, setPaletteTicketKey] = useState<string>();
  const [paletteSearchResults, setPaletteSearchResults] =
    useState<TicketRow[]>();
  /** The current user's home directory, for tilde-abbreviating paths. */
  const [homePath, setHomePath] = useState<string | null>(null);
  /**
   * Whether `longclaw` is on `PATH`, read once at launch (LC-233).
   *
   * `undefined` until the answer arrives, which is what keeps the first-launch
   * offer from flashing up before the app knows whether it is already
   * installed — the same distinction `registryRead` draws for the welcome
   * screen. It is re-read from what an install answers with rather than
   * re-asked, since that answer is the fresher one.
   */
  const [commandLine, setCommandLine] = useState<CommandLineStatus>();
  /** Whether the one-time offer is on screen. */
  const [offeringCommandLine, setOfferingCommandLine] = useState(false);
  /**
   * Whether a newer LongClaw is waiting (LC-256a).
   *
   * `undefined` until an answer arrives, and it stays `undefined` forever on a
   * host with no updater — a browser tab, the perf harness, a `vitest` render —
   * which is what keeps the sidebar footer's version line off a surface that
   * has no version to name.
   */
  const [update, setUpdate] = useState<UpdateStatus>();
  /**
   * Whether the project registry has been read yet. The difference between "no
   * projects" and "not asked yet", which is what keeps first launch's
   * full-window welcome (D-10) from flashing over every ordinary launch.
   */
  const [registryRead, setRegistryRead] = useState(false);
  const paletteReturnFocus = useRef<HTMLElement | undefined>(undefined);
  const filterField = useRef<HTMLInputElement>(null);
  /** The gear the settings dialog opens from, and the focus it owes on close. */
  const settingsButton = useRef<HTMLButtonElement>(null);
  /**
   * The control that opened the settings panel, where that was not the gear.
   *
   * Rule 3 of `keyboard-focus-map.md` is that closing a layer returns focus to
   * the element that opened it, and the focus-return table names *the opener*
   * rather than the gear specifically. The footer's `Update` link is the second
   * opener this panel has (LC-256a), so the gear became a default rather than
   * the answer. Cleared on close, so a later gear press is not handed the last
   * link a reader used.
   */
  const settingsOpener = useRef<HTMLElement | null>(null);
  // A fact about LongClaw rather than about any project, so it is read once
  // here and handed to both shells (LC-257s).
  const stars = useStarCount();

  const project = projects.find((item) => item.id === activeProjectId);
  /** The project whose `⋮` menu is open, as the store holds it *now*. */
  const menuProject = projects.find(
    (item) => item.id === projectMenu?.projectId,
  );
  /**
   * A project whose folder the last read could not reach.
   *
   * Nothing is creatable here (`states.md:80-98`): quick create used to open over
   * the unreachable screen offering `LC-1` as the next key, because the key is
   * guessed from rows on screen and there are none — a collision waiting to
   * happen the moment the folder came back (LC-140).
   */
  const unreachable = project !== undefined && !project.reachable;
  /**
   * Whether the active project's rows are actually in hand.
   *
   * `setActiveProjectId` puts `generation` back to 0 and only a snapshot puts a
   * number on it, so this is the difference between *this project has no
   * tickets* and *this project has not answered yet*. Creating against the
   * second one is the LC-140 collision from the other direction: the next key is
   * guessed off the rows on screen, and against an empty board the guess is
   * `KEY-1` — a key that already belongs to a ticket the app has simply not read
   * yet. A switch made mid-draft is how a human reaches that window (LC-188).
   */
  const boardLoaded = project !== undefined && generation > 0;
  /**
   * A project's name by id. Only one surface needs it — the dialog that names
   * the project a held draft came *from*, which by definition is not the open
   * one, so `project` cannot answer for it.
   */
  const projectName = (projectId: string) =>
    projects.find((candidate) => candidate.id === projectId)?.name ??
    "another project";
  const workspace = activeProjectId
    ? projectWorkspaces[activeProjectId]
    : undefined;
  const view = workspace?.view ?? "board";
  const filterQuery = workspace?.filterQuery ?? "";
  const updateWorkspace = useCallback(
    (patch: ProjectWorkspacePatch) => {
      if (!activeProjectId) return;
      setProjectWorkspaces((current) => ({
        ...current,
        [activeProjectId]: { ...current[activeProjectId], ...patch },
      }));
    },
    [activeProjectId],
  );
  const setView = useCallback(
    (next: ViewMode) => updateWorkspace({ view: next }),
    [updateWorkspace],
  );
  const setFilterQuery = useCallback(
    (next: string) => updateWorkspace({ filterQuery: next }),
    [updateWorkspace],
  );
  /** Priority until this project has been switched (ADR 0003's default). */
  const ordering: OrderingMode = workspace?.ordering ?? "priority";
  /** The row the panel is open on, read from the store both surfaces read. */
  const openRow = tickets.find((ticket) => ticket.key === selectedKey);
  const paletteTicket = tickets.find(
    (ticket) => ticket.key === paletteTicketKey,
  );
  const commandTarget =
    paletteTicket?.state === "indexed"
      ? paletteTicket
      : openRow?.state === "indexed"
        ? openRow
        : undefined;

  /**
   * The rows the surface draws. Narrowed once, here, so the board and the list
   * cannot disagree about what a query means — and before grouping rather than
   * inside it, because a filter says nothing about status (`filtering.ts`).
   */
  const visibleTickets = useMemo(
    () => filterTickets(tickets, filterQuery),
    [tickets, filterQuery],
  );
  const filtering = isFiltering(filterQuery);
  /**
   * Whether the query left the surface in front of you with nothing to draw.
   *
   * The board never draws an archived ticket (ADR 0004), so a query that matches
   * only archived ones is still "no matches" there while the list has a row for
   * it. Unreadable files are not an answer to a query either — they are exempt
   * from the filter, not matched by it.
   */
  const noMatches =
    filtering &&
    !visibleTickets.some(
      (row) => row.state === "indexed" && (view === "list" || !isArchived(row)),
    );
  const unreadableShown = noMatches
    ? visibleTickets.filter((row) => row.state === "degraded").length
    : 0;
  /**
   * Whether the panel is the thing on screen. One expression, because two — the
   * panel's own condition and the workspace class that centres it — would be
   * two places to keep in agreement about the same state. A project with no
   * tickets at all is the empty-project state whatever is in the field, and
   * that state stands inside the surface rather than instead of it.
   */
  const showNoMatches = noMatches && tickets.length > 0;
  /**
   * The empty-project state (`states.md:28-35`): a reachable project with no
   * ticket directories at all. It is not a filter state — the guide stands
   * whatever is in the field — and it is not a state that replaces the
   * workspace: the surface stays whole and hosts the guide (D-20/LC-86).
   */
  const emptyProject = tickets.length === 0;

  /**
   * The key the next create will probably claim, shown by both create surfaces
   * as the provisional ID. A guess off the rows on screen: Rust allocates the
   * real one from the project's own directory names.
   *
   * Undefined until the board has answered, because the guess off no rows is
   * `KEY-1` and that is a key the project has usually already spent. The
   * surfaces say `opening…` and refuse to create rather than showing it — a
   * create surface outlives a project switch, so this is a state a human
   * reaches by clicking a project while a draft is up (LC-140, LC-188).
   */
  const nextKey =
    project && boardLoaded
      ? provisionalTicketKey(project.key, tickets)
      : undefined;

  /**
   * Leaving create without creating. Focus goes back to the surface behind it —
   * its roving row, or the New ticket button that opened this — because rule 3
   * of the focus map is that closing a layer never drops focus on the floor.
   */
  function closeCreateSurface() {
    setCreateSurface(undefined);
    setCarriedDraft(undefined);
    focusSurface();
  }

  /**
   * Focus a card or row by key, through whichever surface is up.
   *
   * It used to be a `document.querySelector(…).focus()`, and both surfaces
   * render only the rows their scroll position touches — so a create that landed
   * past the window, or a panel closing over a row scrolled out of sight, focused
   * nothing and left `<body>` holding it. The surfaces answer this by moving
   * their tab stop first, which mounts the row, and taking focus after. Found by
   * the Step 17 accessibility audit; `keyboard-focus-map.md:16-18,135,253`.
   */
  const [cardFocus, setCardFocus] = useState<FocusRequest>();
  const focusCard = useCallback((key: string) => {
    setCardFocus((previous) => ({ key, nonce: (previous?.nonce ?? 0) + 1 }));
  }, []);

  const clearFilter = useCallback(() => {
    setFilterQuery("");
    // Rule 3 of the focus map: closing a layer never drops focus on the floor.
    filterField.current?.focus();
  }, [setFilterQuery]);
  /**
   * The guide card's action, on both surfaces. Plain quick create rather than
   * the column's preseeded one: quick create opens on Todo already, and the
   * guide is only ever standing in a project with nothing to preseed against.
   */
  const createFirstTicket = useCallback(() => setCreateSurface("quick"), []);
  /**
   * The guide, handed to whichever surface is drawn. Undefined is how a surface
   * is told it has no guide to host, so the board branch and the list branch
   * cannot come to disagree about which state they are in.
   */
  const guide = emptyProject ? createFirstTicket : undefined;
  // Host ids outlive the app with their shells, so they are kept in the
  // `TerminalStore` (4.1), never in device preferences.
  const [terminals, setTerminalsState] = useState<
    Record<string, ProjectTerminals>
  >({});
  /**
   * The terminals as last changed, ahead of any render (3.9): every change
   * goes through `setTerminals`, which writes this before React has drawn
   * it, so a removal that answers in between still finds a restart's new
   * shell and not the one it replaced.
   */
  const terminalsNow = useRef(terminals);
  const setTerminals = useCallback(
    (
      update: (
        current: Record<string, ProjectTerminals>,
      ) => Record<string, ProjectTerminals>,
    ) => {
      const next = update(terminalsNow.current);
      if (next === terminalsNow.current) return;
      terminalsNow.current = next;
      setTerminalsState(next);
    },
    [],
  );
  /**
   * Reopening where it was left (LC-291a 4.1; ticket § Surviving restarts):
   * the store says which terminals each project had, in what order, named
   * what, and the tab it was on; the host, which kept the shells running,
   * says which of them it still holds. The rows are drawn from the store at
   * once, and until the host answers each pane says it is reconnecting
   * rather than attaching to a shell that may be gone; a terminal started
   * meanwhile is not one of them and attaches at once. A host that has not
   * answered after a few tries is given up on: the error is shown and the
   * panes attach, each saying what it meets, and nothing is forgotten,
   * because "can't tell" is never "gone". Nothing is written back until the
   * store has been read, so a launch never overwrites it with nothing.
   */
  const [storeLoaded, setStoreLoaded] = useState(false);
  const [reattaching, setReattaching] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const reattachingNow = useRef(reattaching);
  reattachingNow.current = reattaching;
  /** `markGone`, below, for the sidebar's poll, which is set up before it. */
  const markGoneNow = useRef<
    (knew: readonly string[], held: ReadonlySet<string>) => void
  >(() => {});
  /**
   * What the host lost while the app was closed (LC-291a 4.2), waiting for
   * the projects to be known: a shell in a project whose folder is there
   * comes back fresh in its place, and one whose folder is missing is dead.
   * Each stays reconnecting until it is settled.
   */
  const [relaunch, setRelaunch] = useState<readonly TerminalPlace[]>([]);
  /** Terminals whose pane's stream the host closed first (4.2), being asked
   *  about: the host crashed, or handed over. */
  const [lostIds, lost] = useIdSet();
  /** Terminals whose shell went with a crashed host (4.2): each keeps its
   *  screen, under a banner offering a new shell and the host's log. */
  const [stoppedIds, stopped] = useIdSet();
  /** Terminals the host does not hold (4.2), set once for each: every
   *  stopped one, dead ones found at launch, and ones that could not be
   *  started again. Their panes attach nothing, and they close without the
   *  host. */
  const [hostlessIds, hostless] = useIdSet();
  /** New shells in the place of ones that stopped while the app was closed
   *  (4.2), until the note saying so is dismissed. */
  const [renewedIds, renewed] = useIdSet();
  /** Lost shells whose new shell could not be started (4.2): stopped, but
   *  not by a crash, so the host's log has nothing to say of them. */
  const [unstartedIds, unstarted] = useIdSet();
  /** How often each terminal's pane has attached again after a handover
   *  (4.2): its key, so the pane mounts afresh and takes the snapshot. */
  const [reattached, setReattached] = useState<Record<string, number>>({});
  /** Whether the host still holds `id`'s shell, as far as the app knows. */
  const hostHolds = useCallback((id: string) => !hostless.has(id), [hostless]);
  /** Forgets what the app said of `id`'s shell, once it is closed or
   *  replaced (4.2). */
  const forgetShell = useCallback(
    (id: string) => {
      for (const set of [stopped, hostless, renewed, lost, unstarted])
        set.change([], [id]);
    },
    [stopped, hostless, renewed, lost, unstarted],
  );
  useEffect(() => {
    if (!TERMINALS) return;
    let live = true;
    let retry: number | undefined;
    const reattach = (stored: readonly string[], attempt = 1) => {
      void listTerminals().then(
        (list) => {
          if (!live) return;
          const held = new Set(list.map((summary) => summary.id));
          // Only what was stored can have been lost: a terminal started
          // since may have answered after the host made this list.
          const gone = notHeld(terminalsNow.current, held).filter(({ id }) =>
            stored.includes(id),
          );
          // What the host lost stays reconnecting until it is settled (4.2).
          setReattaching(new Set(gone.map(({ id }) => id)));
          setRelaunch(gone);
        },
        (error) => {
          if (!live) return;
          const failure = normalizeError(error);
          // "Can't tell" is never "gone": a host that does not answer yet is
          // asked again, and nothing is forgotten meanwhile.
          if (failure.recoverable && attempt < REATTACH_ATTEMPTS) {
            retry = window.setTimeout(
              () => reattach(stored, attempt + 1),
              REATTACH_RETRY_MS,
            );
            return;
          }
          setReattaching(new Set());
          setError(failure);
        },
      );
    };
    void readTerminalStore().then(
      (document) => {
        if (!live) return;
        const stored = fromStoreDocument(document);
        setTerminals((current) => withStored(stored, current));
        setStoreLoaded(true);
        const ids = storedTerminalIds(stored);
        if (ids.length === 0) return;
        setReattaching(new Set(ids));
        reattach(ids);
      },
      () => {
        // Nothing to put back; what this session opens is still kept.
        if (live) setStoreLoaded(true);
      },
    );
    return () => {
      live = false;
      window.clearTimeout(retry);
    };
    // Once, at launch.
  }, []);
  /**
   * Said once a session, as a toast rather than the error line, which the
   * next terminal started clears: the layout still works, it just will not
   * be there after a restart, and every later change would say it again.
   */
  const storeFailureShown = useRef(false);
  const writeStore = useMemo(
    () =>
      latestWriter(
        (document: TerminalStoreDocument) => writeTerminalStore(document),
        (error) => {
          if (storeFailureShown.current) return;
          storeFailureShown.current = true;
          useMutationStore
            .getState()
            .raise({ message: normalizeError(error).message, tone: "danger" });
        },
      ),
    [],
  );
  useEffect(() => {
    if (!TERMINALS || !storeLoaded) return;
    writeStore(toStoreDocument(terminals));
  }, [terminals, storeLoaded, writeStore]);
  const tabs = project ? terminals[project.id] : undefined;
  const selectedTerminal = TERMINALS ? tabs?.selected : undefined;
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [columnPx, setColumnPx] = useState(TERMINAL_COLUMN_FALLBACK_PX);
  useEffect(() => {
    if (!TERMINALS) return;
    const measure = () => {
      setViewportWidth(window.innerWidth);
      const next = measureTerminalColumn();
      setColumnPx((current) => (current === next ? current : next));
    };
    measure();
    void document.fonts?.ready?.then(measure);
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const canDock = TERMINALS && canDockTicketPanel(viewportWidth, columnPx);
  const selectTab = useCallback(
    (id?: string) => {
      if (!activeProjectId) return;
      setTerminals((current) => {
        const group = current[activeProjectId];
        if (!group || group.selected === id) return current;
        return { ...current, [activeProjectId]: { ...group, selected: id } };
      });
    },
    [activeProjectId],
  );
  /** What the host says each terminal is running, by id: their names. */
  const [summaries, setSummaries] = useState<
    ReadonlyMap<string, TerminalSummary>
  >(() => new Map());
  const anyTerminals = Object.values(terminals).some(
    (group) => group.ids.length > 0,
  );
  useEffect(() => {
    if (!TERMINALS || !anyTerminals) return;
    let live = true;
    const ask = () => {
      // What the sidebar held when it asked: a terminal started since may
      // not be in the answer, and is not taken for gone.
      const knew = storedTerminalIds(terminalsNow.current);
      void listTerminals().then(
        (list) => {
          if (!live) return;
          markGoneNow.current(knew, new Set(list.map((summary) => summary.id)));
          setSummaries((current) =>
            sameSummaries(current, list)
              ? current
              : new Map(list.map((summary) => [summary.id, summary])),
          );
        },
        // A name that does not follow for a second is no news; the host's
        // own trouble is said by the pane that meets it.
        () => {},
      );
    };
    ask();
    const timer = window.setInterval(ask, TERMINAL_NAMES_EVERY_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [anyTerminals]);
  /**
   * An ended shell seen while its project's folder cannot be found is dead
   * for good (3.9): it is written down here, so finding the folder again
   * does not bring Return back. Rows read the same rule from the project's
   * state at once, so there is no frame in which a dead shell offers one.
   */
  useEffect(() => {
    if (!TERMINALS) return;
    setTerminals((current) => {
      let next = current;
      for (const [projectId, group] of Object.entries(current)) {
        const owner = projects.find((one) => one.id === projectId);
        if (!owner || owner.reachable) continue;
        const ended = group.ids.filter(
          (id) => summaries.get(id)?.exited && !group.dead?.includes(id),
        );
        if (ended.length === 0) continue;
        next = {
          ...next,
          [projectId]: { ...group, dead: [...(group.dead ?? []), ...ended] },
        };
      }
      return next;
    });
  }, [projects, summaries]);
  const terminalRows = useMemo(
    () =>
      (tabs?.ids ?? []).map((id) => {
        const automatic = automaticFor(tabs, id, summaries.get(id));
        const ticket = tabs?.tickets?.[id];
        const row = ticket
          ? tickets.find((one) => one.key === ticket)
          : undefined;
        return {
          id,
          automatic,
          name: tabs?.names?.[id] ?? automatic,
          state: rowState(
            summaries.get(id),
            unreachable || Boolean(tabs?.dead?.includes(id)),
            stoppedIds.has(id) || hostlessIds.has(id),
          ),
          ticket,
          base:
            ticket && row?.state === "indexed"
              ? ticketTerminalBase(ticket, row.title)
              : undefined,
        };
      }),
    [tabs, summaries, tickets, unreachable, stoppedIds, hostlessIds],
  );
  const selectedRow = terminalRows.find((row) => row.id === selectedTerminal);
  const renameTerminal = useCallback(
    (id: string, name: string | undefined) => {
      if (!activeProjectId) return;
      setTerminals((current) => {
        const group = current[activeProjectId];
        if (!group) return current;
        const names = { ...group.names };
        if (name === undefined) delete names[id];
        else names[id] = name;
        return { ...current, [activeProjectId]: { ...group, names } };
      });
    },
    [activeProjectId],
  );
  const moveTerminal = useCallback(
    (id: string, landing: number) => {
      if (!activeProjectId) return;
      setTerminals((current) => {
        const group = current[activeProjectId];
        const from = group?.ids.indexOf(id) ?? -1;
        if (!group || from < 0) return current;
        return {
          ...current,
          [activeProjectId]: {
            ...group,
            ids: reordered(group.ids, from, landing),
          },
        };
      });
    },
    [activeProjectId],
  );
  /** The open terminal's pane, for the palette's _Clear Terminal_. */
  const terminalPane = useRef<TerminalViewHandle>(null);
  /** The host's latest word on each terminal, for a name chosen at resolve. */
  const summariesNow = useRef(summaries);
  useEffect(() => {
    summariesNow.current = summaries;
  }, [summaries]);
  /**
   * Starts a shell in the project root and opens it. From a ticket (3.7) it
   * carries the key, is named for the ticket, and `then` docks the panel.
   */
  const startTerminal = useCallback(
    (from?: { key: string; title: string }, then?: () => void) => {
      if (!TERMINALS || !project) return;
      if (!project.reachable) {
        useMutationStore
          .getState()
          .raise({ message: MISSING_TERMINAL_FOLDER, tone: "danger" });
        return;
      }
      const projectId = project.id;
      // Start at xterm's default size. Its first fit resizes the PTY.
      const size = { cols: 80, rows: 24 };
      void (
        from
          ? createTerminal(projectId, size, from.key)
          : createTerminal(projectId, size)
      ).then(
        ({ id }) => {
          // Removed while its shell was starting (3.9): no row would show it,
          // and removing a project stops its shells.
          if (
            !useLongClawStore
              .getState()
              .projects.some((one) => one.id === projectId)
          ) {
            void closeTerminal(id).catch(() => {});
            return;
          }
          setTerminals((current) => {
            const group = current[projectId];
            // Named here, from the names the group holds now, rather than at
            // the click: two starts in flight for one ticket would otherwise
            // both read the list before either joined it, and share a name.
            const name =
              from &&
              ticketTerminalName(
                from.key,
                from.title,
                // A renamed ticket terminal still holds its ticket name, which
                // an emptied rename gives back, so both names count as taken.
                (group?.ids ?? []).flatMap((one) => [
                  ...(group?.names?.[one] ? [group.names[one]] : []),
                  automaticFor(group, one, summariesNow.current.get(one)),
                ]),
              );
            return {
              ...current,
              [projectId]: {
                ...group,
                ids: [...(group?.ids ?? []), id],
                selected: id,
                ...(from &&
                  name && {
                    tickets: { ...group?.tickets, [id]: from.key },
                    ticketNames: { ...group?.ticketNames, [id]: name },
                  }),
              },
            };
          });
          if (useLongClawStore.getState().activeProjectId === projectId) {
            setError(undefined);
            then?.();
          }
        },
        (error) => {
          if (useLongClawStore.getState().activeProjectId === projectId)
            setError(normalizeError(error));
        },
      );
    },
    [project, setError],
  );
  const newTerminal = useCallback(() => startTerminal(), [startTerminal]);
  /**
   * The terminals a close is under way for, from the press to the host's
   * answer or a Cancel: a second ⌘W, or the header's Close, in that window
   * would close it twice, and the host refuses the second as unknown. A
   * restart is not started for one either (3.8).
   */
  const closingIds = useRef(new Set<string>());
  /** The terminals a close removed while a restart for them was starting,
   *  so the restart knows its new shell has no row to go to (3.8). Each
   *  leaves the set once its restart has settled. */
  const closedIds = useRef(new Set<string>());
  /**
   * Return in an ended shell, or its row's _Restart Shell_ (LC-291a 3.8): a
   * new shell in the project root takes the ended one's place, with its
   * position, the name given it and the ticket it was started for, and the
   * ended one is let go of. The tab stays where it was, on the new shell if
   * it was on the old one. Held from the press to the host's answer, so a
   * second Return in that window does not start a second shell.
   *
   * Answers the new shell's id once it has taken the row, or nothing when the
   * restart was refused, failed, or found its row closed meanwhile; then the
   * new shell, which no row would show, is closed too.
   */
  const restartingIds = useRef(new Set<string>());
  /**
   * A new shell in `id`'s place in `projectId` (3.8, 4.2): the restart below,
   * and a shell the host lost while the app was closed coming back. Answers
   * the new shell's id, or nothing, as the restart does.
   */
  const replaceShell = useCallback(
    async (projectId: string, id: string): Promise<string | undefined> => {
      if (
        !TERMINALS ||
        restartingIds.current.has(id) ||
        closingIds.current.has(id)
      )
        return undefined;
      // As last changed, not as the render that handed out this callback
      // saw them: a Return can land after the terminal has closed.
      const group = terminalsNow.current[projectId];
      if (!group?.ids.includes(id) || group.dead?.includes(id))
        return undefined;
      // Read now rather than from the render that made this callback: a
      // Return pressed as the folder goes must not start a shell (3.9).
      const reachable = useLongClawStore
        .getState()
        .projects.find((one) => one.id === projectId)?.reachable;
      if (!reachable) {
        useMutationStore
          .getState()
          .raise({ message: MISSING_TERMINAL_FOLDER, tone: "danger" });
        return undefined;
      }
      restartingIds.current.add(id);
      const ticket = group.tickets?.[id];
      const size = { cols: 80, rows: 24 };
      try {
        const { id: fresh } = await (ticket
          ? createTerminal(projectId, size, ticket)
          : createTerminal(projectId, size));
        if (closingIds.current.has(id) || closedIds.current.has(id)) {
          // Closed while the new shell was starting: nothing shows it.
          void closeTerminal(fresh).catch(() => {});
          return undefined;
        }
        setTerminals((current) => {
          const owner = current[projectId];
          if (!owner?.ids.includes(id)) return current;
          return {
            ...current,
            [projectId]: replaceTerminal(owner, id, fresh),
          };
        });
        // `setTerminals` applies at once, so the ref says whether the new
        // shell took the row. If the row went meanwhile, nothing shows it,
        // and the ended one was closed with its row.
        if (!terminalsNow.current[projectId]?.ids.includes(fresh)) {
          void closeTerminal(fresh).catch(() => {});
          return undefined;
        }
        // The ended shell is only a screen now; the host forgets it. One the
        // host no longer holds (4.2) has nothing to forget.
        const held = hostHolds(id);
        forgetShell(id);
        if (held) void closeTerminal(id).catch(() => {});
        return fresh;
      } catch (error) {
        if (useLongClawStore.getState().activeProjectId === projectId)
          setError(normalizeError(error));
        return undefined;
      } finally {
        restartingIds.current.delete(id);
        closedIds.current.delete(id);
      }
    },
    [setTerminals, setError, hostHolds, forgetShell],
  );
  const restartTerminal = useCallback(
    (id: string): Promise<string | undefined> =>
      project ? replaceShell(project.id, id) : Promise.resolve(undefined),
    [project, replaceShell],
  );
  /**
   * Return in a pane (3.8, 4.2): restarts an ended or stopped shell, and
   * nothing while the host is still being asked whether it holds the shell,
   * which a handover may yet answer yes to.
   */
  const restartLive = useCallback(
    (id: string) => {
      if (lost.has(id)) return;
      void restartTerminal(id);
    },
    [lost, restartTerminal],
  );
  /**
   * What the host lost while the app was closed (4.2; ticket § Surviving
   * restarts), settled once its project is known: a fresh shell in its
   * place, with its name, ticket and tab, and a note saying so; or, where
   * the project's folder is missing or the shell was already dead, a dead
   * shell (3.9; review of scene I), which only closes. A shell that cannot
   * be started again says why, and its row offers Restart Shell.
   */
  const relaunching = useRef(new Set<string>());
  useEffect(() => {
    if (!TERMINALS || relaunch.length === 0) return;
    const waiting: TerminalPlace[] = [];
    const settled = (id: string) =>
      setReattaching((current) => {
        if (!current.has(id)) return current;
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    for (const entry of relaunch) {
      const { projectId, id } = entry;
      if (relaunching.current.has(id)) continue;
      const owner = projects.find((one) => one.id === projectId);
      if (!owner) {
        waiting.push(entry);
        continue;
      }
      const group = terminalsNow.current[projectId];
      if (!group?.ids.includes(id)) {
        settled(id);
        continue;
      }
      if (group.dead?.includes(id) || !owner.reachable) {
        setTerminals((current) => {
          const held = current[projectId];
          if (!held || held.dead?.includes(id)) return current;
          return {
            ...current,
            [projectId]: { ...held, dead: [...(held.dead ?? []), id] },
          };
        });
        hostless.change([id]);
        settled(id);
        continue;
      }
      relaunching.current.add(id);
      // The host does not hold it, so nothing asks the host to close it.
      hostless.change([id]);
      void replaceShell(projectId, id).then((fresh) => {
        relaunching.current.delete(id);
        if (fresh) renewed.change([fresh]);
        else if (terminalsNow.current[projectId]?.ids.includes(id)) {
          stopped.change([id]);
          unstarted.change([id]);
        }
        settled(id);
      });
    }
    setRelaunch((current) =>
      current.length === waiting.length ? current : waiting,
    );
  }, [relaunch, projects, replaceShell, setTerminals]);
  /**
   * The host closed a pane's stream before its shell's exit (4.2): it
   * crashed, or handed its terminals to a newer host. Only a list made after
   * can say which, so the pane keeps its screen and says it is reconnecting
   * until one answers: a terminal the host still holds attaches again, and
   * one it does not stopped with the host. "Can't tell" is never "gone": a
   * host that does not answer is asked again each second, and after a few
   * tries the reason is shown while it is still asked.
   */
  const askingLost = useRef(false);
  const mounted = useRef(true);
  const askAgain = useRef<number | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(askAgain.current);
    };
  }, []);
  /**
   * The terminals the sidebar held when a list was asked for (`knew`) that
   * the host's answer does not hold (4.2): their shells went with a crashed
   * host. Each is stopped, and dead where its project's folder is missing
   * (3.9), and host-less, so no pane ever attaches to it. What is already
   * settled, still reconnecting at launch, starting again or closing is
   * left alone.
   */
  const markGone = useCallback(
    (knew: readonly string[], held: ReadonlySet<string>) => {
      const listed = new Set(storedTerminalIds(terminalsNow.current));
      const gone = knew.filter(
        (id) =>
          listed.has(id) &&
          !held.has(id) &&
          !stopped.has(id) &&
          !hostless.has(id) &&
          !reattachingNow.current.has(id) &&
          !restartingIds.current.has(id) &&
          !closingIds.current.has(id),
      );
      if (gone.length === 0) return;
      // Host-less is one fact for every one of them, mounted or not: a pane
      // that saw the host go keeps its screen while it stays mounted, and
      // any pane mounted for it later attaches nothing (`TerminalPane`).
      stopped.change(gone);
      hostless.change(gone);
      // A shell that went while its project's folder is missing is dead,
      // and stays dead once the folder is found (3.9).
      setTerminals((current) => {
        let next = current;
        for (const [projectId, group] of Object.entries(current)) {
          const owner = useLongClawStore
            .getState()
            .projects.find((one) => one.id === projectId);
          if (owner?.reachable !== false) continue;
          const dead = gone.filter(
            (id) => group.ids.includes(id) && !group.dead?.includes(id),
          );
          if (dead.length === 0) continue;
          next = {
            ...next,
            [projectId]: { ...group, dead: [...(group.dead ?? []), ...dead] },
          };
        }
        return next;
      });
    },
    [stopped, hostless, setTerminals],
  );
  markGoneNow.current = markGone;
  const askLost = useCallback(() => {
    if (askingLost.current) return;
    askingLost.current = true;
    let attempt = 0;
    const ask = () => {
      if (!mounted.current) return;
      attempt += 1;
      // Only what was lost before the list was asked for: a pane lost after
      // may have been listed by the host that went.
      const asked = [...lost.now.current];
      const knew = storedTerminalIds(terminalsNow.current);
      void listTerminals().then(
        (list) => {
          askingLost.current = false;
          if (!mounted.current) return;
          const held = new Set(list.map((summary) => summary.id));
          // A terminal closed while the list was asked for has no row to
          // say anything on.
          const listed = new Set(storedTerminalIds(terminalsNow.current));
          const back = asked.filter((id) => held.has(id) && listed.has(id));
          lost.change([], asked);
          // Every terminal the host went without, not only the panes that
          // saw it go: another project's have no pane mounted.
          markGone(knew, held);
          if (back.length > 0)
            setReattached((current) => {
              const next = { ...current };
              for (const id of back) next[id] = (next[id] ?? 0) + 1;
              return next;
            });
          if (lost.now.current.size > 0) askLost();
        },
        (error) => {
          if (!mounted.current) return;
          const failure = normalizeError(error);
          if (attempt === REATTACH_ATTEMPTS || !failure.recoverable)
            setError(failure);
          if (!failure.recoverable) {
            // Not a host that is coming back: each pane attaches again and
            // says what it meets, as a launch that gives up does (4.1).
            askingLost.current = false;
            const asked = [...lost.now.current];
            lost.change([], asked);
            setReattached((current) => {
              const next = { ...current };
              for (const id of asked) next[id] = (next[id] ?? 0) + 1;
              return next;
            });
            return;
          }
          askAgain.current = window.setTimeout(ask, REATTACH_RETRY_MS);
        },
      );
    };
    ask();
  }, [markGone, setError]);
  const paneLost = useCallback(
    (id: string) => {
      // A host-less pane is told its stream is over as it mounts: there is
      // nothing to ask the host.
      if (hostless.has(id)) return;
      lost.change([id]);
      askLost();
    },
    [askLost, hostless],
  );
  const showLog = useCallback(() => {
    void showTerminalLog().catch((error) => setError(normalizeError(error)));
  }, [setError]);
  /**
   * What _Remove from app_ says it will close (3.9): the project's live
   * terminals, by the names the sidebar shows. Nothing with the flag off,
   * which keeps the dialog's release body.
   */
  const removalTerminals = useCallback(
    (projectId: string) => {
      if (!TERMINALS) return undefined;
      const group = terminals[projectId];
      return removalLines(
        group?.ids ?? [],
        summaries,
        (id) =>
          group?.names?.[id] ?? automaticFor(group, id, summaries.get(id)),
      );
    },
    [terminals, summaries],
  );
  /**
   * Removing a project stops its shells and forgets its terminals (3.9; ticket
   * § Projects that move or go away). Run once the removal has landed, so a
   * removal that fails stops nothing. A close already under way is left to
   * finish; a restart still starting closes its new shell when it lands, as
   * it does after any close. Nothing of a project's terminals outlives it:
   * the `TerminalStore` (4.1) forgets them with the write this change makes,
   * and the host's resume records (6.1) will be dropped here too.
   */
  const stopProjectTerminals = useCallback(
    (projectId: string) => {
      // As last changed, not as this render saw them: the removal is
      // awaited, and a restart or start that lands meanwhile changes the ids.
      const group = terminalsNow.current[projectId];
      if (!group) return;
      setTerminals((current) => {
        if (!(projectId in current)) return current;
        const rest = { ...current };
        delete rest[projectId];
        return rest;
      });
      for (const id of group.ids) {
        if (closingIds.current.has(id)) continue;
        if (restartingIds.current.has(id)) closedIds.current.add(id);
        if (!hostHolds(id)) continue;
        void closeTerminal(id).catch((error) =>
          setError(normalizeError(error)),
        );
      }
    },
    [setError, hostHolds],
  );
  /**
   * ⌘W's close (LC-291a 3.6). A terminal running anything asks first; the
   * host is asked at the press, so a job started a moment ago counts. What
   * is closed leaves its project's list and its name, and the tab moves to
   * the terminal that took its place, or to Board.
   */
  const [closing, setClosing] = useState<{ id: string; name: string }>();
  /** Bumped by each close, for the effect below to move focus after it. */
  const [closedCount, setClosedCount] = useState(0);
  const finishClose = useCallback(
    (id: string) => {
      const projectId = Object.keys(terminals).find((key) =>
        terminals[key].ids.includes(id),
      );
      // A shell the host no longer holds (4.2) has nothing to stop there.
      void (hostHolds(id) ? closeTerminal(id) : Promise.resolve())
        .then(
          () => {
            if (restartingIds.current.has(id)) closedIds.current.add(id);
            forgetShell(id);
            setTerminals((current) => {
              const owner = projectId && current[projectId];
              if (!projectId || !owner) return current;
              const names = { ...owner.names };
              delete names[id];
              const linked = { ...owner.tickets };
              delete linked[id];
              const ticketNames = { ...owner.ticketNames };
              delete ticketNames[id];
              return {
                ...current,
                [projectId]: {
                  ids: owner.ids.filter((one) => one !== id),
                  selected: tabAfterClose(owner.ids, id, owner.selected),
                  names,
                  tickets: linked,
                  ticketNames,
                  dead: owner.dead?.filter((one) => one !== id),
                },
              };
            });
            setClosedCount((count) => count + 1);
          },
          (error) => setError(normalizeError(error)),
        )
        .finally(() => closingIds.current.delete(id));
    },
    [terminals, setError, hostHolds, forgetShell],
  );
  /**
   * After a close, focus goes to the tab it left open, once that is drawn:
   * its pane, or Board's surface. Read from the committed tab, not from the
   * update, which React may not have run yet when the close answers.
   */
  useEffect(() => {
    if (closedCount === 0) return;
    if (selectedTerminal === undefined) {
      focusSurface();
      return;
    }
    const frame = requestAnimationFrame(() => terminalPane.current?.focus());
    return () => cancelAnimationFrame(frame);
    // Only a close moves focus, so the tab is read and not depended on: a
    // tab switch has focus rules of its own.
  }, [closedCount]);
  const requestClose = useCallback(
    (id: string) => {
      if (!TERMINALS || closingIds.current.has(id)) return;
      closingIds.current.add(id);
      // Nothing runs on a shell the host no longer holds (4.2).
      if (!hostHolds(id)) {
        finishClose(id);
        return;
      }
      const row = terminalRows.find((one) => one.id === id);
      void listTerminals().then(
        (list) => {
          const summary = list.find((one) => one.id === id);
          if (closeNeedsWarning(summary))
            setClosing({ id, name: row?.name ?? automaticName(summary) });
          else finishClose(id);
        },
        (error) => {
          closingIds.current.delete(id);
          setError(normalizeError(error));
        },
      );
    },
    [finishClose, setError, terminalRows, hostHolds],
  );
  /** The warning's Cancel: the terminal stays, and can be closed again. */
  const cancelClose = useCallback((id: string) => {
    closingIds.current.delete(id);
    setClosing(undefined);
  }, []);
  /**
   * _Quit and Stop All Terminals_, ⌥⌘Q or the app menu (LC-291a 3.6). With
   * anything running, across every project, it lists it and asks; otherwise
   * it stops the host and quits at once.
   */
  const [quitStop, setQuitStop] = useState<{
    lines: RunningLine[];
    more: number;
    stopping: boolean;
  }>();
  const nameOf = useCallback(
    (summary: TerminalSummary) => {
      for (const group of Object.values(terminals)) {
        const given = group.names?.[summary.id];
        if (given) return given;
        if (group.ids.includes(summary.id))
          return automaticFor(group, summary.id, summary);
      }
      return automaticName(summary);
    },
    [terminals],
  );
  const quitAndStop = useCallback(() => {
    void quitAndStopTerminals().catch((error) =>
      setError(normalizeError(error)),
    );
  }, [setError]);
  const requestQuitAndStop = useCallback(() => {
    if (!TERMINALS) return;
    void listTerminals().then(
      (list) => {
        const { shown, more } = quitStopLines(list, nameOf);
        if (shown.length === 0) quitAndStop();
        else setQuitStop({ lines: shown, more, stopping: false });
      },
      // No host to ask is nothing running to warn about.
      () => quitAndStop(),
    );
  }, [nameOf, quitAndStop]);
  useEffect(() => {
    if (!TERMINALS) return;
    let stop: (() => void) | undefined;
    let removed = false;
    listenForQuitAndStop(() => requestQuitAndStop()).then(
      (unlisten) => {
        if (removed) unlisten();
        else stop = unlisten;
      },
      () => {},
    );
    return () => {
      removed = true;
      stop?.();
    };
  }, [requestQuitAndStop]);
  /**
   * The header's ticket chip. Unlike Board and ⌘K, it does not leave the
   * terminal, and it does not touch the ticket Board has open (LC-291a 3.4).
   * The dock is its own key.
   */
  const [dockedKey, setDockedKey] = useState<string>();
  /** False while the dock is beside a terminal just started from it (3.7). */
  const [dockTakesFocus, setDockTakesFocus] = useState(true);
  const openDockedTicket = useCallback(
    (key: string, takeFocus = true) => {
      // One ticket, one panel: docking it closes Board's, if Board had it open.
      setSelectedKey((current) => (current === key ? undefined : current));
      setDockedKey(key);
      setDockTakesFocus(takeFocus);
      reviewTicket(key);
    },
    [reviewTicket],
  );
  /**
   * Starting a terminal from a ticket, or picking one of its open ones
   * (3.7): either way the terminal is the tab, and on a window wide enough
   * the ticket docks beside it. Below the floor its panel closes. Focus is
   * the shell's, because the next thing typed is `claude` or a command.
   */
  const dockBeside = useCallback(
    (key: string) => {
      if (canDock) openDockedTicket(key, false);
      else setSelectedKey((current) => (current === key ? undefined : current));
      requestAnimationFrame(() => terminalPane.current?.focus());
    },
    [canDock, openDockedTicket],
  );
  /** The ticket's open terminals, for its menus and the palette. */
  const ticketTerminals = useCallback(
    (key: string): TicketTerminalRow[] =>
      terminalRows
        .filter((row) => row.ticket === key)
        .map((row) => ({
          id: row.id,
          name: row.name,
          base: row.base,
          status:
            row.state.kind === "stopped"
              ? STOPPED_SHORT
              : terminalStatusWords(summaries.get(row.id)),
        })),
    [terminalRows, summaries],
  );
  const newTicketTerminal = useCallback(
    (key: string) => {
      const row = tickets.find((ticket) => ticket.key === key);
      if (row?.state !== "indexed") return;
      startTerminal({ key, title: row.title }, () => dockBeside(key));
    },
    [tickets, startTerminal, dockBeside],
  );
  const openTicketTerminal = useCallback(
    (id: string) => {
      const key = tabs?.tickets?.[id];
      selectTab(id);
      if (key) dockBeside(key);
    },
    [tabs, selectTab, dockBeside],
  );
  /** A ticket's terminal menu, for every place that opens it (3.7). */
  const terminalMenuFor = useCallback(
    (key: string): TicketTerminalMenu => ({
      terminals: ticketTerminals(key),
      onNew: () => newTicketTerminal(key),
      onOpen: openTicketTerminal,
    }),
    [ticketTerminals, newTicketTerminal, openTicketTerminal],
  );
  const closeDockedTicket = useCallback(() => {
    setDockedKey(undefined);
    // The panel was holding focus. Rule 3: closing it must not leave body.
    terminalPane.current?.focus();
  }, []);
  const openTicket = useCallback(
    (key: string) => {
      // Board and ⌘K change the tab. The terminal keeps running, and a dock
      // holding this ticket closes: one ticket, one panel.
      if (TERMINALS) {
        selectTab();
        setDockedKey((current) => (current === key ? undefined : current));
      }
      setSelectedKey(key);
      setHeldConflict(undefined);
      // Opening a ticket is the review that decays its acknowledgement.
      reviewTicket(key);
    },
    [reviewTicket, selectTab],
  );
  /** Closing returns focus to the card that opened the panel. */
  const closeTicket = useCallback(
    (key?: string) => {
      setSelectedKey(undefined);
      setHeldConflict(undefined);
      if (key) focusCard(key);
    },
    [focusCard],
  );
  /**
   * A panel that was docked beside a terminal closes when the window narrows
   * past the 60-column floor. That clears the dock's key only. Board's open
   * ticket is `selectedKey`, and a tab switch does not dock it.
   */
  const dockedPanel = useRef(false);
  const showingDockedPanel = Boolean(
    selectedTerminal &&
    dockedKey &&
    canDock &&
    project?.reachable &&
    createSurface !== "full",
  );
  /**
   * Board's panel and the dock are two panels, each mounted for as long as its
   * key is set and hidden while its tab is not showing. A tab switch must not
   * unmount one: a draft lives in the panel, and no blur saves it on the way
   * out (LC-291a 3.4).
   */
  const panels = [
    selectedKey && {
      mode: "board" as const,
      key: selectedKey,
      hidden: Boolean(selectedTerminal),
    },
    dockedKey && {
      mode: "dock" as const,
      key: dockedKey,
      hidden: !showingDockedPanel,
    },
  ].filter((panel) => !!panel);
  useEffect(() => {
    if (!TERMINALS) return;
    if (dockedPanel.current && selectedTerminal && !canDock) {
      setDockedKey(undefined);
      terminalPane.current?.focus();
    }
    dockedPanel.current = showingDockedPanel;
  }, [showingDockedPanel, selectedTerminal, canDock]);

  /**
   * The edit a board-raised write was refused for, on its way to the panel.
   *
   * A conflict outside the panel used to offer **Open ticket** and nothing else:
   * the refused edit went back in the revert, so a human who still wanted their
   * change had to remember it and redo it against whatever they found. Holding
   * it here is what lets the panel put the ordinary two-way choice on screen —
   * and the panel is the only place it can go, because Keep mine must write
   * against a file the human has been shown rather than one nobody looked at
   * (V0-29; the question [plan 23](docs/plans/completed/23-…) left open).
   *
   * It is deliberately short-lived: opening any ticket or closing the panel
   * drops it, so a choice left behind is left behind.
   */
  const [heldConflict, setHeldConflict] = useState<HeldConflict>();

  /** Where an unresolved conflict goes: to the panel, holding its edit. */
  function handToPanel(ticketKey: string, edit: TicketEdit) {
    return (error: AppError) => {
      openTicket(ticketKey);
      setHeldConflict({ ticketKey, error, edit });
    };
  }
  /**
   * The sidebar's **Local** list: the registry as the registry holds it, which
   * is registration order (LC-259y). Nothing sorts it here — a second sort on
   * this side is how the app came to draw a list it had persisted differently,
   * `remember` writing byte order against this drawing locale order.
   *
   * The store's own array, so its identity is stable across a render the list
   * did not change in — which the `⌘1`…`⌘9` handler depends on (LC-230).
   */
  const localProjects = projects;
  /** The same rows, pinned to the top. Filtering keeps Local's order. */
  const starredProjects = useMemo(
    () => projects.filter((candidate) => candidate.starred),
    [projects],
  );
  /**
   * Which project each `⌘n` reaches, keyed by id rather than by position
   * (LC-230). The number is the row's place in **Local**, which is the whole
   * registry in draw order, and Starred is that same row pinned to the top
   * rather than a second list — so it is looked up, not counted again, and a
   * project shows one number wherever it is drawn.
   *
   * Keying by id is also what keeps the badge and the chord honest: both read
   * this, so a row cannot advertise a key that lands somewhere else.
   */
  const projectChords = useMemo(
    () =>
      new Map(
        localProjects
          .slice(0, PROJECT_CHORD_COUNT)
          .map((project, index) => [project.id, index + 1] as const),
      ),
    [localProjects],
  );

  async function loadProject(projectId: string) {
    // Both fields off one read of the store, rather than the projects from the
    // store and the active id from whichever render's closure the caller is
    // holding. The global key listener is the caller that made the difference
    // matter: it is installed by an effect that does not list this function,
    // and stayed correct only because `project` happens to track the active id
    // for it (LC-230). An invariant that holds by coincidence is the shape the
    // note under that dep array records going wrong once already.
    const { projects: knownProjects, activeProjectId: activeNow } =
      useLongClawStore.getState();
    const knownProject = knownProjects.find(
      (project) => project.id === projectId,
    );
    // A ticket panel is open on a key, and a key belongs to one project. Left
    // open across a switch it re-aims at the new project and asks it for a
    // ticket that was never in it, which is the second half of LC-188. A
    // relocate and a rename both re-load the project they are already on, so
    // this is a switch and not every load.
    if (projectId !== activeNow) {
      closeTicket();
      // The dock's key is a ticket of the project being left, too.
      setDockedKey(undefined);
      setPaletteTicketKey(undefined);
    }
    setActiveProjectId(projectId);
    // An unreachable project is opened like any other, deliberately. The flag is
    // the last read's answer, not a fact about the disk, so refusing to try
    // again is what kept a project unreachable after its folder came back
    // (LC-141) — and the open is the re-probe.
    setLoading(true);
    try {
      applySnapshot(await openProject(projectId));
    } catch (error) {
      const normalized = normalizeError(error);
      if (knownProject && isUnreachableFailure(normalized)) {
        // The panel says this one, with the path and the two actions that answer
        // it; a banner over the top would say it twice (D-59).
        markProjectReachable(projectId, false);
        setError(undefined);
        return;
      }
      setError(normalized);
    } finally {
      setLoading(false);
    }
  }

  /**
   * `⌘F` and the filter's rung of the `Esc` ladder (`keyboard-focus-map.md:19-31`).
   *
   * `⌘F` takes the chord from the webview's own find deliberately: WebKit would
   * search the windowed DOM and report one hit in a column of four hundred. It
   * stands down when there is no field to focus, so a webview with no project
   * open keeps its default behaviour.
   *
   * `Esc` clears the filter **last**, after menu → modal → description edit →
   * ticket panel. The first three stop the event themselves — `Menu` and
   * `DescriptionEditor` both call `stopPropagation`, so it never reaches this
   * listener — and the panel and the create modal are checked by state, because
   * the panel closes on `Esc` without preventing anything.
   */
  useEffect(() => {
    /**
     * The gear's menu or a row's `⋮` (LC-208). They are the ladder's *top*
     * rung, and they stop their own `Esc` — but a rung still has to be counted
     * here, because everything below reads this to stand down.
     */
    const menuOpen = settingsMenuOpen || projectMenu !== undefined;
    /**
     * Everything standing *over* the board and holding focus. It is what `⌘F`
     * refuses to reach past, and what `⌘1`…`⌘9` refuses to switch out from
     * under (LC-230) — written once because two chords that must agree on the
     * answer had it spelled out twice, which is one edit away from disagreeing.
     *
     * The ticket panel is deliberately not in it. The panel belongs to a
     * project too, but it does not have to refuse the switch: `loadProject`
     * closes it on the way through, which is the whole of LC-188.
     */
    const overlayOpen =
      createSurface !== undefined ||
      paletteOpen ||
      menuOpen ||
      // Settings is a modal since LC-125, so it takes a rung of this ladder:
      // its own `Esc` closes it, and that press must not also empty the filter
      // on the board behind it.
      settingsOpen;
    const layerOpen = selectedKey !== undefined || overlayOpen;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (
        TERMINALS &&
        event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "t" &&
        !overlayOpen &&
        project
      ) {
        event.preventDefault();
        if (!event.repeat) newTerminal();
        return;
      }
      // ⌥⌘Q from anywhere, a pane included: the page takes it before the
      // app menu's item, so the two cannot both run (LC-291a 3.6).
      if (TERMINALS && isQuitAndStopChord(event)) {
        event.preventDefault();
        if (!event.repeat && !quitStop) requestQuitAndStop();
        return;
      }
      // ⌘W closes the open terminal. Board cannot be closed: the press is
      // left alone, and with Close Window no longer holding ⌘W the Mac beeps.
      // Nor does it reach past a layer, or close the terminal from inside
      // the ticket docked beside it.
      if (TERMINALS && isCloseChord(event)) {
        if (
          !selectedTerminal ||
          overlayOpen ||
          closing ||
          quitStop ||
          layerIsOpen() ||
          (event.target instanceof Element &&
            event.target.closest(".ticket-panel"))
        )
          return;
        event.preventDefault();
        if (!event.repeat) requestClose(selectedTerminal);
        return;
      }
      if (isChord(event, "k")) {
        event.preventDefault();
        if (paletteOpen) return;
        // A menu is a layer, and the palette must not arrive underneath one.
        if (menuOpen) return;
        paletteReturnFocus.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : undefined;
        setPaletteTicketKey(
          (document.activeElement as HTMLElement | null)?.dataset.ticketKey,
        );
        setPaletteOpen(true);
        return;
      }
      // `C` is global (`keyboard-focus-map.md:32`) but not *above* a modal: a
      // palette row and a create surface's buttons are focusable and are not
      // text inputs, so the suspension rule alone would let `C` open quick
      // create underneath whatever is already up. A menu row is a `<button>`
      // and so is exactly that case again (LC-208).
      if (
        project &&
        !unreachable &&
        !paletteOpen &&
        !settingsOpen &&
        !menuOpen &&
        createSurface === undefined &&
        singleKeyShortcutAllowed(event.target) &&
        event.key.toLowerCase() === "c" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        setCreateSurface("quick");
        return;
      }
      // `⌘,` is the platform's own settings chord, and both menus advertise it
      // (LC-208). It opens the panel on `General` from anywhere a layer is not
      // already up — including from inside a field, since it is a chord
      // (`keyboard-focus-map.md:13-15`) — and closes nothing: pressing it with
      // settings already open is a no-op rather than a toggle, because the
      // panel's way out is `Esc` and a chord that also closed would fight the
      // section the human just picked.
      //
      // "From anywhere" stops at the palette and quick create, and has to. The
      // palette stops only `⌘K`, `Tab` and `Esc`, so this handler still sees
      // the press underneath it; `.settings-panel` and `.modal-scrim` are both
      // `--lc-z-modal` and the palette renders later in this file, so the panel
      // would open *behind* the surface that is holding focus — a layer nobody
      // can see, reach, or `Esc` past in one press. The menus go on advertising
      // it because they are the layer it dismisses.
      if (isChord(event, ",")) {
        if (!project || paletteOpen || createSurface !== undefined) return;
        event.preventDefault();
        // Whichever menu advertised the chord goes with the panel opening.
        setSettingsMenuOpen(false);
        setProjectMenu(undefined);
        closeTicket();
        setDockedKey(undefined);
        setSettingsSection((current) => current ?? LANDING_SECTION);
        return;
      }
      if (isChord(event, "f")) {
        const field = filterField.current;
        if (!field || overlayOpen) return;
        event.preventDefault();
        field.focus();
        // "Selects existing query" (`keyboard-focus-map.md:31`), so the next
        // keystroke replaces it rather than appending to it.
        field.select();
        return;
      }
      // `⌘1`…`⌘9` make the nth project active (`keyboard-focus-map.md:34`,
      // LC-230). The number is the row's
      // place in the sidebar's **Local** list, which is the whole registry in
      // the order it is already drawn — so the chord and the badge count the
      // same thing and cannot disagree. Starred is a second view of some of
      // those projects rather than a second list, so a starred project carries
      // one number and it is its Local row's.
      //
      // A chord, so it stays live inside a field where a single-key shortcut
      // stands down (`keyboard-focus-map.md:13-15`) — nothing in a text field
      // claims `⌘digit`. It is refused under `overlayOpen`, which is where `⌘F`
      // is refused: each of those layers was opened against the board behind it
      // and would be left standing over a different one. The ticket panel is
      // not among them and must not be — `loadProject` closes it on the way
      // through (LC-188), so the switch answers for it rather than refusing.
      const projectDigit = chordDigit(event);
      if (projectDigit !== undefined) {
        if (overlayOpen) return;
        // Past the ninth row there is no chord and nothing to preventDefault
        // for: the press is unbound, not swallowed.
        const target = localProjects[projectDigit - 1];
        if (!target) return;
        event.preventDefault();
        // `loadProject`, not `setActiveProjectId` — a panel open on another
        // project's key has to close across the switch rather than re-aim at a
        // ticket that was never there (LC-188), and that is what this path
        // does for a row's click.
        void loadProject(target.id).then(() => {
          // The switch can take focus's holder with it: the panel it closes is
          // closed without a key, because the card to hand focus back to
          // belongs to the project being left. A click has an anchor — focus
          // stays on the row the pointer pressed — and this is the first
          // keyboard-only way in, so it is the first that can leave `<body>`
          // holding focus, which `keyboard-focus-map.md:16-18` forbids.
          //
          // Read after the frame React commits the new board in, and only
          // acted on when focus was *actually* lost: a chord pressed from the
          // sidebar leaves focus on the row it was on rather than being pulled
          // to a board the human did not ask to be standing in.
          requestAnimationFrame(() => {
            const holder = document.activeElement;
            if (holder && holder !== document.body) return;
            focusSurface();
          });
        });
        return;
      }
      // Board keeps its filter and open ticket while a terminal is selected
      // (LC-291a, story 15), including when focus is on a sidebar row.
      if (event.key !== "Escape" || selectedTerminal || layerOpen || !filtering)
        return;
      clearFilter();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
    // `project` is here because the `C` branch reads it. It was missing, and the
    // listener installed on mount — before any project had loaded — kept an
    // `undefined` project for as long as none of the others changed, so `C` did
    // nothing on a board that had just come up. The Step 17 accessibility audit
    // found it; `keyboard-focus-map.md:32` is the line it was breaking.
  }, [
    clearFilter,
    closing,
    newTerminal,
    quitStop,
    requestClose,
    requestQuitAndStop,
    createSurface,
    filtering,
    localProjects,
    paletteOpen,
    project,
    projectMenu,
    selectedKey,
    selectedTerminal,
    settingsMenuOpen,
    settingsOpen,
    unreachable,
  ]);

  /**
   * The app's layers that a tab switch, and ⌘L on the dock, refuse to act
   * out from under: the same ones ⌘1–9 refuse to switch under.
   */
  const appLayerOpen =
    createSurface !== undefined ||
    paletteOpen ||
    settingsMenuOpen ||
    projectMenu !== undefined ||
    settingsOpen;
  useEffect(() => {
    if (!TERMINALS) return;
    const onCycle = (event: KeyboardEvent) => {
      if (!project) return;
      const direction = tabCycleDirection(event);
      if (direction === undefined) return;
      // The panel's own dialogs and menus are not state here; the document
      // knows they are up (LC-291a 3.4).
      if (appLayerOpen || layerIsOpen()) return;
      // Capture, so a pane's xterm never sees a key that belongs to the app.
      event.preventDefault();
      event.stopPropagation();
      const next = cycleTab(selectedTerminal, tabs?.ids ?? [], direction);
      selectTab(next);
      if (next === undefined) focusSurface();
    };
    document.addEventListener("keydown", onCycle, true);
    return () => document.removeEventListener("keydown", onCycle, true);
  }, [appLayerOpen, project, selectTab, selectedTerminal, tabs?.ids]);

  /**
   * Takes the palette down. The results belong to a query that is gone — kept,
   * they would be the first thing the next `⌘K` → search showed, under somebody
   * else's query.
   */
  function dismissPalette() {
    setPaletteOpen(false);
    setPaletteSearchResults(undefined);
  }

  /** Dismiss plus the focus return the map owes an ordinary close (`:149`). */
  function closePalette() {
    dismissPalette();
    requestAnimationFrame(() => paletteReturnFocus.current?.focus());
  }

  useEffect(() => {
    // The launch value was restored before this component first rendered
    // (`devicePreferences.ts`), so the first pass records what it already says
    // and only a change made here reaches the file.
    rememberAppearance(appearance);
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const stamp = () => {
      const root = document.documentElement;
      const next =
        appearance === "system"
          ? query.matches
            ? "dark"
            : "light"
          : appearance;
      // The first stamp is the launch value; only a *change* crossfades.
      if (root.dataset.theme && root.dataset.theme !== next) {
        crossfade();
      }
      root.dataset.theme = next;
    };
    stamp();
    // "System" is a live preference, not a launch-time read: macOS switching
    // appearance while the app is open re-stamps the root. An explicit
    // override subscribes too but keeps stamping its own value, so the
    // listener's lifetime is simply the effect's.
    query.addEventListener("change", stamp);
    return () => query.removeEventListener("change", stamp);
  }, [appearance]);

  useEffect(() => {
    if (!activeProjectId) return;
    rememberActiveProject(activeProjectId);
  }, [activeProjectId]);

  const latestProjectWorkspaces = useRef(projectWorkspaces);
  useEffect(() => {
    latestProjectWorkspaces.current = projectWorkspaces;
    // The filter changes on every keystroke. Coalesce a burst so persistence
    // never adds synchronous JSON work to the input-to-paint path.
    const timer = window.setTimeout(
      () => rememberProjectWorkspaces(projectWorkspaces),
      150,
    );
    return () => window.clearTimeout(timer);
  }, [projectWorkspaces]);
  useEffect(
    () => () => rememberProjectWorkspaces(latestProjectWorkspaces.current),
    [],
  );

  useEffect(() => {
    const root = document.documentElement;
    const theme = project?.theme || "indigo";
    // The first stamp is the launch value; only a *change* crossfades.
    if (root.dataset.lcTheme && root.dataset.lcTheme !== theme) crossfade();
    root.dataset.lcTheme = theme;
  }, [project?.theme]);

  /**
   * The `longclaw` command, asked about once per launch and offered once per
   * machine (LC-233).
   *
   * Its own effect rather than a third promise in the startup batch below: it
   * decides nothing about which project opens, so making the board wait on it
   * would be spending startup on a question about a shell. A host that answers
   * no commands — a browser tab, the perf harness — leaves the status unread,
   * which is the same "nothing to offer" a dev build produces.
   */
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const status = await commandLineStatus();
        if (!active) return;
        setCommandLine(status);
        if (shouldOfferCommandLine(status, readCommandLinePrompted())) {
          setOfferingCommandLine(true);
        } else if (status.state === "linked") {
          // Already installed, by an earlier launch or by hand. Recording it
          // now is what keeps a person who has never been asked from being
          // asked later, after they move the app and the link goes stale.
          rememberCommandLinePrompted();
        }
      } catch {
        // Not a failure worth a banner: the app works exactly as well without
        // the command, and the pane says so if anybody goes looking.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  /**
   * The update schedule (LC-256a, ADR 0014).
   *
   * **Nothing here can precede a frame.** The status is read first and reads
   * nothing off the network; the *check* is deferred to the first idle callback
   * after paint, so no DNS lookup, proxy negotiation or TLS handshake can
   * happen before the board is on screen. `perf:startup` is re-run against a
   * built bundle to hold that rather than assume it.
   *
   * **A host with no updater schedules nothing at all.** `updateStatus` throws
   * where no command answers, and `unavailable` is the answer everywhere that
   * is not an installed bundle, so a dev window, the perf harness and a
   * `vitest` render never reach the timer below.
   *
   * **The preference is read before the request, not after it.** `isCheckDue`
   * is what ADR 0014 means by the choice being honoured before anything is
   * asked, and the runtime audit's `automatic-off` phase is what records it.
   *
   * The frontend schedules and Rust performs, because ADR 0012 keeps Rust out
   * of the preferences document and the preference lives there. Rust refuses a
   * second request inside a slot anyway: the same rule held at both ends, so a
   * reload cannot turn one check into two.
   */
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | undefined;

    const runScheduled = async () => {
      if (!isCheckDue(readAutomaticUpdateCheck(), readLastUpdateCheck()))
        return;
      try {
        const status = await checkForUpdate(false);
        if (!active) return;
        rememberUpdateCheck();
        setUpdate(status);
      } catch {
        // Quiet, and quiet everywhere but the pane. A failed check leaves no
        // mark, no toast and no banner — a machine that has never checked and
        // one that is up to date look the same from out here (D10).
      }
    };

    void (async () => {
      let current: UpdateStatus;
      try {
        current = await updateStatus();
      } catch {
        return;
      }
      if (!active) return;
      setUpdate(current);
      if (current.state === "unavailable") return;

      // After paint, and after the frame has gone quiet. `requestIdleCallback`
      // where the engine has it; a plain delay is the honest fallback rather
      // than a polyfill that claims to know when the frame is idle.
      const idle = window.requestIdleCallback?.bind(window);
      if (idle) idle(() => void runScheduled(), { timeout: 5_000 });
      else setTimeout(() => void runScheduled(), 2_000);

      timer = setInterval(() => void runScheduled(), CHECK_INTERVAL_MS);
    })();

    return () => {
      active = false;
      if (timer !== undefined) clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let stopListening: undefined | (() => void);

    void (async () => {
      try {
        stopListening = await listenForProjectEvents((event) => {
          if (active) applyEvent(event);
        });
        const [projects, home] = await Promise.all([listProjects(), homeDir()]);
        if (!active) return;
        setProjects(projects);
        // Batched with the list itself, so no frame ever sees "read, and empty"
        // before the projects arrive.
        setRegistryRead(true);
        if (home) setHomePath(home);
        const remembered = readActiveProjectId();
        const reachable =
          projects.find(
            (project) => project.id === remembered && project.reachable,
          ) ?? projects.find((project) => project.reachable);
        if (reachable) await loadProject(reachable.id);
        else if (projects[0]) setActiveProjectId(projects[0].id);
      } catch (error) {
        if (active) setError(normalizeError(error));
      }
    })();

    return () => {
      active = false;
      stopListening?.();
    };
  }, [applyEvent, applySnapshot, setError, setLoading, setProjects]);

  // A folder that goes away while a create surface is up takes the surface with
  // it. Only hiding it would leave a half-typed ticket to reappear over a board
  // that has moved on by the time the folder comes back (LC-140).
  useEffect(() => {
    if (!unreachable) return;
    setCreateSurface(undefined);
    setCarriedDraft(undefined);
    setPendingCreate(undefined);
  }, [unreachable]);

  // Which project a create surface belongs to is decided when it opens and never
  // re-read while it is up, which is the whole of LC-188: the sidebar stays live
  // behind the surface, and a draft belongs to the board it was typed over.
  // Quick create's **Open full editor →** is a move between two modes of one
  // surface rather than a new one, so the origin it already holds stands — which
  // is why this keeps an origin it has and only fills in one it does not.
  useEffect(() => {
    if (createSurface === undefined) {
      setCreateProjectId(undefined);
      setPendingCreate(undefined);
      return;
    }
    setCreateProjectId((origin) => origin ?? activeProjectId);
  }, [createSurface, activeProjectId]);

  // An external change to the open ticket makes the panel re-read the file, so
  // the description, checklist, and timeline it shows are the ones on disk.
  // Board's panel and the dock each hear about their own ticket, hidden or
  // not: a hidden panel stays mounted, and must not come back stale
  // (LC-291a 3.4).
  useEffect(() => {
    if (!lastEvent) return;
    const event = lastEvent.event;
    const key =
      event.type === "ticketChanged"
        ? event.data.ticket.key
        : event.type === "ticketRemoved"
          ? event.data.ticketKey
          : undefined;
    if (key === undefined) return;
    const removed = event.type === "ticketRemoved";
    if (key === selectedKey) {
      (removed ? setPanelRemoved : setPanelReload)(lastEvent.sequence);
    }
    if (key === dockedKey) {
      (removed ? setDockRemoved : setDockReload)(lastEvent.sequence);
    }
  }, [lastEvent, selectedKey, dockedKey]);

  // Acknowledgements age visibly and then decay on their own.
  const hasMarks = Object.keys(externalMarks).length > 0;
  useEffect(() => {
    if (!hasMarks) return;
    const timer = setInterval(() => {
      const at = Date.now();
      setNow(at);
      sweepMarks(at);
    }, 1_000);
    return () => clearInterval(timer);
  }, [hasMarks, sweepMarks]);

  /**
   * Midnight, which nothing else can deliver (LC-227).
   *
   * A due date's rung is read against the reader's own day, and no write makes
   * that day change: the watcher reports files, and midnight is not a file. The
   * acknowledgement clock above cannot stand in for it either — it runs only
   * while a mark is unreviewed, so a board left open overnight with nothing
   * acknowledged would still be drawing yesterday's rungs in the morning.
   *
   * One timeout rather than a poll, and re-armed by the day it is waiting for,
   * so this effect runs once a day rather than once a second. The extra second
   * keeps it from firing a hair early and reading the same day again.
   */
  const today = startOfDay(now).getTime();
  useEffect(() => {
    const timer = setTimeout(
      () => setNow(Date.now()),
      untilNextDay(Date.now()),
    );
    return () => clearTimeout(timer);
  }, [today]);

  // A lost event cannot be caught up incrementally, so the store stops applying
  // events and says so; the snapshot is fetched here, because asking Rust for the
  // truth is the app's job rather than the cache's (ADR 0006). Exactly one request
  // goes out: the flag stays raised until a snapshot lands, and every event that
  // arrives meanwhile is dropped rather than queued.
  useEffect(() => {
    if (!reconciling) return;
    if (!activeProjectId) {
      reconcileFailed();
      return;
    }
    let active = true;
    void reconcileProject(activeProjectId)
      .then((snapshot) => {
        if (!active) return;
        // Both here rather than in a `finally`: applying the snapshot lowers
        // `reconciling`, which re-runs this effect and marks this pass inactive
        // before a `finally` would ever get to run.
        applySnapshot(snapshot);
        setLoading(false);
      })
      .catch((error) => {
        if (!active) return;
        // Surfaced, not retried. The next gap asks again; a timer here would
        // rebuild the same silent-failure problem one layer up.
        setError(normalizeError(error));
        reconcileFailed();
      });
    return () => {
      active = false;
    };
  }, [
    reconciling,
    activeProjectId,
    applySnapshot,
    reconcileFailed,
    setError,
    setLoading,
  ]);

  useEffect(() => {
    let reconcileInFlight = false;
    const reconcile = () => {
      if (
        document.visibilityState !== "visible" ||
        !activeProjectId ||
        reconcileInFlight
      ) {
        return;
      }
      reconcileInFlight = true;
      // Coming back to an unreachable project asks the registry rather than the
      // engine: there is no engine to ask, and re-listing is what notices a
      // folder that was remounted while the window was in the background
      // (LC-141). A project that has recovered is then opened for real.
      if (!project?.reachable) {
        void listProjects()
          .then((registered) => {
            setProjects(registered);
            const recovered = registered.find(
              (candidate) =>
                candidate.id === activeProjectId && candidate.reachable,
            );
            if (recovered) return loadProject(recovered.id);
          })
          .catch((error) => setError(normalizeError(error)))
          .finally(() => {
            reconcileInFlight = false;
          });
        return;
      }
      void reconcileProject(activeProjectId)
        .then(applySnapshot)
        .catch((error) => {
          // A failed read *is* the unreachable trigger (`states.md:80-98`), and
          // treating it as an ordinary error is how the app went on showing
          // cached rows as though they were live (LC-139).
          const normalized = normalizeError(error);
          if (isUnreachableFailure(normalized)) {
            markProjectReachable(activeProjectId, false);
            return;
          }
          setError(normalized);
        })
        .finally(() => {
          reconcileInFlight = false;
        });
    };
    document.addEventListener("visibilitychange", reconcile);
    window.addEventListener("focus", reconcile);
    return () => {
      document.removeEventListener("visibilitychange", reconcile);
      window.removeEventListener("focus", reconcile);
    };
    // `loadProject` is deliberately not listed: it is redefined on every render,
    // and the recovery path only reads it when the listener fires.
  }, [
    activeProjectId,
    applySnapshot,
    markProjectReachable,
    project?.reachable,
    setError,
    setProjects,
  ]);

  useLayoutEffect(() => {
    if (!activeProjectId) return;
    const frame = requestAnimationFrame(() => {
      const rows = Array.from(document.querySelectorAll<HTMLElement>(ROW));
      void reportVisibleUi({
        projectId: activeProjectId,
        rowCount: rows.length,
        rowTitles: rows
          .map((row) => row.querySelector("strong")?.textContent ?? "")
          .filter(Boolean),
        lastSequence,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeProjectId, lastSequence, tickets]);

  /**
   * What every path that ends in a project does with it. `null` is a cancelled
   * picker, which is an answer rather than a failure and leaves the screen
   * where it was.
   */
  async function adoptProject(project: ProjectReference | null) {
    if (!project) return;
    upsertProject(project);
    closeQuickCreate();
    await loadProject(project.id);
  }

  /** Shut, and holding no folder: the next open decides that again. */
  function closeQuickCreate() {
    setQuickCreateOpen(false);
    setQuickCreateFolder(undefined);
  }

  /**
   * The sidebar's quick create: form first, folder second, because a 240px
   * panel has no room for a second step and the folder is the last thing it
   * needs. Its picker runs through the same branch as every other
   * (`screen-specs.md:113-115`) — the draft is already answered by the time the
   * folder is, so an initialised folder opens rather than being refused, and
   * the answers that were never going to be used go with the form. That
   * refusal is the one LC-170 was filed over, three questions and all; this
   * surface just asked them in the other order.
   */
  async function createProject(draft: ProjectDraft) {
    const folder = await pickFolderAndOpenIfProject(chooseProjectFolder);
    if (folder) await createProjectIn(folder, draft);
  }

  /**
   * The folder picker as first launch's opening question (D-11), and then the
   * one question that decides which screen its answer leads to
   * (`screen-specs.md:113-115`): a folder that already holds a project opens,
   * and a plain one goes on to the create form. Which button was pressed picks
   * the picker's title and nothing else — before LC-170 each button owned one
   * half of that branch and neither fell through, so `Create a project` on an
   * initialised repo asked for a name, a key and a theme and then refused, and
   * `Open a folder` on a plain one refused outright.
   *
   * What comes back is the folder to run a create form for, or `null` when
   * there is no next screen to show: a cancelled picker, a project that has
   * just been opened, or a failure already on the error banner. The caller owns
   * the form, because the surface that asked owns which step it is on —
   * `Welcome` its own, the sidebar its quick create.
   */
  async function pickFolderAndOpenIfProject(
    pick: () => Promise<string | null>,
  ) {
    try {
      const chosen = await pick();
      // A cancelled picker is an answer rather than a failure.
      if (!chosen) return null;
      if (!(await folderHoldsProject(chosen))) return chosen;
      await adoptProject(await registerProject(chosen));
      return null;
    } catch (error) {
      setError(normalizeError(error));
      return null;
    }
  }

  const chooseCreateFolder = () =>
    pickFolderAndOpenIfProject(chooseProjectFolder);
  const chooseOpenProject = () => pickFolderAndOpenIfProject(chooseOpenFolder);

  /**
   * The side panel's _Open folder_, and the rail's _Open Folder_ (LC-291a
   * 1.2). A plain folder is an offer to create one there rather than a
   * refusal (LC-170): the quick create form is this surface's create step, so
   * the fall-through lands in it with the folder already answered — the same
   * two screens the welcome column runs, in the space the sidebar has.
   */
  function openFolderOrOfferCreate() {
    void chooseOpenProject().then((folder) => {
      if (folder) {
        setQuickCreateFolder(folder);
        setQuickCreateOpen(true);
      }
    });
  }

  /** Create in the folder the picker already answered with (D-11). */
  async function createProjectIn(rootPath: string, draft: ProjectDraft) {
    try {
      await adoptProject(await createProjectInFolder(rootPath, draft));
    } catch (error) {
      setError(normalizeError(error));
    }
  }

  async function relocateActiveProject(projectId: string) {
    try {
      const project = await chooseAndRelocateProject(projectId);
      if (!project) return;
      upsertProject(project);
      await loadProject(project.id);
    } catch (error) {
      setError(normalizeError(error));
    }
  }

  /**
   * A write to `longclaw.yaml`, with the acknowledgement every other write in
   * this app already gets (LC-208).
   *
   * The settings writes went out through bare `await`s: the header's disk-state
   * indicator never moved, no toast was raised, and a rename that landed looked
   * exactly like a rename that was dropped — the field simply kept the name you
   * typed. `mutate()` cannot serve them, because it is built around a
   * `WriteResult` for one ticket and an `expectedHash` a project file has no
   * equivalent of. This is the same contract at project scale: mark the disk
   * busy, say what changed and where it landed, and put the previous value
   * behind an Undo when the change is one field with one inverse.
   */
  async function writeProjectFile<T>(options: {
    /** Present tense, for the toast: `Renamed to "Longclaw"`. */
    message: string;
    write: () => Promise<T>;
    onWritten: (result: T) => void;
    /** The inverse, where there is a one-field one. `⌘Z` runs it. */
    undo?: () => void;
    /**
     * Where a refusal is drawn. The default is `ErrorBanner`, at board level —
     * which is **under the modal scrim**, since `--lc-z-modal` is 4. A write
     * raised from a create surface has to ask for the danger toast instead
     * (`--lc-z-toast` is 5), or the reason it was refused is painted behind the
     * thing that asked for it and the surface looks like it did nothing
     * (LC-236e).
     */
    refusal?: "banner" | "toast";
    /** Runs before the write, and again with `false` if it is refused. */
    optimistic?: (applied: boolean) => void;
  }) {
    const { beginWrite, endWrite, raise } = useMutationStore.getState();
    options.optimistic?.(true);
    beginWrite(PROJECT_FILE);
    try {
      options.onWritten(await options.write());
      endWrite(PROJECT_FILE);
      raise({ message: options.message, tone: "default", undo: options.undo });
      return true;
    } catch (error) {
      options.optimistic?.(false);
      endWrite();
      const refused = normalizeError(error);
      if (options.refusal === "toast") {
        raise({ message: refused.message, tone: "danger" });
      } else {
        setError(refused);
      }
      return false;
    }
  }

  /**
   * Defines a label from inside a create surface (LC-236e) and says whether it
   * landed, so the row can tick it onto the draft or keep what was typed.
   *
   * It is a **project write that lands immediately**: the definition outlives an
   * abandoned draft, and someone who defines `infra` and then closes quick
   * create without creating a ticket has still changed `longclaw.yaml`. The
   * alternative — holding it until the ticket is created — makes the ticket
   * write conditional on a second write, and puts a chip on screen for a label
   * that does not exist yet.
   *
   * No `undo` on the toast, and that is a decision rather than an omission: the
   * inverse is two things — remove the definition *and* untick the draft — and
   * this Undo is for one field with one inverse.
   */
  async function defineLabel(definition: LabelDefinition) {
    if (!activeProjectId) return false;
    return writeProjectFile({
      message: `Added the ${definition.slug} label`,
      write: () =>
        addProjectLabel({
          projectId: activeProjectId,
          slug: definition.slug,
          name: definition.name,
          color: definition.color,
        }),
      onWritten: upsertProject,
      // Both create surfaces sit over the scrim; the banner would be behind it.
      refusal: "toast",
    });
  }

  /**
   * One row's new place in the sidebar, from either gesture and from either
   * section (LC-260j).
   *
   * Both gestures end here because they are one change, and because the way
   * back has to be the same one either way: the toast says where the row landed
   * and `⌘Z` puts it back under the row it came from.
   *
   * The order is applied before the write and taken back if it is refused, so
   * the sidebar never shows an order the registry does not have — which for
   * this surface is sharper than it sounds, since the numbers on the rows are
   * the order and a refused move that left them alone would leave nine chords
   * pointing at the wrong projects.
   */
  async function placeProject(
    project: ProjectReference,
    landed: ProjectLanding,
    back: ProjectLanding,
  ) {
    await writeProjectFile({
      message: movedMessage(project.name, landed),
      optimistic: (applied) =>
        reorderProjects(applied ? landed.order : back.order),
      write: () => moveProjectAfter(project.id, landed.after),
      // The whole list, because the whole list moved: every row between the two
      // ends of the move has a new number, and the registry is the one
      // authority over what those are (LC-259y).
      onWritten: setProjects,
      undo: () => void placeProject(project, back, landed),
    });
  }

  /**
   * What a move says, in the section the gesture happened in.
   *
   * `sectionMoveOf` is handed **Local** as well, because Starred draws some
   * of the same rows and the place it decides is a place in Local either way —
   * a row's number is its position there, wherever the row was dragged.
   */
  function moveWithin(
    section: ProjectReference[],
    projectId: string,
    landing: number,
  ) {
    const moving = localProjects.find((project) => project.id === projectId);
    const decided = sectionMoveOf(
      localProjects.map((project) => project.id),
      section.map((project) => project.id),
      projectId,
      landing,
    );
    if (!moving || !decided) return;
    void placeProject(moving, decided.move, decided.inverse);
  }

  async function toggleStar(project: ProjectReference) {
    await writeProjectFile({
      message: project.starred
        ? `Unstarred ${project.name}`
        : `Starred ${project.name}`,
      write: () => setProjectStarred(project.id, !project.starred),
      onWritten: upsertProject,
      undo: () => void toggleStar({ ...project, starred: !project.starred }),
    });
  }

  /**
   * Theme applies instantly (`screen-specs.md:130-132`): the reference flips
   * before the write returns — the crossfade is the acknowledgement — and a
   * refused write flips it back and says so. No snapshot re-fetch: the theme
   * is a fact about `longclaw.yaml`, not about tickets, so re-loading the
   * project would only put a skeleton where the spec puts a color transition.
   */
  /**
   * The project is a parameter rather than the open one, because the side
   * panel's `⋮` menu restyles a row without opening it (LC-208) — a project's
   * dot in the sidebar carries its own preset, so the change is visible from
   * there without a switch.
   */
  async function changeTheme(
    target: ProjectReference | undefined,
    theme: string,
  ) {
    if (!target || target.theme === theme) return;
    const previous = target;
    const label = THEMES.find((option) => option.id === theme)?.label ?? theme;
    await writeProjectFile({
      message: `Theme set to ${label}`,
      // The crossfade is the *instant* acknowledgement the spec asks for; the
      // toast is the durable one, and the only thing that says the preset
      // reached the file rather than just the window.
      optimistic: (applied) =>
        upsertProject(applied ? { ...target, theme } : previous),
      write: () => updateProjectTheme(target.id, theme),
      onWritten: upsertProject,
      undo: () => void changeTheme({ ...target, theme }, previous.theme),
    });
  }

  async function renameProject(name: string) {
    if (!project || name.trim() === project.name) return;
    const previous = project;
    const adopt = (updated: ProjectReference) => {
      upsertProject(updated);
      void loadProject(updated.id);
    };
    await writeProjectFile({
      message: `Renamed to ${name.trim()}`,
      write: () => updateProjectName(previous.id, name),
      onWritten: adopt,
      // Its own write, not a second call to this function. `renameProject`
      // reads the open project from the render it was defined in, and the undo
      // runs from the render *before* the rename landed — so the guard at the
      // top would compare the old name against the old name and return, and
      // Undo would be a button that does nothing.
      undo: () =>
        void writeProjectFile({
          message: `Renamed back to ${previous.name}`,
          write: () => updateProjectName(previous.id, previous.name),
          onWritten: adopt,
        }),
    });
  }

  /** Closes the settings panel and hands focus back to whatever opened it. */
  function closeSettings() {
    const opener = settingsOpener.current;
    settingsOpener.current = null;
    setSettingsSection(undefined);
    requestAnimationFrame(() => {
      // An opener can be gone by the time the panel closes — the footer's
      // `Update` link is drawn only while an update is waiting — and focusing a
      // detached node puts focus on `<body>`, which is what a lost focus return
      // looks like. The gear is always there.
      const landing =
        opener && document.contains(opener) ? opener : settingsButton.current;
      landing?.focus();
    });
  }

  /**
   * Forgets a project, from settings' danger zone or a row's `⋮` (LC-208).
   *
   * The two are not the same removal, and the difference is which project it
   * was. Removing the **open** one takes its board with it, so the settings
   * panel has nothing left to describe and the gear it was opened from is
   * gone — the shell falls back to the welcome column, whose first control is
   * where focus has to land. Removing **another** one is a change to the
   * sidebar and nothing else: whatever was on screen stays, settings stays
   * open if it was open, and focus belongs back where the sidebar can still
   * take it rather than on a welcome screen that is not being shown.
   */
  async function forgetProject(projectId: string) {
    const wasOpen = projectId === activeProjectId;
    try {
      await removeProject(projectId);
      removeProjectReference(projectId);
      if (TERMINALS) stopProjectTerminals(projectId);
      setRemovingProject(undefined);
      setProjectMenu(undefined);
      if (!wasOpen) {
        // The `⋮` this was raised from went with its row, so focus is placed
        // on the surface that is still there rather than left on `<body>`.
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLElement>(".project-nav .project-link")
            ?.focus(),
        );
        return;
      }
      setSettingsSection(undefined);
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(".welcome-actions button")?.focus(),
      );
    } catch (error) {
      setError(normalizeError(error));
    }
  }

  /**
   * **Create**, pressed on either create surface.
   *
   * The write itself is `writeNewTicket`. This is the one question asked in
   * front of it: a draft composed over one project's board and submitted over
   * another's is not obviously meant for either, so it is put to the human
   * rather than resolved by whichever project happens to be active (LC-188).
   * The surface stays up behind the dialog, holding what was typed.
   */
  function submitNewTicket(
    request: Omit<CreateTicketRequest, "projectId">,
    options?: {
      openPanel?: boolean;
      keepOpen?: boolean;
      heldFiles?: AttachSource[];
    },
  ) {
    if (createProjectId !== undefined && createProjectId !== activeProjectId) {
      setPendingCreate({
        request,
        openPanel: options?.openPanel === true,
        keepOpen: options?.keepOpen === true,
        heldFiles: options?.heldFiles ?? [],
        fromProjectId: createProjectId,
      });
      return;
    }
    writeNewTicket(request, {
      openPanel: options?.openPanel === true,
      keepOpen: options?.keepOpen === true,
      heldFiles: options?.heldFiles ?? [],
    });
  }

  /**
   * Attaches the files a create surface held (LC-206, story 40), one at a
   * time, each against the hash the last one left. A file that is refused is
   * said in a toast and does not stop the others; the ticket is already
   * written, so nothing is rolled back.
   */
  async function attachHeldFiles(
    projectId: string,
    written: WriteResult,
    held: AttachSource[],
  ) {
    const key = written.ticket.key;
    let hash = written.ticket.contentHash;
    for (const source of held) {
      try {
        const attached = await attachSource(projectId, key, hash, source);
        applyLocalWrite(attached.written.ticket, attached.written.generation);
        hash = attached.written.ticket.contentHash;
      } catch (error) {
        useMutationStore.getState().raise({
          message: `${source.name} was not attached to ${key}. ${normalizeError(error).message}`,
          tone: "danger",
        });
      }
    }
  }

  /**
   * Creating never blocks on the disk write (`screen-specs.md:274-276`): the
   * card appears at once under a key guessed from the board, the surface closes,
   * and whatever key Rust allocated replaces the guess when the write lands.
   *
   * `openPanel` is full create's ending (`screen-specs.md:284-285`): the panel swaps
   * to view mode of **the real ticket**, so it can only open once the write has
   * returned a key — view mode reads the file, and there is no file to read
   * before then. The card is still optimistic, and focus rides it in the
   * meantime, so nothing waits and focus never lands on the floor.
   *
   * `keepOpen` is quick create's Create more loop (LC-201), and it is the exact
   * negation of the two things every other create does: the surface stays up,
   * and **focus does not follow the card** — neither optimistically nor when
   * the write returns. The second one is the whole reason this is a flag rather
   * than a caller's afterthought: `onWritten` fires when the disk answers,
   * which during a run is while the human is typing the next ticket's title,
   * and a create that stole the caret mid-word would read as dropped
   * keystrokes rather than as a focus bug.
   *
   * It always writes into the project on screen *now*, which is what makes the
   * question in `submitNewTicket` the only place the destination is decided.
   */
  function writeNewTicket(
    request: Omit<CreateTicketRequest, "projectId">,
    {
      openPanel,
      keepOpen,
      heldFiles = [],
    }: { openPanel: boolean; keepOpen: boolean; heldFiles?: AttachSource[] },
  ) {
    const projectId = activeProjectId;
    if (!projectId || !project) return;
    // Unreachable, and deliberately silent: both create surfaces disable their
    // own **Create** while the key is unknown and the confirm disables its own,
    // so refusing here has no user to tell. It stands as the last guard on the
    // thing that actually goes wrong — a guess of `KEY-1` against a board that
    // has not answered, taking a real ticket's seat through
    // `addProvisionalTicket`, which keys by key (LC-140, LC-188).
    if (!boardLoaded) return;
    const guessKey = provisionalTicketKey(project.key, tickets);
    if (!keepOpen) setCreateSurface(undefined);
    setCarriedDraft(undefined);

    void mutate({
      apply: () => {
        addProvisionalTicket(
          provisionalTicket(guessKey, request, new Date().toISOString()),
        );
        if (!keepOpen) focusCard(guessKey);
        return () => removeTicket(guessKey);
      },
      write: () => createTicket({ projectId, ...request }),
      onWritten: (written) => {
        removeTicket(guessKey);
        applyLocalWrite(written.ticket, written.generation);
        // A held file needs the ticket to exist, so it goes now — and the
        // panel opens after, so its first read already has the files.
        const attaching = attachHeldFiles(projectId, written, heldFiles);
        if (openPanel)
          void attaching.then(() => openTicket(written.ticket.key));
        else if (!keepOpen) focusCard(written.ticket.key);
      },
      toast: (written) => `${written.ticket.key} created`,
      // v0 has no ticket deletion (ADR 0004), so the inverse of a create is an
      // archive. The copy says so rather than implying the file went away.
      undo: (written) => ({
        path: written.ticket.relativePath,
        write: () =>
          editTicket({
            projectId,
            ticketKey: written.ticket.key,
            expectedHash: written.ticket.contentHash,
            edit: { archived: true },
          }),
        onWritten: (result) =>
          applyLocalWrite(result.ticket, result.generation),
        toast: () =>
          `${written.ticket.key} archived — v0 never deletes a ticket file`,
        review: handToPanel(written.ticket.key, { archived: true }),
      }),
      // The create itself sends no hash, so it cannot conflict; its inverse can.
      failure: (error) => `The ticket could not be created. ${error.message}`,
    });
  }

  /**
   * One edit to one ticket, raised outside the panel: the board's `P` menu, a
   * drop, an archive. All three are the same shape — show it now, write it, and
   * offer the inverse — so they are built here rather than written out three
   * times with three chances to disagree about the hash or the conflict offer.
   *
   * The inverse is an ordinary mutation with no `undo` of its own, which is the
   * scope `data-requirements.md:121` sets: the inverse of the last mutation, not
   * a history stack. `Mutation.undo` returning a `Mutation` is what enforces it,
   * and this must not be tempted into recursing to build the inverse.
   *
   * The panel's own edits do not come through here: `save()` in `TicketPanel`
   * carries a conflict banner, a draft, and a reload this knows nothing about.
   */
  function editMutation(options: {
    /** Captured by the caller, because a mutation outlives its render. */
    projectId: string;
    ticket: IndexedTicket;
    /** How the row reads before the write returns. */
    optimistic: Partial<IndexedTicket>;
    edit: TicketEdit;
    inverse: TicketEdit;
    /**
     * Other tickets this same gesture writes, written before the ticket itself.
     *
     * A drop into a group where nothing has a rank has to give the tickets
     * above it a place, or there is no position for the dragged one to take
     * (`ordering.ts`, LC-174). It is one thing the human did, so it is one
     * mutation: one disk-state indicator, one toast, one Undo — and a failure
     * part-way through puts back what it has already written rather than
     * leaving a group half-ordered.
     */
    backfill?: EditStep[];
    toast: string;
    inverseToast: string;
    failure?: (error: AppError) => string;
  }): Mutation {
    const { projectId, ticket } = options;
    // The backfill first and the dragged ticket last, so its receipt is the one
    // the toast, the indicator and the Undo are all built from. The ordinary
    // edit is this list of one, which is what keeps a single path.
    const steps: EditStep[] = [
      ...(options.backfill ?? []),
      {
        ticket,
        optimistic: options.optimistic,
        edit: options.edit,
        inverse: options.inverse,
      },
    ];

    /** What each step's forward write left on disk, for the inverse to send. */
    let landed: WriteResult[] = [];

    /** One step, written and shown. The row reads as the disk does afterwards. */
    const send = (step: EditStep, expectedHash: string, going: Direction) =>
      editTicket({
        projectId,
        ticketKey: step.ticket.key,
        expectedHash,
        edit: going === "make" ? step.edit : step.inverse,
      }).then((result) => {
        applyLocalWrite(result.ticket, result.generation);
        return result;
      });

    /**
     * One pass over the gesture: every ticket in order, reporting the last
     * one's receipt. `going` is which of each step's two edits is being sent,
     * and the other one is what unwinds a pass that failed part-way.
     */
    const pass =
      (hash: (step: EditStep, index: number) => string, going: Direction) =>
      async (): Promise<WriteResult> => {
        const done: WriteResult[] = [];
        try {
          for (const [index, step] of steps.entries()) {
            done.push(await send(step, hash(step, index), going));
          }
        } catch (error) {
          // Best effort, and in reverse: half a gesture on disk is a position
          // nobody chose, and worse than the failure the human is about to be
          // told about. What will not go back is left to the watcher to report.
          for (let index = done.length - 1; index >= 0; index -= 1) {
            await send(
              steps[index],
              done[index].ticket.contentHash,
              going === "make" ? "take back" : "make",
            ).catch(() => {});
          }
          throw error;
        }
        if (going === "make") landed = done;
        return done[done.length - 1];
      };

    return {
      path: ticket.relativePath,
      // The row shows the change at once; a failed write puts it back exactly as
      // it was read.
      apply: () => {
        for (const step of steps) {
          applyLocalWrite({ ...step.ticket, ...step.optimistic }, generation);
        }
        return () => {
          for (const step of steps) applyLocalWrite(step.ticket, generation);
        };
      },
      write: pass((step) => step.ticket.contentHash, "make"),
      onWritten: (result) => applyLocalWrite(result.ticket, result.generation),
      toast: () => options.toast,
      undo: (result) => ({
        path: result.ticket.relativePath,
        // The hash each step's own first write left, so the inverse is not
        // refused as stale by its own predecessor.
        write: pass(
          (step, index) => landed[index].ticket.contentHash,
          "take back",
        ),
        onWritten: (undone) =>
          applyLocalWrite(undone.ticket, undone.generation),
        toast: () => options.inverseToast,
        review: handToPanel(ticket.key, options.inverse),
      }),
      failure: options.failure,
      // A conflict here cannot reach the panel's banner while the write is in
      // flight — these writes outlive any panel — so the refused edit travels
      // to the panel instead, where it gets the same two-way choice a save made
      // in the panel would have got.
      review: handToPanel(ticket.key, options.edit),
    };
  }

  /**
   * The `P` menu on a focused card. The panel has `save()` over the same seam;
   * a card on the board is outside it, so this goes to `mutate()` directly.
   */
  function changePriority(ticket: IndexedTicket, next: TicketPriority) {
    const projectId = activeProjectId;
    if (!projectId || next === ticket.priority) return;

    void mutate(
      editMutation({
        projectId,
        ticket,
        optimistic: { priority: next },
        edit: { priority: next },
        inverse: { priority: ticket.priority },
        toast: `${ticket.key} → ${priorityLabel(next)}`,
        inverseToast: `${ticket.key} back to ${priorityLabel(ticket.priority)}`,
      }),
    );
  }

  /**
   * One of the four opt-in properties set from a card's context menu (LC-227),
   * or cleared — `undefined` here, `null` on the wire, which is the distinction
   * between an edit that omits a field and one that empties it.
   *
   * The panel writes the same four through `save()`; a card on a surface is
   * outside that seam, so this goes to `mutate()` directly, exactly as the
   * `P` menu's pick does. Both sentences come from `propertyToast`, so the two
   * paths cannot come to describe one write differently.
   */
  function changeProperty(
    ticket: IndexedTicket,
    property: TicketProperty,
    next: string | undefined,
  ) {
    const projectId = activeProjectId;
    const previous = ticket[property];
    if (!projectId || next === previous) return;

    void mutate(
      editMutation({
        projectId,
        ticket,
        optimistic: { [property]: next },
        edit: { [property]: next ?? null },
        inverse: { [property]: previous ?? null },
        toast: propertyToast(ticket.key, property, next),
        inverseToast: propertyToast(ticket.key, property, previous),
      }),
    );
  }

  function changeStatus(ticket: IndexedTicket, next: TicketStatus) {
    const projectId = activeProjectId;
    if (!projectId || next === ticket.status) return;
    void mutate(
      editMutation({
        projectId,
        ticket,
        optimistic: { status: next },
        edit: { status: next },
        inverse: { status: ticket.status },
        toast: `${ticket.key} → ${statusLabel(next)}`,
        inverseToast: `${ticket.key} status restored`,
      }),
    );
  }

  /**
   * A card let go somewhere else on the board: another column (LC-60), another
   * place in its own column (ADR 0003), or — in Manual — both at once, because a
   * card arriving in a column is given a place in it.
   *
   * One gesture, one mutation. The card's own status and rank are one edit —
   * two writes would be two files' worth of undo for one drop, and the card
   * would sit in the new column at the old rank in between. A drop that also
   * had to give the cards above it a place carries them in the same mutation
   * for the same reason (LC-174): the `backfill` is written first, so the card has
   * something to sit under, and one Undo takes the whole gesture back.
   *
   * The board allocates the ranks — LongClaw owns rank allocation in v0 — and
   * this writes them, the same way the `P` menu's pick is written.
   *
   * The inverse is what each card had, and a card that had no rank is put back
   * to having none: `TicketEdit.rank` takes `null` to clear the key. Nothing
   * else in the app ever sends that, because leaving Manual mode is a view
   * preference and must not rewrite a file.
   */
  function moveCard(ticket: IndexedTicket, move: TicketMove) {
    const projectId = activeProjectId;
    if (!projectId) return;
    // `TicketDocument::apply` refuses an edit that changes nothing, so a half
    // of the move that is already true is left out of it rather than sent.
    const status = move.status === ticket.status ? undefined : move.status;
    const rank = move.rank === ticket.rank ? undefined : move.rank;
    // The cards a place had to be made for. The surface names them by key; the
    // row that carries the hash a write is sent against is the store's, so it
    // is looked up here — and a key the store no longer holds is dropped rather
    // than written blind.
    const backfill = (move.backfill ?? []).flatMap<EditStep>((one) => {
      const row = tickets.find((held) => held.key === one.key);
      if (row?.state !== "indexed" || row.rank === one.rank) return [];
      return [
        {
          ticket: row,
          optimistic: { rank: one.rank },
          edit: { rank: one.rank },
          inverse: { rank: row.rank ?? null },
        },
      ];
    });
    if (status === undefined && rank === undefined && backfill.length === 0) {
      return;
    }
    // The same two fields either way: what the row shows at once, and what the
    // write carries. A `TicketEdit` is a `Partial<IndexedTicket>` in this much.
    const change = { ...(status && { status }), ...(rank && { rank }) };

    void mutate(
      editMutation({
        projectId,
        ticket,
        optimistic: change,
        edit: change,
        backfill,
        inverse: {
          ...(status && { status: ticket.status }),
          ...(rank && { rank: ticket.rank ?? null }),
        },
        // The column is the salient half when there is one: it is the change the
        // human will look for on the board, and the rank is where it landed.
        toast: status
          ? `${ticket.key} → ${statusLabel(status)}`
          : `${ticket.key} moved`,
        inverseToast: status
          ? `${ticket.key} back in ${statusLabel(ticket.status)}`
          : `${ticket.key} back where it was`,
        failure: (error) =>
          `${ticket.key} could not be moved. ${error.message}`,
      }),
    );
  }

  /**
   * Archive and unarchive (ADR 0004): a date in the frontmatter, never a move
   * and never a delete. It is raised here rather than through the panel's
   * `save()` because archiving closes the panel — the toast, its Undo, the
   * revert a failed write owes, and the conflict a stale hash would raise all
   * have to outlive the component that asked for them, and this one does.
   */
  function setArchived(ticket: IndexedTicket, archived: boolean) {
    const projectId = activeProjectId;
    // `TicketDocument::apply` refuses an edit that changes nothing.
    if (!projectId || archived === isArchived(ticket)) return;
    // Archiving hides the ticket, so the panel it was raised from goes with it;
    // unarchiving puts it back on the board and leaves the panel open
    // (`screen-specs.md:233-237`).
    // The docked panel is a panel it can be raised from too (LC-291a 3.4).
    // Beside a terminal, Board's panel goes only if it holds this ticket.
    if (archived) {
      if (ticket.key === dockedKey) setDockedKey(undefined);
      if (!selectedTerminal) {
        closeTicket();
        focusSurface();
      } else {
        if (ticket.key === selectedKey) closeTicket();
        terminalPane.current?.focus();
      }
    }

    void mutate(
      editMutation({
        projectId,
        ticket,
        // The card leaves the board now. The timestamp is a guess only until the
        // write returns with the one Rust actually recorded.
        optimistic: {
          archivedAt: archived ? new Date().toISOString() : undefined,
        },
        edit: { archived },
        // Genuinely clean, unlike undoing a create: the inverse of an archive is
        // an unarchive, and the file ends where it started.
        inverse: { archived: !archived },
        toast: `${ticket.key} ${archived ? "archived" : "unarchived"}`,
        inverseToast: `${ticket.key} ${archived ? "unarchived" : "archived"}`,
        failure: (error) =>
          `${ticket.key} could not be ${archived ? "archived" : "unarchived"}. ${error.message}`,
      }),
    );
  }

  /**
   * The context menu's Copy file path row (LC-222).
   *
   * A row carries the path its file has *inside the project*, which is the same
   * string for the same key in every project there has ever been. The folder is
   * what makes it a file, and the folder is App's — which is why this is here
   * and not on the surface that drew the row.
   *
   * The folder is a parameter rather than read off `project` here, so there is
   * no branch for a project that is not open: the surfaces that draw this row
   * are inside the render that has one, and a copy row that quietly did nothing
   * is the state `clipboard.ts` exists to refuse.
   */
  function copyTicketPath(rootPath: string, ticket: TicketRow) {
    void copyToClipboard(ticketPath(rootPath, ticket.relativePath), {
      done: "Path copied",
      failed: "Could not copy path",
    });
  }

  /** The archive row on both surfaces' context menus: whichever it is not. */
  function toggleArchived(ticket: IndexedTicket) {
    setArchived(ticket, !isArchived(ticket));
  }

  /* First launch is the whole window (`screen-specs.md:102`, D-10). The shell
     used to stay up around it: a 240px sidebar reading `No starred projects`
     and `No local projects` beside a screen whose entire subject is that there
     are none — the same statement twice, the second time in a form the user
     can do nothing with. The prototype's own renderer draws the line in the
     same place: `app.projects.length === 0 ? welcomeHTML() : shellHTML()`.

     Gated on the registry having been read, not on the list alone: `projects`
     is empty for the first frame of every launch, and without the gate every
     returning user would see this screen flash before their board arrived. A
     registry read that *failed* is not an empty registry, so it keeps the
     shell — that is the one surface that can show the error and still offer
     `Create project` and `Open folder`. */
  /* The one-time offer of the `longclaw` command (LC-233), on both shells.
     First launch is the launch most likely to be standing on the welcome
     screen, and first launch is the one this exists for — so an offer that
     only the board could raise would be an offer almost nobody is made. */
  const commandLineOffer = offeringCommandLine && commandLine && (
    <CommandLineOffer
      status={commandLine}
      onStatus={setCommandLine}
      onDismiss={(outcome) => {
        setOfferingCommandLine(false);
        // Answered, either way. Settings is where it lives from here.
        rememberCommandLinePrompted();
        // And the dismissal says so (LC-249a). It used to close in silence,
        // having quietly written the preference that stops it ever opening
        // again — the same silence a person got for succeeding. The way back
        // rides on the toast, because a first launch is standing on the welcome
        // screen and there is no gear menu on it yet.
        useMutationStore.getState().raise(
          outcome === "installed"
            ? { message: "longclaw is on your PATH.", tone: "default" }
            : {
                // Two spellings, because the way back is not in the same place
                // on the two shells. The pane lives inside a project's settings
                // — there is no panel to open without one, and no gear on the
                // welcome screen to open it from — so on first launch the
                // sentence names the one thing that has to happen first rather
                // than a place that is not there yet. Sending somebody to
                // `Settings › Command line` from a screen with no settings on
                // it is the offer closing in silence again, one sentence later.
                message: project
                  ? "Skipped. Settings › Command line has it whenever you want it."
                  : "Skipped. Open a project, and Settings › Command line has it.",
                tone: "default",
                // Only where it leads somewhere: an action that did nothing
                // would be worse than none.
                action: project
                  ? {
                      label: "Open settings",
                      run: () => setSettingsSection("commandLine"),
                    }
                  : undefined,
              },
        );
      }}
    />
  );

  if (registryRead && projects.length === 0) {
    return (
      <main className="welcome-shell">
        {error && <ErrorBanner error={error} />}
        <Welcome
          onChooseFolder={chooseCreateFolder}
          onCreate={(rootPath, draft) => void createProjectIn(rootPath, draft)}
          onOpen={chooseOpenProject}
        />
        {commandLineOffer}
        {/* The welcome screen raises no writes, and until LC-249a it raised no
            toasts either. It raises one now — the answer to the command-line
            offer, which is the one thing that happens on this screen — and a
            stack that is not mounted is a toast nobody sees. */}
        <ToastStack />
        {/* And the bar, here too (LC-257s). First launch is the highest-intent
            moment the product has and the one screen every other placement for
            this control was absent from — which was the argument for a bar the
            width of the window rather than a control inside one region of it.
            There is no settings panel to open without a project, so the update
            link is not drawn here; `update` is `undefined` on this screen for
            the same reason the gear is not. */}
        <StatusBar stars={stars} />
      </main>
    );
  }

  // The shell and the bar under it. The frame exists so the bar is not a grid
  // child of `.app-shell`: that grid is three columns of panels, and a fourth
  // in-flow child would auto-place into a row of its own beside them rather
  // than across the foot of the window (LC-257s).
  return (
    <div className="app-frame">
      <main
        className={classes(
          "app-shell",
          TERMINALS && "has-rail",
          showingDockedPanel && "has-docked-ticket",
        )}
      >
        {/* LC-291a 1.1: the rail replaces the Starred and Local sections below,
          as its own column of the shell. It is the Local list drawn narrow, so
          it is handed the same chords and the same move. */}
        {TERMINALS && (
          <ProjectRail
            projects={localProjects}
            activeProjectId={activeProjectId}
            chords={projectChords}
            onOpen={(id) => void loadProject(id)}
            onMove={(projectId, landing) =>
              moveWithin(localProjects, projectId, landing)
            }
            onCreateProject={() => setQuickCreateOpen(true)}
            onOpenFolder={openFolderOrOfferCreate}
            addRef={railAddButton}
          />
        )}
        <aside className={classes("side-panel", quickCreateOpen && "creating")}>
          {/* What the lockup used to be, answering a better question. The window's
            own title bar says LongClaw — `tauri.conf.json` sets the title and no
            `titleBarStyle`, so macOS draws the name above this panel whether or
            not the panel repeats it — and nothing up here said which project you
            were in. This does, with the path, the disk and the gear that only it
            has (`screen-specs.md` § Project identity, LC-239w).

            The owl is not deleted: `Welcome` still draws it at 52px. */}
          {project && (
            <header className="project-identity">
              <div className="identity-row">
                {/* The project's first letter, square. A circle is this design
                  language's shape for *people* — humans are circle avatars in
                  the timeline and the composer — and a project is not one. It
                  is decorative: the name it abbreviates is the next thing in
                  the row. Unreachable takes the row's warn triangle instead
                  (`screen-specs.md:74`), said in words below because a glyph is
                  never the only channel. */}
                <span
                  className={classes(
                    "project-tile",
                    !project.reachable && "unreachable",
                  )}
                  aria-hidden="true"
                >
                  {project.reachable ? projectInitial(project.name) : "⚠"}
                </span>
                {!project.reachable && (
                  <span className="visually-hidden">Unreachable</span>
                )}
                <div className="identity-text">
                  {/* The gear is *in* the name's row, so the width it takes comes
                    out of the name — which ellipsizes and can spare it — and
                    none of it out of the path below, which gets the column
                    whole. It rode above the row, out of flow, until the real
                    app showed what that cost: the path had to be held 30px
                    clear of a control that was not on its line. Still outside
                    the `project.reachable` guard, because settings holds
                    `Locate…`, the way back (LC-239w, keeping LC-223's rule). */}
                  <div className="identity-name">
                    <h1>{project.name}</h1>
                    {/* `aria-haspopup="menu"` and a real `aria-expanded`: what
                      the gear opens is a menu now (LC-208), which is a region
                      that stays part of the page under its trigger — the very
                      thing LC-125 removed the expanded state for when this
                      opened a dialog instead. The menu is what opens the
                      dialog.

                      No `small`. That class is a 24px labelled control with 9px
                      of side padding, and this is a 26px square with none: while
                      the gear lived in the content header the rule that says so
                      out-specified it two classes to one, and unscoping the rule
                      for the move left the two tied — so `.small`'s padding won
                      on source order and squeezed the 14px glyph to 6px. It
                      shipped, and it read as a dot. The class it never wanted is
                      gone and the rule is scoped to this row. */}
                    <button
                      tabIndex={0}
                      ref={settingsButton}
                      className={classes(
                        "ghost settings-button",
                        settingsMenuOpen && "open",
                      )}
                      aria-label="Project settings"
                      aria-haspopup="menu"
                      aria-expanded={settingsMenuOpen}
                      title="Project settings"
                      onClick={() => setSettingsMenuOpen(!settingsMenuOpen)}
                    >
                      <GearGlyph />
                    </button>
                  </div>
                  <PathChip path={project.rootPath} homePath={homePath} />
                </div>
              </div>
              {/* One disk-state line, riding with the path where
                `screen-specs.md` § Project identity puts it — and only while a
                write is in flight. The settled `✓ ticket.md` this used to end on
                is gone: under a path chip it read as a second, quieter path
                rather than as news, and it sat there for as long after every
                write as `SETTLED_MS` lasts. D-07's argument, one state further
                on — the `● watching` chip went because it said the same thing at
                every idle moment.

                The slot is reserved whether or not there is anything in it —
                `.identity-disk` in `styles.css` carries the reason and the
                arithmetic. `reading` is the one word here D-07 did not ask for:
                the design answers a load with a board skeleton
                (`states.md:45-52`) that is not built, so until LC-159 builds it
                this line is the only thing that says a read is in flight. */}
              <div className="identity-disk">
                {project.reachable && (
                  <WriteIndicator
                    reports="in-flight"
                    busy={
                      reconciling
                        ? "reconciling"
                        : loading
                          ? "reading"
                          : undefined
                    }
                  />
                )}
              </div>
            </header>
          )}
          {settingsMenuOpen && project && (
            <SettingsMenu
              project={project}
              themes={THEMES}
              appearance={appearance}
              anchor={settingsButton.current}
              onAppearance={setAppearance}
              onTheme={(theme) => void changeTheme(project, theme)}
              onOpenSection={(section) => {
                closeTicket();
                setDockedKey(undefined);
                setSettingsSection(section);
              }}
              // The board's own re-read (ADR 0006), which the menu is the
              // first surface to offer by hand: the watcher is what
              // normally keeps this current, and this is the way back
              // when a person has reason to doubt it.
              onReload={() => {
                void reconcileProject(project.id)
                  .then(applySnapshot)
                  .catch((error) => setError(normalizeError(error)));
              }}
              commandLineHint={commandLineHint(commandLine)}
              onClose={() => setSettingsMenuOpen(false)}
            />
          )}

          {/* With the flag on, the rail is the project list and this is the
            open project's own tabs (LC-291a 1.3). */}
          {TERMINALS && project && (
            <ProjectColumn
              projectName={project.name}
              unreachable={unreachable}
              onNewTerminal={newTerminal}
              terminals={terminalRows}
              selected={selectedTerminal}
              onSelect={selectTab}
              onRenameTerminal={renameTerminal}
              onMoveTerminal={moveTerminal}
              onCloseTerminal={requestClose}
              onRestartTerminal={restartTerminal}
              // Beside its terminal when the window can dock it; below the
              // floor the ticket opens on Board, as ⌘K opens one.
              onOpenTicket={(id, key) => {
                if (!canDock) {
                  openTicket(key);
                  return;
                }
                selectTab(id);
                openDockedTicket(key);
              }}
            />
          )}
          {!TERMINALS && (
            <nav className="project-nav" aria-label="Projects">
              <ProjectSection
                title="Starred"
                empty="No starred projects"
                chords={projectChords}
                projects={starredProjects}
                activeProjectId={activeProjectId}
                // The place a drop in **Starred** decides is a place in Local, and
                // `moveWithin` is what works it out: a starred row is the same row
                // pinned to the top, so it carries one number and that number is
                // its Local row's (LC-259y).
                onMove={(projectId, landing) =>
                  moveWithin(starredProjects, projectId, landing)
                }
                onOpen={(id) => void loadProject(id)}
                menuFor={projectMenu?.projectId}
                onMenu={(project, anchor) =>
                  setProjectMenu({ projectId: project.id, anchor })
                }
                onCloseMenu={() => setProjectMenu(undefined)}
              />
              <ProjectSection
                title="Local"
                empty="No local projects"
                chords={projectChords}
                projects={localProjects}
                activeProjectId={activeProjectId}
                onMove={(projectId, landing) =>
                  moveWithin(localProjects, projectId, landing)
                }
                onOpen={(id) => void loadProject(id)}
                menuFor={projectMenu?.projectId}
                onMenu={(project, anchor) =>
                  setProjectMenu({ projectId: project.id, anchor })
                }
                onCloseMenu={() => setProjectMenu(undefined)}
              />
            </nav>
          )}

          {/* The form is the panel's body while it is open, not a thing hanging
            off the pair — which is what the measurement forced. It is ~520px
            tall and the panel has 560px of content at the window's 620px
            `minHeight`, so under the pair it does not fit: a cap put the submit
            button below the fold of a nested scroller, and pinning the footer
            instead collapsed the list and still hung the button past the
            panel's bottom edge (LC-239w, prototype rounds 2–3).

            So the list goes while it is up — nothing about choosing a name
            needs the list of projects you are not in — and so does the pair,
            which also settles a `Create project` that was otherwise on screen
            twice: the form's filled submit, and the quieter toggle under it. */}
          {quickCreateOpen && (
            <div className="create-region">
              <CreateProjectForm
                // Remounted when the folder changes: the form reads it once, to
                // prefill the name and the key and to take the caret.
                key={quickCreateFolder ?? ""}
                className="quick-create"
                themes={THEMES}
                folder={quickCreateFolder}
                // Naming the step that is actually next. `Choose folder` is a
                // promise the fall-through has already kept.
                submitLabel={
                  quickCreateFolder === undefined
                    ? "Choose folder"
                    : "Create project"
                }
                onSubmit={(draft) =>
                  quickCreateFolder === undefined
                    ? void createProject(draft)
                    : void createProjectIn(quickCreateFolder, draft)
                }
                // The way out, now that the toggle that opened it is hidden. The
                // form already renders this slot; the sidebar is the first caller
                // to hand it one.
                backLabel="Cancel"
                onBack={() => {
                  closeQuickCreate();
                  railAddButton.current?.focus();
                }}
              />
            </div>
          )}

          {/* Pinned to the panel's foot, over a list that scrolls under it. LC-73
            moved this pair *up* because `.project-nav` had no `overflow-y`, so
            at the foot of a long list it left the window; the nav scrolls now,
            and `margin-top: auto` is a pin rather than a position in the flow,
            so at 25 projects the pair is exactly where it is at 5 (LC-239w).

            The hierarchy is unchanged and is still the point: `New ticket` is
            the app's primary and keeps the only filled accent on screen, so
            create is `secondary` and open is the quiet `ghost` beneath it
            (`components.md:49-53`).

            Appearance is an app preference, not project data, and the spec puts
            its 3-up segment in project settings (`screen-specs.md:345`), not
            here — the native `<select>` that used to sit above this line was the
            only OS chrome left in the sidebar (LC-72). Until the settings modal
            carries the segment (LC-127), the palette's `Toggle appearance`
            command is the control. */}
          {/* The rail's + tile carries this pair with the flag on (LC-291a 1.2). */}
          {!TERMINALS && (
            <div className="side-panel-footer">
              <section className="project-actions">
                {/* Open, not toggle. This was a toggle while the form rendered
                under it; the form is the panel's body now and this pair is
                `display: none` for as long as it is up, so the closing arm was
                a branch nothing could reach. The way out is the form's own
                `Cancel`. */}
                <button
                  tabIndex={0}
                  className="secondary"
                  onClick={() => setQuickCreateOpen(true)}
                >
                  Create project
                </button>
                <button
                  tabIndex={0}
                  className="ghost"
                  onClick={openFolderOrOfferCreate}
                >
                  Open folder
                </button>
              </section>
              {/* The version and the update news used to stand here, under the
              project actions (LC-256a). They are in the status bar now, at
              the foot of the window, because the star control needed a place
              that is always visible and this panel had no room for the pair:
              with an update waiting, `LongClaw 0.2.0` is the only flexible
              thing left in 216px and it wraps (LC-257s). The strings did not
              change — `UPDATE_COPY.footer` is still their one spelling — only
              their address did. */}
            </div>
          )}
        </aside>

        <section className="main-panel">
          {/* The code used to be the heading here, so an ordinary read-only
            folder announced itself as `permission denied` (V0-29). */}
          {/* Not while the project is unreachable: that state is one centered
            panel (`states.md:80-98`), and a banner over the top of it said the
            same thing twice — the second time in registry-speak (D-59). */}
          {error && !unreachable && <ErrorBanner error={error} />}

          {!project ? (
            /* Projects the registry has, none of them open — what removing the
             open one leaves behind while others remain. Nothing at all until
             the registry *has* answered: a welcome column drawn over an unread
             registry is a statement about projects nobody has counted, and it
             is replaced a frame later by the board it was standing in front
             of. */
            registryRead && (
              <Welcome
                onChooseFolder={chooseCreateFolder}
                onCreate={(rootPath, draft) =>
                  void createProjectIn(rootPath, draft)
                }
                onOpen={chooseOpenProject}
              />
            )
          ) : (
            <>
              {/* The board stays mounted while a terminal is the open tab, so
                its filter, scroll and open ticket are still there on the way
                back (LC-291a 3.4). `hidden` is display:none in the stylesheet:
                the attribute alone loses to this rule. */}
              <div
                className="board-tab"
                hidden={Boolean(TERMINALS && selectedTerminal)}
              >
                <>
                  {/* Controls, and nothing else (`screen-specs.md` § Content header,
                LC-239w). Everything that says *which project this is* moved to
                the side panel, which is where the question was already being
                asked and answered by the list.

                That makes LC-149's rule stronger rather than weaker. The row is
                one flex child now, so it has no seam to break at: it cannot wrap
                between halves, because there is no second half, and it cannot
                wrap inside the cluster, because `.toolbar-actions` is `nowrap`.
                What is left to defend is the overflow, and that is what the
                filter field's floor is for. The measured consequence is that the
                header is one row at 760px — the window's own `minWidth` — where
                it used to be two.

                The header belongs to the board, so it renders only when there is
                one: an unreachable project has no controls, and an empty 62px
                band with a hairline under it is a rule drawn across the top of
                the centred panel that state *is* (`states.md:80-98`). */}
                  {project.reachable && (
                    <header className="content-header">
                      <div className="toolbar-actions">
                        {/* `screen-specs.md:81-83` orders the content header:
                      filter field, then ordering control, then view segment,
                      then `New ticket`. (This cited `:47-48` until LC-239w,
                      which is the project-actions hierarchy and never said
                      anything about the header — stale on the day it was
                      typed, and the sort of thing `citations:check` pins but
                      cannot notice.) */}
                        {/* The chip is overlaid inside the field's right edge, as
                      the prototype draws it (`prototype.js:495-498`). It is
                      `aria-hidden` and paired with `aria-keyshortcuts` so the
                      field's accessible name stays "Filter tickets" rather
                      than becoming "Filter tickets ⌘F" (LC-71). */}
                        <div className="filter-wrap">
                          {/* The OS stays out of this field (LC-90). WebKit offered
                        its own saved-value popover under it — a native
                        dropdown inside a local-first app, which is both
                        off-brand and a small privacy surprise. Turning
                        autofill off is four attributes rather than one:
                        `autoComplete` is the request, `name` is what the
                        heuristics read when they ignore it, and the two
                        text-assist attributes are the same class of unasked-
                        for help over a query that is a substring, not prose.
                        The prototype's field carries two of the four
                        (`prototype.js:496`); a WebKit that ignores the
                        request is why the other two are here. */}
                          <input
                            ref={filterField}
                            className="input filter-field"
                            type="text"
                            name="longclaw-filter"
                            autoComplete="off"
                            autoCorrect="off"
                            spellCheck={false}
                            value={filterQuery}
                            aria-label="Filter tickets"
                            aria-keyshortcuts="Meta+F"
                            placeholder="Filter tickets"
                            onChange={(event) =>
                              setFilterQuery(event.target.value)
                            }
                          />
                          <kbd
                            className="kbd-chip filter-kbd"
                            aria-hidden="true"
                          >
                            ⌘F
                          </kbd>
                        </div>
                        <div className="ordering-control">
                          <span>Order</span>
                          <MenuButton
                            label="Order"
                            options={ORDERINGS}
                            value={ordering}
                            onPick={(next) =>
                              updateWorkspace({ ordering: next })
                            }
                          />
                        </div>
                        <ViewSegment view={view} onChange={setView} />
                        {DEV_CHROME && (
                          <button
                            tabIndex={0}
                            className="secondary"
                            onClick={() => {
                              if (!activeProjectId) return;
                              void rebuildIndex(activeProjectId)
                                .then(applySnapshot)
                                .catch((error) =>
                                  setError(normalizeError(error)),
                                );
                            }}
                          >
                            Rebuild index
                          </button>
                        )}
                        <button
                          tabIndex={0}
                          className="primary"
                          aria-keyshortcuts="C"
                          onClick={() => setCreateSurface("quick")}
                        >
                          New ticket
                          <kbd aria-hidden="true">C</kbd>
                        </button>
                      </div>
                    </header>
                  )}

                  {!project.reachable ? (
                    <UnreachableProject
                      project={project}
                      removeTerminals={removalTerminals(project.id)}
                      onLocate={() => void relocateActiveProject(project.id)}
                      onRemove={() => void forgetProject(project.id)}
                    />
                  ) : (
                    // The no-match state is the one thing that stands *instead of*
                    // the surfaces rather than above them, so the workspace becomes
                    // the column it is centred in (LC-91).
                    <section
                      className={classes(
                        "workspace",
                        showNoMatches && "workspace-state",
                      )}
                    >
                      {showNoMatches && (
                        <NoMatches
                          query={filterQuery}
                          unreadable={unreadableShown}
                          onClear={clearFilter}
                        />
                      )}
                      {view === "board" ? (
                        <Board
                          tickets={visibleTickets}
                          // What the surface draws is narrowed; what a drop is
                          // decided over is not (LC-187, `ticketMove.ts`).
                          unfiltered={tickets}
                          selectedKey={selectedKey}
                          marks={externalMarks}
                          labels={project.labels}
                          properties={project.properties}
                          ordering={ordering}
                          // Six empty columns beside a "No matches" panel is the
                          // empty board the designed state exists to replace — but a
                          // project with no tickets *is* the scaffold plus the guide,
                          // so this stands down for the query and not for the state
                          // that owns the columns it would remove (D-20/LC-86).
                          scaffold={!showNoMatches}
                          now={now}
                          focusRequest={cardFocus}
                          onSelect={openTicket}
                          terminalMenu={TERMINALS ? terminalMenuFor : undefined}
                          onChangePriority={changePriority}
                          onChangeStatus={changeStatus}
                          // The context menu's property submenus, which no surface
                          // can write and only one of which stays inside the menu
                          // (LC-227).
                          onChangeProperty={changeProperty}
                          // The context menu's two rows that are App's to answer: one
                          // writes, and one needs the project folder a surface has
                          // never been told (LC-222).
                          onArchive={toggleArchived}
                          onCopyPath={(ticket) =>
                            copyTicketPath(project.rootPath, ticket)
                          }
                          onMoveTicket={moveCard}
                          // A column's `+` is the same quick create `C` opens,
                          // arriving with the column it was pressed in already
                          // chosen (`keyboard-focus-map.md:48`).
                          onCreateInStatus={(status) => {
                            // A whole draft, empty but for the column: "nothing
                            // typed yet" is `""`, `[]` and `{}` rather than absent,
                            // which is what keeps one shape between the preseed and
                            // the draft the door carries back.
                            setCarriedDraft({
                              title: "",
                              description: "",
                              status,
                              priority: "none",
                              labels: [],
                              properties: {},
                            });
                            setCreateSurface("quick");
                          }}
                          onCreateFirst={guide}
                        />
                      ) : (
                        // Both surfaces are projections of the same store state
                        // and hold no rows of their own, which is what makes them
                        // agree after an app edit, a file edit, a restart, or a
                        // rebuild — and now after a query.
                        <IssueList
                          tickets={visibleTickets}
                          unfiltered={tickets}
                          selectedKey={selectedKey}
                          marks={externalMarks}
                          labels={project.labels}
                          // Nothing on a list row draws one yet; the row's own
                          // context menu offers all four (LC-227).
                          properties={project.properties}
                          ordering={ordering}
                          now={now}
                          focusRequest={cardFocus}
                          onSelect={openTicket}
                          terminalMenu={TERMINALS ? terminalMenuFor : undefined}
                          onChangePriority={changePriority}
                          onChangeStatus={changeStatus}
                          onChangeProperty={changeProperty}
                          onArchive={toggleArchived}
                          onCopyPath={(ticket) =>
                            copyTicketPath(project.rootPath, ticket)
                          }
                          // The same move the board raises, because the same gesture
                          // means the same thing on both projections (`ticketMove.ts`).
                          onMoveTicket={moveCard}
                          onCreateFirst={guide}
                        />
                      )}
                    </section>
                  )}
                </>
              </div>
              {TERMINALS && TerminalPane && (
                <div className="terminal-dock" hidden={!selectedTerminal}>
                  <div className="terminal-tab">
                    {selectedTerminal && (
                      <TerminalHeader
                        key={selectedTerminal}
                        id={selectedTerminal}
                        name={selectedRow?.name ?? UNNAMED}
                        automatic={selectedRow?.automatic ?? UNNAMED}
                        state={selectedRow?.state ?? terminalState(undefined)}
                        ticketKey={selectedRow?.ticket}
                        nameBase={selectedRow?.base}
                        showTicketChip={canDock}
                        onRename={renameTerminal}
                        onOpenTicket={(key) => openDockedTicket(key)}
                        onClose={requestClose}
                      />
                    )}
                    {terminalRows.map((row) => (
                      <div
                        key={row.id}
                        className="terminal-stage"
                        hidden={row.id !== selectedTerminal}
                      >
                        <TerminalBanner
                          dead={
                            row.state.kind === "exited" &&
                            Boolean(row.state.dead)
                          }
                          reconnecting={
                            reattaching.has(row.id) || lostIds.has(row.id)
                          }
                          stopped={row.state.kind === "stopped"}
                          renewed={renewedIds.has(row.id)}
                          onClose={() => requestClose(row.id)}
                          onRestart={() => void restartTerminal(row.id)}
                          // The host's log explains a crash, not a shell
                          // that could not be started again (4.2).
                          onShowLog={
                            unstartedIds.has(row.id) ? undefined : showLog
                          }
                          onDismiss={() => {
                            renewed.change([], [row.id]);
                            terminalPane.current?.focus();
                          }}
                        />
                        {reattaching.has(row.id) ? (
                          // Attached once the host has said it still holds
                          // this shell (4.1).
                          <div className="terminal-pane" />
                        ) : (
                          <Suspense fallback={null}>
                            <TerminalPane
                              // A pane whose host handed over attaches anew.
                              key={reattached[row.id] ?? 0}
                              id={row.id}
                              ref={
                                row.id === selectedTerminal
                                  ? terminalPane
                                  : undefined
                              }
                              name={row.name}
                              active={row.id === selectedTerminal}
                              onError={setError}
                              onClose={requestClose}
                              // A dead shell has no folder to start a new one
                              // in, so Return in it does nothing (3.9).
                              onRestart={
                                row.state.kind === "exited" && row.state.dead
                                  ? undefined
                                  : restartLive
                              }
                              onLost={paneLost}
                              // Never attached to a shell the host does not
                              // hold (4.2), whichever way the pane mounts.
                              hostless={hostlessIds.has(row.id)}
                            />
                          </Suspense>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Create mode takes the panel's place rather than stacking on it: they
          are the same surface in two modes, not two overlays. */}
        {project &&
          activeProjectId &&
          project.reachable &&
          createSurface !== "full" &&
          panels.map(({ mode, key: panelKey, hidden }) => {
            const panelRow = tickets.find((ticket) => ticket.key === panelKey);
            const docked = mode === "dock";
            return (
              <TicketPanel
                key={mode}
                docked={docked}
                hidden={hidden}
                projectId={activeProjectId}
                ticketKey={panelKey}
                // Abbreviated the same way the header's own chip is, so the two
                // places the app writes this path agree on how it looks.
                projectPath={tildeAbbreviate(project.rootPath, homePath)}
                labels={project.labels}
                properties={project.properties}
                mark={externalMarks[panelKey]}
                reloadSignal={docked ? dockReload : panelReload}
                removedSignal={docked ? dockRemoved : panelRemoved}
                heldConflict={
                  heldConflict?.ticketKey === panelKey
                    ? heldConflict
                    : undefined
                }
                now={now}
                today={today}
                archived={panelRow?.state === "indexed" && isArchived(panelRow)}
                // The file the row the card was drawn from names, so one the board
                // already knows will not parse opens as the raw-file modal rather
                // than as a panel that turns into one — and the modal has a path to
                // title itself with before the read comes back (LC-134).
                degradedPath={
                  panelRow?.state === "degraded"
                    ? panelRow.relativePath
                    : undefined
                }
                shortcutsActive={
                  !hidden &&
                  !paletteOpen &&
                  !settingsOpen &&
                  createSurface === undefined
                }
                // Its own gate, not `S`/`P`'s: ⌘L follows the tab switch's rule.
                dockCloseActive={docked && !hidden && !appLayerOpen}
                terminalMenu={TERMINALS ? terminalMenuFor(panelKey) : undefined}
                focusOnOpen={docked ? dockTakesFocus : true}
                onClose={() =>
                  docked ? closeDockedTicket() : closeTicket(panelKey)
                }
                onArchive={(archived) => {
                  if (panelRow?.state === "indexed")
                    setArchived(panelRow, archived);
                }}
                onWrite={(result) =>
                  applyLocalWrite(result.ticket, result.generation)
                }
                // A file that parses again leaves the index holding a degraded row
                // the watcher may not correct for a while, so the one surface that
                // knows it is stale asks for the truth (ADR 0006). The whole
                // project rather than the ticket: a file that would not parse had
                // no row to replace, and the snapshot is the app's one way to get
                // one back.
                onReparsed={() => {
                  void reconcileProject(activeProjectId)
                    .then(applySnapshot)
                    .catch((error) => setError(normalizeError(error)));
                }}
                onError={setError}
              />
            );
          })}

        {/* Settings sits beside the board as the shell's third grid column
          (LC-223, the prototype's arrangement) — the board stays live so a
          preset can be tried against it. The right edge holds one record at a
          time, so every opener closes the ticket panel first — and the panel
          stays mounted over an unreachable project, which is one of the two
          screens that needs `Locate…` most. */}
        {project && settingsSection !== undefined && (
          <ProjectSettings
            project={project}
            hasTickets={tickets.length > 0}
            // Off the rows rather than the project file, which is what makes the
            // count available while the property is off (LC-227).
            propertyCounts={propertyCounts(tickets)}
            appearance={appearance}
            themes={THEMES}
            section={settingsSection}
            onSection={setSettingsSection}
            // The pane is offered whether or not the read landed: a host that
            // answers no commands has no CLI to install, which is exactly what
            // `unavailable` says (LC-233).
            commandLine={commandLine ?? UNREAD_COMMAND_LINE}
            update={update ?? UNREAD_UPDATE_STATUS}
            onUpdate={setUpdate}
            onCommandLine={setCommandLine}
            onAppearance={setAppearance}
            onRename={(name) => void renameProject(name)}
            onTheme={(theme) => void changeTheme(project, theme)}
            onLocate={() => void relocateActiveProject(project.id)}
            onRemove={() => void forgetProject(project.id)}
            removeTerminals={removalTerminals(project.id)}
            onWrite={(message, write) =>
              writeProjectFile({ message, write, onWritten: upsertProject })
            }
            onClose={closeSettings}
          />
        )}

        {/* The side panel's own settings reach (LC-208). It is built here rather
          than inside `ProjectSection` so that one menu is open at a time across
          both sections, and so its rows can reach `App`'s writes without the
          list having to carry six more props per row. */}
        {/* Read fresh on every render, so the menu's own writes are visible in
          it. A project removed while its menu is up takes the menu with it,
          which is the same answer by the same route. */}
        {menuProject && projectMenu && (
          <ProjectMenu
            project={menuProject}
            themes={THEMES}
            appearance={appearance}
            anchor={projectMenu.anchor}
            onAppearance={setAppearance}
            // The row's own project, which may not be the open one — a preset is
            // visible from the sidebar without switching, since every row's dot
            // carries its project's own theme.
            onTheme={(theme) => void changeTheme(menuProject, theme)}
            // A section, on the other hand, is about a project you are looking
            // at: the panel shows the open project, so the row opens first and
            // the section lands on it.
            onOpenSection={(section) => {
              if (menuProject.id !== activeProjectId)
                void loadProject(menuProject.id);
              closeTicket();
              setDockedKey(undefined);
              setSettingsSection(section);
            }}
            onStar={() => void toggleStar(menuProject)}
            onRemove={() => setRemovingProject(menuProject)}
            onClose={() => setProjectMenu(undefined)}
          />
        )}

        {/* The `⋮` menu's removal, behind the confirm that names the path and
          repeats the guarantee — the same one settings and the unreachable
          screen raise (LC-144). */}
        {removingProject && (
          <RemoveProjectConfirm
            project={removingProject}
            terminals={removalTerminals(removingProject.id)}
            onCancel={() => setRemovingProject(undefined)}
            onConfirm={() => void forgetProject(removingProject.id)}
          />
        )}

        {/* ⌘W on a terminal running anything, and ⌥⌘Q with anything running
          (LC-291a 3.6, review of scene E). */}
        {TERMINALS && closing && (
          <CloseTerminalConfirm
            name={closing.name}
            onCancel={() => cancelClose(closing.id)}
            onConfirm={() => {
              setClosing(undefined);
              finishClose(closing.id);
            }}
          />
        )}
        {TERMINALS && quitStop && (
          <QuitAndStopConfirm
            lines={quitStop.lines}
            more={quitStop.more}
            stopping={quitStop.stopping}
            onCancel={() => setQuitStop(undefined)}
            onConfirm={() => {
              setQuitStop({ ...quitStop, stopping: true });
              void quitAndStopTerminals().catch((error) => {
                setQuitStop(undefined);
                setError(normalizeError(error));
              });
            }}
          />
        )}

        {commandLineOffer}

        {/* Both create surfaces are gated on the folder answering. Nothing is
          creatable on an unreachable project (`states.md:80-98`): the key would
          be guessed from a board with no rows, so the next create offered
          `LC-1` — a collision waiting for the folder to come back (LC-140). */}
        {project &&
          activeProjectId &&
          !unreachable &&
          createSurface === "quick" && (
            <QuickCreate
              projectName={project.name}
              projectTheme={project.theme}
              provisionalKey={nextKey}
              labels={project.labels}
              properties={project.properties}
              today={today}
              onDefineLabel={defineLabel}
              initialStatus={carriedDraft?.status}
              initialPriority={carriedDraft?.priority}
              initialProperties={carriedDraft?.properties}
              onCancel={closeCreateSurface}
              onCreate={(request, { createMore, heldFiles }) =>
                submitNewTicket(request, { keepOpen: createMore, heldFiles })
              }
              onOpenFullEditor={(draft) => {
                setCarriedDraft(draft);
                setCreateSurface("full");
              }}
            />
          )}

        {project &&
          activeProjectId &&
          !unreachable &&
          createSurface === "full" && (
            <CreatePanel
              provisionalKey={nextKey}
              labels={project.labels}
              properties={project.properties}
              today={today}
              onDefineLabel={defineLabel}
              initialDraft={carriedDraft}
              onCancel={closeCreateSurface}
              onCreate={(request, heldFiles) =>
                submitNewTicket(request, { openPanel: true, heldFiles })
              }
            />
          )}

        {/* Over the create surface rather than instead of it: the draft behind
          this is still the answer if the question is cancelled (LC-188). */}
        {pendingCreate && project && createSurface !== undefined && (
          <ConfirmDialog
            title="The active project changed"
            body={
              <>
                <p>
                  This ticket was started in{" "}
                  <strong>{projectName(pendingCreate.fromProjectId)}</strong>,
                  and <strong>{project.name}</strong> is the project on screen
                  now. Create it in <strong>{project.name}</strong>?
                </p>
                {/* No "still opening" branch to write here: **Create** is
                  disabled on both surfaces until the board answers, so a
                  project with no key to offer cannot raise this dialog. */}
                <p>
                  It lands in <code>{project.rootPath}</code> as{" "}
                  <code>{nextKey}</code>, the next key free in this project.
                </p>
              </>
            }
            confirmLabel={`Create in ${project.name}`}
            // Nothing is destroyed either way: this asks where a write goes.
            confirmTone="primary"
            onConfirm={() => {
              const held = pendingCreate;
              setPendingCreate(undefined);
              writeNewTicket(held.request, {
                openPanel: held.openPanel,
                keepOpen: held.keepOpen,
                heldFiles: held.heldFiles,
              });
            }}
            onCancel={() => setPendingCreate(undefined)}
          />
        )}

        {paletteOpen && project && (
          <CommandPalette
            onNewTerminal={
              TERMINALS
                ? () => {
                    dismissPalette();
                    newTerminal();
                  }
                : undefined
            }
            ticketTerminals={
              TERMINALS && commandTarget
                ? {
                    key: commandTarget.key,
                    terminals: ticketTerminals(commandTarget.key),
                    onNew: () => {
                      dismissPalette();
                      newTicketTerminal(commandTarget.key);
                    },
                    onOpen: (id) => {
                      dismissPalette();
                      openTicketTerminal(id);
                    },
                  }
                : undefined
            }
            onClearTerminal={
              selectedTerminal
                ? () => {
                    dismissPalette();
                    terminalPane.current?.clear();
                    terminalPane.current?.focus();
                  }
                : undefined
            }
            tabs={
              TERMINALS
                ? [
                    {
                      id: "board",
                      name: "Board",
                      current: selectedTerminal === undefined,
                      kind: "board",
                    },
                    ...terminalRows.map((row) => ({
                      id: row.id,
                      name: row.name,
                      current: row.id === selectedTerminal,
                      kind: "terminal" as const,
                    })),
                  ]
                : undefined
            }
            onSelectTab={(id) => {
              dismissPalette();
              if (id === "board") {
                selectTab(undefined);
                // The palette was the layer. Closing it returns to the board
                // (`keyboard-focus-map.md:16-18`), not to body.
                focusSurface();
                return;
              }
              selectTab(id);
              requestAnimationFrame(() => terminalPane.current?.focus());
            }}
            project={project}
            ticket={commandTarget}
            // The project's rows, not the filtered ones: a key is what you type
            // to reach a ticket the surface behind the palette is not showing.
            tickets={tickets}
            projects={localProjects}
            appearance={appearance}
            themes={THEMES}
            ordering={ordering}
            onClose={closePalette}
            // Both of these hand focus somewhere specific — the new card, the
            // panel — so they dismiss the palette without the focus return
            // `closePalette` owes an ordinary close.
            onCreate={() => {
              dismissPalette();
              setCreateSurface("quick");
            }}
            onOpenTicket={(key) => {
              dismissPalette();
              openTicket(key);
            }}
            onProject={(projectId) => void loadProject(projectId)}
            onChangeStatus={(next) => {
              if (commandTarget) changeStatus(commandTarget, next);
            }}
            onChangePriority={(next) => {
              if (commandTarget) changePriority(commandTarget, next);
            }}
            // The rail has no Starred, so the palette offers no star (LC-291a
            // 1.2). The field stays in the registry, ignored rather than deleted.
            onToggleStar={
              TERMINALS ? undefined : () => void toggleStar(project)
            }
            onToggleAppearance={() =>
              setAppearance(
                appearance === "system"
                  ? "light"
                  : appearance === "light"
                    ? "dark"
                    : "system",
              )
            }
            onTheme={(theme) => void changeTheme(project, theme)}
            onView={(next) => setView(next)}
            view={view}
            onArchive={() => {
              if (commandTarget)
                setArchived(commandTarget, !isArchived(commandTarget));
            }}
            onOrdering={(next) => updateWorkspace({ ordering: next })}
            today={today}
            onChangeProperty={(property, next) => {
              if (commandTarget) changeProperty(commandTarget, property, next);
            }}
            searchResults={paletteSearchResults}
            onSearch={(query) => {
              if (!activeProjectId) return;
              void searchTickets(activeProjectId, query)
                .then((result) => setPaletteSearchResults(result.tickets))
                .catch((error) => setError(normalizeError(error)));
            }}
          />
        )}

        <ToastStack />
      </main>
      {/* Last in the DOM, so it is last in the tab order: the bar's controls
          come after the header's, which is what `keyboard-focus-map.md` § The
          status bar records. */}
      <StatusBar
        update={update}
        stars={stars}
        onUpdate={(opener) => {
          // The opener, so `Esc` comes back here rather than to the gear a
          // reader never touched — the same contract the footer link had.
          settingsOpener.current = opener;
          setSettingsSection("updates");
        }}
      />
    </div>
  );
}

/**
 * The Board | List segment in the content header (`screen-specs.md:83`). A pair
 * of buttons rather than a radio group: each one is a place to go, and `pressed`
 * is what says which one you are standing in.
 *
 * Mark then word, as the prototype draws it (`prototype.js:503-504`). The words
 * alone is what shipped, and it made the one control that says which surface you
 * are looking at the one control with nothing to recognise it by at a glance.
 */
function ViewSegment(props: {
  view: ViewMode;
  onChange: (view: ViewMode) => void;
}) {
  return (
    <div className="view-segment" role="group" aria-label="View">
      {(["board", "list"] as const).map((id) => (
        <button
          tabIndex={0}
          key={id}
          className={props.view === id ? "selected" : ""}
          aria-pressed={props.view === id}
          onClick={() => props.onChange(id)}
        >
          <ViewGlyph view={id} />
          {id === "board" ? "Board" : "List"}
        </button>
      ))}
    </div>
  );
}

/**
 * The project path as a chip (`screen-specs.md` § Project identity, D-06): mono
 * 10.5px in the side panel's identity block, elided in the middle, and a click
 * that copies the full path and says so with a toast. The bare wrapping
 * `<code>` it replaces consumed two lines for a long path; this one never does.
 *
 * **Elided in the middle, not at the tail** (LC-239w). A tail ellipsis keeps
 * `~/Developer/…`, which is the same on every path in this app; the end is the
 * folder that identifies the project, so that is the half kept whole. Which is
 * why the two halves are two spans: the box decides where the cut falls, at
 * whatever width the panel currently is, and only the head may be cut. There
 * was a character cap here instead until round 5, and it could only ever be
 * right about one of the panel's two widths — `pathDisplay.ts` carries the six
 * derivations of it that were wrong.
 *
 * No folder glyph. It costs 19px of a box that is 145px at its narrowest —
 * three characters of path — and the row it would lead is already led by the
 * project tile.
 * The display text is tilde-abbreviated; the clipboard and `title` keep the
 * full path.
 */
function PathChip(props: { path: string; homePath: string | null }) {
  // Two spans, because the ellipsis is the box's decision and not this
  // component's: the head shrinks and ellipsizes when the panel is too narrow
  // for the whole path, and the tail — the folder that identifies the project —
  // is never the part that gives.
  const shown = splitPath(tildeAbbreviate(props.path, props.homePath));
  const copy = useCallback(
    () =>
      copyToClipboard(props.path, {
        done: "Path copied",
        failed: "Could not copy path",
      }),
    [props.path],
  );
  return (
    <button
      tabIndex={0}
      className="path-chip"
      aria-label={`Copy path — ${props.path}`}
      title={props.path}
      onClick={() => void copy()}
    >
      <span className="txt">
        <span className="head">{shown.head}</span>
        <span className="tail">{shown.tail}</span>
      </span>
    </button>
  );
}

/**
 * What a moved row says out loud, and the only thing that does.
 *
 * The toast stack is a live region (`WriteFeedback.tsx`), so this is the
 * announcement as well as the acknowledgement — a row going from third to first
 * with nothing said is a change a screen reader never hears.
 *
 * It names the number rather than the neighbour, because the number is what the
 * row now advertises and what `⌘n` will open. Crossing the ninth place is the
 * case this exists for: nine chords and any number of projects, so a row landing
 * tenth has none and a row landing in the top nine has one, and a sentence that
 * only said "moved" would leave that to be discovered by pressing a key.
 */
function movedMessage(name: string, landed: ProjectLanding) {
  const chord =
    landed.position <= PROJECT_CHORD_COUNT
      ? `⌘${landed.position}`
      : "no shortcut";
  return `Moved ${name} to ${landed.position} of ${landed.order.length} · ${chord}`;
}

function ProjectSection(props: {
  title: string;
  empty: string;
  projects: ProjectReference[];
  activeProjectId?: string;
  onOpen: (projectId: string) => void;
  /** The row's `⋮`, handed the project and the button to hang the menu off. */
  onMenu: (project: ProjectReference, anchor: HTMLElement) => void;
  /** The same `⋮` pressed again, which takes its own menu back down. */
  onCloseMenu: () => void;
  /** Which row's menu is up, so its `⋮` can hold the pressed state. */
  menuFor?: string;
  /**
   * Each project's `⌘n`, by id, for the rows that have one (LC-230). Both
   * sections are handed the same map: a Starred row is the same project pinned
   * to the top, so it shows the same key rather than none.
   */
  chords: ReadonlyMap<string, number>;
  /**
   * Where a row was let go, as an index into **this section** with the moving
   * row taken out. The section reports the gesture and `moveWithin` decides
   * what it means, because what it means is a place in Local and this section
   * may be drawing only some of it (LC-260j).
   */
  onMove: (projectId: string, landing: number) => void;
}) {
  // The five handlers below are the **third** copy of this wiring —
  // `TicketPanel.tsx` and `CreatePanel.tsx` hold the other two, comments
  // included. The repo's split puts the decision in a module and lets each
  // surface own its pointer, so the halves that differ are real: the row
  // selector, what a row's id is, and what a landing means. The halves that do
  // not differ are five of them, and a third copy is where that stops being a
  // pattern and starts being duplication. A `useRowDrag({ rowSelector, idAt,
  // length, onMove })` would collapse all three; it is not done here because
  // the other two surfaces are not this ticket's to move, and is LC-263v.
  const [dragId, setDragId] = useState<string>();
  const [dropGap, setDropGap] = useState<number>();
  /** One row has nowhere to go, and nothing to be let go between. */
  const reorderable = props.projects.length > 1;

  /** Which row an event happened on, by the id its element carries. */
  function rowIndexAt(target: EventTarget | null): number {
    const row = (target as HTMLElement | null)?.closest?.(".project-row");
    const id = (row as HTMLElement | null)?.dataset.projectId;
    return id === undefined
      ? -1
      : props.projects.findIndex((project) => project.id === id);
  }

  function pickUpRow(event: DragEvent<HTMLElement>) {
    const index = rowIndexAt(event.target);
    if (!reorderable || index < 0) return;
    // WebKit will not start a drag with an empty data transfer (`dragging.ts`).
    event.dataTransfer?.setData("text/plain", props.projects[index].id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    setDragId(props.projects[index].id);
  }

  function overRow(event: DragEvent<HTMLElement>) {
    // A row picked up in the other section is not one this one may place: a
    // drag between Starred and Local would be starring by gesture, and starring
    // is a control. Nothing accepts it, so the row goes back where it was.
    if (dragId === undefined) return;
    const gap = gapUnder(event, rowIndexAt, ".project-row");
    if (gap === undefined) return;
    // Without this the drop never fires: the default is "this is not a target".
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    // `dragover` fires many times a second over the same gap, and an unchanged
    // number is a render React can skip.
    setDropGap((current) => (current === gap ? current : gap));
  }

  function dropRow(event: DragEvent<HTMLElement>) {
    const gap = gapUnder(event, rowIndexAt, ".project-row");
    const moving = dragId;
    const from = props.projects.findIndex((project) => project.id === moving);
    endDrag();
    if (gap === undefined || from < 0 || moving === undefined) return;
    event.preventDefault();
    props.onMove(moving, landingFor(from, gap));
  }

  function endDrag() {
    setDragId(undefined);
    setDropGap(undefined);
  }

  /**
   * `⌥↑` / `⌥↓` on a row, which is the whole of the keyboard's reorder and the
   * same binding the panel's checklist carries (`keyboard-focus-map.md:66`).
   * The row keeps focus across the move because React keys the list by project
   * id and moves the node rather than rewriting it.
   *
   * Within the section, not within Local: a starred row steps past the starred
   * row above it, which is the row a reader is being told about.
   */
  function moveByKey(event: ReactKeyboardEvent<HTMLElement>) {
    if (!event.altKey || event.metaKey || event.ctrlKey) return;
    const step =
      event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (step === 0 || !reorderable) return;
    const from = rowIndexAt(event.target);
    const to = from + step;
    if (from < 0 || to < 0 || to >= props.projects.length) return;
    event.preventDefault();
    props.onMove(props.projects[from].id, to);
  }

  return (
    <section
      className="project-section"
      onDragStart={pickUpRow}
      onDragOver={overRow}
      onDrop={dropRow}
      onDragEnd={endDrag}
      onDragLeave={(event) => {
        // Leaving for a row of the same section is not leaving; the next
        // `dragover` would put the line back a frame later, which reads as a
        // flicker under the pointer.
        if (event.currentTarget.contains(event.relatedTarget as Node)) return;
        setDropGap(undefined);
      }}
      onKeyDown={moveByKey}
    >
      <h2>{props.title}</h2>
      {props.projects.length === 0 ? (
        <p>{props.empty}</p>
      ) : (
        props.projects.map((project, index) => (
          /* Two buttons side by side, not one inside the other. The star used
             to be a span carrying `role="button"` *inside* the row's own
             button — interactive content nested in a button, which is invalid
             HTML, and whose accessible name leaked into the row's. With the
             `⋮` beside it that started to matter: the row would have announced
             itself as "Fixture Project, Fixture Project menu" (LC-208). */
          <div
            key={project.id}
            data-project-id={project.id}
            draggable={reorderable}
            className={classes(
              "project-row",
              reorderable && "draggable",
              project.id === dragId && "dragging",
              dropEdge(index, props.projects.length, dropGap),
              project.id === props.activeProjectId && "selected",
            )}
          >
            <button
              tabIndex={0}
              className={classes(
                "project-link",
                project.id === props.activeProjectId && "selected",
                !project.reachable && "unreachable",
              )}
              // What actually announces the chord (`GuideCard.tsx`, LC-71).
              // The badge is decoration, because a glyph inside the row's own
              // button lands in its accessible name and the row announces
              // itself twice (LC-208).
              //
              // The reorder is announced here too, and has to be: it has no
              // glyph, no menu row and no label of its own, so without this the
              // only way to find out that a focused row can be moved is to
              // press `⌥↓` and see whether anything happens (LC-260j).
              aria-keyshortcuts={keyshortcutsFor(
                props.chords.get(project.id),
                reorderable,
              )}
              // The path is the row's whole subject and does not fit on it; the
              // content header and settings show it in full.
              title={
                project.reachable
                  ? project.rootPath
                  : `Unreachable · ${project.rootPath}`
              }
              onClick={() => props.onOpen(project.id)}
            >
              {/* The dot carries the project's own preset, so a row can show a
                  theme this window is not currently wearing. Unreachable swaps
                  it for the warn triangle (`screen-specs.md:74`) — said in
                  words too, because a glyph is never the only channel. */}
              {project.reachable ? (
                <ThemeDot theme={project.theme} />
              ) : (
                <>
                  <span className="project-warn" aria-hidden="true">
                    ⚠
                  </span>
                  {/* The glyph is decoration; this is the channel that actually
                      reaches a screen reader. `aria-label` on a bare span is not
                      reliably exposed, so the word is real text. */}
                  <span className="visually-hidden">Unreachable</span>
                </>
              )}
              {/* The chord, beside the dot rather than at the row's end: it
                  belongs to the row as a whole, and read down the sidebar the
                  nine of them line up into a column you can scan (LC-230's UX
                  round). At the end they sat behind a name of any length, which
                  is the one thing on the row whose width is not fixed.

                  Decorative: `aria-keyshortcuts` above is the channel that
                  reaches a screen reader, and this would otherwise read out as
                  part of the project's name. */}
              {props.chords.has(project.id) && (
                <span className="project-number" aria-hidden="true">
                  ⌘{props.chords.get(project.id)}
                </span>
              )}
              <strong>{project.name}</strong>
              {/* The star is a mark now, not a control (LC-208). It was a
                  `★`/`☆` toggle whose only name was the glyph, which says the
                  state and never the action; the `⋮` beside it offers `Star
                  project` / `Unstar project` in words. A row that is not
                  starred shows nothing here, so the mark means something. */}
              {project.starred && (
                <span className="star-mark">
                  <span aria-hidden="true">★</span>
                  {/* The glyph is decoration; this is the channel that reaches
                      a screen reader, in the same shape the unreachable row's
                      `Unreachable` uses — real text, because an `aria-label` on
                      a bare span is not reliably exposed. */}
                  <span className="visually-hidden">Starred</span>
                </span>
              )}
            </button>
            {/* The ticket's second home for settings: "the Menu which gets
                opened through 3 vertical dots in front of Project Name". */}
            <button
              tabIndex={0}
              type="button"
              aria-haspopup="menu"
              aria-expanded={props.menuFor === project.id}
              // Named for its row, because a sidebar of identical `Project
              // menu` buttons is a list nobody can navigate by name.
              aria-label={`${project.name} menu`}
              title="Project menu"
              // Not `ghost`: that variant is a 30px labelled control, and its
              // `min-height` and its `:hover:not(:disabled)` — a full step of
              // specificity above anything this class can say — were quietly
              // winning. The `⋮` came out 30px tall instead of 20 and hovered
              // to the same `wash` its row hovers to, which is *why* pointing
              // at it looked like pointing at the row. It is not a button
              // variant; it is a row affordance, and it says so itself.
              className={classes(
                "row-menu-button",
                props.menuFor === project.id && "open",
              )}
              // A toggle, as the gear is. Click-away runs on `mousedown` and
              // excludes the anchor (`popover.ts`), so a `⋮` that only ever
              // opened could not be closed by pressing it again — the press
              // that opened it was the only one it answered.
              onClick={(event) =>
                props.menuFor === project.id
                  ? props.onCloseMenu()
                  : props.onMenu(project, event.currentTarget)
              }
            >
              <KebabGlyph />
            </button>
          </div>
        ))
      )}
    </section>
  );
}

/**
 * The app's one error surface. It hangs above whatever is below it, which is
 * the board on most launches and the welcome screen on the first: a folder that
 * already holds a project is refused by the create path, and the screen that
 * asked for the folder is the screen that has to say so.
 *
 * The code used to be the heading here, so an ordinary read-only folder
 * announced itself as `permission denied` (V0-29).
 */
function ErrorBanner(props: { error: AppError }) {
  return (
    <section className="error-banner" role="alert">
      <strong>{failureTitle(props.error)}</strong>
      <span>
        {failureMessage(props.error)}
        {/* The one thing the banner has room for that a toast does not. */}
        {failurePath(props.error) && (
          <code className="failure-path">{failurePath(props.error)}</code>
        )}
      </span>
    </section>
  );
}

/**
 * First launch (`screen-specs.md:102-124`, `states.md:22-27`), as one centered
 * column and two steps.
 *
 * It was one step in two columns: copy on the left and a create form always on
 * the right, asking for a name and a key with nowhere to put them, because the
 * folder picker did not run until the form was submitted (D-11). Now the folder
 * is the first question — the picker, then the form that shows what it
 * answered — which is what lets the form make the promise the screen exists to
 * make (D-13).
 *
 * The step lives here rather than in `App` because it is not app state: it is
 * over the moment the project exists, and unmounting this component is the only
 * way out of it.
 */
function Welcome(props: {
  onChooseFolder: () => Promise<string | null>;
  onCreate: (rootPath: string, draft: ProjectDraft) => void;
  /**
   * The same shape as `onChooseFolder`, because after LC-170 both buttons can
   * end on either screen: what the folder turned out to hold decides, and the
   * button only decides what the picker is titled. A path back means the create
   * form is the next step, whichever button asked for it.
   */
  onOpen: () => Promise<string | null>;
}) {
  /** The folder the picker answered with, and therefore which step is up. */
  const [folder, setFolder] = useState<string>();

  /** What both buttons do with an answer: a path is step two, `null` is not. */
  const showCreateForm = (chosen: string | null) => {
    if (chosen) setFolder(chosen);
  };

  if (folder !== undefined) {
    return (
      <section className="welcome-panel">
        <div className="create-form">
          <h2>New project</h2>
          <CreateProjectForm
            themes={THEMES}
            folder={folder}
            submitLabel="Create project"
            onBack={() => setFolder(undefined)}
            onSubmit={(draft) => props.onCreate(folder, draft)}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="welcome-panel">
      {/* 52px mark, display greeting, and the trust line the spec closes this
          screen with (`screen-specs.md:104-108`). This is also the no-projects
          state — there is no separate empty app screen and no account step
          anywhere in the flow. */}
      <OwlMark size={52} />
      <h1>Plan with your agents.</h1>
      {/* Value rather than mechanism, deciding D-14: the mechanism now has a
          better place to be stated than a subtitle — the next step names the
          folder and the `/.longclaw` inside it, in the path the user just
          picked. What nothing else on this screen says is what the files are
          *for*, so this says that. */}
      <p className="welcome-subtitle">
        Tickets live as plain files in a folder you choose — ideally inside your
        repo. Humans plan, agents execute, and both write to the same record.
      </p>
      {/* Two peer buttons, create primary (D-12). The single `Open existing
          folder` these replace left creation with no button of its own: it was
          the submit of the form beside it, labelled `Create project in
          folder`, which made the screen's main path the one thing on it
          without a name. */}
      <div className="welcome-actions">
        {/* A cancelled picker, and a folder that turned out to hold a project
            and was opened, both leave this screen exactly as it was. */}
        <button
          tabIndex={0}
          className="primary"
          onClick={() => void props.onChooseFolder().then(showCreateForm)}
        >
          Create a project
        </button>
        <button
          tabIndex={0}
          className="secondary"
          onClick={() => void props.onOpen().then(showCreateForm)}
        >
          Open a folder
        </button>
      </div>
      <p className="trust-line">
        no account · no cloud · your files, on your disk
      </p>
    </section>
  );
}

/**
 * The no-match state (`states.md:37-41`, `screen-specs.md:178-179`): a centered
 * panel, the query echoed back, and a secondary Clear filter that `Esc` also
 * reaches. The one state that stands *instead of* the surfaces — the
 * empty-project guide (`GuideCard.tsx`) stands inside them.
 *
 * `role="status"` because a filter that empties the screen without saying so is
 * hostile to a screen-reader user; it is named, so it is distinguishable from the
 * toast stack, which is a live region too.
 */
function NoMatches(props: {
  query: string;
  /** Unreadable files still on screen, which the filter never hides. */
  unreadable: number;
  onClear: () => void;
}) {
  return (
    <div className="no-matches" role="status" aria-label="No matches">
      <strong>No matches</strong>
      {/* Quoted, because an unquoted echo of a query that is mostly whitespace
          — or all of it — reads as a sentence with a hole in it, and the one
          thing this panel owes the human is what was asked (LC-92). The curly
          pair is the prototype's (`prototype.js:571`) and sits in the sentence
          rather than inside the `<code>`: the mono slot holds the query, and
          the quotes are the sentence's own punctuation around it. */}
      <p>
        Nothing here matches “<code>{props.query}</code>”.
      </p>
      {props.unreadable > 0 && (
        <p>
          {props.unreadable === 1
            ? "1 unreadable file is"
            : `${props.unreadable} unreadable files are`}{" "}
          still shown: a file this build cannot parse has no text to match, so
          the filter never hides one.
        </p>
      )}
      <button tabIndex={0} className="secondary" onClick={props.onClear}>
        Clear filter
      </button>
    </div>
  );
}

/**
 * The whole main area when a project's folder cannot be read (`states.md:80-98`).
 *
 * Every line of it was saying the wrong thing. An `UNREACHABLE` eyebrow over the
 * project's own name never said what had happened, where the spec's 30px warn
 * triangle and **Folder not found** say it at a glance (LC-143). The copy
 * described the registry — a file nobody has opened — instead of the two things
 * a person needs: why a folder goes missing, and that their tickets are safe
 * (LC-145). And **Locate folder** wore the primary indigo while **Remove from
 * app** fired on one click: the recovery and the removal, drawn the wrong way
 * round (LC-144).
 */
function UnreachableProject(props: {
  project: ProjectReference;
  /** What removing closes, with the terminals flag on (LC-291a 3.9). */
  removeTerminals?: ComponentProps<typeof RemoveProjectConfirm>["terminals"];
  onLocate: () => void;
  onRemove: () => void;
}) {
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  return (
    <section className="unreachable-panel">
      <span className="state-icon">
        <WarnGlyph size={30} />
      </span>
      <h2>Folder not found</h2>
      <code>{props.project.rootPath}</code>
      <p>
        The project folder moved, or its disk isn&rsquo;t mounted. Your tickets
        are safe in their files — LongClaw never deletes or rewrites them, and
        this project stays listed until you decide.
      </p>
      <div className="toolbar-actions">
        {/* Secondary, not primary: this opens a picker, and the app has no
            business making the more assertive of the two buttons the one that
            starts by asking a question. */}
        <button tabIndex={0} className="secondary" onClick={props.onLocate}>
          Locate folder…
        </button>
        <button
          tabIndex={0}
          className="ghost"
          onClick={() => setConfirmingRemove(true)}
        >
          Remove from app
        </button>
      </div>
      {confirmingRemove && (
        <RemoveProjectConfirm
          project={props.project}
          terminals={props.removeTerminals}
          onConfirm={() => {
            setConfirmingRemove(false);
            props.onRemove();
          }}
          onCancel={() => setConfirmingRemove(false)}
        />
      )}
    </section>
  );
}
