#!/usr/bin/env node
/**
 * The runtime network audit — the release blocker `binary-audit.mjs` names and
 * cannot itself answer.
 *
 * `release-audit.mjs` reads what the build is declared to contain.
 * `binary-audit.mjs` reads what the shipped binary links. Both end at the same
 * wall, and both say so: WebKit is network-capable by construction, no symbol
 * table describes what a webview does, and only a process monitor can tell you
 * whether the running app opened a connection.
 *
 * **What LC-256a changed.** ADR 0014 sanctions exactly one connection — an
 * update check, from the app's own process, to one of two named hosts — so the
 * question is no longer "did anything connect" but "did anything *else*". The
 * offline phase is unchanged and still demands total silence. The online phase
 * gains an allowlist and, more importantly, a control that the sanctioned check
 * *was seen*: a run that observed nothing at all would otherwise pass while
 * proving nothing. A third phase runs with the automatic check turned off and
 * must be as silent as the offline one.
 * `docs/acceptance/release-candidate.md` § Security, privacy, and filesystem
 * has asked for that pass since Step 16b and it has never been run.
 *
 * **The fact that makes a naive version of this worthless.** On macOS a
 * WKWebView's network traffic does not belong to the app's process. WebKit runs
 * its GPU, WebContent and Networking roles as XPC services, and every one of
 * them is reparented to launchd — `PPID 1`, not the app. So
 * `lsof -i -p <app-pid>` reports nothing, exits 1, and a script that treated
 * that as "no connections" would pass every time while watching the one process
 * that was never going to make the call. That is the failure the Step 16a matrix
 * had and the shape `binary-audit.mjs` was written against.
 *
 * So attribution here is by **lifecycle, proven at both ends**: the helper set
 * is the WebKit processes that did not exist before the app launched, and the
 * run is only certified if that same set dies with the app. Measured on the
 * build machine, one launch produces exactly three — GPU, Networking,
 * WebContent — and all three exit on SIGTERM.
 *
 * **Two probes, because each one's blind spot is the other's evidence.**
 *
 * - `lsof -i -n -P` names peers but samples on an interval, so a connection that
 *   opens and closes between two samples is invisible to it.
 * - `nettop` byte counters are cumulative and therefore cannot miss traffic, but
 *   they never name a peer.
 *
 * Neither alone supports an absence claim. Together they do, and they disagree
 * in a way that is readable: counters that moved while no peer was ever sampled
 * means the interval missed something, and this **fails** rather than reporting
 * a clean run.
 *
 * **Controls first, for the same reason `binary-audit.mjs` has them.** Every
 * result here is an absence claim, and an absence claim is worth exactly what
 * the reading is worth. Five things must be true before a clean run means
 * anything; if any of them is false the run is not certified, whatever the
 * findings say:
 *
 *   C1  the monitored set contains a WebKit Networking helper — otherwise the
 *       probe cannot see the webview at all
 *   C2  a deliberate control connection is observed — otherwise the sampler is
 *       blind and would report silence against anything
 *   C3  the byte-counter probe reads real traffic — otherwise the second probe
 *       contributed nothing
 *   C4  the helper set died with the app — otherwise those PIDs were never
 *       demonstrably the app's, and neither is their silence
 *   C5  the app painted a board — otherwise it exercised nothing, and an app
 *       that did nothing is silent for reasons that have no bearing on release
 *   C6  in the online phase, the sanctioned update check was observed —
 *       otherwise the one connection the app is allowed to make never fired,
 *       and nothing beside it being quiet is evidence of anything
 *   C7  the run is labelled with one of the three phases — otherwise the
 *       record cannot be filed against the acceptance document
 *
 * **What this cannot prove.** It watches sockets and byte counters, not
 * payloads: it says a connection was or was not made, never what crossed one. A
 * clean run on this machine is not a clean run on the reviewer's — the
 * clean-machine row of the gate is a separate pass and stays manual. And it
 * observes only what the operator exercised, which is why the step list is
 * recorded next to the result rather than assumed, and why an unattended
 * `--duration` run says in as many words that it is not the release pass.
 *
 * One attribution gap worth naming, because the launch-window rule cannot see
 * it: macOS may hand an app a **prewarmed** WebKit process that already existed,
 * and such a helper is not in the launch-window diff. Every observed launch on
 * the build machine spawned three fresh helpers instead, and C1 fails the run if
 * no Networking helper is attributed at all — but on a machine where prewarming
 * does occur, `--attach` is the conservative mode: it monitors every helper
 * present, which can raise another app's connection but cannot miss LongClaw's.
 *
 * The same rule cuts the other way, so **run this on a quiet machine**: any
 * WebKit process that starts during the window is attributed to the app, so a
 * browser launched, or `npm run matrix` or `a11y:audit` started alongside it,
 * lands another process's connections in this record as findings.
 *
 * Usage, from `apps/desktop` — the repo-root wrapper is
 * `npm --prefix apps/desktop run audit:network`, and npm eats one `--`, so a
 * flag given at the root is silently dropped rather than rejected. Pass them
 * twice there, as `startup-trace.mjs` documents for the same reason:
 *   npm run audit:network                      # launch the bundle, guided steps
 *   npm run audit:network -- --phase=offline   # label the run; do this one first
 *   npm run audit:network -- --attach          # audit an app the operator launched
 *   npm run audit:network -- --duration=180    # unattended, sample for N seconds
 *   npm run audit:network -- --self-test       # inject a peer, expect the run to go red
 *   npm run audit:network -- --self-test-classify   # the classifier inversion alone,
 *                                              # which needs no bundle and no operator
 *   npm run audit:network -- --terminals       # a bundle built with terminals on
 *                                              # (`npm run build:app:terminals`), and
 *                                              # its terminal host watched too
 *   npm run audit:network -- --self-test-host  # the host half's inversion, which needs
 *                                              # no bundle and no operator
 *
 * **The terminal host (LC-291a 7.2).** With `--terminals` the run also watches
 * the terminal host, which the spec promises adds no peer: it speaks only on
 * its Unix socket. The host is a LaunchAgent, not the app's child, so neither
 * `descendants()` nor the launch window would ever see it, and a run that did
 * not look for it would report its silence for free. It is found the way the
 * app finds it, by its two launchd labels (`HOST_LABELS`), on every sample, so
 * a host restarted after a crash or handed over to another label is followed.
 * Any inet socket of the host's is a finding, loopback and listeners
 * included, and so are byte counters that moved for it; its shells and their
 * children are the person's, not the host's, and are not watched. Control C8
 * fails the run if no host was ever seen, which is why the operator's steps
 * gain one that opens a terminal.
 *
 * Three cautions, because the bundle is the real app with terminals on. The
 * run refuses to start while either label is loaded — the app would use that
 * host, which this run did not start, and the jobs belong to a LongClaw you
 * are running. The host keeps its copy, plist and log in your real
 * `~/Library/Application Support/io.longclaw.desktop/terminal-host` whatever
 * `HOME` says, and the app installs its agent hooks where it always does.
 * And the run boots out the jobs it saw loaded when it ends, which ends the
 * shells opened during it.
 *
 * `--self-test-host` is that half's inversion, run with no app and no person:
 * this checkout's debug host (`npm run build:host`) is loaded under a label of
 * its own, found by that label, sampled clean, and then loaded again with the
 * `open-peer` sabotage, which has it connect to a listener the harness owns.
 * The first must come back clean and the second red, through the same
 * judgement the live run uses. `--self-test --terminals` runs it first.
 *
 * **Three phases, and the release needs all three** (LC-256a, ADR 0014):
 *
 *   --phase=offline        the machine has no network. Nothing may connect.
 *   --phase=automatic-off  online, with `Check for updates automatically` off.
 *                          Nothing may connect: the preference is honoured
 *                          before the first request, not after one.
 *   --phase=online         online, the check on. Exactly the update check may
 *                          connect, and control C6 requires that it *did* —
 *                          a silent online run is a run that watched nothing.
 */

import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:net";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { waitForExit } from "./childExit.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const repoRoot = resolve(here, "../../..");

const TERMINALS = process.argv.includes("--terminals");
const BINARY = join(
  appRoot,
  TERMINALS
    ? "src-tauri/target/terminals/release/bundle/macos/LongClaw.app/Contents/MacOS/longclaw-desktop"
    : "src-tauri/target/release/bundle/macos/LongClaw.app/Contents/MacOS/longclaw-desktop",
);
const OUT = join(appRoot, "dist-network-audit");

const argument = (name, fallback) => {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const PHASE = argument("phase", "unlabelled");
const INTERVAL_MS = Number(argument("interval", "500"));
const DURATION_S = Number(argument("duration", "0"));
const ATTACH = process.argv.includes("--attach");
const SELF_TEST = process.argv.includes("--self-test");
const PROJECT = resolve(
  argument("project", join(repoRoot, "fixtures/representative-project")),
);

/**
 * The gate's own list, in its order
 * (`docs/acceptance/release-candidate.md` § Security, privacy, and filesystem).
 * The operator drives these; the harness only records which one was live when a
 * connection appeared, because "at launch" and "during search" are different
 * findings.
 */
const STEPS = [
  "launch and reach project selection",
  "open a project",
  "create a ticket",
  "edit a ticket, and let an external write land",
  "archive a ticket",
  "search and filter",
  "open Settings, then Updates, and press Check now",
  ...(TERMINALS ? ["open a terminal and run a command in it"] : []),
  "restart the app",
];

/**
 * The three phases this gate is run in, and what each one has to show.
 *
 * `offline` and `automatic-off` are the ones that carry the promise: the first
 * says the app needs no network, the second says the person's choice is
 * honoured before any request, not after one. `online` is the only phase in
 * which a peer may be observed at all, and it is the only one that *requires*
 * one — a silent online run is a run where the check never fired, which is not
 * evidence of anything (ADR 0014).
 */
const SILENT_PHASES = ["offline", "automatic-off"];
const PHASES = [...SILENT_PHASES, "online"];

/* ---------- process-set resolution ---------- */

/** `[{ pid, ppid, comm }]` for every process this user can see. */
function processTable() {
  const out = execFileSync("ps", ["-ax", "-o", "pid=,ppid=,comm="], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const rows = [];
  for (const line of out.split("\n")) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (match) {
      rows.push({
        pid: Number(match[1]),
        ppid: Number(match[2]),
        comm: match[3].trim(),
      });
    }
  }
  return rows;
}

const isWebKitHelper = (comm) => comm.includes("com.apple.WebKit");
const helperRole = (comm) => comm.split("/").pop() ?? comm;

/** Every WebKit helper PID alive right now, mapped to its role. */
function webkitHelpers(table = processTable()) {
  return new Map(
    table
      .filter((row) => isWebKitHelper(row.comm))
      .map((row) => [row.pid, helperRole(row.comm)]),
  );
}

/** `root` and every process descended from it. */
function descendants(root, table = processTable()) {
  const children = new Map();
  for (const row of table) {
    if (!children.has(row.ppid)) children.set(row.ppid, []);
    children.get(row.ppid).push(row.pid);
  }
  const found = new Set([root]);
  const queue = [root];
  while (queue.length > 0) {
    for (const child of children.get(queue.pop()) ?? []) {
      if (!found.has(child)) {
        found.add(child);
        queue.push(child);
      }
    }
  }
  return found;
}

/* ---------- the terminal host, found by its launchd labels (7.2) ---------- */

/**
 * The host's two labels, as `agent.rs` names them. Checked against that file
 * on every run, since a label renamed there and not here would leave this run
 * watching a job no app loads, and C8 alone would not say why.
 */
const HOST_LABELS = [
  "io.longclaw.terminal-host",
  "io.longclaw.terminal-host.alternate",
];
const AGENT_RS = join(appRoot, "src-tauri/terminal-host/src/agent.rs");
for (const label of HOST_LABELS) {
  if (!readFileSync(AGENT_RS, "utf8").includes(`"${label}"`)) {
    console.error(
      `network-audit: ${AGENT_RS} no longer names the label ${label}; update HOST_LABELS.`,
    );
    process.exit(1);
  }
}

const launchdDomain = () => `gui/${process.getuid()}`;

/** What launchd says of the job, or null when it is not loaded. */
function describeJob(label) {
  try {
    return execFileSync(
      "/bin/launchctl",
      ["print", `${launchdDomain()}/${label}`],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
  } catch {
    return null;
  }
}

/**
 * Boot the job out of the user's domain. True when launchctl did; false when
 * it refused, which is also what a job no longer loaded answers.
 */
function bootoutJob(label) {
  try {
    execFileSync("/bin/launchctl", ["bootout", `${launchdDomain()}/${label}`], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

/** The labels of `labels` that are loaded right now. */
const loadedLabels = (labels) =>
  labels.filter((label) => describeJob(label) !== null);

/** The running host of each label of `labels` that has one: pid -> label. */
function hostPids(labels) {
  const found = new Map();
  for (const label of labels) {
    const pid = describeJob(label)?.match(/^\s*pid = (\d+)$/m)?.[1];
    if (pid) found.set(Number(pid), label);
  }
  return found;
}

/**
 * The host's findings, for the live run and `--self-test-host` alike: every
 * inet socket the host was seen with, and every byte a counter moved for it.
 * A host that was never seen yields no finding here — C8 is what refuses that
 * run, since an absence of findings about a host no one watched is nothing.
 */
function hostFindings(rows, moved, hosts) {
  const findings = [];
  for (const row of rows.filter((entry) => entry.kind === "host")) {
    findings.push(
      `the terminal host (${hosts.get(row.pid) ?? "?"}, pid ${row.pid}) had ${row.name} (${row.state}) during ${row.step}; it may speak only on its Unix socket`,
    );
  }
  for (const reading of moved.filter((entry) => hosts.has(entry.pid))) {
    findings.push(
      `byte counters moved for the terminal host (pid ${reading.pid}): in=${reading.bytesIn} out=${reading.bytesOut}`,
    );
  }
  return findings;
}

/* ---------- probe 1: lsof, which names peers ---------- */

const LOOPBACK = /^(127\.\d+\.\d+\.\d+|\[?::1\]?|localhost)$/i;

/**
 * The peer half of an lsof name, or null when the socket has no peer — a
 * listener, or an unbound UDP socket.
 */
function peerOf(name) {
  const arrow = name.indexOf("->");
  if (arrow === -1) return null;
  return name.slice(arrow + 2).trim();
}

const hostOf = (endpoint) => {
  if (!endpoint) return null;
  const bracketed = endpoint.match(/^\[(.+)\]:(\d+|\*)$/);
  if (bracketed) return bracketed[1];
  const colon = endpoint.lastIndexOf(":");
  return colon === -1 ? endpoint : endpoint.slice(0, colon);
};

/**
 * One `lsof` sample over `pids`, parsed from field output rather than columns —
 * the human-readable NAME column contains spaces and states, and splitting it
 * is how a parser starts silently dropping rows.
 *
 * lsof exits 1 when nothing matches, which is the expected result here and not
 * an error.
 */
function lsofSample(pids) {
  if (pids.size === 0) return [];
  let out = "";
  try {
    out = execFileSync(
      "lsof",
      ["-i", "-n", "-P", "-a", "-p", [...pids].join(","), "-F", "pcnT"],
      { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
    );
  } catch (error) {
    // Exit 1 with no output is "no open connections". Anything else is a
    // probe failure and must not read as silence.
    if (error.status === 1 && !error.stdout) return [];
    if (error.stdout) out = error.stdout;
    else throw error;
  }

  const rows = [];
  let pid = null;
  let command = null;
  let name = null;
  for (const line of out.split("\n")) {
    const tag = line[0];
    const value = line.slice(1);
    if (tag === "p") {
      pid = Number(value);
      name = null;
    } else if (tag === "c") {
      command = value;
    } else if (tag === "n") {
      name = value;
    } else if (tag === "T" && value.startsWith("ST=") && name !== null) {
      rows.push({ pid, command, name, state: value.slice(3) });
      name = null;
    }
  }
  return rows;
}

/* ---------- the one sanctioned peer (LC-256a, ADR 0014) ---------- */

/**
 * The hosts this app may speak to, and nothing else.
 *
 * The first two are the update check's, held in `update.rs` and checked against
 * the configured endpoints by `release-audit.mjs`. The third is the star
 * count's (LC-257s, ADR 0015): it is never an updater endpoint and never
 * appears in `tauri.conf.json` — it is `github.rs`'s own `API_HOST`, which
 * `release-audit.mjs` reads out of the source and checks the same way.
 *
 * Copies of one list are pinned to each other by the acceptance document rather
 * than by an import, because these files have no build step in common.
 */
const ALLOWED_UPDATE_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
  "api.github.com",
];

/**
 * Every address those names resolve to right now.
 *
 * Resolved at run time rather than pinned, because the release assets sit
 * behind a CDN whose addresses change and a pinned list would fail on a good
 * release. The set is refreshed while the run is live, so a sample taken after
 * a rotation is still judged against what the name meant then.
 *
 * **Ask the resolver the app asks** (LC-291a 7.2d). `dns.resolve4/6` query the
 * DNS server directly; the app's request goes through `getaddrinfo`, which on
 * macOS is mDNSResponder and its cache. A name behind rotating addresses can
 * answer the two differently, and a 7.2a online run reported the app's update
 * check to `github.com` at an address only the app had been given — as an
 * external peer, and C6 failed for the same reason. `dns.lookup` is
 * `getaddrinfo`, so it reads the same cache the app's request filled; both are
 * kept, because a wider set of the named hosts' addresses cannot admit a peer
 * no allowlisted name resolves to.
 *
 * An address that is *not* in the set is never quietly accepted: it is reported
 * as an external connection, which is the finding. Over-reporting a legitimate
 * CDN address costs the operator one look; under-reporting an unsanctioned peer
 * costs the promise.
 */
const sanctionedAddresses = new Set();

async function refreshSanctionedAddresses() {
  const { promises: dns } = await import("node:dns");
  for (const host of ALLOWED_UPDATE_HOSTS) {
    const answers = [
      ...["resolve4", "resolve6"].map((family) => dns[family](host)),
      dns
        .lookup(host, { all: true })
        .then((rows) => rows.map((row) => row.address)),
    ];
    for (const answer of await Promise.allSettled(answers)) {
      // A name that will not resolve is the offline phase working as
      // intended. It is not a probe failure and must not read as one.
      if (answer.status !== "fulfilled") continue;
      for (const address of answer.value) sanctionedAddresses.add(address);
    }
  }
}

/**
 * The live run's refresh, skipped while one is still in flight (LC-291a 12.9).
 * `dns.lookup` runs on libuv's four-thread pool, so a tick every 500ms over a
 * slow resolver would queue lookups behind each other and hold up the final,
 * awaited refresh that the late judgement reads.
 */
let refreshInFlight = null;
function refreshWhileLive() {
  if (refreshInFlight) return;
  refreshInFlight = refreshSanctionedAddresses()
    .catch(() => {})
    .finally(() => {
      refreshInFlight = null;
    });
}

/**
 * Judge again, once the run is over, every peer first judged `external`.
 *
 * A row is classified when a sample first sees it, and the refresh that sample
 * starts has not finished by then — so the app's first request, made at launch
 * before any later refresh could read the cache it filled, was always judged
 * against a set that could not contain its address. The last refresh is
 * awaited and only `external` rows are looked at again, through the same
 * `classify`: the webview, a port other than 443 and an address no allowlisted
 * name ever resolved to during the run all stay `external`.
 */
function reclassifyExternal(rows) {
  let changed = 0;
  for (const row of rows) {
    if (row.kind !== "external" || row.process === "self-test") continue;
    const now = classify({
      command: row.process,
      name: row.name,
      state: row.state,
    });
    if (now.kind === row.kind) continue;
    row.kind = now.kind;
    row.peer = now.peer;
    changed += 1;
  }
  return changed;
}

/**
 * Whether one peer is the update check and nothing else.
 *
 * Three things have to be true at once, and the first is the one that matters:
 * **the connection must come from the app's own process.** ADR 0014 puts the
 * request in Rust precisely so that the webview never gains a network
 * capability, so a connection from a WebKit helper is never sanctioned however
 * well-known its peer — that would be the amendment being spent on the one
 * surface it was written to keep out.
 */
function isSanctionedUpdatePeer(row, peer) {
  if (isWebKitHelper(String(row.command ?? ""))) return false;
  const host = hostOf(peer);
  const port = peer.slice(peer.lastIndexOf(":") + 1);
  return port === "443" && host !== null && sanctionedAddresses.has(host);
}

/**
 * `loopback` is allowed and still recorded: Tauri's IPC is a custom scheme
 * handled inside the webview and should not produce a socket at all, so a
 * loopback row is worth a reader's eye even though it is not egress.
 * `external` is the finding — link-local and LAN peers included, because the
 * claim under audit is "works locally without a network connection", not
 * "made no connection to the internet".
 *
 * **`sanctioned` is the amendment** (ADR 0014): the update check, from the
 * app's own process, to a resolved address of one of two named hosts, on 443.
 * It is a separate kind rather than an exemption from `external`, for two
 * reasons. A phase that must be silent — offline, or the automatic check
 * turned off — fails on it exactly as it would on any other peer, and the
 * online phase can assert that it *was observed*, so a run that saw nothing
 * because the check never fired is not mistaken for a clean one.
 */
function classify(row) {
  const peer = peerOf(row.name);
  if (peer === null) {
    if (row.state === "LISTEN") {
      const host = hostOf(row.name);
      return LOOPBACK.test(host ?? "") || host === "*"
        ? { kind: "listen", peer: null }
        : { kind: "external", peer: row.name };
    }
    return { kind: "idle", peer: null };
  }
  const host = hostOf(peer);
  if (host && LOOPBACK.test(host)) return { kind: "loopback", peer };
  if (isSanctionedUpdatePeer(row, peer)) return { kind: "sanctioned", peer };
  return { kind: "external", peer };
}

/**
 * The classifier's inversion, which needs no bundle and no operator.
 *
 * The live self-test below injects a real peer and asserts the run goes red;
 * it is the stronger test and it costs a release build and a person. This one
 * asks the narrower question the amendment introduced — **is the sanctioned
 * peer narrow?** — and it asks it in both directions, because a rule that
 * accepted everything would satisfy a one-sided check just as well as the
 * right rule does.
 *
 * Four of the six cases are peers that *look* like the update check and are
 * not: the webview making the same connection, a different port, an address
 * that is not in the resolved set. Each of those is the amendment being spent
 * on something it was not granted for, and each must still read as `external`.
 */
function classifierSelfTest() {
  const app = "longclaw-desktop";
  const helper = "com.apple.WebKit.Networking";
  sanctionedAddresses.add("140.82.121.4");
  const connected = (peer) => `1.2.3.4:50000->${peer}`;

  return [
    {
      what: "the update check, from the app's own process",
      row: {
        command: app,
        name: connected("140.82.121.4:443"),
        state: "ESTABLISHED",
      },
      kind: "sanctioned",
    },
    {
      what: "the same peer, but from the webview",
      row: {
        command: helper,
        name: connected("140.82.121.4:443"),
        state: "ESTABLISHED",
      },
      kind: "external",
    },
    {
      what: "a sanctioned address on a port the check does not use",
      row: {
        command: app,
        name: connected("140.82.121.4:80"),
        state: "ESTABLISHED",
      },
      kind: "external",
    },
    {
      what: "an address nothing in the allowlist resolves to",
      row: {
        command: app,
        name: connected("203.0.113.9:443"),
        state: "ESTABLISHED",
      },
      kind: "external",
    },
    {
      what: "loopback, which is Tauri's own IPC and is not egress",
      row: {
        command: app,
        name: connected("127.0.0.1:1420"),
        state: "ESTABLISHED",
      },
      kind: "loopback",
    },
    {
      what: "a listener on loopback",
      row: { command: app, name: "127.0.0.1:1420", state: "LISTEN" },
      kind: "listen",
    },
  ];
}

function runClassifierSelfTest() {
  const wrong = classifierSelfTest().filter(
    (probe) => classify(probe.row).kind !== probe.kind,
  );
  if (wrong.length > 0) {
    console.error(
      "network-audit --self-test: the classifier inversion did not hold\n" +
        wrong
          .map(
            (probe) =>
              `  ${probe.what}: classified ${classify(probe.row).kind}, expected ${probe.kind}`,
          )
          .join("\n"),
    );
    process.exit(1);
  }

  // The late judgement (7.2d): a peer seen before its address reached the set
  // is the update check once it has, and only from the app's process on 443.
  const late = "198.51.100.20";
  const seen = (command, port) => ({
    process: command,
    name: `1.2.3.4:50001->${late}:${port}`,
    state: "SYN_SENT",
    ...classify({
      command,
      name: `1.2.3.4:50001->${late}:${port}`,
      state: "SYN_SENT",
    }),
  });
  // Only `external` rows are judged again (12.8). The host row is the one the
  // guard is for: classify would now call its peer the update check, and a
  // row reclassified out of `host` drops out of hostFindings. The loopback row
  // stays `loopback` either way; it is here so the case reads a whole sample.
  // Only a kind assigned outside classify, as `host` is, can be changed by a
  // missing guard, so a new kind of that sort needs its own row here.
  const notExternal = (kind, command, name, peer) => ({
    process: command,
    name,
    state: "SYN_SENT",
    kind,
    peer,
  });
  const early = [
    seen("longclaw-desktop", 443),
    seen("com.apple.WebKit.Networking", 443),
    seen("longclaw-desktop", 80),
    notExternal(
      "host",
      "longclaw-terminal-host",
      `1.2.3.4:50002->${late}:443`,
      `${late}:443`,
    ),
    notExternal(
      "loopback",
      "longclaw-desktop",
      "127.0.0.1:50003->127.0.0.1:1420",
      "127.0.0.1:1420",
    ),
  ];
  sanctionedAddresses.add(late);
  reclassifyExternal(early);
  const lateKinds = early.map((row) => row.kind).join(",");
  const expected = "sanctioned,external,external,host,loopback";
  if (lateKinds !== expected) {
    console.error(
      `network-audit --self-test: the late judgement did not hold: ${lateKinds}, expected ${expected}`,
    );
    process.exit(1);
  }

  console.log(
    `network-audit: the classifier accepts 1 sanctioned peer and refuses ${
      classifierSelfTest().filter((probe) => probe.kind === "external").length
    } that only look like it`,
  );
}

if (process.argv.includes("--self-test-classify")) {
  runClassifierSelfTest();
  process.exit(0);
}

// The live self-test runs this first: a live run that goes red proves the
// probes see *something*, and this proves that what they see is judged
// narrowly. Neither half is worth much without the other.
if (SELF_TEST) runClassifierSelfTest();

/* ---------- probe 2: nettop, which cannot miss traffic ---------- */

/**
 * Cumulative bytes per monitored PID. A connection that opened and closed
 * between two `lsof` samples still moved these, which is the only reason the
 * interval above is allowed to be as coarse as it is.
 */
function byteCounters(pids) {
  if (pids.size === 0) return new Map();
  const args = ["-P", "-L", "1", "-x", "-J", "bytes_in,bytes_out"];
  for (const pid of pids) args.push("-p", String(pid));
  let out = "";
  try {
    out = execFileSync("nettop", args, {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    if (error.stdout) out = error.stdout;
    else return new Map();
  }

  const counters = new Map();
  for (const line of out.split("\n")) {
    const fields = line.split(",");
    if (fields.length < 3) continue;
    const label = fields[0];
    const dot = label.lastIndexOf(".");
    if (dot === -1) continue;
    const pid = Number(label.slice(dot + 1));
    if (!Number.isInteger(pid)) continue;
    const bytesIn = Number(fields[1]);
    const bytesOut = Number(fields[2]);
    if (!Number.isFinite(bytesIn) || !Number.isFinite(bytesOut)) continue;
    counters.set(pid, {
      process: label.slice(0, dot),
      bytesIn,
      bytesOut,
    });
  }
  return counters;
}

/* ---------- the control connection (C2) ---------- */

/**
 * A real socket carrying real bytes, made on purpose, by a process the probes
 * have been told to watch. If it does not come back, they are blind, and every
 * silence they reported is silence about nothing.
 *
 * It has to move data, not merely connect: `nettop` lists a process only once it
 * has network state, so a connection with no traffic on it cannot tell the
 * difference between a working counter and a broken one. This one exchanges a
 * few KB a second, which makes C3 an assertion about a number rather than about
 * a row existing.
 *
 * Loopback on a port the harness owns, so it works with the machine offline —
 * which is the half of the audit that matters most.
 */
async function stageControl() {
  const server = createServer((socket) => {
    socket.on("data", () => socket.write("x".repeat(4_096)));
    socket.on("error", () => {});
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const port = server.address().port;

  const child = spawn(
    process.execPath,
    [
      "-e",
      `const net=require("node:net");const s=net.connect(${port},"127.0.0.1");` +
        `s.on("connect",()=>setInterval(()=>s.write("y".repeat(4096)),200));` +
        `s.on("data",()=>{});s.on("error",()=>{});` +
        `setTimeout(()=>{s.destroy();process.exit(0)},600000);`,
    ],
    { stdio: "ignore" },
  );

  // Give the connection time to exist before anything asks about it.
  await new Promise((done) => setTimeout(done, 400));
  return {
    pid: child.pid,
    port,
    stop: () => {
      child.kill("SIGKILL");
      server.close();
    },
  };
}

/* ---------- staging a project, as `startup-trace.mjs` does ---------- */

function projectIdentity(root) {
  const text = readFileSync(join(root, ".longclaw/longclaw.yaml"), "utf8");
  const field = (name) =>
    text.match(new RegExp(`^${name}:\\s*(.+)$`, "m"))?.[1]?.trim();
  return {
    id: field("id"),
    name: field("name"),
    key: field("key"),
    theme: field("theme") ?? "indigo",
  };
}

/**
 * A throwaway `HOME`, for the same reason the startup harness uses one: an
 * audit must not read, write, or reorder the real registry at
 * `~/Library/Application Support/io.longclaw.desktop`.
 */
function stage() {
  const home = mkdtempSync(join(tmpdir(), "longclaw-network-"));
  const project = join(home, "project");
  cpSync(PROJECT, project, { recursive: true });
  const appData = join(home, "Library/Application Support/io.longclaw.desktop");
  mkdirSync(appData, { recursive: true });
  writeFileSync(
    join(appData, "project-registry.json"),
    `${JSON.stringify([
      {
        ...projectIdentity(project),
        rootPath: project,
        starred: false,
        reachable: true,
        labels: {},
      },
    ])}\n`,
  );
  return home;
}

/* ---------- the session ---------- */

async function main() {
  if (!ATTACH && !existsSync(BINARY)) {
    console.error(
      `network-audit: no packaged app at\n  ${BINARY}\n` +
        `Run npm run build:app first, or pass --attach to audit an app you launched yourself.`,
    );
    process.exit(1);
  }
  mkdirSync(OUT, { recursive: true });

  // The app would use a host already loaded, which this run did not start
  // and cannot vouch for, and those jobs are a LongClaw you are running.
  const loadedAtStart = TERMINALS ? loadedLabels(HOST_LABELS) : [];
  if (TERMINALS && !ATTACH && loadedAtStart.length > 0) {
    console.error(
      `network-audit: a terminal host job is loaded already (${loadedAtStart.join(", ")}).\n` +
        `  The audited app would use that host, which this run did not start. Quit the\n` +
        `  LongClaw that loaded it with Quit and Stop, so its terminals end, and run again.`,
    );
    process.exit(1);
  }

  const baselineTable = processTable();
  const baselineHelpers = webkitHelpers(baselineTable);

  let child = null;
  let appPid = null;
  let home = null;
  /** Set by the app's own probe once a board has painted with rows on it. */
  let rendered = false;

  if (ATTACH) {
    const running = baselineTable.filter((row) =>
      row.comm.endsWith("longclaw-desktop"),
    );
    if (running.length === 0) {
      console.error(
        "network-audit: --attach found no running longclaw-desktop process. Launch the app first.",
      );
      process.exit(1);
    }
    appPid = running[0].pid;
    console.log(
      `network-audit: attached to longclaw-desktop pid=${appPid}\n` +
        `  Attach mode cannot use the launch window to attribute WebKit helpers, so it\n` +
        `  monitors every helper on the machine. That is over-inclusive on purpose — it\n` +
        `  can raise another app's connection as a finding, but it cannot miss LongClaw's.\n` +
        `  Quit other browsers and Electron apps before trusting a finding here.`,
    );
  } else {
    home = stage();
    child = spawn(BINARY, {
      env: { ...process.env, HOME: home },
      stdio: ["ignore", "pipe", "pipe"],
    });
    appPid = child.pid;
    // The app's own startup probe, read for one bit: did a board ever paint?
    // An audit of an app that never rendered has exercised almost nothing, and
    // C5 below refuses to certify such a run rather than reporting its silence.
    //
    // Buffered and split by line, for the reason `startup-trace.mjs` documents:
    // `loadProject` sets the active project before it awaits `openProject`, so
    // the app paints once with no tickets and reports `rowCount: 0` before the
    // probe that matters. Both lines can arrive in one chunk, and a plain
    // `chunk.match()` returns only the first — which is the empty one. Reading
    // one match per chunk made this control fail on an app that had rendered.
    let rest = "";
    const watch = (chunk) => {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        const probe = line.match(/visible_ui_probe=(\{.*\})/);
        if (!probe) continue;
        try {
          if ((JSON.parse(probe[1]).rowCount ?? 0) > 0) rendered = true;
        } catch {
          /* not a probe line after all; the next one may be */
        }
      }
    };
    child.stdout.on("data", watch);
    child.stderr.on("data", watch);
    console.log(
      `network-audit: launched ${BINARY}\n  pid=${appPid}  HOME=${home}`,
    );
    // The helpers are spawned when the webview is created, not at exec.
    await new Promise((done) => setTimeout(done, 4_000));
  }

  const control = await stageControl();

  /** Everything the probes are pointed at, re-resolved as helpers come and go. */
  const attributed = new Map();
  /** Every terminal host seen running: pid -> its label. */
  const hostsSeen = new Map();
  let hostsNow = new Map();
  const resolveSet = () => {
    const table = processTable();
    const own = descendants(appPid, table);
    const helpers = webkitHelpers(table);
    for (const [pid, role] of helpers) {
      if (ATTACH || !baselineHelpers.has(pid)) attributed.set(pid, role);
    }
    const monitored = new Set([...own]);
    for (const pid of attributed.keys())
      if (helpers.has(pid)) monitored.add(pid);
    hostsNow = TERMINALS ? hostPids(HOST_LABELS) : new Map();
    for (const [pid, label] of hostsNow) {
      hostsSeen.set(pid, label);
      monitored.add(pid);
    }
    return monitored;
  };

  const observed = new Map();
  const counters = new Map();
  const samples = { lsof: 0, nettop: 0 };
  let controlSeen = false;
  let controlBytes = 0;
  let step = 0;
  /** Only the steps the operator marked done — never assumed, never inferred. */
  const confirmed = [];

  const sample = () => {
    // Kept current while the run is live, so a sample taken after the CDN
    // rotated is judged against what the name means now rather than at launch.
    refreshWhileLive();
    const monitored = resolveSet();
    const withControl = new Set([...monitored, control.pid]);

    for (const row of lsofSample(withControl)) {
      if (row.pid === control.pid) {
        if (String(row.name).includes(String(control.port))) controlSeen = true;
        continue; // the control is evidence about the probe, not about the app
      }
      // Any inet socket of the host's is the finding, loopback included.
      const { kind, peer } = hostsNow.has(row.pid)
        ? { kind: "host", peer: peerOf(row.name) ?? row.name }
        : classify(row);
      const key = `${row.pid}|${row.name}|${row.state}`;
      if (!observed.has(key)) {
        observed.set(key, {
          pid: row.pid,
          process: row.command,
          name: row.name,
          state: row.state,
          kind,
          peer,
          step:
            DURATION_S > 0
              ? "unattended run; no step was being driven"
              : (STEPS[step] ?? "after the listed steps"),
        });
      }
    }
    samples.lsof += 1;

    for (const [pid, reading] of byteCounters(withControl)) {
      if (pid === control.pid) {
        // The control's own traffic proves the counter reads; it is never the
        // app's, so it is held apart from the findings the same way its socket
        // is held apart above.
        controlBytes = Math.max(
          controlBytes,
          reading.bytesIn + reading.bytesOut,
        );
        continue;
      }
      const previous = counters.get(pid);
      if (
        !previous ||
        reading.bytesIn + reading.bytesOut >
          previous.bytesIn + previous.bytesOut
      ) {
        counters.set(pid, reading);
      }
    }
    samples.nettop += 1;
  };

  // Interactive mode needs a terminal to mark steps from. Without one it would
  // block on a stdin that never arrives, holding the app open and looking like
  // a hang — which is exactly what running it through the repo-root wrapper
  // does, because npm eats a single `--` and `--duration` never reaches here.
  if (DURATION_S === 0 && !process.stdin.isTTY) {
    control.stop();
    if (child) child.kill("SIGTERM");
    console.error(
      `\nnetwork-audit: no terminal on stdin, so there is no way to mark the steps.\n` +
        `  Run it from a terminal, or give it --duration=<seconds> for an unattended run.\n` +
        `  Through the repo-root wrapper, npm eats the first --, so pass them twice:\n` +
        `    npm run audit:network -- -- --phase=offline\n` +
        `  or run it directly:\n` +
        `    npm --prefix apps/desktop run audit:network -- --phase=offline`,
    );
    process.exit(1);
  }

  sample();
  const ticker = setInterval(sample, INTERVAL_MS);

  if (DURATION_S > 0) {
    console.log(
      `\nSampling for ${DURATION_S}s, unattended. No step of the gate's list will be` +
        ` recorded as driven — for the release pass, run without --duration.\n`,
    );
    await new Promise((done) => setTimeout(done, DURATION_S * 1_000));
  } else {
    console.log(
      `\nDrive the app through the gate's steps. Press Enter to mark each one done,` +
        ` or type q then Enter to stop early.\n`,
    );
    const reader = createInterface({ input: process.stdin });
    for (const [index, name] of STEPS.entries()) {
      step = index;
      process.stdout.write(`  ${index + 1}/${STEPS.length}  ${name} … `);
      const line = await new Promise((done) => reader.once("line", done));
      if (String(line).trim().toLowerCase() === "q") {
        process.stdout.write("stopped\n");
        break;
      }
      process.stdout.write("recorded\n");
      confirmed.push(name);
    }
    step = STEPS.length;
    reader.close();
  }

  clearInterval(ticker);
  sample();

  /* ---------- self-test: inject a peer the run must catch ---------- */

  let selfTestRow = null;
  if (SELF_TEST) {
    // TEST-NET-3 (RFC 5737): routable-looking, never routed. Offline the
    // connect fails immediately and no socket lingers, so the row is staged
    // through the classifier instead and the report says which happened.
    const probe = classify({
      name: "192.168.1.10:52344->203.0.113.7:443",
      state: "SYN_SENT",
    });
    selfTestRow = { classified: probe.kind, peer: probe.peer };
    if (probe.kind === "external") {
      observed.set("self-test", {
        pid: appPid,
        process: "self-test",
        name: "192.168.1.10:52344->203.0.113.7:443",
        state: "SYN_SENT",
        kind: "external",
        peer: probe.peer,
        step: "injected by --self-test",
      });
    }
  }

  /* ---------- teardown, which is where C4 is decided ---------- */

  control.stop();
  const helperPids = [...attributed.keys()];
  let survivors = [];
  /** Whether the app exited within 3s of SIGTERM; null when none was launched. */
  let appExited = null;
  if (child) {
    child.kill("SIGTERM");
    // Wait for the app's own exit as well as the helpers' grace (LC-291a
    // 18.1). The bootout below must not run while the app is alive, or its
    // client can relaunch the host in the gap (12.4). The app ends on SIGTERM
    // at once today; a graceful-quit handler slower than this bound would
    // bring the race back, so say so rather than let it pass unseen.
    [appExited] = await Promise.all([
      waitForExit(child, 3_000),
      new Promise((done) => setTimeout(done, 3_000)),
    ]);
    if (!appExited)
      console.error(
        `network-audit: the app (pid ${appPid}) had not exited 3s after SIGTERM,\n` +
          `  so its WebKit helpers may still be alive and fail C4.` +
          (TERMINALS
            ? `\n  Booting out the host jobs anyway. The app's client may launch the host\n` +
              `  again, so a host left loaded afterwards is that relaunch, not a host\n` +
              `  that ignored the bootout.`
            : ""),
      );
    const alive = webkitHelpers();
    survivors = helperPids.filter((pid) => alive.has(pid));
  }
  // The jobs this run saw the app load, booted out so the machine is left as
  // the precondition found it: no host job loaded. Never one loaded before.
  // Only once the app is gone (LC-291a 12.4): booted out first, the app's
  // client found the socket gone in the gap before SIGTERM and launched the
  // host again, which then outlived the app it was launched for.
  const bootedOut = [];
  if (TERMINALS && !ATTACH) {
    for (const label of loadedLabels(HOST_LABELS)) {
      if (loadedAtStart.includes(label)) continue;
      if (bootoutJob(label)) bootedOut.push(label);
      else
        console.error(
          `network-audit: could not boot out ${label}; it is still loaded`,
        );
    }
  }

  await refreshInFlight;
  await refreshSanctionedAddresses();
  reclassifyExternal(observed.values());

  /* ---------- controls ---------- */

  const networkingHelper = [...attributed.values()].some((role) =>
    role.includes("Networking"),
  );
  const controls = [
    {
      id: "C1",
      name: "a WebKit Networking helper was attributed to the app",
      ok: networkingHelper,
      detail: helperPids.length
        ? `${helperPids.length} helper(s): ${[...attributed.values()].join(", ")}`
        : "no WebKit helper was attributed — the probe cannot see the webview",
    },
    {
      id: "C2",
      name: "the control connection was observed by the lsof probe",
      ok: controlSeen,
      detail: controlSeen
        ? `loopback control on port ${control.port} sampled`
        : "the sampler did not see a connection it was told to watch",
    },
    {
      id: "C3",
      name: "the byte-counter probe read real traffic",
      ok: controlBytes > 0,
      detail:
        controlBytes > 0
          ? `nettop counted ${controlBytes} control bytes, so a silent app is a reading rather than an empty probe`
          : "nettop reported nothing even for the control, which was moving KB a second — the counter probe is not working",
    },
    {
      id: "C4",
      name: "the attributed helpers died with the app",
      ok: ATTACH ? true : helperPids.length > 0 && survivors.length === 0,
      detail: ATTACH
        ? "not applicable in --attach mode; helpers were not attributed by launch window"
        : `${survivors.length} of ${helperPids.length} survived` +
          (appExited === false
            ? "; the app itself had not exited 3s after SIGTERM"
            : ""),
    },
    {
      // The counterpart of the startup harness's refusal to certify a throttled
      // run. An agent shell has no foreground GUI session, so the window never
      // becomes visible and the app sits in WebKit's ~30s fallback having done
      // nothing — a run that would report perfect silence about an app that
      // never opened a project. That is not evidence, and it does not pass here.
      id: "C5",
      name: "the app painted a board during the run",
      ok: ATTACH ? true : rendered,
      detail: ATTACH
        ? "not applicable in --attach mode; the operator is driving a visible window"
        : rendered
          ? "the app's own visible-ui probe reported rows"
          : "no rendered board was reported — the app exercised nothing, so its silence is not evidence. Run this from a terminal with a foreground GUI session",
    },
    {
      /* The control that keeps the amendment honest (ADR 0014). Silence is the
         answer this whole script exists to be able to trust, and in the online
         phase silence would mean the update check never fired — which is not
         the app being quiet, it is the probe watching nothing. So the online
         phase must *see* the sanctioned peer before any absence beside it
         counts for anything. */
      id: "C6",
      name: "the update check was observed in the online phase",
      ok:
        PHASE !== "online" ||
        [...observed.values()].some((row) => row.kind === "sanctioned"),
      detail:
        PHASE !== "online"
          ? `not applicable in the ${PHASE} phase, where any connection at all is a finding`
          : [...observed.values()].some((row) => row.kind === "sanctioned")
            ? "the update check was sampled, so the absence of every other peer is evidence"
            : "no update check was observed — either it never fired or the sampler missed it, and either way this run says nothing about what else was quiet. Drive the Check now step",
    },
    {
      /* A run whose phase is not one of the three cannot be filed against the
         acceptance document, and an unlabelled run has historically been the
         one nobody could place afterwards. */
      id: "C7",
      name: "the run is labelled with one of the three phases",
      ok: PHASES.includes(PHASE),
      detail: PHASES.includes(PHASE)
        ? `phase=${PHASE}`
        : `phase=${PHASE} is not one of ${PHASES.join(", ")} — pass --phase so the record can be filed against docs/acceptance/release-candidate.md`,
    },
    {
      /* The host's absence of peers means something only if the host was
         there to have them (LC-291a 7.2). It is a launchd job, not the app's
         child, so it is found by its labels; a run that never found it
         watched nothing, whatever it reports. */
      id: "C8",
      name: "the terminal host was seen running, found by its launchd label",
      ok: !TERMINALS || hostsSeen.size > 0,
      detail: !TERMINALS
        ? "not applicable without --terminals; the release bundle has no terminal host"
        : hostsSeen.size > 0
          ? `watched ${[...hostsSeen].map(([pid, label]) => `${label} pid ${pid}`).join(", ")}`
          : `no job under ${HOST_LABELS.join(" or ")} ran a host — open a terminal during the run, or this says nothing about the host`,
    },
  ];

  /* ---------- findings ---------- */

  const rows = [...observed.values()];
  const external = rows.filter((row) => row.kind === "external");
  const sanctioned = rows.filter((row) => row.kind === "sanctioned");
  const loopback = rows.filter((row) => row.kind === "loopback");
  const listening = rows.filter((row) => row.kind === "listen");
  const hostRows = rows.filter((row) => row.kind === "host");

  const moved = [...counters.entries()]
    .filter(([, reading]) => reading.bytesIn + reading.bytesOut > 0)
    .map(([pid, reading]) => ({ pid, ...reading }));

  // The two probes disagreeing is itself the finding: counters moved while no
  // peer was ever sampled means the interval missed a connection, and a run
  // that reported "clean" off the back of that would be reporting its own
  // blind spot as evidence.
  const disagreement =
    moved.length > 0 &&
    external.length === 0 &&
    sanctioned.length === 0 &&
    loopback.length === 0 &&
    hostRows.length === 0;

  const failedControls = controls.filter((entry) => !entry.ok);

  /* ---------- report ---------- */

  const record = {
    phase: PHASE,
    mode: ATTACH ? "attach" : "launched",
    binary: ATTACH ? null : BINARY,
    intervalMs: INTERVAL_MS,
    samples,
    rendered,
    stepsConfirmed: confirmed,
    stepsNotConfirmed: STEPS.filter((name) => !confirmed.includes(name)),
    helpers: Object.fromEntries(attributed),
    controls,
    connections: rows,
    sanctionedHosts: ALLOWED_UPDATE_HOSTS,
    sanctionedAddresses: [...sanctionedAddresses],
    counters: moved,
    controlBytes,
    terminals: TERMINALS,
    hosts: Object.fromEntries(hostsSeen),
    // false: the app was still alive when C4 sampled its helpers and any host
    // bootout ran (LC-291a 18.1); null in --attach mode.
    appExitedAfterSigterm: appExited,
    bootedOut,
    selfTest: selfTestRow,
  };
  const file = join(OUT, `network-audit-${PHASE}.json`);
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);

  console.log(`\nRUNTIME-NETWORK-AUDIT phase=${PHASE} mode=${record.mode}`);
  console.log(
    `samples: ${samples.lsof} lsof, ${samples.nettop} nettop, every ${INTERVAL_MS}ms`,
  );
  console.log(
    `monitored: app pid ${appPid} plus ${helperPids.length} WebKit helper(s) — ${
      [...attributed.values()].join(", ") || "none"
    }${
      TERMINALS
        ? `, plus ${hostsSeen.size} terminal host(s) by launchd label — ${
            [...hostsSeen.values()].join(", ") || "none"
          }`
        : ""
    }\n`,
  );

  for (const entry of controls) {
    console.log(`${entry.id}  ${entry.ok ? "ok  " : "FAIL"}  ${entry.name}`);
    console.log(`          ${entry.detail}`);
  }

  console.log(
    `\nconnections: ${external.length} external, ${sanctioned.length} sanctioned update check, ${loopback.length} loopback, ${listening.length} listening${
      TERMINALS ? `, ${hostRows.length} from the terminal host` : ""
    }`,
  );
  for (const row of [
    ...hostRows,
    ...external,
    ...sanctioned,
    ...loopback,
    ...listening,
  ]) {
    console.log(
      `  ${row.kind.padEnd(8)} ${row.process}.${row.pid}  ${row.name} (${row.state})`,
    );
    console.log(`           during: ${row.step}`);
  }
  if (moved.length === 0) {
    console.log(`byte counters: zero on every monitored process`);
  } else {
    for (const row of moved) {
      console.log(
        `  bytes    ${row.process}.${row.pid}  in=${row.bytesIn} out=${row.bytesOut}`,
      );
    }
  }

  if (bootedOut.length > 0) {
    console.log(`booted out the jobs the app loaded: ${bootedOut.join(", ")}`);
  }
  console.log(`\nrecord: ${file}`);

  const findings = [];
  if (failedControls.length > 0) {
    findings.push(
      `${failedControls.length} control(s) failed: ${failedControls
        .map((entry) => entry.id)
        .join(", ")} — no absence claim in this run is trustworthy`,
    );
  }
  for (const row of external) {
    findings.push(`external connection: ${row.name} during ${row.step}`);
  }
  findings.push(...hostFindings(rows, moved, hostsSeen));
  // The sanctioned peer is the one connection ADR 0014 permits, and it is
  // permitted only where it was promised. In a phase that must be silent it is
  // the whole finding: offline means no request at all, and the automatic check
  // turned off means the preference is honoured *before* the first request
  // rather than after one.
  if (SILENT_PHASES.includes(PHASE)) {
    for (const row of sanctioned) {
      findings.push(
        `the update check connected to ${row.name} during ${row.step}, in the ${PHASE} phase, where nothing may connect`,
      );
    }
  }
  if (disagreement) {
    findings.push(
      `byte counters moved while no peer was ever sampled — the ${INTERVAL_MS}ms interval missed a connection; re-run with a smaller --interval`,
    );
  }

  if (SELF_TEST) {
    // Inverted, as `a11y:audit --self-test` is: a self-test run that comes back
    // clean means the probes are not looking at anything.
    if (findings.length === 0) {
      console.log(
        `\nSELF-TEST FAILED: an injected external peer produced no finding — the audit is blind`,
      );
      process.exitCode = 1;
    } else {
      console.log(
        `\nself-test: the injected peer was classified ${selfTestRow?.classified} and reported`,
      );
    }
    return;
  }

  if (findings.length > 0) {
    console.log(
      `\nRUNTIME NETWORK AUDIT FAILED (${findings.length}):\n  ${findings.join("\n  ")}`,
    );
    process.exitCode = 1;
  } else {
    // Named rather than described, and named from what the operator actually
    // confirmed — a run that swept seven steps it was never driven through is
    // the overstatement this whole file exists to avoid.
    const quiet =
      sanctioned.length === 0
        ? "No non-IPC network connection observed."
        : `Exactly the update check ADR 0014 sanctions was observed (${sanctioned.length} connection(s) to ${ALLOWED_UPDATE_HOSTS.join(" or ")}), and no other peer.`;
    console.log(
      confirmed.length > 0
        ? `\n${quiet}${
            TERMINALS ? " The terminal host added no peer." : ""
          } Controls C1-C8 passed, so the silence is` +
            ` evidence rather than an unread probe.\nDriven through: ${confirmed.join("; ")}.` +
            (confirmed.length < STEPS.length
              ? `\nNOT driven, and therefore not covered: ${STEPS.filter((name) => !confirmed.includes(name)).join("; ")}.`
              : "")
        : `\n${quiet} But no step of the gate's list was confirmed driven.` +
            ` This covers launch and idle only, and is not the release pass.`,
    );
  }
}

/* ---------- --self-test-host: the host half's inversion (7.2) ---------- */

/**
 * Load `host` under a label of the run's own, find it by that label as the
 * live run finds the app's, and sample it for a few seconds. `peer`, when
 * given, has a debug host connect there and keep sending (`open-peer`).
 */
async function sampleHostJob(host, peer) {
  const label = `io.longclaw.terminal-host.audit-${process.pid}`;
  const root = mkdtempSync(join(tmpdir(), "lc-audit-host-"));
  const environment = peer
    ? `\t<key>EnvironmentVariables</key>
\t<dict>
\t\t<key>LONGCLAW_TERMINAL_HOST_SABOTAGE</key>
\t\t<string>open-peer</string>
\t\t<key>LONGCLAW_TERMINAL_HOST_SABOTAGE_PEER</key>
\t\t<string>${peer}</string>
\t</dict>
`
    : "";
  const plist = join(root, "job.plist");
  writeFileSync(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>Label</key>
\t<string>${label}</string>
\t<key>ProgramArguments</key>
\t<array>
\t\t<string>${host}</string>
\t\t<string>--dir</string>
\t\t<string>${join(root, "h")}</string>
\t\t<string>--shell</string>
\t\t<string>/bin/sh</string>
\t</array>
${environment}\t<key>RunAtLoad</key>
\t<true/>
\t<key>StandardErrorPath</key>
\t<string>${join(root, "host.log")}</string>
</dict>
</plist>
`,
  );
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  execFileSync("/bin/launchctl", ["bootstrap", launchdDomain(), plist]);
  try {
    const hostsSeen = new Map();
    const observed = new Map();
    const counters = new Map();
    const started = Date.now();
    while (Date.now() - started < 4_000) {
      const hosts = hostPids([label]);
      for (const [pid, name] of hosts) hostsSeen.set(pid, name);
      const pids = new Set(hosts.keys());
      for (const row of lsofSample(pids)) {
        observed.set(`${row.pid}|${row.name}|${row.state}`, {
          ...row,
          kind: "host",
          step: "--self-test-host",
        });
      }
      for (const [pid, reading] of byteCounters(pids))
        counters.set(pid, reading);
      await sleep(250);
    }
    const moved = [...counters.entries()]
      .filter(([, reading]) => reading.bytesIn + reading.bytesOut > 0)
      .map(([pid, reading]) => ({ pid, ...reading }));
    return {
      label,
      hostsSeen,
      findings: hostFindings([...observed.values()], moved, hostsSeen),
    };
  } finally {
    // A refusal means it is not loaded any more, which is what was wanted.
    bootoutJob(label);
    await sleep(300);
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * The host half's inversion: a clean host must come back clean and found, and
 * one that opens a peer must come back red, through `hostFindings`, the same
 * judgement as the live run's. Neither alone proves anything: a judge that
 * reported everything passes the second, and one that saw nothing the first.
 */
async function hostSelfTest() {
  const host = resolve(
    argument(
      "host",
      join(appRoot, "src-tauri/target/debug/longclaw-terminal-host"),
    ),
  );
  if (!existsSync(host)) {
    console.error(
      `network-audit --self-test-host: no host build at ${host}.\n` +
        `  Run npm run build:host first: a debug build, since release builds ignore the sabotage.`,
    );
    process.exit(1);
  }
  const server = createServer((socket) => {
    socket.on("data", () => {});
    socket.on("error", () => {});
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const peer = `127.0.0.1:${server.address().port}`;
  try {
    const clean = await sampleHostJob(host, null);
    const sabotaged = await sampleHostJob(host, peer);
    const wrong = [];
    if (clean.hostsSeen.size === 0)
      wrong.push(
        `the clean host under ${clean.label} was never found by its label`,
      );
    if (clean.findings.length > 0)
      wrong.push(`the clean host was reported: ${clean.findings.join("; ")}`);
    if (sabotaged.hostsSeen.size === 0)
      wrong.push(
        `the sabotaged host under ${sabotaged.label} was never found by its label`,
      );
    if (!sabotaged.findings.some((finding) => finding.includes(peer)))
      wrong.push(
        `the host connected to ${peer} and no finding named it` +
          (sabotaged.findings.length
            ? `: ${sabotaged.findings.join("; ")}`
            : ""),
      );
    console.log(
      `network-audit --self-test-host: ${host}\n` +
        `  clean host: found by label (${[...clean.hostsSeen.keys()].join(", ") || "never"}), ${clean.findings.length} finding(s)\n` +
        `  open-peer host: found by label (${[...sabotaged.hostsSeen.keys()].join(", ") || "never"}), ${sabotaged.findings.length} finding(s)` +
        sabotaged.findings.map((finding) => `\n    ${finding}`).join(""),
    );
    if (wrong.length > 0) {
      console.error(`SELF-TEST FAILED:\n  ${wrong.join("\n  ")}`);
      process.exit(1);
    }
    console.log(
      "self-test: the clean host was found and clean, and the host's peer was reported, as they must be",
    );
  } finally {
    server.close();
  }
}

if (process.argv.includes("--self-test-host")) {
  await hostSelfTest();
  process.exit(0);
}
if (SELF_TEST && TERMINALS) await hostSelfTest();
await main();
