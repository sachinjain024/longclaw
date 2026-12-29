// The demo app, driven as a person would use it: it opens a window, a note
// typed into that window is saved, and a window left somewhere and opened
// again comes back with its size, its place, its display and whether it was
// maximized.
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
  assert.equal(readFileSync(join(dataFolder, "note.txt"), "utf8"), words);
  assert.deepEqual(readdirSync(dataFolder), ["note.txt"]);

  // The window reads the note back from the file when it opens again.
  await session.reload();
  await until("the reloaded window to show the note", async () => {
    return (await session.value("#note")) === words;
  });
  assert.equal(await status(), "This is the saved note.");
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
    `on ${process.platform}, a first launch was ${say(first)}; the window was left ${say(placed)} ` +
      `on the display "${saved.display.name}" and came back ${say(back)} on "${told.display}"`,
  );

  left = { dataFolder, placed, saved, app };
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
