// What the tests of updates share: a key made for the run and what it signs,
// an update server on this machine, and what is read from the page.

import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { createServer } from "node:http";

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
