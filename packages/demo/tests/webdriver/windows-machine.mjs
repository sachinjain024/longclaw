// What the installer tests ask of Windows and change on it: the demo app's
// installers, what is installed, the windows on the screen, Windows' record
// of the programs that were started, and one policy.
//
// Everything here that changes the machine is called only after
// `skippedHere` in runner-only.mjs has let it.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { launch, until } from "./driver.mjs";

const demo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const target = join(demo, "target", "debug");
const PROGRAM = "longshell-demo.exe";

export const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** Runs a script in Windows' own PowerShell and gives what it printed. */
function powershell(script) {
  const ran = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$ErrorActionPreference = 'Stop'\n${script}`,
    ],
    {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      // The runner's shell is a newer PowerShell, whose modules the older one
      // finds through this variable and cannot load.
      env: Object.fromEntries(
        Object.entries(process.env).filter(
          ([name]) => !/^PSModulePath$/i.test(name),
        ),
      ),
    },
  );
  assert.equal(ran.status, 0, `PowerShell said: ${ran.stderr}`);
  return ran.stdout.trim();
}

const rows = (text) => (text ? [JSON.parse(text)].flat() : []);

// --- The installers ---

const xml = (text) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/**
 * Makes installers with Tauri's bundler and keeps them in `folder`.
 * `TAURI_CLI` names the script of Tauri's command line.
 */
export class Installers {
  constructor(folder) {
    this.folder = folder;
    /** Where a test-only MSI leaves what it saw when it failed. */
    this.proof = join(folder, "seen-when-it-failed");
    this.cli = process.env.TAURI_CLI;
    assert.ok(this.cli, "TAURI_CLI must name Tauri's command line script");
  }

  #tauri(args, config) {
    const file = join(this.folder, "tauri.json");
    writeFileSync(file, JSON.stringify(config));
    execFileSync(process.execPath, [this.cli, ...args, "--config", file], {
      cwd: demo,
      stdio: ["ignore", "ignore", "inherit"],
    });
  }

  /** Compiles the test build as `version`, where `make` finds it. */
  compile(version) {
    this.#tauri(
      ["build", "--debug", "--no-bundle", "--features", "webdriver"],
      { version },
    );
  }

  /** An installer of what was last compiled. `windows` is bundler settings. */
  make(kind, name, version, windows = {}) {
    const from = join(target, "bundle", kind);
    rmSync(from, { recursive: true, force: true });
    this.#tauri(["bundle", "--debug", "--bundles", kind], {
      version,
      bundle: { active: true, windows },
    });
    const ending = kind === "nsis" ? ".exe" : ".msi";
    const [made] = readdirSync(from).filter((one) => one.endsWith(ending));
    const kept = join(this.folder, `${name}${ending}`);
    copyFileSync(join(from, made), kept);
    return kept;
  }

  /** Settings for an NSIS installer that runs `body` before it does anything. */
  nsisHook(name, body) {
    const file = join(this.folder, `${name}.nsh`);
    writeFileSync(
      file,
      `!macro NSIS_HOOK_PREINSTALL\n${body}\n!macroend\n`.replaceAll(
        "\n",
        "\r\n",
      ),
    );
    return { nsis: { installerHooks: file } };
  }

  /** Settings for an MSI with `body` in it. The empty group pulls it in. */
  msiFragment(name, body) {
    const file = join(this.folder, `${name}.wxs`);
    writeFileSync(
      file,
      `<?xml version="1.0" encoding="utf-8"?>
<Wix xmlns="http://schemas.microsoft.com/wix/2006/wi">
  <Fragment>
    <ComponentGroup Id="TestGroup"/>
${body}
  </Fragment>
</Wix>
`,
    );
    return {
      wix: { fragmentPaths: [file], componentGroupRefs: ["TestGroup"] },
    };
  }

  /** Stops before it changes anything, as when a person cancels it. */
  stopsEarly(kind) {
    if (kind === "nsis")
      return this.nsisHook("stops-early", "  SetErrorLevel 1\n  Quit");
    const script = join(this.folder, "cancel.js");
    writeFileSync(
      script,
      "// Windows Installer reads 2 as a person cancelling.\r\nfunction Stop() { return 2; }\r\n",
    );
    return this.msiFragment(
      "stops-early",
      `    <Binary Id="TestScript" SourceFile="${xml(script)}"/>
    <CustomAction Id="TestStop" BinaryKey="TestScript" JScriptCall="Stop" Execute="immediate" Return="check"/>
    <InstallExecuteSequence>
      <Custom Action="TestStop" Before="InstallInitialize">NOT REMOVE</Custom>
    </InstallExecuteSequence>`,
    );
  }

  /**
   * Fails with some files replaced. The NSIS one waits for the app to end,
   * which is when its program can be opened for writing, and leaves part of
   * a program in its place. The MSI one keeps a copy of the program that is
   * there just before it fails.
   */
  failsLate(kind) {
    if (kind === "nsis")
      return this.nsisHook(
        "fails-late",
        `  StrCpy $R9 0
  \${Do}
    ClearErrors
    FileOpen $R8 "$INSTDIR\\\${MAINBINARYNAME}.exe" a
    \${IfNot} \${Errors}
      FileClose $R8
      \${ExitDo}
    \${EndIf}
    Sleep 200
    IntOp $R9 $R9 + 1
  \${LoopUntil} $R9 > 100
  FileOpen $R8 "$INSTDIR\\\${MAINBINARYNAME}.exe" w
  FileWrite $R8 "MZ, and nothing after it"
  FileClose $R8
  SetErrorLevel 2
  Quit`,
      );
    return this.#msiThatFails(
      "fails-late",
      "INSTALLDIR",
      'Before="InstallFinalize"',
      `copy /y "[INSTALLDIR]${PROGRAM}" "${this.proof}"`,
    );
  }

  /** Fails when the old version is removed and the new one is not there yet. */
  failsBetween() {
    return this.#msiThatFails(
      "fails-between",
      // The app's own folder may be gone by then.
      "TARGETDIR",
      'After="RemoveExistingProducts"',
      `(if not exist "[INSTALLDIR]${PROGRAM}" echo gone>"${this.proof}")`,
    );
  }

  #msiThatFails(name, startsIn, when, leavesProof) {
    return this.msiFragment(
      name,
      `    <CustomAction Id="TestFail" Directory="${startsIn}" Execute="deferred" Impersonate="no" Return="check"
      ExeCommand="${xml(`cmd.exe /d /c ${leavesProof} & exit 1`)}"/>
    <InstallExecuteSequence>
      <Custom Action="TestFail" ${when}>NOT REMOVE</Custom>
    </InstallExecuteSequence>`,
    );
  }
}

// --- What is installed ---

const FOLDER = {
  nsis: join(process.env.LOCALAPPDATA ?? "", "Longshell Demo"),
  msi: join(process.env.ProgramFiles ?? "", "Longshell Demo"),
};

/** The installed program. */
export const program = (kind) => join(FOLDER[kind], PROGRAM);

export const hashOf = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

/** Every file in the app's folder, with a hash of what is in it. */
export function files(kind) {
  if (!existsSync(FOLDER[kind])) return {};
  return Object.fromEntries(
    readdirSync(FOLDER[kind]).map((name) => [
      name,
      hashOf(join(FOLDER[kind], name)),
    ]),
  );
}

/** Runs an installer as a person would run it from the download page. */
export function install(kind, file) {
  const ran =
    kind === "nsis"
      ? spawnSync(file, ["/S"])
      : spawnSync("msiexec.exe", ["/i", file, "/quiet", "/norestart"]);
  assert.equal(ran.status, 0, `${file} installs`);
}

/** The demo app in Windows' list of installed apps. */
const listed = () =>
  rows(
    powershell(`
    $keys = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
    @(Get-ItemProperty $keys -ErrorAction SilentlyContinue |
      Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -eq 'Longshell Demo' } |
      ForEach-Object { @{ version = $_.DisplayVersion; remove = $_.UninstallString; code = $_.PSChildName } }) | ConvertTo-Json -Compress`),
  );

/** The versions of the demo that Windows lists as installed. */
export const listedVersions = () => listed().map((one) => one.version);

/** The folders Tauri's updater wrote an installer to. */
export const installerFolders = () =>
  readdirSync(tmpdir()).filter((name) =>
    /^Longshell Demo-.*-updater-/.test(name),
  );

/** Ends every copy of the demo app, and any installer an update started. */
export function endAll() {
  spawnSync("taskkill.exe", ["/f", "/t", "/im", PROGRAM], { stdio: "ignore" });
  powershell(`
    Get-CimInstance Win32_Process |
      Where-Object { $_.CommandLine -match 'Longshell Demo-.*-updater-' -and $_.ProcessId -ne $PID } |
      ForEach-Object { Stop-Process -Force -Id $_.ProcessId -ErrorAction SilentlyContinue }`);
}

/** Leaves nothing of the demo app on the machine. */
export async function removeAll() {
  endAll();
  for (const one of listed()) {
    if (/msiexec/i.test(one.remove ?? "")) {
      spawnSync("msiexec.exe", ["/x", one.code, "/quiet", "/norestart"]);
    } else {
      const uninstaller = (one.remove ?? "").replaceAll('"', "");
      if (existsSync(uninstaller)) spawnSync(uninstaller, ["/S"]);
    }
  }
  // An NSIS uninstaller carries on after the program that was started ends.
  // One whose app was broken by a test may leave its entry.
  await until("the uninstaller", () => listed().length === 0, {
    within: 15_000,
  }).catch(() => {});
  // Where each installer remembers the folder it used. An MSI installs into
  // the one an earlier NSIS copy left there.
  powershell(`
    foreach ($key in 'HKCU:\\Software\\longshell','HKLM:\\Software\\longshell','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Longshell Demo') {
      if (Test-Path $key) { Remove-Item -Recurse -Force $key }
    }`);
  for (const folder of Object.values(FOLDER))
    rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
  for (const name of installerFolders())
    rmSync(join(tmpdir(), name), { recursive: true, force: true });
  assert.deepEqual(listed(), [], "nothing is installed any more");
}

// --- The windows on the screen ---

/** Every visible window of one program: its title, its kind and its place. */
export const windowsOf = (pid) =>
  rows(
    powershell(`
    Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class Screen { delegate bool Each(IntPtr h, IntPtr l);
public struct Box { public int L, T, R, B; }
[DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Box b);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
public static List<string[]> Of(uint pid) { var found = new List<string[]>(); EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) { var t = new StringBuilder(500); GetWindowText(h, t, 500); var c = new StringBuilder(200); GetClassName(h, c, 200); Box b; GetWindowRect(h, out b); found.Add(new[] { t.ToString(), c.ToString(), b.L + "," + b.T + "," + b.R + "," + b.B }); } return true; }, IntPtr.Zero); return found; } }
'@
    @([Screen]::Of(${pid}) | ForEach-Object { @{ title = $_[0]; kind = $_[1]; at = $_[2] } }) | ConvertTo-Json -Compress`),
  );

// --- Settings of the machine, each put back by what it returns ---

/** Sets a number under a key of the whole machine. */
function setMachineValue(key, name, value) {
  const was = JSON.parse(
    powershell(`
    $there = Test-Path '${key}'
    $old = if ($there) { (Get-Item '${key}').GetValue('${name}') } else { $null }
    if (-not $there) { New-Item -Force '${key}' | Out-Null }
    Set-ItemProperty '${key}' '${name}' ${value} -Type DWord
    @{ there = $there; old = $old } | ConvertTo-Json -Compress`),
  );
  return () => {
    if (was.old === null) powershell(`Remove-ItemProperty '${key}' '${name}'`);
    else
      powershell(`Set-ItemProperty '${key}' '${name}' ${was.old} -Type DWord`);
    if (!was.there) powershell(`Remove-Item -Force '${key}'`);
  };
}

/** Turns off Windows Installer putting files back, as an administrator can. */
export const turnRollbackOff = () =>
  setMachineValue(
    "HKLM:\\Software\\Policies\\Microsoft\\Windows\\Installer",
    "DisableRollback",
    1,
  );

/** Has Windows record each program that starts or ends, and its command. */
export function recordPrograms(folder) {
  const saved = join(folder, "audit-policy.csv");
  execFileSync("auditpol.exe", ["/backup", `/file:${saved}`]);
  // A program was started, and a program ended.
  for (const subcategory of [
    "{0CCE922B-69AE-11D9-BED3-505054503030}",
    "{0CCE922C-69AE-11D9-BED3-505054503030}",
  ])
    execFileSync("auditpol.exe", [
      "/set",
      `/subcategory:${subcategory}`,
      "/success:enable",
    ]);
  const putBack = setMachineValue(
    "HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System\\Audit",
    "ProcessCreationIncludeCmdLine_Enabled",
    1,
  );
  return () => {
    putBack();
    execFileSync("auditpol.exe", ["/restore", `/file:${saved}`]);
  };
}

/** Every program started since `since`, and what it returned if it ended. */
function programsSince(since) {
  const events = rows(
    powershell(`
    $from = [DateTimeOffset]::FromUnixTimeMilliseconds(${since}).LocalDateTime
    $found = Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4688,4689; StartTime = $from } -ErrorAction SilentlyContinue
    @($found | Sort-Object RecordId | ForEach-Object {
      $data = @{}
      foreach ($one in ([xml]$_.ToXml()).Event.EventData.Data) { $data[$one.Name] = $one.'#text' }
      if ($_.Id -eq 4688) { @{ started = $true; pid = [Convert]::ToInt64($data.NewProcessId, 16); name = $data.NewProcessName; line = $data.CommandLine } }
      else { @{ started = $false; pid = [Convert]::ToInt64($data.ProcessId, 16); status = $data.Status } }
    }) | ConvertTo-Json -Compress -Depth 3`),
  );
  const programs = [];
  for (const { started, status, ...one } of events) {
    if (started) programs.push(one);
    else {
      const ended = programs.findLast(
        (each) => each.pid === one.pid && each.returned === undefined,
      );
      if (ended) ended.returned = Number(status);
    }
  }
  return programs;
}

/** Of `programs`, the installers that Tauri's updater started. */
const startedByAnUpdate = (programs) =>
  programs.filter(
    (one) =>
      /Longshell Demo-.*-updater-/.test(one.line ?? "") &&
      /\\(msiexec|[^\\]*installer)\.exe$/i.test(one.name),
  );

/** The installers an update started since `since`, and what each returned. */
export const installersStarted = (since) =>
  startedByAnUpdate(programsSince(since));

/**
 * What the installer an update started returned, once it has ended. An NSIS
 * installer may start itself again; the first is the one that was asked for.
 */
export async function installerReturned(since) {
  let found = [];
  await until(
    "the update's installer to end",
    async () => {
      await pause(2_000);
      found = installersStarted(since);
      return found.length > 0 && found.every((one) => "returned" in one);
    },
    { within: 180_000 },
  ).catch((error) => {
    throw new Error(`${error.message}. Found: ${JSON.stringify(found)}`, {
      cause: error,
    });
  });
  return found[0].returned;
}

/**
 * Fails if an update started an installer since `since`. An empty record
 * would say the same of a record that was not working, so a harmless command
 * is run first and must be in it.
 */
export async function noInstallerStarted(since) {
  // Long enough for an installer to be started late.
  await pause(5_000);
  const mark = `rem looked for an installer at ${Date.now()}`;
  execFileSync("cmd.exe", ["/d", "/c", mark]);
  const programs = await until("Windows to record a harmless command", () => {
    const seen = programsSince(since);
    return seen.some((one) => (one.line ?? "").includes(mark)) && seen;
  });
  assert.deepEqual(startedByAnUpdate(programs), []);
  assert.deepEqual(installerFolders(), [], "and none was written to disk");
}

// --- Whether the app opens ---

/**
 * Opens the installed app as a person would, and gives its version line and
 * its note. Gives nothing if it does not open.
 */
export async function openInstalled(kind, dataFolder) {
  if (!existsSync(program(kind))) return undefined;
  let app;
  try {
    app = await launch({ dataFolder, program: program(kind) });
  } catch (error) {
    // Windows would not run it, or it ended at once. Anything else is a
    // fault of the test and not an answer.
    const why = `${error.message} ${error.cause?.message ?? ""}`;
    if (/could not be started|exited before|^spawn /.test(why))
      return undefined;
    throw error;
  }
  try {
    const version = await until("the version", async () => {
      const text = await app.session.text("#update-version");
      return text !== "" && text;
    });
    const note = await until("the note", async () => {
      const text = await app.session.value("#note");
      return text !== "" && text;
    });
    return { version, note };
  } finally {
    await app.quit();
  }
}

/** An empty folder in `folder` for a stand-in for Windows' own. */
export function emptySystemRoot(folder) {
  const root = join(folder, "empty-root");
  mkdirSync(join(root, "System32"), { recursive: true });
  return root;
}
