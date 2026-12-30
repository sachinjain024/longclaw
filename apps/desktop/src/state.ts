import type { AppearanceChoice } from "@longshell/theme";
import { create } from "zustand";
import type { ExternalMarks } from "./acknowledgement";
import { externalMark, pruneMarks } from "./acknowledgement";
import type {
  AppError,
  ProjectReference,
  ProjectSnapshot,
  StreamEnvelope,
  StreamFrame,
  TicketRow,
} from "./types";

/**
 * The appearance preference: a device preference rather than project data, which
 * is why it lives in this store and not in `ProjectReference`. Named here
 * because the settings segment that sets it and the palette command that cycles
 * it must not each spell the union out for themselves.
 */
export type Appearance = AppearanceChoice;

/**
 * The three, in the order every surface draws them: the settings panel's 3-up
 * segment and the theme submenu's choice rows (LC-208).
 *
 * Beside the union rather than beside either surface, for the reason the union
 * is here at all — two lists that could drift are two chances to disagree about
 * what `System` means, and neither surface owns the answer.
 */
export const APPEARANCES: { id: Appearance; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

interface LongClawState {
  projects: ProjectReference[];
  activeProjectId?: string;
  appearance: Appearance;
  tickets: TicketRow[];
  generation: number;
  lastSequence: number;
  lastEvent?: StreamEnvelope;
  /**
   * Changes that arrived from disk and have not been reviewed yet, keyed by
   * ticket. App-authored writes never appear here: the engine suppresses its own
   * writes, so anything in this map came from outside.
   */
  externalMarks: ExternalMarks;
  streamFrames: StreamFrame[];
  loading: boolean;
  /**
   * Set when a project event went missing: the board is stale and cannot be
   * caught up incrementally, because the events that would have caught it up are
   * the ones that were lost.
   *
   * The store only raises the flag. Asking Rust for a snapshot is `App`'s job —
   * the store is a cache, not a second source of truth (ADR 0006) — and
   * `applySnapshot` lowers it again.
   */
  reconciling: boolean;
  error?: AppError;
  setProjects: (projects: ProjectReference[]) => void;
  /**
   * The sidebar in a new order, by id — the optimistic half of a drag or an
   * `⌥↑` (LC-260j). Ids that name no project, and projects the list leaves out,
   * are what a stale caller looks like, and this refuses the lot rather than
   * dropping rows from the sidebar.
   */
  reorderProjects: (projectIds: readonly string[]) => void;
  upsertProject: (project: ProjectReference) => void;
  removeProjectReference: (projectId: string) => void;
  markProjectReachable: (projectId: string, reachable: boolean) => void;
  setActiveProjectId: (projectId?: string) => void;
  setAppearance: (appearance: Appearance) => void;
  applySnapshot: (snapshot: ProjectSnapshot) => void;
  applyEvent: (envelope: StreamEnvelope, observedAt?: number) => void;
  /**
   * The snapshot `reconciling` asked for could not be fetched. Lowers the flag
   * without adopting a sequence, so the next gap asks once more rather than the
   * app either retrying in a loop or going deaf for the rest of the session.
   */
  reconcileFailed: () => void;
  applyLocalWrite: (ticket: TicketRow, generation: number) => void;
  /**
   * Shows a row the app is about to write. Not a disk fact, so it carries no
   * generation: the write that follows either replaces it with what Rust
   * allocated or `removeTicket` takes it back.
   */
  addProvisionalTicket: (ticket: TicketRow) => void;
  /**
   * Takes a row off the board. Reverting an optimistic create is the only caller
   * today; a real removal still arrives as a `ticketRemoved` event.
   */
  removeTicket: (ticketKey: string) => void;
  /** Opening a ticket is the review that decays its acknowledgement. */
  reviewTicket: (ticketKey: string) => void;
  sweepMarks: (now: number) => void;
  appendStreamFrame: (frame: StreamFrame) => void;
  clearStreamFrames: () => void;
  setLoading: (loading: boolean) => void;
  setError: (error?: AppError) => void;
}

const byKey = (a: TicketRow, b: TicketRow) =>
  a.key.localeCompare(b.key, undefined, { numeric: true });

/**
 * The project marked reachable again, because something was just read out of its
 * folder. The identity of the array is preserved when nothing changes, so an
 * ordinary event does not re-render every surface that watches the project list.
 */
function reachableAgain(
  projects: ProjectReference[],
  projectId: string,
): ProjectReference[] {
  if (
    projects.every((project) => project.id !== projectId || project.reachable)
  )
    return projects;
  return projects.map((project) =>
    project.id === projectId ? { ...project, reachable: true } : project,
  );
}

/**
 * The project list with each row's `order` restated as its index, which is the
 * shape the registry keeps it in.
 *
 * Removing a project leaves a hole in the numbers — the registry closes it and
 * this list has to close it too, or the next reference the registry hands back
 * carries a place this list no longer agrees with and the row moves (LC-259y).
 * A row already sitting at its index is returned as it stands, so an ordinary
 * write allocates no new reference for a project it did not touch. The array
 * itself is new either way — every caller builds one before calling — so this
 * holds element identity, not the list's.
 */
function renumbered(projects: ProjectReference[]): ProjectReference[] {
  if (projects.every((project, index) => project.order === index))
    return projects;
  return projects.map((project, index) =>
    project.order === index ? project : { ...project, order: index },
  );
}

function without(marks: ExternalMarks, ticketKey: string): ExternalMarks {
  if (!(ticketKey in marks)) return marks;
  const next = { ...marks };
  delete next[ticketKey];
  return next;
}

export const useLongClawStore = create<LongClawState>((set, get) => ({
  projects: [],
  appearance: "system",
  tickets: [],
  generation: 0,
  lastSequence: 0,
  externalMarks: {},
  streamFrames: [],
  loading: false,
  reconciling: false,
  setProjects: (projects) => set({ projects }),
  reorderProjects: (projectIds) =>
    set((state) => {
      if (projectIds.length !== state.projects.length) return state;
      const moved = projectIds.map((id) =>
        state.projects.find((project) => project.id === id),
      );
      if (moved.some((project) => project === undefined)) return state;
      // Renumbered here rather than left to the receipt: the sidebar redraws
      // from this list on the next frame, and `⌘1`–`⌘9` reads the same list, so
      // an order whose `order` fields still describe the old one is the badge
      // and the chord disagreeing for as long as the write is in flight.
      return { projects: renumbered(moved as ProjectReference[]) };
    }),
  upsertProject: (project) =>
    set((state) => ({
      // Placed by `order`, which is the registry's own, so a write that comes
      // back here lands where the registry already holds it. Sorting by name
      // instead is what moved a renamed project — and every project it passed —
      // out from under the `⌘1`–`⌘9` its human had in their fingers (LC-259y).
      projects: renumbered(
        [
          ...state.projects.filter((item) => item.id !== project.id),
          project,
        ].sort((left, right) => left.order - right.order),
      ),
    })),
  removeProjectReference: (projectId) =>
    set((state) => ({
      projects: renumbered(
        state.projects.filter((project) => project.id !== projectId),
      ),
      activeProjectId:
        state.activeProjectId === projectId ? undefined : state.activeProjectId,
      tickets: state.activeProjectId === projectId ? [] : state.tickets,
      lastEvent:
        state.activeProjectId === projectId ? undefined : state.lastEvent,
      externalMarks:
        state.activeProjectId === projectId ? {} : state.externalMarks,
      error: state.activeProjectId === projectId ? undefined : state.error,
    })),
  markProjectReachable: (projectId, reachable) =>
    set((state) => ({
      projects: state.projects.map((project) =>
        project.id === projectId ? { ...project, reachable } : project,
      ),
    })),
  setActiveProjectId: (projectId) =>
    set({
      activeProjectId: projectId,
      tickets: [],
      generation: 0,
      lastSequence: 0,
      lastEvent: undefined,
      externalMarks: {},
      reconciling: false,
      error: undefined,
    }),
  setAppearance: (appearance) => set({ appearance }),
  applySnapshot: (snapshot) =>
    set((state) => {
      const switchingProject = state.activeProjectId !== snapshot.project.id;
      return {
        activeProjectId: snapshot.project.id,
        // Rows in hand are proof the folder answered, so a snapshot is what
        // takes an unreachable flag back (LC-141). Only that one field: the
        // engine rebuilds its copy of the project from `longclaw.yaml`, which
        // holds neither the star nor the place, so adopting the whole reference
        // would unstar a project and move it to the top of the sidebar by
        // reading its tickets (LC-259y).
        projects: reachableAgain(state.projects, snapshot.project.id),
        tickets: [...snapshot.tickets].sort(byKey),
        generation: snapshot.generation,
        // The snapshot's own boundary is what makes recovery converge: it says
        // which events these rows already account for, so the next incremental
        // event is judged against the truth rather than against a high-water mark
        // left behind by whatever we last happened to see. Never move it
        // backwards — an ordinary focus reconcile can carry an older boundary
        // than the events already applied on top of it.
        lastSequence: switchingProject
          ? snapshot.sequence
          : Math.max(state.lastSequence, snapshot.sequence),
        lastEvent: switchingProject ? undefined : state.lastEvent,
        // An index rebuild keeps its acknowledgements: the index is disposable,
        // but what an agent just did to the files is not.
        externalMarks: switchingProject ? {} : state.externalMarks,
        reconciling: false,
        error: undefined,
      };
    }),
  applyEvent: (envelope, observedAt = Date.now()) => {
    const state = get();
    if (envelope.sequence <= state.lastSequence) return;
    if (state.activeProjectId && envelope.projectId !== state.activeProjectId) {
      return;
    }
    // A different project's engine has its own sequence counter starting at zero,
    // which is why the guard above runs first. Reordering these two would make
    // every project switch look like a gap.
    if (state.reconciling) return;
    if (envelope.sequence > state.lastSequence + 1) {
      // An event was lost. Applying the one in hand would write newer state over
      // rows that are already missing a change, so stop applying and let `App`
      // fetch a snapshot. `lastSequence` deliberately does not advance: adopting
      // the new high-water mark is exactly how the change we never saw becomes
      // unrecoverable.
      set({ reconciling: true, loading: true });
      return;
    }

    const event = envelope.event;
    if (event.type === "ticketChanged") {
      const ticket = event.data.ticket;
      set({
        tickets: [
          ...state.tickets.filter((candidate) => candidate.key !== ticket.key),
          ticket,
        ].sort(byKey),
        externalMarks: {
          ...pruneMarks(state.externalMarks, observedAt),
          [ticket.key]: externalMark(event.data.attribution?.actor, observedAt),
        },
        lastEvent: envelope,
        lastSequence: envelope.sequence,
        error: undefined,
      });
      return;
    }
    if (event.type === "ticketRemoved") {
      set({
        tickets: state.tickets.filter(
          (ticket) => ticket.key !== event.data.ticketKey,
        ),
        externalMarks: without(state.externalMarks, event.data.ticketKey),
        lastEvent: envelope,
        lastSequence: envelope.sequence,
      });
      return;
    }
    if (event.type === "indexRebuilt") {
      set({
        tickets: [...event.data.snapshot.tickets].sort(byKey),
        generation: event.data.snapshot.generation,
        lastEvent: envelope,
        lastSequence: envelope.sequence,
        // A rebuild is a read of the folder that succeeded. `recovered` is the
        // one the engine sends when a project that was reported unreachable
        // answers again, and these rows are the recovery (LC-141).
        projects: reachableAgain(state.projects, envelope.projectId),
      });
      return;
    }
    set({
      lastEvent: envelope,
      lastSequence: envelope.sequence,
      projects: state.projects.map((project) =>
        project.id === envelope.projectId
          ? { ...project, reachable: false }
          : project,
      ),
      // No error. The unreachable state is one centered panel and not a panel
      // under a banner saying the same thing twice (`states.md:80-98`, D-59) —
      // and the panel says it better, because it carries the path and the two
      // actions that answer it.
      error: undefined,
    });
  },
  reconcileFailed: () => set({ reconciling: false, loading: false }),
  applyLocalWrite: (ticket, generation) =>
    set((state) => ({
      tickets: [
        ...state.tickets.filter((item) => item.key !== ticket.key),
        ticket,
      ].sort(byKey),
      generation,
      // The human just wrote this row, so any pending acknowledgement on it has
      // been seen by definition.
      externalMarks: without(state.externalMarks, ticket.key),
      error: undefined,
    })),
  addProvisionalTicket: (ticket) =>
    set((state) => ({
      tickets: [
        ...state.tickets.filter((item) => item.key !== ticket.key),
        ticket,
      ].sort(byKey),
    })),
  removeTicket: (ticketKey) =>
    set((state) => ({
      tickets: state.tickets.filter((ticket) => ticket.key !== ticketKey),
      externalMarks: without(state.externalMarks, ticketKey),
    })),
  reviewTicket: (ticketKey) =>
    set((state) => ({
      externalMarks: without(state.externalMarks, ticketKey),
    })),
  sweepMarks: (now) =>
    set((state) => {
      const pruned = pruneMarks(state.externalMarks, now);
      return pruned === state.externalMarks ? {} : { externalMarks: pruned };
    }),
  appendStreamFrame: (frame) =>
    set((state) => ({ streamFrames: [...state.streamFrames, frame] })),
  clearStreamFrames: () => set({ streamFrames: [] }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
}));
