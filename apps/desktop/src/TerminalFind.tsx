import { useState, type Ref } from "react";
import { isComposing } from "./keyContext";

/**
 * ⌘F in a terminal: finds in the pane's scrollback with xterm's search
 * add-on (LC-291a 3.5; copy deck `term.find.*`).
 *
 * It floats over the pane's top right rather than taking a row, because a
 * row would shrink the pane and resize the PTY under whatever is running.
 * Typing finds from the match it is on; Return steps forward, ⇧Return back.
 * Nothing in it is the shell, so `Esc` anywhere in the bar, its buttons
 * included, is its own: it closes the bar and the pane takes focus back.
 */
export function TerminalFind(props: {
  /** The terminal's name, for the field's label. */
  name: string;
  onFind: (
    query: string,
    direction: "next" | "previous",
    options?: { incremental: boolean },
  ) => boolean;
  /** The query was emptied: no match should still be showing. */
  onClear: () => void;
  onClose: () => void;
  /** The field, so ⌘F with the bar already open can go back to it. */
  ref?: Ref<HTMLInputElement>;
}) {
  const [query, setQuery] = useState("");
  const [missing, setMissing] = useState(false);

  function step(direction: "next" | "previous") {
    if (!query) return;
    setMissing(!props.onFind(query, direction));
  }

  return (
    <div
      className="terminal-find"
      role="search"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Mid-composition, Esc cancels the IME's candidate, not the search.
        if (isComposing(event.nativeEvent)) return;
        event.preventDefault();
        event.stopPropagation();
        props.onClose();
      }}
    >
      <input
        ref={props.ref}
        autoFocus
        className="input compact"
        type="text"
        name="longclaw-terminal-find"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label={`Find in ${props.name}`}
        placeholder="Find"
        value={query}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          const next = event.target.value;
          setQuery(next);
          if (!next) {
            props.onClear();
            setMissing(false);
            return;
          }
          setMissing(!props.onFind(next, "next", { incremental: true }));
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          // Mid-composition, Return commits the IME's candidate.
          if (isComposing(event.nativeEvent)) return;
          event.preventDefault();
          step(event.shiftKey ? "previous" : "next");
        }}
      />
      <span className="terminal-find-status" role="status">
        {missing ? "No matches" : ""}
      </span>
      <button
        type="button"
        tabIndex={0}
        className="icon-button"
        aria-label="Previous match"
        title="Previous Match ⇧↵"
        onClick={() => step("previous")}
      >
        <ChevronIcon up />
      </button>
      <button
        type="button"
        tabIndex={0}
        className="icon-button"
        aria-label="Next match"
        title="Next Match ↵"
        onClick={() => step("next")}
      >
        <ChevronIcon />
      </button>
      <button
        type="button"
        tabIndex={0}
        className="icon-button"
        aria-label="Close find"
        title="Close Find Esc"
        onClick={props.onClose}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M4 4l8 8M12 4l-8 8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
}

function ChevronIcon(props: { up?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d={props.up ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
