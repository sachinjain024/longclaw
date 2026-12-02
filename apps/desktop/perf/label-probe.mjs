/**
 * Does defining a label from a create surface keep the draft? (LC-288m)
 *
 * jsdom does not submit forms the way WebKit does, so this drives the real
 * gesture — type a title, open the labels menu, open *New label*, type a name,
 * then press Enter or click *Add label* — in both create surfaces, and reads
 * back: did the page reload, did a ticket get created, is the surface still
 * open with the title it had, and is the new label ticked on the draft.
 */

import { webkit } from "playwright-core";

import { startPreview } from "./preview-server.mjs";

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
}

async function settle(page) {
  await page.evaluate(() => window.__longclawPerf.afterPaint());
  await page.waitForTimeout(150);
}

async function run(browser, origin, surface, commit) {
  const context = await browser.newContext({
    viewport: { width: 1_440, height: 900 },
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  let navigations = 0;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations += 1;
  });
  try {
    await page.goto(`${origin}/?tickets=20&rw=1`, { waitUntil: "load" });
    await page.waitForFunction(
      () => document.querySelectorAll("[data-ticket-key]").length > 0,
      undefined,
      { timeout: 60_000 },
    );
    const before = await page.evaluate(
      () => document.querySelectorAll("[data-ticket-key]").length,
    );
    navigations = 0;
    await page.evaluate(() => {
      window.__sameDocument = true;
    });

    await page.click(".content-header .primary");
    await settle(page);
    const scope = surface === "quick" ? ".quick-create-modal" : ".create-panel";
    if (surface === "full") {
      await page.getByText("Open full editor →").click();
      await settle(page);
    }
    const title = page.locator(`${scope} [aria-label="Title"]`).first();
    await title.fill("Half-written draft");
    await page
      .locator(`${scope} button[aria-haspopup="menu"][aria-label^="Labels:"]`)
      .click();
    await settle(page);
    const expand = page.getByRole("button", { name: "New label" });
    if (await expand.count()) await expand.click();
    await settle(page);
    const field = page.getByLabel("New label name");
    await field.click();
    await page.keyboard.type("Reliability", { delay: 10 });
    if (commit === "Enter") await page.keyboard.press("Enter");
    else await page.getByRole("button", { name: "Add label" }).click();
    await page.waitForTimeout(600);
    await settle(page);

    const state = await page.evaluate(
      ({ scope }) => ({
        sameDocument: window.__sameDocument === true,
        open: document.querySelector(scope) !== null,
        title:
          document.querySelector(`${scope} [aria-label="Title"]`)?.value ??
          null,
        tickets: document.querySelectorAll("[data-ticket-key]").length,
        labelsName:
          document
            .querySelector(
              `${scope} button[aria-haspopup="menu"][aria-label^="Labels:"]`,
            )
            ?.getAttribute("aria-label") ?? null,
        field:
          document.querySelector('[aria-label="New label name"]')?.value ??
          null,
        toasts: [...document.querySelectorAll(".toast")].map((t) =>
          t.textContent.trim(),
        ),
      }),
      { scope },
    );
    const name = `${surface} create, ${commit}`;
    check(
      `${name}: the page did not reload`,
      state.sameDocument && navigations === 0,
      `sameDocument=${state.sameDocument} navigations=${navigations}`,
    );
    check(
      `${name}: no ticket was created`,
      state.tickets === before,
      `${before} → ${state.tickets} cards`,
    );
    check(
      `${name}: the surface is still open`,
      state.open,
      `open=${state.open}`,
    );
    check(
      `${name}: the title survived`,
      state.title === "Half-written draft",
      JSON.stringify(state.title),
    );
    check(
      `${name}: the new label is ticked on the draft`,
      (state.labelsName ?? "").includes("Reliability"),
      `${JSON.stringify(state.labelsName)} field=${JSON.stringify(state.field)} toasts=${JSON.stringify(state.toasts)}`,
    );
    if (errors.length)
      check(`${name}: no page errors`, false, errors.join(" | "));
  } finally {
    await context.close();
  }
}

const preview = await startPreview();
const browser = await webkit.launch();
try {
  for (const surface of ["quick", "full"]) {
    for (const commit of ["Enter", "Add label"]) {
      try {
        await run(browser, preview.origin, surface, commit);
      } catch (error) {
        check(
          `${surface} create, ${commit}: completed`,
          false,
          String(error?.message ?? error),
        );
      }
    }
  }
} finally {
  await browser.close();
  await preview.close();
}

let failed = 0;
console.log("\nLABEL-PROBE engine=WebKit (playwright-core)");
for (const row of results) {
  if (!row.ok) failed += 1;
  console.log(
    `  ${row.ok ? "ok  " : "FAIL"}  ${row.name}\n          ${row.detail}`,
  );
}
console.log(`\n  ${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
