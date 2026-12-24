// @vitest-environment jsdom
/**
 * Which ⌥ is Alt, press by press (LC-309v 6). The event orders are the ones a
 * WKWebView gives: both ⌥ held, letting one go is a second keydown, and a dead
 * key's composition starts before its own keydown.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "./api";
import {
  rememberOptionAsAlt,
  resetDevicePreferences,
} from "./devicePreferences";
import {
  followKeyboardLayout,
  followOptionKey,
  type OptionKey,
} from "./optionAsAlt";

vi.mock("./api", () => ({
  readPreferences: vi.fn(async () => ({})),
  writePreferences: vi.fn(async () => {}),
  readOptionIsAlt: vi.fn(),
  listenForOptionIsAlt: vi.fn(),
}));

let layoutChanged: (isAlt: boolean) => void;
let option: OptionKey;

/** Launches under a layout that does, or does not, make ⌥ Alt. */
async function launch(isAlt: boolean) {
  vi.mocked(api.listenForOptionIsAlt).mockImplementation(async (handler) => {
    layoutChanged = handler;
    return () => {};
  });
  vi.mocked(api.readOptionIsAlt).mockResolvedValue(isAlt);
  await followKeyboardLayout();
}

beforeEach(async () => {
  resetDevicePreferences();
  await launch(false);
  option = followOptionKey();
});
afterEach(() => option.dispose());

function send(type: "keydown" | "keyup", init: KeyboardEventInit) {
  const event = new KeyboardEvent(type, { bubbles: true, ...init });
  document.body.dispatchEvent(event);
  return event;
}
const optionKey = (
  type: "keydown" | "keyup",
  side: "Left" | "Right",
  altKey = type === "keydown",
) => send(type, { key: "Alt", code: `Alt${side}`, altKey });
const hold = (side: "Left" | "Right") => optionKey("keydown", side);
/** ⌥B, with whichever ⌥ is held. */
const isAlt = (init: KeyboardEventInit = {}) =>
  option.isAlt(
    send("keydown", { key: "∫", code: "KeyB", altKey: true, ...init }),
  );

it("goes by the keyboard layout on Auto, and follows a change", async () => {
  hold("Left");
  expect(isAlt()).toBe(false);
  layoutChanged(true);
  expect(isAlt()).toBe(true);
  layoutChanged(false);
  expect(isAlt()).toBe(false);
  await launch(true);
  expect(isAlt()).toBe(true);
});

it("types characters on Auto when the layout cannot be read", async () => {
  vi.mocked(api.readOptionIsAlt).mockRejectedValue(new Error("no backend"));
  await expect(followKeyboardLayout()).resolves.toBeTypeOf("function");
  expect(isAlt()).toBe(false);
});

it("applies On and Off at the next press, whatever the layout", () => {
  rememberOptionAsAlt("on");
  expect(isAlt()).toBe(true);
  layoutChanged(true);
  rememberOptionAsAlt("off");
  expect(isAlt()).toBe(false);
});

it("is never Alt with ⌘, or without ⌥", () => {
  rememberOptionAsAlt("on");
  expect(isAlt({ metaKey: true })).toBe(false);
  expect(isAlt({ altKey: false })).toBe(false);
  expect(isAlt({ ctrlKey: true })).toBe(true);
});

it.each([
  ["left", "Left", "Right"],
  ["right", "Right", "Left"],
] as const)(
  "is only the %s ⌥ on that side's setting",
  (setting, own, other) => {
    rememberOptionAsAlt(setting);
    hold(own);
    expect(isAlt()).toBe(true);
    optionKey("keyup", own);
    hold(other);
    expect(isAlt()).toBe(false);
    optionKey("keyup", other);
  },
);

it("types characters while both are held, and does not stick after", () => {
  rememberOptionAsAlt("left");
  hold("Left");
  hold("Right");
  expect(isAlt()).toBe(false);
  // Left goes first: a second keydown, because ⌥ is still held.
  hold("Left");
  expect(isAlt()).toBe(false);
  optionKey("keyup", "Right");
  hold("Right");
  expect(isAlt()).toBe(false);
  // Right goes first.
  hold("Left");
  hold("Right");
  expect(isAlt()).toBe(true);
  optionKey("keyup", "Left");
  hold("Right");
  expect(isAlt()).toBe(false);
});

it("keeps the side when its last release was never seen", () => {
  rememberOptionAsAlt("left");
  hold("Left");
  // Let go where the page could not see it, and pressed again.
  hold("Left");
  expect(isAlt()).toBe(true);
  // The other side still counts, and letting it go is still a release.
  hold("Right");
  expect(isAlt()).toBe(false);
  hold("Right");
  expect(isAlt()).toBe(true);
  optionKey("keyup", "Left");
  hold("Right");
  expect(isAlt()).toBe(false);
});

it("forgets the side when the window loses focus, or ⌥ went unseen", () => {
  rememberOptionAsAlt("left");
  hold("Left");
  window.dispatchEvent(new Event("blur"));
  hold("Right");
  expect(isAlt()).toBe(false);
  optionKey("keyup", "Right");
  hold("Left");
  send("keydown", { key: "b", code: "KeyB" });
  hold("Right");
  expect(isAlt()).toBe(false);
});

it("takes the dead key that began a composition, and leaves an input method's", () => {
  rememberOptionAsAlt("on");
  const start = () =>
    document.body.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
  start();
  expect(isAlt({ code: "KeyE", isComposing: true })).toBe(true);
  start();
  send("keydown", { key: "k", code: "KeyK", isComposing: true });
  expect(isAlt({ isComposing: true })).toBe(false);
  expect(isAlt()).toBe(true);
});
