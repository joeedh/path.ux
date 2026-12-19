import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, screenPasses, test } from "./app";
import { gotoApp } from "./spec_traces";

// Stage 11 of the touch shell: a save on a phone, which downloads, keeps the file's name. Run
// `pnpm run build` first

test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

type PaintWindow = { C: { state: { currentFileRef: { filename: string } | undefined } } };

async function tap(page: Page, selector: string) {
  const target = page.locator(selector).first();
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await screenPasses(page, 3);
}

/** Runs Save from the command sheet and returns the download's name. */
async function save(page: Page) {
  await tap(page, "[data-commands-button]");
  const download = page.waitForEvent("download");
  await tap(page, '[data-command-group="File"] command-row-x[aria-label="Save"]');
  return (await download).suggestedFilename();
}

test("a save downloads under the open file's name, and a new picture is untitled", async ({
  page,
}) => {
  // Chrome on Android has no save picker
  await page.addInitScript(() => {
    Object.assign(window, { showSaveFilePicker: undefined });
  });
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForSelector("[data-tool-tile]");
  await screenPasses(page, 3);

  expect(await save(page)).toBe("untitled.pxpaint");

  await page.evaluate(() => {
    (window as unknown as PaintWindow).C.state.currentFileRef = { filename: "sketch.pxpaint" };
  });
  expect(await save(page)).toBe("sketch.pxpaint");
  // and again, as the download is the remembered file now
  expect(await save(page)).toBe("sketch.pxpaint");
  await expect(page.locator("paint-phone-top-bar-x")).toContainText("sketch.pxpaint");
});
