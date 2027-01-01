// The update pane, for React.
//
// Consent is two presses. "Update" downloads and verifies, "Restart to
// update" installs and restarts, and neither is ever pressed for a person.
//
// A failure is quiet and stays in the pane. It is said beside the button it
// is about, and nothing outside the pane changes.
//
// The pane draws its parts straight into the element the app renders it in.
// Every string comes from the wording, which is English unless the app
// passes its own.

import {
  createElement as h,
  Fragment,
  useCallback,
  useId,
  useRef,
  useState,
} from "react";

import {
  DEFAULT_WORDING,
  failureReason,
  failureSentence,
  isUnsupported,
  refusedByApp,
  rememberSuccess,
} from "./index.js";

/**
 * What the pane shows before the plugin has answered: unavailable, which is
 * true of an app that has not answered, and promises nothing.
 */
export const UNREAD_UPDATE_STATUS = Object.freeze({
  state: "unavailable",
  currentVersion: "",
  available: null,
  downloaded: false,
  automatic: false,
  lastSuccessAt: null,
});

/** The classes of the parts an app may draw with its own. */
const DEFAULT_CLASSES = Object.freeze({
  primary: "ls-updater-button-primary",
  secondary: "ls-updater-button",
  quiet: "ls-updater-button-quiet",
  quietSmall: "ls-updater-button-quiet",
  subhead: "ls-updater-subhead",
  toggle: "ls-updater-toggle",
  hidden: "ls-updater-hidden",
});

/** The reason a failed press carries, as the pane's sentences know it. */
function reasonOf(error) {
  // A copy that cannot update itself says so with its own code.
  return isUnsupported(error) ? "unavailable" : failureReason(error);
}

/** The sentence of an error the plugin wrote for a person, if it is one. */
function defaultOwnSentence(error) {
  return typeof error?.code === "string" && typeof error?.message === "string"
    ? error.message
    : undefined;
}

/** The notes as the pane draws them when the app does not: as they came. */
function defaultNotes({ notes, className, label }) {
  return h(
    "div",
    { className, role: "region", "aria-label": label, tabIndex: 0 },
    h("pre", { className: "ls-updater-notes-text" }, notes),
  );
}

/**
 * The pane's own work. A failure is kept here and not handed to the app: it
 * belongs beside the button it is about.
 *
 * `failedAt` is which press failed, so that Try again repeats that one. It
 * is tracked and not worked out from the status: a check can fail while a
 * version is already on offer.
 *
 * One piece of work at a time. A check, a download and a restart each hold
 * the other two back until they end, so the end of one is never the end of
 * another. The ref decides, and not the state: a second press can come before
 * the pane is drawn again.
 *
 * An automatic check is not the pane's, and can end while a download or a
 * restart runs. `pressedFor` is the answer the person pressed on, and is what
 * the pane draws until that work ends.
 */
function useUpdateWork({
  updater,
  status,
  store,
  wording,
  onStatus,
  onChecked,
}) {
  const working = useRef(false);
  const [pressedFor, setPressedFor] = useState();
  const [activity, setActivity] = useState("idle");
  const [progress, setProgress] = useState();
  const [failure, setFailure] = useState();
  const [refusal, setRefusal] = useState();
  const [failedAt, setFailedAt] = useState();
  const [announcement, setAnnouncement] = useState("");

  /** Starts a piece of work, unless one is running. */
  const begin = useCallback((kind, offer) => {
    if (working.current) return false;
    working.current = true;
    setActivity(kind);
    setPressedFor(offer);
    setFailedAt(undefined);
    setFailure(undefined);
    return true;
  }, []);

  const end = useCallback(() => {
    working.current = false;
    setActivity("idle");
    setPressedFor(undefined);
  }, []);

  const check = useCallback(async () => {
    if (!begin("checking")) return;
    try {
      const status = await updater.checkNow();
      // Only a success moves the record. A machine offline for a week must
      // read as last checked a week ago, never as up to date just now.
      rememberSuccess(store, status);
      onStatus(status);
      if (status.state === "available" && status.available) {
        setAnnouncement(wording.liveAvailable(status.available.version));
      }
    } catch (error) {
      setFailure(reasonOf(error));
      setFailedAt("check");
    } finally {
      end();
      // The attempt moves when the next automatic check is due.
      onChecked?.();
    }
  }, [begin, end, updater, store, wording, onStatus, onChecked]);

  const download = useCallback(async () => {
    if (!begin("downloading", status)) return;
    setProgress({ received: 0, total: null });
    try {
      const status = await updater.download((frame) => {
        if (frame.event === "progress") setProgress(frame.data);
      });
      onStatus(status);
      if (status.available) {
        setAnnouncement(wording.liveReady(status.available.version));
      }
    } catch (error) {
      setFailure(reasonOf(error));
      setFailedAt("download");
    } finally {
      end();
      setProgress(undefined);
    }
  }, [begin, end, updater, status, wording, onStatus]);

  const restart = useCallback(async () => {
    if (!begin("restarting", status)) return;
    setRefusal(undefined);
    // Emptied, so that the same refusal twice is read out twice.
    setAnnouncement("");
    try {
      // Never returns when it works: the app restarts.
      await updater.install();
    } catch (error) {
      const reason = reasonOf(error);
      const refused = refusedByApp(error);
      setFailure(reason);
      setRefusal(refused);
      setFailedAt("restart");
      if (reason === "writeInFlight") setAnnouncement(wording.liveBlocked);
      else if (refused) setAnnouncement(refused);
      end();
    }
  }, [begin, end, updater, status, wording]);

  return {
    activity,
    pressedFor,
    progress,
    failure,
    refusal,
    failedAt,
    announcement,
    check,
    download,
    restart,
  };
}

/**
 * What a button carries that running work holds back. `aria-disabled`, and
 * not `disabled`, which would take the keyboard off a button as it is
 * pressed, and take it out of the Tab order.
 */
function heldButton(className, held) {
  return {
    className: held ? `${className} ls-updater-held` : className,
    "aria-disabled": held,
  };
}

/** The bar, and the line that says what it is a bar of. */
function DownloadProgress({ progress, wording }) {
  const { received, total } = progress;
  const fraction = total && total > 0 ? Math.min(1, received / total) : 0;
  return h(
    "div",
    { className: "ls-updater-progress" },
    h(
      "div",
      { className: "ls-updater-bar", "aria-hidden": "true" },
      h("span", {
        className: "ls-updater-bar-fill",
        style: { width: `${Math.round(fraction * 100)}%` },
      }),
    ),
    h(
      "p",
      { className: "ls-updater-frame" },
      wording.progress(
        wording.bytes(received),
        total === null ? "…" : wording.bytes(total),
      ),
    ),
  );
}

/**
 * A press that opens the browser, and the sentence for when it would not.
 *
 * The status region is always in the page, empty until there is something to
 * say: a live region added together with its text is not reliably read out,
 * and one that is there before its text is.
 */
function BrowserButton({
  className,
  open,
  children,
  ariaLabel,
  title,
  wording,
  ownSentence,
}) {
  const [failed, setFailed] = useState("");
  return h(
    Fragment,
    null,
    h(
      "button",
      {
        tabIndex: 0,
        type: "button",
        className,
        "aria-label": ariaLabel,
        title,
        onClick: () => {
          setFailed("");
          open().catch((error) => {
            // The app's own sentence when the app refused. Anything else
            // was never written for a person, so the pane says the plain
            // thing.
            setFailed(ownSentence(error) ?? wording.openFailed);
          });
        },
      },
      children,
    ),
    h("span", { className: "ls-updater-open-failed", role: "status" }, failed),
  );
}

/**
 * Where to install the app from if it does not open again, shown before
 * _Restart to update_ is pressed. The address is text a person can read and
 * copy, since the pane is gone by the time it is needed.
 */
function ClosesNote({ id, address, wording }) {
  return h(
    "p",
    { id, className: "ls-updater-closes" },
    wording.closesNote ?? DEFAULT_WORDING.closesNote,
    " ",
    h("span", { className: "ls-updater-address" }, address),
  );
}

/**
 * The version on offer, the one action its state allows, what changed in it,
 * and the way out to the whole write-up.
 *
 * The action does not move. The title row ends in the action of every state:
 * Update, Try again after a failure, Restart to update once downloaded, and
 * nothing while downloading. What the pane has to say sits under the title
 * and above the notes, so long notes can never push it out of sight.
 */
function AvailableUpdate({ status, work, savesRunning, shared }) {
  const { updater, wording, classes, renderNotes, ownSentence } = shared;
  const release = status.available;
  const closesNoteId = useId();
  if (!release) return null;
  const held = savesRunning > 0;
  const busy = work.activity !== "idle";
  const downloadPage = h(
    BrowserButton,
    {
      className: classes.quiet,
      open: updater.openDownloadPage,
      wording,
      ownSentence,
    },
    wording.downloadPage,
  );

  // A check can fail while a version is already on offer, so the retry
  // repeats the press that failed and not the one the state implies. A
  // restart is repeated only while there is something to restart into: a check
  // that ended meanwhile may have retired the download. The app's own refusal
  // can come after the install, so that one always asks for the restart.
  const nothingKept =
    !work.refusal && (!status.downloaded || work.failure === "corruptDownload");
  const retry = () => {
    if (work.failedAt === "check") void work.check();
    else if (work.failedAt === "restart" && !nothingKept) void work.restart();
    else void work.download();
  };

  // Beside the restart, and beside Try again when that repeats it.
  const closesNote =
    status.downloaded &&
    status.downloadPage &&
    (!work.failedAt || work.failedAt === "restart")
      ? h(ClosesNote, {
          id: closesNoteId,
          address: status.downloadPage,
          wording,
        })
      : null;
  const describedBy = closesNote ? closesNoteId : undefined;

  let action = null;
  let said = null;
  if (work.failedAt) {
    action = h(
      "button",
      {
        tabIndex: 0,
        type: "button",
        className: `${classes.secondary} ls-updater-action`,
        "aria-describedby": describedBy,
        onClick: retry,
      },
      wording.retry,
    );
    said = h(
      "div",
      { className: "ls-updater-refusal-group" },
      h(
        "p",
        { className: "ls-updater-refusal" },
        (work.failedAt === "restart" && work.refusal) ||
          failureSentence(wording, work.failure),
      ),
      closesNote,
      h("div", { className: "ls-updater-refusal-actions" }, downloadPage),
    );
  } else if (status.downloaded) {
    action = h(
      "button",
      {
        tabIndex: 0,
        type: "button",
        ...heldButton(`${classes.primary} ls-updater-action`, busy),
        // Held by a save, a press still asks, and says why it is refused.
        "aria-disabled": held || busy,
        "aria-describedby": describedBy,
        onClick: () => void work.restart(),
      },
      work.activity === "restarting" ? wording.restarting : wording.restart,
    );
    said = h(
      "div",
      { className: "ls-updater-status" },
      h("p", { className: "ls-updater-ready" }, wording.ready),
      held && h("p", { className: "ls-updater-why" }, wording.restartBlocked),
      closesNote,
    );
  } else if (work.activity === "downloading") {
    said =
      work.progress &&
      h(DownloadProgress, { progress: work.progress, wording });
  } else {
    action = h(
      "button",
      {
        tabIndex: 0,
        type: "button",
        ...heldButton(`${classes.primary} ls-updater-action`, busy),
        onClick: () => void work.download(),
      },
      wording.download,
    );
  }

  return h(
    "section",
    { className: "ls-updater-release" },
    h(
      "div",
      { className: "ls-updater-release-head" },
      h(
        "div",
        { className: "ls-updater-release-text" },
        h(
          "h3",
          { className: "ls-updater-title" },
          wording.availableTitle(release.version),
        ),
        release.date &&
          h(
            "p",
            { className: "ls-updater-date" },
            wording.availableDate(release.date),
          ),
      ),
      action,
    ),
    said,
    release.notes &&
      renderNotes({
        notes: release.notes,
        version: release.version,
        className: "ls-updater-notes",
        label: wording.notesAria(release.version),
      }),
    h(
      "div",
      { className: "ls-updater-links" },
      h(
        BrowserButton,
        {
          className: classes.quietSmall,
          open: updater.openReleaseNotes,
          ariaLabel: wording.fullNotesAria(release.version),
          title: wording.fullNotesTitle,
          wording,
          ownSentence,
        },
        wording.fullNotes,
      ),
    ),
  );
}

/**
 * The update pane.
 *
 * `status` is the plugin's answer and `onStatus` is told each new one, so
 * the app can show the same answer elsewhere. `store` is where the app keeps
 * the person's choice and the time of the last successful check.
 */
export function UpdatePane({
  updater,
  status: latest,
  onStatus,
  store,
  wording: givenWording,
  classes: givenClasses,
  renderNotes = defaultNotes,
  savesRunning = 0,
  ownSentence = defaultOwnSentence,
  onScheduleChange,
}) {
  const wording = givenWording ?? DEFAULT_WORDING;
  const classes = givenClasses
    ? { ...DEFAULT_CLASSES, ...givenClasses }
    : DEFAULT_CLASSES;
  const work = useUpdateWork({
    updater,
    status: latest,
    store,
    wording,
    onStatus,
    onChecked: onScheduleChange,
  });
  const status = work.pressedFor ?? latest;
  const [automatic, setAutomatic] = useState(() => store.readAutomatic());
  const toggleId = useId();
  const unavailable = status.state === "unavailable";
  const lastSuccess = store.readLastSuccess();
  const shared = { updater, wording, classes, renderNotes, ownSentence };

  return h(
    Fragment,
    null,
    h(
      "div",
      { className: "ls-updater-head" },
      h(
        "div",
        { className: "ls-updater-head-text" },
        h(
          "p",
          { className: "ls-updater-version" },
          wording.version(status.currentVersion),
        ),
        !unavailable &&
          h(
            "p",
            { className: classes.subhead },
            wording.lastChecked(lastSuccess),
          ),
      ),
      // Left out, and not disabled, where the app cannot update itself: a
      // control that cannot do the thing it names reads as broken. The
      // sentence below says why.
      !unavailable &&
        h(
          "button",
          {
            tabIndex: 0,
            type: "button",
            ...heldButton(classes.secondary, work.activity !== "idle"),
            onClick: () => void work.check(),
          },
          work.activity === "checking" ? wording.checking : wording.check,
        ),
    ),
    // Polite: none of this is urgent, and it replaces text a reader may be
    // part of the way through.
    h(
      "div",
      { "aria-live": "polite" },
      unavailable &&
        h("p", { className: "ls-updater-state" }, wording.unavailable),
      !unavailable &&
        work.failedAt &&
        status.state !== "available" &&
        h(
          Fragment,
          null,
          h(
            "p",
            { className: "ls-updater-refusal" },
            failureSentence(wording, work.failure),
          ),
          // Two buttons, always together: trying again is the cheap answer
          // and the download page is the one that always works.
          h(
            "div",
            { className: "ls-updater-actions" },
            h(
              "button",
              {
                tabIndex: 0,
                type: "button",
                className: classes.secondary,
                onClick: () => void work.check(),
              },
              wording.retry,
            ),
            h(
              BrowserButton,
              {
                className: classes.quiet,
                open: updater.openDownloadPage,
                wording,
                ownSentence,
              },
              wording.downloadPage,
            ),
          ),
        ),
      !unavailable &&
        !work.failedAt &&
        status.state === "upToDate" &&
        lastSuccess !== undefined &&
        h("p", { className: "ls-updater-state" }, wording.upToDate),
      h("span", { className: classes.hidden }, work.announcement),
    ),
    status.state === "available" &&
      h(AvailableUpdate, { status, work, savesRunning, shared }),
    // The person's choice, shown only where the app turned automatic checks
    // on: where it did not, there is nothing for a person to choose.
    !unavailable &&
      status.automatic &&
      h(
        "div",
        { className: "ls-updater-auto" },
        h(
          "div",
          { className: classes.toggle },
          h("input", {
            type: "checkbox",
            tabIndex: 0,
            id: toggleId,
            checked: automatic,
            onChange: (event) => {
              store.writeAutomatic(event.target.checked);
              setAutomatic(event.target.checked);
              // Turned on, a check that is already overdue runs now.
              onScheduleChange?.();
            },
          }),
          h(
            "label",
            { htmlFor: toggleId, className: "ls-updater-toggle-label" },
            wording.automaticLabel,
          ),
        ),
        h("p", { className: "ls-updater-auto-note" }, wording.automaticNote),
      ),
  );
}
