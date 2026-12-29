// Starts the demo app's test build and drives its window through WebDriver.
//
// The test build has a WebDriver server inside it (the `webdriver` feature in
// Cargo.toml), so there is no driver to install and the same code runs on
// macOS, Windows and Linux. This file speaks the W3C WebDriver protocol to it
// over HTTP with nothing but Node.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** The test build, where `cargo build --features webdriver` leaves it. */
export const binary = resolve(
  here,
  "../../target/debug",
  process.platform === "win32" ? "longshell-demo.exe" : "longshell-demo",
);

/** The key WebDriver gives an element's id under. */
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** A port nothing is listening on. */
function freePort() {
  return new Promise((found, failed) => {
    const server = createServer();
    server.once("error", failed);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => found(port));
    });
  });
}

/**
 * Calls `read` until it gives something other than `undefined` or `false`.
 * `what` finishes the sentence "Timed out waiting for".
 */
export async function until(what, read, { within = 30_000 } = {}) {
  const deadline = Date.now() + within;
  let last;
  for (;;) {
    try {
      const value = await read();
      if (value !== undefined && value !== false) return value;
    } catch (error) {
      last = error;
    }
    if (Date.now() > deadline)
      throw new Error(`Timed out waiting for ${what}`, { cause: last });
    await pause(100);
  }
}

/** One WebDriver session with the app's window. */
class Session {
  constructor(origin, id) {
    this.origin = origin;
    this.id = id;
  }

  async call(method, path, body) {
    return call(this.origin, method, `/session/${this.id}${path}`, body);
  }

  /** The title of the page in the window. */
  title() {
    return this.call("GET", "/title");
  }

  /** One handle for each window the app has open. */
  windows() {
    return this.call("GET", "/window/handles");
  }

  /** Where the window is on the screen, and its size. */
  frame() {
    return this.call("GET", "/window/rect");
  }

  reload() {
    return this.call("POST", "/refresh", {});
  }

  /** The element a CSS selector finds. */
  async find(selector) {
    const found = await this.call("POST", "/element", {
      using: "css selector",
      value: selector,
    });
    return found[ELEMENT];
  }

  async text(selector) {
    return this.call("GET", `/element/${await this.find(selector)}/text`);
  }

  /** What a field holds now, which is not what its markup said. */
  async value(selector) {
    const element = await this.find(selector);
    return this.call("GET", `/element/${element}/property/value`);
  }

  async type(selector, text) {
    const element = await this.find(selector);
    return this.call("POST", `/element/${element}/value`, { text });
  }

  async click(selector) {
    const element = await this.find(selector);
    return this.call("POST", `/element/${element}/click`, {});
  }
}

async function call(origin, method, path, body) {
  const response = await fetch(`${origin}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const answer = await response.json();
  if (!response.ok || answer.value?.error)
    throw new Error(
      `${method} ${path} answered ${response.status}: ${JSON.stringify(answer.value)}`,
    );
  return answer.value;
}

/**
 * Launches the app with its data in `dataFolder`, and waits until its window
 * can be driven. Gives back the session and a `quit` that ends the app.
 */
export async function launch({ dataFolder }) {
  if (!existsSync(binary))
    throw new Error(
      `There is no test build at ${binary}. Run: cargo build --features webdriver`,
    );
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const output = [];
  const app = spawn(binary, [], {
    env: {
      ...process.env,
      TAURI_WEBDRIVER_PORT: String(port),
      LONGSHELL_DEMO_DATA: dataFolder,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  app.stdout.on("data", (chunk) => output.push(chunk));
  app.stderr.on("data", (chunk) => output.push(chunk));
  const exited = new Promise((done) => app.once("exit", done));
  let gone = false;
  exited.then(() => (gone = true));

  const quit = async () => {
    if (!gone) app.kill();
    await exited;
  };

  try {
    await until(
      "the app's WebDriver server to answer",
      async () => {
        if (gone) throw new Error("the app exited before it could be driven");
        return (await call(origin, "GET", "/status")).ready === true;
      },
      // A debug build on a shared runner with no graphics card is slow to
      // open its first window.
      { within: 120_000 },
    );
    const { sessionId } = await call(origin, "POST", "/session", {
      capabilities: { alwaysMatch: {} },
    });
    return { session: new Session(origin, sessionId), quit, pid: app.pid };
  } catch (error) {
    await quit();
    const said = Buffer.concat(output).toString().trim();
    throw new Error(
      `The app could not be driven${said ? `. It printed:\n${said}` : ""}`,
      { cause: error },
    );
  }
}
