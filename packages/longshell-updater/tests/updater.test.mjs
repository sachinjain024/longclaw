// The calls to the plugin, the schedule for automatic checks and the words,
// with no page and no app: a recorded `invoke`, and timers a test fires by
// hand.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_WORDING,
  createSchedule,
  createUpdater,
  describeBytes,
  describeLastChecked,
  failureReason,
  failureSentence,
  isUnsupported,
  refusedByApp,
  rememberSuccess,
  scheduleFrom,
  UPDATE_FAILURE_REASONS,
} from "../index.js";

const DAY = 24 * 60 * 60 * 1000;

/** A store in memory, as an app's would be on disk. */
function memoryStore({ automatic = true, lastSuccess } = {}) {
  const held = { automatic, lastSuccess };
  return {
    held,
    readAutomatic: () => held.automatic,
    writeAutomatic: (on) => (held.automatic = on),
    readLastSuccess: () => held.lastSuccess,
    writeLastSuccess: (at) => (held.lastSuccess = at),
  };
}

/** Lets every promise that is ready run. */
const settle = () => new Promise((done) => setImmediate(done));

/**
 * A schedule over a plugin that answers what the test says, with the first
 * paint, the first idle moment and the timer all held until the test lets
 * each go.
 */
function harness({ store = memoryStore(), nextCheck, checkScheduled } = {}) {
  const asked = [];
  const held = { paint: undefined, idle: undefined, timers: [], shown: [] };
  const statuses = [];
  const updater = {
    nextCheck: async (schedule) => {
      asked.push(["nextCheck", schedule]);
      return nextCheck(schedule);
    },
    checkScheduled: async (schedule) => {
      asked.push(["check", schedule]);
      return checkScheduled(schedule);
    },
  };
  const schedule = createSchedule({
    updater,
    store,
    onStatus: (status) => statuses.push(status),
    afterFirstPaint: (run) => (held.paint = run),
    whenIdle: (run) => (held.idle = run),
    setTimer: (run, ms) => {
      const timer = { run, ms, cleared: false };
      held.timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => (timer.cleared = true),
    onShown: (run) => {
      held.shown.push(run);
      return () => held.shown.splice(held.shown.indexOf(run), 1);
    },
  });
  const live = () => held.timers.filter((timer) => !timer.cleared);
  return { schedule, asked, held, statuses, store, live };
}

test("each call names the plugin's command, and none carries an address", async () => {
  const calls = [];
  class Channel {}
  const updater = createUpdater({
    invoke: async (command, args) => {
      calls.push([command, args]);
    },
    Channel,
  });
  const schedule = { automatic: true, lastSuccessAt: 5 };
  const onProgress = () => {};

  await updater.status();
  await updater.checkNow();
  await updater.checkScheduled(schedule);
  await updater.nextCheck(schedule);
  await updater.download(onProgress);
  await updater.install();
  await updater.openDownloadPage();
  await updater.openReleaseNotes();

  assert.deepEqual(
    calls.map(([command]) => command),
    [
      "plugin:longshell-updater|status",
      "plugin:longshell-updater|check",
      "plugin:longshell-updater|check",
      "plugin:longshell-updater|next_check",
      "plugin:longshell-updater|download",
      "plugin:longshell-updater|install",
      "plugin:longshell-updater|open_download_page",
      "plugin:longshell-updater|open_release_notes",
    ],
  );
  assert.deepEqual(calls[1][1], { force: true });
  assert.deepEqual(calls[2][1], { force: false, schedule });
  assert.deepEqual(calls[3][1], { schedule });
  assert.ok(calls[4][1].onProgress instanceof Channel);
  assert.equal(calls[4][1].onProgress.onmessage, onProgress);
  for (const index of [0, 5, 6, 7]) assert.equal(calls[index][1], undefined);
});

test("nothing is asked of the plugin before the first paint and the first idle moment", async () => {
  const { schedule, asked, held, live } = harness({
    nextCheck: () => 0,
    checkScheduled: () => ({ lastSuccessAt: 10 }),
  });

  schedule.start();
  await settle();
  assert.deepEqual(asked, [], "before the first paint");
  assert.equal(held.idle, undefined, "idle is not waited for before a paint");

  held.paint();
  await settle();
  assert.deepEqual(asked, [], "painted, and not yet idle");

  held.idle();
  await settle();
  assert.deepEqual(
    asked.map(([what]) => what),
    ["nextCheck"],
  );
  // Due now, so the timer is for no wait at all, and the check is its.
  assert.equal(live().length, 1);
  assert.equal(live()[0].ms, 0);
});

test("the next check is set for the moment it is due, and the one after from the plugin's new answer", async () => {
  const waits = [3 * 60 * 60 * 1000, DAY];
  const { schedule, asked, held, statuses, store, live } = harness({
    store: memoryStore({ lastSuccess: 1_000 }),
    nextCheck: () => waits.shift(),
    checkScheduled: () => ({ state: "upToDate", lastSuccessAt: 90_000 }),
  });

  schedule.start();
  held.paint();
  held.idle();
  await settle();
  assert.equal(live()[0].ms, 3 * 60 * 60 * 1000, "not counted from opening");
  assert.deepEqual(asked[0], [
    "nextCheck",
    { automatic: true, lastSuccessAt: 1_000 },
  ]);

  live()[0].run();
  await settle();
  assert.deepEqual(
    asked.map(([what]) => what),
    ["nextCheck", "check", "nextCheck"],
  );
  assert.equal(store.held.lastSuccess, 90_000, "the success is stored");
  assert.deepEqual(statuses, [{ state: "upToDate", lastSuccessAt: 90_000 }]);
  assert.equal(held.timers.at(-1).ms, DAY, "a day after it");
});

test("no timer is set while no automatic check will be made", async () => {
  const { schedule, held, live } = harness({
    store: memoryStore({ automatic: false }),
    nextCheck: () => null,
    checkScheduled: () => assert.fail("no check is asked for"),
  });

  schedule.start();
  held.paint();
  held.idle();
  await settle();

  assert.equal(live().length, 0);
});

test("turning automatic checks on asks again, and an overdue check runs then", async () => {
  const store = memoryStore({ automatic: false });
  const { schedule, asked, held, live } = harness({
    store,
    nextCheck: (given) => (given.automatic ? 0 : null),
    checkScheduled: () => ({ lastSuccessAt: 7 }),
  });
  schedule.start();
  held.paint();
  held.idle();
  await settle();
  assert.equal(live().length, 0);

  store.writeAutomatic(true);
  await schedule.reschedule();

  assert.equal(live().length, 1);
  assert.equal(live()[0].ms, 0);
  assert.deepEqual(asked.at(-1), [
    "nextCheck",
    { automatic: true, lastSuccessAt: null },
  ]);
});

test("a reschedule replaces the timer, and one made before the first idle moment asks nothing", async () => {
  const { schedule, asked, held, live } = harness({
    nextCheck: () => DAY,
    checkScheduled: () => ({}),
  });

  await schedule.reschedule();
  assert.deepEqual(asked, [], "not before the app is idle");

  schedule.start();
  held.paint();
  held.idle();
  await settle();
  await schedule.reschedule();
  assert.equal(held.timers.length, 2);
  assert.equal(live().length, 1, "the first was cleared");

  schedule.stop();
  assert.equal(live().length, 0);
});

test("a scheduled check that fails is quiet, stores nothing, and the next is still arranged", async () => {
  const { schedule, held, statuses, store, live } = harness({
    nextCheck: () => 0,
    checkScheduled: () => {
      throw { code: "io", context: { reason: "offline" } };
    },
  });
  schedule.start();
  held.paint();
  held.idle();
  await settle();

  live()[0].run();
  await settle();

  assert.deepEqual(statuses, []);
  assert.equal(store.held.lastSuccess, undefined, "Last checked is unchanged");
  assert.equal(held.timers.length, 2);
});

test("a window shown before the first idle moment asks nothing", async () => {
  const { schedule, asked, held } = harness({
    nextCheck: () => 0,
    checkScheduled: () => ({}),
  });

  schedule.start();
  assert.equal(held.shown.length, 0, "nothing listens before a paint");
  held.paint();
  assert.equal(held.shown.length, 0, "nor before the app is idle");
  await settle();

  assert.deepEqual(asked, []);
});

test("a window shown again asks when the next check is due, and makes no check that is not", async () => {
  const waits = [DAY, DAY - 8 * 60 * 60 * 1000];
  const { schedule, asked, held, live } = harness({
    nextCheck: () => waits.shift(),
    checkScheduled: () => assert.fail("no check is due"),
  });
  schedule.start();
  held.paint();
  held.idle();
  await settle();
  assert.equal(live()[0].ms, DAY);

  // The machine slept for eight hours, and the timer did not count them.
  held.shown[0]();
  await settle();

  assert.deepEqual(
    asked.map(([what]) => what),
    ["nextCheck", "nextCheck"],
    "asking is not a check",
  );
  assert.equal(live().length, 1, "the old timer was replaced");
  assert.equal(live()[0].ms, DAY - 8 * 60 * 60 * 1000);
});

test("a check that fell due while the window was away is made when it is shown again", async () => {
  const waits = [DAY, 0, DAY];
  const { schedule, asked, held, statuses, live } = harness({
    nextCheck: () => waits.shift(),
    checkScheduled: () => ({ state: "upToDate", lastSuccessAt: 5 }),
  });
  schedule.start();
  held.paint();
  held.idle();
  await settle();

  held.shown[0]();
  await settle();
  assert.equal(live()[0].ms, 0, "due now");
  live()[0].run();
  await settle();

  assert.deepEqual(
    asked.map(([what]) => what),
    ["nextCheck", "nextCheck", "check", "nextCheck"],
  );
  assert.equal(statuses.length, 1);
  assert.equal(held.timers.at(-1).ms, DAY);
});

test("a window shown while a check is running does not ask for a second", async () => {
  let finish;
  const { schedule, asked, held, live } = harness({
    nextCheck: () => 0,
    checkScheduled: () => new Promise((done) => (finish = done)),
  });
  schedule.start();
  held.paint();
  held.idle();
  await settle();
  live()[0].run();
  await settle();

  held.shown[0]();
  held.shown[0]();
  await settle();
  assert.deepEqual(
    asked.map(([what]) => what),
    ["nextCheck", "check"],
    "the check that is running arranges the next",
  );

  finish({ lastSuccessAt: 9 });
  await settle();
  assert.deepEqual(
    asked.map(([what]) => what),
    ["nextCheck", "check", "nextCheck"],
  );
});

test("a stopped schedule no longer listens for the window", async () => {
  const { schedule, asked, held } = harness({
    nextCheck: () => DAY,
    checkScheduled: () => ({}),
  });
  schedule.start();
  held.paint();
  held.idle();
  await settle();
  assert.equal(held.shown.length, 1);

  schedule.stop();

  assert.equal(held.shown.length, 0);
  assert.equal(asked.length, 1);
});

test("only a later success is stored", () => {
  const store = memoryStore({ lastSuccess: 500 });

  rememberSuccess(store, { lastSuccessAt: null });
  rememberSuccess(store, { lastSuccessAt: 400 });
  rememberSuccess(store, undefined);
  assert.equal(store.held.lastSuccess, 500);

  rememberSuccess(store, { lastSuccessAt: 900 });
  assert.equal(store.held.lastSuccess, 900);
  assert.deepEqual(scheduleFrom(store), {
    automatic: true,
    lastSuccessAt: 900,
  });
});

test("a reason the plugin names is read from an error, and any other is none", () => {
  for (const reason of UPDATE_FAILURE_REASONS) {
    assert.equal(failureReason({ context: { reason } }), reason);
  }
  assert.equal(failureReason({ context: { reason: "install" } }), undefined);
  assert.equal(failureReason(new Error("no")), undefined);
  assert.equal(failureReason(undefined), undefined);
  assert.equal(isUnsupported({ code: "unsupported" }), true);
  assert.equal(isUnsupported({ code: "io" }), false);
});

test("an app's own reason for refusing a restart is read, and no other message is", () => {
  const no = { code: "conflict", message: "An import is running." };
  assert.equal(
    refusedByApp({ ...no, context: { refusedBy: "app" } }),
    "An import is running.",
  );
  assert.equal(refusedByApp({ ...no, context: {} }), undefined);
  assert.equal(refusedByApp(new Error("no")), undefined);
  assert.equal(refusedByApp(undefined), undefined);
});

test("each failure has its sentence, and an unknown one says the check failed", () => {
  const said = (reason) => failureSentence(DEFAULT_WORDING, reason);

  assert.equal(said("badSignature"), DEFAULT_WORDING.verifyFailed);
  assert.equal(said("corruptDownload"), DEFAULT_WORDING.downloadFailed);
  assert.equal(said("installFailed"), DEFAULT_WORDING.installFailed);
  assert.equal(said("unavailable"), DEFAULT_WORDING.unavailable);
  assert.equal(said("writeInFlight"), DEFAULT_WORDING.restartBlocked);
  for (const reason of ["offline", "blocked", "badManifest", undefined]) {
    assert.equal(said(reason), DEFAULT_WORDING.checkFailed);
  }
});

test("the two numbers the pane shows are said coarsely", () => {
  const now = 10 * DAY;

  assert.equal(describeLastChecked(undefined, now), "Not checked yet");
  assert.equal(describeLastChecked(now - 20_000, now), "Last checked just now");
  assert.equal(
    describeLastChecked(now - 60_000, now),
    "Last checked 1 minute ago",
  );
  assert.equal(
    describeLastChecked(now - 3 * 60 * 60_000, now),
    "Last checked 3 hours ago",
  );
  assert.equal(
    describeLastChecked(now - 2 * DAY, now),
    "Last checked 2 days ago",
  );
  // A check made in the future is never a negative age.
  assert.equal(describeLastChecked(now + DAY, now), "Last checked just now");
  assert.equal(describeBytes(512 * 1024), "512 KB");
  assert.equal(describeBytes(6.26 * 1024 * 1024), "6.3 MB");
});
