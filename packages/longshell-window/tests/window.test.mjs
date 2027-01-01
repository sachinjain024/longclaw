// The calls to the plugin and the event it sends, with no page and no app: a
// recorded `invoke` and `listen`.
//
// The plugin's half is Rust, and nothing compiles the two together. What they
// agree on is in contract.json. These tests hold this package to it, and the
// plugin's tests/contract.rs holds the plugin to the same file, so a name
// changed on one side fails on that side.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  ZOOM_ACTUAL_SIZE,
  ZOOM_EVENT,
  ZOOM_LADDER,
  createWindowCalls,
} from "../index.js";

const contract = JSON.parse(
  readFileSync(new URL("./contract.json", import.meta.url), "utf8"),
);

test("each call sends the plugin the command and the arguments agreed, and gives back its answer", async () => {
  for (const call of contract.calls) {
    const sent = [];
    const calls = createWindowCalls({
      invoke: async (command, args) => {
        sent.push([command, args ?? {}]);
        return call.answers;
      },
      listen: () => assert.fail("no call listens"),
    });

    const answer = await calls[call.method](...call.arguments);

    assert.deepEqual(sent, [[call.command, call.sends]]);
    assert.equal(answer, call.answers);
  }
});

test("every call the package has is in the contract", () => {
  const calls = createWindowCalls({ invoke() {}, listen() {} });
  const agreed = new Set(contract.calls.map((call) => call.method));

  assert.deepEqual(
    Object.keys(calls).sort(),
    [...agreed, "onZoomRequest"].sort(),
  );
});

test("a call the plugin refuses is refused with the plugin's own error", async () => {
  const refusal = { code: "io", message: "The window could not be zoomed" };
  const calls = createWindowCalls({
    invoke: async () => {
      throw refusal;
    },
    listen() {},
  });

  await assert.rejects(calls.zoom("in"), (error) => error === refusal);
});

test("a zoom menu item reaches the handler as its intent, until the listening stops", async () => {
  const listeners = new Map();
  const calls = createWindowCalls({
    invoke: () => assert.fail("listening calls no command"),
    listen: async (name, listener) => {
      listeners.set(name, listener);
      return () => listeners.delete(name);
    },
  });
  const asked = [];

  const stop = await calls.onZoomRequest((intent) => asked.push(intent));

  assert.deepEqual([...listeners.keys()], [contract.event.name]);
  assert.equal(ZOOM_EVENT, contract.event.name);
  for (const payload of contract.event.payloads)
    listeners.get(contract.event.name)({ payload });
  assert.deepEqual(asked, contract.event.payloads);

  stop();
  assert.equal(listeners.size, 0);
});

test("the levels are the plugin's", () => {
  assert.equal(ZOOM_ACTUAL_SIZE, contract.actualSize);
  assert.deepEqual(ZOOM_LADDER, contract.ladder);
  assert.ok(Object.isFrozen(ZOOM_LADDER));
});
