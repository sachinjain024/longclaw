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
 *   drawn its whole snapshot into its model. Nothing in the product is
 *   instrumented to tell.
 * - **Typing.** `terminal_input` answers after `rt` ms and the shell's echo
 *   comes back on the Channel `echo` ms after it was sent: the host half's
 *   numbers. Every key goes through the session's queue, one command at a
 *   time, which is the thing being measured.
 * - **Throughput.** Output frames of the host half's size, as JSON, until a
 *   query at the end is answered.
 *
 * `?n=&cols=&rows=&rt=&echo=` set the run; the harness passes them.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { TerminalView } from "../src/TerminalView";
import type { TerminalFrame } from "../src/terminal";
import { terminalSession, type TerminalIpc } from "../src/terminalSession";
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

interface Pane {
  onFrame?: (frame: TerminalFrame) => void;
  /** When the pane answered the query at the end of what it was sent. */
  answered?: () => void;
}
const panes: Pane[] = Array.from({ length: PANES }, () => ({}));

/** Keys typed, in order: when each was sent, and when its echo was drawn. */
const keys: { key: string; sent: number; painted?: number }[] = [];
/** Keydown stamps by key, in order, from the trusted event. */
const pressed: { key: string; at: number }[] = [];
window.addEventListener(
  "keydown",
  (event) => pressed.push({ key: event.key, at: event.timeStamp }),
  true,
);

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
      } else {
        const key = { key: text, sent: performance.now() } as (typeof keys)[0];
        keys.push(key);
        setTimeout(() => {
          pane.onFrame?.(
            JSON.parse(
              json({ event: "output", data: { bytes, at: Date.now() } }),
            ) as TerminalFrame,
          );
          void afterPaint().then((at) => (key.painted = at));
        }, ECHO_MS);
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
  const text = json({
    event: "output",
    data: { bytes: [...chunk], at: Date.now() },
  });
  const frames = Math.ceil((megabytes * 1_000_000) / chunk.length);
  const pane = panes[0];
  const done = new Promise<number>((resolve) => {
    pane.answered = () => resolve(performance.now());
  });
  const started = performance.now();
  for (let index = 0; index < frames; index += 1) deliver(pane.onFrame!, text);
  deliver(
    pane.onFrame!,
    json({ event: "output", data: { bytes: QUERY, at: Date.now() } }),
  );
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

const harness = { reattach, throughput, keys, pressed };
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
