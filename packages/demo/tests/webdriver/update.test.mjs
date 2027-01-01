// The demo app's updates, driven as a person would use them.
//
// On macOS, Windows and Linux: a development build says its updates are
// unavailable, asks the update server nothing, and answers `unsupported` to a
// download or an install asked for directly.
//
// On macOS and Linux: the app updates itself from an older build to a newer
// one, and an update whose signature does not match is thrown away and leaves
// the app as it was. Both builds are put in a temporary folder, as `.app`
// bundles on macOS and as AppImage files on Linux. The update server is this
// file's own and listens on this machine only, and the key is made here for
// the run. Nothing is installed anywhere else, and nothing asks for an
// administrator.
//
// On Windows the app is updated by an installer, which replaces the copy that
// is installed on the machine. Those tests are in windows-update.test.mjs and
// run on a machine made for the run only.
//
// On Linux as well: an AppImage whose folder cannot be written to is not
// replaced, the app keeps running with its window, and it still launches
// afterwards.
//
// Build the test build first: cargo build --features webdriver
// Then, from the demo's folder: node --test tests/webdriver/update.test.mjs
//
// On Linux the AppImage files are made here, from the test build: a folder
// with the program in it, packed by `mksquashfs` behind AppImage's own
// runtime. The runtime is not in this repository. Say where a copy of it is
// in LONGSHELL_DEMO_APPIMAGE_RUNTIME (the README says where to get one).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { DEFAULT_WORDING as WORDS } from "../../../longshell-updater/index.js";
import { attach, binary, gone, launch, until } from "./driver.mjs";
import {
  findUpdate,
  invoke,
  movedFrame,
  newKey,
  NOTES,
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

const demo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const onMac = process.platform === "darwin";
const onLinux = process.platform === "linux";
/** Where an installed app replaces itself. */
const updatesItself = onMac || onLinux;
const NOT_HERE =
  "an installer replaces the app on Windows: see windows-update.test.mjs";

const OLDER = "0.1.0";
const NEWER = "0.2.0";
const BUNDLE = "Longshell Demo.app";
const APPIMAGE = "Longshell Demo.AppImage";
/** What the app is, in the folder it is installed in. */
const INSTALLED = onLinux ? APPIMAGE : BUNDLE;

const folders = [];
const running = new Set();

// The temporary folder by its real path. On macOS it is reached through a
// link, and the updater refuses to work out of a path that has one in it.
const temporary = realpathSync(tmpdir());

function newFolder(name) {
  const folder = mkdtempSync(join(temporary, `longshell-demo-${name}-`));
  folders.push(folder);
  return folder;
}

async function open(options) {
  const app = await launch(options);
  running.add(app);
  await until("the page to say which version is running", async () => {
    return (await app.session.text("#update-version")) !== "";
  });
  return app;
}

async function quit(app) {
  running.delete(app);
  await app.quit();
}

after(async () => {
  for (const app of running) await app.quit();
  for (const folder of folders)
    rmSync(folder, { recursive: true, force: true });
});

// --- A development build, on every system ---

test("a development build says its updates are unavailable, asks the server nothing, and refuses a download and an install", async () => {
  const server = await updateServer({
    version: "99.0.0",
    signature: "bm9uZQ==",
  });
  const key = newKey();
  const app = await open({
    dataFolder: newFolder("data"),
    env: {
      LONGSHELL_DEMO_UPDATE_ADDRESS: server.manifest,
      LONGSHELL_DEMO_UPDATE_KEY: key.publicKey,
    },
  });
  const { session } = app;
  try {
    await reads(session, "#update-state", WORDS.unavailable);
    assert.equal(await shown(session, "#update-check"), false);
    assert.equal(await shown(session, "#update-release"), false);

    const status = await invoke(
      session,
      "status",
      "plugin:longshell-updater|status",
    );
    assert.equal(status.answer.state, "unavailable");

    // A check asked for directly, as no button on this page can.
    const checked = await invoke(
      session,
      "checked",
      "plugin:longshell-updater|check",
      "{ force: true }",
    );
    assert.equal((checked.answer ?? status.answer).state, "unavailable");

    const download = await invoke(
      session,
      "download",
      "plugin:longshell-updater|download",
      "{ onProgress: new window.__TAURI__.core.Channel() }",
    );
    assert.equal(download.error?.code, "unsupported", JSON.stringify(download));
    assert.equal(download.error.context.reason, "install");

    const install = await invoke(
      session,
      "install",
      "plugin:longshell-updater|install",
    );
    assert.equal(install.error?.code, "unsupported", JSON.stringify(install));
    assert.equal(install.error.context.reason, "install");

    assert.deepEqual(server.requests, [], "the server was asked nothing");
    // The app is still running, and still the version it was.
    assert.equal(await session.text("#update-version"), WORDS.version(OLDER));
  } finally {
    await quit(app);
    await server.close();
  }
});

// --- An installed app, on macOS and Linux ---

/** A `.app` in `folder` that holds the build at `program`. */
function bundleOf(folder, program, version) {
  const bundle = join(folder, BUNDLE);
  mkdirSync(join(bundle, "Contents", "MacOS"), { recursive: true });
  writeFileSync(
    join(bundle, "Contents", "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>longshell-demo</string>
  <key>CFBundleIdentifier</key><string>dev.longshell.demo.test</string>
  <key>CFBundleName</key><string>Longshell Demo</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
</dict>
</plist>
`,
  );
  const inside = join(bundle, "Contents", "MacOS", "longshell-demo");
  copyFileSync(program, inside);
  return { bundle, program: inside };
}

/**
 * The newer build: the same source, built as version `NEWER`. Cargo writes
 * it where the test build is, so the test build is kept and put back.
 */
function buildNewer(into) {
  const kept = join(into, "kept");
  copyFileSync(binary, kept);
  try {
    execFileSync(
      process.env.CARGO ?? "cargo",
      ["build", "--locked", "--features", "webdriver"],
      {
        cwd: demo,
        env: {
          ...process.env,
          TAURI_CONFIG: JSON.stringify({ version: NEWER }),
        },
        stdio: ["ignore", "ignore", "inherit"],
      },
    );
    const newer = join(into, "newer");
    copyFileSync(binary, newer);
    return newer;
  } finally {
    copyFileSync(kept, binary);
  }
}

/**
 * An AppImage in `folder` that holds the build at `program`: AppImage's own
 * runtime, and behind it a packed folder with the program and the script the
 * runtime starts. It is a real AppImage, and one that only runs where the
 * program's libraries are installed, which is where it was built.
 */
function appImageOf(folder, program) {
  const runtime = process.env.LONGSHELL_DEMO_APPIMAGE_RUNTIME;
  assert.ok(
    runtime,
    "LONGSHELL_DEMO_APPIMAGE_RUNTIME must name a copy of AppImage's runtime",
  );
  const contents = join(folder, "AppDir");
  mkdirSync(join(contents, "usr", "bin"), { recursive: true });
  copyFileSync(program, join(contents, "usr", "bin", "longshell-demo"));
  writeFileSync(
    join(contents, "AppRun"),
    '#!/bin/sh\nexec "$APPDIR/usr/bin/longshell-demo" "$@"\n',
    { mode: 0o755 },
  );
  writeFileSync(
    join(contents, "longshell-demo.desktop"),
    "[Desktop Entry]\nType=Application\nName=Longshell Demo\nExec=longshell-demo\nCategories=Utility;\n",
  );
  const packed = join(folder, "contents.squashfs");
  execFileSync(
    "mksquashfs",
    [contents, packed, "-root-owned", "-noappend", "-no-progress"],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  const file = join(folder, APPIMAGE);
  writeFileSync(
    file,
    Buffer.concat([readFileSync(runtime), readFileSync(packed)]),
    { mode: 0o755 },
  );
  rmSync(contents, { recursive: true });
  rmSync(packed);
  return file;
}

/** The older build as it is installed, made once: an AppImage, on Linux. */
let older;
/** What the update server holds: the newer build, as an update of it. */
let archive;
let key;

before(
  () => {
    if (!updatesItself) return;
    const built = newFolder("built");
    if (onLinux) {
      // `buildNewer` keeps two files in `built`, so the AppImage files are
      // made in folders of their own.
      const made = {
        older: join(built, "as-older"),
        newer: join(built, "as-newer"),
      };
      mkdirSync(made.older);
      mkdirSync(made.newer);
      older = appImageOf(made.older, binary);
      // An update of an AppImage is the newer AppImage, whole.
      archive = readFileSync(appImageOf(made.newer, buildNewer(built)));
    } else {
      const newer = bundleOf(
        join(built, "bundle"),
        buildNewer(built),
        NEWER,
      ).bundle;
      // The archive an update server holds: the bundle, and nothing beside it.
      execFileSync("tar", ["-czf", join(built, "app.tar.gz"), BUNDLE], {
        cwd: dirname(newer),
        env: { ...process.env, COPYFILE_DISABLE: "1" },
      });
      archive = readFileSync(join(built, "app.tar.gz"));
    }
    key = newKey();
  },
  { timeout: 900_000 },
);

/**
 * A folder with the older build installed in it, and nothing else. Gives the
 * folder and the program to start.
 */
function install() {
  const folder = newFolder("installed");
  if (onLinux) {
    const program = join(folder, APPIMAGE);
    copyFileSync(older, program);
    return { folder, program };
  }
  return { folder, ...bundleOf(folder, binary, OLDER) };
}

/** Ends whatever is still running out of `folder`, which only a test put there. */
function endAppsIn(folder) {
  let found = "";
  try {
    found = execFileSync("pgrep", ["-f", folder], { encoding: "utf8" });
  } catch {
    // pgrep exits with 1 when it finds nothing.
  }
  const pids = new Set(found.split("\n").filter(Boolean).map(Number));
  // A program inside an AppImage is started from where the AppImage's
  // contents are, which is not this folder. It is told which file it came
  // out of, and that is in the folder.
  if (onLinux) {
    for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name)))
      try {
        const told = readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
        if (told.some((one) => one.startsWith(`APPIMAGE=${folder}/`)))
          pids.add(Number(pid));
      } catch {
        // Another person's program, or one that ended in the meantime.
      }
  }
  for (const pid of pids) {
    try {
      process.kill(pid);
    } catch {
      // It ended in the meantime.
    }
  }
}

test(
  "an update whose signature does not match is thrown away, and the app is left as it was",
  { skip: !updatesItself && NOT_HERE },
  async () => {
    // Signed with a key that is not the app's.
    const server = await updateServer({
      version: NEWER,
      archive,
      signature: signatureOf(archive, newKey()),
    });
    const { folder, program } = install();
    const options = {
      dataFolder: newFolder("data"),
      program,
      env: {
        LONGSHELL_DEMO_UPDATE_ADDRESS: server.manifest,
        LONGSHELL_DEMO_UPDATE_KEY: key.publicKey,
      },
    };
    let app = await open(options);
    try {
      const { session } = app;
      assert.equal(await session.text("#update-version"), WORDS.version(OLDER));
      assert.deepEqual(server.requests, [], "nothing is asked before a press");

      await findUpdate({ session, server }, NEWER);
      assert.equal(await session.text("#update-notes"), NOTES);
      assert.deepEqual(server.requests, ["/latest.json"]);

      await pressButton(session, "#update-action");
      await reads(session, "#update-state", WORDS.verifyFailed, 120_000);
      assert.deepEqual(server.requests, ["/latest.json", "/app.tar.gz"]);
      // Nothing was downloaded as far as the app goes: the press is still
      // the first one, and an install asked for directly has nothing to use.
      assert.equal(await session.text("#update-action"), WORDS.download);

      // The folder holds the app and nothing an install left.
      assert.deepEqual(readdirSync(folder), [INSTALLED]);

      // And the app that is there still launches, as the version it was.
      await quit(app);
      app = await open(options);
      assert.equal(
        await app.session.text("#update-version"),
        WORDS.version(OLDER),
      );
    } finally {
      await quit(app);
      await server.close();
    }
  },
);

test(
  "the app updates itself to a newer build, and comes back with its note",
  { skip: !updatesItself && NOT_HERE },
  async (t) => {
    const server = await updateServer({
      version: NEWER,
      archive,
      signature: signatureOf(archive, key),
    });
    const { folder, program } = install();
    const dataFolder = newFolder("data");
    const app = await open({
      dataFolder,
      program,
      env: {
        LONGSHELL_DEMO_SAVES_ONLY_AT_EXIT: "1",
        LONGSHELL_DEMO_UPDATE_ADDRESS: server.manifest,
        LONGSHELL_DEMO_UPDATE_KEY: key.publicKey,
      },
    });
    try {
      const { session } = app;
      assert.equal(await session.text("#update-version"), WORDS.version(OLDER));

      // Something to find again afterwards.
      // The page has read the saved note, and will not write over this one.
      await reads(session, "#status", "No note saved yet.");
      await session.type("#note", "kept across the update");
      await session.click("#save");
      await reads(session, "#status", "Saved.");

      await findUpdate({ session, server }, NEWER);

      // The first press downloads and verifies, and installs nothing.
      await pressButton(session, "#update-action");
      await reads(session, "#update-state", WORDS.ready, 120_000);
      assert.equal(await session.text("#update-action"), WORDS.restart);
      assert.equal(await session.text("#update-version"), WORDS.version(OLDER));

      // Where the window is now is one of the last things the app writes as
      // it ends. This copy was told not to save it as the window moves, and
      // it has not, so only the last writes can.
      const placed = await movedFrame(session, () =>
        session.setFrame({ x: 72, y: 96, width: 540, height: 420 }),
      );

      await savesAreQuiet({ dataFolder });
      const place = join(dataFolder, "window-state.json");
      assert.equal(existsSync(place), false, "the place is not saved yet");

      // The second installs and restarts: this app ends, and the newer one
      // starts from the same place.
      await pressRestart({ session, app }, { within: 120_000 });
      running.delete(app);

      const newer = await attach(app.origin);
      await reads(newer, "#update-version", WORDS.version(NEWER));
      assert.equal(await newer.value("#note"), "kept across the update");
      // The window is where it was left when the restart was pressed.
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
      // The folder holds the app and nothing the install left.
      assert.deepEqual(readdirSync(folder), [INSTALLED]);
      // On Linux the app is one file, and it is the newer one, whole.
      if (onLinux)
        assert.ok(readFileSync(program).equals(archive), "the newer AppImage");
      // The newer app asks nothing by itself: nobody pressed.
      assert.deepEqual(server.requests, ["/latest.json", "/app.tar.gz"]);
      t.diagnostic(
        `on ${process.platform}, ${program} updated itself from ${OLDER} to ${NEWER} ` +
          `with ${archive.length} bytes from ${server.manifest}, and its window, ` +
          `left ${say(placed)}, came back ${say(back)}`,
      );

      // It ends when its window is closed, as a person would end it.
      await newer.close().catch(() => {});
      await gone(app.origin);
    } finally {
      endAppsIn(folder);
      await server.close();
    }
  },
);

// --- An AppImage that cannot be replaced, on Linux ---
//
// macOS is left out on purpose: there a folder that cannot be written to
// makes the app ask for an administrator, and no test may.

test(
  "an AppImage in a folder that cannot be written to is not replaced: the app keeps running with its window, saves, and still launches",
  { skip: !onLinux && "only an AppImage is refused this way" },
  async (t) => {
    const server = await updateServer({
      version: NEWER,
      archive,
      signature: signatureOf(archive, key),
    });
    const { folder, program } = install();
    const asItWas = readFileSync(program);
    const dataFolder = newFolder("data");
    const options = {
      dataFolder,
      program,
      env: {
        LONGSHELL_DEMO_UPDATE_ADDRESS: server.manifest,
        LONGSHELL_DEMO_UPDATE_KEY: key.publicKey,
      },
    };
    let app = await open(options);
    try {
      const { session } = app;
      await findUpdate({ session, server }, NEWER);
      await pressButton(session, "#update-action");
      await reads(session, "#update-state", WORDS.ready, 120_000);

      // The folder stops being this person's to write to.
      chmodSync(folder, 0o555);
      await savesAreQuiet({ dataFolder });
      await pressButton(session, "#update-action");
      await reads(session, "#update-state", WORDS.installFailed, 120_000);

      // The older version is still running, and its window is still there.
      assert.equal(app.ended(), false);
      assert.equal((await session.windows()).length, 1);
      const frame = await session.frame();
      assert.ok(frame.width > 0 && frame.height > 0, say(frame));
      assert.equal(
        await session.run("return document.visibilityState"),
        "visible",
      );
      assert.equal(await session.text("#update-version"), WORDS.version(OLDER));
      // The download is still verified, so the press can be made again.
      assert.equal(await session.text("#update-action"), WORDS.restart);

      // The next save succeeds.
      await session.type("#note", "saved after the install failed");
      await session.click("#save");
      await until("the note to be on disk", () => {
        const note = readFileSync(join(dataFolder, "note.txt"), "utf8");
        return note === "saved after the install failed";
      });
      await reads(session, "#status", "Saved.");

      // The AppImage is the file it was, and nothing is beside it.
      assert.ok(readFileSync(program).equals(asItWas), "the older AppImage");
      assert.deepEqual(readdirSync(folder), [INSTALLED]);
      assert.deepEqual(server.requests, ["/latest.json", "/app.tar.gz"]);

      // And it still launches, as the version it was.
      await quit(app);
      app = await open(options);
      assert.equal(
        await app.session.text("#update-version"),
        WORDS.version(OLDER),
      );
      assert.equal(
        await app.session.value("#note"),
        "saved after the install failed",
      );
      t.diagnostic(
        `on ${process.platform}, ${program} (${asItWas.length} bytes) could not be replaced ` +
          `in a folder with no write permission: the app kept running with a window ` +
          `${say(frame)}, saved a note, and launched again as ${OLDER}`,
      );
    } finally {
      chmodSync(folder, 0o755);
      await quit(app);
      endAppsIn(folder);
      await server.close();
    }
  },
);
