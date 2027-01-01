// Keeps a test that changes the machine off a person's own computer.
//
// The tests of installers on Windows install and break the demo app, change a
// Windows policy and turn on a record of every program that is started. They
// put all of it back, and a run that is cut short cannot. So they need a
// machine that is thrown away.

/** Set by the one CI step that runs these tests, and by nothing else. */
export const ASKED_FOR = "LONGSHELL_DEMO_INSTALLER_TESTS";

/**
 * Why the tests are not run here, or undefined if they may be.
 *
 * Nobody asked for them: they are skipped. Somebody did, and this is not one
 * of GitHub's own Windows machines: this throws, before anything is changed.
 * Setting the one variable is therefore never enough, on a person's computer
 * or on a CI machine that is kept between runs.
 */
export function skippedHere(env = process.env, platform = process.platform) {
  if (!env[ASKED_FOR])
    return `it changes the machine, and ${ASKED_FOR} is not set`;
  const thrownAway =
    platform === "win32" &&
    env.GITHUB_ACTIONS === "true" &&
    env.RUNNER_ENVIRONMENT === "github-hosted";
  if (!thrownAway)
    throw new Error(
      `${ASKED_FOR} is set, and this is not one of GitHub's own Windows machines. ` +
        "These tests install software and change the machine's settings, so they will not run here.",
    );
  return undefined;
}
