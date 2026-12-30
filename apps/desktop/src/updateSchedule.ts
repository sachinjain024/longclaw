/**
 * What LongClaw gives `@longshell/updater`, the window's half of the Longshell
 * updater plugin (LC-319p 1.4c): where the person's choice and the last
 * successful check are stored, the calls, and the one schedule.
 *
 * **Rust decides whether a check is made.** A scheduled check carries the
 * choice and the time of the last success, and the plugin reads them before
 * it makes a request: one is due a day after the later of the last success and
 * the last attempt in this run of the app (correction 3). This module only
 * asks at the right moments — after the first paint and the first idle moment
 * (ADR 0014), and again at the moment the plugin says the next one is due.
 *
 * **The store is the device preferences** (ADR 0012), which Rust does not
 * read: the frontend passes what it holds. *Last checked* has always been an
 * ISO time there, and still is.
 */

import {
  createSchedule,
  type Schedule,
  type Updater,
  type UpdateStore,
} from "@longshell/updater";
import {
  checkForUpdate,
  downloadUpdate,
  installUpdate,
  nextUpdateCheck,
  openDownloadPage,
  openReleaseNotes,
  updateStatus,
} from "./api";
import {
  readAutomaticUpdateCheck,
  readLastUpdateCheck,
  rememberAutomaticUpdateCheck,
  rememberUpdateCheck,
} from "./devicePreferences";
import type { UpdateStatus } from "./types";

export const updateStore: UpdateStore = {
  readAutomatic: readAutomaticUpdateCheck,
  writeAutomatic: rememberAutomaticUpdateCheck,
  readLastSuccess() {
    const stored = readLastUpdateCheck();
    if (!stored) return undefined;
    const at = Date.parse(stored);
    // A record that cannot be read is no record at all.
    return Number.isNaN(at) ? undefined : at;
  },
  writeLastSuccess(at) {
    rememberUpdateCheck(new Date(at).toISOString());
  },
};

/**
 * The plugin's calls, through `api.ts`. Each is looked up when it is made, so
 * a test that replaces `api.ts` replaces these.
 */
export const updaterCalls: Updater = {
  status: () => updateStatus(),
  checkNow: () => checkForUpdate(true),
  checkScheduled: (schedule) => checkForUpdate(false, schedule),
  nextCheck: (schedule) => nextUpdateCheck(schedule),
  download: (onProgress) => downloadUpdate(onProgress),
  install: () => installUpdate(),
  openDownloadPage: () => openDownloadPage(),
  openReleaseNotes: () => openReleaseNotes(),
};

let running: Schedule | undefined;

/**
 * Starts the one schedule, and answers with what stops it.
 *
 * Nothing is asked of the plugin until the window has painted and then gone
 * idle: startup has one job, which is to show the board. `requestIdleCallback`
 * where the engine has it; a plain delay is the honest fallback rather than a
 * polyfill that claims to know when the frame is idle.
 */
export function startUpdateSchedule(
  onStatus: (status: UpdateStatus) => void,
): () => void {
  const schedule = createSchedule({
    updater: updaterCalls,
    store: updateStore,
    onStatus,
    afterFirstPaint: (run) => {
      window.requestAnimationFrame(() => run());
    },
    whenIdle: (run) => {
      const idle = window.requestIdleCallback?.bind(window);
      if (idle) idle(() => run(), { timeout: 5_000 });
      else setTimeout(run, 2_000);
    },
  });
  running = schedule;
  schedule.start();
  return () => {
    schedule.stop();
    if (running === schedule) running = undefined;
  };
}

/**
 * Asks the plugin again when the next automatic check is due: a person
 * turned the checks on or off, or pressed *Check now*. Turned on, a check that
 * is already overdue runs then. Nothing happens on a host with no schedule.
 */
export function rescheduleUpdateCheck(): void {
  void running?.reschedule();
}
