// @vitest-environment jsdom
/**
 * The update pane, drawn into a page with the words it has by default.
 *
 * These need a page and React, so they run under Vitest and not `node
 * --test`. They check what a person or a screen reader meets.
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { DEFAULT_WORDING } from "../../index.js";
import { UNREAD_UPDATE_STATUS, UpdatePane } from "../../react.js";

afterEach(cleanup);

const UP_TO_DATE = {
  state: "upToDate",
  currentVersion: "1.2.0",
  available: null,
  downloaded: false,
  automatic: true,
  lastSuccessAt: null,
};

const AVAILABLE = {
  ...UP_TO_DATE,
  state: "available",
  available: {
    version: "1.3.0",
    date: "2026-09-19",
    notes: "A fix.\n\nAnother.",
  },
};

function memoryStore({ automatic = true, lastSuccess } = {}) {
  const held = { automatic, lastSuccess };
  return {
    held,
    readAutomatic: () => held.automatic,
    writeAutomatic: (on) => (held.automatic = on),
    readLastSuccess: () => held.lastSuccess,
    writeLastSuccess: (at) => (held.lastSuccess = at),
  };
}

function fakeUpdater(answers = {}) {
  return {
    checkNow: vi.fn(answers.checkNow ?? (async () => UP_TO_DATE)),
    download: vi.fn(answers.download ?? (async () => AVAILABLE)),
    install: vi.fn(answers.install ?? (async () => {})),
    openDownloadPage: vi.fn(answers.openDownloadPage ?? (async () => {})),
    openReleaseNotes: vi.fn(answers.openReleaseNotes ?? (async () => {})),
  };
}

/** A pane that keeps the status, as an app would. */
function Held({ first, ...props }) {
  const [status, setStatus] = useState(first);
  return createElement(UpdatePane, { ...props, status, onStatus: setStatus });
}

function draw(first, props = {}) {
  const updater = props.updater ?? fakeUpdater();
  const store = props.store ?? memoryStore();
  render(createElement(Held, { first, ...props, updater, store }));
  return { updater, store };
}

it("a copy that cannot update itself says so, and offers nothing it cannot do", () => {
  draw(UNREAD_UPDATE_STATUS);

  expect(screen.getByText(DEFAULT_WORDING.unavailable)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("the person's choice is shown only when the app turned automatic checks on", () => {
  draw({ ...UP_TO_DATE, automatic: false });
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("button", { name: "Check now" })).toBeTruthy();
  cleanup();

  draw(UP_TO_DATE);
  expect(
    screen.getByRole("checkbox", { name: "Check for updates automatically" })
      .checked,
  ).toBe(true);
});

it("turning the choice off stores it and tells the schedule", () => {
  const onScheduleChange = vi.fn();
  const { store } = draw(UP_TO_DATE, { onScheduleChange });

  fireEvent.click(screen.getByRole("checkbox"));

  expect(store.held.automatic).toBe(false);
  expect(onScheduleChange).toHaveBeenCalledTimes(1);
});

it("Check now stores a success, and a failure stores nothing and says so", async () => {
  const onScheduleChange = vi.fn();
  const updater = fakeUpdater({
    checkNow: async () => ({ ...UP_TO_DATE, lastSuccessAt: 5_000 }),
  });
  const { store } = draw(UP_TO_DATE, { updater, onScheduleChange });
  expect(screen.getByText("Not checked yet")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Check now" }));
  await screen.findByText(DEFAULT_WORDING.upToDate);
  expect(store.held.lastSuccess).toBe(5_000);
  expect(onScheduleChange).toHaveBeenCalledTimes(1);

  updater.checkNow.mockRejectedValueOnce({
    code: "io",
    message: "no",
    context: { reason: "offline" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Check now" }));
  await screen.findByText(DEFAULT_WORDING.checkFailed);
  expect(store.held.lastSuccess).toBe(5_000);
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Open the download page" }),
  ).toBeTruthy();
});

it("a version on offer is named, its notes are a region that takes focus, and one press downloads", async () => {
  const updater = fakeUpdater({
    download: async (onProgress) => {
      onProgress({ event: "progress", data: { received: 1024, total: 2048 } });
      return { ...AVAILABLE, downloaded: true };
    },
  });
  draw(AVAILABLE, { updater });

  expect(
    screen.getByRole("heading", { name: "1.3.0 is available" }),
  ).toBeTruthy();
  expect(screen.getByText("Released 2026-09-19")).toBeTruthy();
  const notes = screen.getByRole("region", { name: "Release notes for 1.3.0" });
  expect(notes.tabIndex).toBe(0);
  expect(notes.textContent).toBe("A fix.\n\nAnother.");
  expect(notes.classList.contains("ls-updater-notes")).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  await screen.findByText(DEFAULT_WORDING.ready);
  expect(
    screen.getByRole("button", { name: "Restart to update" }),
  ).toBeTruthy();
  expect(updater.install).not.toHaveBeenCalled();
});

it("a copy that can only check says it cannot update itself when a download is refused", async () => {
  const updater = fakeUpdater({
    download: async () => {
      throw {
        code: "unsupported",
        message: "This copy of Notes cannot update itself.",
        context: { operation: "download", reason: "install" },
      };
    },
  });
  draw(AVAILABLE, { updater });

  fireEvent.click(screen.getByRole("button", { name: "Update" }));

  await screen.findByText(DEFAULT_WORDING.unavailable);
  expect(
    screen.getByRole("button", { name: "Open the download page" }),
  ).toBeTruthy();
});

it("the restart is held while a save is running, and says why", () => {
  const updater = fakeUpdater();
  draw({ ...AVAILABLE, downloaded: true }, { updater, savesRunning: 1 });

  const restart = screen.getByRole("button", { name: "Restart to update" });
  expect(restart.getAttribute("aria-disabled")).toBe("true");
  expect(restart.disabled).toBe(false);
  expect(screen.getByText(DEFAULT_WORDING.restartBlocked)).toBeTruthy();
});

it("a page that would not open is said beside the press, in the app's own words", async () => {
  const updater = fakeUpdater({
    openReleaseNotes: async () => {
      throw {
        code: "io",
        message: "The browser would not open.",
        recoverable: true,
      };
    },
  });
  draw(AVAILABLE, { updater });

  fireEvent.click(
    screen.getByRole("button", { name: "Full release notes for 1.3.0" }),
  );

  await screen.findByText("The browser would not open.");
});

it("an app's own classes, words and notes replace the pane's", () => {
  draw(AVAILABLE, {
    wording: { ...DEFAULT_WORDING, download: "Get it" },
    classes: { primary: "mine" },
    renderNotes: ({ notes, className, label }) =>
      createElement(
        "article",
        { className, "aria-label": label, tabIndex: 0 },
        notes.toUpperCase(),
      ),
  });

  const press = screen.getByRole("button", { name: "Get it" });
  expect(press.className).toBe("mine ls-updater-action");
  expect(screen.getByRole("article").textContent).toBe("A FIX.\n\nANOTHER.");
});

const READY = { ...AVAILABLE, downloaded: true };
const PAGE = "https://example.com/download";

it("where the app closes to update, the pane shows the download page's address before the restart is pressed", () => {
  const { updater } = draw({ ...READY, downloadPage: PAGE });

  expect(screen.getByText(PAGE)).toBeTruthy();
  const note = screen.getByText(DEFAULT_WORDING.closesNote, { exact: false });
  expect(note.textContent).toBe(`${DEFAULT_WORDING.closesNote} ${PAGE}`);
  const press = screen.getByRole("button", { name: "Restart to update" });
  // A screen reader hears it with the button.
  expect(press.getAttribute("aria-describedby")).toBe(note.id);
  expect(updater.install).not.toHaveBeenCalled();
});

it("the address is not shown before there is a restart to press, or where the app stays open", () => {
  draw({ ...AVAILABLE, downloadPage: PAGE });
  expect(screen.queryByText(PAGE)).toBeNull();
  cleanup();

  draw(READY);
  expect(
    screen.queryByText(DEFAULT_WORDING.closesNote, { exact: false }),
  ).toBeNull();
  expect(
    screen
      .getByRole("button", { name: "Restart to update" })
      .hasAttribute("aria-describedby"),
  ).toBe(false);
});

it("an app's words may leave out the sentence about closing, and the English one is used", () => {
  const { closesNote, ...wording } = DEFAULT_WORDING;
  draw({ ...READY, downloadPage: PAGE }, { wording });

  expect(screen.getByText(closesNote, { exact: false })).toBeTruthy();
});

it("an app that refuses the restart has its own reason shown and read out, and the address stays", async () => {
  const updater = fakeUpdater({
    install: async () => {
      throw {
        code: "conflict",
        message: "An import is running.",
        context: { refusedBy: "app" },
      };
    },
  });
  draw({ ...READY, downloadPage: PAGE }, { updater });

  fireEvent.click(screen.getByRole("button", { name: "Restart to update" }));

  const said = await screen.findAllByText("An import is running.");
  expect(said.some((one) => one.closest("[aria-live]"))).toBe(true);
  expect(said.some((one) => !one.closest("[aria-live]"))).toBe(true);
  expect(screen.queryByText(DEFAULT_WORDING.checkFailed)).toBeNull();
  expect(screen.getByText(PAGE)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

it("a restart that fails for any other reason keeps the pane's own sentence", async () => {
  const updater = fakeUpdater({
    install: async () => {
      throw {
        code: "io",
        message: "not written for a person",
        context: { reason: "installFailed" },
      };
    },
  });
  draw({ ...READY, downloadPage: PAGE }, { updater });

  fireEvent.click(screen.getByRole("button", { name: "Restart to update" }));

  await screen.findByText(DEFAULT_WORDING.installFailed);
  expect(screen.queryByText("not written for a person")).toBeNull();
});

// --- One piece of work at a time ---

const NEWER = {
  ...AVAILABLE,
  available: { ...AVAILABLE.available, version: "1.4.0" },
};

/** An answer the test gives when it chooses to. */
function later() {
  let answer, fail;
  const promise = new Promise((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { promise, answer, fail };
}

const button = (name) => screen.getByRole("button", { name });
const press = (name) => fireEvent.click(button(name));
const settle = (run) => act(async () => run());

/** Held: it says so, and keeps its place in the Tab order. */
function expectHeld(name) {
  const held = button(name);
  expect(held.getAttribute("aria-disabled")).toBe("true");
  expect(held.disabled).toBe(false);
  expect(held.tabIndex).toBe(0);
}

/** A pane whose status the test can also change, as an automatic check does. */
function drawShared(first, updater) {
  let setStatus;
  function Shared() {
    const [status, set] = useState(first);
    setStatus = set;
    return createElement(UpdatePane, {
      updater,
      status,
      onStatus: set,
      store: memoryStore(),
    });
  }
  render(createElement(Shared));
  return { automaticCheck: (status) => settle(() => setStatus(status)) };
}

it("while a check runs, Check now and Update are held, and neither press starts anything", async () => {
  const check = later();
  const updater = fakeUpdater({ checkNow: () => check.promise });
  draw(AVAILABLE, { updater });
  const checkNow = button("Check now");
  checkNow.focus();

  press("Check now");
  expectHeld("Checking…");
  expectHeld("Update");
  // A button that is held does not lose the keyboard.
  expect(document.activeElement).toBe(checkNow);
  press("Checking…");
  press("Update");
  expect(updater.checkNow).toHaveBeenCalledTimes(1);
  expect(updater.download).not.toHaveBeenCalled();

  await settle(() => check.answer(AVAILABLE));
  expect(button("Check now").getAttribute("aria-disabled")).toBe("false");
  press("Update");
  expect(updater.download).toHaveBeenCalledTimes(1);
});

it("while a check runs, Restart to update is held, and a press starts nothing", async () => {
  const check = later();
  const updater = fakeUpdater({ checkNow: () => check.promise });
  draw(READY, { updater });

  press("Check now");
  expectHeld("Restart to update");
  press("Restart to update");
  expect(updater.install).not.toHaveBeenCalled();

  await settle(() => check.answer(READY));
  press("Restart to update");
  expect(updater.install).toHaveBeenCalledTimes(1);
});

it("a check cannot start during a download, so none can end the download's progress", async () => {
  const download = later();
  const updater = fakeUpdater({
    download: (onProgress) => {
      onProgress({ event: "progress", data: { received: 1024, total: 2048 } });
      return download.promise;
    },
  });
  draw(AVAILABLE, { updater });

  press("Update");
  expectHeld("Check now");
  await settle(() => press("Check now"));

  expect(updater.checkNow).not.toHaveBeenCalled();
  expect(screen.getByText("Downloading… 1 KB of 2 KB")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Update" })).toBeNull();

  await settle(() => download.answer(READY));
  expect(button("Restart to update")).toBeTruthy();
  expect(button("Check now").getAttribute("aria-disabled")).toBe("false");
});

it("two presses of one button before the pane is drawn again are one piece of work", async () => {
  const never = () => new Promise(() => {});
  const updater = fakeUpdater({
    checkNow: never,
    download: never,
    install: never,
  });
  for (const [first, name, call] of [
    [UP_TO_DATE, "Check now", updater.checkNow],
    [AVAILABLE, "Update", updater.download],
    [READY, "Restart to update", updater.install],
  ]) {
    draw(first, { updater });
    const pressed = button(name);
    act(() => {
      pressed.click();
      pressed.click();
    });
    expect(call).toHaveBeenCalledTimes(1);
    cleanup();
  }
});

it("a check cannot start during a restart, and the restart cannot be pressed twice", async () => {
  const install = later();
  const updater = fakeUpdater({ install: () => install.promise });
  draw(READY, { updater });

  press("Restart to update");
  expectHeld("Restarting…");
  expectHeld("Check now");
  await settle(() => press("Check now"));
  await settle(() => press("Restarting…"));

  expect(updater.checkNow).not.toHaveBeenCalled();
  expect(updater.install).toHaveBeenCalledTimes(1);
  expectHeld("Restarting…");
});

it("an automatic check that finds a newer version during a download leaves it alone and named as it is", async () => {
  const download = later();
  const updater = fakeUpdater({
    download: (onProgress) => {
      onProgress({ event: "progress", data: { received: 1024, total: 2048 } });
      return download.promise;
    },
  });
  const { automaticCheck } = drawShared(AVAILABLE, updater);

  press("Update");
  for (const found of [NEWER, UP_TO_DATE]) {
    await automaticCheck(found);
    expect(
      screen.getByRole("heading", { name: "1.3.0 is available" }),
    ).toBeTruthy();
    expect(screen.getByText("Downloading… 1 KB of 2 KB")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Update" })).toBeNull();
    expect(screen.queryByText(DEFAULT_WORDING.upToDate)).toBeNull();
  }

  await settle(() => download.answer(READY));
  expect(
    screen.getByRole("heading", { name: "1.3.0 is available" }),
  ).toBeTruthy();
  expect(button("Restart to update")).toBeTruthy();
});

it("a download that fails after a newer version was found offers the newer one", async () => {
  const download = later();
  const updater = fakeUpdater({ download: () => download.promise });
  const { automaticCheck } = drawShared(AVAILABLE, updater);

  press("Update");
  await automaticCheck(NEWER);
  await settle(() =>
    download.fail({ code: "io", context: { reason: "corruptDownload" } }),
  );

  expect(
    screen.getByRole("heading", { name: "1.4.0 is available" }),
  ).toBeTruthy();
  expect(screen.getByText(DEFAULT_WORDING.downloadFailed)).toBeTruthy();
  press("Try again");
  expect(updater.download).toHaveBeenCalledTimes(2);
});

it("an automatic check that ends during a restart does not bring a button back", async () => {
  const install = later();
  const updater = fakeUpdater({ install: () => install.promise });
  const { automaticCheck } = drawShared(READY, updater);

  press("Restart to update");
  await automaticCheck(NEWER);
  expectHeld("Restarting…");
  expect(screen.queryByRole("button", { name: "Update" })).toBeNull();

  // Its download went with the older offer, so there is no restart to repeat.
  await settle(() =>
    install.fail({ code: "io", context: { reason: "installFailed" } }),
  );
  expect(screen.getByText(DEFAULT_WORDING.installFailed)).toBeTruthy();
  press("Try again");
  expect(updater.install).toHaveBeenCalledTimes(1);
  expect(updater.download).toHaveBeenCalledTimes(1);
});

it("a restart refused by a save says so in the past, and Try again asks once more", async () => {
  const refused = { code: "io", context: { reason: "writeInFlight" } };
  const second = later();
  const updater = fakeUpdater();
  updater.install
    .mockRejectedValueOnce(refused)
    .mockReturnValueOnce(second.promise);
  draw(READY, { updater });
  const live = () =>
    document.querySelector("[aria-live] .ls-updater-hidden").textContent;
  const restart = button("Restart to update");
  restart.focus();

  await settle(() => press("Restart to update"));
  // Nothing waits after a refusal, so neither sentence may say so.
  expect(document.querySelector(".ls-updater-refusal").textContent).toBe(
    "A save was still running. Try again.",
  );
  expect(live()).toBe("A save was still running. Try again.");
  expect(screen.queryByText(DEFAULT_WORDING.restartBlocked)).toBeNull();
  expect(document.activeElement).toBe(button("Try again"));

  press("Try again");
  expectHeld("Restarting…");
  expect(updater.install).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(button("Restarting…"));
  // Emptied, so that the same sentence is read out a second time.
  expect(live()).toBe("");
  await settle(() => second.fail(refused));
  expect(live()).toBe("A save was still running. Try again.");
});

it("an app's words may leave out the refusal's sentence, and the English one is used", async () => {
  const { restartRefused, ...wording } = DEFAULT_WORDING;
  const updater = fakeUpdater({
    install: async () => {
      throw { code: "io", context: { reason: "writeInFlight" } };
    },
  });
  draw(READY, { updater, wording });

  await settle(() => press("Restart to update"));
  expect(document.querySelector(".ls-updater-refusal").textContent).toBe(
    restartRefused,
  );
});

it("when no download is kept to restart into, Try again downloads", async () => {
  const updater = fakeUpdater({
    install: async () => {
      throw { code: "io", context: { reason: "corruptDownload" } };
    },
  });
  draw(READY, { updater });

  await settle(() => press("Restart to update"));
  expect(screen.getByText(DEFAULT_WORDING.downloadFailed)).toBeTruthy();
  await settle(() => press("Try again"));

  expect(updater.install).toHaveBeenCalledTimes(1);
  expect(updater.download).toHaveBeenCalledTimes(1);
});
