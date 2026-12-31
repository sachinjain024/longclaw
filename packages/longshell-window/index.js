// The window's half of the window plugin: the calls to it, the event its zoom
// menu items send, and the levels a page can be drawn at. It imports nothing,
// so a page with no build step can load it as it is.

/** The plugin's commands, as `invoke` names them. */
const COMMAND = "plugin:longshell-window|";

/** The event a pressed zoom menu item sends. Its payload is the intent. */
export const ZOOM_EVENT = "longshell-window://zoom";

/** Every level a page can be drawn at, as a percentage, smallest first. */
export const ZOOM_LADDER = Object.freeze([
  50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200,
]);

/** Actual size: the level of a page nothing has zoomed. */
export const ZOOM_ACTUAL_SIZE = 100;

/**
 * The calls to the plugin. `invoke` is Tauri's, from `@tauri-apps/api/core` or
 * `window.__TAURI__.core`, and `listen` from `@tauri-apps/api/event` or
 * `window.__TAURI__.event`.
 */
export function createWindowCalls({ invoke, listen }) {
  return {
    /** What the launch gave back of where the window was left. */
    restored: () => invoke(`${COMMAND}restored`),
    /**
     * One step: "in", "out", or "reset" for actual size. The answer is the
     * level now in force, for the app to store.
     */
    zoom: (intent) => invoke(`${COMMAND}zoom`, { intent }),
    /**
     * Puts back a level the app stored. The answer is null for a level that
     * is not on the ladder. Nothing is applied then, and the app should drop
     * what it stored.
     */
    restoreZoom: (level) => invoke(`${COMMAND}restore_zoom`, { level }),
    /**
     * Calls `handler` with the intent of each zoom menu item a person
     * presses. The item zooms nothing itself, so the handler calls `zoom`.
     * Gives back what stops the listening.
     */
    onZoomRequest: (handler) =>
      listen(ZOOM_EVENT, ({ payload }) => handler(payload)),
  };
}
