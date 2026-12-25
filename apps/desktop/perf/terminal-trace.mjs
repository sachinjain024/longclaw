#!/usr/bin/env node
/**
 * `npm run perf:terminal` (LC-291a, checklist 4.3; spec § Testing Decisions:
 * "Throughput, and reattaching 20 terminals"), and the typing latency of a
 * pane that sends its input one command at a time (PR #125).
 *
 * Two halves, run in order, each against budgets decided for this harness
 * (the spec names the gate and no numbers; `perf/README.md` says where each
 * comes from):
 *
 *  1. **The host half**, `src-tauri/tests/terminal_performance.rs`: a release
 *     host process driven through the app's own `HostClient`, every frame
 *     serialized as the pane's Channel would. It reattaches 20 terminals with
 *     full scrollback, times keystroke to echo, and pushes 400,000 lines
 *     (about 27 MB) of output.
 *  2. **The webview half**, `perf/terminal-trace.tsx` in WebKit: the real
 *     `TerminalView` and `terminalSession` over a stub IPC. Twenty panes draw
 *     the snapshot the host half took. Then, on a page of sixteen, keys typed
 *     through the real session queue come back after the host half's own round
 *     trip and echo, and the shown pane parses output frames of the host
 *     half's size.
 *
 * What neither half holds is the WKWebView IPC hop itself: the app's command
 * transport, shared by every command, which only the built app can time.
 * `--round-trip=<ms>` adds it, or any figure, to the stub's round trip: the
 * queue makes keys wait on each other only once a round trip outlasts the gap
 * between them, and `--round-trip=15` shows the run going red when it does.
 *
 * Usage:
 *   npm run perf:terminal
 *   npm run perf:terminal -- --round-trip=15   # a slow transport, expecting red
 *   npm run perf:terminal -- --panes=1         # the shown pane's snapshot alone
 *   npm run perf:terminal -- --typing-panes=20 # past WebKit's WebGL limit, expecting red
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { webkit } from "playwright-core";

import { startPreview } from "./preview-server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const tauriRoot = resolve(here, "../src-tauri");
const SNAPSHOT = resolve(here, "../dist-perf/terminal-snapshot.bin");

const argument = (name, fallback) => {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const EXTRA_ROUND_TRIP_MS = Number(argument("round-trip", "0"));
/** `--panes=1` draws one snapshot alone: what the shown pane costs by itself. */
const PANES = argument("panes", undefined);

/**
 * Panes on the page that is typed on: the most WebKit keeps on WebGL. Past 16
 * contexts it drops the oldest, and those panes, the shown one first, go to
 * xterm's DOM renderer, which redraws a hidden pane as it scrolls. That is a
 * cost of its own (LC-327h), and would hide what these rows are for.
 */
const TYPING_PANES = Number(argument("typing-panes", "16"));

/** The warm-start budget: a relaunch gets its shown terminal back in it. */
const SHOWN_BUDGET_MS = 750;
/** The large-project load budget: every pane has drawn its snapshot. */
const ALL_BUDGET_MS = 2_500;
/** The app's input → paint budget (spike § Performance budgets). */
const KEY_BUDGET_MS = 50;
/** The same without the frame that draws it, so it holds at any frame rate. */
const PARSED_BUDGET_MS = 33;
/** One 60 Hz frame: a key may not be sent later than that. */
const WAIT_BUDGET_MS = 16.7;
const THROUGHPUT_BUDGET_MB_S = 10;
const THROUGHPUT_MB = 25;
const ISOLATED_KEYS = 100;
/** The first presses pay for code compiled once; they are typed and dropped. */
const WARM_UP = 5;
const BURST_KEYS = 100;
/** 100 keys a second, as the host half's burst. */
const BURST_GAP_MS = 10;
/** Typed beside output (LC-309v 12): an agent redrawing its screen. */
const BESIDE_KEYS = 50;
const BESIDE_BYTES_PER_S = 1_000_000;
const PASTE_BYTES = 1_000_000;
const LETTERS = "abcdefgijklnopqrtuvwxyz";

function percentile(samples, fraction) {
  if (samples.length === 0) throw new Error("no samples");
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.ceil(fraction * sorted.length) - 1;
  return sorted[Math.min(Math.max(rank, 0), sorted.length - 1)];
}
const round = (value) => Math.round(value * 100) / 100;
const summary = (samples) => ({
  n: samples.length,
  p50: round(percentile(samples, 0.5)),
  p95: round(percentile(samples, 0.95)),
  max: round(percentile(samples, 1)),
});

function cargo(args, env = process.env) {
  const run = spawnSync("cargo", args, {
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 64 * 1024 * 1024,
  });
  process.stdout.write(run.stdout ?? "");
  return run;
}

/** The host half: its report, or the run ends. */
function hostHalf() {
  const manifest = join(tauriRoot, "Cargo.toml");
  const built = cargo([
    "build",
    "--release",
    "--manifest-path",
    manifest,
    "-p",
    "longclaw-terminal-host",
    "--bin",
    "longclaw-terminal-host",
  ]);
  if (built.status !== 0) process.exit(built.status ?? 1);
  const host = join(tauriRoot, "target/release/longclaw-terminal-host");
  if (!existsSync(host)) throw new Error(`no host build at ${host}`);
  const run = cargo(
    [
      "test",
      "--release",
      "--manifest-path",
      manifest,
      "--test",
      "terminal_performance",
      "--",
      "--ignored",
      "--nocapture",
    ],
    {
      ...process.env,
      LONGCLAW_PERF_HOST: host,
      LONGCLAW_PERF_SNAPSHOT_OUT: SNAPSHOT,
    },
  );
  const line = (run.stdout ?? "")
    .split("\n")
    .find((text) => text.startsWith("PERF-TERMINAL "));
  if (!line) {
    console.error("perf:terminal: the host half reported nothing.");
    process.exit(run.status || 1);
  }
  return {
    report: JSON.parse(line.slice("PERF-TERMINAL ".length)),
    ok: run.status === 0,
  };
}

async function frameIntervalMs(page) {
  return page.evaluate(async () => {
    const stamps = [];
    await new Promise((done) => {
      const tick = (at) => {
        stamps.push(at);
        if (stamps.length <= 30) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    const deltas = stamps.slice(1).map((at, index) => at - stamps[index]);
    deltas.sort((a, b) => a - b);
    return Math.round(deltas[Math.floor(deltas.length / 2)] * 10) / 10;
  });
}

/** Keys pressed since the arrays were emptied, matched in order. */
async function keySamples(page, typed) {
  await page.waitForFunction(
    (count) =>
      window.__terminalTrace.keys.length >= count &&
      window.__terminalTrace.keys.every((key) => key.painted !== undefined),
    typed.length,
    { timeout: 30_000 },
  );
  const { keys, pressed } = await page.evaluate(() => ({
    keys: window.__terminalTrace.keys,
    pressed: window.__terminalTrace.pressed.filter(
      (press) => press.key.length === 1,
    ),
  }));
  if (keys.map((key) => key.key).join("") !== typed) {
    throw new Error(
      `the stub was sent ${JSON.stringify(keys.map((k) => k.key).join(""))}, not ${typed}`,
    );
  }
  if (pressed.map((press) => press.key).join("") !== typed) {
    throw new Error("the keydowns seen are not the keys typed");
  }
  return {
    latency: keys.map((key, index) => key.painted - pressed[index].at),
    parsed: keys.map((key, index) => key.parsed - pressed[index].at),
    waited: keys.map((key, index) => key.sent - pressed[index].at),
    // How much of that was for the command of the key before it to answer.
    queued: keys.map((key, index) =>
      Math.max(0, (keys[index - 1]?.answered ?? 0) - pressed[index].at),
    ),
  };
}

const reset = (page) =>
  page.evaluate(() => {
    window.__terminalTrace.keys.length = 0;
    window.__terminalTrace.pastes.length = 0;
    window.__terminalTrace.pressed.length = 0;
  });

const summaries = (run) => ({
  latency: summary(run.latency),
  parsed: summary(run.parsed),
  waited: summary(run.waited),
  queued: summary(run.queued),
});
const letters = (count, step = 1) =>
  Array.from(
    { length: count },
    (_, index) => LETTERS[(index * step) % LETTERS.length],
  ).join("");

/** Keys typed 40 ms apart while pane `index` is given steady output. */
async function typedBeside(page, index) {
  await page.evaluate(
    ([pane, rate]) => window.__terminalTrace.steadyOutput(pane, rate),
    [index, BESIDE_BYTES_PER_S],
  );
  await page.waitForTimeout(300);
  await reset(page);
  const text = letters(BESIDE_KEYS);
  await page.keyboard.type(text, { delay: 40 });
  const samples = await keySamples(page, text);
  const rate = await page.evaluate(() =>
    window.__terminalTrace.stopSteadyOutput(),
  );
  if (rate < BESIDE_BYTES_PER_S / 2)
    throw new Error(`the steady output was only ${Math.round(rate)} bytes/s`);
  return { ...summaries(samples), megabytesPerSecond: round(rate / 1e6) };
}

/** A key typed right behind a large paste: sent after it, and how soon. */
async function typedBehindPaste(page) {
  await reset(page);
  const at = await page.evaluate(
    (bytes) => window.__terminalTrace.paste(bytes),
    PASTE_BYTES,
  );
  await page.keyboard.press("z");
  await keySamples(page, "z");
  const { pastes, keys } = await page.evaluate(() => window.__terminalTrace);
  if (pastes.length !== 1 || pastes[0].keysBefore !== 0)
    throw new Error("the key overtook the paste, or the paste was split");
  if (pastes[0].bytes < PASTE_BYTES * 0.99)
    throw new Error(`only ${pastes[0].bytes} bytes of the paste were sent`);
  return { paste: pastes[0].sent - at, key: keys[0].parsed - at };
}

/**
 * What the panes draw with now, as `16 webgl` or `16 webgl, 4 dom`. xterm
 * waits seconds for a lost context to come back before it says so, so the
 * context is asked rather than `data-renderer` alone.
 */
async function renderers(page) {
  const all = await page.evaluate(() =>
    [...document.querySelectorAll(".terminal-view[data-renderer]")].map(
      (view) =>
        [...view.querySelectorAll("canvas")].some((canvas) =>
          canvas.getContext("webgl2")?.isContextLost(),
        )
          ? "dom"
          : view.dataset.renderer,
    ),
  );
  return ["webgl", "dom"]
    .map((kind) => [all.filter((drawn) => drawn === kind).length, kind])
    .filter(([count]) => count > 0)
    .map((pair) => pair.join(" "))
    .join(", ");
}

async function webviewHalf(report) {
  // Two percentiles, on purpose. The round trip is what makes keys wait on
  // each other, so the stub takes the host's p95, the pessimistic side of the
  // question the run answers. The echo only adds to each key's own delay, so
  // it takes the median: the echo less the command it waited on.
  const roundTrip = report.inputCommand.p95 + EXTRA_ROUND_TRIP_MS;
  const echo = Math.max(0, report.echo.p50 - report.inputCommand.p50);
  const panes = Number(PANES ?? report.terminals);
  const typingPanes = PANES ? Math.min(panes, TYPING_PANES) : TYPING_PANES;
  const preview = await startPreview();
  const browser = await webkit.launch();
  try {
    /** A page of `count` panes, each with the snapshot drawn. */
    const open = async (count) => {
      const page = await browser.newPage({
        viewport: { width: 1_440, height: 900 },
      });
      await page.goto(
        `${preview.origin}/terminal-trace.html?n=${count}&cols=${report.cols}` +
          `&rows=${report.rows}&rt=${roundTrip}&echo=${echo}`,
      );
      await page.waitForFunction(
        (count) =>
          document.querySelectorAll(".terminal-view[data-renderer]").length ===
          count,
        count,
        { timeout: 30_000 },
      );
      const frameMs = await frameIntervalMs(page);
      const reattach = await page.evaluate(() =>
        window.__terminalTrace.reattach(),
      );
      return { page, frameMs, reattach };
    };
    const relaunched = await open(panes);
    const { reattach } = relaunched;
    const renderer = await renderers(relaunched.page);
    await relaunched.page.close();

    const { page, frameMs } = await open(typingPanes);
    // Typing, into the shown pane, through the session's queue.
    await page.click(".terminal-stage:not([hidden]) .xterm");
    await page.waitForTimeout(200);
    for (const letter of LETTERS.slice(0, WARM_UP)) {
      await page.keyboard.press(letter);
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(200);
    await reset(page);
    const isolatedText = letters(ISOLATED_KEYS);
    for (const letter of isolatedText) {
      await page.keyboard.press(letter);
      await page.waitForTimeout(60);
    }
    const isolated = await keySamples(page, isolatedText);
    await reset(page);
    const burstText = letters(BURST_KEYS, 7);
    await page.keyboard.type(burstText, { delay: BURST_GAP_MS });
    const burst = await keySamples(page, burstText);

    const beside = await typedBeside(page, 0);
    const other = typingPanes > 1 ? await typedBeside(page, 1) : undefined;
    const pasted = await typedBehindPaste(page);

    const frameBytes = Math.round(
      (report.throughputMB * 1_000_000) / report.throughputFrames,
    );
    const throughput = await page.evaluate(
      ([megabytes, bytes]) =>
        window.__terminalTrace.throughput(megabytes, bytes),
      [THROUGHPUT_MB, frameBytes],
    );
    const typingRenderer = await renderers(page);
    const engine = await page.evaluate(() => navigator.userAgent);
    return {
      panes,
      roundTrip,
      echo,
      renderer,
      typingPanes,
      typingRenderer,
      frameMs,
      engine,
      frameBytes,
      reattach,
      isolated: summaries(isolated),
      burst: summaries(burst),
      beside,
      other,
      pasted,
      throughput,
    };
  } finally {
    await browser.close();
    await preview.close();
  }
}

const host = hostHalf();
const view = await webviewHalf(host.report);
const each = summary(view.reattach.each);

console.log(
  `\nPERF-TERMINAL-UI reattach_panes="${view.renderer}" typing_panes="${view.typingRenderer}" frame_ms=${view.frameMs} ` +
    `round_trip_ms=${round(view.roundTrip)} echo_ms=${round(view.echo)} frame_bytes=${view.frameBytes}`,
);
console.log(`engine=${view.engine}\n`);
console.log(["webview", "n", "p50 ms", "p95 ms", "max ms"].join("\t"));
const row = (name, s) =>
  console.log([name, s.n, s.p50, s.p95, s.max].join("\t"));
row(`reattach: each of ${view.panes} panes drew its snapshot`, each);
console.log(
  `reattach: shown pane painted\t1\t${round(view.reattach.shownPainted)}\t-\t-\n` +
    `reattach: all ${view.panes} drawn\t1\t${round(view.reattach.all)}\t-\t-`,
);
const typed = [
  ["one at a time", view.isolated],
  [`${1000 / BURST_GAP_MS} keys/s`, view.burst],
  ["beside 1 MB/s of output", view.beside],
  ...(view.other ? [["beside 1 MB/s in another pane", view.other]] : []),
];
for (const [name, run] of typed) {
  row(`typing: keydown to echo painted, ${name}`, run.latency);
  row(`typing: keydown to echo parsed, ${name}`, run.parsed);
  row(`typing: keydown to command sent, ${name}`, run.waited);
}
console.log(
  `paste of ${PASTE_BYTES / 1e6} MB: sent whole after ${round(view.pasted.paste)} ms, ` +
    `and the key typed behind it echoed after ${round(view.pasted.key)} ms`,
);
console.log(
  `throughput: ${round(view.throughput.megabytes)} MB in ${view.throughput.frames} frames, ` +
    `${round(view.throughput.seconds)} s, ${round(view.throughput.perSecond)} MB/s`,
);
console.log(
  `\n${JSON.stringify({ host: host.report, view: { ...view, reattach: { ...view.reattach, each } } })}\n`,
);

const over = [];
if (!host.ok) over.push("the host half (above)");
if (view.reattach.earlyHidden)
  over.push(
    `${view.reattach.earlyHidden} hidden panes attached before the shown snapshot was drawn`,
  );
if (view.reattach.shownPainted > SHOWN_BUDGET_MS)
  over.push(`the shown pane painted after ${SHOWN_BUDGET_MS} ms`);
if (view.reattach.all > ALL_BUDGET_MS)
  over.push(`all ${view.panes} panes drawn after ${ALL_BUDGET_MS} ms`);
for (const [name, run] of typed) {
  if (run.latency.p95 > KEY_BUDGET_MS)
    over.push(`keydown to echo p95 over ${KEY_BUDGET_MS} ms, ${name}`);
  if (run.parsed.p95 > PARSED_BUDGET_MS)
    over.push(
      `keydown to echo parsed p95 over ${PARSED_BUDGET_MS} ms, ${name}`,
    );
  if (run.waited.p95 > WAIT_BUDGET_MS)
    over.push(
      `keys sent over ${WAIT_BUDGET_MS} ms after they were pressed (p95), ${name}: ` +
        (run.queued.p95 > WAIT_BUDGET_MS
          ? "they wait for each other's commands, so batch input"
          : "the page was busy, and batching input would not help"),
    );
}
if (view.typingRenderer.includes("dom"))
  over.push(
    `the page typed on lost WebGL panes (${view.typingRenderer}), so its rows measure the DOM renderer`,
  );
if (view.throughput.perSecond < THROUGHPUT_BUDGET_MB_S)
  over.push(`webview throughput under ${THROUGHPUT_BUDGET_MB_S} MB/s`);
if (Math.abs(view.frameMs - 16.7) > 2) {
  console.log(
    `NOT COMPARABLE: animation frames are ${view.frameMs}ms, not 16.7ms (60 Hz). ` +
      "On macOS check Low Power Mode: pmset -g | grep lowpowermode",
  );
  process.exitCode = 1;
}
if (over.length > 0) {
  console.log(`OVER BUDGET: ${over.join("; ")}`);
  process.exitCode = 1;
} else {
  console.log(
    `within budget: shown pane ≤ ${SHOWN_BUDGET_MS} ms, all panes ≤ ${ALL_BUDGET_MS} ms, ` +
      `keydown to echo p95 ≤ ${KEY_BUDGET_MS} ms painted and ${PARSED_BUDGET_MS} ms parsed, wait p95 ≤ ${WAIT_BUDGET_MS} ms, ` +
      `throughput ≥ ${THROUGHPUT_BUDGET_MB_S} MB/s`,
  );
}
