/** Where the update stands. */
export type UpdateState = "unavailable" | "upToDate" | "available";

/** The version on offer, as the update server describes it. */
export interface UpdateRelease {
  version: string;
  date: string | null;
  /** The release notes the server sent. */
  notes: string | null;
}

/** Everything the pane needs to draw itself. */
export interface UpdateStatus {
  state: UpdateState;
  /** The version that is running. */
  currentVersion: string;
  /** Null unless `state` is "available". */
  available: UpdateRelease | null;
  /** Whether the version on offer is downloaded and verified. */
  downloaded: boolean;
  /**
   * Whether the app turned automatic checks on. The pane shows a person
   * their own choice only when it did.
   */
  automatic: boolean;
  /**
   * When a check last succeeded while the app has been running, in
   * milliseconds since 1970, or null if none has.
   */
  lastSuccessAt: number | null;
  /**
   * The address a person downloads the app from, to be shown beside Restart
   * to update before it is pressed. Present only on Windows, and only if the
   * app set one: the app closes there while the update installs, and may not
   * be there afterwards to say it.
   */
  downloadPage?: string;
}

/** The download, as it happens. */
export type UpdateProgress =
  | { event: "started"; data: { version: string; total: number | null } }
  | { event: "progress"; data: { received: number; total: number | null } }
  | { event: "finished"; data: { version: string } };

/** Every reason an update can fail for. */
export const UPDATE_FAILURE_REASONS: readonly [
  "offline",
  "blocked",
  "badManifest",
  "badSignature",
  "corruptDownload",
  "installFailed",
  "unavailable",
  "writeInFlight",
];

export type UpdateFailureReason = (typeof UPDATE_FAILURE_REASONS)[number];

/** The reason an error from the plugin carries, or undefined if it has none. */
export function failureReason(error: unknown): UpdateFailureReason | undefined;

/**
 * The app's own words for why it refused a restart, or undefined for any
 * other error.
 */
export function refusedByApp(error: unknown): string | undefined;

/**
 * Whether an error says that this copy of the app cannot update itself. Its
 * `context.reason` is one of a closed set: "platform", "volume" or
 * "install".
 */
export function isUnsupported(error: unknown): boolean;

/** What is passed with a check nobody pressed for. */
export interface UpdateSchedule {
  /** Whether the person has automatic checks on. */
  automatic: boolean;
  /** When a check last succeeded, in milliseconds since 1970, or null. */
  lastSuccessAt: number | null;
}

/** The calls to the plugin. */
export interface Updater {
  status(): Promise<UpdateStatus>;
  checkNow(): Promise<UpdateStatus>;
  checkScheduled(schedule: UpdateSchedule): Promise<UpdateStatus>;
  nextCheck(schedule: UpdateSchedule): Promise<number | null>;
  download(onProgress: (frame: UpdateProgress) => void): Promise<UpdateStatus>;
  install(): Promise<void>;
  openDownloadPage(): Promise<void>;
  openReleaseNotes(): Promise<void>;
}

/** Tauri's `invoke` and `Channel`. */
export interface TauriCore {
  invoke: (command: string, args?: Record<string, unknown>) => Promise<any>;
  Channel: new () => { onmessage: (message: any) => void };
}

export function createUpdater(core: TauriCore): Updater;

/** Where the app stores the person's choice and the last successful check. */
export interface UpdateStore {
  /** Whether the person has automatic checks on. */
  readAutomatic(): boolean;
  writeAutomatic(automatic: boolean): void;
  /** Milliseconds since 1970, or undefined if no check ever succeeded. */
  readLastSuccess(): number | undefined;
  writeLastSuccess(at: number): void;
}

export function scheduleFrom(store: UpdateStore): UpdateSchedule;

export function rememberSuccess(
  store: UpdateStore,
  status: UpdateStatus | undefined,
): void;

export interface ScheduleOptions {
  updater: Pick<Updater, "checkScheduled" | "nextCheck">;
  store: UpdateStore;
  /** Told the status after each scheduled check that did not fail. */
  onStatus?: (status: UpdateStatus) => void;
  /** Runs its argument once the window has painted. For a test. */
  afterFirstPaint?: (run: () => void) => void;
  /** Runs its argument once the window is idle. For a test. */
  whenIdle?: (run: () => void) => void;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  /**
   * Calls its argument each time the window is shown again or takes the
   * keyboard, and gives back what stops it. By default it listens for the
   * page becoming visible and for the window's focus. For a test.
   */
  onShown?: (run: () => void) => () => void;
}

export interface Schedule {
  /** Waits for the first paint and the first idle moment, then schedules. */
  start(): void;
  /** Asks the plugin again when the next check is due. */
  reschedule(): Promise<void>;
  stop(): void;
}

export function createSchedule(options: ScheduleOptions): Schedule;

export function describeBytes(bytes: number): string;

export function describeLastChecked(
  at: number | undefined,
  now?: number,
): string;

/** Every string the pane shows or reads out. */
export interface UpdateWording {
  version: (version: string) => string;
  /** The line under the version, for when a check last succeeded. */
  lastChecked: (at: number | undefined) => string;
  bytes: (bytes: number) => string;
  automaticLabel: string;
  automaticNote: string;
  check: string;
  checking: string;
  upToDate: string;
  availableTitle: (version: string) => string;
  availableDate: (date: string) => string;
  notesAria: (version: string) => string;
  fullNotes: string;
  fullNotesAria: (version: string) => string;
  fullNotesTitle: string;
  download: string;
  progress: (received: string, total: string) => string;
  ready: string;
  restart: string;
  /**
   * Shown beside Restart to update where the app closes while it updates,
   * with the download page's address on the line after it. The English one is
   * used if it is left out.
   */
  closesNote?: string;
  /** Shown beside Restart to update while a save holds it back. */
  restartBlocked: string;
  /**
   * Shown after a press that was refused because a save was running, beside
   * Try again. The English one is used if it is left out.
   */
  restartRefused?: string;
  restarting: string;
  checkFailed: string;
  verifyFailed: string;
  downloadFailed: string;
  installFailed: string;
  retry: string;
  downloadPage: string;
  openFailed: string;
  unavailable: string;
  /** Read out once when a check finds a version. */
  liveAvailable: (version: string) => string;
  /** Read out once when a download is verified. */
  liveReady: (version: string) => string;
  /** Read out when a restart is refused because a save is running. */
  liveBlocked: string;
}

export const DEFAULT_WORDING: Readonly<UpdateWording>;

export function failureSentence(
  wording: UpdateWording,
  reason: UpdateFailureReason | undefined,
): string;
