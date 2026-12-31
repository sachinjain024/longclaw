// The tests that change the machine refuse to run on a person's computer.

import assert from "node:assert/strict";
import { test } from "node:test";

import { ASKED_FOR, skippedHere } from "./runner-only.mjs";

const RUNNER = {
  [ASKED_FOR]: "1",
  GITHUB_ACTIONS: "true",
  RUNNER_ENVIRONMENT: "github-hosted",
};

test("the tests that change the machine are skipped unless they are asked for", () => {
  assert.match(skippedHere({}, "win32"), /is not set/);
  assert.match(skippedHere({ ...RUNNER, [ASKED_FOR]: "" }, "win32"), /not set/);
});

test("asked for anywhere but on GitHub's own Windows machine, they refuse", () => {
  const { GITHUB_ACTIONS, RUNNER_ENVIRONMENT, ...onlyAsked } = RUNNER;
  for (const [env, platform] of [
    [onlyAsked, "win32"],
    [{ ...RUNNER, GITHUB_ACTIONS: undefined }, "win32"],
    [{ ...RUNNER, RUNNER_ENVIRONMENT: "self-hosted" }, "win32"],
    [{ ...RUNNER, RUNNER_ENVIRONMENT: undefined }, "win32"],
    [RUNNER, "darwin"],
    [RUNNER, "linux"],
  ])
    assert.throws(() => skippedHere(env, platform), /will not run here/);
});

test("asked for on GitHub's own Windows machine, they run", () => {
  assert.equal(skippedHere(RUNNER, "win32"), undefined);
});
