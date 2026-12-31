// @vitest-environment jsdom

/**
 * The *Updates* pane (LC-256a), driven over a mocked `api` — seam 2 of the
 * spec, and exactly the shape `CommandLineInstall.test.tsx` uses.
 *
 * Three things are worth a test here, and they are the three that would be
 * expensive to find later:
 *
 * - **Each state gets its own sentence.** A pane with five states and one
 *   refusal is mostly a question of which words appear, and the one that must
 *   never appear is a promise the app cannot keep — offering `Update` on a
 *   build that has no updater, or `Restart to update` for a file nobody
 *   verified.
 * - **The restart is held while a ticket write is outstanding, and says why.**
 *   Rust refuses it too, from a count around the write seams, and that is the
 *   guarantee; this is the sentence a person reads, and the two are different
 *   work.
 * - **A failure stays in the pane.** ADR 0014's offline invariant is that a
 *   machine which has never checked and one which is up to date are
 *   indistinguishable outside here, so a failed check must produce no toast, no
 *   banner and no change anywhere else.
 *
 * Every expected string is read from `UPDATE_COPY`, not typed here. The deck is
 * the source; a test that spelled the sentences out again would be the second
 * copy the prototype's own rule exists to prevent.
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "./api";
import {
  rememberAutomaticUpdateCheck,
  readAutomaticUpdateCheck,
  resetDevicePreferences,
} from "./devicePreferences";
import { useMutationStore, resetMutations } from "./mutations";
import { MarkdownView } from "./MarkdownView";
import { UPDATE_COPY } from "./updates";
import { UNREAD_UPDATE_STATUS, UpdatesSection } from "./UpdatesPane";
import type { UpdateProgress, UpdateStatus } from "./types";

vi.mock("./api", () => ({
  checkForUpdate: vi.fn(),
  downloadUpdate: vi.fn(),
  installUpdate: vi.fn(),
  openDownloadPage: vi.fn(),
  openReleaseNotes: vi.fn(),
}));

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  resetDevicePreferences();
  resetMutations();
});

const RELEASE = {
  version: "0.2.0",
  date: "2026-09-19",
  notes: "- The board remembers its scroll",
};

function status(over: Partial<UpdateStatus> = {}): UpdateStatus {
  return {
    state: "upToDate",
    currentVersion: "0.1.0",
    available: null,
    downloaded: false,
    automatic: true,
    lastSuccessAt: null,
    ...over,
  };
}

/** The tagged shape ADR 0010 sends, with the reason the pane switches on. */
function refusal(reason: string) {
  return { code: "io", message: "no", recoverable: true, context: { reason } };
}

function paneFor(initial: UpdateStatus) {
  function Harness() {
    const [current, setCurrent] = useState(initial);
    return <UpdatesSection status={current} onStatus={setCurrent} />;
  }
  return render(<Harness />);
}

it("a build with no updater says so, and offers nothing it cannot do", () => {
  render(<UpdatesSection status={UNREAD_UPDATE_STATUS} onStatus={() => {}} />);

  expect(screen.getByText(UPDATE_COPY.pane.unavailable)).toBeTruthy();
  // Hidden rather than disabled: a control that cannot do the thing it names
  // reads as broken, and that reading would be correct.
  expect(screen.queryByRole("button", { name: UPDATE_COPY.pane.check })).toBe(
    null,
  );
  expect(screen.queryByLabelText(UPDATE_COPY.pane.automaticLabel)).toBe(null);
});

it("a machine that has never checked says so rather than claiming to be current", () => {
  paneFor(status());

  expect(screen.getByText(UPDATE_COPY.pane.never)).toBeTruthy();
  expect(screen.queryByText(UPDATE_COPY.pane.upToDate)).toBe(null);
});

it("Check now asks, and a version found is named with its date and notes", async () => {
  vi.mocked(api.checkForUpdate).mockResolvedValue(
    status({ state: "available", available: RELEASE }),
  );
  paneFor(status());

  fireEvent.click(screen.getByRole("button", { name: UPDATE_COPY.pane.check }));

  await waitFor(() =>
    expect(
      screen.getByText(UPDATE_COPY.pane.availableTitle(RELEASE.version)),
    ).toBeTruthy(),
  );
  expect(api.checkForUpdate).toHaveBeenCalledWith(true);
  expect(
    screen.getByText(UPDATE_COPY.pane.availableDate(RELEASE.date)),
  ).toBeTruthy();
  expect(screen.getByText(/board remembers its scroll/)).toBeTruthy();
  // One press is offered, and it is the one that downloads.
  expect(
    screen.getByRole("button", { name: UPDATE_COPY.pane.download }),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: UPDATE_COPY.pane.restart })).toBe(
    null,
  );
});

it("the second press appears only once the download has verified", async () => {
  vi.mocked(api.downloadUpdate).mockImplementation(
    async (onProgress: (frame: UpdateProgress) => void) => {
      onProgress({
        event: "progress",
        data: { received: 5 * 1024 * 1024, total: 10 * 1024 * 1024 },
      });
      return status({
        state: "available",
        available: RELEASE,
        downloaded: true,
      });
    },
  );
  paneFor(status({ state: "available", available: RELEASE }));

  fireEvent.click(
    screen.getByRole("button", { name: UPDATE_COPY.pane.download }),
  );

  await waitFor(() =>
    expect(screen.getByText(UPDATE_COPY.pane.ready)).toBeTruthy(),
  );
  expect(
    screen.getByRole("button", { name: UPDATE_COPY.pane.restart }),
  ).toBeTruthy();
});

it("a download that will not verify is said so, and offers both ways out", async () => {
  vi.mocked(api.downloadUpdate).mockRejectedValue(refusal("badSignature"));
  paneFor(status({ state: "available", available: RELEASE }));

  fireEvent.click(
    screen.getByRole("button", { name: UPDATE_COPY.pane.download }),
  );

  await waitFor(() =>
    expect(screen.getByText(UPDATE_COPY.pane.verifyFailed)).toBeTruthy(),
  );
  expect(
    screen.getByRole("button", { name: UPDATE_COPY.pane.retry }),
  ).toBeTruthy();
  // A retry alone is a dead end on a network that is not coming back.
  expect(
    screen.getByRole("button", { name: UPDATE_COPY.pane.downloadPage }),
  ).toBeTruthy();
  // And nothing is offered to install: what was verified was nothing.
  expect(screen.queryByRole("button", { name: UPDATE_COPY.pane.restart })).toBe(
    null,
  );
});

it("the restart is held while a ticket write is outstanding, and says why", () => {
  useMutationStore.getState().beginWrite("ticket.md");
  paneFor(status({ state: "available", available: RELEASE, downloaded: true }));

  const restart = screen.getByRole("button", {
    name: UPDATE_COPY.pane.restart,
  });
  // `aria-disabled`, not `disabled`: the button keeps its tab stop so a press
  // can announce the reason. A `disabled` button leaves the tab order and
  // nobody hears why.
  expect(restart.getAttribute("aria-disabled")).toBe("true");
  expect(restart.hasAttribute("disabled")).toBe(false);
  expect(restart.getAttribute("tabindex")).toBe("0");
  expect(screen.getByText(UPDATE_COPY.pane.restartBlocked)).toBeTruthy();

  useMutationStore.getState().endWrite("ticket.md");
});

it("the restart is offered again the moment the disk settles", () => {
  useMutationStore.getState().beginWrite("ticket.md");
  paneFor(status({ state: "available", available: RELEASE, downloaded: true }));
  // Through `act`, because the settle is a store update from outside React and
  // the assertion below is about the frame it produces.
  act(() => useMutationStore.getState().endWrite("ticket.md"));

  expect(
    screen
      .getByRole("button", { name: UPDATE_COPY.pane.restart })
      .getAttribute("aria-disabled"),
  ).toBe("false");
  expect(screen.queryByText(UPDATE_COPY.pane.restartBlocked)).toBe(null);
});

it("a refused restart says a save was running, in print and out loud, and Try again asks again", async () => {
  vi.mocked(api.installUpdate).mockRejectedValue(refusal("writeInFlight"));
  paneFor(status({ state: "available", available: RELEASE, downloaded: true }));

  fireEvent.click(
    screen.getByRole("button", { name: UPDATE_COPY.pane.restart }),
  );

  await waitFor(() =>
    expect(document.querySelector(".ls-updater-refusal")?.textContent).toBe(
      UPDATE_COPY.pane.restartRefused,
    ),
  );
  expect(
    document.querySelector("[aria-live] .visually-hidden")?.textContent,
  ).toBe(UPDATE_COPY.live.blocked);
  // The press is over and nothing waits, so nothing may say that it does.
  expect(document.body.textContent).not.toMatch(/waiting/i);

  fireEvent.click(screen.getByRole("button", { name: UPDATE_COPY.pane.retry }));
  await waitFor(() => expect(api.installUpdate).toHaveBeenCalledTimes(2));
});

it("a check holds the other presses, and each keeps its tab stop", async () => {
  let finish: (value: UpdateStatus) => void = () => {};
  vi.mocked(api.checkForUpdate).mockReturnValue(
    new Promise<UpdateStatus>((resolve) => {
      finish = resolve;
    }),
  );
  const offered = status({ state: "available", available: RELEASE });
  paneFor(offered);

  fireEvent.click(screen.getByRole("button", { name: UPDATE_COPY.pane.check }));

  for (const name of [UPDATE_COPY.pane.checking, UPDATE_COPY.pane.download]) {
    const held = screen.getByRole("button", { name });
    expect(held.getAttribute("aria-disabled")).toBe("true");
    expect(held.hasAttribute("disabled")).toBe(false);
    expect(held.getAttribute("tabindex")).toBe("0");
    // What LongClaw's stylesheet draws a held button by.
    expect(held.classList.contains("ls-updater-held")).toBe(true);
    fireEvent.click(held);
  }
  expect(api.checkForUpdate).toHaveBeenCalledTimes(1);
  expect(api.downloadUpdate).not.toHaveBeenCalled();

  await act(async () => finish(offered));
  expect(document.querySelector(".ls-updater-held")).toBe(null);
});

it("Check now is held while a download runs, and the progress stays", async () => {
  let finish: (value: UpdateStatus) => void = () => {};
  vi.mocked(api.downloadUpdate).mockImplementation(
    (onProgress: (frame: UpdateProgress) => void) => {
      onProgress({ event: "progress", data: { received: 1024, total: 4096 } });
      return new Promise<UpdateStatus>((resolve) => {
        finish = resolve;
      });
    },
  );
  paneFor(status({ state: "available", available: RELEASE }));

  fireEvent.click(
    screen.getByRole("button", { name: UPDATE_COPY.pane.download }),
  );
  await act(async () =>
    fireEvent.click(
      screen.getByRole("button", { name: UPDATE_COPY.pane.check }),
    ),
  );

  expect(api.checkForUpdate).not.toHaveBeenCalled();
  expect(screen.getByText(/^Downloading…/)).toBeTruthy();

  await act(async () =>
    finish(
      status({ state: "available", available: RELEASE, downloaded: true }),
    ),
  );
  expect(
    screen.getByRole("button", { name: UPDATE_COPY.pane.restart }),
  ).toBeTruthy();
});

it("a failed check says it failed and claims nothing about the version", async () => {
  vi.mocked(api.checkForUpdate).mockRejectedValue(refusal("offline"));
  paneFor(status());

  fireEvent.click(screen.getByRole("button", { name: UPDATE_COPY.pane.check }));

  await waitFor(() =>
    expect(screen.getByText(UPDATE_COPY.pane.checkFailed)).toBeTruthy(),
  );
  // A failed check is not a claim to be current, and it is not an update
  // either: the pane says the check did not work and nothing more.
  expect(screen.queryByText(UPDATE_COPY.pane.upToDate)).toBe(null);
  expect(screen.queryByText(/is available/)).toBe(null);
});

it("a reason this build does not know falls back rather than saying nothing", async () => {
  vi.mocked(api.checkForUpdate).mockRejectedValue(refusal("somethingNewer"));
  paneFor(status());

  fireEvent.click(screen.getByRole("button", { name: UPDATE_COPY.pane.check }));

  await waitFor(() =>
    expect(screen.getByText(UPDATE_COPY.pane.checkFailed)).toBeTruthy(),
  );
});

it("Try again repeats the press that failed, not the one the state implies", async () => {
  // A check can fail while a version is already pending. Inferring the retry
  // from "there is an update" would download instead of re-checking, which is
  // a button doing something other than what just failed.
  vi.mocked(api.checkForUpdate).mockRejectedValue(refusal("offline"));
  paneFor(status({ state: "available", available: RELEASE }));

  fireEvent.click(screen.getByRole("button", { name: UPDATE_COPY.pane.check }));
  await waitFor(() =>
    expect(screen.getByText(UPDATE_COPY.pane.checkFailed)).toBeTruthy(),
  );

  fireEvent.click(screen.getByRole("button", { name: UPDATE_COPY.pane.retry }));

  await waitFor(() => expect(api.checkForUpdate).toHaveBeenCalledTimes(2));
  expect(api.downloadUpdate).not.toHaveBeenCalled();
});

it("turning the automatic check off is remembered for this machine", () => {
  paneFor(status());

  const toggle = screen.getByLabelText(UPDATE_COPY.pane.automaticLabel);
  expect((toggle as HTMLInputElement).checked).toBe(true);

  fireEvent.click(toggle);

  expect(readAutomaticUpdateCheck()).toBe(false);
  expect((toggle as HTMLInputElement).checked).toBe(false);
  // And Check now is still there, so off never means stranded.
  expect(
    screen.getByRole("button", { name: UPDATE_COPY.pane.check }),
  ).toBeTruthy();
});

it("the toggle reads the stored preference rather than the default", () => {
  rememberAutomaticUpdateCheck(false);
  paneFor(status());

  expect(
    (screen.getByLabelText(UPDATE_COPY.pane.automaticLabel) as HTMLInputElement)
      .checked,
  ).toBe(false);
});

it("no label promises a dialog it does not open", () => {
  paneFor(status({ state: "available", available: RELEASE, downloaded: true }));

  for (const button of screen.getAllByRole("button")) {
    // `components.md` § Do / don't: a trailing ellipsis promises a dialog, and
    // nothing in this flow opens one. The dots survive only on an in-flight
    // frame, which no resting render shows.
    expect(button.textContent ?? "").not.toMatch(/…$/);
  }
});

/* ------------------------------------------------ the card (LC-271h, D10) */

/** Notes in the grouped shape `renderManifest` writes (spec D9). */
const GROUPED = {
  version: "0.5.0",
  date: "2026-12-30",
  notes: [
    "Zoom the window, and install the command anywhere.",
    "",
    "## Before you update",
    "",
    "- **Close any terminal you are using.** Restarting ends the shells the app started.",
    "",
    "## New",
    "",
    "- **Zoom the window.**",
    "",
    "## Security",
    "",
    "- **Links open only in the browser.**",
  ].join("\n"),
};

/** The card's title row, where the one primary action of each state sits. */
function titleRow() {
  const heading = screen.getByRole("heading", {
    name: UPDATE_COPY.pane.availableTitle(GROUPED.version),
  });
  const row = heading.closest(".ls-updater-release-head");
  if (!row) throw new Error("the release title is not on a title row");
  return row as HTMLElement;
}

function notesRegion() {
  return screen.getByRole("region", {
    name: UPDATE_COPY.pane.notesAria(GROUPED.version),
  });
}

/** Whether `a` comes before `b` in the document. */
function precedes(a: Element, b: Element) {
  return Boolean(
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

it("Update sits on the release's title row, above the notes", () => {
  paneFor(status({ state: "available", available: GROUPED }));

  const update = screen.getByRole("button", {
    name: UPDATE_COPY.pane.download,
  });
  expect(titleRow().contains(update)).toBe(true);
  expect(precedes(update, notesRegion())).toBe(true);
});

it("after a failure, Try again takes the title row and the way out stays with the sentence", async () => {
  vi.mocked(api.downloadUpdate).mockRejectedValue(refusal("corruptDownload"));
  paneFor(status({ state: "available", available: GROUPED }));

  fireEvent.click(
    screen.getByRole("button", { name: UPDATE_COPY.pane.download }),
  );
  await waitFor(() =>
    expect(screen.getByText(UPDATE_COPY.pane.downloadFailed)).toBeTruthy(),
  );

  const row = titleRow();
  const retry = screen.getByRole("button", { name: UPDATE_COPY.pane.retry });
  const page = screen.getByRole("button", {
    name: UPDATE_COPY.pane.downloadPage,
  });
  expect(row.contains(retry)).toBe(true);
  // Not a primary action: it stays beside the failure, under the title.
  expect(row.contains(page)).toBe(false);
  const sentence = screen.getByText(UPDATE_COPY.pane.downloadFailed);
  expect(sentence.closest(".ls-updater-refusal-group")?.contains(page)).toBe(
    true,
  );
  // Status text precedes the notes, so a long release cannot cover it.
  expect(precedes(sentence, notesRegion())).toBe(true);
});

it("Restart to update takes the title row once downloaded, the ready line under the title", () => {
  useMutationStore.getState().beginWrite("ticket.md");
  paneFor(status({ state: "available", available: GROUPED, downloaded: true }));

  const restart = screen.getByRole("button", {
    name: UPDATE_COPY.pane.restart,
  });
  expect(titleRow().contains(restart)).toBe(true);
  const ready = screen.getByText(UPDATE_COPY.pane.ready);
  const held = screen.getByText(UPDATE_COPY.pane.restartBlocked);
  expect(titleRow().contains(ready)).toBe(false);
  expect(precedes(ready, notesRegion())).toBe(true);
  expect(precedes(held, notesRegion())).toBe(true);

  useMutationStore.getState().endWrite("ticket.md");
});

it("the title row holds no action while downloading, and the progress sits under it", async () => {
  let finish: (value: UpdateStatus) => void = () => {};
  vi.mocked(api.downloadUpdate).mockImplementation(
    (onProgress: (frame: UpdateProgress) => void) => {
      onProgress({ event: "progress", data: { received: 1024, total: 4096 } });
      return new Promise<UpdateStatus>((resolve) => {
        finish = resolve;
      });
    },
  );
  paneFor(status({ state: "available", available: GROUPED }));

  fireEvent.click(
    screen.getByRole("button", { name: UPDATE_COPY.pane.download }),
  );
  const frame = await screen.findByText(/^Downloading…/);

  expect(titleRow().querySelector("button")).toBe(null);
  expect(precedes(frame, notesRegion())).toBe(true);

  await act(async () =>
    finish(
      status({ state: "available", available: GROUPED, downloaded: true }),
    ),
  );
});

it("the notes are a labelled region and a tab stop, grouped under their labels", () => {
  paneFor(status({ state: "available", available: GROUPED }));

  const notes = notesRegion();
  expect(notes.getAttribute("tabindex")).toBe("0");
  expect(notes.querySelector("p")?.textContent).toBe(
    "Zoom the window, and install the command anywhere.",
  );
  expect([...notes.querySelectorAll("h5")].map((h) => h.textContent)).toEqual([
    "Before you update",
    "New",
    "Security",
  ]);
  // Before you update keeps its sentence; the rest are leads.
  expect(notes.textContent).toContain("Restarting ends the shells");
});

it("Full release notes opens the changelog in the browser, and says so", () => {
  vi.mocked(api.openReleaseNotes).mockResolvedValue(undefined);
  paneFor(status({ state: "available", available: GROUPED }));

  const full = screen.getByRole("button", {
    name: UPDATE_COPY.pane.fullNotesAria(GROUPED.version),
  });
  expect(full.textContent).toBe(UPDATE_COPY.pane.fullNotes);
  expect(full.textContent).not.toContain("↗");
  expect(full.getAttribute("title")).toBe(UPDATE_COPY.pane.fullNotesTitle);
  expect(precedes(notesRegion(), full)).toBe(true);

  fireEvent.click(full);
  expect(api.openReleaseNotes).toHaveBeenCalledTimes(1);
});

it("a browser that would not open is said beside the press, in Rust's own words", async () => {
  // The sentences Rust writes from `update::CHANGELOG_DISPLAY` and
  // `update::DOWNLOAD_PAGE_DISPLAY` (lib.rs); the pane shows the rejection's
  // message rather than a second spelling of the address.
  const notesRefused = {
    code: "io",
    message:
      "macOS would not open the release notes. Visit longclaw.io/changelog in your browser.",
    recoverable: true,
  };
  const pageRefused = {
    code: "io",
    message:
      "macOS would not open the download page. Visit longclaw.io in your browser.",
    recoverable: true,
  };
  vi.mocked(api.openReleaseNotes).mockRejectedValue(notesRefused);
  vi.mocked(api.openDownloadPage).mockRejectedValue(pageRefused);
  vi.mocked(api.downloadUpdate).mockRejectedValue(refusal("corruptDownload"));
  paneFor(status({ state: "available", available: GROUPED }));

  fireEvent.click(
    screen.getByRole("button", {
      name: UPDATE_COPY.pane.fullNotesAria(GROUPED.version),
    }),
  );
  const notesStatus = await screen.findByText(notesRefused.message);
  expect(notesStatus.getAttribute("role")).toBe("status");

  fireEvent.click(
    screen.getByRole("button", { name: UPDATE_COPY.pane.download }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: UPDATE_COPY.pane.downloadPage }),
  );
  expect(await screen.findByText(pageRefused.message)).toBeTruthy();
  // Said in the pane, where the press was: never a toast (D10).
  expect(useMutationStore.getState().toast).toBe(undefined);
});

it("a failure that is not Rust's refusal is said plainly, not in its own words", async () => {
  vi.mocked(api.openReleaseNotes).mockRejectedValue(
    new Error("IPC channel closed: ipc://localhost"),
  );
  paneFor(status({ state: "available", available: GROUPED }));

  fireEvent.click(
    screen.getByRole("button", {
      name: UPDATE_COPY.pane.fullNotesAria(GROUPED.version),
    }),
  );

  expect(await screen.findByText(UPDATE_COPY.pane.openFailed)).toBeTruthy();
  expect(screen.queryByText(/IPC channel closed/)).toBe(null);
});

it("the status beside a browser press is there before it has anything to say", () => {
  paneFor(status({ state: "available", available: GROUPED }));

  const links = document.querySelector(".ls-updater-links");
  const region = links?.querySelector("[role='status']");
  expect(region).toBeTruthy();
  expect(region?.textContent).toBe("");
  // What the stylesheet keys the gap on: no node at all, not an empty one.
  expect(region?.matches(":empty")).toBe(true);
});

it("Tab goes Check now, the action, the notes, Full release notes, the checkbox", () => {
  paneFor(status({ state: "available", available: GROUPED }));

  const stops = [
    ...document.body.querySelectorAll<HTMLElement>("[tabindex='0']"),
  ];
  expect(stops).toEqual([
    screen.getByRole("button", { name: UPDATE_COPY.pane.check }),
    screen.getByRole("button", { name: UPDATE_COPY.pane.download }),
    notesRegion(),
    screen.getByRole("button", {
      name: UPDATE_COPY.pane.fullNotesAria(GROUPED.version),
    }),
    screen.getByLabelText(UPDATE_COPY.pane.automaticLabel),
  ]);
});

it("the foot is the setting and one short note, with no star-count line", () => {
  paneFor(status({ state: "available", available: GROUPED }));

  const notes = [...document.querySelectorAll(".ls-updater-auto-note")];
  expect(notes.map((note) => note.textContent)).toEqual([
    UPDATE_COPY.pane.automaticNote,
  ]);
  expect(UPDATE_COPY.pane.automaticNote).toBe(
    "Once a day, and when the app opens.",
  );
  expect(document.body.textContent).not.toMatch(/star count/i);
});

/*
 * LC-271h 5.3: the pane that shipped in 0.4.0 reads the next release's notes.
 *
 * 0.4.0 renders `update.body` as `<MarkdownView className="upd-notes"
 * headingOffset={3}>`, and `MarkdownView.tsx` and `markdown.ts` are unchanged
 * since `v0.4.0` — so this render, without the region and without any LC-271h
 * CSS, is the markup 0.4.0 puts on screen. The review accepted it for one
 * release (decision F): the summary a paragraph, the categories plain
 * headings, the changes lists of bold leads, and no Markdown left showing.
 */
it("0.4.0's renderer reads grouped notes as a paragraph, headings and lists of leads", () => {
  const { container } = render(
    <MarkdownView
      className="upd-notes"
      source={GROUPED.notes}
      headingOffset={3}
    />,
  );
  const root = container.querySelector(".upd-notes");
  if (!root) throw new Error("no notes rendered");
  expect(root.getAttribute("role")).toBe(null);
  expect([...root.children].map((child) => child.tagName)).toEqual([
    "P",
    "H5",
    "UL",
    "H5",
    "UL",
    "H5",
    "UL",
  ]);
  expect(
    [...root.querySelectorAll("li strong")].map((lead) => lead.textContent),
  ).toEqual([
    "Close any terminal you are using.",
    "Zoom the window.",
    "Links open only in the browser.",
  ]);
  // No syntax shows through as text.
  expect(root.textContent).not.toMatch(/##|\*\*|^- /m);
});
