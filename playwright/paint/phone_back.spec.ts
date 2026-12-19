import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, screenPasses, test } from "./app";
import { gotoApp } from "./spec_traces";
import { questionsOpen } from "./uxmodel_canvases";

// Stage 9 of the touch shell: Android's Back closes the topmost of what is open, and leaves the
// page only with nothing open. Run `pnpm run build` first

test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

async function open(page: Page, mobile = true) {
  await gotoApp(page, `${PAINT_PAGE}?mobile=${mobile ? 1 : 0}`);
  if (mobile) {
    await page.waitForSelector("[data-tool-tile]");
  }
  await screenPasses(page, 3);
}

async function tap(page: Page, selector: string) {
  const target = page.locator(selector).first();
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await screenPasses(page, 3);
}

/** Presses Back; the page stays, so there is no load to wait for. */
async function back(page: Page) {
  await page.evaluate(() => history.back());
  await screenPasses(page, 3);
}

const sheetsShown = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as { C: { screen: { sareas: { sheet?: { shown: boolean } }[] } } }
      ).C.screen.sareas.filter((s) => s.sheet?.shown).length
  );
const panels = (page: Page) => page.locator("slider-panel-x").count();
const depth = (page: Page) =>
  page.evaluate(() => (history.state as { pathuxBack?: number } | null)?.pathuxBack ?? 0);

test("with nothing open the shell adds no history, so Back leaves at once", async ({ page }) => {
  await open(page);
  expect(await depth(page)).toBe(0);
  await tap(page, '[data-sheet-tile="properties"]');
  expect(await depth(page)).toBe(1);
  await tap(page, '[data-sheet-tile="properties"]');
  await expect.poll(() => depth(page)).toBe(0);
});

test("Back closes a slider panel, then its sheet", async ({ page }) => {
  await open(page);
  await tap(page, '[data-sheet-tile="properties"]');
  expect(await sheetsShown(page)).toBe(1);
  await tap(page, '[data-sheet="properties"] numslider-x');
  await expect.poll(() => panels(page)).toBe(1);

  await back(page);
  await expect.poll(() => panels(page)).toBe(0);
  expect(await sheetsShown(page)).toBe(1);
  await back(page);
  await expect.poll(() => sheetsShown(page)).toBe(0);
  expect(await depth(page)).toBe(0);
});

test("changing sheets keeps one entry, and Back closes the one showing", async ({ page }) => {
  await open(page);
  await tap(page, '[data-sheet-tile="properties"]');
  await tap(page, '[data-sheet-tile="layers"]');
  expect(await depth(page)).toBe(1);
  await back(page);
  await expect.poll(() => sheetsShown(page)).toBe(0);
});

test("Back closes the command sheet, and answers the question with Cancel", async ({ page }) => {
  await open(page);
  await tap(page, "[data-commands-button]");
  await expect(page.locator("[data-commands]")).toBeVisible();
  await back(page);
  await expect(page.locator("[data-commands]")).toHaveCount(0);

  const layers = () =>
    page.evaluate(
      () => (window as unknown as { C: { doc: { layers: unknown[] } } }).C.doc.layers.length
    );
  await tap(page, "[data-commands-button]");
  await tap(page, '[data-command-group="Layer"] command-row-x[aria-label="New Raster Layer"]');
  expect(await layers()).toBe(2);
  await tap(page, "[data-commands-button]");
  await tap(page, '[data-command-group="File"] command-row-x[aria-label="New"]');
  expect(await questionsOpen(page)).toBe(1);
  await back(page);
  await expect.poll(() => questionsOpen(page)).toBe(0);
  expect(await layers()).toBe(2);
});

test("the desktop shell leaves the history alone", async ({ page }) => {
  await open(page, false);
  await page.evaluate(() => {
    const C = (window as unknown as { C: { screen: { popup(...args: unknown[]): unknown } } }).C;
    C.screen.popup(C.screen, 50, 50, false);
  });
  await screenPasses(page, 3);
  expect(await depth(page)).toBe(0);
});
