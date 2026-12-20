import type { CDPSession, Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, nextFrames, screenPasses, test } from "./app";
import { gotoApp } from "./spec_traces";

// The help picker over the touch shell's tiles: the whole tile shows its button's help, the word
// and the padding as well as the icon. Run `pnpm run build` first

test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

/** Holds a finger at a point with the help picker on, and returns the tooltip's text and box. */
async function helpAt(page: Page, client: CDPSession, x: number, y: number) {
  const tip = page.locator("tool-tip-x");
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await nextFrames(page);
  const shown = (await tip.count())
    ? { text: await tip.locator("div").innerText(), box: (await tip.boundingBox())! }
    : undefined;
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(tip).toHaveCount(0);
  return shown;
}

test("a tile shows its help from its word and its padding as from its icon", async ({ page }) => {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForSelector("[data-tool-tile]");
  await screenPasses(page, 3);

  // a press that finds help leaves the picker on, so it is turned on once
  const client = await page.context().newCDPSession(page);
  const help = (await page.locator("paint-phone-top-bar-x iconbutton-x").last().boundingBox())!;
  await page.touchscreen.tap(help.x + help.width / 2, help.y + help.height / 2);
  await screenPasses(page, 2);

  const expected: [string, RegExp][] = [
    ["[data-tool-tile]", /tool to paint or draw with/],
    ['[data-tile="Properties"]', /Opens the Properties sheet/],
    ['[data-tile="Layers"]', /Opens the Layers sheet/],
    ['[data-tile="Undo"]', /Take back the last change/],
    ['[data-tile="Redo"]', /Nothing to redo/],
  ];
  for (const [selector, text] of expected) {
    const tile = (await page.locator(selector).boundingBox())!;
    const icon = (await page.locator(`${selector} iconbutton-x`).boundingBox())!;
    const points = {
      icon   : [icon.x + icon.width / 2, icon.y + icon.height / 2],
      word   : [tile.x + tile.width / 2, tile.y + tile.height - 8],
      padding: [tile.x + 3, tile.y + 6],
    };
    for (const [where, [x, y]] of Object.entries(points)) {
      const tip = await helpAt(page, client, x, y);
      expect.soft(tip?.text ?? "", `${selector}, on its ${where}`).toMatch(text);
      if (tip) {
        expect.soft(tip.box.y, `${selector}, above the finger`).toBeLessThan(y - tip.box.height);
        expect.soft(tip.box.x).toBeGreaterThanOrEqual(0);
        expect.soft(tip.box.x + tip.box.width).toBeLessThanOrEqual(393);
      }
    }
  }
});
