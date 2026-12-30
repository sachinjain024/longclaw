// @vitest-environment jsdom
/**
 * The React components, drawn into a page: the picker, the swatch, and the
 * hook that follows the root's appearance.
 *
 * These need a page and React, so they run under Vitest and not `node
 * --test`. They check what a person or a screen reader meets: roles, names,
 * what is chosen, and the attributes the tokens select by.
 */

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PRESETS } from "../../index.js";
import {
  ThemePicker,
  ThemeSwatch,
  useResolvedAppearance,
} from "../../react.js";

const root = document.documentElement;

afterEach(() => {
  cleanup();
  root.removeAttribute("data-theme");
});

/** A picker that keeps the choice, as an app would. */
function Held(props) {
  const [value, setValue] = useState(props.first ?? "indigo");
  return createElement(ThemePicker, {
    ...props,
    value,
    onPick: (next) => {
      props.onPick?.(next);
      setValue(next);
    },
  });
}

const radios = (view) => view.getAllByRole("radio");
const chosen = (view) => radios(view).filter((radio) => radio.checked);

describe("the theme picker", () => {
  it("is one named group with a radio button for each preset", () => {
    const view = render(createElement(Held));

    expect(view.getByRole("group", { name: "Theme" })).toBeTruthy();
    expect(radios(view).map((radio) => radio.value)).toEqual(
      PRESETS.map((preset) => preset.id),
    );
    for (const preset of PRESETS)
      expect(view.getByRole("radio", { name: preset.label })).toBeTruthy();
  });

  it("takes the group's name from the app", () => {
    const view = render(createElement(Held, { label: "Colours" }));

    expect(view.getByRole("group", { name: "Colours" })).toBeTruthy();
  });

  it("offers the app's presets where it is given them, and nothing else", () => {
    const view = render(
      createElement(Held, {
        presets: [
          { id: "ember", label: "Ember" },
          { id: "moss", label: "Moss" },
        ],
        first: "moss",
      }),
    );

    expect(radios(view).map((radio) => radio.value)).toEqual(["ember", "moss"]);
    expect(view.container.querySelector('input[type="color"]')).toBeNull();
  });

  it("has exactly one preset chosen, and marks it", () => {
    const view = render(createElement(Held, { first: "plum" }));

    expect(chosen(view).map((radio) => radio.value)).toEqual(["plum"]);
    const marks = view.container.querySelectorAll(".ls-theme-option-check");
    expect(marks).toHaveLength(1);
    expect(marks[0].closest("label").textContent).toContain("Plum");
    // The mark is for the eye. A screen reader hears the radio button.
    expect(marks[0].getAttribute("aria-hidden")).toBe("true");
  });

  it("tells the app the preset a person picks, and then shows it chosen", () => {
    const onPick = vi.fn();
    const view = render(createElement(Held, { onPick }));

    fireEvent.click(view.getByRole("radio", { name: "Clay" }));

    expect(onPick).toHaveBeenCalledWith("clay");
    expect(chosen(view).map((radio) => radio.value)).toEqual(["clay"]);
  });

  it("keeps the choice it is given until the app changes it", () => {
    const view = render(
      createElement(ThemePicker, { value: "indigo", onPick: () => {} }),
    );

    fireEvent.click(view.getByRole("radio", { name: "Clay" }));

    expect(chosen(view).map((radio) => radio.value)).toEqual(["indigo"]);
  });

  // The arrow keys are the browser's, and it moves between radio buttons of
  // one name. So the buttons of a picker share a name, and two pickers on a
  // page do not. The demo app's tests press the keys in a window on each
  // system.
  it("is one radio group to the keyboard, apart from any other picker", () => {
    const view = render(
      createElement("div", null, createElement(Held), createElement(Held)),
    );

    const names = radios(view).map((radio) => radio.name);
    const first = new Set(names.slice(0, PRESETS.length));
    const second = new Set(names.slice(PRESETS.length));
    expect(first.size).toBe(1);
    expect(second.size).toBe(1);
    expect([...first][0]).not.toBe([...second][0]);
  });

  // A WebKit window leaves a radio button with no tab index out of the Tab
  // order, so the stop is written out: the chosen card, and no other.
  it("is one stop for Tab, at the chosen card", () => {
    const view = render(createElement(Held, { first: "plum" }));
    const stops = () =>
      radios(view)
        .filter((radio) => radio.tabIndex === 0)
        .map((radio) => radio.value);

    expect(stops()).toEqual(["plum"]);
    for (const radio of radios(view))
      expect(radio.getAttribute("tabindex")).toBe(
        radio.value === "plum" ? "0" : "-1",
      );

    fireEvent.click(view.getByRole("radio", { name: "Clay" }));

    expect(stops()).toEqual(["clay"]);
  });

  it("is still reached by Tab where the chosen preset is not one it offers", () => {
    const view = render(
      createElement(ThemePicker, { value: "ember", onPick: () => {} }),
    );

    expect(
      radios(view)
        .filter((radio) => radio.tabIndex === 0)
        .map((radio) => radio.value),
    ).toEqual([PRESETS[0].id]);
    expect(chosen(view)).toEqual([]);
  });

  it("can be chosen from by the keyboard: a radio button takes focus and a pick", () => {
    const view = render(createElement(Held));
    const slate = view.getByRole("radio", { name: "Slate" });

    slate.focus();
    expect(document.activeElement).toBe(slate);
    // What the browser does for an arrow key onto this button.
    fireEvent.click(slate);

    expect(chosen(view).map((radio) => radio.value)).toEqual(["slate"]);
    // The choice was redrawn, and the button the keyboard is on is the same
    // one, so the next arrow key goes on from it.
    expect(document.activeElement).toBe(
      view.getByRole("radio", { name: "Slate" }),
    );
  });

  it("draws each preset's swatch in that preset and the page's appearance", () => {
    root.setAttribute("data-theme", "dark");
    const view = render(createElement(Held));

    const swatches = [...view.container.querySelectorAll(".ls-theme-swatch")];
    expect(
      swatches.map((swatch) => swatch.getAttribute("data-ls-theme")),
    ).toEqual(PRESETS.map((preset) => preset.id));
    for (const swatch of swatches) {
      expect(swatch.getAttribute("data-theme")).toBe("dark");
      expect(swatch.classList.contains("ls-theme-swatch-large")).toBe(true);
    }
  });

  it("selects presets by the attribute the app's tokens were built with", () => {
    const view = render(
      createElement(Held, { presetAttribute: "data-my-theme" }),
    );

    const swatch = view.container.querySelector(".ls-theme-swatch");
    expect(swatch.getAttribute("data-my-theme")).toBe("indigo");
    expect(swatch.hasAttribute("data-ls-theme")).toBe(false);
  });

  it("draws the app's own swatch where it is given one", () => {
    const view = render(
      createElement(Held, {
        swatch: (preset) =>
          createElement("i", { key: "swatch", "data-own": preset }),
      }),
    );

    expect(view.container.querySelectorAll("[data-own]")).toHaveLength(
      PRESETS.length,
    );
    expect(view.container.querySelector(".ls-theme-swatch")).toBeNull();
  });
});

describe("the swatch", () => {
  it("carries the preset and the appearance, both, and is not read out", () => {
    const view = render(createElement(ThemeSwatch, { preset: "plum" }));
    const swatch = view.container.querySelector(".ls-theme-swatch");

    expect(swatch.getAttribute("data-ls-theme")).toBe("plum");
    expect(swatch.getAttribute("data-theme")).toBe("light");
    expect(swatch.getAttribute("aria-hidden")).toBe("true");
    expect(swatch.classList.contains("ls-theme-swatch-large")).toBe(false);
  });

  it("draws what the app puts after the accent", () => {
    const view = render(
      createElement(
        ThemeSwatch,
        { preset: "plum" },
        createElement("span", { className: "second" }),
      ),
    );
    const swatch = view.container.querySelector(".ls-theme-swatch");

    expect([...swatch.children].map((child) => child.className)).toEqual([
      "ls-theme-swatch-accent",
      "second",
    ]);
  });

  it("follows the root when the appearance changes with no render", async () => {
    root.setAttribute("data-theme", "light");
    const view = render(createElement(ThemeSwatch, { preset: "plum" }));
    const swatch = () => view.container.querySelector(".ls-theme-swatch");
    expect(swatch().getAttribute("data-theme")).toBe("light");

    // As when the system changes while the app is open: only the attribute
    // is written.
    await act(async () => {
      root.setAttribute("data-theme", "dark");
      await Promise.resolve();
    });

    expect(swatch().getAttribute("data-theme")).toBe("dark");
  });
});

describe("the appearance, as a hook", () => {
  function Reads() {
    return createElement("output", null, useResolvedAppearance());
  }

  it("is light on a page nothing has written to", () => {
    const view = render(createElement(Reads));

    expect(view.container.textContent).toBe("light");
  });

  it("is what the root says, and changes with it", async () => {
    root.setAttribute("data-theme", "dark");
    const view = render(createElement(Reads));
    expect(view.container.textContent).toBe("dark");

    await act(async () => {
      root.setAttribute("data-theme", "light");
      await Promise.resolve();
    });

    expect(view.container.textContent).toBe("light");
  });
});
