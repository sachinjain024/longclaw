// The demo app's updates on Windows, driven as a person would use them.
//
// The app is installed on the machine by its own installer, NSIS or MSI, and
// is updated by a newer one that Tauri's updater downloads from a server on
// this machine and starts. Some installers here are made to stop or to fail,
// and each test reads what is on the machine afterwards.
//
// THESE TESTS CHANGE THE MACHINE. They install and break the demo app, set a
// Windows policy and turn on Windows' record of started programs. They put
// all of it back. They are skipped unless LONGSHELL_DEMO_INSTALLER_TESTS is
// set, and refuse to run anywhere but on GitHub's own Windows machines even
// then (runner-only.mjs).
//
// TAURI_CLI must name Tauri's command line script, which makes the
// installers. Then, from the demo's folder:
//   node --test tests/webdriver/windows-update.test.mjs

import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { DEFAULT_WORDING as WORDS } from "../../../longshell-updater/index.js";
import { attach, binary, gone, launch, until } from "./driver.mjs";
import { skippedHere } from "./runner-only.mjs";
import {
  findUpdate,
  invoke,
  movedFrame,
  newKey,
  pressButton,
  pressRestart,
  reads,
  sameFrame,
  savesAreQuiet,
  say,
  shown,
  signatureOf,
  updateServer,
} from "./updates.mjs";
import {
  emptySystemRoot,
  endAll,
  files,
  hashOf,
  install,
  installerFolders,
  installerReturned,
  Installers,
  installersStarted,
  listedVersions,
  noInstallerStarted,
  openInstalled,
  program,
  recordPrograms,
  removeAll,
  turnRollbackOff,
  windowsOf,
} from "./windows-machine.mjs";

// Throws, before anything is changed, if the tests were asked for on a
// machine they may not change.
const skip = skippedHere();

const OLDER = "0.1.0";
const NEWER = "0.2.0";
const NOTE = "saved before the restart";
const DOWNLOAD_PAGE = "https://example.com/longshell-demo";
const TYPES = { nsis: "NSIS", msi: "MSI" };
const other = { nsis: "msi", msi: "nsis" };

let work;
let key;
/** Every installer, by what it does and then by its type. */
const made = { older: {}, newer: {}, stopsEarly: {}, failsLate: {} };
/** Where a test-only MSI leaves what it saw when it failed. */
let proof;
/** A hash of the newer version's program, as the MSI installs it. */
let newerProgram;
const putBack = [];

before(
  async () => {
    if (skip) return;
    work = mkdtempSync(join(tmpdir(), "longshell-installers-"));
    key = newKey();
    putBack.push(recordPrograms(work));

    const kept = join(work, "test-build.exe");
    copyFileSync(binary, kept);
    putBack.push(() => copyFileSync(kept, binary));

    const installers = new Installers(work);
    proof = installers.proof;
    const kinds = Object.keys(TYPES);
    installers.compile(OLDER);
    for (const kind of kinds)
      made.older[kind] = installers.make(kind, `older-${kind}`, OLDER);
    installers.compile(NEWER);
    for (const kind of kinds) {
      const make = (name, settings) =>
        installers.make(kind, `${name}-${kind}`, NEWER, settings);
      made.newer[kind] = make("newer");
      made.stopsEarly[kind] = make("stops-early", installers.stopsEarly(kind));
      made.failsLate[kind] = make("fails-late", installers.failsLate(kind));
    }
    made.failsBetween = installers.make(
      "msi",
      "fails-between",
      NEWER,
      installers.failsBetween(),
    );

    await removeAll();
    install("msi", made.newer.msi);
    newerProgram = hashOf(program("msi"));
  },
  { timeout: 1_200_000 },
);

after(async () => {
  if (skip) return;
  const failures = [];
  // Each is tried, whatever became of the one before it.
  for (const undo of [removeAll, ...putBack.reverse()])
    try {
      await undo();
    } catch (error) {
      failures.push(error);
    }
  if (work) rmSync(work, { recursive: true, force: true, maxRetries: 10 });
  if (failures.length)
    throw new AggregateError(failures, "the machine was not put back");
});

// --- One run of the app ---

const started = [];

/** The environment of an app that asks `server` for its updates. */
const asks = (server) => ({
  LONGSHELL_DEMO_UPDATE_ADDRESS: server.manifest,
  LONGSHELL_DEMO_UPDATE_KEY: key.publicKey,
});

/** What the server offers when it holds `bytes`, signed with the app's key. */
const offering = (bytes) => ({
  version: NEWER,
  archive: bytes,
  signature: signatureOf(bytes, key),
});

/**
 * Installs the older app on a machine that has none, opens it, saves a note,
 * and finds the update on the server, which holds `bytes`.
 */
async function openOlder(kind, bytes, env = {}) {
  await removeAll();
  rmSync(proof, { force: true });
  install(kind, made.older[kind]);
  assert.deepEqual(listedVersions(), [OLDER]);
  const server = await updateServer(offering(bytes));
  const dataFolder = mkdtempSync(join(work, "data-"));
  const app = await launch({
    dataFolder,
    program: program(kind),
    // The installer starts the updated app with these and with nothing else.
    inArguments: true,
    env: { ...asks(server), ...env },
  });
  const run = {
    kind,
    app,
    server,
    dataFolder,
    session: app.session,
    before: files(kind),
    note: () => readFileSync(join(dataFolder, "note.txt"), "utf8"),
  };
  started.push(run);
  const { session } = run;
  await reads(session, "#update-version", WORDS.version(OLDER));
  // The page has read the saved note, and will not write over what is typed.
  await reads(session, "#status", "No note saved yet.");
  await session.type("#note", NOTE);
  await session.click("#save");
  await reads(session, "#status", "Saved.");
  await find(run);
  return run;
}

/** _Check now_, up to the offer of the first press. */
const find = (run) => findUpdate(run, NEWER);

/** The first press, up to the offer of the second. */
async function download({ session }) {
  await pressButton(session, "#update-action");
  await reads(session, "#update-state", WORDS.ready, 60_000);
  await reads(session, "#update-action", WORDS.restart);
}

async function ready(kind, bytes, env) {
  const run = await openOlder(kind, bytes, env);
  await download(run);
  await savesAreQuiet(run);
  return run;
}

/**
 * The second press, where an installer starts: waits for the app to end and
 * then for its installer, and gives what the installer returned.
 */
async function restart(run) {
  await savesAreQuiet(run);
  const since = Date.now() - 1000;
  await pressRestart(run, {
    within: 60_000,
    alsoSay: {
      "installers started": () => installersStarted(since),
      "installers on disk": () => installerFolders(),
      "its windows": () => windowsOf(run.app.pid),
    },
  });
  return installerReturned(since);
}

/** Runs one test, and ends whatever it left running. */
function installed(name, body) {
  test(name, { skip, timeout: 600_000 }, async (t) => {
    try {
      await body(t);
    } catch (error) {
      const said = started.at(-1)?.app.said().trim();
      if (said) t.diagnostic(`the app printed:\n${said}`);
      throw error;
    } finally {
      for (const run of started.splice(0)) {
        await run.app.quit();
        await run.server.close();
      }
      endAll();
    }
  });
}

/** The app runs with the windows it had, and its next save succeeds. */
async function carriesOn(run, windows) {
  const { app, session, kind } = run;
  assert.equal(app.ended(), false, "the app is still running");
  const now = windowsOf(app.pid);
  assert.ok(
    now.some((one) => one.title === "Longshell Demo"),
    "its window is on the screen",
  );
  assert.deepEqual(now, windows, "and its windows are as they were");
  await reads(session, "#update-version", WORDS.version(OLDER));
  assert.deepEqual(files(kind), run.before, "the app's files are unchanged");
  assert.deepEqual(listedVersions(), [OLDER]);
  const saved = `${NOTE} and after`;
  await session.type("#note", " and after");
  await session.click("#save");
  await until("the note to be on disk", () => run.note() === saved);
  await reads(session, "#status", "Saved.");
}

/** The older app, whole, with everything that was saved before the hold. */
async function olderOpens(run) {
  assert.deepEqual(files(run.kind), run.before, "every file is as it was");
  assert.deepEqual(listedVersions(), [OLDER]);
  assert.deepEqual(await openInstalled(run.kind, run.dataFolder), {
    version: WORDS.version(OLDER),
    note: NOTE,
  });
}

/** Nothing opens. A good installer, run by hand, gives a working app. */
async function onlyAFreshInstallOpens(run) {
  assert.equal(run.note(), NOTE, "what was saved is still on disk");
  assert.equal(
    await openInstalled(run.kind, run.dataFolder),
    undefined,
    "no version opens",
  );
  install(run.kind, made.newer[run.kind]);
  assert.deepEqual(await openInstalled(run.kind, run.dataFolder), {
    version: WORDS.version(NEWER),
    note: NOTE,
  });
  assert.deepEqual(listedVersions(), [NEWER]);
}

// --- Both types ---

for (const [kind, type] of Object.entries(TYPES)) {
  installed(
    `${type}: the app updates itself, shows the download page's address before the restart is pressed, and comes back in its place with its note`,
    async (t) => {
      const run = await openOlder(kind, readFileSync(made.newer[kind]), {
        LONGSHELL_DEMO_SAVES_ONLY_AT_EXIT: "1",
      });
      const { session, app, server } = run;
      assert.equal(await shown(session, "#update-closes"), false);

      await download(run);
      // Read in the pane, with the restart on offer and not pressed yet.
      assert.equal(await shown(session, "#update-closes"), true);
      assert.equal(await session.text("#update-address"), DOWNLOAD_PAGE);
      assert.equal(await session.text("#update-closes-note"), WORDS.closesNote);
      assert.equal(
        await session.attribute("#update-action", "aria-describedby"),
        "update-closes",
      );
      assert.equal(app.ended(), false);
      assert.deepEqual(installerFolders(), []);

      // Where it is now is one of the last things the app writes. This copy
      // was told not to save it as the window moves, and it has not, so only
      // the last writes can.
      const placed = await movedFrame(session, () =>
        session.setFrame({ x: 72, y: 96, width: 540, height: 420 }),
      );
      await savesAreQuiet(run);
      const place = join(run.dataFolder, "window-state.json");
      assert.equal(existsSync(place), false, "the place is not saved yet");
      assert.equal(await restart(run), 0, "the installer succeeded");

      // The installer starts the newer app, with the older one's arguments.
      const newer = await attach(app.origin);
      await reads(newer, "#update-version", WORDS.version(NEWER));
      await until(
        "the note",
        async () => (await newer.value("#note")) === NOTE,
      );
      const back = await until(
        "the window to come back where it was",
        async () => {
          const now = await newer.frame();
          return sameFrame(now, placed) ? now : undefined;
        },
        { within: 10_000 },
      ).catch(async (error) => {
        const now = await newer.frame();
        assert.fail(
          `the window was left ${say(placed)} and came back ${say(now)} (${error.message})`,
        );
      });
      assert.deepEqual(listedVersions(), [NEWER]);
      assert.deepEqual(server.requests, ["/latest.json", "/app.tar.gz"]);
      // What the docs say of the file: it is left where Tauri wrote it.
      assert.equal(installerFolders().length, 1);
      t.diagnostic(
        `${program(kind)} updated itself from ${OLDER} to ${NEWER}; its window came back ${say(back)}`,
      );
      await newer.close().catch(() => {});
      await gone(app.origin);
    },
  );

  installed(
    `${type}: when Windows does not start the installer, the app carries on with its window and saves`,
    async () => {
      // A signed file that begins as a program does and that Windows cannot
      // run. An MSI is run by Windows' own program, so there it is that
      // program the app is made unable to find.
      const run =
        kind === "nsis"
          ? await ready(kind, Buffer.from("MZ, and nothing after it"))
          : await ready(kind, readFileSync(made.newer.msi), {
              LONGSHELL_DEMO_SYSTEM_ROOT: emptySystemRoot(work),
            });
      const { session, app } = run;
      const windows = windowsOf(app.pid);

      await pressButton(session, "#update-action");
      await reads(session, "#update-state", WORDS.installFailed);

      assert.match(app.said(), /the installer did not start/);
      await carriesOn(run, windows);
      // The download is kept, and so is the address.
      assert.equal(await session.text("#update-action"), WORDS.restart);
      assert.equal(await session.text("#update-address"), DOWNLOAD_PAGE);
      await app.quit();
      assert.deepEqual(await openInstalled(kind, run.dataFolder), {
        version: WORDS.version(OLDER),
        note: `${NOTE} and after`,
      });
    },
  );

  installed(
    `${type}: an installer that stops before it changes anything leaves the old version, which opens`,
    async () => {
      const run = await ready(kind, readFileSync(made.stopsEarly[kind]));
      // 1602 is what Windows Installer returns when a person cancels.
      assert.equal(await restart(run), kind === "nsis" ? 1 : 1602);
      await olderOpens(run);
    },
  );

  installed(
    `${type}: when the app says no the second time, no installer is started and saves succeed, and the next press starts it`,
    async () => {
      const run = await ready(kind, readFileSync(made.newer[kind]), {
        LONGSHELL_DEMO_SAYS_NO_AT: "2",
      });
      const { session, app } = run;
      const windows = windowsOf(app.pid);
      const since = Date.now() - 1000;

      await pressButton(session, "#update-action");
      // The app's own reason, in the pane.
      await reads(session, "#update-state", "The demo is still busy.");
      // Asked exactly twice by this one press, so the no was the second.
      assert.deepEqual(app.said().match(/(?<=safe to restart: )\d+/g), [
        "1",
        "2",
      ]);
      await noInstallerStarted(since);
      await carriesOn(run, windows);

      // Asked twice more, and answered yes. This also shows that the search
      // above finds an installer when there is one.
      assert.equal(await restart(run), 0);
      assert.deepEqual(listedVersions(), [NEWER]);
    },
  );

  installed(
    `${type}: an update whose signature does not match is thrown away, nothing is started, and the app carries on`,
    async () => {
      const run = await openOlder(kind, readFileSync(made.newer[kind]));
      const { session, app, server } = run;
      const windows = windowsOf(app.pid);
      const since = Date.now() - 1000;
      // The right installer, signed with a key that is not the app's.
      const good = server.offer.signature;
      server.offer.signature = signatureOf(server.offer.archive, newKey());
      await find(run);

      await pressButton(session, "#update-action");
      await reads(session, "#update-state", WORDS.verifyFailed, 60_000);

      assert.deepEqual(server.requests.slice(-1), ["/app.tar.gz"]);
      // The press on offer is still the first one, and an install asked for
      // directly has nothing to use.
      assert.equal(await session.text("#update-action"), WORDS.download);
      const install = await invoke(
        session,
        "install",
        "plugin:longshell-updater|install",
      );
      assert.equal(install.error?.context.reason, "corruptDownload");
      await noInstallerStarted(since);
      await carriesOn(run, windows);

      // The same file with the app's own signature is installed, which also
      // shows that the search above finds an installer when there is one.
      server.offer.signature = good;
      await find(run);
      await download(run);
      assert.equal(await restart(run), 0);
      assert.deepEqual(listedVersions(), [NEWER]);
    },
  );

  installed(
    `${type}: an ${TYPES[other[kind]]} installer is refused, nothing is installed, and the app carries on`,
    async () => {
      const run = await openOlder(kind, readFileSync(made.newer[other[kind]]));
      const { session, app, server } = run;
      const windows = windowsOf(app.pid);
      const since = Date.now() - 1000;

      await pressButton(session, "#update-action");
      await reads(session, "#update-state", WORDS.installFailed, 60_000);

      // It was downloaded and verified, and then discarded: the press on
      // offer is still the first one.
      assert.deepEqual(server.requests, ["/latest.json", "/app.tar.gz"]);
      assert.match(app.said(), /so it was discarded/);
      assert.equal(await session.text("#update-action"), WORDS.download);
      assert.equal(await shown(session, "#update-closes"), false);
      await noInstallerStarted(since);
      await carriesOn(run, windows);

      // The same app takes an installer of its own type, which also shows
      // that the search above finds one when there is one.
      Object.assign(server.offer, offering(readFileSync(made.newer[kind])));
      await find(run);
      await download(run);
      assert.equal(await restart(run), 0);
      assert.deepEqual(listedVersions(), [NEWER]);
    },
  );
}

installed(
  "an installer is not written to a folder outside the person's own, and the app carries on",
  async () => {
    // As it is where somebody pointed the temporary files at a shared folder.
    const shared = join(process.env.PUBLIC, `longshell-shared-${process.pid}`);
    mkdirSync(shared);
    try {
      const run = await ready("nsis", readFileSync(made.newer.nsis), {
        TEMP: shared,
        TMP: shared,
      });
      const { session, app } = run;
      const windows = windowsOf(app.pid);
      const since = Date.now() - 1000;

      await pressButton(session, "#update-action");
      await reads(session, "#update-state", WORDS.installFailed);

      assert.match(app.said(), /is not inside the person's own folder/);
      const written = readdirSync(shared).filter((name) =>
        name.includes("-updater-"),
      );
      assert.deepEqual(written, []);
      await noInstallerStarted(since);
      await carriesOn(run, windows);
      await app.quit();
    } finally {
      rmSync(shared, { recursive: true, force: true, maxRetries: 10 });
    }
  },
);

// --- What differs between the two ---

installed(
  "NSIS: an installer that fails with some files replaced leaves no version that opens, and a fresh install brings the note back",
  async () => {
    const run = await ready("nsis", readFileSync(made.failsLate.nsis));
    assert.equal(await restart(run), 2);
    // The file it had changed is still there.
    assert.equal(
      readFileSync(program("nsis"), "utf8"),
      "MZ, and nothing after it",
    );
    await onlyAFreshInstallOpens(run);
  },
);

installed(
  "MSI: an installer that fails with some files replaced puts the old ones back, and the old version opens",
  async () => {
    const run = await ready("msi", readFileSync(made.failsLate.msi));
    assert.equal(await restart(run), 1603);
    assert.equal(
      hashOf(proof),
      newerProgram,
      "the newer version's program was in place when it failed",
    );
    await olderOpens(run);
  },
);

installed(
  "MSI, where an administrator turned rollback off: an installer that fails between the two versions leaves none, and a fresh install brings the note back",
  async () => {
    const run = await ready("msi", readFileSync(made.failsBetween));
    const turnRollbackOn = turnRollbackOff();
    try {
      assert.equal(await restart(run), 1603);
      assert.match(
        readFileSync(proof, "utf8"),
        /^gone/,
        "the older version's program was gone when it failed",
      );
      assert.equal(existsSync(program("msi")), false, "and it is still gone");
      await onlyAFreshInstallOpens(run);
    } finally {
      turnRollbackOn();
    }
  },
);

installed(
  "a copy of the installed program in another folder is unavailable, and asks the server nothing",
  async () => {
    const { server, dataFolder } = await openOlder(
      "nsis",
      readFileSync(made.newer.nsis),
    );
    const before = server.requests.length;
    const copy = join(mkdtempSync(join(work, "copied-")), "longshell-demo.exe");
    copyFileSync(program("nsis"), copy);
    const app = await launch({
      dataFolder,
      program: copy,
      env: asks(server),
    });
    try {
      await reads(app.session, "#update-state", WORDS.unavailable);
      assert.equal(await shown(app.session, "#update-check"), false);
      assert.equal(server.requests.length, before);
    } finally {
      await app.quit();
    }
  },
);
