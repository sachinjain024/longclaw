import { useRef } from "react";
import { copyToClipboard } from "./clipboard";
import { MenuList, type MenuItem } from "./MenuList";
import { useMutationStore } from "./mutations";
import { usePointPlacement, type Point } from "./popover";

/** What a pane's menu does, given the pane's own terminal. */
export interface PaneActions {
  /** The selected text, or nothing. */
  selection: () => string;
  /** Types the text into the shell as a paste (bracketed where asked). */
  paste: (text: string) => void;
  selectAll: () => void;
  clear: () => void;
}

/**
 * A pane's right-click menu (LC-291a 3.3; copy deck `menu.pane.*`): Copy,
 * Paste, Select All and Clear Terminal. The rule and the splits and _Close
 * Pane_ under it arrive with splits (5.1) and ⌘W (3.6).
 */
export function paneMenuItems(actions: PaneActions): MenuItem[] {
  const raise = useMutationStore.getState().raise;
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
            if (text) actions.paste(text);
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
