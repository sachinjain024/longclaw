import { useRef, useState, type ReactNode } from "react";
import {
  dividers,
  paneRects,
  withShare,
  type PaneRect,
  type SplitPath,
  type TerminalLayout,
} from "./terminalLayout";

/** A share as a CSS percentage. */
const percent = (share: number) => `${share * 100}%`;

/**
 * A terminal's panes, laid out (LC-291a 5.1): side by side for a vertical
 * split (⌘D), stacked for a horizontal one (⇧⌘D), with a divider on each
 * split that a drag moves.
 *
 * Every pane is a child of one box, placed by its share of it, rather than
 * nested in its split: a split or a close changes where a pane sits, never
 * its parent, so its shell's view is not torn down and attached again.
 *
 * A divider is pointer-only. A split terminal is one Tab stop (ticket
 * § Terminals), whose keys are the shell's but for ⌥⌘ + arrows between panes;
 * no key resizes a pane, so a divider is not a stop and says nothing to a
 * screen reader.
 */
export function TerminalSplits(props: {
  layout: TerminalLayout;
  /** The pane with focus, outlined while the terminal is split. */
  focused: string;
  /** One pane, given its place and the count, for its label. */
  renderPane: (id: string, index: number, total: number) => ReactNode;
  /** A divider let go: the split at `path` takes `share`. */
  onResize: (path: SplitPath, share: number) => void;
  /** Focus arrived in a pane: a click, or Tab. */
  onFocusPane?: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  /** A divider being dragged: drawn from here until it is let go. */
  const [dragging, setDragging] = useState<{
    path: SplitPath;
    share: number;
  }>();
  const layout = dragging
    ? withShare(props.layout, dragging.path, dragging.share)
    : props.layout;
  const rects = [...paneRects(layout)];
  const split = rects.length > 1;
  return (
    <div
      className="terminal-splits"
      ref={box}
      data-split={split ? "" : undefined}
      data-resizing={dragging ? "" : undefined}
    >
      {rects.map(([id, rect], index) => (
        <div
          key={id}
          className="terminal-cell"
          data-pane={id}
          data-focused={split && id === props.focused ? "" : undefined}
          data-edge-left={rect.x > 0 ? "" : undefined}
          data-edge-top={rect.y > 0 ? "" : undefined}
          style={place(rect)}
          onFocus={() => props.onFocusPane?.(id)}
        >
          {props.renderPane(id, index, rects.length)}
        </div>
      ))}
      {dividers(layout).map((line) => {
        const vertical = line.direction === "vertical";
        const at = vertical
          ? line.rect.x + line.rect.width * line.share
          : line.rect.y + line.rect.height * line.share;
        return (
          <div
            key={line.path.join(".") || "root"}
            className="terminal-divider"
            data-direction={line.direction}
            aria-hidden="true"
            style={
              vertical
                ? {
                    left: percent(at),
                    top: percent(line.rect.y),
                    height: percent(line.rect.height),
                  }
                : {
                    top: percent(at),
                    left: percent(line.rect.x),
                    width: percent(line.rect.width),
                  }
            }
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              setDragging({ path: line.path, share: line.share });
            }}
            onPointerMove={(event) => {
              if (!dragging || !box.current) return;
              const bounds = box.current.getBoundingClientRect();
              const share = vertical
                ? ((event.clientX - bounds.left) / bounds.width - line.rect.x) /
                  line.rect.width
                : ((event.clientY - bounds.top) / bounds.height - line.rect.y) /
                  line.rect.height;
              if (Number.isFinite(share))
                setDragging({ path: line.path, share });
            }}
            onPointerUp={() => {
              if (!dragging) return;
              setDragging(undefined);
              props.onResize(dragging.path, dragging.share);
            }}
            onPointerCancel={() => setDragging(undefined)}
          />
        );
      })}
    </div>
  );
}

function place(rect: PaneRect) {
  return {
    left: percent(rect.x),
    top: percent(rect.y),
    width: percent(rect.width),
    height: percent(rect.height),
  };
}
