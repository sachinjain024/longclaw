#!/usr/bin/env node
/**
 * Part A of the accessibility audit (plan 41), automated.
 *
 * The plan split the audit in two: Part A — keyboard-only lifecycle, focus order
 * and return, visible focus, reduced motion, zoom — is release-blocking, because
 * `docs/acceptance/release-candidate.md` § Known issues already calls "an
 * accessibility failure that prevents keyboard completion of the core ticket
 * lifecycle" a release blocker. Part B, the VoiceOver semantic pass, needs a
 * human ear and is not here.
 *
 * Part A is *verification against a written oracle* rather than discovery, and
 * that is exactly the shape a machine can hold: `keyboard-focus-map.md` says
 * which key does what and where focus lands afterwards, so every check below
 * cites a line of it. What this cannot do is speak: it drives the real `App`
 * over the perf harness's stubbed IPC in WebKit — the same engine the packaged
 * app's WKWebView runs — not the packaged app itself. The bundle pass stays
 * manual and stays in the candidate record.
 *
 * Every input is a key. There is not one `page.click` in this file, on purpose:
 * a pointer anywhere in a lifecycle step would make that step's pass meaningless.
 *
 * Usage:
 *   npm run a11y:audit                 # every row but A2 and A8, which the rail replaced
 *   npm run a11y:audit -- --only=A3    # one row while it is being written
 *   npm run a11y:audit -- --self-test  # break the build, expect the rows to fail
 */

import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { webkit } from "playwright-core";

import { startPreview } from "./preview-server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** This run's own server, up before anything is driven (`preview-server.mjs`). */
let preview;
const OUT = resolve(here, "../dist-a11y");
mkdirSync(OUT, { recursive: true });

const argument = (name, fallback) => {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

/**
 * Big enough that columns scroll and the window is doing real work — plan 41
 * asks for a project `fixtures/representative-project` is too small for — and
 * small enough that a lifecycle step is not waiting on 5,000 rows.
 */
const TICKETS = Number(argument("tickets", "600"));
/**
 * Every row by default. A1–A9 were written for the side panel the project rail
 * replaced (LC-291a 8.3); the rows that walked its Starred and Local lists, A2
 * and A8, gave way to the rail's own, A10 and A11.
 */
const ONLY = argument(
  "only",
  "A1,A3,A4,A5,A6,A7,A9,A10,A11,A12,A13,A14,A15,A16,A17,A18,A19,A20,A21,A22,A23,A24,A25",
).split(",");
const SELF_TEST = process.argv.includes("--self-test");
/** 1440×900 is the matrix's window; halving the CSS viewport is A5's 200%. */
const VIEWPORT = { width: 1_440, height: 900 };

/* ---------- reporting ---------- */

const rows = [];
let current;

function row(id, name) {
  current = { id, name, checks: [] };
  rows.push(current);
}

/** One assertion, with the line of the oracle it is checking. */
function check(name, ok, detail, oracle) {
  current.checks.push({ name, ok: Boolean(ok), detail, oracle });
  return Boolean(ok);
}

/* ---------- harness plumbing ---------- */

async function board(browser, options = {}) {
  const context = await browser.newContext({
    viewport: options.viewport ?? VIEWPORT,
    reducedMotion: options.reducedMotion,
  });
  // The window as Tauri's `freezePrototype` leaves it, before the page's first
  // script (`tauri.conf.json`). Without it a library that assigns `toString` to
  // a plain object loads here and blanks the app (LC-291a 7.2c).
  await context.addInitScript(() => Object.freeze(Object.prototype));
  const page = await context.newPage();
  const query = new URLSearchParams({ tickets: String(TICKETS), rw: "1" });
  if (options.fail) query.set("fail", options.fail);
  // Anything else the stub reads, for a row whose surface is not drawn at all
  // in the harness's default state (`stubs/core.ts`, `?update`).
  for (const [name, value] of Object.entries(options.query ?? {})) {
    query.set(name, value);
  }
  await page.goto(`${preview.origin}/?${query}`, { waitUntil: "load" });
  await page.waitForFunction(
    () => document.querySelectorAll("[data-ticket-key]").length > 0,
    undefined,
    { timeout: 60_000 },
  );
  if (SELF_TEST && options.selfTest) await options.selfTest(page);
  return { context, page };
}

/** What currently holds focus, in the terms the checks below are written in. */
const focused = (page) =>
  page.evaluate(() => {
    const empty = { tag: "body", className: "", label: "", role: "", text: "" };
    const element = document.activeElement;
    // Focus on the body is a result the checks read, not an absence — "nothing
    // holds focus" is exactly what a lost focus return looks like — so it comes
    // back in the same shape as everything else.
    if (!element || element === document.body) return empty;
    const box = element.getBoundingClientRect();
    return {
      tag: element.tagName.toLowerCase(),
      className: element.className?.toString?.() ?? "",
      label: element.getAttribute("aria-label") ?? "",
      role: element.getAttribute("role") ?? "",
      text: (element.textContent ?? "").trim().slice(0, 60),
      ticketKey: element.dataset?.ticketKey,
      // Which checklist row focus is inside, if it is inside one. A checkbox
      // takes its name from the label around it, so it has neither an
      // `aria-label` nor text of its own to be recognised by (LC-185).
      itemId: element.closest?.(".checklist-row")?.dataset?.itemId,
      // Quick create's **Create more**, recognised the same way and for the
      // same reason (LC-201): it is a checkbox named by the label around it.
      inCreateMore: !!element.closest?.(".create-more"),
      // Which sidebar row focus is inside, by id, and which section drew it —
      // Starred is the same rows pinned to the top, so a row can be reached in
      // either and the section is what says which one this stop is (LC-260j).
      projectId: element.closest?.(".project-row")?.dataset?.projectId,
      projectName:
        element.closest?.(".project-row")?.querySelector("strong")
          ?.textContent ?? "",
      projectSection:
        element.closest?.(".project-section")?.querySelector("h2")
          ?.textContent ?? "",
      // Which of the panel's columns this stop is in, for a reading order that
      // has two of them (LC-227). The header and the title are above the
      // split and are in neither.
      panelColumn: element.closest?.(".panel-rail")
        ? "rail"
        : element.closest?.(".panel-main")
          ? "main"
          : "head",
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
    };
  });

/**
 * Tabs until `predicate` holds, and reports how many presses it took.
 *
 * Reachability is itself an A1 question — a Retry that no number of Tab presses
 * can reach is a keyboard failure however good it looks — so the count is
 * recorded rather than hidden inside a wait.
 */
/**
 * `key` is `Tab` for the app's ordinary order and `ArrowDown` inside a menu,
 * which is a roving group rather than a set of tab stops (LC-208): Tab walks
 * past a menu entirely, so a walk that used it would report a row it never
 * stood on as unreachable.
 */
async function tabTo(page, predicate, limit = 40, key = "Tab") {
  for (let presses = 1; presses <= limit; presses += 1) {
    await page.keyboard.press(key);
    const at = await focused(page);
    if (predicate(at)) return { found: true, presses, at };
  }
  return { found: false, presses: limit, at: await focused(page) };
}

const isCard = (at) => at.ticketKey !== undefined;

/** Enters the board's roving focus the way a human arriving by keyboard does. */
async function focusFirstCard(page) {
  const reached = await tabTo(page, isCard);
  if (!reached.found) return reached;
  await page.keyboard.press("ArrowDown");
  return { ...reached, at: await focused(page) };
}

const visible = (page, selector) =>
  page.evaluate((css) => {
    const element = document.querySelector(css);
    return Boolean(element && element.getBoundingClientRect().width > 0);
  }, selector);

const textOf = (page, selector) =>
  page.evaluate(
    (css) => document.querySelector(css)?.textContent?.trim() ?? "",
    selector,
  );

const settle = (page) => page.waitForTimeout(120);

/* ---------- A1: keyboard-only core ticket lifecycle ---------- */

/**
 * Create, find, open, edit, move, search, archive, undo and retry — the row the
 * gate names, driven with the keyboard alone. `keyboard-focus-map.md` § Global,
 * § Board, § Ticket panel, § Command palette, § Quick create and § Menus are the
 * oracle for every step.
 */
async function auditLifecycle(browser) {
  row("A1", "Keyboard-only core ticket lifecycle");
  // The failing first edit is armed here rather than in a run of its own: Retry
  // is a lifecycle step, and reaching it any other way would prove less.
  const { context, page } = await board(browser, {
    fail: "edit",
    // Swallow `C` before it reaches React: the keyboard path to creating a
    // ticket, gone, which is the shape of the defect this row actually found.
    selfTest: (target) =>
      target.evaluate(() => {
        document.addEventListener(
          "keydown",
          (event) => {
            if (event.key === "c") event.stopImmediatePropagation();
          },
          true,
        );
      }),
  });
  try {
    const entry = await focusFirstCard(page);
    check(
      "the board takes focus from the keyboard",
      entry.found && isCard(entry.at),
      `${entry.presses} Tab presses, then ArrowDown → ${entry.at.ticketKey ?? entry.at.tag}`,
      "keyboard-focus-map.md:43 — arrows move focus within the column",
    );

    // Create (§ Global `C`, § Quick create `Enter`).
    await page.keyboard.press("c");
    await settle(page);
    const modal = await visible(page, "form.quick-create-modal");
    const inTitle = await focused(page);
    check(
      "`C` opens quick create with focus in the title field",
      modal && inTitle.label === "Title",
      `modal=${modal} focus=${inTitle.label || inTitle.tag}`,
      "keyboard-focus-map.md:32,137",
    );
    const title = `Keyboard lifecycle ${Date.now() % 100_000}`;
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
    await settle(page);
    const afterCreate = await focused(page);
    const createdKey = afterCreate.ticketKey;
    check(
      "`Enter` creates the ticket and focus moves to the new card",
      createdKey !== undefined,
      `focus=${createdKey ?? (afterCreate.className || afterCreate.tag)}`,
      "keyboard-focus-map.md:135,257 — focus moves to the new card",
    );

    // Find (§ Global `⌘F`, and the filter's rung of the `Esc` ladder).
    await page.keyboard.press("Meta+f");
    const inFilter = await focused(page);
    await page.keyboard.type(title.slice(0, 18));
    await settle(page);
    const narrowed = await page.evaluate(
      () => document.querySelectorAll("[data-ticket-key]").length,
    );
    check(
      "`⌘F` focuses the filter and typing narrows the surface",
      inFilter.className.includes("filter-field") && narrowed > 0,
      `focus=${inFilter.className} rows=${narrowed}`,
      "keyboard-focus-map.md:31",
    );
    await page.keyboard.press("Escape");
    await settle(page);
    const cleared = await page.evaluate(
      () => document.querySelector(".filter-field")?.value ?? "?",
    );
    check(
      "`Esc` clears the filter — the ladder's last rung",
      cleared === "",
      `filter=${JSON.stringify(cleared)}`,
      "keyboard-focus-map.md:19-21",
    );

    // Open (§ Board `Enter`).
    const onCard = await tabTo(page, isCard);
    await page.keyboard.press("Enter");
    await settle(page);
    check(
      "`Enter` opens the focused ticket in the panel",
      await visible(page, ".ticket-panel"),
      `opened from ${onCard.at.ticketKey}`,
      "keyboard-focus-map.md:45",
    );

    // Edit (§ Ticket panel `Tab`, § Description editor `⌘↵`).
    const toEdit = await tabTo(page, (at) =>
      at.className.includes("description-edit"),
    );
    check(
      "the description editor is reachable by Tab inside the panel",
      toEdit.found,
      `${toEdit.presses} presses`,
      "keyboard-focus-map.md:65",
    );
    if (toEdit.found) {
      await page.keyboard.press("Enter");
      await settle(page);
      const inTextarea = await focused(page);
      check(
        "entering edit focuses the textarea",
        inTextarea.label === "Description",
        `focus=${inTextarea.label || inTextarea.tag}`,
        "keyboard-focus-map.md:95-96",
      );
      await page.keyboard.type(" Edited with the keyboard.");
      await page.keyboard.press("Meta+Enter");
      await settle(page);
      const stillEditing = await visible(
        page,
        "textarea[aria-label=Description]",
      );
      check(
        "`⌘↵` saves and leaves edit mode",
        !stillEditing,
        `textarea still up: ${stillEditing}`,
        "keyboard-focus-map.md:91",
      );
    }

    // Retry: the description save is the write `?fail=edit` refused, so the
    // danger toast is up now. It has to be reachable and operable by key.
    const failed = await visible(page, ".toast.danger");
    check(
      "a refused write raises the danger toast",
      failed,
      await textOf(page, ".toast-message"),
      "V0-29 / failure.ts — what happened, what to do, what is safe",
    );
    if (failed) {
      const toRetry = await tabTo(page, (at) =>
        at.className.includes("toast-action"),
      );
      check(
        "Retry is reachable with the keyboard",
        toRetry.found && toRetry.at.text.startsWith("Retry"),
        `${toRetry.presses} presses → ${toRetry.at.text || toRetry.at.tag}`,
        "keyboard-focus-map.md:11-12 — every pointer action has a keyboard path",
      );
      if (toRetry.found) {
        await page.keyboard.press("Enter");
        await settle(page);
        check(
          "Retry re-sends the write and the danger toast goes",
          !(await visible(page, ".toast.danger")),
          `toast up: ${await visible(page, ".toast.danger")}`,
          "mutations.ts — Retry is the ordinary write path again",
        );
      }
    }

    // Reorder (§ Ticket panel `⌥↑`/`⌥↓`, LC-185). Dragging is the gesture this
    // was built for and there is no pointer in this run at all, so this is the
    // whole of the keyboard's path to it — and the order is read back *after*
    // the write settles, because the panel shows the human's order before the
    // file has confirmed it and a probe that looked earlier would be watching
    // the optimistic step rather than the change.
    const toRow = await tabTo(page, (at) => at.itemId !== undefined);
    check(
      "a checklist row is reachable by Tab inside the panel",
      toRow.found,
      `${toRow.presses} presses → ${toRow.at.itemId ?? toRow.at.tag}`,
      "keyboard-focus-map.md:65",
    );
    if (toRow.found) {
      const order = () =>
        page.evaluate(() =>
          [...document.querySelectorAll(".checklist-row")].map(
            (row) => row.dataset.itemId,
          ),
        );
      const before = await order();
      await page.keyboard.press("Alt+ArrowDown");
      await settle(page);
      const after = await order();
      check(
        "`⌥↓` moves the focused row one place down the list",
        before.length > 1 &&
          after[0] === before[1] &&
          after[1] === before[0] &&
          after[1] === toRow.at.itemId,
        `${before.join(",")} → ${after.join(",")}`,
        "keyboard-focus-map.md:66",
      );
      const stillOn = await focused(page);
      check(
        "the row that moved keeps focus, so the next press moves the same row",
        stillOn.itemId === toRow.at.itemId,
        `focus=${stillOn.itemId ?? stillOn.className ?? stillOn.tag}`,
        "keyboard-focus-map.md:11-12 — every pointer action has a keyboard path",
      );
    }

    // Move (§ Board `S`), from the panel's own ticket.
    await page.keyboard.press("Escape");
    await settle(page);
    const backOnCard = await focused(page);
    check(
      "`Esc` closes the panel and focus returns to the card that opened it",
      isCard(backOnCard),
      `focus=${backOnCard.ticketKey ?? (backOnCard.className || backOnCard.tag)}`,
      "keyboard-focus-map.md:64,253",
    );
    const movedFrom = backOnCard.ticketKey;
    await page.keyboard.press("s");
    await settle(page);
    const menuUp = await visible(page, ".menu-popover");
    check(
      "`S` opens the status menu on the focused card",
      menuUp,
      `menu=${menuUp}`,
      "keyboard-focus-map.md:46",
    );
    if (menuUp) {
      const before = await page.evaluate(
        (key) =>
          document
            .querySelector(`[data-ticket-key="${key}"]`)
            ?.closest(".board-column")
            ?.querySelector("h3")?.textContent ?? "",
        movedFrom,
      );
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await settle(page);
      const after = await page.evaluate(
        (key) =>
          document
            .querySelector(`[data-ticket-key="${key}"]`)
            ?.closest(".board-column")
            ?.querySelector("h3")?.textContent ?? "",
        movedFrom,
      );
      check(
        "picking a status moves the card across columns",
        before !== after && after !== "",
        `${before.trim()} → ${after.trim()}`,
        "keyboard-focus-map.md:144 — pick applies optimistically",
      );
    }

    // Search (§ Command palette).
    await page.keyboard.press("Meta+k");
    await settle(page);
    const paletteUp = await visible(page, ".command-palette");
    check(
      "`⌘K` opens the command palette",
      paletteUp,
      `palette=${paletteUp}`,
      "keyboard-focus-map.md:29",
    );
    if (paletteUp) {
      // A key at the root, before the search sub-mode (LC-171). Typed into the
      // root list, where it used to filter command labels and find nothing.
      await page.keyboard.type("PF-12");
      // No debounce to wait out: the root reads rows the app already holds.
      await settle(page);
      const offered = await page.evaluate(
        () =>
          document.querySelector('[role="option"] .search-key')?.textContent ??
          "",
      );
      check(
        "a ticket key typed at the root offers that ticket first",
        offered === "PF-12",
        `first row=${offered || "(no ticket row)"}`,
        "keyboard-focus-map.md:113,118-122",
      );
      if (offered === "PF-12") {
        await page.keyboard.press("Enter");
        await settle(page);
        const opened = await page.evaluate(
          () =>
            document
              .querySelector(".ticket-panel")
              ?.getAttribute("aria-label") ?? "",
        );
        check(
          "`Enter` on it opens that ticket, on the search row's own path",
          opened === "Ticket PF-12",
          `panel=${opened || "(none)"}`,
          "keyboard-focus-map.md:118-122",
        );
      }
      // Back to the board and into the palette again, so the sub-mode below
      // starts where it always did.
      await page.keyboard.press("Escape");
      await settle(page);
      await page.keyboard.press("Meta+k");
      await settle(page);

      await page.keyboard.type("search");
      await settle(page);
      await page.keyboard.press("Enter");
      await settle(page);
      await page.keyboard.type(title.slice(0, 18));
      await page.waitForTimeout(400);
      const hits = await page.evaluate(
        () => document.querySelectorAll('[role="option"]').length,
      );
      check(
        "search reaches the ticket the keyboard created",
        hits > 0,
        `${hits} results for the created title`,
        "keyboard-focus-map.md:110-116",
      );
      if (hits > 0) {
        await page.keyboard.press("Enter");
        await settle(page);
        check(
          "`Enter` on a result opens the ticket panel",
          await visible(page, ".ticket-panel"),
          `panel=${await visible(page, ".ticket-panel")}`,
          "keyboard-focus-map.md:115",
        );
      }
    }

    // Archive and undo (§ Command palette is their keyboard path, § Global ⌘Z).
    await page.keyboard.press("Escape");
    await settle(page);
    await page.keyboard.press("Meta+k");
    await page.keyboard.type("archive");
    await settle(page);
    await page.keyboard.press("Enter");
    await settle(page);
    const archivedToast = await textOf(page, ".toast-message");
    check(
      "the palette archives the ticket",
      /archiv/i.test(archivedToast),
      archivedToast || "(no toast)",
      "keyboard-focus-map.md:124-129 — the palette is archive's keyboard path",
    );
    await page.keyboard.press("Meta+z");
    await settle(page);
    const undone = await textOf(page, ".toast-message");
    check(
      "`⌘Z` takes the archive back",
      undone !== "" && undone !== archivedToast,
      undone || "(no toast)",
      "keyboard-focus-map.md:30 — undo is paired with the toast",
    );

    await page.screenshot({ path: resolve(OUT, "A1-lifecycle.png") });
  } finally {
    await context.close();
  }
}

/* ---------- A2: focus order and focus return ---------- */

/**
 * The § Focus-return table, row by row, plus the one thing a DOM can be asked
 * about reading order: that the Tab sequence inside the panel runs down the
 * page rather than jumping about.
 */
async function auditFocusOrder(browser) {
  row("A2", "Focus order and focus return");
  const { context, page } = await board(browser, {
    // The return half of the contract, removed at the root: every programmatic
    // `focus()` becomes a no-op, so Tab still works and nothing the app tries to
    // focus deliberately ever lands. That is precisely what a broken focus
    // return looks like, and it is deterministic rather than a race with rAF.
    selfTest: (target) =>
      target.evaluate(() => {
        HTMLElement.prototype.focus = function noop() {};
      }),
  });
  try {
    await focusFirstCard(page);
    const card = (await focused(page)).ticketKey;

    // Palette → whatever held focus before ⌘K.
    await page.keyboard.press("Meta+k");
    await settle(page);
    await page.keyboard.press("Escape");
    await settle(page);
    const afterPalette = await focused(page);
    check(
      "closing the palette returns focus to what held it before `⌘K`",
      afterPalette.ticketKey === card,
      `${card} → ${afterPalette.ticketKey ?? (afterPalette.className || afterPalette.tag)}`,
      "keyboard-focus-map.md:158",
    );

    // Quick create (canceled) → prior focus.
    await page.keyboard.press("c");
    await settle(page);
    await page.keyboard.press("Escape");
    await settle(page);
    const afterCancel = await focused(page);
    check(
      "canceling quick create returns focus to where it was",
      afterCancel.ticketKey === card,
      `${card} → ${afterCancel.ticketKey ?? (afterCancel.className || afterCancel.tag)}`,
      "keyboard-focus-map.md:249",
    );

    // Menu → the focused card (the single-key path).
    await page.keyboard.press("s");
    await settle(page);
    await page.keyboard.press("Escape");
    await settle(page);
    const afterMenu = await focused(page);
    check(
      "closing a menu returns focus to the card it was anchored to",
      afterMenu.ticketKey === card,
      `${card} → ${afterMenu.ticketKey ?? (afterMenu.className || afterMenu.tag)}`,
      "keyboard-focus-map.md:157",
    );

    // The context menu → the card it was opened on (LC-222). A right-click is
    // a pointer gesture, so the whole of what it offers has to be reachable
    // without one, and the menu it opens owes the card its focus back like
    // every other popover in the app.
    await page.keyboard.press("Shift+F10");
    await settle(page);
    const contextLabel = await page.evaluate(
      () =>
        document.querySelector(".menu-popover")?.getAttribute("aria-label") ??
        "",
    );
    // Focus, not just the popover: a menu that opens without taking focus is a
    // menu the keyboard cannot use, and it is the half of this that a broken
    // focus return would leave standing.
    const inContextMenu = await focused(page);
    check(
      "`Shift`+`F10` opens the focused card's context menu, focused",
      contextLabel === `${card} actions` && inContextMenu.role === "menuitem",
      `label=${contextLabel || "none"} focus=${inContextMenu.role || inContextMenu.tag}`,
      "keyboard-focus-map.md:53",
    );
    await page.keyboard.press("Escape");
    await settle(page);
    const afterContext = await focused(page);
    check(
      "closing the context menu returns focus to the card it was opened on",
      afterContext.ticketKey === card,
      `${card} → ${afterContext.ticketKey ?? (afterContext.className || afterContext.tag)}`,
      "keyboard-focus-map.md:157",
    );

    // Ticket panel → the card that opened it.
    await page.keyboard.press("Enter");
    await settle(page);
    const opened = await visible(page, ".ticket-panel");
    await page.keyboard.press("Escape");
    await settle(page);
    const afterPanel = await focused(page);
    check(
      "closing the ticket panel returns focus to the card that opened it",
      opened && afterPanel.ticketKey === card,
      `${card} → ${afterPanel.ticketKey ?? (afterPanel.className || afterPanel.tag)}`,
      "keyboard-focus-map.md:253",
    );

    // Reading order inside the panel: the Tab sequence must run down the page.
    await page.keyboard.press("Enter");
    await settle(page);
    const sequence = [];
    for (let press = 0; press < 14; press += 1) {
      await page.keyboard.press("Tab");
      const at = await focused(page);
      if (!at.box) break;
      const panel = await page.evaluate(
        () => !!document.activeElement?.closest(".ticket-panel"),
      );
      if (!panel) break;
      sequence.push(at);
    }
    /**
     * A step backwards up the page that is not a new row is out of order —
     * **within one column**. The panel has two since LC-227: the rail is first
     * in the DOM and second on screen, so the step that crosses from the
     * bottom of the rail back to the top of the main column is reading order
     * rather than a defect. What would be a defect is crossing back, which is
     * why each column has to be one unbroken run of stops; the old check read
     * the whole walk as one column and passed only because its window stopped
     * short of the first crossing (LC-238s, whose handle lengthened the walk
     * by a stop and brought the crossing inside it).
     */
    const backwards = sequence.filter((at, index) => {
      const previous = sequence[index - 1];
      if (!previous || at.panelColumn !== previous.panelColumn) return false;
      const sameBand = Math.abs(at.box.y - previous.box.y) < 8;
      return sameBand
        ? at.box.x < previous.box.x - 1
        : at.box.y < previous.box.y - 8;
    });
    /** A column left and then returned to: two runs where there must be one. */
    const revisited = sequence
      .map((at) => at.panelColumn)
      .filter(
        (column, index, columns) =>
          index > 0 &&
          column !== columns[index - 1] &&
          columns.slice(0, index - 1).includes(column),
      );
    check(
      "the panel's Tab order runs down each of its columns in reading order",
      sequence.length >= 4 && backwards.length === 0 && revisited.length === 0,
      `${sequence.length} stops, ${backwards.length} out of order` +
        (backwards.length
          ? `: ${backwards.map((at) => at.label || at.text || at.className).join(", ")}`
          : "") +
        (revisited.length ? `, column revisited: ${revisited.join(", ")}` : ""),
      "keyboard-focus-map.md:65 — the panel's natural order",
    );

    // Settings → the gear (LC-125), which opens a menu rather than the panel
    // since LC-208. Two presses because the Tab walk above ends inside the
    // ticket panel, and a field there answers the first `Esc` itself.
    await page.keyboard.press("Escape");
    await settle(page);
    await page.keyboard.press("Escape");
    await settle(page);
    const gear = await tabTo(page, (at) => at.label === "Project settings");
    await page.keyboard.press("Enter");
    await settle(page);
    const menuUp = await visible(page, ".menu-popover");
    const onFirstRow = await page.evaluate(
      () => !!document.activeElement?.closest(".menu-popover"),
    );
    check(
      "the gear opens its menu with focus on the first row",
      gear.found && menuUp && onFirstRow,
      `presses=${gear.presses} menu=${menuUp} focus=${onFirstRow ? "menu row" : (await focused(page)).tag}`,
      "keyboard-focus-map.md:147-151 — focus enters the first meaningful control",
    );

    // The theme submenu, which is the one thing the menu exists to make fast:
    // both axes reachable without the panel opening at all (LC-208).
    await page.keyboard.press("ArrowRight");
    await settle(page);
    const inSubmenu = await page.evaluate(
      () => !!document.activeElement?.closest(".menu-sub"),
    );
    check(
      "`ArrowRight` steps into the theme submenu",
      (await visible(page, ".menu-sub")) && inSubmenu,
      `submenu=${inSubmenu}`,
      "keyboard-focus-map.md:143 — `→` opens a submenu",
    );
    await page.keyboard.press("ArrowLeft");
    await settle(page);
    check(
      "`ArrowLeft` steps back out to the row it came from",
      !(await visible(page, ".menu-sub")) &&
        (await focused(page)).text?.startsWith("Theme") === true,
      `focus=${(await focused(page)).text}`,
      "keyboard-focus-map.md:19-21 — the ladder walks one rung at a time",
    );

    // Down to `All settings…`, which is the menu's last row and the one that
    // opens the panel.
    const allSettings = await tabTo(
      page,
      (at) => at.text?.startsWith("All settings") === true,
      12,
      "ArrowDown",
    );
    await page.keyboard.press("Enter");
    await settle(page);
    const settingsUp = await visible(page, ".settings-panel");
    // The first control of the section that was asked for, whichever it is —
    // the panel shows one at a time now, so a fixed field is the wrong oracle.
    const inSection = await page.evaluate(
      () => !!document.activeElement?.closest(".settings-section"),
    );
    check(
      "`All settings…` opens the panel with focus in the open section",
      allSettings.found && settingsUp && inSection,
      `presses=${allSettings.presses} panel=${settingsUp} focus=${inSection ? "section" : (await focused(page)).tag}`,
      "keyboard-focus-map.md:147-151 — focus enters the first meaningful control",
    );

    await page.keyboard.press("Escape");
    await settle(page);
    const afterSettings = await focused(page);
    check(
      "`Esc` closes settings and focus returns to the gear",
      !(await visible(page, ".settings-panel")) &&
        afterSettings.label === "Project settings",
      `focus=${afterSettings.label || afterSettings.className || afterSettings.tag}`,
      "keyboard-focus-map.md:259 — settings returns focus to its opener",
    );

    /**
     * The define-a-label row inside the labels popover (LC-236e).
     *
     * Two claims jsdom is the wrong instrument for. The first is that the
     * popover opens with the caret already in the field on a project that
     * defines nothing — the fixture's `labels` map is empty, which is the case
     * the row exists for — and the second is that keys typed into that field
     * reach it. `Menu.onKeyDown` is bound to the popover, so before this row
     * `j` and `k` steered the list from inside the field: they are letters in
     * `Jack`, and a name could not be typed past one.
     */
    await page.keyboard.press("c");
    await settle(page);
    const toLabels = await tabTo(
      page,
      (at) => at.label?.startsWith("Labels:") === true,
      12,
    );
    if (toLabels.found) await page.keyboard.press("Enter");
    await settle(page);
    const inDefine = await focused(page);
    check(
      "the labels menu opens into the define row on a project with no labels",
      (await visible(page, ".menu-define")) &&
        inDefine.label === "New label name",
      `menu=${await visible(page, ".menu-popover")} focus=${inDefine.label || inDefine.className || inDefine.tag}`,
      "keyboard-focus-map.md:147-151 — focus enters the first meaningful control",
    );
    await page.keyboard.type("Jack");
    await settle(page);
    const typed = await page.evaluate(
      () =>
        document.querySelector(".menu-define [aria-label='New label name']")
          ?.value,
    );
    const derived = await page.evaluate(
      () =>
        document.querySelector(".menu-define .derived-key-line")?.textContent,
    );
    check(
      "keys typed into the define row reach the field, not the row list",
      typed === "Jack" && derived === "jack",
      `field="${typed}" key="${derived}"`,
      "keyboard-focus-map.md:142 — inside the name field the arrows and `j`/`k` are the caret's",
    );
    // Out one rung at a time: the row, then the menu, then the modal.
    await page.keyboard.press("Escape");
    await settle(page);
    const afterRow = await visible(page, ".menu-popover");
    check(
      "`Esc` in the define row closes the row and leaves the menu up",
      afterRow && !(await visible(page, ".menu-define")),
      `menu=${afterRow} row=${await visible(page, ".menu-define")}`,
      "keyboard-focus-map.md:145 — one rung a press",
    );
    // Down the rest of the ladder, and *verified* down it: the checks below
    // count Tab presses from the title field of a freshly opened modal, so a
    // block that left this one up would quietly be measuring something else.
    for (let rung = 0; rung < 4; rung += 1) {
      if (!(await visible(page, "form.quick-create-modal"))) break;
      await page.keyboard.press("Escape");
      await settle(page);
    }
    check(
      "the ladder walks all the way out of the modal",
      !(await visible(page, "form.quick-create-modal")),
      `modal=${await visible(page, "form.quick-create-modal")}`,
      "keyboard-focus-map.md:19-21 — the ladder walks one rung at a time",
    );

    // Quick create's Create more loop → the emptied title field (LC-201).
    //
    // The whole of this feature is a focus claim that jsdom cannot make: the
    // modal stays up and the caret goes back to the title rather than to the
    // new card. It is here rather than in A1 because it is a focus-return
    // question, and because A2's self-test — every programmatic `focus()`
    // becomes a no-op — is exactly the injury that breaks it.
    await page.keyboard.press("c");
    await settle(page);
    // The walk is what says the box is reachable at all; WebKit skips
    // checkboxes with macOS *Keyboard navigation* off, which is the half of
    // `tab-order-guard.mjs` that hid in the checklist rows until LC-185.
    const toCheckbox = await tabTo(page, (at) => at.inCreateMore === true, 12);
    check(
      "Tab reaches the Create more checkbox in quick create",
      toCheckbox.found,
      `${toCheckbox.presses} Tab presses → ${toCheckbox.found ? ".create-more input" : toCheckbox.at.className || toCheckbox.at.tag}`,
      "keyboard-focus-map.md:137 — the modal's Tab order",
    );
    // `esc` is pointer-only by design: its keyboard path is the key it is named
    // after, so a walk that reaches it is a walk that says the order grew a
    // stop in front of the title.
    const escInWalk = await page.evaluate(
      () => document.querySelector(".quick-create-esc")?.tabIndex,
    );
    check(
      "`esc` is a control but not a tab stop",
      escInWalk === -1,
      `tabIndex=${escInWalk}`,
      "keyboard-focus-map.md:137 — every pointer action has a keyboard path, not a stop",
    );
    await page.keyboard.press("Space");
    await settle(page);
    // Back to the title the way a human would, then file one.
    await page.keyboard.press("Shift+Tab");
    for (let back = 0; back < 8; back += 1) {
      const at = await focused(page);
      if (at.label === "Title") break;
      await page.keyboard.press("Shift+Tab");
    }
    await page.keyboard.type(`Bulk ${Date.now() % 100_000}`);
    await page.keyboard.press("Meta+Enter");
    await settle(page);
    const inRun = await focused(page);
    const emptied = await page.evaluate(
      () => document.querySelector(".quick-create-title")?.value,
    );
    check(
      "Create more keeps the modal up with the caret back in an emptied title",
      (await visible(page, "form.quick-create-modal")) &&
        inRun.label === "Title" &&
        emptied === "",
      `modal=${await visible(page, "form.quick-create-modal")} focus=${inRun.label || inRun.className || inRun.tag} title="${emptied}"`,
      "keyboard-focus-map.md:257 — the created row, and the run's exception to it",
    );
    await page.keyboard.press("Escape");
    await settle(page);
  } finally {
    await context.close();
  }
  await auditRawFileFocus(browser);
}

/**
 * The raw file view's default action, on its own page.
 *
 * A file that will not parse has none of the panel's ordinary stops — no title,
 * no status, no checklist — so the only keyboard question it raises is which
 * control the view opens on, and `keyboard-focus-map.md:152-153` answers it:
 * `Retry parse`. It is a second page rather than a step in the walk above,
 * because `?fail=parse` degrades every read and the checks before it need a
 * ticket that parses.
 */
async function auditRawFileFocus(browser) {
  const { context, page } = await board(browser, {
    fail: "parse",
    selfTest: (target) =>
      target.evaluate(() => {
        HTMLElement.prototype.focus = function noop() {};
      }),
  });
  try {
    await focusFirstCard(page);
    await page.keyboard.press("Enter");
    await settle(page);
    const shown = await visible(page, ".raw-file-view");
    const at = await focused(page);
    check(
      "the raw file view opens with `Retry parse` focused",
      shown && at.text === "Retry parse",
      `raw view=${shown} focus=${at.text || at.label || at.className || at.tag}`,
      "keyboard-focus-map.md:152-153 — `Retry parse` is the default-focused action",
    );
  } finally {
    await context.close();
  }
}

/* ---------- A3: visible focus ---------- */

/**
 * The row a jsdom suite is structurally blind to. Component tests assert focus
 * *placement*; this asserts the ring is on screen and painted — inside the
 * viewport, inside whatever scroll container the element lives in, and visibly
 * different from the same element unfocused.
 */
async function auditVisibleFocus(browser) {
  row("A3", "Visible focus survives panels, overlays, and scroll containers");
  const { context, page } = await board(browser, {
    /**
     * This row was KNOWN BLIND until LC-243d, on this branch and on `main`:
     * `--self-test` reported `A3 passed against a broken build` from the day it
     * was written, and nothing caught it because the inversion had never been
     * run (found while reviewing LC-208).
     *
     * The old break took the outline, which is neither of focus's two carriers
     * — rule 3 of the focus map gives it `--lc-focus-ring` *and* a 1px
     * `accent-human` border — so it changed no pixels at all, and `paints()`
     * went on seeing a difference, correctly. Taking the ring alone was no
     * better: the border still repaints the card.
     *
     * `box-shadow` is now the carrier the segment's checks below *measure*, and
     * it is the one the second carrier cannot cover for — a control that clips
     * cannot spell its focus as a border, which is why the segment draws both
     * as inset shadows. With the shadow gone there is nothing left to composite
     * and those checks go red, which is the inversion this row had been
     * missing. The outline stays in the break: it is still the mistake a
     * control outside the segment would make.
     */
    selfTest: (target) =>
      target.addStyleTag({
        // The exact mistake this row exists to catch.
        content:
          "*:focus, *:focus-visible { outline: none !important; box-shadow: none !important; }",
      }),
  });
  try {
    /** Is the focused element inside the viewport and inside its scroller? */
    const clipping = () =>
      page.evaluate(() => {
        const element = document.activeElement;
        if (!element || element === document.body)
          return { ok: false, why: "nothing focused" };
        const box = element.getBoundingClientRect();
        const inViewport =
          box.top >= -1 &&
          box.left >= -1 &&
          box.bottom <= window.innerHeight + 1 &&
          box.right <= window.innerWidth + 1;
        let scroller = element.parentElement;
        while (scroller) {
          const style = getComputedStyle(scroller);
          if (/(auto|scroll)/.test(style.overflowY + style.overflowX)) break;
          scroller = scroller.parentElement;
        }
        const clip = scroller?.getBoundingClientRect();
        const inScroller =
          !clip ||
          (box.bottom > clip.top - 1 &&
            box.top < clip.bottom + 1 &&
            box.right > clip.left - 1 &&
            box.left < clip.right + 1);
        return {
          ok: inViewport && inScroller,
          why: `viewport=${inViewport} scroller=${inScroller}`,
          box: { x: box.x, y: box.y, width: box.width, height: box.height },
        };
      });

    /**
     * Does focusing this element change any pixels? Screenshots the element and
     * a two-pixel margin around it — where a ring lives — with and without
     * focus, and compares. A ring drawn in a token nobody can see fails here and
     * nowhere else.
     */
    const paints = async (label) => {
      const geometry = await page.evaluate(() => {
        const box = document.activeElement?.getBoundingClientRect();
        return box
          ? { x: box.x, y: box.y, width: box.width, height: box.height }
          : null;
      });
      if (!geometry || geometry.width === 0)
        return { ok: false, why: "no box" };
      const clip = {
        x: Math.max(0, geometry.x - 4),
        y: Math.max(0, geometry.y - 4),
        width: Math.min(geometry.width + 8, VIEWPORT.width - geometry.x),
        height: Math.min(geometry.height + 8, VIEWPORT.height - geometry.y),
      };
      const withFocus = await page.screenshot({ clip });
      await page.evaluate(() => document.activeElement?.blur?.());
      await page.waitForTimeout(60);
      const without = await page.screenshot({ clip });
      await page.screenshot({ clip, path: resolve(OUT, `A3-${label}.png`) });
      return {
        ok: !withFocus.equals(without),
        why: `${withFocus.length} vs ${without.length} bytes`,
      };
    };

    // A card deep in a scrolled column: the focus ring's hardest case, because
    // the column is the scroll container and the card is drawn into a window.
    await focusFirstCard(page);
    for (let press = 0; press < 25; press += 1)
      await page.keyboard.press("ArrowDown");
    await settle(page);
    const cardClip = await clipping();
    check(
      "a card 25 rows into a scrolled column keeps its ring on screen",
      cardClip.ok,
      cardClip.why,
      "keyboard-focus-map.md:16-18 — focus is visible and never lost",
    );
    const cardPaint = await paints("card-in-scroller");
    check("that card's focus paints something", cardPaint.ok, cardPaint.why);

    // The palette input, over the scrim.
    await page.keyboard.press("Meta+k");
    await settle(page);
    const paletteClip = await clipping();
    check(
      "the palette input's focus is on screen over the scrim",
      paletteClip.ok,
      paletteClip.why,
    );
    await page.keyboard.press("Escape");
    await settle(page);

    // Both halves of the header's view segment (LC-243d). The hardest case in
    // the shell for a focus indicator, and one no other row here reaches: the
    // group clips, so the indicator has to be drawn *inside* the button —
    // which means `border: 0`, which means the 1px `accent-human` line the
    // focus map pairs with the ring is a second inset shadow rather than a
    // border.
    //
    // `paints` is the wrong instrument for this, and quietly. While the pressed
    // half was accent-filled, its ring in `--lc-accent-human-ring` was that
    // accent at 14% composited onto itself — the same colour — but the mix is
    // interpolated in oklab and comes back through sRGB a rounding step off, so
    // the two screenshots differed by three bytes of PNG and nothing a person
    // could see. `paints` passed on that build. So this measures the indicator
    // the way the eye judges it: composite each layer of the shadow, alpha and
    // all, over the fill it lands on, and keep the strongest contrast any of
    // them leaves. WCAG 2.2 SC 1.4.11 wants 3:1 of a focus indicator; the
    // accent-on-its-own-accent build scored 1.0, and the ring by itself — what
    // both halves wore until the accent line went in beside it — scores 1.2.
    const ringContrast = () =>
      page.evaluate(() => {
        const element = document.activeElement;
        const style = getComputedStyle(element);
        // Split on the commas between layers, not the ones inside `rgb(…)`.
        // Each layer serialises colour-first (`oklab(…) 0px 0px 0px 3px inset`),
        // so the colour is everything before its first length.
        const layers = style.boxShadow
          .split(/,(?![^(]*\))/)
          .map((layer) => layer.trim().match(/^(.*?)\s+-?[\d.]+px/)?.[1])
          .filter(Boolean);
        if (!layers.length) return { why: `box-shadow is ${style.boxShadow}` };

        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const paint = canvas.getContext("2d");
        paint.fillStyle = style.backgroundColor;
        const fill = paint.fillStyle;
        // A colour the canvas cannot parse leaves `fillStyle` where it was, so
        // asking twice from two different starting points is what tells an
        // unparseable colour apart from one that merely equals the fill — which
        // is a real answer (1.0) rather than a broken probe.
        const parses = (colour) => {
          paint.fillStyle = "#000000";
          paint.fillStyle = colour;
          const first = paint.fillStyle;
          paint.fillStyle = "#ffffff";
          paint.fillStyle = colour;
          return first === paint.fillStyle;
        };
        const pixel = (colour) => {
          paint.clearRect(0, 0, 1, 1);
          paint.fillStyle = fill;
          paint.fillRect(0, 0, 1, 1);
          if (colour) {
            paint.fillStyle = colour;
            paint.fillRect(0, 0, 1, 1);
          }
          return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const luminance = ([r, g, b]) =>
          [r, g, b]
            .map((c) => c / 255)
            .map((c) =>
              c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
            )
            .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);

        const under = luminance(pixel(null));
        const measured = layers.map((colour) => {
          if (!parses(colour)) return { colour, why: "canvas cannot parse it" };
          const [hi, lo] = [luminance(pixel(colour)), under].sort(
            (a, b) => b - a,
          );
          return { colour, ratio: (hi + 0.05) / (lo + 0.05) };
        });
        const best = measured.reduce((a, b) =>
          (b.ratio ?? 0) > (a.ratio ?? 0) ? b : a,
        );
        return {
          ratio: best.ratio,
          colour: best.colour,
          fill,
          why: best.ratio === undefined ? best.why : undefined,
        };
      });

    await page.evaluate(() => document.activeElement?.blur?.());
    for (const [half, is] of [
      ["pressed", (at) => at.className === "selected" && at.text === "Board"],
      ["unpressed", (at) => at.className === "" && at.text === "List"],
    ]) {
      const toSegment = await tabTo(page, is);
      if (!toSegment.found) {
        check(
          `the ${half} half of the view segment is reachable by Tab`,
          false,
          `Tab never reached it, stopped on ${toSegment.at.tag}.${toSegment.at.className}`,
        );
        continue;
      }
      const segmentClip = await clipping();
      check(
        `the ${half} half of the view segment keeps its ring on screen`,
        segmentClip.ok,
        segmentClip.why,
        "keyboard-focus-map.md:16-18 — focus is visible and never lost",
      );
      const ring = await ringContrast();
      check(
        `the ${half} half of the view segment paints an indicator on its own fill`,
        (ring.ratio ?? 0) >= 3,
        ring.why ??
          `${ring.ratio.toFixed(2)}:1 — ${ring.colour} over ${ring.fill}`,
        "components.md:30 — the ring and a 1px accent line, both of them",
      );
    }

    // A control inside the ticket panel, which overlays the surface. `paints`
    // blurs whatever it measured, so focus is put back on a card before the
    // `Enter` that opens the panel — otherwise this would be measuring a panel
    // that never opened.
    await focusFirstCard(page);
    await page.keyboard.press("Enter");
    await settle(page);
    const toEdit = await tabTo(page, (at) =>
      at.className.includes("description-edit"),
    );
    if (toEdit.found) {
      const panelClip = await clipping();
      check(
        "a control inside the ticket panel is not painted under the panel edge",
        panelClip.ok,
        panelClip.why,
      );
      const panelPaint = await paints("panel-control");
      check(
        "that control's focus paints something",
        panelPaint.ok,
        panelPaint.why,
      );
    } else {
      check(
        "a control inside the ticket panel is reachable",
        false,
        "Tab never reached it",
      );
    }
  } finally {
    await context.close();
  }
}

/* ---------- A4: reduced motion ---------- */

/**
 * Not "no animation" — `mvp_plan_order.md` § Step 16b asks that meaningful
 * motion stay short and never be the only carrier of state. So this checks two
 * things: that the durations actually collapse, and that a state change is still
 * legible once they have. An acknowledgement flash that was the *only* signal an agent
 * touched a ticket would pass the first and fail the second.
 */
async function auditReducedMotion(browser) {
  row("A4", "Reduced motion preserves state changes");
  const { context, page } = await board(browser, {
    reducedMotion: "reduce",
    selfTest: (target) =>
      target.addStyleTag({
        // A duration that outlives the media query: what plan 37 found once.
        content: ".ticket-row { transition-duration: 400ms !important; }",
      }),
  });
  try {
    const durations = await page.evaluate(() => {
      const seen = [];
      for (const element of document.querySelectorAll("*")) {
        const style = getComputedStyle(element);
        for (const value of [
          ...style.transitionDuration.split(","),
          ...style.animationDuration.split(","),
        ]) {
          const ms = value.trim().endsWith("ms")
            ? Number.parseFloat(value)
            : Number.parseFloat(value) * 1000;
          if (Number.isFinite(ms) && ms > 0) {
            seen.push({
              ms,
              on:
                element.className?.toString?.().slice(0, 40) ?? element.tagName,
            });
          }
        }
      }
      return seen;
    });
    /** `tokens/build.mjs:292` derives the block from the motion token group. */
    const long = durations.filter((entry) => entry.ms > 1);
    check(
      "no element animates once reduced motion is on",
      long.length === 0,
      long.length
        ? `${long.length} still animating, e.g. ${long[0].ms}ms on .${long[0].on}`
        : `${durations.length} durations, all collapsed`,
      "tokens/build.mjs:292 — the prefers-reduced-motion block",
    );

    // The state change most at risk of being motion-only: an external write.
    // The envelope is `board-trace.mjs`'s, down to `attribution` — the store
    // reads that, not an `actor` — and it lands on `PF-3`, whose status it keeps,
    // so the card repaints in place rather than moving column.
    await page.evaluate(() => {
      window.__longclawPerf.emit({
        contractVersion: 1,
        // Exactly one past the snapshot: a gap makes the store reconcile
        // instead of applying, and a reconcile carries no attribution.
        sequence: 1,
        projectId: "019c8ca0-0000-7000-8000-0000000000ff",
        emittedAt: "2026-08-04T00:00:00Z",
        event: {
          type: "ticketChanged",
          data: {
            source: "external",
            coalescedEvents: 1,
            detectedInMs: 12,
            attribution: {
              id: "evt_a11y",
              kind: "update",
              occurredAt: "2026-08-04T00:00:00Z",
              actor: { type: "agent", name: "Claude Code" },
            },
            ticket: {
              state: "indexed",
              key: "PF-3",
              id: "perf-3",
              title: "An agent touched this ticket",
              status: "in_review",
              priority: "none",
              labels: ["storage"],
              createdAt: "2026-07-29T00:00:00Z",
              updatedAt: "2026-08-04T00:00:00Z",
              checkedCount: 1,
              checklistCount: 1,
              commentCount: 0,
              attachmentCount: 0,
              contentHash: "hash-external",
              relativePath: ".longclaw/tickets/PF-3/ticket.md",
            },
          },
        },
      });
    });
    await settle(page);
    const treatment = await page.evaluate(() => {
      const acknowledged = document.querySelector(".ticket-row.acknowledged");
      if (!acknowledged) return { marked: false };
      const plain = document.querySelector(".ticket-row:not(.acknowledged)");
      const a = getComputedStyle(acknowledged);
      const b = plain ? getComputedStyle(plain) : undefined;
      return {
        marked: true,
        // The acknowledgement line: text, not motion.
        acknowledgement:
          acknowledged.querySelector(".actor")?.textContent?.trim() ?? "",
        border: a.borderTopColor,
        plainBorder: b?.borderTopColor ?? "",
      };
    });
    check(
      "an external change is still marked with motion collapsed",
      treatment.marked &&
        (treatment.acknowledgement !== "" ||
          treatment.border !== treatment.plainBorder),
      treatment.marked
        ? `text=${JSON.stringify(treatment.acknowledgement)} border ${treatment.border} vs ${treatment.plainBorder}`
        : "no card carried the acknowledgement",
      "mvp_plan_order.md § Step 16b — motion must not be the only carrier of state",
    );
    await page.screenshot({ path: resolve(OUT, "A4-reduced-motion.png") });
  } finally {
    await context.close();
  }
}

/* ---------- A5: zoom and larger text ---------- */

/**
 * The mechanism, named, because "200% zoom" without one is not reproducible:
 * the CSS viewport is halved to 720×450 against the same 1440×900 window, which
 * is what a 200% display scale or webview zoom does to layout. macOS larger text
 * is a third mechanism and is not this one.
 */
async function auditZoom(browser) {
  row("A5", "200% zoom does not overlap or hide primary controls");
  const { context, page } = await board(browser, {
    viewport: { width: VIEWPORT.width / 2, height: VIEWPORT.height / 2 },
    // Every header control pinned to the same spot: the overlap this row exists
    // to catch. `display: block` was the first attempt and proved nothing —
    // stacked controls do not overlap, so the row stayed green against a break.
    selfTest: (target) =>
      target.addStyleTag({
        content:
          ".content-header .toolbar-actions > * { position: fixed; top: 8px; left: 8px; }",
      }),
  });
  try {
    /** The controls a user cannot complete the lifecycle without. */
    const PRIMARY = [
      [".content-header .primary", "New ticket"],
      [".filter-field", "Filter field"],
      ['.view-segment button[aria-pressed="true"]', "View segment"],
      [".ordering-control .menu-trigger", "Ordering"],
      // The footer's `Open folder` is the rail's + tile now (LC-291a 1.2).
      [".rail-add", "Add a project"],
    ];
    const measured = await page.evaluate((controls) => {
      return controls.map(([selector, name]) => {
        const element = document.querySelector(selector);
        if (!element) return { name, present: false };
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          name,
          present: true,
          box: { x: box.x, y: box.y, width: box.width, height: box.height },
          shown: style.visibility !== "hidden" && style.display !== "none",
          inWindow:
            box.width > 0 &&
            box.height > 0 &&
            box.left >= -1 &&
            box.right <= window.innerWidth + 1,
        };
      });
    }, PRIMARY);

    const missing = measured.filter(
      (control) => !control.present || !control.shown,
    );
    check(
      "every primary control is still rendered at 200%",
      missing.length === 0,
      missing.length
        ? missing.map((c) => c.name).join(", ")
        : measured.map((c) => c.name).join(", "),
      "release-candidate.md § Accessibility report",
    );

    const clipped = measured.filter(
      (control) => control.present && !control.inWindow,
    );
    check(
      "no primary control is pushed outside the window at 200%",
      clipped.length === 0,
      clipped.length
        ? clipped
            .map(
              (c) =>
                `${c.name} at x=${Math.round(c.box.x)}..${Math.round(c.box.x + c.box.width)}`,
            )
            .join(", ")
        : "all within the window",
    );

    const overlaps = [];
    for (let left = 0; left < measured.length; left += 1) {
      for (let right = left + 1; right < measured.length; right += 1) {
        const a = measured[left];
        const b = measured[right];
        if (!a.present || !b.present) continue;
        const hit =
          a.box.x < b.box.x + b.box.width - 1 &&
          b.box.x < a.box.x + a.box.width - 1 &&
          a.box.y < b.box.y + b.box.height - 1 &&
          b.box.y < a.box.y + a.box.height - 1;
        if (hit) overlaps.push(`${a.name} × ${b.name}`);
      }
    }
    check(
      "no two primary controls overlap at 200%",
      overlaps.length === 0,
      overlaps.length ? overlaps.join(", ") : "none",
    );

    // The lifecycle still has to run at this size — a control that is on screen
    // but unreachable is the same failure one step later.
    const entry = await focusFirstCard(page);
    await page.keyboard.press("c");
    await settle(page);
    check(
      "quick create still opens at 200%",
      await visible(page, "form.quick-create-modal"),
      `entered the board in ${entry.presses} presses`,
      "keyboard-focus-map.md:32",
    );
    await page.screenshot({
      path: resolve(OUT, "A5-zoom.png"),
      fullPage: false,
    });
  } finally {
    await context.close();
  }
}

/* ---------- A6: the ticket panel's resize handle ---------- */

/**
 * The panel's width is the reader's (LC-238s), and a handle that only the
 * pointer can reach is the gap the panel's controls had before Step 17 and its
 * checklist rows had before LC-185. `keyboard-focus-map.md:65,68` is the
 * oracle: the handle is the panel's first Tab stop and `←`/`→` move it.
 *
 * Measured rather than asserted from state, because the failure this catches is
 * a width that is stored and never drawn: the panel's own box is what a reader
 * sees, so the box is what every check below reads.
 */
async function auditPanelResize(browser) {
  row("A6", "The ticket panel's width has a keyboard path");
  const { context, page } = await board(browser, {
    // The property the panel is drawn from, dropped on the floor. Everything
    // else still works — the handle is reachable, the arrows are handled, the
    // width is remembered — and not one press moves the panel, which is
    // precisely the defect a test of the state would have missed.
    selfTest: (target) =>
      target.evaluate(() => {
        const real = CSSStyleDeclaration.prototype.setProperty;
        CSSStyleDeclaration.prototype.setProperty = function setProperty(
          name,
          ...rest
        ) {
          if (name === "--ticket-panel-width") return undefined;
          return real.call(this, name, ...rest);
        };
      }),
  });
  const panelWidth = () =>
    page.evaluate(
      () =>
        document.querySelector(".ticket-panel")?.getBoundingClientRect()
          .width ?? 0,
    );
  try {
    await focusFirstCard(page);
    await page.keyboard.press("Enter");
    await settle(page);

    const opened = await panelWidth();
    check(
      "the panel opens at the width LC-227's properties rail needs",
      Math.round(opened) === 800,
      `${Math.round(opened)}px, rail floor 660`,
      "screen-specs.md:227 — 800px wide by default",
    );

    await page.keyboard.press("Tab");
    const at = await focused(page);
    check(
      "the handle is the panel's first Tab stop",
      at.role === "separator" && at.label === "Panel width",
      `focus=${at.role || at.tag} ${at.label || at.className}`,
      "keyboard-focus-map.md:65 — the panel's natural order",
    );

    await page.keyboard.press("ArrowLeft");
    await settle(page);
    const widened = await panelWidth();
    await page.keyboard.down("Shift");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.up("Shift");
    await settle(page);
    const coarse = await panelWidth();
    check(
      "`←` widens the panel, 16px a press and 64px with shift",
      Math.round(widened) === 816 && Math.round(coarse) === 880,
      `800 → ${Math.round(widened)} → ${Math.round(coarse)}`,
      "keyboard-focus-map.md:68 — 16px a press and 64px with `⇧`",
    );

    // Far more presses than the travel allows: the floor is the answer, not
    // the last press.
    await page.keyboard.down("Shift");
    for (let press = 0; press < 12; press += 1) {
      await page.keyboard.press("ArrowRight");
    }
    await page.keyboard.up("Shift");
    await settle(page);
    const floored = await panelWidth();
    const railed = await visible(page, ".panel-rail");
    check(
      "`→` stops at 660px rather than folding the properties rail away",
      Math.round(floored) === 660 && railed,
      `${Math.round(floored)}px, rail drawn=${railed}`,
      "screen-specs.md:228 — between 660px and 88%",
    );

    /*
     * The one state no jsdom test and no 1440px run can reach: a window with
     * nowhere to drag into. The handle stays a focus stop and says it is
     * unavailable — and, the defect this check exists for, keeps a grip a
     * reader can see. It was `transparent` here, which hid the control at
     * every window under 778px: the "I don't see the handle" report again,
     * told by window width instead of by hover. Read from the rendered
     * pseudo-element, because that is the only place the answer lives.
     */
    await page.setViewportSize({ width: 760, height: VIEWPORT.height });
    await settle(page);
    const unavailable = await page.evaluate(() => {
      const handle = document.querySelector(".panel-resize");
      if (!handle) return { said: "no handle", grip: "none" };
      return {
        said: handle.getAttribute("aria-disabled"),
        grip: getComputedStyle(handle, "::after").backgroundColor,
      };
    });
    const painted =
      unavailable.grip !== "transparent" &&
      !/^rgba\(\d+, \d+, \d+, 0\)$/.test(unavailable.grip);
    check(
      "a window with no travel says so, and still draws a grip",
      unavailable.said === "true" && painted,
      `aria-disabled=${unavailable.said} grip=${unavailable.grip}`,
      "screen-specs.md:229 — `ink-disabled` and unavailable rather than hidden",
    );
    await page.setViewportSize(VIEWPORT);
    await settle(page);

    // Closed and reopened: the width is device-level, so it is the same panel
    // whatever is in it.
    await page.keyboard.press("Escape");
    await settle(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await settle(page);
    const reopened = await panelWidth();
    check(
      "the next panel opens at the width the last one was left at",
      Math.round(reopened) === 660,
      `${Math.round(reopened)}px`,
      "screen-specs.md:228 — remembered for this machine",
    );
  } finally {
    await context.close();
  }
}

/* ---------- A7: the update path ---------- */

/**
 * The update path's keyboard contract (LC-256a), which is three controls and a
 * refusal: the footer's `Update` link, the pane's two presses, and the restart
 * that is held while a ticket write is outstanding.
 *
 * `keyboard-focus-map.md` § Updates is the oracle, and it is the only section
 * of it no other row here can reach: a build with no updater draws none of
 * this, and the harness is such a build unless `?update=available` says
 * otherwise. That flag is what this row is driven over — it serves a release
 * from a literal and makes no request, so the row proves a keyboard path
 * without ADR 0014's one request happening anywhere near it.
 *
 * LC-271h moved each state's press onto the release's title row and made the
 * notes a scrolling region and a tab stop (spec D10), so the pane's walk is now
 * `Check now` → the press → the notes → *Full release notes* → the toggle, and
 * the notes have to be reachable *and scrollable* from the keyboard at the
 * smallest window, where they are the part of the section that gives way.
 *
 * The held restart is the check worth the setup. `aria-disabled` rather than
 * `disabled` is a decision about *the keyboard*: a `disabled` button leaves the
 * tab order, so a reader arriving at the pane would find the press missing and
 * nothing saying why. So the button has to be reachable, has to be pressable,
 * and the press has to say the thing — three claims a rendering test cannot
 * make.
 */
async function auditUpdates(browser) {
  row(
    "A7",
    "The update path has a keyboard path, and it all lives in one pane",
  );
  const { context, page } = await board(browser, {
    query: { update: "available" },
    // Two breaks, because this row now covers two controls and one injection
    // would leave the other's checks unable to fail — which is how a probe
    // stops checking without anyone noticing.
    //
    // Focus is dropped on the floor for the one control the panel owes it back
    // to: everything else still works — the link is reachable, `Enter` opens
    // the pane, `Esc` closes it — and focus lands on `<body>` instead of on the
    // link a reader pressed, which is what a lost focus return is.
    //
    // And the star loses its `aria-label`, which for a control with no visible
    // words is the whole of what it says. The walk below finds it by class, so
    // it still terminates and the rest of the row still runs; what goes red is
    // the pair of claims about what the star is and where it stands.
    selfTest: (target) =>
      target.evaluate(() => {
        const real = HTMLElement.prototype.focus;
        HTMLElement.prototype.focus = function focus(...rest) {
          if (this.classList?.contains("upd-link")) return undefined;
          return real.apply(this, rest);
        };
        // And the notes lose their tab stop (LC-271h): the region is still
        // drawn and still scrolls under a pointer, and the keyboard can no
        // longer reach it, which is the defect the stop exists to prevent.
        const strip = () => {
          document
            .querySelector(".app-statusbar .gh-star")
            ?.removeAttribute("aria-label");
          document.querySelector(".upd-notes")?.removeAttribute("tabindex");
        };
        strip();
        new globalThis.MutationObserver(strip).observe(document.body, {
          childList: true,
          subtree: true,
        });
      }),
  });
  /** The link's accessible name, which names the version it would fetch. */
  const LINK = "Update to LongClaw 0.2.0";
  const onLink = (at) => at.label === LINK;
  /** The star's accessible name with no count known, which a harness build has
   *  (it serves no `star_count`). It is the whole of the control's copy. */
  const STAR = "Star LongClaw on GitHub. Opens github.com in your browser.";
  /** Found by class rather than by name, so the walk terminates even when the
   *  self-test has taken the name away — the thing being checked. */
  const onStar = (at) => (at.className || "").includes("gh-star");
  /** What holds focus, in the terms a checkbox with no name of its own needs. */
  const activeShape = () =>
    page.evaluate(() => {
      const element = document.activeElement;
      return {
        tag: element?.tagName.toLowerCase() ?? "body",
        type: element?.getAttribute("type") ?? "",
        text: (element?.textContent ?? "").trim().slice(0, 40),
        inAuto: Boolean(element?.closest(".upd-auto")),
        inPane: Boolean(element?.closest(".settings-section")),
        inHead: Boolean(element?.closest(".upd-card-head")),
        role: element?.getAttribute("role") ?? "",
        label: element?.getAttribute("aria-label") ?? "",
      };
    });
  try {
    // The shell's order (rule 1): the side panel, then the header's controls,
    // then the status bar — the `Update` link and, last of all, the star.
    // Walked rather than queried: the question is what a reader reaches and in
    // what order, and a selector answers neither.
    //
    // LC-257s moved the link out of the side panel's footer, and LC-291a 1.2
    // put the footer's pair on the rail's + tile. What has to hold now is that it is *after* the rail
    // and the header, and that the star is the stop immediately after it —
    // which is also the only way this row sees the star at all.
    const stops = [];
    for (let press = 0; press < 32; press += 1) {
      await page.keyboard.press("Tab");
      const at = await focused(page);
      stops.push(at.label || at.text || at.className || at.tag);
      if (onStar(at)) break;
    }
    const linkAt = stops.findIndex((stop) => stop === LINK);
    const starAt = stops.findIndex((stop) => stop === STAR);
    // The rail is one roving stop — the current project's tile, named with its
    // `⌘n` — and the + tile is inside that group, not a stop of its own.
    const railAt = stops.findIndex((stop) => /, ⌘\d$/.test(stop));
    const headerAt = stops.findIndex((stop) => stop === "Filter tickets");
    check(
      "the status bar's `Update` link is a Tab stop, after the rail and the header",
      railAt >= 0 && headerAt > railAt && linkAt > headerAt,
      `${stops.slice(Math.max(0, linkAt - 3), linkAt + 1).join(" → ")}`,
      "keyboard-focus-map.md:12,200 — the shell's order follows the DOM",
    );
    check(
      "the star control is the stop after it, and the last stop in the shell",
      starAt === linkAt + 1 && starAt === stops.length - 1,
      `${stops.slice(-3).join(" → ")}`,
      "keyboard-focus-map.md:217 — the star is the last stop in the shell",
    );
    check(
      "the star says what it is, having no visible label to repeat",
      await page.evaluate(() => {
        const star = document.querySelector(".app-statusbar .gh-star");
        const mark = star?.querySelector("svg");
        return Boolean(
          star &&
          star.getAttribute("tabindex") === "0" &&
          /^Star LongClaw on GitHub/.test(
            star.getAttribute("aria-label") || "",
          ) &&
          /Opens github\.com in your browser/.test(
            star.getAttribute("aria-label") || "",
          ) &&
          mark?.getAttribute("aria-hidden") === "true",
        );
      }),
      await page.evaluate(() => {
        const star = document.querySelector(".app-statusbar .gh-star");
        return `label=${JSON.stringify(star?.getAttribute("aria-label") || "")} text=${JSON.stringify((star?.textContent || "").trim())}`;
      }),
      "keyboard-focus-map.md:220-226 — the aria-label is the whole offer, and the mark is decorative",
    );

    // Back to the link, so the rest of this row runs from where it used to.
    await page.keyboard.press("Shift+Tab");
    await settle(page);

    await page.keyboard.press("Enter");
    await settle(page);
    const landed = await activeShape();
    const selected = await textOf(
      page,
      '.settings-nav-row[aria-selected="true"]',
    );
    check(
      "`Enter` opens the panel on `Updates` with focus on the pane's first control",
      (await visible(page, ".settings-panel")) &&
        selected.startsWith("Updates") &&
        landed.inPane &&
        landed.text === "Check now",
      `section=${JSON.stringify(selected)} focus=${landed.text || landed.tag}`,
      "keyboard-focus-map.md:201 — focus enters the pane's first control",
    );

    // The dot is decorative, so the row has to say it in words as well.
    const navRow = await page.evaluate(() => {
      const row = document.querySelector(
        '.settings-nav-row[aria-selected="true"]',
      );
      return {
        dot: Boolean(row?.querySelector(".nav-dot")),
        hidden:
          row?.querySelector(".visually-hidden")?.textContent?.trim() ?? "",
      };
    });
    check(
      "the nav row carries the news in words as well as in colour",
      navRow.dot && navRow.hidden === "An update is available",
      `dot=${navRow.dot} words=${JSON.stringify(navRow.hidden)}`,
      "keyboard-focus-map.md:206-207 — the dots are decorative",
    );

    await page.keyboard.press("Tab");
    const onDownload = await activeShape();
    await page.keyboard.press("Tab");
    const onNotes = await activeShape();
    await page.keyboard.press("Tab");
    const onFull = await activeShape();
    await page.keyboard.press("Tab");
    const onToggle = await activeShape();
    check(
      "the pane's order is `Check now` → `Update` on the title row → the notes → `Full release notes` → the toggle",
      onDownload.text === "Update" &&
        onDownload.inHead &&
        onNotes.role === "region" &&
        onNotes.label === "Release notes for 0.2.0" &&
        onFull.text === "Full release notes" &&
        onFull.label === "Full release notes for 0.2.0, on longclaw.io" &&
        onToggle.tag === "input" &&
        onToggle.type === "checkbox" &&
        onToggle.inAuto,
      `${onDownload.text}${onDownload.inHead ? " (title row)" : ""} → ${onNotes.role || onNotes.tag}[${JSON.stringify(onNotes.label)}] → ${onFull.text} → ${onToggle.tag}[type=${onToggle.type}]`,
      "keyboard-focus-map.md:202 — the pane's Tab order",
    );

    // The notes give way, not the section: at the smallest window the box
    // scrolls inside itself, from the keyboard, and the section does not.
    await page.setViewportSize({ width: VIEWPORT.width, height: 620 });
    await settle(page);
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    const regionAgain = await activeShape();
    const before = await page.evaluate(() => {
      const notes = document.querySelector(".upd-notes");
      const section = document.querySelector(".settings-section");
      return {
        overflows: notes ? notes.scrollHeight > notes.clientHeight + 1 : false,
        top: notes?.scrollTop ?? -1,
        sectionScrolls: section
          ? section.scrollHeight > section.clientHeight + 1
          : true,
      };
    });
    await page.keyboard.press("PageDown");
    await page.keyboard.press("ArrowDown");
    await settle(page);
    const after = await page.evaluate(
      () => document.querySelector(".upd-notes")?.scrollTop ?? -1,
    );
    check(
      "at the smallest window the notes scroll from the keyboard, and the section does not",
      regionAgain.role === "region" &&
        before.overflows &&
        before.top === 0 &&
        after > 0 &&
        !before.sectionScrolls,
      `focus=${regionAgain.role || regionAgain.tag} overflows=${before.overflows} scrollTop ${before.top}→${after} sectionScrolls=${before.sectionScrolls}`,
      "keyboard-focus-map.md:202 — the notes are a region and a stop",
    );
    await page.setViewportSize(VIEWPORT);
    await settle(page);

    // The first press. Back onto it, from the notes.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    let sawProgress = false;
    try {
      await page.waitForSelector(".upd-progress", { timeout: 3_000 });
      sawProgress = true;
    } catch {
      // Recorded as a failed check below rather than as a thrown row: the
      // question is whether a reader sees the download, and "no" is an answer.
    }
    await page
      .waitForSelector(".upd-ready", { timeout: 10_000 })
      .catch(() => {});
    const ready = await textOf(page, ".upd-ready");
    const restart = await tabTo(
      page,
      (at) => at.text === "Restart to update",
      8,
    );
    check(
      "`Enter` downloads, and the second press appears only once it has verified",
      sawProgress && ready === "Downloaded and verified." && restart.found,
      `progress=${sawProgress} ready=${JSON.stringify(ready)} restart after ${restart.presses} presses`,
      "keyboard-focus-map.md:202 — `Restart to update` after the download",
    );

    await page.keyboard.press("Escape");
    await settle(page);
    const back = await focused(page);
    check(
      "`Esc` closes the pane and focus returns to the link that opened it",
      !(await visible(page, ".settings-panel")) && onLink(back),
      `focus=${back.label || back.className || back.tag}`,
      "keyboard-focus-map.md:259 — settings returns focus to its opener",
    );

    // A ticket write, held open, so the restart has something to wait for.
    await page.evaluate(() => window.__longclawPerf.holdWrites(20_000));
    await focusFirstCard(page);
    await page.keyboard.press("s");
    await settle(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await settle(page);

    // Backwards: the link is above the board in the DOM, so walking forward
    // would be a lap of the document rather than a walk to the control.
    const backToLink = await tabTo(page, onLink, 30, "Shift+Tab");
    await page.keyboard.press("Enter");
    await settle(page);
    const held = await page.evaluate(() => {
      const button = [
        ...document.querySelectorAll(".upd-card-head button"),
      ].find((node) => node.textContent?.trim() === "Restart to update");
      return {
        found: Boolean(button),
        said: button?.getAttribute("aria-disabled") ?? "",
        stop: button?.getAttribute("tabindex") ?? "",
        disabled: button?.hasAttribute("disabled") ?? false,
        why: document.querySelector(".upd-why")?.textContent?.trim() ?? "",
      };
    });
    check(
      "a write in flight holds the restart without taking away its tab stop",
      backToLink.found &&
        held.said === "true" &&
        held.stop === "0" &&
        !held.disabled &&
        held.why === "Waiting for a save to finish.",
      `aria-disabled=${held.said} tabindex=${held.stop} disabled=${held.disabled} why=${JSON.stringify(held.why)}`,
      "keyboard-focus-map.md:203 — `aria-disabled` and not `disabled`",
    );

    const reached = await tabTo(
      page,
      (at) => at.text === "Restart to update",
      8,
    );
    await page.keyboard.press("Enter");
    await settle(page);
    const announced = await textOf(page, "[aria-live] .visually-hidden");
    check(
      "pressing it announces why it is held rather than doing nothing",
      reached.found && announced === "Restart is waiting for a save to finish.",
      `reached=${reached.found} announced=${JSON.stringify(announced)}`,
      "keyboard-focus-map.md:203 — the reason is announced",
    );
  } finally {
    await context.close();
  }
}

/* ---------- main ---------- */

/* ---------- A8: the sidebar's order, from the keyboard ---------- */

/**
 * Reordering the sidebar without a pointer (LC-260j).
 *
 * The gesture this was built for is a drag, and there is no pointer anywhere in
 * this file, so `⌥↑`/`⌥↓` on the focused row is the whole of the keyboard's
 * path to it — and if it did not exist the feature would be unreachable for
 * anyone who does not drag, which rule 1 forbids.
 *
 * Two things are checked that no other row here has to check, because on this
 * surface the order is a *number the row wears*: the badge has to follow the
 * move, and the move has to be said out loud. `⌘1`–`⌘9` is a row's position in
 * **Local**, so a row that moved while its badge stayed put is a shortcut
 * pointing at the wrong project, and a row that moved in silence is a change a
 * screen reader never hears.
 */
async function auditSidebarOrder(browser) {
  row("A8", "The sidebar's order can be changed from the keyboard");
  const { context, page } = await board(browser, {
    // Ten, because nine is the number of chords: crossing the ninth place is
    // the badge being lost, and a sidebar of nine cannot ask that question.
    query: { projects: "10" },
    // The reorder taken away, and nothing else: the rows are still reachable
    // and still say which keys move them, and the keys do nothing. That is
    // exactly what a feature with no keyboard path looks like from here.
    selfTest: (target) =>
      target.evaluate(() => {
        document.addEventListener(
          "keydown",
          (event) => {
            if (event.altKey) event.stopImmediatePropagation();
          },
          true,
        );
      }),
  });
  /** The Local list as it reads: each row's id, name and badge. */
  const local = () =>
    page.evaluate(() => {
      const section = [...document.querySelectorAll(".project-section")].find(
        (one) => one.querySelector("h2")?.textContent === "Local",
      );
      return [...(section?.querySelectorAll(".project-row") ?? [])].map(
        (item) => ({
          id: item.dataset.projectId,
          name: item.querySelector("strong")?.textContent ?? "",
          badge: item.querySelector(".project-number")?.textContent ?? "",
        }),
      );
    });
  const inLocal = (at) =>
    at.projectSection === "Local" && at.projectId !== undefined;
  try {
    // The shell's order (rule 1): the gear, then the project rows. Walked
    // rather than queried — the question is what a reader reaches.
    const reached = await tabTo(page, inLocal);
    check(
      "a Local project row is reachable by Tab",
      reached.found,
      `${reached.presses} presses → ${reached.at.projectName || reached.at.tag}`,
      "keyboard-focus-map.md:12 — the shell's order follows the DOM",
    );
    if (!reached.found) return;

    const advertised = await page.evaluate(() =>
      document.activeElement?.getAttribute("aria-keyshortcuts"),
    );
    check(
      "the focused row says which keys move it",
      Boolean(
        advertised?.includes("Alt+ArrowUp") &&
        advertised.includes("Alt+ArrowDown"),
      ),
      `aria-keyshortcuts=${JSON.stringify(advertised ?? "")}`,
      "keyboard-focus-map.md:233 — `⌥↑`/`⌥↓` move the row within its section",
    );

    const before = await local();
    await page.keyboard.press("Alt+ArrowDown");
    await settle(page);
    const after = await local();
    check(
      "`⌥↓` moves the focused row one place down Local",
      before.length > 1 &&
        after[0]?.id === before[1]?.id &&
        after[1]?.id === before[0]?.id &&
        after[1]?.id === reached.at.projectId,
      `${before.map((one) => one.name).join(", ")} → ` +
        `${after.map((one) => one.name).join(", ")}`,
      "keyboard-focus-map.md:233 — `⌥↑`/`⌥↓` move the row within its section",
    );
    check(
      "the badge follows the row, so the chord and the number still agree",
      after[0]?.badge === "⌘1" && after[1]?.badge === "⌘2",
      `${after
        .slice(0, 2)
        .map((one) => `${one.badge || "(none)"} ${one.name}`)
        .join(", ")}`,
      "keyboard-focus-map.md:34 — the nth project of the sidebar's Local list",
    );
    const stillOn = await focused(page);
    check(
      "the row that moved keeps focus, so the next press moves the same row",
      stillOn.projectId === reached.at.projectId,
      `focus=${stillOn.projectName || stillOn.className || stillOn.tag}`,
      "keyboard-focus-map.md:16-18 — focus is visible and never lost",
    );
    const said = await textOf(page, ".toast-stack");
    check(
      "the move is announced, with the place and the chord it landed on",
      said.includes(`Moved ${before[0]?.name} to 2 of 10`) &&
        said.includes("⌘2"),
      JSON.stringify(said.slice(0, 80)),
      "keyboard-focus-map.md:239-241 — the move is announced, place and chord",
    );

    // The ninth place, which is the one boundary on this surface: nine chords
    // and ten projects, so a row stepped past it loses its badge and the row it
    // passed gains one. Both have to be true at once, and neither is visible
    // anywhere but on the rows themselves.
    const ninth = after[8];
    const toNinth = await tabTo(
      page,
      (at) => inLocal(at) && at.projectId === ninth?.id,
    );
    check(
      "the ninth row is reachable by Tab as well",
      toNinth.found,
      `${toNinth.presses} presses → ${toNinth.at.projectName || toNinth.at.tag}`,
      "keyboard-focus-map.md:12 — the shell's order follows the DOM",
    );
    if (!toNinth.found) return;
    await page.keyboard.press("Alt+ArrowDown");
    await settle(page);
    const crossed = await local();
    check(
      "a row stepped past the ninth place loses its badge, and the row it passed gains one",
      crossed[9]?.id === ninth?.id &&
        crossed[9]?.badge === "" &&
        crossed[8]?.badge === "⌘9" &&
        crossed[8]?.id === after[9]?.id,
      `${crossed
        .slice(8)
        .map((one) => `${one.badge || "(none)"} ${one.name}`)
        .join(", ")}`,
      "keyboard-focus-map.md:34 — the nth project of the sidebar's Local list",
    );
    const lost = await textOf(page, ".toast-stack");
    check(
      "and says so, rather than leaving it to be found by pressing a key",
      lost.includes(`Moved ${ninth?.name} to 10 of 10`) &&
        lost.includes("no shortcut"),
      JSON.stringify(lost.slice(0, 80)),
      "keyboard-focus-map.md:239-241 — the move is announced, place and chord",
    );
  } finally {
    await context.close();
  }
}

/* ---------- A9: attachments and references (LC-206) ---------- */

/**
 * The controls LC-206 added to the panel, walked with the keyboard alone: the
 * toolbar's Attach button inside its roving group, the References toggle, its
 * Add menu, a row's `⋮` menu, and where focus lands after Remove takes the row
 * (and its `⋮`) away. The pickers are macOS panels; the harness answers each
 * as cancelled and records that it was raised.
 */
async function auditAttachments(browser) {
  row("A9", "Attachments and References are reachable from the keyboard");
  const { context, page } = await board(browser, {
    query: { refs: "1" },
    // Enter and Space swallowed inside the References section and on the
    // toolbar: everything is still reachable and still labelled, and nothing
    // opens. That is what a pointer-only control looks like from here.
    selfTest: (target) =>
      target.evaluate(() => {
        document.addEventListener(
          "keydown",
          (event) => {
            const inside = event.target?.closest?.(
              ".references, [aria-label='Formatting']",
            );
            if (inside && (event.key === "Enter" || event.key === " ")) {
              event.stopImmediatePropagation();
              event.preventDefault();
            }
          },
          true,
        );
      }),
  });
  const raised = () => page.evaluate(() => [...window.__longclawRaised]);
  const menuItems = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("[role='menu'] [role='menuitem']")].map(
        (item) => item.textContent.trim(),
      ),
    );
  try {
    await focusFirstCard(page);
    await page.keyboard.press("Enter");
    await settle(page);

    // References: the toggle is its own Tab stop and says whether it is open.
    const toggle = await tabTo(page, (at) =>
      at.className.includes("references-toggle"),
    );
    check(
      "the References toggle is reachable by Tab",
      toggle.found,
      `${toggle.presses} presses → ${toggle.at.text || toggle.at.tag}`,
      "keyboard-focus-map.md:287 — the References heading is its own Tab stop",
    );
    if (!toggle.found) return;
    await page.keyboard.press("Enter");
    await settle(page);
    const expanded = await page.evaluate(() =>
      document
        .querySelector(".references-toggle")
        ?.getAttribute("aria-expanded"),
    );
    check(
      "Enter on the toggle expands the section",
      expanded === "true",
      `aria-expanded=${expanded}`,
      "keyboard-focus-map.md:287 — a toggle button (`aria-expanded`)",
    );

    // Add: the next stop, a menu button whose menu reads both ways in.
    await page.keyboard.press("Tab");
    const add = await focused(page);
    check(
      "Add follows the toggle",
      add.className.includes("references-add"),
      `focus=${add.text || add.className}`,
      "keyboard-focus-map.md:288 — **Add** after it is a menu button",
    );
    await page.keyboard.press("Enter");
    await settle(page);
    const addItems = await menuItems();
    check(
      "Enter on Add opens its menu with both ways in",
      addItems.some((text) => text.startsWith("Attach a file")) &&
        addItems.some((text) => text.startsWith("Add a reference")),
      JSON.stringify(addItems),
      "keyboard-focus-map.md:288-289 — _Attach a file…_, _Add a reference…_",
    );
    await page.keyboard.press("Escape");
    await settle(page);
    const back = await focused(page);
    check(
      "Esc closes the Add menu and puts focus back on Add",
      back.className.includes("references-add") &&
        (await menuItems()).length === 0,
      `focus=${back.text || back.className}`,
      "keyboard-focus-map.md:288 — the app's menu keys",
    );

    // A row: one Tab stop, its `⋮`, and Remove from its menu.
    const kebab = await tabTo(page, (at) =>
      at.label.startsWith("Actions for "),
    );
    check(
      "a References row's ⋮ is reachable by Tab",
      kebab.found,
      `${kebab.presses} presses → ${kebab.at.label || kebab.at.tag}`,
      "keyboard-focus-map.md:290 — each References row is one Tab stop: its ⋮",
    );
    if (kebab.found) {
      await page.keyboard.press("Enter");
      await settle(page);
      const rowItems = await menuItems();
      check(
        "Enter on ⋮ opens the row's menu",
        rowItems.some((text) => text.startsWith("Remove")),
        JSON.stringify(rowItems),
        "keyboard-focus-map.md:290-291 — opens the row's menu with the app's menu keys",
      );
      const remove = await tabTo(
        page,
        (at) => at.role === "menuitem" && at.text.startsWith("Remove"),
        8,
        "ArrowDown",
      );
      if (remove.found) {
        await page.keyboard.press("Enter");
        await page.waitForTimeout(400);
      }
      const after = await focused(page);
      const gone = await page.evaluate(
        () => !document.querySelector("[aria-label^='Actions for ']"),
      );
      check(
        "after Remove, the row is gone and focus is on the References toggle",
        remove.found && gone && after.className.includes("references-toggle"),
        `removed=${gone} focus=${after.text || after.className || after.tag}`,
        "keyboard-focus-map.md:290 — focus falls to the nearest control still standing",
      );
    }

    // Attach: the seventh button of a formatting toolbar's one roving stop —
    // here the comment composer's, which is always on screen.
    const toolbar = await tabTo(page, (at) => at.label === "Bold", 40);
    let attach = toolbar;
    if (toolbar.found) {
      attach = await tabTo(
        page,
        (at) => at.label === "Attach files",
        8,
        "ArrowRight",
      );
    }
    check(
      "Attach is reached with → inside the toolbar's one Tab stop",
      toolbar.found && attach.found,
      `${toolbar.presses} Tabs → ${toolbar.at.label || toolbar.at.tag}, then → ${attach.at.label || attach.at.tag}`,
      "keyboard-focus-map.md:282-284 — inside the group's one roving tab stop",
    );
    if (attach.found) {
      await page.keyboard.press("Enter");
      await settle(page);
    }
    const asked = await raised();
    check(
      "Enter on Attach raises the file picker",
      asked.includes("choose_files_to_attach"),
      JSON.stringify(asked),
      "keyboard-focus-map.md:284 — `Enter`/`Space` raise the picker",
    );
  } finally {
    await context.close();
  }
}

/* ---------- A10 and A11: the rail and the project column (LC-291a) ---------- */

const RAIL =
  "keyboard-focus-map.md:306-308 — the rail is one Tab stop, the window's first";
const ARROWS =
  "keyboard-focus-map.md:310-311 — `↑`/`↓` between tiles, `Home`/`End` to the ends";
const MOVE =
  "keyboard-focus-map.md:312-313 — `⌥↑`/`⌥↓` move the focused tile and focus stays";
const ADD =
  "keyboard-focus-map.md:314-317 — the + is the last stop and opens its menu";
const COLUMN =
  "keyboard-focus-map.md:318-323 — Board follows the identity header, then the terminal controls";
const inRail = (at) => at.className.includes("rail-tile");
const isAdd = (at) => inRail(at) && at.label === "Add a project";
const isGear = (at) => at.label === "Project settings";
const isBoardTab = (at) => at.className.includes("tab-link");
/** A tile's project name: its label up to the chord (copy deck `rail.tile.aria`). */
const tileName = (label) => label.split(",")[0];
/** What a check's detail says focus was on. */
const where = (at) => at.label || at.text || at.className || at.tag;

/**
 * Whether the bundle under test has the rail at all. One without it would fail
 * every check below for a reason none of them names, so this says it once.
 */
async function drawsTheRail(page) {
  const built = await page.evaluate(
    () => document.querySelector(".project-rail") !== null,
  );
  check(
    "the bundle draws the project rail",
    built,
    built ? "" : "no .project-rail in the bundle under test",
  );
  return built;
}

/**
 * The rail walked with the keyboard alone (LC-291a 1.1): the window's first
 * stop and one stop, its arrows, `⌥↑`, its + menu and the create form's Cancel, and
 * the + keeping the stop when focus comes back to it from outside the rail.
 */
async function auditRail(browser) {
  row("A10", "The project rail is reachable from the keyboard");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // The rail's tiles taken out of the tab order, and nothing else: they are
    // still drawn and still answer their keys, and no Tab reaches them. That is
    // what a rail without the roving stop looks like from here.
    selfTest: (target) =>
      target.evaluate(() => {
        for (const tile of document.querySelectorAll(".rail-tile")) {
          tile.setAttribute("tabindex", "-1");
        }
      }),
  });
  /** The rail's tiles as they read: name and whether each is the current one. */
  const tiles = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".rail-list .rail-tile")].map((tile) => ({
        label: tile.getAttribute("aria-label") ?? "",
        current: tile.getAttribute("aria-current") === "true",
        stop: tile.tabIndex === 0,
      })),
    );
  try {
    if (!(await drawsTheRail(page))) return;

    // From the page as it loads, as a reader arriving by keyboard meets it.
    await page.keyboard.press("Tab");
    const first = await focused(page);
    const before = await tiles();
    const active = before.find((one) => one.current);
    check(
      "the first Tab lands on the rail, on the current project's tile",
      inRail(first) && first.label === active?.label,
      `focus=${first.label || first.className || first.tag}; current=${active?.label ?? "(none)"}`,
      RAIL,
    );
    if (!inRail(first)) return;

    await page.keyboard.press("Tab");
    const afterRail = await focused(page);
    check(
      "the rail is one stop: the next Tab leaves it for the identity header's gear",
      isGear(afterRail),
      `focus=${afterRail.label || afterRail.className || afterRail.tag}`,
      RAIL,
    );

    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("ArrowDown");
    const second = await focused(page);
    check(
      "`↓` moves to the next tile",
      inRail(second) && second.label === before[1]?.label,
      `focus=${second.label || second.tag}`,
      ARROWS,
    );
    await page.keyboard.press("Alt+ArrowUp");
    await settle(page);
    const moved = await tiles();
    const stayed = await focused(page);
    check(
      "`⌥↑` moves the focused tile up the rail, and focus stays on it",
      tileName(moved[0]?.label ?? "") === tileName(before[1]?.label ?? "?") &&
        tileName(stayed.label) === tileName(before[1]?.label ?? "?"),
      `${before.map((one) => one.label).join(" | ")} → ` +
        `${moved.map((one) => one.label).join(" | ")}; focus=${stayed.label}`,
      MOVE,
    );

    await page.keyboard.press("End");
    const add = await focused(page);
    check(
      "`End` reaches the + at the foot of the rail",
      isAdd(add),
      `focus=${add.label || add.tag}`,
      ADD,
    );
    await page.keyboard.press("Enter");
    await settle(page);
    const inMenu = await focused(page);
    check(
      "`Return` on the + opens its menu, on Create Project",
      inMenu.role === "menuitem" && inMenu.text === "Create Project",
      `focus=${inMenu.role}:${inMenu.text}`,
      ADD,
    );
    await page.keyboard.press("Escape");
    await settle(page);
    const back = await focused(page);
    check(
      "`Esc` closes the menu and hands focus back to the +",
      isAdd(back),
      `focus=${back.label || back.tag}`,
      ADD,
    );
    // The stop moves with focus, so Shift+Tab from the + leaves the rail
    // rather than stopping on a tile on the way out (the review of 1.2 found
    // the stop left on the current tile). Coming back in finds the current
    // tile again: the stop goes home whenever focus leaves the rail.
    await page.keyboard.press("Shift+Tab");
    const out = await focused(page);
    check(
      "Shift+Tab from the + leaves the rail",
      !inRail(out),
      `focus=${out.label || out.className || out.tag}`,
      RAIL,
    );
    await page.keyboard.press("Tab");
    const home = await focused(page);
    const nowCurrent = (await tiles()).find((one) => one.current);
    check(
      "Tab back in finds the current project's tile",
      inRail(home) && home.label === nowCurrent?.label,
      `focus=${home.label || home.tag}; current=${nowCurrent?.label ?? "(none)"}`,
      "keyboard-focus-map.md:308-310 — the stop goes back to the active tile when focus leaves",
    );
    await page.keyboard.press("End");

    // Create Project opens the form in the column, and Cancel comes home.
    await page.keyboard.press("Enter");
    await settle(page);
    await page.keyboard.press("Enter");
    await settle(page);
    const formOpen = await visible(page, ".side-panel .create-region");
    const columnHidden = !(await visible(page, ".project-column"));
    check(
      "Create Project opens the create form in the column, in place of its tabs",
      formOpen && columnHidden,
      `form=${formOpen} column hidden=${columnHidden}`,
      ADD,
    );
    const cancel = await tabTo(
      page,
      (at) => at.tag === "button" && at.text === "Cancel",
      30,
    );
    check(
      "the form's Cancel is reachable by Tab",
      cancel.found,
      `${cancel.presses} presses → ${cancel.at.text || cancel.at.tag}`,
      ADD,
    );
    if (cancel.found) {
      await page.keyboard.press("Enter");
      await settle(page);
      const landed = await focused(page);
      const columnBack = await visible(page, ".project-column");
      check(
        "Cancel closes the form, puts the column back and focus on the +",
        isAdd(landed) && columnBack,
        `focus=${landed.label || landed.tag}; column=${columnBack}`,
        ADD,
      );
      // Cancel hands focus to the + from outside the rail, so this is the
      // path where the + has to take the stop for itself: left on the current
      // tile, Shift+Tab from the + would stop there on its way out.
      await page.keyboard.press("Shift+Tab");
      const outAgain = await focused(page);
      check(
        "Shift+Tab from the + that Cancel focused leaves the rail too",
        !inRail(outAgain),
        `focus=${outAgain.label || outAgain.className || outAgain.tag}`,
        RAIL,
      );
      await page.keyboard.press("Tab");
    }
  } finally {
    await context.close();
  }
}

/**
 * The project column under the identity header (1.3): Board as the column's one
 * stop and the current tab, between the identity header's controls and the
 * content header, in a landmark named for the project.
 *
 * Opening another project is not here: the harness answers every
 * `open_project` with its one fixture, so the column could not be renamed. The
 * vitest suite (`App.rail.test.tsx`) holds that.
 */
async function auditColumn(browser) {
  row("A11", "The project column is reachable from the keyboard");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // Board taken out of the tab order, and nothing else: the row is still
    // drawn, still current and still in its landmark, and no Tab reaches it.
    selfTest: (target) =>
      target.evaluate(() => {
        for (const tab of document.querySelectorAll(".tab-link")) {
          tab.setAttribute("tabindex", "-1");
        }
      }),
  });
  try {
    if (!(await drawsTheRail(page))) return;
    // From the page as it loads: the rail, then the identity header.
    await page.keyboard.press("Tab");
    const toGear = await tabTo(page, (at) => isBoardTab(at) || isGear(at), 4);
    check(
      "Tab from the rail reaches the identity header's gear first",
      isGear(toGear.at),
      `focus=${where(toGear.at)}`,
      COLUMN,
    );
    const boardTab = await tabTo(page, isBoardTab, 6);
    const current = await page.evaluate(() =>
      document.activeElement?.getAttribute("aria-current"),
    );
    const landmark = await page.evaluate(
      () =>
        document.activeElement?.closest("nav")?.getAttribute("aria-label") ??
        "",
    );
    const projectName = await textOf(page, ".project-identity h1");
    check(
      "Board is reachable by Tab after the identity header, as the current tab",
      boardTab.found && current === "page",
      `${boardTab.presses} presses → ${where(boardTab.at)}; aria-current=${current}`,
      COLUMN,
    );
    check(
      "the column is a landmark named for the project",
      landmark !== "" && landmark === projectName,
      `nav=${JSON.stringify(landmark)} project=${JSON.stringify(projectName)}`,
      COLUMN,
    );
    await page.keyboard.press("Tab");
    for (const name of ["New terminal", "New Terminal"]) {
      const focusedName = await page.evaluate(
        () =>
          document.activeElement?.getAttribute("aria-label") ??
          document.activeElement?.textContent,
      );
      check(
        `Tab reaches ${name}`,
        focusedName === name,
        `focus=${focusedName}`,
        COLUMN,
      );
      if (focusedName !== name) return;
      if (name === "New terminal") await page.keyboard.press("Tab");
    }
    await page.keyboard.press("Enter");
    for (const name of ["shell-1 zsh", "shell-2 zsh"]) {
      if (name === "shell-2 zsh") await page.keyboard.press("Meta+t");
      const focusedPane = await page
        .waitForFunction(
          (label) =>
            document.activeElement
              ?.closest(".terminal-pane")
              ?.getAttribute("aria-label") === label &&
            document.querySelector(
              '.project-column [aria-current="page"] .tab-name',
            )?.textContent === label,
          name,
          { timeout: 5000 },
        )
        .then(
          () => true,
          () => false,
        );
      check(
        `${name} is selected and the shell has focus`,
        focusedPane,
        `focus=${where(await focused(page))}`,
        COLUMN,
      );
      if (!focusedPane) return;
    }
    // Tab and Shift+Tab belong to the shell. Opening a ticket via the
    // palette returns to Board, even from a focused pane.
    await page.keyboard.press("Meta+k");
    await settle(page);
    await page.keyboard.type("PF-12");
    await settle(page);
    await page.keyboard.press("Enter");
    await settle(page);
    check(
      "Opening a ticket from the palette returns to Board",
      (await visible(page, ".ticket-panel")) &&
        (await visible(page, ".content-header")),
      `focus=${where(await focused(page))}`,
      COLUMN,
    );
    await auditTerminalList(page);
  } finally {
    await context.close();
  }
}

/**
 * The terminal list (3.3): one Tab stop after the heading's +, arrow keys
 * between rows, an inline rename on Return, and the row's menu on ⇧F10.
 * Reached from Board, because Tab inside a pane belongs to the shell.
 */
async function auditTerminalList(page) {
  const rowName = () =>
    page.evaluate(() =>
      document.activeElement?.closest(".terminal-row")
        ? document.activeElement.textContent?.replace("›_", "")
        : undefined,
    );
  const boardTab = await tabTo(page, isBoardTab, 30);
  if (!boardTab.found) {
    check(
      "Tab gets back to Board",
      false,
      `focus=${where(boardTab.at)}`,
      COLUMN,
    );
    return;
  }
  await page.keyboard.press("Tab"); // the heading's +
  await page.keyboard.press("Tab");
  const first = await rowName();
  check(
    "Tab after the + reaches the terminal list, on its first row",
    first === "shell-1 zsh",
    `focus=${where(await focused(page))}`,
    COLUMN,
  );
  if (first !== "shell-1 zsh") return;
  await page.keyboard.press("ArrowDown");
  check(
    "↓ moves to the next terminal row",
    (await rowName()) === "shell-2 zsh",
    `focus=${where(await focused(page))}`,
    COLUMN,
  );
  await page.keyboard.press("Tab");
  check(
    "the list is one Tab stop: Tab leaves it",
    (await rowName()) === undefined,
    `focus=${where(await focused(page))}`,
    COLUMN,
  );
  await page.keyboard.press("Shift+Tab");
  // As the rail does: leaving hands the stop back to the open tab's row, and
  // with Board open that is the first.
  check(
    "Shift+Tab comes back to the list's stop, the first row while Board is open",
    (await rowName()) === "shell-1 zsh",
    `focus=${where(await focused(page))}`,
    COLUMN,
  );
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const field = await page.evaluate(
    () => document.activeElement?.getAttribute("aria-label") ?? "",
  );
  check(
    "Return starts an inline rename",
    field === "Terminal name",
    `focus=${where(await focused(page))}`,
    COLUMN,
  );
  if (field !== "Terminal name") return;
  await page.keyboard.press("Meta+a");
  await page.keyboard.type("dev server");
  await page.keyboard.press("Enter");
  check(
    "Return saves the name and focus is back on the row",
    (await rowName()) === "dev server",
    `focus=${where(await focused(page))}`,
    COLUMN,
  );
  await page.keyboard.press("Shift+F10");
  await settle(page);
  const menu = await page.evaluate(() => ({
    label:
      document.activeElement
        ?.closest('[role="menu"]')
        ?.getAttribute("aria-label") ?? "",
    row: document.activeElement?.textContent ?? "",
  }));
  check(
    "⇧F10 opens the row's menu, on Rename",
    menu.label === "dev server actions" && menu.row.startsWith("Rename"),
    `menu=${JSON.stringify(menu)}`,
    COLUMN,
  );
  await page.keyboard.press("Escape");
  await settle(page);
  check(
    "Esc closes the menu and focus is back on the row",
    (await rowName()) === "dev server",
    `focus=${where(await focused(page))}`,
    COLUMN,
  );
}

/* ---------- A12: the keys inside a terminal pane (LC-291a 3.5) ---------- */

const SHELL_KEYS =
  "keyboard-focus-map.md:324-334 — in a pane every key is the shell's but a fixed list; ⌘F finds in the scrollback";

/**
 * A pane keeps the shell's keys from the app: ⌃K, `Esc` and ⌘, reach the
 * shell and open, close or clear nothing; ⌘K, which the app keeps, still opens
 * the palette; and ⌘F finds in the scrollback, with `Esc` closing the search
 * back onto the shell. What reached the shell is what the harness's
 * `terminal_input` recorded (`stubs/core.ts`).
 */
async function auditTerminalKeys(browser) {
  row("A12", "Keys inside a terminal pane belong to the shell");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // No fence: a stopped key bubbles on to the app as if nothing stopped it.
    selfTest: (target) =>
      target.evaluate(() => {
        window.Event.prototype.stopPropagation = () => {};
      }),
  });
  const inShell = () =>
    page.evaluate(() => !!document.activeElement?.closest(".terminal-view"));
  const sent = () =>
    page.evaluate(() =>
      (window.terminalInput ?? []).map((bytes) => bytes.join(",")),
    );
  try {
    if (!(await drawsTheRail(page))) return;
    await page.keyboard.press("Meta+t");
    const opened = await page
      .waitForFunction(
        () => !!document.activeElement?.closest(".terminal-view"),
        undefined,
        { timeout: 5000 },
      )
      .then(
        () => true,
        () => false,
      );
    check(
      "⌘T opens a terminal and its shell has focus",
      opened,
      `focus=${where(await focused(page))}`,
      SHELL_KEYS,
    );
    if (!opened) return;
    await settle(page);

    await page.keyboard.press("Control+k");
    await settle(page);
    check(
      "⌃K goes to the shell, and the palette stays shut",
      !(await visible(page, ".command-palette")) &&
        (await inShell()) &&
        (await sent()).includes("11"),
      `sent=${JSON.stringify(await sent())} focus=${where(await focused(page))}`,
      SHELL_KEYS,
    );

    await page.keyboard.press("Escape");
    await settle(page);
    check(
      "Esc goes to the shell, and the terminal stays open",
      (await inShell()) && (await sent()).includes("27"),
      `sent=${JSON.stringify(await sent())} focus=${where(await focused(page))}`,
      SHELL_KEYS,
    );

    // Each press must send once: a keypress let through after ⇧Return's
    // keydown would submit the line it had just added.
    const before = (await sent()).length;
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.press("Enter");
    await settle(page);
    const returns = (await sent()).slice(before);
    check(
      "⇧Return sends Esc+Return once, and Return sends only itself",
      returns.join(" ") === "27,13 13",
      `sent=${JSON.stringify(returns)}`,
      SHELL_KEYS,
    );

    // The line-editing keys, at a prompt and in the modes a program sets.
    const lineKeys = async (modes) => {
      await page.evaluate((text) => {
        const channel = Object.values(window.terminalChannels ?? {})[0];
        channel?.onmessage({
          event: "output",
          data: {
            bytes: Array.from(text, (c) => c.charCodeAt(0)),
            at: Date.now(),
          },
        });
      }, modes);
      await settle(page);
      const before = (await sent()).length;
      for (const name of ["ArrowLeft", "ArrowRight", "Backspace"])
        await page.keyboard.press(`Meta+${name}`);
      await page.keyboard.press("Shift+Meta+ArrowLeft");
      await page.keyboard.press("Alt+Meta+ArrowLeft");
      await settle(page);
      return (await sent()).slice(before).join(" ");
    };
    const atPrompt = await lineKeys("");
    const fullScreen = await lineKeys("\x1b[?1049h");
    const application = await lineKeys("\x1b[?1h");
    await lineKeys("\x1b[?1l\x1b[?1049l");
    check(
      "⌘←, ⌘→ and ⌘Delete each send once: ⌃A, ⌃E and ⌃U, or Home and End as a program asked; ⇧⌘← and ⌥⌘← send nothing",
      atPrompt === "1 5 21" &&
        fullScreen === "27,91,72 27,91,70 21" &&
        application === "27,79,72 27,79,70 21" &&
        (await inShell()),
      `prompt=${atPrompt} full=${fullScreen} application=${application} focus=${where(await focused(page))}`,
      SHELL_KEYS,
    );

    await page.keyboard.press("Meta+,");
    await settle(page);
    check(
      "⌘, is not the app's here: Settings stays shut",
      !(await visible(page, ".settings-panel")) && (await inShell()),
      `focus=${where(await focused(page))}`,
      SHELL_KEYS,
    );

    await page.keyboard.press("Meta+k");
    await settle(page);
    const palette = await visible(page, ".command-palette");
    await page.keyboard.press("Escape");
    await settle(page);
    check(
      "⌘K is the app's: the palette opens, and Esc puts focus back in the shell",
      palette && (await inShell()),
      `palette=${palette} focus=${where(await focused(page))}`,
      SHELL_KEYS,
    );

    await page.keyboard.press("Meta+f");
    await settle(page);
    const field = await focused(page);
    check(
      "⌘F opens the scrollback search, on its field",
      field.label.startsWith("Find in "),
      `focus=${where(field)}`,
      SHELL_KEYS,
    );
    if (!field.label.startsWith("Find in ")) return;
    const status = () => textOf(page, ".terminal-find-status");
    await page.keyboard.type("ready");
    await settle(page);
    const found = await status();
    await page.keyboard.type("xyz");
    await settle(page);
    const missing = await status();
    check(
      "it finds what the scrollback holds and says when it does not",
      found === "" && missing === "No matches",
      `ready=${JSON.stringify(found)} readyxyz=${JSON.stringify(missing)}`,
      SHELL_KEYS,
    );
    // In the field the same keys edit its text, and the shell has none.
    const beforeField = (await sent()).length;
    const inField = [];
    for (const name of ["ArrowLeft", "ArrowRight", "Backspace"]) {
      await page.keyboard.press(`Meta+${name}`);
      inField.push(
        await page.evaluate(() => {
          const { value, selectionStart } = document.activeElement;
          return `${value}@${selectionStart}`;
        }),
      );
    }
    await settle(page);
    const leaked = (await sent()).slice(beforeField);
    check(
      "⌘←, ⌘→ and ⌘Delete in the search field edit it, and never reach the shell",
      leaked.length === 0 && inField.join(" ") === "readyxyz@0 readyxyz@8 @0",
      `sent=${JSON.stringify(leaked)} field=${JSON.stringify(inField)}`,
      SHELL_KEYS,
    );
    // From a button rather than the field: the bar's Esc is the bar's
    // wherever focus is in it.
    await page.keyboard.press("Tab");
    const button = await focused(page);
    await page.keyboard.press("Escape");
    await settle(page);
    check(
      `Esc on ${where(button)} closes the search and the shell has focus again`,
      !(await visible(page, ".terminal-find")) && (await inShell()),
      `focus=${where(await focused(page))}`,
      SHELL_KEYS,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A13: closing a terminal and quitting with them stopped (LC-291a 3.6) ---------- */

const CLOSE_KEYS =
  "keyboard-focus-map.md:344-348 — ⌘W closes, asking first with focus on Cancel; Board does nothing; ⌥⌘Q asks, listing what will stop";

/**
 * ⌘W and ⌥⌘Q from the keyboard alone: an idle terminal closes at once; one
 * running something asks, with focus on Cancel and held in the dialog, `Esc`
 * cancelling back into the shell and Close closing it onto Board; ⌘W on
 * Board does nothing; ⌥⌘Q and the app menu's item list what is running and
 * ask the same way. What the harness's host was told is read back from
 * `stubs/core.ts`.
 */
async function auditTerminalClose(browser) {
  row("A13", "Closing a terminal and quitting with them stopped");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // A button cannot take focus: the shell still can, so the row gets as
    // far as the dialogs, which must then be seen not to open on Cancel.
    selfTest: (target) =>
      target.evaluate(() => {
        window.HTMLButtonElement.prototype.focus = () => {};
      }),
  });
  const inShell = () =>
    page.evaluate(() => !!document.activeElement?.closest(".terminal-view"));
  const dialogName = () =>
    page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const id = dialog?.getAttribute("aria-labelledby");
      return id ? (document.getElementById(id)?.textContent ?? "") : "";
    });
  const closed = () => page.evaluate(() => window.terminalClosed ?? []);
  const openTerminal = async () => {
    await page.keyboard.press("Meta+t");
    return page
      .waitForFunction(
        () => !!document.activeElement?.closest(".terminal-view"),
        undefined,
        { timeout: 5000 },
      )
      .then(
        () => true,
        () => false,
      );
  };
  const running = (ids) =>
    page.evaluate((list) => {
      window.terminalRunning = list;
    }, ids);
  try {
    if (!(await drawsTheRail(page))) return;
    if (!(await openTerminal())) {
      check("⌘T opens a terminal", false, "", CLOSE_KEYS);
      return;
    }
    await settle(page);

    // t1 runs something: ⌘W asks.
    await running(["t1"]);
    await page.keyboard.press("Meta+w");
    await settle(page);
    const asked = await dialogName();
    const onOpen = await focused(page);
    check(
      "⌘W on a terminal running something asks, with focus on Cancel",
      asked.startsWith("Close “") && onOpen.text === "Cancel",
      `dialog=${JSON.stringify(asked)} focus=${where(onOpen)}`,
      CLOSE_KEYS,
    );
    await page.keyboard.press("Tab");
    const second = await focused(page);
    await page.keyboard.press("Tab");
    const wrapped = await focused(page);
    check(
      "Tab moves to Close and is held in the dialog",
      second.text === "Close" && wrapped.text === "Cancel",
      `tab=${where(second)} then=${where(wrapped)}`,
      CLOSE_KEYS,
    );
    await page.keyboard.press("Escape");
    await settle(page);
    check(
      "Esc cancels: nothing is closed, and the shell has focus again",
      (await dialogName()) === "" &&
        (await closed()).length === 0 &&
        (await inShell()),
      `closed=${JSON.stringify(await closed())} focus=${where(await focused(page))}`,
      CLOSE_KEYS,
    );

    await page.keyboard.press("Meta+w");
    await settle(page);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await settle(page);
    await settle(page);
    const landed = await focused(page);
    const onBoard = await page.evaluate(
      () =>
        document.querySelector(".terminal-row") === null &&
        document
          .querySelector(".project-column .tab-link")
          ?.getAttribute("aria-current") === "page",
    );
    check(
      "Close closes it, Board is the tab, and focus is not lost",
      JSON.stringify(await closed()) === '["t1"]' &&
        onBoard &&
        landed.tag !== "body",
      `closed=${JSON.stringify(await closed())} board=${onBoard} focus=${where(landed)}`,
      CLOSE_KEYS,
    );

    await page.keyboard.press("Meta+w");
    await settle(page);
    check(
      "⌘W on Board does nothing",
      (await dialogName()) === "" && (await closed()).length === 1,
      `dialog=${JSON.stringify(await dialogName())} closed=${JSON.stringify(await closed())}`,
      CLOSE_KEYS,
    );

    // t2 is idle: ⌘W closes it without asking.
    await openTerminal();
    await settle(page);
    await page.keyboard.press("Meta+w");
    await settle(page);
    await settle(page);
    check(
      "⌘W on an idle terminal closes it at once",
      (await dialogName()) === "" &&
        JSON.stringify(await closed()) === '["t1","t2"]',
      `closed=${JSON.stringify(await closed())}`,
      CLOSE_KEYS,
    );

    // t3 runs something: ⌥⌘Q lists it and asks.
    await openTerminal();
    await settle(page);
    await running(["t3"]);
    await page.keyboard.press("Meta+Alt+KeyQ");
    await settle(page);
    const quitAsked = await dialogName();
    const listed = await textOf(page, ".running-list");
    const quitFocus = await focused(page);
    check(
      "⌥⌘Q lists what is running and asks, with focus on Cancel",
      quitAsked === "Quit and stop all terminals?" &&
        listed.includes("shell-3") &&
        quitFocus.text === "Cancel",
      `dialog=${JSON.stringify(quitAsked)} list=${JSON.stringify(listed)} focus=${where(quitFocus)}`,
      CLOSE_KEYS,
    );
    await page.keyboard.press("Escape");
    await settle(page);
    check(
      "Esc cancels the quit, back into the shell",
      (await dialogName()) === "" &&
        (await page.evaluate(() => window.quitAndStop ?? 0)) === 0 &&
        (await inShell()),
      `focus=${where(await focused(page))}`,
      CLOSE_KEYS,
    );

    // The app menu's item asks the same way.
    await page.evaluate(() =>
      window.menuEvents?.["longclaw://quit-and-stop"]?.({ payload: null }),
    );
    await settle(page);
    const fromMenu = await dialogName();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await settle(page);
    check(
      "the menu's Quit and Stop All Terminals asks too, and Quit and Stop quits",
      fromMenu === "Quit and stop all terminals?" &&
        (await page.evaluate(() => window.quitAndStop ?? 0)) === 1,
      `dialog=${JSON.stringify(fromMenu)} quit=${await page.evaluate(() => window.quitAndStop ?? 0)}`,
      CLOSE_KEYS,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A14: starting a terminal from a ticket (LC-291a 3.7) ---------- */

const FROM_TICKET =
  "keyboard-focus-map.md:366-369 — the ticket's Terminal button opens one menu, the card's menu and ⌘K follow it, and choosing a terminal focuses its pane with the ticket docked";

/**
 * The ticket's **Terminal** menu from the keyboard alone: the panel's button
 * is a Tab stop, `Return` opens the menu on _New Terminal_, and choosing it
 * opens a shell named for the ticket with focus in its pane and the ticket
 * docked beside it. Back on Board, `⇧F10` on the card leads its menu with
 * the same rows, the new terminal among them, and choosing it goes back to it.
 */
async function auditTicketTerminals(browser) {
  row("A14", "Starting a terminal from a ticket");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // The button leaves the Tab order: nothing after it can be reached.
    selfTest: (target) =>
      target.evaluate(() => {
        new window.MutationObserver(() => {
          for (const button of document.querySelectorAll(
            '[aria-label^="Terminal for"]',
          ))
            button.tabIndex = -1;
        }).observe(document.body, { childList: true, subtree: true });
      }),
  });
  const inShell = () =>
    page.evaluate(() => !!document.activeElement?.closest(".terminal-view"));
  /** A new pane mounts once its font has loaded, and focuses then. */
  const shellTakesFocus = () =>
    page
      .waitForFunction(
        () => !!document.activeElement?.closest(".terminal-view"),
        undefined,
        { timeout: 5000 },
      )
      .then(
        () => true,
        () => false,
      );
  const currentTab = () =>
    page.evaluate(
      () =>
        document
          .querySelector('.project-column [aria-current="page"] .tab-name')
          ?.textContent?.trim() ?? "",
    );
  try {
    if (!(await drawsTheRail(page))) return;
    const entry = await focusFirstCard(page);
    const key = entry.at.ticketKey;
    await page.keyboard.press("Enter");
    await settle(page);
    const title = await page.evaluate(
      () => document.querySelector(".ticket-panel .panel-title")?.value ?? "",
    );
    const button = await tabTo(page, (at) =>
      at.label.startsWith("Terminal for"),
    );
    check(
      "the panel's Terminal button is a Tab stop",
      button.found && button.at.label === `Terminal for ${key}`,
      `${button.presses} Tab presses → ${where(button.at)}`,
      FROM_TICKET,
    );
    await page.keyboard.press("Enter");
    await settle(page);
    const first = await focused(page);
    check(
      "Return opens its menu on New Terminal",
      first.role === "menuitem" && first.text === "New Terminal",
      `focus=${where(first)} role=${first.role}`,
      FROM_TICKET,
    );
    await page.keyboard.press("Enter");
    const focusedShell = await shellTakesFocus();
    await settle(page);
    const named = await currentTab();
    const docked = await visible(page, ".ticket-panel.docked");
    check(
      "New Terminal opens a shell named for the ticket, focused, with the ticket docked",
      focusedShell &&
        (await inShell()) &&
        named === `${key} · ${title}` &&
        docked,
      `tab=${JSON.stringify(named)} docked=${docked} focus=${where(await focused(page))}`,
      FROM_TICKET,
    );

    // Back to Board: the card's own menu leads with the same rows. The tab
    // switch hands focus to Board's surface, where the arrows find the card.
    await page.keyboard.press("Control+Shift+Tab");
    await settle(page);
    const back = await focused(page);
    const onCard =
      back.ticketKey === key
        ? { at: back }
        : await tabTo(page, (at) => at.ticketKey === key);
    await page.keyboard.press("Shift+F10");
    await settle(page);
    const lead = await focused(page);
    await page.keyboard.press("ArrowDown");
    const open = await focused(page);
    check(
      "⇧F10 on the card leads its menu with New Terminal and the ticket's terminal",
      onCard.at.ticketKey === key &&
        lead.text === "New Terminal" &&
        open.label === `${key} · ${title}, Idle`,
      `card=${onCard.at.ticketKey} first=${where(lead)} next=${where(open)}`,
      FROM_TICKET,
    );
    await page.keyboard.press("Enter");
    await settle(page);
    await settle(page);
    check(
      "choosing it goes back to the terminal, focused",
      (await inShell()) && (await currentTab()) === `${key} · ${title}`,
      `tab=${JSON.stringify(await currentTab())} focus=${where(await focused(page))}`,
      FROM_TICKET,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A15: an ended shell and restarting it (LC-291a 3.8) ---------- */

const ENDED_SHELL =
  "keyboard-focus-map.md:355-358 — an ended shell's row menu has Restart Shell, and Return in its pane starts a new shell";

/**
 * An ended shell from the keyboard alone: its header and its row say it ended
 * and with what code, in words a screen reader gets; `Return` in its pane
 * starts a new shell in its place, focused; and the row's menu, reached by
 * Tab and opened with `⇧F10`, offers _Restart Shell_, which does the same and
 * leaves focus on the row in its place. The harness's host ends a shell with
 * `endTerminal` (`stubs/core.ts`).
 */
async function auditEndedShell(browser) {
  row("A15", "An ended shell: its words, Return, and Restart Shell");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // Return in a pane reaches nobody: the shell ends and stays ended.
    selfTest: (target) =>
      target.evaluate(() => {
        window.addEventListener(
          "keydown",
          (event) => {
            if (
              event.key === "Enter" &&
              event.target?.closest?.(".terminal-view")
            )
              event.stopImmediatePropagation();
          },
          true,
        );
      }),
  });
  const inShell = () =>
    page.evaluate(() => !!document.activeElement?.closest(".terminal-view"));
  const ids = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".terminal-row")].map(
        (one) => one.dataset.terminalId,
      ),
    );
  const closed = () => page.evaluate(() => window.terminalClosed ?? []);
  const rowLabel = () =>
    page.evaluate(
      () =>
        document
          .querySelector(".terminal-row .tab-link")
          ?.getAttribute("aria-label") ?? "",
    );
  const waitFor = (predicate, arg) =>
    page.waitForFunction(predicate, arg, { timeout: 5000 }).then(
      () => true,
      () => false,
    );
  const LONG_3 =
    "The shell exited with code 3. Press Return to start a new one.";
  const LONG_NONE = "The shell exited. Press Return to start a new one.";
  try {
    if (!(await drawsTheRail(page))) return;
    await page.keyboard.press("Meta+t");
    if (
      !(await waitFor(
        () => !!document.activeElement?.closest(".terminal-view"),
      ))
    ) {
      check("⌘T opens a terminal", false, "", ENDED_SHELL);
      return;
    }
    await settle(page);

    await page.evaluate(() => window.endTerminal?.("t1", 3));
    // The row and the header follow the host's list, asked each second.
    const said = await waitFor(
      (long) =>
        document.querySelector(".terminal-header .term-state")?.textContent ===
        long,
      LONG_3,
    );
    const label = await rowLabel();
    const edge = await textOf(page, ".terminal-row .tab-exit");
    check(
      "an ended shell's header says what Return does, and its row says the code",
      said && label === `shell-1 zsh, ${LONG_3}` && edge === "exited 3",
      `header=${JSON.stringify(await textOf(page, ".terminal-header .term-state"))} row=${JSON.stringify(label)} edge=${JSON.stringify(edge)}`,
      ENDED_SHELL,
    );

    const stillInShell = await inShell();
    const typed = () => page.evaluate(() => window.terminalInput?.length ?? 0);
    const before = await typed();
    for (const name of ["ArrowLeft", "ArrowRight", "Backspace"])
      await page.keyboard.press(`Meta+${name}`);
    await settle(page);
    const after = await typed();
    check(
      "an ended pane sends nothing for ⌘←, ⌘→ and ⌘Delete",
      stillInShell && after === before,
      `sent=${after - before}`,
      ENDED_SHELL,
    );
    await page.keyboard.press("Enter");
    const restarted = await waitFor(
      () =>
        (window.terminalClosed ?? []).includes("t1") &&
        document.querySelector(".terminal-row")?.dataset.terminalId === "t2",
    );
    await waitFor(() => !!document.activeElement?.closest(".terminal-view"));
    check(
      "Return in the ended pane starts a new shell in its place, focused",
      stillInShell && restarted && (await inShell()),
      `inShellBefore=${stillInShell} rows=${JSON.stringify(await ids())} closed=${JSON.stringify(await closed())} focus=${where(await focused(page))}`,
      ENDED_SHELL,
    );

    await page.evaluate(() => window.endTerminal?.("t2", null));
    const plain = await waitFor(
      (long) =>
        document
          .querySelector(".terminal-row .tab-link")
          ?.getAttribute("aria-label")
          ?.endsWith(long) ?? false,
      LONG_NONE,
    );
    check(
      "a shell with no code to give says plain exited",
      plain && (await textOf(page, ".terminal-row .tab-exit")) === "exited",
      `row=${JSON.stringify(await rowLabel())}`,
      ENDED_SHELL,
    );

    // To Board with ⌃Tab, then back by Tab to the list's one stop.
    await page.keyboard.press("Control+Tab");
    await settle(page);
    const toRow = await tabTo(
      page,
      (at) => at.className.includes("tab-link") && at.label.endsWith(LONG_NONE),
      20,
      "Shift+Tab",
    );
    await page.keyboard.press("Shift+F10");
    await settle(page);
    const toRestart = await tabTo(
      page,
      (at) => at.text === "Restart Shell",
      6,
      "ArrowDown",
    );
    await page.keyboard.press("Enter");
    const again = await waitFor(
      () =>
        (window.terminalClosed ?? []).includes("t2") &&
        document.querySelector(".terminal-row")?.dataset.terminalId === "t3",
    );
    await settle(page);
    const onRow = await page.evaluate(
      () =>
        document.activeElement?.closest(".terminal-row")?.dataset.terminalId ??
        "",
    );
    check(
      "the row's menu offers Restart Shell, which restarts it and leaves focus on the row in its place",
      toRow.found && toRestart.found && again && onRow === "t3",
      `row=${toRow.found} (${toRow.presses} presses) restart=${toRestart.found} rows=${JSON.stringify(await ids())} focus=${where(await focused(page))}`,
      ENDED_SHELL,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A16: an unreachable project's terminals (LC-291a 3.9) ---------- */

const GONE =
  "keyboard-focus-map.md:370-371 — a dead shell in an unreachable project has one control in its banner, Close Terminal (Close Pane in a split)";

/**
 * A project whose folder goes, from the keyboard alone. Its live shells stay
 * listed and open, and ⌘T opens none; a shell that ends meanwhile is dead,
 * so its header drops what Return does, Return starts nothing, and `⇧Tab`
 * from its pane reaches the banner's _Close Terminal_, which closes it. Then
 * the unreachable screen's _Remove from app_ names the live shell it will
 * close, and confirming closes it. The folder goes the way the engine says
 * so, with a `projectUnavailable` event (`bridge.emit`).
 */
async function auditUnreachableTerminals(browser) {
  row(
    "A16",
    "An unreachable project: live shells stay, none open, a dead one closes from its banner",
  );
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // The banner's button never acts on a key: the dead shell stays.
    selfTest: (target) =>
      target.evaluate(() => {
        window.addEventListener(
          "keydown",
          (event) => {
            if (event.target?.closest?.(".term-banner")) {
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          },
          true,
        );
      }),
  });
  const ids = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".terminal-row")].map(
        (one) => one.dataset.terminalId,
      ),
    );
  const closed = () => page.evaluate(() => window.terminalClosed ?? []);
  const inShell = () =>
    page.evaluate(() => !!document.activeElement?.closest(".terminal-view"));
  const waitFor = (predicate, arg) =>
    page.waitForFunction(predicate, arg, { timeout: 5000 }).then(
      () => true,
      () => false,
    );
  const DEAD_3 = "The shell exited with code 3.";
  try {
    if (!(await drawsTheRail(page))) return;
    for (const made of [1, 2]) {
      await page.keyboard.press("Meta+t");
      if (
        !(await waitFor(
          (count) =>
            document.querySelectorAll(".terminal-row").length === count,
          made,
        ))
      ) {
        check("⌘T opens two terminals", false, "", GONE);
        return;
      }
    }
    await waitFor(() => !!document.activeElement?.closest(".terminal-view"));
    await settle(page);

    await page.evaluate(() => {
      const projectId =
        document.querySelector(".rail-item.active")?.dataset.projectId;
      (window.goneProjects ??= []).push(projectId);
      window.__longclawPerf.emit({
        contractVersion: 1,
        sequence: 1,
        projectId,
        emittedAt: new Date().toISOString(),
        event: { type: "projectUnavailable", data: { rootPath: "/gone" } },
      });
    });
    const refused = await waitFor(
      () =>
        document
          .querySelector(".terminals-heading .column-add")
          ?.getAttribute("aria-label") ===
        "Locate the project's folder to open a terminal",
    );
    await page.keyboard.press("Meta+t");
    await page.waitForTimeout(600);
    const kept = await ids();
    const shown = await page.evaluate(
      () =>
        !!document.querySelector(
          ".terminal-stage:not([hidden]) .terminal-view",
        ),
    );
    check(
      "its live shells stay listed and open, and ⌘T opens none",
      refused &&
        JSON.stringify(kept) === JSON.stringify(["t1", "t2"]) &&
        shown &&
        (await closed()).length === 0,
      `refused=${refused} rows=${JSON.stringify(kept)} paneShown=${shown} closed=${JSON.stringify(await closed())}`,
      GONE,
    );

    await page.evaluate(() => window.endTerminal?.("t2", 3));
    const said = await waitFor(
      (dead) =>
        document.querySelector(".terminal-header .term-state")?.textContent ===
        dead,
      DEAD_3,
    );
    const banner = await textOf(page, ".term-banner .term-banner-text");
    const before = await inShell();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(600);
    check(
      "a shell that ends meanwhile is dead: its header drops Return, and Return starts nothing",
      said &&
        banner ===
          "This shell has ended, and its project's folder can't be found." &&
        before &&
        JSON.stringify(await ids()) === JSON.stringify(["t1", "t2"]) &&
        (await closed()).length === 0,
      `header=${JSON.stringify(await textOf(page, ".terminal-header .term-state"))} banner=${JSON.stringify(banner)} inShell=${before} rows=${JSON.stringify(await ids())}`,
      GONE,
    );

    await page.keyboard.press("Shift+Tab");
    const at = await focused(page);
    const onClose = await page.evaluate(
      () =>
        document.activeElement?.closest(".term-banner") !== null &&
        document.activeElement?.textContent === "Close Terminal",
    );
    await page.keyboard.press("Enter");
    const gone = await waitFor(
      () =>
        (window.terminalClosed ?? []).includes("t2") &&
        document.querySelectorAll(".terminal-row").length === 1,
    );
    check(
      "⇧Tab from the dead pane reaches the banner's Close Terminal, which closes it",
      onClose && gone,
      `focus=${where(at)} rows=${JSON.stringify(await ids())} closed=${JSON.stringify(await closed())}`,
      GONE,
    );

    // To Board, whose unreachable screen offers Remove from app: t1 is the
    // last tab, so ⌃Tab wraps round to it.
    await page.keyboard.press("Control+Tab");
    await settle(page);
    const onBoard = await page.evaluate(
      () => !document.querySelector(".board-tab")?.hidden,
    );
    const afterSwitch = where(await focused(page));
    const toRemove = await tabTo(
      page,
      (here) => here.text === "Remove from app",
    );
    await page.keyboard.press("Enter");
    const listed = await waitFor(() =>
      [...document.querySelectorAll('[role="dialog"] .running-list li')].some(
        (one) => one.textContent === "shell-1 zsh",
      ),
    );
    const lead = await page.evaluate(
      () =>
        document
          .querySelector('[role="dialog"]')
          ?.textContent?.includes(
            "The following active terminals will get closed:",
          ) ?? false,
    );
    // Focus opens on Cancel; the confirm is the next stop.
    await page.keyboard.press("Tab");
    const toConfirm = await page.evaluate(
      () =>
        document.activeElement?.closest('[role="dialog"]') !== null &&
        document.activeElement?.textContent === "Remove from app",
    );
    await page.keyboard.press("Enter");
    const stopped = await waitFor(() =>
      (window.terminalClosed ?? []).includes("t1"),
    );
    check(
      "Remove from app names the live shell it will close, and confirming closes it",
      toRemove.found && listed && lead && toConfirm && stopped,
      `board=${onBoard} focus=${afterSwitch} remove=${toRemove.found} (at ${where(toRemove.at)}) listed=${listed} lead=${lead} confirm=${toConfirm} closed=${JSON.stringify(await closed())}`,
      GONE,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A17: a shell that went with a crashed host (LC-291a 4.2) ---------- */

const STOPPED_SHELL =
  "keyboard-focus-map.md:380-383 — a stopped shell's banner has Restart Shell and Show Log, which ⇧Tab from the pane reaches";

/**
 * The terminal host crashes while the app is open, from the keyboard alone.
 * Every pane's stream closes with no exit and the host that comes back
 * holds none of them (`crashHost`, `stubs/core.ts`): the pane says its
 * shell stopped and keeps its screen, and `⇧Tab` from it reaches the
 * banner's _Show Log_, then _Restart Shell_, which puts a new shell in the
 * row's place with focus in its pane.
 */
async function auditStoppedShell(browser) {
  row(
    "A17",
    "A host crash: the stopped shell's banner is reached from its pane",
  );
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // The banner's buttons never act on a key: nothing is restarted.
    selfTest: (target) =>
      target.evaluate(() => {
        window.addEventListener(
          "keydown",
          (event) => {
            if (event.target?.closest?.(".term-banner")) {
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          },
          true,
        );
      }),
  });
  const ids = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".terminal-row")].map(
        (one) => one.dataset.terminalId,
      ),
    );
  const waitFor = (predicate, arg) =>
    page.waitForFunction(predicate, arg, { timeout: 5000 }).then(
      () => true,
      () => false,
    );
  const STOPPED = "This terminal's shell stopped unexpectedly.";
  try {
    if (!(await drawsTheRail(page))) return;
    await page.keyboard.press("Meta+t");
    const opened = await waitFor(
      () =>
        document.querySelectorAll(".terminal-row").length === 1 &&
        !!document.activeElement?.closest(".terminal-view"),
    );
    if (!opened) {
      check(
        "⌘T opens a terminal with focus in its pane",
        false,
        "",
        STOPPED_SHELL,
      );
      return;
    }
    await settle(page);

    await page.evaluate(() => window.crashHost?.());
    const said = await waitFor(
      (text) =>
        document.querySelector(".term-banner .term-banner-text")
          ?.textContent === text,
      STOPPED,
    );
    const header = await textOf(page, ".terminal-header .term-state");
    const rowSays = await textOf(page, ".terminal-row .tab-exit");
    const kept = await page.evaluate(
      () =>
        !!document.querySelector(
          ".terminal-stage:not([hidden]) .terminal-view",
        ),
    );
    check(
      "the pane says its shell stopped, keeps its screen, and the row and header say so",
      said &&
        header === "The shell stopped unexpectedly" &&
        rowSays === "stopped" &&
        kept,
      `banner=${said} header=${JSON.stringify(header)} row=${JSON.stringify(rowSays)} paneKept=${kept}`,
      STOPPED_SHELL,
    );

    // Away to another project and back: the pane mounts again for a shell
    // the host does not hold, attaches nothing, and refuses nothing.
    await page.keyboard.press("Meta+2");
    await settle(page);
    await page.keyboard.press("Meta+1");
    const back = await waitFor(
      (text) =>
        document.querySelector(".term-banner .term-banner-text")
          ?.textContent === text &&
        !!document.activeElement?.closest(".terminal-view"),
      STOPPED,
    );
    await settle(page);
    const refusal = await page.evaluate(
      () => document.querySelector('[role="alert"]')?.textContent ?? null,
    );
    check(
      "leaving the project and coming back keeps the banner, with the pane focused and no refusal",
      back && refusal === null,
      `banner=${back} alert=${JSON.stringify(refusal)} focus=${where(await focused(page))}`,
      STOPPED_SHELL,
    );

    // Focus is in the pane, as the project's open tab mounts it.
    const inPane = await page.evaluate(
      () => !!document.activeElement?.closest(".terminal-view"),
    );
    await page.keyboard.press("Shift+Tab");
    const onLog = await page.evaluate(
      () =>
        document.activeElement?.closest(".term-banner") !== null &&
        document.activeElement?.textContent === "Show Log",
    );
    const atLog = where(await focused(page));
    await page.keyboard.press("Enter");
    const shown = await waitFor(() => (window.logShown ?? 0) === 1);
    check(
      "⇧Tab from the pane reaches Show Log, which opens the log",
      inPane && onLog && shown,
      `inPane=${inPane} focus=${atLog} logShown=${await page.evaluate(() => window.logShown ?? 0)}`,
      STOPPED_SHELL,
    );

    await page.keyboard.press("Shift+Tab");
    const onRestart = await page.evaluate(
      () =>
        document.activeElement?.closest(".term-banner") !== null &&
        document.activeElement?.textContent === "Restart Shell",
    );
    const atRestart = where(await focused(page));
    await page.keyboard.press("Enter");
    const restarted = await waitFor(
      () =>
        document.querySelector(".terminal-row")?.dataset.terminalId === "t2" &&
        !document.querySelector(".term-banner") &&
        !!document.activeElement?.closest(".terminal-view"),
    );
    check(
      "Restart Shell puts a new shell in the row's place, with focus in its pane",
      onRestart && restarted,
      `focus=${atRestart} rows=${JSON.stringify(await ids())} now=${where(await focused(page))}`,
      STOPPED_SHELL,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A21: an update whose handover failed (LC-291a 7.1) ---------- */

const FAILED_HANDOVER =
  "LC-291a copy deck life.handover, life.handover.action; ConfirmDialog: focus opens on Cancel and Esc cancels";

/**
 * An update could not hand the terminals over (`?handover=failed`,
 * `stubs/core.ts`), from the keyboard alone. ⌘T is refused, and the notice
 * under the project column says so; Tab reaches its _Restart Terminals_ after
 * the column's own controls; Enter asks first, with focus on Cancel, and Esc
 * cancels; the confirm restarts the host, the notice goes, focus lands on
 * the column's Terminals section rather than the body, and ⌘T opens a
 * terminal again.
 */
async function auditFailedHandover(browser) {
  row("A21", "A failed handover: Restart Terminals is reached and asks first");
  const { context, page } = await board(browser, {
    query: { handover: "failed" },
    // The notice's button never acts on a key: nothing is restarted.
    selfTest: (target) =>
      target.evaluate(() => {
        window.addEventListener(
          "keydown",
          (event) => {
            if (event.target?.closest?.(".handover-notice")) {
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          },
          true,
        );
      }),
  });
  const waitFor = (predicate, arg) =>
    page.waitForFunction(predicate, arg, { timeout: 5000 }).then(
      () => true,
      () => false,
    );
  const NOTICE = "Your terminals are still running on the previous version.";
  try {
    if (!(await drawsTheRail(page))) return;
    await page.keyboard.press("Meta+t");
    const said = await waitFor(
      (text) =>
        document.querySelector(".handover-notice-text")?.textContent === text,
      NOTICE,
    );
    const alert = await page.evaluate(
      () => document.querySelector('[role="alert"]')?.textContent ?? null,
    );
    check(
      "⌘T is refused and the notice under the column says why, not the error line",
      said && alert === null,
      `notice=${said} alert=${JSON.stringify(alert)}`,
      FAILED_HANDOVER,
    );

    const isRestart = (at) =>
      at.tag === "button" && at.text === "Restart Terminals";
    const reached = await tabTo(page, (at) => isRestart(at), 60);
    const afterColumn = await page.evaluate(() => {
      const button = document.activeElement;
      const column = document.querySelector(".project-column");
      return (
        !!column &&
        !!button?.closest(".handover-notice") &&
        // 4 is DOCUMENT_POSITION_FOLLOWING: the button comes after the column.
        (column.compareDocumentPosition(button) & 4) !== 0
      );
    });
    check(
      "Tab reaches Restart Terminals, after the project column",
      reached.found && afterColumn,
      `presses=${reached.presses} focus=${where(reached.at)}`,
      FAILED_HANDOVER,
    );
    if (!reached.found) return;

    await page.keyboard.press("Enter");
    const asked = await waitFor(
      () =>
        document.querySelector('[role="alertdialog"], [role="dialog"]') !==
          null && document.activeElement?.textContent === "Cancel",
    );
    await page.keyboard.press("Escape");
    const cancelled = await waitFor(
      () =>
        document.querySelector('[role="alertdialog"], [role="dialog"]') ===
          null && !!document.querySelector(".handover-notice"),
    );
    check(
      "Enter asks first, with focus on Cancel, and Esc cancels with nothing restarted",
      asked &&
        cancelled &&
        (await page.evaluate(() => window.restartHost ?? 0)) === 0,
      `asked=${asked} cancelled=${cancelled} focus=${where(await focused(page))}`,
      FAILED_HANDOVER,
    );

    const again = await tabTo(page, (at) => isRestart(at), 60);
    await page.keyboard.press("Enter");
    await waitFor(() => document.activeElement?.textContent === "Cancel");
    const toConfirm = await tabTo(
      page,
      (at) => at.tag === "button" && at.text === "Restart Terminals",
      4,
    );
    await page.keyboard.press("Enter");
    const restarted = await waitFor(
      () =>
        (window.restartHost ?? 0) === 1 &&
        !document.querySelector(".handover-notice") &&
        document.querySelector('[role="alertdialog"], [role="dialog"]') ===
          null,
    );
    check(
      "the warning's Restart Terminals restarts the host, and the notice goes",
      again.found && toConfirm.found && restarted,
      `reached=${again.found} confirm=${toConfirm.found} restarted=${restarted}`,
      FAILED_HANDOVER,
    );

    // The notice that opened the warning is gone, so focus cannot go back
    // to it: it lands in the column's Terminals section (12.3), on the
    // heading's + here, as this board has no terminals to start again.
    const landed = await waitFor(() => {
      const at = document.activeElement;
      return (
        !!at?.closest(".project-column") &&
        (at.matches(".column-add") ||
          at.matches('.terminal-list button[tabindex="0"]'))
      );
    });
    check(
      "after the confirm, focus lands on the column's terminal list, or its + while there are none",
      restarted && landed,
      `focus=${where(await focused(page))}`,
      `${FAILED_HANDOVER}; keyboard-focus-map.md § Terminals, a failed handover's notice`,
    );

    await page.keyboard.press("Meta+t");
    const opened = await waitFor(
      () =>
        document.querySelectorAll(".terminal-row").length === 1 &&
        !!document.activeElement?.closest(".terminal-view"),
    );
    check(
      "⌘T opens a terminal on this version's host afterwards",
      opened,
      `rows=${await page.evaluate(() => document.querySelectorAll(".terminal-row").length)} focus=${where(await focused(page))}`,
      FAILED_HANDOVER,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A18: splits (LC-291a 5.1) ---------- */

const SPLIT_KEYS =
  "keyboard-focus-map.md:341-344 — ⌘D and ⇧⌘D split the focused pane and the new one takes focus; ⌥⌘ + arrows move between panes; ⌘W closes the focused pane";

/**
 * Splits from the keyboard alone (LC-291a 5.1): ⌘D puts a new pane beside
 * the shell with focus in it, ⌥⌘← goes back and holds at the edge, ⇧⌘D
 * stacks the focused pane, and ⌘W closes the focused pane, not the
 * terminal, with focus in a pane left. The self-test swallows ⌘D, ⇧⌘D and
 * ⌥⌘ + arrows before the app sees them, so every check after the first
 * terminal must go red.
 */
async function auditSplits(browser) {
  row("A18", "Splitting a terminal from the keyboard");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    selfTest: (target) =>
      target.evaluate(() => {
        window.addEventListener(
          "keydown",
          (event) => {
            if (
              event.metaKey &&
              (event.key.toLowerCase() === "d" ||
                (event.altKey && event.key.startsWith("Arrow")))
            )
              event.stopImmediatePropagation();
          },
          true,
        );
      }),
  });
  const waitFor = (predicate, arg) =>
    page.waitForFunction(predicate, arg, { timeout: 5000 }).then(
      () => true,
      () => false,
    );
  /** The open terminal's panes, by host id, and the one focus is in. */
  const panes = () =>
    page.evaluate(() => {
      const cells = [
        ...document.querySelectorAll(
          ".terminal-stage:not([hidden]) .terminal-cell",
        ),
      ];
      const at = document.activeElement;
      return {
        ids: cells.map((cell) => cell.dataset.pane),
        focus: at?.closest(".terminal-view")
          ? (at.closest(".terminal-cell")?.dataset.pane ?? null)
          : null,
        label:
          at?.closest(".terminal-pane")?.getAttribute("aria-label") ?? null,
        rows: document.querySelectorAll(".terminal-row").length,
      };
    });
  const closed = () => page.evaluate(() => window.terminalClosed ?? []);
  try {
    if (!(await drawsTheRail(page))) return;
    await page.keyboard.press("Meta+t");
    const opened = await waitFor(
      () => !!document.activeElement?.closest(".terminal-view"),
    );
    if (!opened) {
      check("⌘T opens a terminal", false, "", SPLIT_KEYS);
      return;
    }
    await settle(page);

    await page.keyboard.press("Meta+d");
    await waitFor(() => {
      const cells = document.querySelectorAll(
        ".terminal-stage:not([hidden]) .terminal-cell",
      );
      return (
        cells.length === 2 &&
        document.activeElement?.closest(".terminal-cell") === cells[1] &&
        !!document.activeElement?.closest(".terminal-view")
      );
    });
    const split = await panes();
    check(
      "⌘D splits the terminal into two panes in one row, and the new pane's shell has focus",
      split.ids.length === 2 &&
        split.rows === 1 &&
        split.focus === split.ids[1] &&
        /, pane 2 of 2$/.test(split.label ?? ""),
      JSON.stringify(split),
      SPLIT_KEYS,
    );

    await page.keyboard.press("Meta+Alt+ArrowLeft");
    await waitFor(
      (first) =>
        document.activeElement?.closest(".terminal-cell")?.dataset.pane ===
        first,
      split.ids[0],
    );
    const left = await panes();
    await page.keyboard.press("Meta+Alt+ArrowLeft");
    await settle(page);
    const edge = await panes();
    check(
      "⌥⌘← moves to the pane on the left, and holds at the edge",
      split.ids.length === 2 &&
        left.focus === split.ids[0] &&
        edge.focus === split.ids[0],
      `left=${left.focus} edge=${edge.focus}`,
      SPLIT_KEYS,
    );

    await page.keyboard.press("Meta+Shift+KeyD");
    await waitFor(
      () =>
        document.querySelectorAll(
          ".terminal-stage:not([hidden]) .terminal-cell",
        ).length === 3,
    );
    await settle(page);
    const stacked = await panes();
    const fresh = stacked.ids.find((id) => !split.ids.includes(id));
    check(
      "⇧⌘D stacks the focused pane, and the new pane's shell has focus",
      stacked.ids.length === 3 &&
        fresh !== undefined &&
        stacked.focus === fresh,
      JSON.stringify(stacked),
      SPLIT_KEYS,
    );

    await page.keyboard.press("Meta+w");
    await waitFor(
      () =>
        document.querySelectorAll(
          ".terminal-stage:not([hidden]) .terminal-cell",
        ).length === 2 && !!document.activeElement?.closest(".terminal-view"),
    );
    const after = await panes();
    check(
      "⌘W closes the focused pane, not the terminal, and focus is in a pane left",
      fresh !== undefined &&
        JSON.stringify(await closed()) === JSON.stringify([fresh]) &&
        after.ids.length === 2 &&
        after.rows === 1 &&
        after.focus !== null &&
        after.ids.includes(after.focus),
      `closed=${JSON.stringify(await closed())} now=${JSON.stringify(after)}`,
      SPLIT_KEYS,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A20: resuming an agent after a host crash (LC-291a 6.3) ---------- */

const RESUME_AGENT =
  "keyboard-focus-map.md:384-386 — a stopped shell whose agent the host can resume has Resume {agent} first in its banner, which ⇧Tab from the pane reaches after Show Log and Restart Shell";

/**
 * The host crashes under an agent it holds a live record for, from the
 * keyboard alone: the stopped shell's banner offers _Resume Claude Code_
 * before _Restart Shell_ and _Show Log_, `⇧Tab` from the pane reaches it
 * third, and `Return` on it puts a new shell in the row's place with the
 * agent resumed (`terminalResumed`, `stubs/core.ts`) and focus in its pane.
 * The self-test swallows keys in the banner, so the resume never happens.
 */
async function auditResume(browser) {
  row("A20", "A host crash under an agent: Resume is reached from its pane");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    selfTest: (target) =>
      target.evaluate(() => {
        window.addEventListener(
          "keydown",
          (event) => {
            if (event.target?.closest?.(".term-banner")) {
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          },
          true,
        );
      }),
  });
  const waitFor = (predicate, arg) =>
    page.waitForFunction(predicate, arg, { timeout: 5000 }).then(
      () => true,
      () => false,
    );
  try {
    if (!(await drawsTheRail(page))) return;
    await page.keyboard.press("Meta+t");
    const opened = await waitFor(
      () =>
        document.querySelectorAll(".terminal-row").length === 1 &&
        !!document.activeElement?.closest(".terminal-view"),
    );
    if (!opened) {
      check(
        "⌘T opens a terminal with focus in its pane",
        false,
        "",
        RESUME_AGENT,
      );
      return;
    }
    await settle(page);
    // Claude Code's hook has reported on it; then the host crashes.
    await page.evaluate(() => {
      window.terminalAgent = { t1: { agent: "claude", status: "working" } };
    });
    await settle(page);
    await page.evaluate(() => window.crashHost?.());
    const offered = await waitFor(() =>
      [...document.querySelectorAll(".term-banner button")].some(
        (button) => button.textContent === "Resume Claude Code",
      ),
    );
    const order = await page.evaluate(() =>
      [...document.querySelectorAll(".term-banner button")].map(
        (button) => button.textContent,
      ),
    );
    check(
      "the stopped shell's banner offers Resume Claude Code first, and resumes nothing by itself",
      offered &&
        JSON.stringify(order) ===
          JSON.stringify(["Resume Claude Code", "Restart Shell", "Show Log"]) &&
        (await page.evaluate(() => (window.terminalResumed ?? []).length)) ===
          0,
      `buttons=${JSON.stringify(order)}`,
      RESUME_AGENT,
    );

    const inPane = await page.evaluate(
      () => !!document.activeElement?.closest(".terminal-view"),
    );
    for (let step = 0; step < 3; step += 1)
      await page.keyboard.press("Shift+Tab");
    const onResume = await page.evaluate(
      () =>
        document.activeElement?.closest(".term-banner") !== null &&
        document.activeElement?.textContent === "Resume Claude Code",
    );
    const atResume = where(await focused(page));
    await page.keyboard.press("Enter");
    const resumed = await waitFor(
      () =>
        (window.terminalResumed ?? []).includes("t1") &&
        document.querySelector(".terminal-row")?.dataset.terminalId === "t2" &&
        !document.querySelector(".term-banner") &&
        !!document.activeElement?.closest(".terminal-view"),
    );
    check(
      "⇧Tab from the pane reaches Resume Claude Code, which resumes it in the row's place with focus in its pane",
      inPane && onResume && resumed,
      `inPane=${inPane} focus=${atResume} resumed=${JSON.stringify(await page.evaluate(() => window.terminalResumed ?? []))} now=${where(await focused(page))}`,
      RESUME_AGENT,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A19: an agent's status and its hook's switch (LC-291a 6.2) ---------- */

const AGENT_STATUS =
  "LC-291a § Terminals, statuses after the name — a mark is never the only signal: its words are the row's name and the header's hidden text, and the rail's tile counts it";
const AGENT_SWITCH =
  "LC-291a § Agent integration — Settings → Agents is where to turn a hook off, one switch per agent";

/**
 * An agent's status and its hook's switch from the keyboard alone (LC-291a
 * 6.2). The harness's host reports an agent waiting on the person
 * (`terminalAgent`, `stubs/core.ts`): the row, the header, the rail's tile
 * and the live region must say it in words. Then Settings → Agents is
 * reached by the gear's _All settings_ and the nav's arrows, and Claude
 * Code's switch is turned off and on again with Space. The self-test strips
 * the words from the row and swallows Space on a switch, so both checks go
 * red.
 */
async function auditAgents(browser) {
  row("A19", "An agent's status in words, and its hook's switch");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    selfTest: (target) =>
      target.evaluate(() => {
        window.addEventListener(
          "keydown",
          (event) => {
            if (event.key === " " && event.target?.closest?.(".switch")) {
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          },
          true,
        );
        const strip = () =>
          document
            .querySelectorAll(".terminal-row .tab-link")
            .forEach((link) => {
              if (link.getAttribute("aria-label") !== "shell-1 zsh")
                link.setAttribute("aria-label", "shell-1 zsh");
            });
        new globalThis.MutationObserver(strip).observe(document.body, {
          attributes: true,
          childList: true,
          subtree: true,
        });
      }),
  });
  const waitFor = (predicate, arg) =>
    page.waitForFunction(predicate, arg, { timeout: 5000 }).then(
      () => true,
      () => false,
    );
  const NEEDS = "Claude Code needs your input";
  try {
    if (!(await drawsTheRail(page))) return;
    await page.keyboard.press("Meta+t");
    if (
      !(await waitFor(
        () => !!document.activeElement?.closest(".terminal-view"),
      ))
    ) {
      check("⌘T opens a terminal", false, "", AGENT_STATUS);
      return;
    }
    await settle(page);
    await page.evaluate(() => {
      window.terminalAgent = { t1: { agent: "claude", status: "needsYou" } };
    });
    const rowSaid = await waitFor(
      (label) =>
        document
          .querySelector(".terminal-row .tab-link")
          ?.getAttribute("aria-label") === label,
      `shell-1 zsh, ${NEEDS}`,
    );
    const header = await textOf(page, ".terminal-header .term-state");
    const bell = await page.evaluate(
      () => !!document.querySelector(".terminal-header .term-mark.needs"),
    );
    const tile = await page.evaluate(
      () =>
        document
          .querySelector(".rail-tile[aria-current='true']")
          ?.getAttribute("aria-label") ?? "",
    );
    const live = await page.evaluate(() =>
      [...document.querySelectorAll("[aria-live='polite']")].some((region) =>
        region.textContent?.includes("needs your input"),
      ),
    );
    check(
      "an agent that needs you is said in words by its row, its header, its tile and the live region",
      rowSaid &&
        header === NEEDS &&
        bell &&
        tile.endsWith("1 waiting for you") &&
        live,
      `row=${JSON.stringify(
        await page.evaluate(() =>
          document
            .querySelector(".terminal-row .tab-link")
            ?.getAttribute("aria-label"),
        ),
      )} header=${JSON.stringify(header)} bell=${bell} tile=${JSON.stringify(tile)} live=${live}`,
      AGENT_STATUS,
    );

    // To Board, then the gear's All settings, then the nav to Agents.
    const { gear, all } = await openAllSettings(page);
    const nav = await tabTo(page, (at) => at.role === "tab", 12, "Shift+Tab");
    const agents = await tabTo(
      page,
      (at) => at.role === "tab" && at.text === "Agents",
      14,
      "ArrowDown",
    );
    const toggle = await tabTo(
      page,
      (at) =>
        at.role === "switch" &&
        at.label === "Resume Claude Code and show its status",
      8,
    );
    const checked = () =>
      page.evaluate(
        () => document.activeElement?.getAttribute("aria-checked") ?? "",
      );
    const before = await checked();
    await page.keyboard.press(" ");
    const off = await waitFor(
      () =>
        document.activeElement?.getAttribute("aria-checked") === "false" &&
        window.agentHooks?.find((one) => one.agent === "claude")?.on === false,
    );
    await page.keyboard.press(" ");
    const on = await waitFor(
      () => document.activeElement?.getAttribute("aria-checked") === "true",
    );
    check(
      "Settings → Agents is reached by keyboard, and Space turns a hook off and on",
      gear.found &&
        all.found &&
        nav.found &&
        agents.found &&
        toggle.found &&
        before === "true" &&
        off &&
        on,
      `gear=${gear.found} all=${all.found} nav=${nav.found} agents=${agents.found} switch=${toggle.found} before=${before} off=${off} on=${on} focus=${where(await focused(page))}`,
      AGENT_SWITCH,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A23: Option as Alt (LC-309v 6) ---------- */

const OPTION_AS_ALT =
  "LC-309v 6 — Settings → Terminal → Option as Alt is reached by keyboard and applies to an open terminal at once";

/**
 * ⌥B is not Alt+B until _On_ is chosen from the keyboard, and then it is, in
 * the terminal that was open all along. _Left only_ leaves the right ⌥ out.
 * Playwright's WebKit types nothing for a key with ⌥ held and starts no
 * composition, so ∫ and the dead keys are not in this row.
 */
async function auditOptionAsAlt(browser) {
  row("A23", "Option as Alt is chosen by keyboard, and an open shell has it");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // The buttons take no press, so the setting never changes.
    selfTest: (target) =>
      target.evaluate(() => {
        window.addEventListener(
          "click",
          (event) => {
            if (event.target?.closest?.(".settings-section"))
              event.stopImmediatePropagation();
          },
          true,
        );
      }),
  });
  const inShell = () =>
    page
      .waitForFunction(
        () => !!document.activeElement?.closest(".terminal-view"),
        undefined,
        { timeout: 5000 },
      )
      .then(
        () => true,
        () => false,
      );
  /** What ⌥B sends the shell, with this ⌥. */
  const optionB = async (side) => {
    const sent = () =>
      page.evaluate(() =>
        (window.terminalInput ?? []).map((bytes) => bytes.join(",")),
      );
    const before = (await sent()).length;
    await page.keyboard.down(side);
    await page.keyboard.press("KeyB");
    await page.keyboard.up(side);
    await settle(page);
    return (await sent()).slice(before).join(" ");
  };
  /** From the shell to Settings → Terminal, a choice, and back. */
  const choose = async (label) => {
    const { all, nav } = await openTerminalSettings(page);
    const button = await tabTo(page, (at) => at.text === label, 12);
    await page.keyboard.press(" ");
    await settle(page);
    const pressed = await page.evaluate(
      () => document.activeElement?.getAttribute("aria-pressed") === "true",
    );
    check(
      `Settings → Terminal → ${label} is reached by keyboard, and Space chooses it`,
      all.found && nav.found && button.found && pressed,
      `all=${all.found} nav=${nav.found} button=${button.found} pressed=${pressed} focus=${where(await focused(page))}`,
      OPTION_AS_ALT,
    );
    await page.keyboard.press("Escape");
    await settle(page);
    await page.keyboard.press("Control+Tab");
    return inShell();
  };
  try {
    if (!(await drawsTheRail(page))) return;
    await page.keyboard.press("Meta+t");
    if (!(await inShell())) {
      check("⌘T opens a terminal", false, "", OPTION_AS_ALT);
      return;
    }
    await settle(page);
    const auto = await optionB("AltLeft");
    const back = await choose("On");
    const on = await optionB("AltLeft");
    check(
      "⌥B is not Alt+B on Auto with no layout read, and is once On is chosen",
      back && auto === "" && on === "27,98",
      `shell=${back} auto=${JSON.stringify(auto)} on=${JSON.stringify(on)}`,
      OPTION_AS_ALT,
    );
    const again = await choose("Left only");
    const left = await optionB("AltLeft");
    const right = await optionB("AltRight");
    check(
      "on Left only, the left ⌥ is Alt and the right one is not",
      again && left === "27,98" && right === "",
      `shell=${again} left=${JSON.stringify(left)} right=${JSON.stringify(right)}`,
      OPTION_AS_ALT,
    );
  } finally {
    await context.close();
  }
}

/** Settings → Terminal, with focus on its row in the nav. */
async function openTerminalSettings(page) {
  const { all } = await openAllSettings(page);
  await tabTo(page, (at) => at.role === "tab", 12, "Shift+Tab");
  const nav = await tabTo(
    page,
    (at) => at.role === "tab" && at.text === "Terminal",
    14,
    "ArrowDown",
  );
  return { all, nav };
}

/* ---------- A24: the terminal's font and size (LC-309v 7) ---------- */

const TERMINAL_FONT =
  "LC-309v 7 — Settings → Terminal's font, size and reset are reached by keyboard, and an open terminal takes them";

/**
 * Every control is used from the keyboard with a terminal open behind the
 * panel, and the size of the grid it tells the host is the evidence: Courier
 * New at a larger size leaves fewer columns, and the reset brings back what
 * there were.
 */
async function auditTerminalFont(browser) {
  row("A24", "The terminal's font, size and reset work by keyboard alone");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // Neither a press nor a commit reaches the settings.
    selfTest: (target) =>
      target.evaluate(() => {
        for (const type of ["click", "keydown", "focusout"])
          window.addEventListener(
            type,
            (event) => {
              if (type === "keydown" && event.key !== "Enter") return;
              if (event.target?.closest?.(".settings-section"))
                event.stopImmediatePropagation();
            },
            true,
          );
      }),
  });
  const columns = async () => {
    // Past the wait for the last of several steps, and the fit after it.
    await page.waitForTimeout(400);
    await settle(page);
    return page.evaluate(() => (window.terminalSizes ?? []).at(-1)?.[0]);
  };
  const reach = (label) =>
    tabTo(page, (at) => at.text === label || at.label === label, 8);
  try {
    if (!(await drawsTheRail(page))) return;
    await page.keyboard.press("Meta+t");
    await page.waitForFunction(
      () => !!document.activeElement?.closest(".terminal-view"),
    );
    const first = await columns();
    const { all, nav } = await openTerminalSettings(page);
    const field = await tabTo(page, (at) => at.tag === "input", 8);
    const reached = await page.evaluate(
      () => document.activeElement?.labels?.[0]?.textContent,
    );
    await page.keyboard.type("Courier New");
    await page.keyboard.press("Enter");
    const larger = await reach("Larger");
    for (let step = 0; step < 6; step += 1) await page.keyboard.press(" ");
    // Back in the terminal: beside Settings its tab is hidden, and fits as it
    // is shown.
    const back = async () => {
      await page.keyboard.press("Escape");
      await settle(page);
      await page.keyboard.press("Control+Tab");
      return columns();
    };
    const chosen = await back();
    check(
      "the font and size are chosen by keyboard, and the open terminal has fewer columns",
      all.found &&
        nav.found &&
        field.found &&
        reached === "Font" &&
        larger.found &&
        chosen < first,
      `field=${reached} larger=${larger.found} columns ${first} → ${chosen}`,
      TERMINAL_FONT,
    );
    await openTerminalSettings(page);
    const reset = await reach("Reset font and size");
    await page.keyboard.press(" ");
    await settle(page);
    const kept = where(await focused(page));
    const restored = await back();
    check(
      "the reset is reached by keyboard, keeps focus and gives the columns back",
      reset.found &&
        kept.includes("Reset") &&
        restored === first &&
        chosen < first,
      `reset=${reset.found} focus=${kept} columns ${chosen} → ${restored}`,
      TERMINAL_FONT,
    );
  } finally {
    await context.close();
  }
}

/* ---------- A22: Settings beside the board (LC-291a 7.2b) ---------- */

/**
 * Whether a control the keyboard reaches is the thing drawn where it stands
 * (WCAG 2.4.11). Settings takes the shell's last column. It was pinned to the
 * third, which the rail turns into the board's: it drew in the board's cell
 * and the board, later in the shell, took every click. Counted from the end
 * instead, it then needs a last column of its own in every template the shell
 * has, and the narrow one had two, so the board fell to a row below. No row
 * before this one could see either, because focus and keys reach a covered
 * control just the same; `elementFromPoint` is a question about layout, not
 * pointer input, so asking it keeps this audit keyboard-only.
 *
 * Both builds run it, at the matrix's window and at the narrow template's
 * 980px. Settings is opened as A19 opens it; then the board must sit on the
 * same row to its left, and each control in it — the Updates section's
 * *Check now*, the one `audit:network` has to press, focused — must be the
 * topmost element at its own centre. The self-test puts back what broke each
 * build: the third column with the rail, the two-column narrow template
 * without it.
 */
const NOT_OBSCURED =
  "WCAG 2.4.11 Focus Not Obscured — a focused control is not hidden by other content";
const SETTINGS_BESIDE =
  "screen-specs.md:341-350 — settings is the right edge; the board compresses beside it (LC-223)";

/** The controls under `scope` that something else is drawn over, by name. */
const obscured = (page, scope) =>
  page.evaluate((css) => {
    const controls = [
      ...document.querySelectorAll(
        `${css} button, ${css} input, ${css} [role="tab"]`,
      ),
    ].filter((control) => control.getBoundingClientRect().width > 0);
    const covered = controls.filter((control) => {
      const box = control.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      return !top || !(top === control || control.contains(top));
    });
    const name = (element) =>
      (element.getAttribute("aria-label") || element.textContent || "")
        .trim()
        .slice(0, 30) || element.tagName.toLowerCase();
    return { total: controls.length, covered: covered.map(name) };
  }, scope);

/**
 * The gear's menu, then its _All settings…_, from wherever focus is: the path
 * A19, A22, A23, A24 and A25 open Settings by. ⌃Tab first, so the main area is on Board
 * and the gear is in the header.
 */
async function openAllSettings(page) {
  await page.keyboard.press("Control+Tab");
  await settle(page);
  const gear = await tabTo(page, (at) => at.label === "Project settings");
  await page.keyboard.press("Enter");
  await settle(page);
  const all = await tabTo(
    page,
    (at) => at.text.startsWith("All settings"),
    12,
    "ArrowDown",
  );
  await page.keyboard.press("Enter");
  await settle(page);
  return { gear, all };
}

async function auditSettingsBeside(browser) {
  row("A22", "Settings sits beside the board, and nothing is drawn over it");
  for (const width of [VIEWPORT.width, 980]) {
    const { context, page } = await board(browser, {
      viewport: { width, height: VIEWPORT.height },
      // `update` so the Updates section draws *Check now* (`stubs/core.ts`).
      query: { projects: "3", update: "uptodate" },
      selfTest: (target) =>
        target.addStyleTag({
          content:
            ".app-shell .settings-panel { grid-area: 1 / 3 !important; }",
        }),
    });
    try {
      const { gear, all } = await openAllSettings(page);
      const layout = await page.evaluate(() => {
        const box = (css) =>
          document.querySelector(css)?.getBoundingClientRect();
        const main = box(".main-panel");
        const panel = box(".settings-panel");
        if (!main || !panel)
          return { ok: false, detail: `main=${!!main} panel=${!!panel}` };
        return {
          ok:
            // One row: the same top and bottom as Settings. Left of it, with
            // the sidebar (or the rail's two columns) left of the board.
            Math.abs(main.top - panel.top) < 2 &&
            Math.abs(main.bottom - panel.bottom) < 2 &&
            main.left >= 200 &&
            main.right <= panel.left + 1 &&
            main.width > 0,
          detail: `board=${main.left | 0}–${main.right | 0}×${main.top | 0}–${main.bottom | 0} settings=${panel.left | 0}–${panel.right | 0}×${panel.top | 0}–${panel.bottom | 0}`,
        };
      });
      check(
        `${width}px: Settings opens on the board's row, to its right`,
        gear.found && all.found && layout.ok,
        `gear=${gear.found} all=${all.found} ${layout.detail}`,
        SETTINGS_BESIDE,
      );

      const opened = await obscured(page, ".settings-panel");
      check(
        `${width}px: none of Settings' controls is drawn under the board`,
        opened.total > 0 && opened.covered.length === 0,
        `controls=${opened.total} covered=${opened.covered.length}` +
          (opened.covered.length ? `: ${opened.covered.join(", ")}` : ""),
        NOT_OBSCURED,
      );

      const nav = await tabTo(page, (at) => at.role === "tab", 12, "Shift+Tab");
      const updates = await tabTo(
        page,
        (at) => at.role === "tab" && at.text === "Updates",
        14,
        "ArrowDown",
      );
      await settle(page);
      const checkNow = await tabTo(page, (at) => at.text === "Check now", 12);
      const where = await page.evaluate(() => {
        const control = document.activeElement;
        const box = control.getBoundingClientRect();
        const top = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        return {
          ok: Boolean(top && (top === control || control.contains(top))),
          top: top
            ? `${top.tagName.toLowerCase()}.${top.className}`
            : "nothing",
        };
      });
      check(
        `${width}px: Settings → Updates → Check now, focused, is the control drawn where it stands`,
        nav.found && updates.found && checkNow.found && where.ok,
        `nav=${nav.found} updates=${updates.found} checkNow=${checkNow.found} drawn=${where.top}`,
        NOT_OBSCURED,
      );
    } finally {
      await context.close();
    }
  }
}

/* ---------- A25: the theme picker (LC-319p 1.3b) ---------- */

const THEME_PICKER =
  "keyboard-focus-map.md:158-159 — theme swatches (radio group, arrows move, space selects)";

/** The radio button that has the keyboard, if it is one of the picker's. */
const pickerFocus = (page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    const inPicker = !!at?.closest?.(".ls-theme-picker");
    return {
      inPicker,
      radio: inPicker && at.tagName === "INPUT" && at.type === "radio",
      value: inPicker ? at.value : "",
      checked: inPicker && at.checked === true,
      chosen: [
        ...document.querySelectorAll(".ls-theme-picker input:checked"),
      ].map((radio) => radio.value),
      theme: document.documentElement.getAttribute("data-lc-theme"),
    };
  });

/**
 * The picker is Longshell's, and its cards are radio buttons. This engine
 * leaves a radio button with no `tabIndex` out of the Tab order, as it does a
 * button: the first run of this row, before the cards had one, walked from
 * Dark straight past the picker. So the chosen card carries 0 and the others
 * -1, and that Tab reaches the picker, and reaches it once, is walked here in
 * Settings → Theme and not taken from how radio buttons behave elsewhere. Then
 * the arrows: each one moves the choice, and the app wears the theme it moved
 * to. The create form draws the same component and is not walked, and the
 * oracle is that form's line, the one the map has for these swatches.
 */
async function auditThemePicker(browser) {
  row("A25", "The theme picker is reached and used by keyboard alone");
  const { context, page } = await board(browser, {
    query: { projects: "3" },
    // The cards as they were before they had a tab index, and nothing else:
    // each one loses it as it is drawn, and again whenever it is given back.
    selfTest: (target) =>
      target.evaluate(() => {
        const strip = () => {
          for (const radio of document.querySelectorAll(
            ".ls-theme-option-input[tabindex]",
          ))
            radio.removeAttribute("tabindex");
        };
        new globalThis.MutationObserver(strip).observe(
          document.documentElement,
          {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["tabindex"],
          },
        );
      }),
  });
  try {
    if (!(await drawsTheRail(page))) return;
    const { all } = await openAllSettings(page);
    await tabTo(page, (at) => at.role === "tab", 12, "Shift+Tab");
    const nav = await tabTo(
      page,
      (at) => at.role === "tab" && at.text === "Theme",
      14,
      "ArrowDown",
    );
    await settle(page);

    // Tab by Tab from the section's tab, so every stop before the picker is
    // seen, and the picker is found by being stood on.
    let presses = 0;
    let at = await pickerFocus(page);
    while (!at.inPicker && presses < 12) {
      await page.keyboard.press("Tab");
      presses += 1;
      at = await pickerFocus(page);
    }
    const first = at;
    check(
      "Tab reaches the picker, on the radio button of the theme in force",
      all.found &&
        nav.found &&
        presses > 0 &&
        first.radio &&
        first.checked &&
        first.value === first.theme,
      `all=${all.found} nav=${nav.found} presses=${presses} radio=${first.radio} focus=${first.value} checked=${first.checked} theme=${first.theme}`,
      THEME_PICKER,
    );

    const order = await page.evaluate(() =>
      [...document.querySelectorAll(".ls-theme-picker input")].map(
        (radio) => radio.value,
      ),
    );
    const from = order.indexOf(first.value);
    const next = order[(from + 1) % order.length];
    await page.keyboard.press("ArrowDown");
    await page
      .waitForFunction(
        (wanted) =>
          document.documentElement.getAttribute("data-lc-theme") === wanted,
        next,
        { timeout: 5_000 },
      )
      .catch(() => {});
    const down = await pickerFocus(page);
    await page.keyboard.press("ArrowUp");
    await page
      .waitForFunction(
        (wanted) =>
          document.documentElement.getAttribute("data-lc-theme") === wanted,
        first.value,
        { timeout: 5_000 },
      )
      .catch(() => {});
    const up = await pickerFocus(page);
    check(
      "the arrows move the choice, and the app wears the theme they move to",
      from !== -1 &&
        down.radio &&
        down.value === next &&
        down.chosen.join() === next &&
        down.theme === next &&
        up.value === first.value &&
        up.chosen.join() === first.value &&
        up.theme === first.value,
      `presets=${order.join(",")} down: focus=${down.value} chosen=${down.chosen.join()} theme=${down.theme}; up: focus=${up.value} chosen=${up.chosen.join()} theme=${up.theme}`,
      THEME_PICKER,
    );

    await page.keyboard.press("Tab");
    const after = await pickerFocus(page);
    await page.keyboard.press("Shift+Tab");
    const back = await pickerFocus(page);
    check(
      "the picker is one stop: Tab leaves it, and Shift+Tab comes back to the chosen card",
      up.radio && !after.inPicker && back.radio && back.value === first.value,
      `after Tab: in picker=${after.inPicker}; after Shift+Tab: focus=${back.value || "elsewhere"}`,
      THEME_PICKER,
    );
  } finally {
    await context.close();
  }
}

const AUDITS = [
  ["A1", auditLifecycle],
  ["A2", auditFocusOrder],
  ["A3", auditVisibleFocus],
  ["A4", auditReducedMotion],
  ["A5", auditZoom],
  ["A6", auditPanelResize],
  ["A7", auditUpdates],
  ["A8", auditSidebarOrder],
  ["A9", auditAttachments],
  ["A10", auditRail],
  ["A11", auditColumn],
  ["A12", auditTerminalKeys],
  ["A13", auditTerminalClose],
  ["A14", auditTicketTerminals],
  ["A15", auditEndedShell],
  ["A16", auditUnreachableTerminals],
  ["A17", auditStoppedShell],
  ["A18", auditSplits],
  ["A19", auditAgents],
  ["A20", auditResume],
  ["A21", auditFailedHandover],
  ["A22", auditSettingsBeside],
  ["A23", auditOptionAsAlt],
  ["A24", auditTerminalFont],
  ["A25", auditThemePicker],
];

async function main() {
  preview = await startPreview();
  const browser = await webkit.launch();
  try {
    for (const [id, audit] of AUDITS) {
      if (!ONLY.includes(id)) continue;
      try {
        await audit(browser);
      } catch (error) {
        check(
          `${id} ran to completion`,
          false,
          String(error?.message ?? error),
        );
      }
    }

    const engine =
      "WebKit (playwright-core), the engine the packaged app's WKWebView runs";
    console.log(
      `\nA11Y-PART-A tickets=${TICKETS} viewport=${VIEWPORT.width}x${VIEWPORT.height}`,
    );
    console.log(`engine=${engine}${SELF_TEST ? " mode=self-test" : ""}\n`);
    for (const audited of rows) {
      const failed = audited.checks.filter((entry) => !entry.ok);
      console.log(
        `${audited.id}  ${failed.length === 0 ? "PASS" : "FAIL"}  ${audited.name}`,
      );
      for (const entry of audited.checks) {
        console.log(`      ${entry.ok ? "ok  " : "FAIL"}  ${entry.name}`);
        if (entry.detail) console.log(`            ${entry.detail}`);
        if (entry.oracle) console.log(`            oracle: ${entry.oracle}`);
      }
    }
    console.log(
      `\n${JSON.stringify({ tickets: TICKETS, selfTest: SELF_TEST, rows })}\n`,
    );

    const failures = rows.flatMap((audited) =>
      audited.checks
        .filter((entry) => !entry.ok)
        .map((entry) => `${audited.id}: ${entry.name}`),
    );
    if (SELF_TEST) {
      // Inverted on purpose: a broken build that still passes means the probes
      // are not looking at anything. Plan 37's theme-dot test is why this exists.
      const silent = rows.filter((audited) =>
        audited.checks.every((entry) => entry.ok),
      );
      if (silent.length > 0) {
        console.log(
          `SELF-TEST FAILED: ${silent.map((a) => a.id).join(", ")} passed against a broken build`,
        );
        process.exitCode = 1;
      } else {
        console.log(`self-test: every row went red against its injected break`);
      }
      return;
    }
    if (failures.length > 0) {
      console.log(
        `ACCESSIBILITY PART A FAILED (${failures.length}):\n  ${failures.join("\n  ")}`,
      );
      process.exitCode = 1;
    } else {
      // Named rather than described, so a `--only` run cannot read as a full
      // pass in a record somebody quotes later.
      console.log(
        `Part A passes: ${rows.map((audited) => `${audited.id} ${audited.name.toLowerCase()}`).join("; ")}`,
      );
    }
  } finally {
    await browser.close();
    await preview.close();
  }
}

await main();
