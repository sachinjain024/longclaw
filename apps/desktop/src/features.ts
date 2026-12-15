/**
 * Features built behind a flag until they launch.
 *
 * `TERMINALS` is LC-291a: the project rail, tabs and terminals land on `main`
 * in slices, and a release build leaves every one of them out. It is a
 * build-time constant (`buildFlags.ts`), so the bundler drops the code behind a
 * false branch rather than shipping it switched off. `npm run dev` turns it on;
 * launch deletes this export and every branch on it.
 *
 * Tests run with it off, as a release does. A test of the flagged surface mocks
 * this module rather than setting the environment.
 */
export const TERMINALS: boolean = __LONGCLAW_TERMINALS__;

// Keep the define beside the dynamic import. Vite emits an xterm chunk even
// for a dead branch when the boolean comes from another module.
export const loadTerminalPane = __LONGCLAW_TERMINALS__
  ? () => import("./TerminalPane")
  : undefined;
