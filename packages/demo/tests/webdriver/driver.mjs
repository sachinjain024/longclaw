// Starts the demo app's test build and drives its window through WebDriver.
//
// The test build has a WebDriver server inside it (the `webdriver` feature in
// Cargo.toml), so there is no driver to install and the same code runs on
// macOS, Windows and Linux. This file speaks the W3C WebDriver protocol to it
// over HTTP with nothing but Node.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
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

/**
 * A port nothing is listening on, for now. The port is free again before the
 * app takes it, because the app's server is told its port and cannot report
 * one it chose. `launch` checks who answers on it.
 */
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
 *
 * A failed `read` is tried again, since most are a page that is not ready
 * yet. `unless` says when waiting has no point: it gives the reason, and the
 * wait ends with it at once.
 */
export async function until(what, read, { within = 30_000, unless } = {}) {
  const deadline = Date.now() + within;
  let last;
  for (;;) {
    const pointless = unless?.();
    if (pointless) throw new Error(pointless, { cause: last });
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

/** The keys that are not a character, as WebDriver writes them. */
const KEYS = {
  ArrowLeft: "\uE012",
  ArrowUp: "\uE013",
  ArrowRight: "\uE014",
  ArrowDown: "\uE015",
};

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

  /** Moves and resizes the window, and gives back where it then is. */
  setFrame(frame) {
    return this.call("POST", "/window/rect", frame);
  }

  /** Maximizes the window, and gives back the frame it then has. */
  maximize() {
    return this.call("POST", "/window/maximize", {});
  }

  /** Closes the window, as its close button does. */
  close() {
    return this.call("DELETE", "/window");
  }

  /** Minimizes the window, as its minimize button does. */
  minimize() {
    return this.call("POST", "/window/minimize", {});
  }

  /** What a script run in the page returns. */
  run(script) {
    return this.call("POST", "/execute/sync", { script, args: [] });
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

  /** An attribute of the element, or null if it has none by that name. */
  async attribute(selector, name) {
    const element = await this.find(selector);
    return this.call("GET", `/element/${element}/attribute/${name}`);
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

  /**
   * Presses and lets go of one key, which goes to whatever has the keyboard.
   * `key` is a character, or one of the names in `KEYS`.
   */
  press(key) {
    const value = KEYS[key] ?? key;
    return this.call("POST", "/actions", {
      actions: [
        {
          type: "key",
          id: "keyboard",
          actions: [
            { type: "keyDown", value },
            { type: "keyUp", value },
          ],
        },
      ],
    });
  }
}

async function call(origin, method, path, body) {
  const response = await fetch(`${origin}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    // A server that takes the connection and never answers would otherwise
    // hold the test past every deadline in `until`.
    signal: AbortSignal.timeout(30_000),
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
 * can be driven. Gives back the session, a `quit` that ends the app, and an
 * `ended` that says whether the app has ended by itself.
 * `program` is the test build, unless a test of this file names another.
 * `env` is added to what the app is started with.
 * `inArguments` gives the app its data folder and its port as arguments as
 * well, for an app that an installer starts again: it is started with the
 * same arguments and without `env`.
 * `said` gives what the app has printed so far.
 */
export async function launch({
  dataFolder,
  program = binary,
  env = {},
  inArguments = false,
}) {
  if (!existsSync(program))
    throw new Error(
      `There is no test build at ${program}. Run: cargo build --features webdriver`,
    );
  // Another program can take the port between `freePort` and the app. The
  // app then runs with no server, and the other program answers. One that
  // does not answer as a WebDriver server is caught here and another port is
  // tried. One that does not answer at all ends in the timeout below.
  for (let tries = 1; ; tries += 1) {
    const launched = await launchOnce({
      dataFolder,
      program,
      env,
      inArguments,
    });
    if (launched !== TAKEN) return launched;
    if (tries === 3)
      throw new Error("Three ports in a row were taken by another program");
  }
}

/** What `launchOnce` gives when another program answered on the app's port. */
const TAKEN = Symbol("taken");

async function launchOnce({ dataFolder, program, env, inArguments }) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const output = [];
  const settings = {
    TAURI_WEBDRIVER_PORT: String(port),
    LONGSHELL_DEMO_DATA: dataFolder,
  };
  const args = Object.entries(inArguments ? settings : {}).map(
    ([name, value]) => `--test-setting=${name}=${value}`,
  );
  const app = spawn(program, args, {
    env: { ...process.env, ...settings, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  app.stdout.on("data", (chunk) => output.push(chunk));
  app.stderr.on("data", (chunk) => output.push(chunk));
  // A program that could not be started at all never exits. It is as gone
  // as one that did, and says why.
  const exited = new Promise((done) => {
    app.once("exit", done);
    app.once("error", (error) => {
      output.push(Buffer.from(`It could not be started: ${error.message}\n`));
      done();
    });
  });
  let gone = false;
  exited.then(() => (gone = true));

  const quit = async () => {
    if (!gone) app.kill();
    await exited;
  };

  // The app ends when its last window is closed. Whether it has is asked
  // here, since the server that would answer ends with it.
  const ended = () => gone;

  try {
    const answered = await until(
      "the app's WebDriver server to answer",
      async () => {
        const response = await fetch(`${origin}/status`, {
          signal: AbortSignal.timeout(30_000),
        });
        const status = (await response.json().catch(() => null))?.value;
        // A WebDriver server says whether it is ready. Anything else that
        // answers is not the app.
        if (typeof status?.ready !== "boolean") return TAKEN;
        return status.ready;
      },
      // A debug build on a shared runner with no graphics card is slow to
      // open its first window.
      {
        within: 120_000,
        unless: () => gone && "the app exited before it could be driven",
      },
    );
    if (answered === TAKEN) {
      await quit();
      return TAKEN;
    }
    const { sessionId } = await call(origin, "POST", "/session", {
      capabilities: { alwaysMatch: {} },
    });
    return {
      session: new Session(origin, sessionId),
      quit,
      ended,
      said: () => Buffer.concat(output).toString(),
      pid: app.pid,
      origin,
    };
  } catch (error) {
    await quit();
    const said = Buffer.concat(output).toString().trim();
    throw new Error(
      `The app could not be driven${said ? `. It printed:\n${said}` : ""}`,
      { cause: error },
    );
  }
}

/** Whether a WebDriver server answers on `origin`, and says it is ready. */
async function answers(origin) {
  try {
    const response = await fetch(`${origin}/status`, {
      signal: AbortSignal.timeout(5_000),
    });
    return (await response.json())?.value?.ready === true;
  } catch {
    return false;
  }
}

/**
 * A session with an app the tests did not start: one that restarted itself.
 * It is given the port the first was given, so it answers on the same
 * `origin` once the first has ended.
 */
export async function attach(origin) {
  await until(
    "the app that restarted to answer",
    async () => (await answers(origin)) || undefined,
    { within: 120_000 },
  );
  const { sessionId } = await call(origin, "POST", "/session", {
    capabilities: { alwaysMatch: {} },
  });
  return new Session(origin, sessionId);
}

/** Waits until nothing answers on `origin` any more. */
export async function gone(origin) {
  await until(
    "the app to end",
    async () => !(await answers(origin)) || undefined,
  );
}
