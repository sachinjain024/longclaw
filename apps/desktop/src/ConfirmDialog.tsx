/**
 * The confirm a destructive action goes behind (`screen-specs.md:349-350`).
 *
 * There is one destructive-looking action in v0 — **Remove from app** — and it
 * fired on the first click, from a red button, with its guarantee unstated
 * (D-44, LC-144). The dialog exists to say the guarantee at the moment it is
 * doubted: the folder and every ticket file in it stay on disk, and the only
 * thing removed is this app's reference to them.
 *
 * Focus opens on **Cancel**, deliberately: `Enter` on a dialog nobody read is
 * how a confirm becomes the click it was meant to interrupt. The rest is the
 * focus map's rules for a modal — focus is held until the dialog is dismissed
 * and returned to whatever opened it (`keyboard-focus-map.md:16-23`) — and `Esc`
 * cancels, stopping there rather than walking on to the surface behind it, which
 * is the rung the menus own too.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { holdFocus, useModalEntry } from "./modalFocus";
import { RunningList } from "./RunningList";
import { REMOVE_COPY, type RunningLine } from "./terminalClose";
import type { ProjectReference } from "./types";

export function ConfirmDialog(props: {
  /**
   * `ReactNode` rather than a string because one caller's title is the answer
   * rather than the question: the command-line offer swaps its own heading for
   * a check mark and a `<code>` span once the install lands (LC-249a). The
   * accessible name still comes off the `h2`, so what goes in here is what a
   * screen reader reads out.
   */
  title: ReactNode;
  /** Why this is safe, in the caller's words: it knows what it is removing. */
  body: ReactNode;
  /**
   * `null` when there is nothing left to confirm — a dialog whose body holds
   * its own action, or one that has become something to read rather than to
   * answer (`CommandLineInstall.tsx`). Two buttons saying the same thing is
   * what that would otherwise be.
   */
  confirmLabel: string | null;
  /**
   * What the way out is called. `Cancel` is right for a confirm and wrong for a
   * dialog that has already done what it was going to do.
   *
   * `null` removes it, which only a dialog with nothing left to refuse may ask
   * for: the offer after a successful install is one button reading `Done`, and
   * a `Cancel` beside it would offer to undo something this dialog cannot undo.
   * Focus opens on the confirm instead — the same rule, since with one button
   * the safe answer and the only answer are the same button.
   */
  cancelLabel?: string | null;
  /**
   * How the confirm button reads. `danger` is the default because **Remove from
   * app** was the only caller for a while; a dialog that asks *which project* a
   * write lands in is an ordinary choice and must not be dressed as a
   * destructive one (LC-188).
   */
  confirmTone?: "danger" | "primary";
  /** Optional for the same reason `confirmLabel` is nullable: a dialog with no
   *  confirm button has nothing to hand a handler to. */
  onConfirm?: () => void;
  /** The confirm is pressed and its write is out. A frame rather than a stage:
   *  nothing behind it is waiting on the person (LC-249a). */
  confirmDisabled?: boolean;
  /**
   * The way out is held too: the button, `Esc` and the scrim. For the one
   * moment a dialog may not be answered — while macOS's password sheet is up
   * over it, and dismissing would report a skip over an install still being
   * decided (LC-285r).
   */
  cancelDisabled?: boolean;
  /**
   * The wider box, for the offer, whose body carries a terminal block that
   * 420px breaks badly. A named modifier rather than a `className` the caller
   * fills in: the one class this takes is part of this component's vocabulary,
   * and a free-text hook is an invitation to restyle the dialog from outside
   * it. The base width stays where it is on purpose — the delete confirmations
   * are two sentences and widening them would be widening the wrong dialog.
   */
  wide?: boolean;
  /**
   * The dialog's `id`, for a caller that must tell this dialog from any
   * other: _Restart Terminals_' warning, whose own focus moves are not the
   * person leaving it (LC-291a 17.4).
   */
  id?: string;
  onCancel: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);

  // Entry and exit in one place, and in this order deliberately: whatever raised
  // the dialog is read *before* focus moves into it, so the ref holds the opener
  // rather than the button this effect is about to focus. An `autoFocus` on
  // Cancel would have run first and left this reading itself.
  //
  // Rule 3 owns the return. A confirmed removal takes its own opener off the
  // screen with it, and focusing an element that is no longer in the document
  // does nothing — which is the right answer, not a special case.
  //
  // Cancel where there is one, and where there is not, the only button there
  // is. `??` rather than a branch: a dialog can have neither — one whose body
  // holds its own action — and focusing nothing is the honest answer there,
  // not an error.
  useModalEntry(() => cancel.current ?? confirm.current);

  /**
   * A control that disables itself under the pointer takes focus with it: the
   * browser blurs a focused element the moment it becomes disabled, and focus
   * lands on the document body — outside the dialog, which is the one place
   * rule 5 says it may never be. So when the confirm comes back, it is given
   * focus back, but only if nothing inside the dialog has it: a person who
   * tabbed to Cancel while the write was out has made a choice, and taking it
   * off them would be worse than the thing this fixes.
   */
  useEffect(() => {
    if (props.confirmDisabled) return;
    if (dialog.current?.contains(document.activeElement)) return;
    confirm.current?.focus();
  }, [props.confirmDisabled]);

  return (
    // Clicking away is the same answer as Cancel, which is how the prototype's
    // scrim behaves (`prototype.js` — `overlay-dismiss`). Only the scrim itself:
    // a click inside the dialog is not a click past it.
    <div
      className="modal-scrim"
      role="presentation"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        if (!props.cancelDisabled) props.onCancel();
      }}
    >
      <div
        ref={dialog}
        id={props.id}
        className={props.wide ? "confirm-dialog wide" : "confirm-dialog"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => {
          if (event.key === "Tab") {
            holdFocus(dialog, event);
            return;
          }
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          if (!props.cancelDisabled) props.onCancel();
        }}
      >
        <h2 id={titleId}>{props.title}</h2>
        <div className="confirm-body">{props.body}</div>
        <div className="confirm-actions">
          {props.cancelLabel !== null && (
            <button
              ref={cancel}
              tabIndex={0}
              className="secondary"
              type="button"
              disabled={props.cancelDisabled}
              onClick={props.onCancel}
            >
              {props.cancelLabel ?? "Cancel"}
            </button>
          )}
          {props.confirmLabel !== null && (
            <button
              ref={confirm}
              tabIndex={0}
              className={props.confirmTone ?? "danger"}
              type="button"
              disabled={props.confirmDisabled}
              onClick={props.onConfirm}
            >
              {props.confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * What **Remove from app** asks before it does anything, from either of the two
 * places that offer it (`screen-specs.md:347-350`).
 *
 * One component rather than one per surface, because the guarantee is the point:
 * the same action must not repeat it in two different sets of words, and it must
 * not be stated on one screen and skipped on the other — which is what happened
 * while the settings panel's copy of the button went straight through.
 *
 * It lives beside the dialog it fills in rather than in `App`, because the
 * second caller is the settings dialog (LC-129) and a component reaching back
 * into `App` for it would be an import cycle.
 */
export function RemoveProjectConfirm(props: {
  project: ProjectReference;
  /**
   * With the terminals flag on (LC-291a 3.9), what removing will close: the
   * project's live terminals, as `removalLines` gives them. Its presence is
   * what switches the body to the copy settled in review of scene I
   * (`remove.body`, `remove.terminals`); release builds pass nothing and keep
   * today's.
   */
  terminals?: { shown: readonly RunningLine[]; more: number };
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const terminals = props.terminals;
  return (
    <ConfirmDialog
      title={`Remove “${props.project.name}” from LongClaw?`}
      body={
        terminals ? (
          <>
            <p>{REMOVE_COPY.body}</p>
            {terminals.shown.length > 0 && (
              <>
                <p>{REMOVE_COPY.terminals}</p>
                <RunningList
                  lines={terminals.shown}
                  more={terminals.more}
                  moreText={REMOVE_COPY.more}
                />
              </>
            )}
          </>
        ) : (
          <p>
            The folder <code>{props.project.rootPath}</code> and every ticket
            file in it <strong>stay on disk, untouched</strong>. You can open it
            again anytime.
          </p>
        )
      }
      confirmLabel="Remove from app"
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    />
  );
}
