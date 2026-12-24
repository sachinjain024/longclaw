/**
 * Settings → Terminal (LC-309v): how a terminal behaves on this Mac. App-wide
 * and kept in the device preferences, not in the project's file.
 */

import { useId, useState } from "react";
import { readOptionAsAlt, rememberOptionAsAlt } from "./devicePreferences";
import type { OptionAsAlt } from "./terminalKeys";

/** The pane's copy, by id. */
export const TERMINAL_COPY = {
  /** `settings.terminal.intro` */
  intro:
    "These settings apply to every terminal on this Mac. They are not stored in the project.",
  /** `settings.terminal.option.label` */
  optionLabel: "Option (⌥) as Alt",
  /** `settings.terminal.option.auto` and its neighbours */
  option: {
    auto: "Auto",
    on: "On",
    off: "Off",
    left: "Left only",
    right: "Right only",
  } satisfies Record<OptionAsAlt, string>,
  /** `settings.terminal.option.does` */
  optionDoes:
    "As Alt, ⌥ works shell shortcuts: ⌥B and ⌥F move by word, and ⌥D deletes one. Otherwise, ⌥ types characters such as é and ©.",
  /** `settings.terminal.option.auto.does` */
  optionAuto:
    "Auto follows your keyboard layout: Alt on U.S. and ABC, characters on any other.",
} as const;

export function TerminalSection() {
  const [option, setOption] = useState(readOptionAsAlt);
  const labelId = useId();
  const doesId = useId();
  return (
    <>
      <p className="settings-subhead">{TERMINAL_COPY.intro}</p>
      <div className="settings-row">
        <span className="settings-label" id={labelId}>
          {TERMINAL_COPY.optionLabel}
        </span>
        <div
          className="appearance-segment option-segment"
          role="group"
          aria-labelledby={labelId}
          aria-describedby={doesId}
        >
          {(
            Object.entries(TERMINAL_COPY.option) as [OptionAsAlt, string][]
          ).map(([id, label]) => (
            <button
              type="button"
              tabIndex={0}
              key={id}
              className={option === id ? "selected" : ""}
              aria-pressed={option === id}
              onClick={() => {
                rememberOptionAsAlt(id);
                setOption(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="settings-note" id={doesId}>
          {TERMINAL_COPY.optionDoes} {TERMINAL_COPY.optionAuto}
        </p>
      </div>
    </>
  );
}
