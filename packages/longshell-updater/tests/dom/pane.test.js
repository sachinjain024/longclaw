// @vitest-environment jsdom
/**
 * The update pane, drawn into a page with the words it has by default.
 *
 * These need a page and React, so they run under Vitest and not `node
 * --test`. They check what a person or a screen reader meets.
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
