// The demo app, driven as a person would use it: it opens a window, and a
// note typed into that window is saved.
//
// Build the test build first: cargo build --features webdriver
// Then, from the demo's folder: node --test tests/webdriver/window.test.mjs

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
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
