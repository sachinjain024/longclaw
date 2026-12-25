/**
 * Settings → Terminal (LC-309v): how a terminal behaves on this Mac. App-wide
 * and kept in the device preferences, not in the project's file.
 */

import { useEffect, useId, useState } from "react";
import {
  readOptionAsAlt,
  readTerminalFont,
  rememberOptionAsAlt,
  rememberTerminalFont,
} from "./devicePreferences";
import {
  cleanFamily,
  defaultFontName,
  fontProblem,
  loadFamily,
  TERMINAL_FAMILY_MAX,
  TERMINAL_SIZE_DEFAULT,
  TERMINAL_SIZE_MAX,
  TERMINAL_SIZE_MIN,
  type FontProblem,
  type TerminalFont,
} from "./terminalFont";
import type { OptionAsAlt } from "./terminalKeys";

/** The pane's copy, by id. */
export const TERMINAL_COPY = {
  /** `settings.terminal.intro` */
  intro:
    "These settings apply to every terminal on this Mac. They are not stored in the project.",
  /** `settings.terminal.font.label` */
  fontLabel: "Font",
  /** `settings.terminal.font.does` */
  fontDoes:
    "The name of a monospaced font on this Mac. Leave it empty for the default.",
  /** `settings.terminal.font.missing` and `.proportional`: the field above
   *  them holds the name. */
  fontProblem: {
    missing: (used: string) =>
      `This font is not installed. Terminals use ${used}.`,
    proportional: (used: string) =>
      `This font is not monospaced. Terminals use ${used}.`,
  } satisfies Record<FontProblem, (used: string) => string>,
  /** `settings.terminal.size.label` */
  sizeLabel: "Font size",
  /** `settings.terminal.size.smaller` and `.larger` */
  smaller: "Smaller",
  larger: "Larger",
  /** `settings.terminal.size.value` */
  size: (pixels: number) => `${pixels} px`,
  /** `settings.terminal.size.does` */
  sizeDoes:
    "⌘+ and ⌘− zoom the whole app, so terminals grow and shrink from this size.",
  /** `settings.terminal.font.reset` */
  reset: "Reset font and size",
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

/** The font and size, applied to every open terminal as they are chosen. */
function FontSettings() {
  const [font, setFont] = useState(readTerminalFont);
  const [name, setName] = useState(font.family ?? "");
  const [problem, setProblem] = useState<FontProblem>();
  const [used] = useState(() => defaultFontName());
  const nameId = useId();
  const nameDoesId = useId();
  const problemId = useId();
  const sizeId = useId();
  const sizeDoesId = useId();
  const saved = font.family ?? "";
  const size = font.size ?? TERMINAL_SIZE_DEFAULT;

  useEffect(() => {
    setProblem(undefined);
    if (!saved) return;
    let current = true;
    void loadFamily(saved).then(() => {
      if (current) setProblem(fontProblem(saved));
    });
    return () => {
      current = false;
    };
  }, [saved]);

  const choose = (next: TerminalFont) => {
    rememberTerminalFont(next);
    const kept = readTerminalFont();
    setFont(kept);
    setName(kept.family ?? "");
  };
  const commitName = () => {
    const family = cleanFamily(name);
    // Only an empty field asks for the default. One of nothing but invisible
    // characters names no font, so the one before it stays.
    if (!family && name.trim()) setName(saved);
    else choose({ ...font, family });
  };
  // It is about the saved name, and not one still being typed.
  const shown = name === saved ? problem : undefined;
  const step = (by: 1 | -1) => {
    const next = size + by;
    if (next < TERMINAL_SIZE_MIN || next > TERMINAL_SIZE_MAX) return;
    choose({ ...font, size: next });
  };

  return (
    <>
      <div className="settings-row settings-field">
        <label htmlFor={nameId}>{TERMINAL_COPY.fontLabel}</label>
        <div className="field-row">
          <input
            id={nameId}
            className="input"
            value={name}
            placeholder={used}
            maxLength={TERMINAL_FAMILY_MAX}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-describedby={shown ? problemId : nameDoesId}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                commitName();
              }
              // As the project's Name does: Esc reverts a field that has been
              // typed into, and otherwise is the panel's.
              if (event.key !== "Escape" || name === saved) return;
              event.stopPropagation();
              setName(saved);
            }}
            onBlur={commitName}
          />
        </div>
        {/* One of the notes shows, in room kept for the tallest of them. A
            press on a control below also commits the name, so a note that
            moved the control would lose the click. */}
        <div className="font-notes">
          <p className="settings-note" id={nameDoesId} data-unseen={!!shown}>
            {TERMINAL_COPY.fontDoes}
          </p>
          {Object.entries(TERMINAL_COPY.fontProblem).map(([id, note]) => (
            <p className="settings-note" key={id} aria-hidden data-unseen>
              {note(used)}
            </p>
          ))}
          <p
            className="settings-note font-problem"
            id={problemId}
            role="status"
          >
            {shown && TERMINAL_COPY.fontProblem[shown](used)}
          </p>
        </div>
      </div>
      <div className="settings-row">
        <span className="settings-label" id={sizeId}>
          {TERMINAL_COPY.sizeLabel}
        </span>
        <div className="field-row size-row">
          <div
            className="appearance-segment size-segment"
            role="group"
            aria-labelledby={sizeId}
            aria-describedby={sizeDoesId}
          >
            {/* Not `disabled` at an end: the press that got there would drop
                its own focus. */}
            <button
              type="button"
              tabIndex={0}
              aria-label={TERMINAL_COPY.smaller}
              aria-disabled={size === TERMINAL_SIZE_MIN}
              onClick={() => step(-1)}
            >
              −
            </button>
            <output>{TERMINAL_COPY.size(size)}</output>
            <button
              type="button"
              tabIndex={0}
              aria-label={TERMINAL_COPY.larger}
              aria-disabled={size === TERMINAL_SIZE_MAX}
              onClick={() => step(1)}
            >
              +
            </button>
          </div>
          <button
            type="button"
            tabIndex={0}
            className="secondary"
            onClick={() => choose({})}
          >
            {TERMINAL_COPY.reset}
          </button>
        </div>
        <p className="settings-note" id={sizeDoesId}>
          {TERMINAL_COPY.sizeDoes}
        </p>
      </div>
    </>
  );
}

export function TerminalSection() {
  const [option, setOption] = useState(readOptionAsAlt);
  const labelId = useId();
  const doesId = useId();
  return (
    <>
      <p className="settings-subhead">{TERMINAL_COPY.intro}</p>
      <FontSettings />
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
