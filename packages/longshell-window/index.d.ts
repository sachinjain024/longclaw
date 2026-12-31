/** What a page may ask of the zoom. It never names a level. */
export type ZoomIntent = "in" | "out" | "reset";

/** What a launch restored of where the window was left. */
export interface Restored {
  /**
   * What the launch found: nothing saved, a saved place that was used, or
   * one on a display that is no longer connected.
   */
  saved: "none" | "restored" | "displayGone";
  /** Whether the window got its saved size. */
  size: boolean;
  /**
   * Whether the window got its saved position. It is false beside a size
   * that is true where the system does not let an app place its window.
   */
  position: boolean;
  /** Whether the window opened maximized. */
  maximized: boolean;
  /** The display it opened on, or null where the system chose. */
  display: string | null;
}

/** The event a pressed zoom menu item sends. Its payload is the intent. */
export const ZOOM_EVENT: "longshell-window://zoom";

/** Every level a page can be drawn at, as a percentage, smallest first. */
export const ZOOM_LADDER: readonly number[];

/** Actual size: the level of a page nothing has zoomed. */
export const ZOOM_ACTUAL_SIZE: 100;

/** The calls to the plugin. */
export interface WindowCalls {
  /**
   * What the launch gave back of where the window was left, or null if the
   * plugin has not opened a window.
   */
  restored(): Promise<Restored | null>;
  /** One step. The answer is the level now in force, for the app to store. */
  zoom(intent: ZoomIntent): Promise<number>;
  /**
   * Puts back a level the app stored. Null is a level that is not on the
   * ladder: nothing was applied, and the app should drop what it stored.
   */
  restoreZoom(level: number): Promise<number | null>;
  /**
   * Calls `handler` with the intent of each zoom menu item a person presses.
   * Gives back what stops the listening.
   */
  onZoomRequest(handler: (intent: ZoomIntent) => void): Promise<() => void>;
}

/** Tauri's `invoke` and `listen`. */
export interface TauriCalls {
  invoke: (command: string, args?: Record<string, unknown>) => Promise<any>;
  listen: (
    event: string,
    handler: (event: { payload: any }) => void,
  ) => Promise<() => void>;
}

export function createWindowCalls(tauri: TauriCalls): WindowCalls;
