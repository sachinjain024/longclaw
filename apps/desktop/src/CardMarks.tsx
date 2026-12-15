/**
 * The marks on a board card's status row (LC-291a 3.7; ticket § Terminals,
 * _The card's lower rows_, and review of scene L): the type as an icon, and
 * the checklist as a pie. Both are a fixed width, so the row never has to
 * shorten anything to fit (the fullest, a project's own type, 13pt and 12/31,
 * fits the row's 224px).
 */

import type { ReactNode } from "react";
import type { ResolvedLabel } from "./labels";

/** 12px marks, drawn in the stroke the prototype's scene L draws them in. */
function Mark(props: { children: ReactNode }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {props.children}
    </svg>
  );
}

const BUG = (
  <>
    <ellipse cx="8" cy="9.2" rx="3.1" ry="3.9" />
    <path d="M8 5.6v7.4M4.9 7.6H2.6M11.1 7.6h2.3M4.9 10.6H2.6M11.1 10.6h2.3M6.1 3.4l1 1.3M9.9 3.4l-1 1.3" />
  </>
);
const FEATURE = (
  <path d="M8 2.5l1.6 3.4 3.7.4-2.8 2.5.8 3.7L8 10.6l-3.3 1.9.8-3.7-2.8-2.5 3.7-.4z" />
);
const TASK = (
  <>
    <rect x="2.5" y="2.5" width="11" height="11" rx="2.5" />
    <path d="M5.5 8.2l1.8 1.8 3.4-3.6" />
  </>
);
const CHORE = (
  <path d="M10.4 2.7a3 3 0 0 0-3.5 3.9L2.9 10.6a1.4 1.4 0 0 0 2 2l4-4a3 3 0 0 0 3.9-3.5l-1.9 1.9-1.7-.4-.4-1.7z" />
);
const IMPROVEMENT = <path d="M8 13V3.5M4 7.5l4-4 4 4" />;
const DOCS = (
  <>
    <path d="M4 2.5h5l3 3v8H4z" />
    <path d="M9 2.5v3h3M6 9h4M6 11.2h4" />
  </>
);
/** Any type a project names itself. */
const OTHER = <path d="M8 2.5l5.5 5.5L8 13.5 2.5 8z" />;

/**
 * A type's glyph, by its slug. Types are a project's own vocabulary
 * (`longclaw.yaml`), so the common slugs have a glyph and every other type
 * the diamond; the name is always the tooltip and the read-out.
 */
const TYPE_GLYPHS: Record<string, ReactNode> = {
  bug: BUG,
  feature: FEATURE,
  task: TASK,
  chore: CHORE,
  improve: IMPROVEMENT,
  improvement: IMPROVEMENT,
  docs: DOCS,
};

/**
 * The type as an icon in the type's own label colour (copy deck
 * `card.type.aria`, `Type: {name}`; its name is the tooltip).
 */
export function TypeIcon(props: { type: ResolvedLabel }) {
  const { type } = props;
  return (
    <span
      className={`type-icon type-${type.color}`}
      role="img"
      aria-label={`Type: ${type.name}`}
      title={type.name}
    >
      <Mark>{TYPE_GLYPHS[type.slug] ?? OTHER}</Mark>
    </span>
  );
}

/** The ring's radius and the slice's: one stroke dashed to the share. */
const SLICE = 3;
const CIRCUMFERENCE = 2 * Math.PI * SLICE;

/**
 * The checklist as a 12px pie filled to its share, exactly rather than in
 * steps, in place of the 44px meter. Beside the fraction, which says it in
 * words, so it is decorative. A finished checklist draws none.
 */
export function ChecklistPie(props: { share: number }) {
  const share = Math.max(0, Math.min(1, props.share));
  return (
    <svg
      className="progress-pie"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
    >
      <circle
        cx="6"
        cy="6"
        r="5.25"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <circle
        cx="6"
        cy="6"
        r={SLICE}
        fill="none"
        stroke="currentColor"
        strokeWidth={2 * SLICE}
        strokeDasharray={`${(share * CIRCUMFERENCE).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`}
        transform="rotate(-90 6 6)"
      />
    </svg>
  );
}
