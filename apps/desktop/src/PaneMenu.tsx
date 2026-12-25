import { useRef } from "react";
import { copyToClipboard } from "./clipboard";
import { MenuList, type MenuItem } from "./MenuList";
import { useMutationStore } from "./mutations";
import { usePointPlacement, type Point } from "./popover";
import { mayBeImage } from "./terminalFiles";
import type { SplitDirection } from "./terminalLayout";

/** What a pane's menu does, given the pane's own terminal. */
export interface PaneActions {
  /** The selected text, or nothing. */
  selection: () => string;
  /** Types the text into the shell as a paste (bracketed where asked). */
  paste: (text: string) => void;
  /**
   * _Paste_ when the clipboard's text `mayBeImage`: copied files, an image,
   * or else the text.
   */
  pasteFiles: (text: string) => void;
  selectAll: () => void;
  clear: () => void;
  /** _Close Pane_: ⌘W's close, asking first when anything runs (3.6). */
  close?: () => void;
  /** _Split Vertically_ and _Split Horizontally_: this pane, split (5.1). */
  split?: (direction: SplitDirection) => void;
}

/**
 * A pane's right-click menu (LC-291a 3.3; copy deck `menu.pane.*`): Copy,
 * Paste, Select All and Clear Terminal, then a rule, _Split Vertically_ and
 * _Split Horizontally_ (5.1), and _Close Pane_ (3.6), which closes the
 * terminal with its last pane, as ⌘W does.
 */
export function paneMenuItems(actions: PaneActions): MenuItem[] {
  const raise = useMutationStore.getState().raise;
  const { close, split } = actions;
  const below: MenuItem[] = [
    ...(split
      ? [
          {
            kind: "action" as const,
            id: "split-vertical",
            label: "Split Vertically",
            hint: "⌘D",
            run: () => split("vertical"),
          },
          {
            kind: "action" as const,
            id: "split-horizontal",
            label: "Split Horizontally",
            hint: "⇧⌘D",
            run: () => split("horizontal"),
          },
        ]
      : []),
    ...(close
      ? [
          {
            kind: "action" as const,
            id: "close",
            label: "Close Pane",
            hint: "⌘W",
            run: close,
          },
        ]
      : []),
  ];
  const closing: MenuItem[] =
    below.length > 0 ? [{ kind: "rule", id: "close-rule" }, ...below] : [];
  return [
    {
      kind: "action",
      id: "copy",
      label: "Copy",
      hint: "⌘C",
      run: () => {
        const text = actions.selection();
        if (!text) return;
        void copyToClipboard(text, {
          done: "Copied",
          failed: "Could not copy the selection",
        });
      },
    },
    {
      kind: "action",
      id: "paste",
      label: "Paste",
      hint: "⌘V",
      run: () => {
        navigator.clipboard.readText().then(
          (text) => {
            if (mayBeImage(text)) actions.pasteFiles(text);
            else actions.paste(text);
          },
          () => raise({ message: "Could not paste", tone: "danger" }),
        );
      },
    },
    {
      kind: "action",
      id: "select-all",
      label: "Select All",
      hint: "⌘A",
      run: actions.selectAll,
    },
    {
      kind: "action",
      id: "clear",
      label: "Clear Terminal",
      run: actions.clear,
    },
    ...closing,
  ];
}

/** The menu itself, at the pointer. */
export function PaneMenu(props: {
  point: Point;
  actions: PaneActions;
  onClose: () => void;
}) {
  const popover = useRef<HTMLDivElement>(null);
  const position = usePointPlacement(props.point, popover);
  return (
    <MenuList
      label="Terminal pane actions"
      items={paneMenuItems(props.actions)}
      position={position}
      popoverRef={popover}
      onDismiss={props.onClose}
    />
  );
}
