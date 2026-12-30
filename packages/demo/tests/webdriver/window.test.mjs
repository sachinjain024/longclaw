// The demo app, driven as a person would use it: it opens a window, a note
// typed into that window is saved, and a window left somewhere and opened
// again comes back with its size, its place, its display and whether it was
// maximized. Its page zooms, by its buttons and by the items in the menu, and
// the level comes back too. Its page switches theme, by the mouse and by the
// arrow keys, between presets and between light, dark and the system's
// appearance, and the choice comes back too.
//
// Build the test build first: cargo build --features webdriver
// Then, from the demo's folder: node --test tests/webdriver/window.test.mjs

import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { launch, until } from "./driver.mjs";

let dataFolder;
let app;

before(async () => {
  dataFolder = mkdtempSync(join(tmpdir(), "longshell-demo-"));
  app = await launch({ dataFolder });
});

after(async () => {
  await app?.quit();
  rmSync(dataFolder, { recursive: true, force: true });
});

test("an app that exits as it starts is reported at once", async (t) => {
  // Node, given nothing to run and nothing to read, exits straight away.
  const started = Date.now();

  await assert.rejects(
    launch({ dataFolder, program: process.execPath }),
    (error) => /exited before it could be driven/.test(error.cause?.message),
  );

  const took = Date.now() - started;
  t.diagnostic(
    `an app that exited as it started was reported after ${took} ms`,
  );
  assert.ok(took < 10_000, `${took} ms`);
});

test("the app launches and its window can be read", async (t) => {
  const { session } = app;

  // The server answers before the page has loaded, and a page that has not
  // loaded has no title.
  const title = await until("the window to show its page", async () => {
    return (await session.title()) || undefined;
  });
  const windows = await session.windows();
  // A window is given its size a moment after it is opened.
  const frame = await until("the window to have a size", async () => {
    const now = await session.frame();
    return now.width > 0 && now.height > 0 ? now : undefined;
  });
  const heading = await until("the page to show its heading", async () => {
    return (await session.text("h1")) || undefined;
  });

  t.diagnostic(
    `on ${process.platform}, process ${app.pid} has ${windows.length} window, ` +
      `titled "${title}", ${frame.width} by ${frame.height}, with the heading "${heading}"`,
  );
  assert.equal(title, "Longshell Demo");
  assert.equal(windows.length, 1);
  assert.equal(heading, "Longshell Demo");
});

test("a note typed into the window is saved through the foundation", async (t) => {
  const { session } = app;
  const words = "Milk, eggs and a new pen.";
  const status = () => session.text("#status");

  await until("the window to say there is no note", async () => {
    return (await status()) === "No note saved yet.";
  });

  await session.type("#note", words);
  await session.click("#save");
  await until("the window to say the note is saved", async () => {
    return (await status()) === "Saved.";
  });

  // The file is the note, whole, and the write left nothing else behind.
  // The window's own record may be beside it: on Linux the menu bar resizes
  // the window as it opens, and the app saves where the window then is. So
  // may that record's temporary file, if the listing falls inside a save of
  // it, as it once did on Windows. A temporary file of the note's would
  // still fail here.
  assert.equal(readFileSync(join(dataFolder, "note.txt"), "utf8"), words);
  assert.deepEqual(
    readdirSync(dataFolder).filter(
      (name) =>
        name !== "window-state.json" && !name.startsWith(".window-state.json."),
    ),
    ["note.txt"],
  );

  // The window reads the note back from the file when it opens again. The
  // wait is on the status, which the new page writes last and the old page
  // never showed. The field is no sign: the old page holds the words too,
  // and a reloaded field can hold them before the file has been read.
  await session.reload();
  await until("the reloaded window to say this is the saved note", async () => {
    return (await status()) === "This is the saved note.";
  });
  assert.equal(await session.value("#note"), words);
  t.diagnostic(
    `on ${process.platform}, the note was saved to ${join(dataFolder, "note.txt")} and read back after a reload`,
  );
});

// --- Where the window comes back ---
//
// Every frame here is read through WebDriver, which gives the window's outer
// frame as the system reports it. Each launch is its own process: the app is
// ended and started again, as a person would quit it and open it.

/** How far apart, in points, two readings of one frame may be. */
const SAME = 2;

const folders = [];
const running = new Set();

function newFolder() {
  const folder = mkdtempSync(join(tmpdir(), "longshell-demo-window-"));
  folders.push(folder);
  return folder;
}

/** Starts the app and waits until its window has a size and its page is up. */
async function open(dataFolder, env) {
  const app = await launch({ dataFolder, env });
  running.add(app);
  const { session } = app;
  await until("the window to have a size", async () => {
    const now = await session.frame();
    return now.width > 0 && now.height > 0;
  });
  await until("the page to say what was restored", async () => {
    return (await session.attribute("#window", "data-restored")) !== null;
  });
  return app;
}

async function quit(app) {
  running.delete(app);
  await app.quit();
}

after(async () => {
  for (const app of running) await app.quit();
  for (const folder of folders)
    rmSync(folder, { recursive: true, force: true });
});

/** What the window plugin told the page the launch restored. */
async function restored(session) {
  return JSON.parse(await session.attribute("#window", "data-restored"));
}

/** The record the app keeps, or nothing if it has written none yet. */
function record(dataFolder) {
  try {
    return JSON.parse(
      readFileSync(join(dataFolder, "window-state.json"), "utf8"),
    );
  } catch {
    return undefined;
  }
}

const near = (a, b) => Math.abs(a - b) <= SAME;
const sameSize = (a, b) => near(a.width, b.width) && near(a.height, b.height);
const sameFrame = (a, b) => sameSize(a, b) && near(a.x, b.x) && near(a.y, b.y);
const say = (frame) =>
  `${frame.width} by ${frame.height} at ${frame.x}, ${frame.y}`;

/** The window's frame, once two readings in a row agree. */
async function settledFrame(session) {
  let last;
  return until("the window to stop moving", async () => {
    const now = await session.frame();
    const still = last && sameFrame(now, last);
    last = now;
    return still ? now : undefined;
  });
}

// What the first test leaves for the ones after it.
let left;

test("a window left at a size and place comes back there, on its display", async (t) => {
  const dataFolder = newFolder();
  let app = await open(dataFolder);

  // Nothing was saved, and the window says so.
  assert.equal((await restored(app.session)).saved, "none");
  const first = await settledFrame(app.session);
  // The app configures a content size of 800 by 600. Windows takes the
  // app's menu bar out of a window's content after it is sized, and the
  // plugin sizes the content again there, so on Windows the page is
  // measured: it must not be short by the menu bar. The other two are not
  // fitted, and their page is shorter than 600: by the menu bar on Linux,
  // and by the title bar on macOS, where the configured size is the
  // window's outer size. The size is printed for all three.
  const [pageWide, pageHigh] = await app.session.run(
    "return [window.innerWidth, window.innerHeight]",
  );
  if (process.platform === "win32") {
    assert.ok(
      near(pageWide, 800) && near(pageHigh, 600),
      `the page of a first launch is ${pageWide} by ${pageHigh} and should be 800 by 600`,
    );
  }

  // A person drags the window and resizes it. This place fits on any screen.
  await app.session.setFrame({ x: 72, y: 96, width: 540, height: 420 });
  const placed = await settledFrame(app.session);
  assert.ok(
    !sameFrame(placed, first),
    `the window did not move: it is ${say(placed)}, and was ${say(first)}`,
  );

  // The app writes where the window is a moment after it stops moving.
  const saved = await until("the app to save where the window is", () => {
    const now = record(dataFolder);
    return now && sameFrame(now.frame, placed) && !now.zoomed ? now : undefined;
  });
  assert.ok(saved.display.name !== undefined);
  // The write left no temporary file beside the record.
  assert.deepEqual(readdirSync(dataFolder), ["window-state.json"]);

  await quit(app);
  app = await open(dataFolder);

  const back = await until(
    "the window to come back where it was",
    async () => {
      const now = await app.session.frame();
      return sameFrame(now, placed) ? now : undefined;
    },
    { within: 10_000 },
  ).catch(async (error) => {
    const now = await app.session.frame();
    assert.fail(
      `the window was left ${say(placed)} and came back ${say(now)} (${error.message})`,
    );
  });
  const told = await restored(app.session);
  assert.deepEqual(told, {
    saved: "restored",
    size: true,
    position: true,
    maximized: false,
    display: saved.display.name,
  });
  assert.equal(
    await app.session.text("#window"),
    "It came back at the size and place it was left.",
  );
  t.diagnostic(
    `on ${process.platform}, a first launch was ${say(first)} with a page of ${pageWide} by ${pageHigh}; the window was left ${say(placed)} ` +
      `on the display "${saved.display.name}" and came back ${say(back)} on "${told.display}"`,
  );

  left = { dataFolder, placed, saved, app };
});

test("a first launch closed untouched comes back the same size", async (t) => {
  const dataFolder = newFolder();
  let app = await open(dataFolder);
  const first = await settledFrame(app.session);

  // Nobody moves or resizes the window. It is closed as its close button
  // closes it, which ends the app, and the app saves the window as it ends.
  // The answer to the close may be lost as the app ends.
  await app.session.close().catch(() => undefined);
  await until("the app to end when its window is closed", () => app.ended(), {
    within: 10_000,
  });
  running.delete(app);
  const saved = record(dataFolder);
  assert.ok(saved, "closing the window left no record of it");

  app = await open(dataFolder);
  const back = await until(
    "the window to come back the size it was",
    async () => {
      const now = await app.session.frame();
      return sameSize(now, first) ? now : undefined;
    },
    { within: 10_000 },
  ).catch(async (error) => {
    const now = await app.session.frame();
    assert.fail(
      `a first launch was ${say(first)}, was closed untouched, and came back ${say(now)} ` +
        `from the record ${JSON.stringify(saved)} (${error.message})`,
    );
  });
  assert.equal((await restored(app.session)).saved, "restored");
  t.diagnostic(
    `on ${process.platform}, a first launch was ${say(first)}; closed untouched, it left the record ` +
      `${JSON.stringify(saved.frame)} with a title bar of ${saved.title_bar}, and came back ${say(back)}`,
  );
  await quit(app);
});

test("a window left maximized comes back maximized, with the frame to return to kept", async (t) => {
  assert.ok(left, "the test before this one leaves the window this one uses");
  const { dataFolder, placed } = left;
  let { app } = left;

  await app.session.maximize();
  const maximized = await settledFrame(app.session);
  assert.ok(
    maximized.width > placed.width && maximized.height > placed.height,
    `the window did not grow: it is ${say(maximized)}`,
  );
  // Saved as maximized, and the frame kept is the one from before.
  await until("the app to save that the window is maximized", () => {
    const now = record(dataFolder);
    return now && now.zoomed && sameFrame(now.frame, placed);
  });

  await quit(app);
  app = await open(dataFolder);

  const back = await until(
    "the window to come back maximized",
    async () => {
      const now = await app.session.frame();
      return sameFrame(now, maximized) ? now : undefined;
    },
    { within: 10_000 },
  ).catch(async (error) => {
    const now = await app.session.frame();
    assert.fail(
      `the window was left maximized at ${say(maximized)} and came back ${say(now)} (${error.message})`,
    );
  });
  const told = await restored(app.session);
  assert.equal(told.saved, "restored");
  assert.equal(told.maximized, true);
  assert.equal(
    await app.session.text("#window"),
    "It came back maximized, as it was left.",
  );
  // Coming back maximized did not replace the frame to return to.
  const kept = record(dataFolder);
  assert.ok(kept.zoomed && sameFrame(kept.frame, placed), JSON.stringify(kept));
  t.diagnostic(
    `on ${process.platform}, the window was left maximized at ${say(maximized)} and came back ${say(back)}; ` +
      `the frame it returns to is still ${say(kept.frame)}`,
  );
  await quit(app);
});

test("a window saved on a display that is gone opens on one that is there", async (t) => {
  assert.ok(left, "the first test leaves the record this one changes");
  const dataFolder = newFolder();
  // The record a window leaves on a second display, far to the right, which
  // has since been unplugged.
  const gone = {
    ...left.saved,
    zoomed: false,
    frame: { x: 9200, y: 180, width: 540, height: 420 },
    display: {
      name: "A display that was unplugged",
      x: 9000,
      y: 0,
      width: 1920,
      height: 1080,
    },
  };
  writeFileSync(join(dataFolder, "window-state.json"), JSON.stringify(gone));

  const app = await open(dataFolder);

  const frame = await settledFrame(app.session);
  const [screenWidth, screenHeight] = await app.session.run(
    "return [screen.width, screen.height]",
  );
  const told = await restored(app.session);
  assert.equal(told.saved, "displayGone");
  assert.equal(told.display, left.saved.display.name);
  // On Windows the saved title bar holds the app's menu bar, and a window
  // is sized there without counting one. The window is the configured
  // content with what was measured around it, and is not short by the menu
  // bar. Only Windows is fitted, so only Windows is measured.
  if (process.platform === "win32") {
    const decided = {
      width: 800 + (left.saved.side_borders ?? 0),
      height: 600 + left.saved.title_bar,
    };
    assert.ok(
      sameSize(frame, decided),
      `the window is ${say(frame)} and should be ${decided.width} by ${decided.height}`,
    );
  }
  // All of it is on the display that is there, and none of it where the
  // other display was.
  assert.ok(
    frame.x >= -SAME &&
      frame.y >= -SAME &&
      frame.x + frame.width <= screenWidth + SAME &&
      frame.y + frame.height <= screenHeight + SAME,
    `the window is ${say(frame)} on a display of ${screenWidth} by ${screenHeight}`,
  );
  assert.equal(
    await app.session.text("#window"),
    "The display it was left on is not connected, so it opened on this one.",
  );
  t.diagnostic(
    `on ${process.platform}, a window saved at 9200, 180 on a display that is gone opened ${say(frame)} ` +
      `on "${told.display}", which is ${screenWidth} by ${screenHeight}`,
  );
  await quit(app);
});

test("where the system refuses to place a window, the size comes back and the app is told", async (t) => {
  assert.ok(left, "the first test leaves the record this one starts from");
  const { placed, saved } = left;
  const dataFolder = newFolder();
  writeFileSync(join(dataFolder, "window-state.json"), JSON.stringify(saved));

  // The system's answer is faked: the app is told it may not place a window.
  const app = await open(dataFolder, { LONGSHELL_DEMO_PLACING: "refused" });

  const frame = await until(
    "the window to come back at its size",
    async () => {
      const now = await app.session.frame();
      return sameSize(now, placed) ? now : undefined;
    },
    { within: 10_000 },
  ).catch(async (error) => {
    const now = await app.session.frame();
    assert.fail(
      `the window was left ${say(placed)} and came back ${say(now)} (${error.message})`,
    );
  });
  // No error: the app is running, its page loaded, and the answer says the
  // size was restored and the position was not.
  assert.deepEqual(await restored(app.session), {
    saved: "restored",
    size: true,
    position: false,
    maximized: false,
    display: null,
  });
  assert.equal(
    await app.session.text("#window"),
    "It came back at the size it was left. This system chooses where a window opens.",
  );
  assert.equal(await app.session.text("h1"), "Longshell Demo");
  t.diagnostic(
    `on ${process.platform}, with the system refusing to place a window, one left ${say(placed)} ` +
      `came back ${say(frame)}: its size, where the system put it`,
  );
  await quit(app);
});

test("a minimized window is not saved as a move, and the window comes back where it was", async (t) => {
  const dataFolder = newFolder();
  let app = await open(dataFolder);
  await app.session.setFrame({ x: 72, y: 96, width: 540, height: 420 });
  const placed = await settledFrame(app.session);
  await until("the app to save where the window is", () => {
    const now = record(dataFolder);
    return now && sameFrame(now.frame, placed) ? now : undefined;
  });
  const saved = readFileSync(join(dataFolder, "window-state.json"), "utf8");

  // Windows parks a minimized window far off every display and reports that
  // as a move. The driver's minimize answers nothing, so the window is asked:
  // either its frame is no longer where it was placed, or its page is hidden.
  // On Windows only the frame counts: that frame is what must not be saved.
  await app.session.minimize();
  let last;
  const minimized = await until(
    "a sign that the window is minimized",
    async () => {
      last = await app.session.frame();
      if (!sameFrame(last, placed)) return "its frame is no longer there";
      if (process.platform === "win32") return undefined;
      const hidden = await app.session.run("return document.hidden");
      return hidden === true ? "its page is hidden" : undefined;
    },
    { within: 5_000 },
  ).catch(() => undefined);
  if (!minimized) {
    await quit(app);
    const none = `on ${process.platform}, the window gave no sign of being minimized: it stayed ${say(last)}`;
    // Windows is the system this test is for, and it must not pass there
    // without the window having been minimized.
    assert.notEqual(process.platform, "win32", none);
    t.skip(none);
    return;
  }
  const parked = last;
  // Twice the time the app waits before it writes goes by.
  await new Promise((done) => setTimeout(done, 1_500));

  assert.equal(
    readFileSync(join(dataFolder, "window-state.json"), "utf8"),
    saved,
    "minimizing the window changed what was saved",
  );

  await quit(app);
  app = await open(dataFolder);
  const back = await until(
    "the window to come back where it was",
    async () => {
      const now = await app.session.frame();
      return sameFrame(now, placed) ? now : undefined;
    },
    { within: 10_000 },
  ).catch(async (error) => {
    const now = await app.session.frame();
    assert.fail(
      `the window was left ${say(placed)}, minimized, and came back ${say(now)} (${error.message})`,
    );
  });
  assert.equal((await restored(app.session)).saved, "restored");
  t.diagnostic(
    `on ${process.platform}, a window left ${say(placed)} was minimized (${minimized}: it read ${say(parked)}), ` +
      `the record did not change, and it came back ${say(back)}`,
  );
  await quit(app);
});

// --- Zoom ---
//
// The page is zoomed as a person would zoom it, by its buttons, and what
// they would see is measured: a page drawn larger has fewer CSS pixels across
// the same window. The level is the app's to store, and it is read from the
// file the app keeps it in.

/** The levels the window plugin steps through, smallest first. */
const LADDER = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];

/** The level the page says it is drawn at. */
async function shownLevel(session) {
  return Number(await session.attribute("#zoom", "data-level"));
}

/** Waits until the page says it is drawn at `level`. */
function level(session, wanted) {
  return until(`the page to say it is drawn at ${wanted}%`, async () => {
    return (await shownLevel(session)) === wanted;
  });
}

/** How many CSS pixels wide the page is. */
function pageWidth(session) {
  return session.run("return window.innerWidth");
}

/**
 * Waits until the page is as wide as a window `actual` wide at actual size
 * is at `wanted` percent, and gives that width. Within one part in 50: the
 * levels are at least one part in 10 apart.
 */
async function drawnAt(session, wanted, actual) {
  const expected = (actual * 100) / wanted;
  let now;
  return until(
    `the page to be drawn at ${wanted}%`,
    async () => {
      now = await pageWidth(session);
      return Math.abs(now - expected) <= expected / 50 ? now : undefined;
    },
    { within: 10_000 },
  ).catch((error) => {
    assert.fail(
      `at ${wanted}% the page should be about ${Math.round(expected)} CSS pixels wide ` +
        `(${actual} at actual size) and is ${now} (${error.message})`,
    );
  });
}

function storedLevel(dataFolder) {
  try {
    return readFileSync(join(dataFolder, "zoom.txt"), "utf8");
  } catch {
    return undefined;
  }
}

/** Opens the app and waits until its page says what it is drawn at. */
async function openZoomed(dataFolder) {
  const app = await open(dataFolder);
  await until("the page to say what it is drawn at", async () => {
    return (await app.session.attribute("#zoom", "data-level")) !== null;
  });
  return app;
}

/**
 * Chooses an item in the app's menu bar, which WebDriver cannot reach: the
 * test build finds the item in the menu and hands the app the event a press
 * of it makes. Gives the item's words, or null if the menu has no such item.
 */
async function chooseMenuItem(session, id) {
  await session.run(
    `delete document.body.dataset.chosen;
     window.__TAURI__.core.invoke("choose_menu_item", { id: ${JSON.stringify(id)} }).then(
       (words) => (document.body.dataset.chosen = JSON.stringify({ words })),
       (error) => (document.body.dataset.chosen = JSON.stringify({ error: String(error?.message ?? error) })),
     );
     return true;`,
  );
  const chosen = await until("the app to answer for the menu item", () =>
    session.attribute("body", "data-chosen"),
  );
  const { words, error } = JSON.parse(chosen);
  assert.equal(error, undefined, `choosing ${id} failed`);
  return words;
}

test("the page zooms one level at a time, stops at both ends, and the level is stored", async (t) => {
  const dataFolder = newFolder();
  const app = await openZoomed(dataFolder);
  const { session } = app;

  // Nothing was stored, so the page is at actual size, and nothing is written.
  assert.equal(await shownLevel(session), 100);
  assert.equal(storedLevel(dataFolder), undefined);
  const actual = await pageWidth(session);
  assert.ok(actual > 0, `the page is ${actual} CSS pixels wide`);
  const frame = await settledFrame(session);

  // In, one level at a time, to the top of the ladder.
  const widths = { 100: actual };
  for (const next of LADDER.filter((rung) => rung > 100)) {
    await session.click("#zoom-in");
    await level(session, next);
    widths[next] = await drawnAt(session, next, actual);
    assert.equal(storedLevel(dataFolder), String(next));
  }
  assert.equal(await session.text("#zoom"), "The page is drawn at 200%.");

  // The top is a wall: another step changes nothing.
  await session.click("#zoom-in");
  await session.click("#zoom-in");
  // The step after the two that do nothing shows that they were taken.
  await session.click("#zoom-out");
  await level(session, 175);
  await drawnAt(session, 175, actual);

  // Back to actual size in one step, from anywhere.
  await session.click("#zoom-reset");
  await level(session, 100);
  await drawnAt(session, 100, actual);
  assert.equal(storedLevel(dataFolder), "100");

  // Out, one level at a time, to the bottom, and no further.
  for (const next of LADDER.filter((rung) => rung < 100).reverse()) {
    await session.click("#zoom-out");
    await level(session, next);
    widths[next] = await drawnAt(session, next, actual);
    assert.equal(storedLevel(dataFolder), String(next));
  }
  await session.click("#zoom-out");
  await session.click("#zoom-out");
  await session.click("#zoom-in");
  await level(session, 67);
  await drawnAt(session, 67, actual);

  // Zoom changes the page, not the window, which is where it was.
  const after = await settledFrame(session);
  assert.ok(
    sameFrame(after, frame),
    `the window was ${say(frame)} and is ${say(after)}`,
  );
  t.diagnostic(
    `on ${process.platform}, the page was ${actual} CSS pixels wide at actual size, and at each level: ` +
      LADDER.map((rung) => `${rung}% ${widths[rung]}`).join(", "),
  );
  await quit(app);
});

test("a stored zoom level comes back when the app is opened again", async (t) => {
  const dataFolder = newFolder();
  let app = await openZoomed(dataFolder);
  const actual = await pageWidth(app.session);

  await app.session.click("#zoom-in");
  await app.session.click("#zoom-in");
  await level(app.session, 125);
  await drawnAt(app.session, 125, actual);
  assert.equal(storedLevel(dataFolder), "125");

  await quit(app);
  app = await openZoomed(dataFolder);

  await level(app.session, 125);
  const back = await drawnAt(app.session, 125, actual);
  // The level in force is the one that came back: a step goes on from it.
  await app.session.click("#zoom-in");
  await level(app.session, 150);
  await drawnAt(app.session, 150, actual);
  t.diagnostic(
    `on ${process.platform}, a page left at 125% (${actual} CSS pixels wide at actual size) ` +
      `came back ${back} wide, and the next step in went to 150%`,
  );
  await quit(app);
});

test("a stored level that is not on the ladder is not applied", async (t) => {
  const dataFolder = newFolder();
  let app = await openZoomed(dataFolder);
  const actual = await pageWidth(app.session);
  await quit(app);

  // A file edited by hand, or written by a build with another ladder.
  writeFileSync(join(dataFolder, "zoom.txt"), "105");
  app = await openZoomed(dataFolder);

  assert.equal(await shownLevel(app.session), 100);
  const width = await drawnAt(app.session, 100, actual);
  assert.equal(await app.session.text("#zoom"), "The page is drawn at 100%.");
  // The app dropped the level it could not use: what is stored now is the
  // level the page is at.
  await until("the app to store actual size in its place", () => {
    return storedLevel(dataFolder) === "100";
  });
  t.diagnostic(
    `on ${process.platform}, with 105 stored the page opened at actual size, ${width} CSS pixels wide`,
  );
  await quit(app);
});

test("the zoom items are in the app's menu, and choosing one zooms the page", async (t) => {
  const dataFolder = newFolder();
  const app = await openZoomed(dataFolder);
  const { session } = app;
  const actual = await pageWidth(session);

  // The plugin's three items are in the menu the app set, under its words.
  assert.equal(
    await chooseMenuItem(session, "longshell-window-zoom-in"),
    "Zoom In",
  );
  await level(session, 110);
  const larger = await drawnAt(session, 110, actual);
  assert.equal(storedLevel(dataFolder), "110");

  assert.equal(
    await chooseMenuItem(session, "longshell-window-zoom-out"),
    "Zoom Out",
  );
  await level(session, 100);
  assert.equal(
    await chooseMenuItem(session, "longshell-window-zoom-out"),
    "Zoom Out",
  );
  await level(session, 90);
  const smaller = await drawnAt(session, 90, actual);

  assert.equal(
    await chooseMenuItem(session, "longshell-window-actual-size"),
    "Actual Size",
  );
  await level(session, 100);
  await drawnAt(session, 100, actual);
  assert.equal(storedLevel(dataFolder), "100");

  // An item that is not in the menu is not found, and nothing zooms.
  assert.equal(await chooseMenuItem(session, "not-in-the-menu"), null);
  assert.equal(await shownLevel(session), 100);
  t.diagnostic(
    `on ${process.platform}, the menu holds Zoom In, Zoom Out and Actual Size; from ${actual} CSS pixels wide, ` +
      `Zoom In drew the page ${larger} wide and Zoom Out, twice, ${smaller} wide`,
  );
  await quit(app);
});

// --- Theme ---
//
// The page says which preset and appearance it is drawn in, and the tests
// read that beside the colours the window really draws: what the browser
// worked out for the page's background, its words, the accent on the Save
// button and on each swatch. Those are compared with the colours the theme
// package's base tokens give, read from its own file.

const baseTokens = JSON.parse(
  readFileSync(
    new URL("../../../longshell-theme/tokens/base.json", import.meta.url),
    "utf8",
  ),
);
const PRESET_IDS = Object.keys(baseTokens.themes).filter(
  (key) => typeof baseTokens.themes[key] === "object",
);

/** A colour of the tokens, `#RRGGBB`, as a browser writes one it worked out. */
function drawnAs(hex) {
  const part = (at) => parseInt(hex.slice(at, at + 2), 16);
  return `rgb(${part(1)}, ${part(3)}, ${part(5)})`;
}

const accentOf = (preset, appearance) =>
  drawnAs(baseTokens.themes[preset].accent[appearance]);
const neutral = (name, appearance) =>
  drawnAs(baseTokens.color.neutral[name][appearance]);

/** What the page says of its theme, and what the window draws. */
function themeDrawn(session) {
  return session.run(
    `const style = (selector, property) => {
       const found = document.querySelector(selector);
       return found ? getComputedStyle(found)[property] : null;
     };
     const line = document.querySelector("#theme");
     const root = document.documentElement;
     return {
       says: line.textContent,
       choice: line.dataset.choice ?? null,
       appearance: line.dataset.appearance ?? null,
       preset: line.dataset.preset ?? null,
       rootAppearance: root.getAttribute("data-theme"),
       rootPreset: root.getAttribute("data-ls-theme"),
       systemIsDark: matchMedia("(prefers-color-scheme: dark)").matches,
       background: style("html", "backgroundColor"),
       words: style("h1", "color"),
       accent: style("#save", "backgroundColor"),
       checkedPresets: [...document.querySelectorAll('input[name="preset"]:checked')].map((radio) => radio.value),
       checkedAppearances: [...document.querySelectorAll('input[name="appearance"]:checked')].map((radio) => radio.value),
       marked: [...document.querySelectorAll(".ls-theme-option-chosen")].map((card) => card.dataset.preset),
       tabStops: [...document.querySelectorAll('input[name="preset"]')].filter((radio) => radio.tabIndex === 0).map((radio) => radio.value),
       appearanceStops: [...document.querySelectorAll('input[name="appearance"]')].filter((radio) => radio.tabIndex === 0).map((radio) => radio.value),
       checkedAppearances: [...document.querySelectorAll('input[name="appearance"]:checked')].map((radio) => radio.value),
       focused: document.activeElement?.value ?? null,
       swatches: [...document.querySelectorAll(".ls-theme-swatch")].map((swatch) => ({
         preset: swatch.getAttribute("data-ls-theme"),
         appearance: swatch.getAttribute("data-theme"),
         accent: getComputedStyle(swatch.querySelector(".ls-theme-swatch-accent")).backgroundColor,
       })),
     };`,
  );
}

/** Waits until the page says it is drawn as `wanted`, and gives what it draws. */
function themed(session, wanted) {
  let now;
  return until(
    `the page to be drawn as ${JSON.stringify(wanted)}`,
    async () => {
      now = await themeDrawn(session);
      return Object.entries(wanted).every(([key, value]) => now[key] === value)
        ? now
        : undefined;
    },
    { within: 10_000 },
  ).catch((error) => {
    assert.fail(
      `the page should be drawn as ${JSON.stringify(wanted)} and is ${JSON.stringify(now)} (${error.message})`,
    );
  });
}

/**
 * Everything the window draws for a preset and an appearance: the page, its
 * words and its accent are that theme's, one card is chosen, and each swatch
 * shows its own preset in the page's appearance.
 */
function assertDrawn(drawn, preset, appearance) {
  assert.equal(drawn.rootPreset, preset);
  assert.equal(drawn.rootAppearance, appearance);
  assert.equal(drawn.background, neutral("bg", appearance));
  assert.equal(drawn.words, neutral("ink", appearance));
  assert.equal(drawn.accent, accentOf(preset, appearance));
  assert.deepEqual(drawn.checkedPresets, [preset]);
  assert.deepEqual(drawn.marked, [preset]);
  // Tab stops on the chosen card and on no other.
  assert.deepEqual(drawn.tabStops, [preset]);
  // And on the one appearance that is chosen.
  assert.equal(drawn.checkedAppearances.length, 1);
  assert.deepEqual(drawn.appearanceStops, drawn.checkedAppearances);
  assert.deepEqual(
    drawn.swatches,
    PRESET_IDS.map((id) => ({
      preset: id,
      appearance,
      accent: accentOf(id, appearance),
    })),
  );
}

function storedTheme(dataFolder) {
  try {
    return readFileSync(join(dataFolder, "theme.txt"), "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Waits until the file holds `wanted`. The page draws a choice at once and
 * stores it after, so the file is a moment behind the window.
 */
async function stored(dataFolder, wanted) {
  let now;
  await until(
    "the theme to be stored",
    () => (now = storedTheme(dataFolder)) === wanted,
    { within: 10_000 },
  ).catch(() => assert.equal(now, wanted, "what theme.txt holds"));
}

/** Opens the app and waits until its page says what theme it is drawn in. */
async function openThemed(dataFolder) {
  const app = await open(dataFolder);
  await until("the page to say what theme it is drawn in", async () => {
    return (await app.session.attribute("#theme", "data-preset")) !== null;
  });
  return app;
}

const systemAppearance = (drawn) => (drawn.systemIsDark ? "dark" : "light");

test("the page switches between the presets, and draws each one's colours", async (t) => {
  const dataFolder = newFolder();
  const app = await openThemed(dataFolder);
  const { session } = app;

  // Nothing was stored: the default preset, in the system's appearance, and
  // nothing is written.
  const first = await themeDrawn(session);
  const appearance = systemAppearance(first);
  assert.equal(first.choice, "system");
  assert.deepEqual(first.checkedAppearances, ["system"]);
  assertDrawn(first, "indigo", appearance);
  assert.equal(storedTheme(dataFolder), undefined);
  assert.deepEqual(PRESET_IDS, ["indigo", "clay", "slate", "plum", "graphite"]);

  const accents = new Set();
  for (const preset of [...PRESET_IDS.slice(1), PRESET_IDS[0]]) {
    await session.click(`label[data-preset="${preset}"]`);
    const drawn = await themed(session, { preset });
    assertDrawn(drawn, preset, appearance);
    await stored(dataFolder, `system\n${preset}\n`);
    accents.add(drawn.accent);
  }
  // Five presets drew five accents.
  assert.equal(accents.size, PRESET_IDS.length);
  assert.equal(
    (await themeDrawn(session)).says,
    `The page is drawn in Indigo, and ${appearance} as the system is.`,
  );
  t.diagnostic(
    `on ${process.platform}, in the system's appearance (${appearance}) the Save button was drawn in ` +
      `${[...accents].join(", ")} for ${[...PRESET_IDS.slice(1), PRESET_IDS[0]].join(", ")}`,
  );
  await quit(app);
});

test("the page switches between light, dark and the system's appearance", async (t) => {
  const dataFolder = newFolder();
  const app = await openThemed(dataFolder);
  const { session } = app;
  await session.click('label[data-preset="plum"]');
  await themed(session, { preset: "plum" });

  await session.click('input[name="appearance"][value="dark"]');
  const dark = await themed(session, { choice: "dark", appearance: "dark" });
  assertDrawn(dark, "plum", "dark");
  assert.deepEqual(dark.checkedAppearances, ["dark"]);
  assert.equal(dark.says, "The page is drawn in Plum, dark.");
  await stored(dataFolder, "dark\nplum\n");

  await session.click('input[name="appearance"][value="light"]');
  const light = await themed(session, { choice: "light", appearance: "light" });
  assertDrawn(light, "plum", "light");
  assert.equal(light.says, "The page is drawn in Plum, light.");
  await stored(dataFolder, "light\nplum\n");

  // Light and dark are different colours, for the page, its words and the
  // accent alike.
  for (const part of ["background", "words", "accent"])
    assert.notEqual(dark[part], light[part], part);

  // The system's own: whichever the system is in on this machine.
  await session.click('input[name="appearance"][value="system"]');
  const followed = await themed(session, { choice: "system" });
  const appearance = systemAppearance(followed);
  assertDrawn(followed, "plum", appearance);
  assert.equal(
    followed.says,
    `The page is drawn in Plum, and ${appearance} as the system is.`,
  );
  await stored(dataFolder, "system\nplum\n");
  t.diagnostic(
    `on ${process.platform}, Plum drew the page ${dark.background} with ${dark.accent} in dark and ` +
      `${light.background} with ${light.accent} in light; the system is ${appearance}`,
  );
  await quit(app);
});

// The keys here are WebDriver's, which the test build's server gives the page
// as key events, moving the choice along the radio group as a browser does
// for a person's arrow key. So this shows that the picker is one radio group
// the keys move through, and that a move switches the theme. It does not
// show the system delivering a key, and it does not show Tab reaching the
// picker: the test puts the keyboard on the chosen card itself. What it reads
// is that the chosen card is the one card with a tab index of 0.
test("the arrow keys move the choice through the picker, and the theme follows", async (t) => {
  const dataFolder = newFolder();
  const app = await openThemed(dataFolder);
  const { session } = app;
  const appearance = systemAppearance(await themeDrawn(session));

  // The keyboard is put on the chosen card, where Tab would stop.
  await session.run(
    `document.querySelector('input[name="preset"]:checked').focus(); return true;`,
  );
  assert.equal((await themeDrawn(session)).focused, "indigo");

  const walked = ["indigo"];
  for (const preset of PRESET_IDS.slice(1)) {
    await session.press("ArrowDown");
    const drawn = await themed(session, { preset, focused: preset });
    assertDrawn(drawn, preset, appearance);
    await stored(dataFolder, `system\n${preset}\n`);
    walked.push(preset);
  }

  // Past the last card is the first again, and back from the first is the
  // last.
  await session.press("ArrowDown");
  assertDrawn(
    await themed(session, { preset: "indigo", focused: "indigo" }),
    "indigo",
    appearance,
  );
  await session.press("ArrowUp");
  assertDrawn(
    await themed(session, { preset: "graphite", focused: "graphite" }),
    "graphite",
    appearance,
  );
  await session.press("ArrowUp");
  assertDrawn(
    await themed(session, { preset: "plum", focused: "plum" }),
    "plum",
    appearance,
  );
  t.diagnostic(
    `on ${process.platform}, the down arrow walked ${walked.join(", ")} and round to indigo, ` +
      `and the up arrow went back to graphite and plum`,
  );
  await quit(app);
});

test("the theme chosen comes back at the next launch", async (t) => {
  const dataFolder = newFolder();
  let app = await openThemed(dataFolder);
  await app.session.click('label[data-preset="clay"]');
  await themed(app.session, { preset: "clay" });
  await app.session.click('input[name="appearance"][value="dark"]');
  assertDrawn(
    await themed(app.session, { choice: "dark", appearance: "dark" }),
    "clay",
    "dark",
  );
  await stored(dataFolder, "dark\nclay\n");
  await quit(app);

  // Nothing is clicked this time.
  app = await openThemed(dataFolder);
  const back = await themed(app.session, { choice: "dark", preset: "clay" });
  assertDrawn(back, "clay", "dark");
  assert.deepEqual(back.checkedAppearances, ["dark"]);
  assert.equal(back.says, "The page is drawn in Clay, dark.");
  t.diagnostic(
    `on ${process.platform}, Clay in dark came back after a relaunch, with the Save button in ${back.accent}`,
  );
  await quit(app);
});

test("a stored theme the app does not have opens as the default", async (t) => {
  const dataFolder = newFolder();
  writeFileSync(join(dataFolder, "theme.txt"), "sepia\nember\n");

  const app = await openThemed(dataFolder);
  const drawn = await themeDrawn(app.session);

  assert.equal(drawn.choice, "system");
  assertDrawn(drawn, "indigo", systemAppearance(drawn));
  // What was stored is left until a person chooses.
  assert.equal(storedTheme(dataFolder), "sepia\nember\n");
  t.diagnostic(
    `on ${process.platform}, with "sepia" and "ember" stored the page opened in Indigo, following the system`,
  );
  await quit(app);
});
