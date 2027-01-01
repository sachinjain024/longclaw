// What the tests of updates share: a key made for the run and what it signs,
// an update server on this machine, and what is read from the page.

import assert from "node:assert/strict";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

import { DEFAULT_WORDING as WORDS } from "../../../longshell-updater/index.js";
import { until } from "./driver.mjs";

/** The release notes the update server sends. */
export const NOTES = "The newer build.";

// --- A key made for the run, and what it signs ---
//
// The updater checks a minisign signature: Ed25519 over the BLAKE2b hash of
// the file, and a second signature over the first and its comment.

export function newKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const id = randomBytes(8);
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const file = `untrusted comment: minisign public key\n${Buffer.concat([
    Buffer.from("Ed"),
    id,
    raw,
  ]).toString("base64")}\n`;
  return { privateKey, id, publicKey: Buffer.from(file).toString("base64") };
}

export function signatureOf(bytes, key) {
  const hashed = createHash("blake2b512").update(bytes).digest();
  const signature = sign(null, hashed, key.privateKey);
  const comment = "made for a test";
  const whole = sign(
    null,
    Buffer.concat([signature, Buffer.from(comment)]),
    key.privateKey,
  );
  const file = [
    "untrusted comment: signature",
    Buffer.concat([Buffer.from("ED"), key.id, signature]).toString("base64"),
    `trusted comment: ${comment}`,
    whole.toString("base64"),
    "",
  ].join("\n");
  return Buffer.from(file).toString("base64");
}

// --- The update server ---

/**
 * A server on this machine that offers `offer.version`, and keeps every
 * request it was sent. `offer` can be changed while it runs.
 */
export async function updateServer(offer = {}) {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push(request.url);
    if (request.url === "/latest.json") {
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          version: offer.version,
          url: `${address()}/app.tar.gz`,
          signature: offer.signature,
          notes: NOTES,
          pub_date: "2026-09-19T10:00:00Z",
        }),
      );
    } else if (request.url === "/app.tar.gz") {
      response.setHeader("content-type", "application/gzip");
      response.end(offer.archive);
    } else {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
  const address = () => `http://127.0.0.1:${server.address().port}`;
  return {
    offer,
    requests,
    manifest: `${address()}/latest.json`,
    close: () => {
      const closed = new Promise((done) => server.close(done));
      server.closeAllConnections();
      return closed;
    },
  };
}

// --- The page ---

/** What a call to the app answers, or the error it refuses with. */
export async function invoke(session, name, command, args = "{}") {
  await session.run(
    `delete document.body.dataset.${name};
     window.__TAURI__.core.invoke(${JSON.stringify(command)}, ${args}).then(
       (answer) => (document.body.dataset.${name} = JSON.stringify({ answer })),
       (error) => (document.body.dataset.${name} = JSON.stringify({ error })),
     );
     return true;`,
  );
  const said = await until(`the app to answer ${command}`, () =>
    session.attribute("body", `data-${name}`),
  );
  return JSON.parse(said);
}

export const shown = (session, selector) =>
  session.run(
    `const found = document.querySelector(${JSON.stringify(selector)});
     return found.getClientRects().length > 0;`,
  );

/** Waits until the element at `selector` reads `words`. */
export function reads(session, selector, words, within = 30_000) {
  let last;
  return until(
    `${selector} to read "${words}"`,
    async () => {
      last = await session.text(selector);
      return last === words;
    },
    { within },
  ).catch((error) => {
    throw new Error(`${error.message}. It reads "${last}"`, { cause: error });
  });
}

// --- The presses ---

/** Fails, with what the page shows, if a press on the button would do nothing. */
async function pressable(session, selector) {
  const now = await session.run(
    `const button = document.querySelector(${JSON.stringify(selector)});
     return {
       words: button.textContent,
       disabled: button.disabled,
       shown: button.getClientRects().length > 0,
       pane: document.querySelector("#update-state").textContent,
     };`,
  );
  if (now.disabled || !now.shown)
    throw new Error(
      `${selector} cannot be pressed: it reads "${now.words}" and is ` +
        `${now.shown ? "disabled" : "not shown"}, and the pane says "${now.pane}"`,
    );
}

/**
 * Presses a button of the pane, once. The page holds its buttons while a
 * check, a download or an install runs, and a press on a held button does
 * nothing. A test would then wait for something nobody started, so this
 * fails at once and says what the button and the pane showed.
 */
export async function pressButton(session, selector) {
  await pressable(session, selector);
  await session.click(selector);
}

/**
 * Presses _Check now_, waits for that check to end, and reads its offer of
 * `version`. A second check starts with the first one's offer on the page,
 * so the words alone do not say that it has ended: the server has to have
 * been asked once more, and the page has to have let go of _Check now_. The
 * other button is no sign of that: it stays held when nothing is on offer.
 */
export async function findUpdate({ session, server }, version) {
  const asked = () =>
    server.requests.filter((one) => one === "/latest.json").length;
  const before = asked();
  await pressButton(session, "#update-check");
  await until(
    "the check to end",
    async () =>
      asked() > before &&
      !(await session.run(
        `return document.querySelector("#update-check").disabled;`,
      )),
  );
  // Empty where a version is on offer. A check that failed says so here, and
  // leaves the earlier offer on the page.
  assert.equal(await session.text("#update-state"), "");
  assert.equal(
    await session.text("#update-title"),
    WORDS.availableTitle(version),
  );
  assert.equal(await session.text("#update-action"), WORDS.download);
}

/**
 * Waits until the app has saved nothing for a while. It saves the window's
 * place by itself, half a second after the window opens or moves, and it
 * refuses a restart that is pressed during any save, as it has to. A test
 * that is about something else presses once that save has passed.
 */
export async function savesAreQuiet({ dataFolder }) {
  const saved = () =>
    JSON.stringify(
      readdirSync(dataFolder).map((name) => [
        name,
        statSync(join(dataFolder, name), { throwIfNoEntry: false })?.mtimeMs,
      ]),
    );
  let last = saved();
  let since = Date.now();
  await until("the app's saves to end", () => {
    const now = saved();
    if (now !== last) [last, since] = [now, Date.now()];
    return Date.now() - since > 1_500;
  });
}

/**
 * Presses the restart, once, and waits for the app to end. If the pane shows
 * a refusal it stops at once. The error says what the app was doing, with
 * what each question in `alsoSay` answers.
 */
export async function pressRestart({ session, app }, { within, alsoSay = {} }) {
  const before = await session.text("#update-state");
  let click = "answered";
  await pressable(session, "#update-action");
  await session.click("#update-action").catch((error) => {
    // The app may end before it answers the click.
    click = `${error.message} ${error.cause?.message ?? ""}`;
  });
  let answer;
  try {
    await until(
      "the app to end",
      async () => {
        if (app.ended()) return true;
        const says = await session.text("#update-state");
        // Before the press is received it reads as it did, and then that it
        // is restarting. Anything else is an answer, and the app stays open.
        if (![before, WORDS.restarting].includes(says)) answer = says;
        return false;
      },
      {
        within,
        unless: () =>
          answer !== undefined &&
          !app.ended() &&
          `The restart was refused: "${answer}"`,
      },
    );
  } catch (error) {
    const questions = {
      "the pane": () => session.text("#update-state"),
      "the button": () => session.text("#update-action"),
      // A save that is refused as `restarting` says that the hold is taken.
      "a save now": () =>
        invoke(session, "still", "save_note", '{ text: "still running" }'),
      ...alsoSay,
    };
    const lines = [`the click: ${click}`, `the pane before: "${before}"`];
    for (const [what, ask] of Object.entries(questions)) {
      try {
        lines.push(`${what}: ${JSON.stringify(await ask())}`);
      } catch (unanswered) {
        lines.push(`${what}: no answer: ${unanswered.message}`);
      }
    }
    throw new Error(`${error.message}\n${lines.join("\n")}`, { cause: error });
  }
}

// --- Where the window is ---

/** How far apart, in points, two readings of one frame may be. */
const SAME = 2;
const near = (a, b) => Math.abs(a - b) <= SAME;
export const sameFrame = (a, b) =>
  near(a.width, b.width) &&
  near(a.height, b.height) &&
  near(a.x, b.x) &&
  near(a.y, b.y);
export const say = (frame) =>
  `${frame.width} by ${frame.height} at ${frame.x}, ${frame.y}`;

/** The window's frame, once two readings in a row agree. */
export async function settledFrame(session) {
  let last;
  return until("the window to stop moving", async () => {
    const now = await session.frame();
    const still = last && sameFrame(now, last);
    last = now;
    return still ? now : undefined;
  });
}

/**
 * Has `move` move or resize the window, and gives the frame it then settles
 * at. Two readings that agree can both be of the window before it moved, so
 * the frame has to have changed first.
 */
export async function movedFrame(session, move) {
  const before = await settledFrame(session);
  await move();
  await until(
    `the window to leave ${say(before)}`,
    async () => !sameFrame(await session.frame(), before),
  );
  return settledFrame(session);
}
