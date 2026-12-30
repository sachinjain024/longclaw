/**
 * The *Updates* pane (LC-256a, `settingsSections.ts` — `Updates`).
 *
 * The second settings pane that is about the app rather than about this
 * project, and it sits beside the first. It is the only surface in the app that
 * says anything about updates in words: the sidebar footer carries a link and a
 * dot, and the settings nav carries a dot, and everything either of them means
 * is read here.
 *
 * **Consent is two presses.** `Update` downloads, `Restart to update` installs,
 * and neither is ever pressed on somebody's behalf. The first is a deliberate
 * reuse of the word on the footer link, confirmed in review: three controls in
 * one flow carry it, and the first of them downloads rather than updates.
 *
 * **The restart is refused while a ticket write is outstanding, twice.** Here,
 * by holding the button and saying why, which is the experience; and in Rust,
 * from a count kept around the atomic write seams, which is the guarantee
 * (ADR 0009). The held button is `aria-disabled` rather than `disabled`, so it
 * keeps its tab stop and a press can announce the reason — a `disabled` button
 * leaves the tab order and nobody hears why.
 *
 * **Failure is quiet and stays in here.** Nothing outside this pane changes
 * when a check fails: no mark, no changed menu row, no toast, no dialog. A
 * machine that has never checked and one that is up to date are
 * indistinguishable everywhere else (ADR 0014, D10).
 *
 * Every string comes from `updates.ts`, which is the settled copy deck. Nothing
 * user-facing is typed in this file.
 *
 * **The pane itself is Longshell's** since LC-319p 1.4c: `@longshell/updater`
 * draws it and holds its styles (`ls-updater-*`). This file is what LongClaw
 * gives it — the copy deck above, its own buttons' classes, the release notes
 * drawn as Markdown, the count of ticket writes outstanding, and where the
 * choice and *Last checked* are stored. What a person sees did not change.
 */

import type { UpdateWording } from "@longshell/updater";
import {
  UpdatePane,
  type UpdateNotes,
  type UpdatePaneClasses,
} from "@longshell/updater/react";
import { readAppError } from "./errors";
import { MarkdownView } from "./MarkdownView";
import { useMutationStore } from "./mutations";
import {
  rescheduleUpdateCheck,
  updateStore,
  updaterCalls,
} from "./updateSchedule";
import { UPDATE_COPY, describeAge, describeBytes } from "./updates";
import type { UpdateStatus } from "./types";

/**
 * What the pane shows before an answer arrives, and on a host that never
 * answers at all — a browser tab, the perf harness, a `vitest` render.
 *
 * `unavailable`, for the same reason `UNREAD_COMMAND_LINE` is: it is the
 * truthful answer to both, and a spinner would be a promise that something is
 * coming.
 */
export const UNREAD_UPDATE_STATUS: UpdateStatus = {
  state: "unavailable",
  currentVersion: "",
  available: null,
  downloaded: false,
  automatic: false,
  lastSuccessAt: null,
};

/** The copy deck, in the shape the pane reads its words in. */
const WORDING: UpdateWording = {
  ...UPDATE_COPY.pane,
  lastChecked: (at) =>
    describeAge(at === undefined ? undefined : new Date(at).toISOString()),
  bytes: describeBytes,
  liveAvailable: UPDATE_COPY.live.available,
  liveReady: UPDATE_COPY.live.ready,
  liveBlocked: UPDATE_COPY.live.blocked,
};

/** LongClaw's own buttons, subhead, checkbox row and hidden text. */
const CLASSES: UpdatePaneClasses = {
  primary: "primary",
  secondary: "secondary",
  quiet: "ghost",
  quietSmall: "ghost small",
  subhead: "settings-subhead",
  toggle: "cli-ask-again",
  hidden: "visually-hidden",
};

/**
 * The release notes, rendered as Markdown from the manifest. `upd-notes` is
 * LongClaw's class beside the pane's own: its rules style what Markdown puts
 * inside the box, which is LongClaw's to draw.
 */
function renderNotes(notes: UpdateNotes) {
  return (
    <MarkdownView
      className={`${notes.className} upd-notes`}
      source={notes.notes}
      headingOffset={3}
      regionLabel={notes.label}
    />
  );
}

/**
 * Rust's own sentence when Rust refused to open a page; anything else is a
 * fault below the command, whose text was never written for a person, so the
 * pane says the plain thing instead (LC-265y). The refusal comes from the
 * updater plugin in a package's codes, which `readAppError` knows.
 */
function ownSentence(error: unknown): string | undefined {
  return readAppError(error)?.message;
}

export function UpdatesSection(props: {
  status: UpdateStatus;
  onStatus: (status: UpdateStatus) => void;
}) {
  const writesInFlight = useMutationStore((state) => state.inFlight);
  return (
    <UpdatePane
      updater={updaterCalls}
      status={props.status}
      onStatus={props.onStatus}
      store={updateStore}
      wording={WORDING}
      classes={CLASSES}
      renderNotes={renderNotes}
      savesRunning={writesInFlight}
      ownSentence={ownSentence}
      onScheduleChange={rescheduleUpdateCheck}
    />
  );
}
