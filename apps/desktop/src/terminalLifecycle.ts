/**
 * The terminal lifecycle (LC-291a 4.4): every terminal the app holds, from the
 * `TerminalStore` read at launch (4.1) and written after each change, through
 * reattaching to the shells the host kept, relaunching the ones it lost while
 * the app was closed, and the lost and stopped shells of a host that crashed
 * or handed over (4.2), to starting, restarting and closing them (3.6–3.9).
 * Moved out of `App` whole, with no change in behaviour, so the panes and
 * splits of 5.1 have one place to grow; `App` keeps the layout, the dock and
 * where focus goes.
 *
 * With splits (5.1) a sidebar row holds one or more panes, each its own shell
 * in the host. What is said of a shell — reconnecting, lost, stopped,
 * host-less, renewed, dead, restarting, closing — names a pane; a row's name,
 * ticket, place and status are its own, the status and automatic name read
 * from the pane that has focus, as iTerm2's tab follows its focused pane.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { runningAgent } from "./agents";
import {
  closeTerminal,
  createTerminal,
  listTerminals,
  readTerminalStore,
  restartTerminalHost,
  resumableTerminals,
  showTerminalLog,
  writeTerminalStore,
  type CreatedTerminal,
  type HookedAgent,
  type ShellPlace,
  type TerminalSummary,
} from "./api";
import { reordered } from "./checklistOrder";
import { normalizeError } from "./errors";
import { TERMINALS } from "./features";
import { useMutationStore } from "./mutations";
import { MISSING_TERMINAL_FOLDER } from "./ProjectColumn";
import { useLongClawStore } from "./state";
import { closeNeedsWarning, removalLines } from "./terminalClose";
import {
  neighbour,
  withShare,
  type PaneDirection,
  type SplitDirection,
  type SplitPath,
  type TerminalLayout,
} from "./terminalLayout";
import { automaticName } from "./terminalNames";
import {
  agentName,
  needsYou,
  terminalState,
  type TerminalState,
} from "./terminalStatus";
import { needingPanes, needsByProject, newlyNeeding } from "./agentNeeds";
import {
  focusedPaneOf,
  fromStoreDocument,
  groupPaneIds,
  idFloor,
  latestWriter,
  layoutOf,
  notHeld,
  panesOf,
  replaceTerminal,
  rowOfPane,
  splitTerminal as withSplit,
  storedStoppedIds,
  storedTerminalIds,
  toStoreDocument,
  withFocusedPane,
  withLayout,
  withoutPane,
  withStored,
  type ProjectTerminals,
  type TerminalPlace,
  type TerminalStoreDocument,
} from "./terminalStore";
import { ticketTerminalBase, ticketTerminalName } from "./ticketTerminals";
import type { AppError, ProjectReference, TicketRow } from "./types";

/**
 * The name a terminal of `group` would be shown with if nothing were given:
 * the ticket name it was started with, or the automatic one.
 */
export function automaticFor(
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

/**
 * Whether `error` says an update could not hand the terminals to this
 * version's host (LC-291a 7.1): the previous version's host still runs them,
 * and this version cannot use it until _Restart Terminals_.
 */
export function isHandoverFailure(error: AppError): boolean {
  return (
    error.code === "unsupported_version" && error.context?.handover === "failed"
  );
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
        held.exitCode === summary.exitCode &&
        // And its agent's, from the hook (6.2).
        held.agent?.agent === summary.agent?.agent &&
        held.agent?.status === summary.agent?.status
      );
    })
  );
}

/**
 * A terminal to start again in its place (4.2), and whether quietly: after
 * _Restart Terminals_ (7.1) its new shell carries no note. One that had
 * already stopped with a crashed host when the app quit (10.10) is not
 * started: it is settled as it was left, stopped and offering a resume, or
 * dead where its project's folder is missing, like any other.
 */
type Relaunch = TerminalPlace & { quiet?: boolean; stopped?: boolean };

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

/** `map` without `key`, or `map` itself when it has none. */
function withoutKey<V>(
  map: ReadonlyMap<string, V>,
  key: string,
): ReadonlyMap<string, V> {
  if (!map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}

/** `life.crash.resume.failed` (added in 10.11, approved 2026-12-18). */
const notResumed = (agent: string) =>
  `${agent} couldn't be resumed, so this terminal has a new shell instead.`;

/** A promise that settles once `settle` is first called (9.2). */
function settledOnce(): { settled: Promise<void>; settle: () => void } {
  let settle = () => {};
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  return { settled, settle };
}

/**
 * Closing a shell the host no longer holds (6.3): there is nothing to stop,
 * but the host may still keep its agent's record, which closing retires
 * (spec § Status). Whatever the host says, the app forgets it.
 */
function forget(id: string): Promise<void> {
  return Promise.resolve()
    .then(() => closeTerminal(id))
    .catch(() => {});
}

export interface TerminalLifecycleInput {
  /** Every project the app knows, for the shells a launch relaunches. */
  projects: readonly ProjectReference[];
  /** The open project's id; the hook finds the project from it, once. */
  activeProjectId: string | undefined;
  /** The open project's tickets, for the rows of terminals started from one. */
  tickets: readonly TicketRow[];
  setError: (error?: AppError) => void;
}

export function useTerminalLifecycle({
  projects,
  activeProjectId,
  tickets,
  setError,
}: TerminalLifecycleInput) {
  /** The open project, if any: `App` reads it from here, so the two cannot
   *  come to disagree about which project is open. */
  const project = projects.find((item) => item.id === activeProjectId);
  /**
   * A project whose folder the last read could not reach.
   *
   * Nothing is creatable here (`states.md:80-98`): quick create used to open over
   * the unreachable screen offering `LC-1` as the next key, because the key is
   * guessed from rows on screen and there are none — a collision waiting to
   * happen the moment the folder came back (LC-140). A terminal row reads it
   * too (3.9): its shell is dead while the folder is missing. Derived here
   * once, and handed to `App`, so the row and the screen agree.
   */
  const unreachable = project !== undefined && !project.reachable;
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
   * Every new shell (a new terminal, a split, a restart, a relaunch) is
   * numbered above every id a row or pane names now (5.1): a host that
   * adopted none of them counts from `t1` again, and a relaunch's fresh ids
   * would otherwise land on the stale ones they are replacing. So it waits
   * for the store to have been read: before then the rows a reboot left are
   * not yet among them, and a shell numbered without them could take an id
   * a stored row still names and be merged into it by `withStored`.
   */
  const [storeRead] = useState(settledOnce);
  const startShell = useCallback(
    async (
      projectId: string,
      size: { cols: number; rows: number },
      ticket?: string,
      place?: ShellPlace,
    ) => {
      await storeRead.settled;
      const floor = idFloor(terminalsNow.current);
      return place
        ? createTerminal(projectId, size, ticket, floor, place)
        : createTerminal(projectId, size, ticket, floor);
    },
    [storeRead],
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
  const [relaunch, setRelaunch] = useState<readonly Relaunch[]>([]);
  /**
   * An update could not hand the terminals to this version's host (7.1;
   * copy deck `life.handover`): the previous version's still runs every
   * shell, unseen, and this version cannot use it. The stored panes stay
   * reconnecting, and the project column says so once, offering _Restart
   * Terminals_. Nothing asks the host again until then.
   */
  const [handoverFailed, setHandoverFailed] = useState(false);
  /** _Restart Terminals_' warning, while it is up, and whether it is
   *  restarting. */
  const [restartingHost, setRestartingHost] = useState<
    "asking" | "restarting"
  >();
  /** A failure, said where it belongs: a failed handover by the project
   *  column's notice, anything else by the error line. */
  const sayFailure = useCallback(
    (failure: AppError) => {
      if (isHandoverFailure(failure)) setHandoverFailed(true);
      else setError(failure);
    },
    [setError],
  );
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
  /**
   * The agent resumed in each new shell that took a lost one's place after
   * the app was closed (6.3): its note names the agent rather than saying
   * the shell is new. Kept until the note is dismissed.
   */
  const [resumedIn, setResumedIn] = useState<ReadonlyMap<string, HookedAgent>>(
    () => new Map(),
  );
  /**
   * The stopped shells whose agent the host could resume (6.3), as it said
   * when they were found stopped: each one's crash banner offers _Resume
   * {agent}_. After a crash a resume is offered, never automatic.
   */
  const [resumable, setResumable] = useState<ReadonlyMap<string, HookedAgent>>(
    () => new Map(),
  );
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
      for (const set of [setResumedIn, setResumable])
        set((current) => withoutKey(current, id));
    },
    [stopped, hostless, renewed, lost, unstarted],
  );
  /**
   * Which of `ids`, just found stopped, the host could resume an agent on
   * (6.3), for each one's banner to offer. A host that cannot say offers
   * nothing, and Restart Shell is still there.
   */
  const offerResume = useCallback(
    (ids: readonly string[]) => {
      void resumableTerminals().then(
        (list) => {
          const offered = list.filter(({ id }) => ids.includes(id));
          if (offered.length === 0) return;
          setResumable((current) => {
            const next = new Map(current);
            for (const { id, agent } of offered)
              if (stopped.has(id)) next.set(id, agent);
            return next;
          });
        },
        () => {},
      );
    },
    [stopped],
  );
  /**
   * Shells found gone with a crashed host (4.2, 10.10): each stopped and
   * host-less, so no pane attaches to it, and offered a resume where the
   * host can resume its agent (6.3).
   */
  const settleStopped = useCallback(
    (ids: readonly string[]) => {
      stopped.change(ids);
      hostless.change(ids);
      offerResume(ids);
    },
    [stopped, hostless, offerResume],
  );
  /**
   * The panes the store said had stopped with a crashed host before the app
   * last quit (10.10), each until it is settled: stopped again, dead, or
   * held by the host after all. Every write meanwhile keeps them, so a quit
   * before the host answers, or before a pane's project is known, does not
   * forget them; a pane the host turned out to hold is left out from the
   * next write on.
   */
  const storedStopped = useRef<ReadonlySet<string>>(new Set());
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
          // A shell that had already stopped with a crashed host when the
          // app quit comes back as it was left: stopped, offering a resume
          // (10.10). After a crash a resume is offered, never automatic, and
          // only what the app did not see go is started again.
          // Each is kept for the store until the relaunch effect settles it,
          // which may wait for its project; one the host holds is dropped.
          const carried = storedStopped.current;
          storedStopped.current = new Set(
            gone.map(({ id }) => id).filter((id) => carried.has(id)),
          );
          // What the host lost stays reconnecting until it is settled (4.2).
          setReattaching(new Set(gone.map(({ id }) => id)));
          setRelaunch(
            gone.map((place) =>
              carried.has(place.id) ? { ...place, stopped: true } : place,
            ),
          );
        },
        (error) => {
          if (!live) return;
          const failure = normalizeError(error);
          // The previous version's host kept them (7.1): they stay
          // reconnecting, as nothing here can reach them.
          if (isHandoverFailure(failure)) {
            setHandoverFailed(true);
            return;
          }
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
        storedStopped.current = new Set(storedStoppedIds(document));
        setTerminals((current) => withStored(stored, current));
        setStoreLoaded(true);
        storeRead.settle();
        const ids = storedTerminalIds(stored);
        if (ids.length === 0) return;
        setReattaching(new Set(ids));
        reattach(ids);
      },
      () => {
        // Nothing to put back; what this session opens is still kept.
        if (!live) return;
        setStoreLoaded(true);
        storeRead.settle();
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
    // A shell that could not be started again stopped with no crash, so the
    // next launch tries it again (10.10).
    const crashed = [...stoppedIds, ...storedStopped.current].filter(
      (id) => !unstartedIds.has(id),
    );
    writeStore(toStoreDocument(terminals, new Set(crashed)));
  }, [terminals, stoppedIds, unstartedIds, storeLoaded, writeStore]);
  const tabs = project ? terminals[project.id] : undefined;
  const selectedTerminal = TERMINALS ? tabs?.selected : undefined;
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
        // own trouble is said by the pane that meets it. A failed handover
        // (7.1) has no pane to meet it, so it is said here.
        (error) => {
          if (live && isHandoverFailure(normalizeError(error)))
            setHandoverFailed(true);
        },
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
        const ended = groupPaneIds(group).filter(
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
  /** One pane's shell, as its banner and its row read it. */
  const paneState = useCallback(
    (id: string) =>
      rowState(
        summaries.get(id),
        unreachable || Boolean(tabs?.dead?.includes(id)),
        stoppedIds.has(id) || hostlessIds.has(id),
      ),
    [summaries, unreachable, tabs, stoppedIds, hostlessIds],
  );
  const terminalRows = useMemo(
    () =>
      (tabs?.ids ?? []).map((id) => {
        // The row reads as its focused pane does (5.1).
        const focused = focusedPaneOf(tabs, id);
        const automatic = automaticFor(tabs, id, summaries.get(focused));
        const ticket = tabs?.tickets?.[id];
        const row = ticket
          ? tickets.find((one) => one.key === ticket)
          : undefined;
        const layout = layoutOf(tabs, id);
        const panes = panesOf(tabs, id);
        // The row reads as its focused pane does, unless another of its
        // panes has an agent waiting on you (6.2): the bell is never hidden
        // behind a split.
        const waiting = needsYou(paneState(focused))
          ? focused
          : (panes.find((pane) => needsYou(paneState(pane))) ?? focused);
        const state = paneState(waiting);
        return {
          id,
          automatic,
          name: tabs?.names?.[id] ?? automatic,
          state,
          /** The agent running in the pane it reads as (19.1): its mark
           *  leads the row, the header and the palette's Tabs row. */
          agent: runningAgent(state, summaries.get(waiting)?.command),
          layout,
          focused,
          /** Each pane's shell (5.1): its state, for its own banner. */
          panes: panes.map((pane) => ({ id: pane, state: paneState(pane) })),
          ticket,
          base:
            ticket && row?.state === "indexed"
              ? ticketTerminalBase(ticket, row.title)
              : undefined,
        };
      }),
    [tabs, summaries, tickets, unreachable, paneState],
  );
  const selectedRow = terminalRows.find((row) => row.id === selectedTerminal);
  /**
   * The agents waiting on you, in every project (6.2): the rail's count, and
   * `live.needs` for each that starts to. A shell the host no longer holds
   * is not counted: what it last said is no longer true.
   */
  const needing = useMemo(
    () =>
      needingPanes(
        terminals,
        summaries,
        new Set([...stoppedIds, ...hostlessIds]),
      ),
    [terminals, summaries, stoppedIds, hostlessIds],
  );
  const needsCount = useMemo(() => needsByProject(needing), [needing]);
  const [needsSaid, setNeedsSaid] = useState<{ text: string; count: number }>({
    text: "",
    count: 0,
  });
  const neededBefore = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const said = newlyNeeding(
      neededBefore.current,
      needing,
      terminalsNow.current,
      summaries,
    );
    neededBefore.current = new Set(needing.map(({ pane }) => pane));
    if (said.length > 0)
      setNeedsSaid((last) => ({
        text: said.join(". "),
        count: last.count + 1,
      }));
  }, [needing, summaries]);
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
      void startShell(projectId, size, from?.key).then(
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
                  automaticFor(
                    group,
                    one,
                    summariesNow.current.get(focusedPaneOf(group, one)),
                  ),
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
            sayFailure(normalizeError(error));
        },
      );
    },
    [project, sayFailure, startShell],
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
  const replaceShellAs = useCallback(
    async (
      projectId: string,
      id: string,
      resume: boolean,
    ): Promise<CreatedTerminal | undefined> => {
      if (
        !TERMINALS ||
        restartingIds.current.has(id) ||
        closingIds.current.has(id)
      )
        return undefined;
      // As last changed, not as the render that handed out this callback
      // saw them: a Return can land after the terminal has closed.
      const group = terminalsNow.current[projectId];
      const row = rowOfPane(group, id);
      if (row === undefined || group?.dead?.includes(id)) return undefined;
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
      // A split's every pane carries its terminal's ticket (5.1).
      const ticket = group?.tickets?.[row];
      const size = { cols: 80, rows: 24 };
      try {
        // In `id`'s place (6.3): a shell the host no longer holds has its
        // agent resumed when `resume` asks and the host can, and otherwise
        // its record is forgotten.
        const created = await startShell(projectId, size, ticket, {
          replaces: id,
          resume,
        });
        const fresh = created.id;
        if (closingIds.current.has(id) || closedIds.current.has(id)) {
          // Closed while the new shell was starting: nothing shows it.
          void closeTerminal(fresh).catch(() => {});
          return undefined;
        }
        setTerminals((current) => {
          const owner = current[projectId];
          if (rowOfPane(owner, id) === undefined || !owner) return current;
          return {
            ...current,
            [projectId]: replaceTerminal(owner, id, fresh),
          };
        });
        // `setTerminals` applies at once, so the ref says whether the new
        // shell took the row. If the row went meanwhile, nothing shows it,
        // and the ended one was closed with its row.
        if (rowOfPane(terminalsNow.current[projectId], fresh) === undefined) {
          void closeTerminal(fresh).catch(() => {});
          return undefined;
        }
        // The ended shell is only a screen now; the host forgets it. One the
        // host no longer holds (4.2) has nothing to forget.
        const held = hostHolds(id);
        forgetShell(id);
        if (held) void closeTerminal(id).catch(() => {});
        return created;
      } catch (error) {
        if (useLongClawStore.getState().activeProjectId === projectId)
          setError(normalizeError(error));
        return undefined;
      } finally {
        restartingIds.current.delete(id);
        closedIds.current.delete(id);
      }
    },
    [setTerminals, setError, hostHolds, forgetShell, startShell],
  );
  /** A plain new shell in `id`'s place: its id, as `replaceShellAs`. */
  const replaceShell = useCallback(
    (projectId: string, id: string): Promise<string | undefined> =>
      replaceShellAs(projectId, id, false).then((created) => created?.id),
    [replaceShellAs],
  );
  /**
   * A stopped shell's _Resume {agent}_ (6.3): a new shell in its place, with
   * the agent the host holds a live record for resumed in it. A record that
   * stopped being live between the banner showing and the press gets a
   * plain shell, and a toast says so (10.11; copy deck
   * `life.crash.resume.failed`), since the pane alone would not.
   */
  const resumePane = useCallback(
    (id: string): Promise<string | undefined> => {
      if (!project) return Promise.resolve(undefined);
      const agent = agentName(resumable.get(id));
      return replaceShellAs(project.id, id, true).then((created) => {
        if (created && !created.resumed && agent)
          useMutationStore
            .getState()
            .raise({ message: notResumed(agent), tone: "default" });
        return created?.id;
      });
    },
    [project, replaceShellAs, resumable],
  );
  /** A new shell in one pane's place: its banner's _Restart Shell_. */
  const restartPane = useCallback(
    (id: string): Promise<string | undefined> =>
      project ? replaceShell(project.id, id) : Promise.resolve(undefined),
    [project, replaceShell],
  );
  /**
   * A row's _Restart Shell_: its focused pane's, which is the one its status
   * says ended (5.1). Answers the row's id once the new shell has its place:
   * an unsplit row takes the new shell's id, as in 3.8, and a split keeps
   * its own.
   */
  const restartTerminal = useCallback(
    async (row: string): Promise<string | undefined> => {
      if (!project) return undefined;
      const projectId = project.id;
      const fresh = await replaceShell(
        projectId,
        focusedPaneOf(terminalsNow.current[projectId], row),
      );
      return fresh === undefined
        ? undefined
        : rowOfPane(terminalsNow.current[projectId], fresh);
    },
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
      void restartPane(id);
    },
    [lost, restartPane],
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
    const waiting: Relaunch[] = [];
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
      // Settled below, one way or another: stopped, dead or gone with its
      // row, each of which the store now says for itself (10.10).
      if (entry.stopped) {
        const kept = new Set(storedStopped.current);
        kept.delete(id);
        storedStopped.current = kept;
      }
      const group = terminalsNow.current[projectId];
      if (rowOfPane(group, id) === undefined || !group) {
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
      if (entry.stopped) {
        settleStopped([id]);
        settled(id);
        continue;
      }
      relaunching.current.add(id);
      // The host does not hold it, so nothing asks the host to close it.
      hostless.change([id]);
      // An agent the host holds a live record for is resumed in it (6.3;
      // ticket § Surviving restarts): automatic after a logout or reboot.
      void replaceShellAs(projectId, id, true).then((created) => {
        relaunching.current.delete(id);
        const fresh = created?.id;
        const agent = created?.resumed;
        // After _Restart Terminals_ (7.1) the human knows why: no note.
        if (fresh && agent && !entry.quiet)
          setResumedIn((current) => new Map(current).set(fresh, agent));
        if (fresh && !entry.quiet) renewed.change([fresh]);
        else if (rowOfPane(terminalsNow.current[projectId], id) !== undefined) {
          stopped.change([id]);
          unstarted.change([id]);
        }
        settled(id);
      });
    }
    setRelaunch((current) =>
      current.length === waiting.length ? current : waiting,
    );
  }, [relaunch, projects, replaceShellAs, settleStopped, setTerminals]);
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
      settleStopped(gone);
      // A shell that went while its project's folder is missing is dead,
      // and stays dead once the folder is found (3.9).
      setTerminals((current) => {
        let next = current;
        for (const [projectId, group] of Object.entries(current)) {
          const owner = useLongClawStore
            .getState()
            .projects.find((one) => one.id === projectId);
          if (owner?.reachable !== false) continue;
          const panes = groupPaneIds(group);
          const dead = gone.filter(
            (id) => panes.includes(id) && !group.dead?.includes(id),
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
    [stopped, hostless, settleStopped, setTerminals],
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
            sayFailure(failure);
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
  }, [markGone, sayFailure]);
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
  /**
   * _Restart Terminals_ (7.1; copy deck `life.handover.action`), after the
   * warning: the previous version's host and every shell in it are ended,
   * and each terminal starts again as a new shell in its place, on this
   * version's host, with no note: the human asked for it. Its agent is
   * resumed where the host holds a live record of it, as after a reboot.
   */
  const requestRestartTerminals = useCallback(
    () => setRestartingHost("asking"),
    [],
  );
  const cancelRestartTerminals = useCallback(
    () =>
      setRestartingHost((current) =>
        current === "restarting" ? current : undefined,
      ),
    [],
  );
  const confirmRestartTerminals = useCallback(() => {
    setRestartingHost("restarting");
    void restartTerminalHost()
      .then(() => listTerminals())
      .then(
        (list) => {
          setRestartingHost(undefined);
          setHandoverFailed(false);
          // Every terminal starts again, as the human asked (10.10).
          storedStopped.current = new Set();
          const held = new Set(list.map((summary) => summary.id));
          const gone = notHeld(terminalsNow.current, held);
          setReattaching(new Set(gone.map(({ id }) => id)));
          setRelaunch(gone.map((place) => ({ ...place, quiet: true })));
        },
        (error) => {
          setRestartingHost(undefined);
          sayFailure(normalizeError(error));
        },
      );
  }, [sayFailure]);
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
      // A row once, by the pane that says most: one running something, or
      // else one still live (5.1).
      const shown = new Map<string, string>();
      const panes = (group?.ids ?? []).map((row) => {
        const all = panesOf(group, row);
        const pane =
          all.find((one) => closeNeedsWarning(summaries.get(one))) ??
          all.find((one) => !summaries.get(one)?.exited) ??
          all[0];
        shown.set(pane, row);
        return pane;
      });
      return removalLines(panes, summaries, (pane) => {
        const row = shown.get(pane) ?? pane;
        return (
          group?.names?.[row] ??
          automaticFor(group, row, summaries.get(focusedPaneOf(group, row)))
        );
      });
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
   * and the host forgets their agents' resume records (6.1) as each is
   * closed, a shell it no longer holds included (6.3).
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
      for (const id of groupPaneIds(group)) {
        if (closingIds.current.has(id)) continue;
        if (restartingIds.current.has(id)) closedIds.current.add(id);
        if (!hostHolds(id)) {
          void forget(id);
          continue;
        }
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
   *
   * With splits (5.1) ⌘W and _Close Pane_ close one pane, asking _Close this
   * pane?_ when it runs anything, and a terminal's last pane closes the
   * terminal. The header's and the row's _Close Terminal_ close every pane,
   * asking when any of them runs anything.
   */
  const [closing, setClosing] = useState<{
    /** The row. */
    id: string;
    name: string;
    /** The panes going: one for a pane's close, every one for the row's. */
    panes: readonly string[];
    /** Whether the warning is a pane's (`close.title.pane`). */
    pane: boolean;
  }>();
  /** Bumped by each close, for the effect below to move focus after it. */
  const [closedCount, setClosedCount] = useState(0);
  const finishClose = useCallback(
    (panes: readonly string[]) => {
      const projectId = Object.keys(terminalsNow.current).find((key) =>
        panes.some(
          (id) => rowOfPane(terminalsNow.current[key], id) !== undefined,
        ),
      );
      // A shell the host no longer holds (4.2) has nothing to stop there,
      // only an agent record to forget (6.3), whatever the host answers.
      // Each pane is settled on its own (5.1): one the host refused to close
      // keeps its place, and the ones it did close leave the row, so the
      // sidebar never holds a shell the host has already dropped.
      void Promise.allSettled(
        panes.map((id) => (hostHolds(id) ? closeTerminal(id) : forget(id))),
      )
        .then((results) => {
          const gone = panes.filter(
            (_, index) => results[index].status === "fulfilled",
          );
          const refused = results.find(
            (result): result is PromiseRejectedResult =>
              result.status === "rejected",
          );
          if (refused) setError(normalizeError(refused.reason));
          if (gone.length === 0) return;
          for (const id of gone) {
            if (restartingIds.current.has(id)) closedIds.current.add(id);
            forgetShell(id);
          }
          setTerminals((current) => {
            const owner = projectId && current[projectId];
            if (!projectId || !owner) return current;
            let next = owner;
            for (const id of gone) next = withoutPane(next, id);
            return { ...current, [projectId]: next };
          });
          setClosedCount((count) => count + 1);
        })
        .finally(() => {
          for (const id of panes) closingIds.current.delete(id);
        });
    },
    [setError, hostHolds, forgetShell, setTerminals],
  );
  /** Asks first when any of `panes` runs anything, then closes them. */
  const closeAsking = useCallback(
    (row: string, panes: readonly string[], pane: boolean) => {
      if (!TERMINALS || panes.some((id) => closingIds.current.has(id))) return;
      for (const id of panes) closingIds.current.add(id);
      // Nothing runs on a shell the host no longer holds (4.2).
      const asked = panes.filter(hostHolds);
      if (asked.length === 0) {
        finishClose(panes);
        return;
      }
      const shown = terminalRows.find((one) => one.id === row);
      void listTerminals().then(
        (list) => {
          const running = asked.some((id) =>
            closeNeedsWarning(list.find((one) => one.id === id)),
          );
          if (running)
            setClosing({
              id: row,
              name:
                shown?.name ??
                automaticName(list.find((one) => one.id === asked[0])),
              panes,
              pane,
            });
          else finishClose(panes);
        },
        (error) => {
          for (const id of panes) closingIds.current.delete(id);
          setError(normalizeError(error));
        },
      );
    },
    [finishClose, setError, terminalRows, hostHolds],
  );
  /** The header's and the row's _Close Terminal_: every pane of `row`. */
  const requestClose = useCallback(
    (row: string) => {
      const group = Object.values(terminalsNow.current).find((one) =>
        one.ids.includes(row),
      );
      if (!group) return;
      closeAsking(row, panesOf(group, row), false);
    },
    [closeAsking],
  );
  /**
   * ⌘W and _Close Pane_ (5.1): one pane, or the terminal when it is the
   * last, which then asks as the terminal's close does.
   */
  const requestClosePane = useCallback(
    (id: string) => {
      const group = Object.values(terminalsNow.current).find(
        (one) => rowOfPane(one, id) !== undefined,
      );
      const row = rowOfPane(group, id);
      if (!group || row === undefined) return;
      const single = panesOf(group, row).length === 1;
      closeAsking(row, [id], !single);
    },
    [closeAsking],
  );
  /** The warning's Cancel: the terminal stays, and can be closed again. */
  const cancelClose = useCallback(() => {
    setClosing((current) => {
      for (const id of current?.panes ?? []) closingIds.current.delete(id);
      return undefined;
    });
  }, []);
  /** The renewed note's dismissal (4.2). */
  const dismissRenewed = useCallback(
    (id: string) => {
      renewed.change([], [id]);
      setResumedIn((current) => withoutKey(current, id));
    },
    [renewed],
  );
  /** The warning's Close: the terminal, or the pane, goes. */
  const confirmClose = useCallback(() => {
    if (!closing) return;
    setClosing(undefined);
    finishClose(closing.panes);
  }, [closing, finishClose]);
  /**
   * ⌘D and ⇧⌘D, the header's buttons and the menus' _Split Vertically_ and
   * _Split Horizontally_ (5.1): a new shell in the project root, beside the
   * pane that has focus in `row` (the open terminal when none is named),
   * carrying the terminal's ticket. It takes focus, and the terminal the
   * tab. A project whose folder is missing splits nothing (3.9).
   */
  const splittingIds = useRef(new Set<string>());
  const splitTerminal = useCallback(
    (direction: SplitDirection, row?: string) => {
      if (!TERMINALS || !project) return;
      const projectId = project.id;
      const target = row ?? terminalsNow.current[projectId]?.selected;
      const group = terminalsNow.current[projectId];
      if (target === undefined || !group?.ids.includes(target)) return;
      if (!project.reachable) {
        useMutationStore
          .getState()
          .raise({ message: MISSING_TERMINAL_FOLDER, tone: "danger" });
        return;
      }
      // One split at a time per terminal: a held chord is one split.
      if (splittingIds.current.has(target)) return;
      splittingIds.current.add(target);
      const ticket = group.tickets?.[target];
      const size = { cols: 80, rows: 24 };
      void startShell(projectId, size, ticket)
        .then(
          ({ id: fresh }) => {
            let placed = false;
            setTerminals((current) => {
              const owner = current[projectId];
              if (!owner?.ids.includes(target)) return current;
              placed = true;
              // The pane with focus now, not at the press: it may have closed.
              const split = withSplit(
                owner,
                target,
                focusedPaneOf(owner, target),
                fresh,
                direction,
              );
              return {
                ...current,
                [projectId]: { ...split, selected: target },
              };
            });
            // Closed, or its project removed, while the shell was starting.
            if (!placed) void closeTerminal(fresh).catch(() => {});
            else if (useLongClawStore.getState().activeProjectId === projectId)
              setError(undefined);
          },
          (error) => {
            if (useLongClawStore.getState().activeProjectId === projectId)
              setError(normalizeError(error));
          },
        )
        .finally(() => splittingIds.current.delete(target));
    },
    [project, setTerminals, setError, startShell],
  );
  /** A pane takes focus within its terminal: a click, or ⌥⌘ + an arrow. */
  const focusPane = useCallback(
    (row: string, id: string) => {
      if (!activeProjectId) return;
      setTerminals((current) => {
        const group = current[activeProjectId];
        if (!group || !panesOf(group, row).includes(id)) return current;
        const next = withFocusedPane(group, row, id);
        return next === group
          ? current
          : { ...current, [activeProjectId]: next };
      });
    },
    [activeProjectId, setTerminals],
  );
  /**
   * ⌥⌘ + an arrow (5.1): the pane beside the open terminal's focused one, on
   * that side, takes focus. Answers it, or nothing at the area's edge.
   */
  const movePaneFocus = useCallback(
    (direction: PaneDirection): string | undefined => {
      if (!activeProjectId) return undefined;
      const group = terminalsNow.current[activeProjectId];
      const row = group?.selected;
      if (row === undefined || !group?.ids.includes(row)) return undefined;
      const next = neighbour(
        layoutOf(group, row),
        focusedPaneOf(group, row),
        direction,
      );
      if (next !== undefined) focusPane(row, next);
      return next;
    },
    [activeProjectId, focusPane],
  );
  /** A divider's drag (5.1): the split at `path` in `row` takes `share`. */
  const resizeSplit = useCallback(
    (row: string, path: SplitPath, share: number) => {
      if (!activeProjectId) return;
      setTerminals((current) => {
        const group = current[activeProjectId];
        if (!group?.ids.includes(row)) return current;
        const layout: TerminalLayout = withShare(
          layoutOf(group, row),
          path,
          share,
        );
        return {
          ...current,
          [activeProjectId]: withLayout(group, row, layout),
        };
      });
    },
    [activeProjectId, setTerminals],
  );
  return {
    /** The open project, and whether its folder answered. */
    project,
    unreachable,
    /** What the sidebar and the open tab show. */
    view: {
      terminals,
      tabs,
      selectedTerminal,
      summaries,
      terminalRows,
      selectedRow,
      /** ⌘W's warning, while one is up. */
      closing,
      /** Bumped by each close, for focus to follow it. */
      closedCount,
      /** How many agents need you, by project: the rail's badge (6.2). */
      needsCount,
      /** `live.needs`, and a count that changes with each saying of it. */
      needsSaid,
      /** An update's handover failed (7.1): the column's notice. */
      handoverFailed,
      /** _Restart Terminals_' warning, while it is up. */
      restartingHost,
      /** Whether the store has been read, or failed to be: until then the
       *  tab each project was on is not known (LC-279b 3.2, D9). Never set
       *  in a build without terminals, which does not read it. */
      storeRead: storeLoaded,
    },
    /** What is known of each shell beyond the host's list (4.1, 4.2). */
    shells: {
      reattaching,
      reattached,
      lostIds,
      hostlessIds,
      renewedIds,
      unstartedIds,
      /** The agent resumed in each renewed shell (6.3), for its note. */
      resumedIn,
      /** The agent each stopped shell's banner offers to resume (6.3). */
      resumable,
    },
    /** Everything that changes a terminal. */
    actions: {
      selectTab,
      renameTerminal,
      moveTerminal,
      startTerminal,
      newTerminal,
      dismissRenewed,
      restartTerminal,
      restartPane,
      resumePane,
      restartLive,
      paneLost,
      showLog,
      requestRestartTerminals,
      cancelRestartTerminals,
      confirmRestartTerminals,
      removalTerminals,
      stopProjectTerminals,
      requestClose,
      requestClosePane,
      cancelClose,
      confirmClose,
      splitTerminal,
      focusPane,
      movePaneFocus,
      resizeSplit,
    },
  };
}
