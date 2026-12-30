/**
 * `npm run perf:terminal`, its webview half (LC-291a, checklist 4.3): the
 * real `TerminalView` over the real `terminalSession`, with only the IPC
 * stood in for. `perf/terminal-trace.mjs` drives it.
 *
 * - **Reattach.** Twenty panes mount as a project's do at launch, one shown
 *   and the rest `hidden`, and each is handed the snapshot the host half took
 *   (`terminal-snapshot.bin`), parsed from JSON as a Channel message is. Each
 *   snapshot ends in a device-attributes query (`ESC [ c`), so the moment
 *   xterm answers it through the pane's input is the moment that pane has
 *   drawn its whole snapshot into its model.
 * - **Typing.** `terminal_input` answers after `rt` ms and the shell's echo
 *   comes back on the Channel `echo` ms after it was sent: the host half's
 *   numbers. Every key goes through the session's queue, one command at a
 *   time, which is the thing being measured. An echo is a write of one byte,
 *   so xterm's own `write` says when it is parsed; the next frame draws it.
 *   Keys are typed with nothing else going on, beside about 1 MB/s of output
 *   to the same pane or to another, and behind a paste of 1 MB (LC-309v 12).
 * - **Throughput.** Output messages of the host half's size, as bytes, until a
 *   query at the end is answered.
 *
 * The page is opened twice: with every pane of a relaunch, and with the few
 * that WebKit keeps on WebGL, to type on.
 *
 * `?n=&cols=&rows=&rt=&echo=` set the run; the harness passes them.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Terminal } from "@xterm/xterm";
import { TerminalView } from "../src/TerminalView";
import { frameFrom, type TerminalFrame } from "../src/terminal";
import { terminalSession, type TerminalIpc } from "../src/terminalSession";
// As in `src/main.tsx`: the theme picker's rules, before LongClaw's own.
import "@longshell/theme/styles.css";
import "@longshell/updater/styles.css";
import "../src/styles.css";

const params = new URLSearchParams(location.search);
const number = (name: string, fallback: number) =>
  Number(params.get(name) ?? fallback);
const PANES = number("n", 20);
const COLS = number("cols", 120);
const ROWS = number("rows", 40);
const ROUND_TRIP_MS = number("rt", 0);
const ECHO_MS = number("echo", 0);

/** xterm's answer to `ESC [ c`: the pane has parsed everything before it. */
const QUERY = [0x1b, 0x5b, 0x63];
const ANSWER = "\x1b[?1;2c";
const decoder = new TextDecoder();

/** A Channel message as the webview receives it: JSON text, parsed. */
const json = (frame: TerminalFrame) => JSON.stringify(frame);
const deliver = (onFrame: (frame: TerminalFrame) => void, text: string) =>
  setTimeout(() => onFrame(JSON.parse(text) as TerminalFrame), 0);

/** Output as the webview receives it: `at` in eight bytes, then the shell's. */
function outputMessage(bytes: ArrayLike<number>): ArrayBuffer {
  const message = new Uint8Array(8 + bytes.length);
  new DataView(message.buffer).setBigUint64(0, BigInt(Date.now()), true);
  message.set(bytes, 8);
  return message.buffer;
}
const deliverOutput = (pane: Pane, message: ArrayBuffer) =>
  setTimeout(() => pane.onFrame?.(frameFrom(message)), 0);

interface Pane {
  onFrame?: (frame: TerminalFrame) => void;
  /** When the pane answered the query at the end of what it was sent. */
  answered?: () => void;
}
const panes: Pane[] = Array.from({ length: PANES }, () => ({}));

/** Keys typed, in order: when each was sent, and its echo parsed and drawn. */
const keys: {
  key: string;
  sent: number;
  /** When its command answered, which is when the next may be sent. */
  answered?: number;
  parsed?: number;
  painted?: number;
}[] = [];
/** What was sent that was not one key: a paste. */
const pastes: { bytes: number; sent: number; keysBefore: number }[] = [];
/** Keydown stamps by key, in order, from the trusted event. */
const pressed: { key: string; at: number }[] = [];
window.addEventListener(
  "keydown",
  (event) => pressed.push({ key: event.key, at: event.timeStamp }),
  true,
);

/** Each echo's key is marked as xterm finishes the write that carries it. */
const write = Terminal.prototype.write;
Terminal.prototype.write = function (data, done) {
  write.call(this, data, () => {
    done?.();
    const key =
      data.length === 1 && keys.find(({ parsed }) => parsed === undefined);
    if (!key) return;
    key.parsed = performance.now();
    // The callback runs before the frame is drawn, the timer just after it.
    requestAnimationFrame(() =>
      setTimeout(() => (key.painted = performance.now()), 0),
    );
  });
};

/** After a frame lands: once xterm has parsed it and the next paint ran. */
const afterPaint = () =>
  new Promise<number>((done) =>
    setTimeout(() =>
      requestAnimationFrame(() => setTimeout(() => done(performance.now()), 0)),
    ),
  );

const ipcFor = (pane: Pane): TerminalIpc => ({
  channel(onFrame) {
    return { onFrame };
  },
  invoke(command, args) {
    if (command === "terminal_attach") {
      pane.onFrame = (args.onFrame as { onFrame: Pane["onFrame"] }).onFrame;
      if (pane !== panes[0] && !shownDrawn) earlyHidden++;
      return snapshotReady.then((text) => {
        deliver(pane.onFrame!, text);
        return new Promise<number>((done) => setTimeout(() => done(1), 0));
      });
    }
    if (command === "terminal_input") {
      const bytes = args.bytes as number[];
      const text = decoder.decode(Uint8Array.from(bytes));
      if (text === ANSWER) {
        pane.answered?.();
      } else if (bytes.length > 1) {
        pastes.push({
          bytes: bytes.length,
          sent: performance.now(),
          keysBefore: keys.length,
        });
      } else {
        const key: (typeof keys)[number] = {
          key: text,
          sent: performance.now(),
        };
        keys.push(key);
        setTimeout(() => (key.answered = performance.now()), ROUND_TRIP_MS);
        setTimeout(
          () => pane.onFrame?.(frameFrom(outputMessage(bytes))),
          ECHO_MS,
        );
      }
      return new Promise((done) => setTimeout(done, ROUND_TRIP_MS));
    }
    if (command === "terminal_resize" || command === "terminal_detach")
      return Promise.resolve();
    return Promise.reject(new Error(`no stub for ${command}`));
  },
});

// Each attach gets its own answer, even if no other pane has asked yet.
let provideSnapshot!: (text: string) => void;
const snapshotReady = new Promise<string>((done) => (provideSnapshot = done));
let shownDrawn = false;
let earlyHidden = 0;

const sessions = panes.map((pane, index) =>
  terminalSession(
    `perf-${index}`,
    (error) => console.error(error),
    ipcFor(pane),
  ),
);

/** Hand every pane the snapshot and time each one drawing it. */
async function reattach() {
  const snapshot = new Uint8Array(
    await (await fetch("./terminal-snapshot.bin")).arrayBuffer(),
  );
  const text = json({
    event: "snapshot",
    data: { cols: COLS, rows: ROWS, bytes: [...snapshot, ...QUERY] },
  });
  const started = performance.now();
  const drawn = panes.map(
    (pane) =>
      new Promise<number>((done) => {
        pane.answered = () => {
          if (pane === panes[0]) shownDrawn = true;
          done(performance.now() - started);
        };
      }),
  );
  // The shown pane, painted: the first frame after it had drawn its model.
  const shown = drawn[0].then(afterPaint).then((at) => at - started);
  provideSnapshot(text);
  const each = await Promise.all(drawn);
  const shownPainted = await shown;
  for (const pane of panes) pane.answered = undefined;
  return {
    earlyHidden,
    snapshotBytes: snapshot.length,
    snapshotJsonBytes: text.length,
    each,
    shownPainted,
    all: Math.max(...each),
  };
}

/** `megabytes` of output to the shown pane, in frames of `frameBytes`. */
async function throughput(megabytes: number, frameBytes: number) {
  const line =
    "throughput line 0000000 the quick brown fox jumps over the lazy dog\r\n";
  const encoder = new TextEncoder();
  const chunk = encoder.encode(
    line.repeat(Math.max(1, Math.round(frameBytes / line.length))),
  );
  const frames = Math.ceil((megabytes * 1_000_000) / chunk.length);
  const pane = panes[0];
  const done = new Promise<number>((resolve) => {
    pane.answered = () => resolve(performance.now());
  });
  const started = performance.now();
  for (let index = 0; index < frames; index += 1)
    deliverOutput(pane, outputMessage(chunk));
  deliverOutput(pane, outputMessage(QUERY));
  const finished = await done;
  pane.answered = undefined;
  const seconds = (finished - started) / 1000;
  return {
    megabytes: (frames * chunk.length) / 1_000_000,
    frames,
    seconds,
    perSecond: (frames * chunk.length) / 1_000_000 / seconds,
  };
}

/**
 * About `perSecond` bytes of output a second to pane `index`, by the clock
 * rather than the tick: Low Power Mode slows the timer. Answers how to stop.
 */
let stopOutput: (() => void) | undefined;
function steadyOutput(index: number, perSecond: number) {
  const line = new TextEncoder().encode(`${"0123456789 ".repeat(7)}\r\n`);
  let from = performance.now();
  let given = 0;
  const timer = setInterval(() => {
    const due = Math.floor(
      ((performance.now() - from) * perSecond) / 1000 / line.length,
    );
    if (due < 1) return;
    from = performance.now();
    const chunk = new Uint8Array(due * line.length);
    for (let at = 0; at < chunk.length; at += line.length) chunk.set(line, at);
    given += chunk.length;
    panes[index].onFrame?.(frameFrom(outputMessage(chunk)));
  }, 16);
  const started = from;
  stopOutput = () => {
    clearInterval(timer);
    outputRate = given / ((performance.now() - started) / 1000);
  };
}
let outputRate = 0;
/** Stops it, and says how many bytes a second there were. */
function stopSteadyOutput() {
  stopOutput?.();
  return outputRate;
}

/** Pastes `bytes` of text into the shown pane, as ⌘V does: when. */
function paste(bytes: number) {
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", "pasted ".repeat(bytes / 7));
  const at = performance.now();
  document
    .querySelector(".terminal-stage:not([hidden]) .xterm-helper-textarea")!
    .dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true }),
    );
  return at;
}

const harness = {
  reattach,
  throughput,
  steadyOutput,
  stopSteadyOutput,
  paste,
  keys,
  pastes,
  pressed,
};
declare global {
  interface Window {
    __terminalTrace: typeof harness;
  }
}
window.__terminalTrace = harness;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {sessions.map((session, index) => (
      <div
        key={index}
        className="terminal-stage"
        hidden={index !== 0}
        style={{ height: "100vh" }}
      >
        <TerminalView
          session={session}
          name={`Terminal ${index + 1}`}
          active={index === 0}
          onOpenLink={() => {}}
        />
      </div>
    ))}
  </StrictMode>,
);
