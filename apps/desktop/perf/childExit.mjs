/**
 * Resolves `true` once `child` has exited, or `false` if it has not within
 * `ms`. A child that exited before the call resolves `true` at once: its
 * `exit` event has already fired and will not fire again.
 *
 * `exit`, not `close`: `close` also waits for the child's stdio to end, and a
 * process the app spawned can hold those pipes open after the app is gone.
 */
export function waitForExit(child, ms) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      resolve(false);
    }, ms);
    child.once("exit", onExit);
  });
}
