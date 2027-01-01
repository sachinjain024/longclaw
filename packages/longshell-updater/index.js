// The window's half of updates: the calls to the updater plugin, the schedule
// for automatic checks, and the words the pane uses unless the app gives its
// own. Nothing here needs React. The pane is in react.js.

/** The plugin's commands, as `invoke` names them. */
const COMMAND = "plugin:longshell-updater|";

/**
 * Every reason an update can fail for, as the plugin names them in an
 * error's `context.reason`.
 */
export const UPDATE_FAILURE_REASONS = Object.freeze([
  "offline",
  "blocked",
  "badManifest",
  "badSignature",
  "corruptDownload",
  "installFailed",
  "unavailable",
  "writeInFlight",
]);

/** The reason an error from the plugin carries, or undefined if it has none. */
export function failureReason(error) {
  const reason = error?.context?.reason;
  return UPDATE_FAILURE_REASONS.includes(reason) ? reason : undefined;
}

/**
 * The app's own words for why it refused a restart, or undefined for any
 * other error. The app set them in Rust, for a person to read.
 */
export function refusedByApp(error) {
  return error?.context?.refusedBy === "app" ? error.message : undefined;
}

/**
 * Whether an error says that this copy of the app cannot update itself: the
 * plugin's `unsupported` code. Downloading and installing answer with it on
 * a copy that can only check.
 */
export function isUnsupported(error) {
  return error?.code === "unsupported";
}

/**
 * The calls to the plugin. `invoke` and `Channel` are Tauri's, from
 * `@tauri-apps/api/core` or `window.__TAURI__.core`.
 *
 * No call takes an address, a key or a file. The app set those in Rust.
 */
export function createUpdater({ invoke, Channel }) {
  return {
    /** What the pane draws. It makes no request. */
    status: () => invoke(`${COMMAND}status`),
    /** _Check now_: always one request. */
    checkNow: () => invoke(`${COMMAND}check`, { force: true }),
    /**
     * A check nobody pressed for. `schedule` is the person's choice and when
     * a check last succeeded. Rust reads it before deciding whether to make
     * a request, and makes none unless one is due.
     */
    checkScheduled: (schedule) =>
      invoke(`${COMMAND}check`, { force: false, schedule }),
    /**
     * How long until the next automatic check is due, in milliseconds, or
     * null if none will be made. It makes no request.
     */
    nextCheck: (schedule) => invoke(`${COMMAND}next_check`, { schedule }),
    /** The first press: fetches and verifies the version on offer. */
    download: (onProgress) => {
      const channel = new Channel();
      channel.onmessage = onProgress;
      return invoke(`${COMMAND}download`, { onProgress: channel });
    },
    /** The second press: installs, and restarts once no save is running. */
    install: () => invoke(`${COMMAND}install`),
    /** Opens the page the app is downloaded from, in the browser. */
    openDownloadPage: () => invoke(`${COMMAND}open_download_page`),
    /** Opens the release notes in the browser. */
    openReleaseNotes: () => invoke(`${COMMAND}open_release_notes`),
  };
}

/** What is passed with a scheduled check, read from where the app stores it. */
export function scheduleFrom(store) {
  return {
    automatic: store.readAutomatic(),
    lastSuccessAt: store.readLastSuccess() ?? null,
  };
}

/**
 * Stores the time of the last successful check, if `status` has a later one
 * than the store does. A failed check never changes it.
 */
export function rememberSuccess(store, status) {
  const at = status?.lastSuccessAt;
  if (typeof at !== "number") return;
  const stored = store.readLastSuccess();
  if (stored === undefined || at > stored) store.writeLastSuccess(at);
}

/** The longest wait a browser's timer takes: a little under 25 days. */
const LONGEST_TIMER = 2 ** 31 - 1;

function defaultAfterFirstPaint(run) {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
  else setTimeout(run, 0);
}

function defaultWhenIdle(run) {
  // Where the browser can say when it is idle, it is asked. A plain wait is
  // the honest fallback where it cannot.
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(run, { timeout: 5_000 });
  } else setTimeout(run, 2_000);
}

/**
 * Calls `run` each time the window is shown again or takes the keyboard:
 * after the machine wakes, or a person comes back to the app. Gives back
 * what stops it.
 */
function defaultOnShown(run) {
  if (typeof document === "undefined" || typeof window === "undefined")
    return () => {};
  const shown = () => {
    if (document.visibilityState !== "hidden") run();
  };
  document.addEventListener("visibilitychange", shown);
  window.addEventListener("focus", shown);
  return () => {
    document.removeEventListener("visibilitychange", shown);
    window.removeEventListener("focus", shown);
  };
}

/**
 * The schedule for automatic checks.
 *
 * `start()` waits for the first paint and then the first idle moment, and
 * only then asks the plugin when a check is due. A check that is due is made
 * then. The next is set for the moment the plugin says it is due, and not
 * counted from when the app opened. `reschedule()` asks again, and is what
 * the app calls when a person turns automatic checks on or off, or presses
 * _Check now_.
 *
 * It also asks again each time the window is shown again or takes the
 * keyboard. A timer may not count the time a machine was asleep, so a check
 * that fell due overnight is made when the person comes back and not a
 * night late. Asking makes no request, and nothing is asked before the first
 * idle moment.
 *
 * The plugin decides whether a request is made. This only asks at the right
 * moments. A check that fails is quiet: nothing is told to anybody.
 */
export function createSchedule({
  updater,
  store,
  onStatus = () => {},
  afterFirstPaint = defaultAfterFirstPaint,
  whenIdle = defaultWhenIdle,
  setTimer = (run, ms) => setTimeout(run, ms),
  clearTimer = (timer) => clearTimeout(timer),
  onShown = defaultOnShown,
}) {
  let stopped = false;
  let unsubscribe;
  let checking = false;
  let ready = false;
  let timer;
  // Each plan replaces the one before it, so a slow answer to an old
  // question cannot set a second timer.
  let plan = 0;

  async function check() {
    checking = true;
    try {
      const status = await updater.checkScheduled(scheduleFrom(store));
      if (stopped) return;
      rememberSuccess(store, status);
      onStatus(status);
    } catch {
      // Quiet. The plugin has recorded the attempt, so the next one is a
      // day away.
    } finally {
      checking = false;
    }
    await arrange();
  }

  async function arrange() {
    // A check that is running arranges the next one when it ends.
    if (stopped || !ready || checking) return;
    const mine = ++plan;
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
    let wait;
    try {
      wait = await updater.nextCheck(scheduleFrom(store));
    } catch {
      return;
    }
    if (stopped || mine !== plan) return;
    // Null: no automatic check will be made. Nothing is scheduled.
    if (typeof wait !== "number") return;
    timer = setTimer(
      () => {
        timer = undefined;
        void check();
      },
      Math.min(wait, LONGEST_TIMER),
    );
  }

  return {
    start() {
      afterFirstPaint(() => {
        whenIdle(() => {
          if (stopped) return;
          ready = true;
          // From here on, and not before: a window shown before the first
          // idle moment asks nothing.
          unsubscribe = onShown(() => void arrange());
          void arrange();
        });
      });
    },
    reschedule() {
      return arrange();
    },
    stop() {
      stopped = true;
      unsubscribe?.();
      unsubscribe = undefined;
      if (timer !== undefined) clearTimer(timer);
      timer = undefined;
    },
  };
}

/** A byte count, as the progress line reads it. */
export function describeBytes(bytes) {
  const megabytes = bytes / (1024 * 1024);
  if (megabytes < 1) return `${Math.max(0, Math.round(bytes / 1024))} KB`;
  return `${megabytes.toFixed(1)} MB`;
}

/**
 * How long ago a check last succeeded, in words. Coarse on purpose: the
 * question it answers is "is this roughly current".
 */
export function describeLastChecked(at, now = Date.now()) {
  if (typeof at !== "number") return "Not checked yet";
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return "Last checked just now";
  if (minutes < 60) {
    return `Last checked ${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `Last checked ${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  const days = Math.floor(hours / 24);
  return `Last checked ${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * Every string the pane shows or reads out, in English. An app passes its
 * own for any of them.
 */
export const DEFAULT_WORDING = Object.freeze({
  version: (version) => `Version ${version}`,
  lastChecked: describeLastChecked,
  bytes: describeBytes,
  automaticLabel: "Check for updates automatically",
  automaticNote: "Once a day, and when the app opens.",
  check: "Check now",
  checking: "Checking…",
  upToDate: "You’re on the latest version.",
  availableTitle: (version) => `${version} is available`,
  availableDate: (date) => `Released ${date}`,
  notesAria: (version) => `Release notes for ${version}`,
  fullNotes: "Full release notes",
  fullNotesAria: (version) => `Full release notes for ${version}`,
  fullNotesTitle: "Opens in your browser",
  download: "Update",
  progress: (received, total) => `Downloading… ${received} of ${total}`,
  ready: "Downloaded and verified.",
  restart: "Restart to update",
  // Followed by the address, on its own line.
  closesNote:
    "The app closes while it updates. If it doesn’t come back, open it yourself. If it won’t open, install it from:",
  // Beside a restart that is held while a save runs.
  restartBlocked: "Waiting for a save to finish.",
  // After a press that a save refused. Nothing waits then.
  restartRefused: "A save was still running. Try again.",
  restarting: "Restarting…",
  checkFailed: "Couldn’t check for updates.",
  verifyFailed: "The download couldn’t be verified and was discarded.",
  downloadFailed: "The download didn’t finish.",
  installFailed: "The update couldn’t be installed.",
  retry: "Try again",
  downloadPage: "Open the download page",
  openFailed: "Couldn’t open the browser.",
  unavailable: "This copy of the app can’t update itself.",
  liveAvailable: (version) => `Version ${version} is available.`,
  liveReady: (version) =>
    `Version ${version} is downloaded. Restart to update.`,
  liveBlocked: "A save was still running. Try again.",
});

/** The sentence for a failure, from `wording`. */
export function failureSentence(wording, reason) {
  switch (reason) {
    case "badSignature":
      return wording.verifyFailed;
    case "corruptDownload":
      return wording.downloadFailed;
    case "installFailed":
      return wording.installFailed;
    case "unavailable":
      return wording.unavailable;
    case "writeInFlight":
      return wording.restartRefused ?? DEFAULT_WORDING.restartRefused;
    default:
      return wording.checkFailed;
  }
}
