/**
 * Build-time feature flags, as Vite `define`s. Every Vite config the app's
 * source is built by spreads these in, so a flag the source reads is defined in
 * every bundle, the perf harness's included.
 *
 * `__LONGCLAW_TERMINALS__` is LC-291a's flag. It is true only when the build
 * environment sets `LONGCLAW_TERMINALS=1`, which `npm run dev` does and nothing
 * on the release path may (`release:audit` holds that). The same variable is
 * the switch for both halves: `npm run dev` passes the Cargo `terminals`
 * feature alongside it, so the page and the host agree. Read it through
 * `src/features.ts` rather than naming the define.
 */
export function buildFlags(
  env: Record<string, string | undefined> = process.env,
): Record<string, string> {
  return {
    __LONGCLAW_TERMINALS__: JSON.stringify(env.LONGCLAW_TERMINALS === "1"),
  };
}
