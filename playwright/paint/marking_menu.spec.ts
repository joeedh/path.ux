import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, screenPasses, test } from "./app";
import { gotoApp } from "./spec_traces";

// Stage 10 of the touch shell: the marking menu on the tool tile, driven by real touches. Run
// `pnpm run build` first

test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

type PaintWindow = {
  C: {
    doc: { edited: boolean };
    tools: { mode: number; shapeTool: number };
    toolstack: { length: number; cur: number };
  };
};

const PAINT = 0;
const SHAPE = 1;
const SELECT = 0;
const RECT = 1;

const state = (page: Page) =>
  page.evaluate(() => {
    const { tools, toolstack } = (window as unknown as PaintWindow).C;
    return { mode: tools.mode, tool: tools.shapeTool, steps: toolstack.length };
  });

async function open(page: Page) {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForSelector("[data-tool-tile]");
  await screenPasses(page, 3);
}

const centreOf = async (page: Page, selector: string) => {
  const box = (await page.locator(selector).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const tile = (page: Page) => centreOf(page, "[data-tool-tile]");
const slot = (page: Page, name: string) => centreOf(page, `[data-marking-slot="${name}"]`);

/** A finger on the page, through the browser's own input. */
async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, at?: { x: number; y: number }) =>
    cdp.send("Input.dispatchTouchEvent", {
      type       : type as "touchStart",
      touchPoints: at ? [{ ...at, id: 1 }] : [],
    });
  return {
    down  : (at: { x: number; y: number }) => send("touchStart", at),
    up    : () => send("touchEnd"),
    cancel: () => send("touchCancel"),
    async drag(from: { x: number; y: number }, to: { x: number; y: number }) {
      for (let i = 1; i <= 6; i++) {
        const t = i / 6;
        await send("touchMove", {
          x: from.x + (to.x - from.x) * t,
          y: from.y + (to.y - from.y) * t,
        });
      }
    },
  };
}

const fan = (page: Page) => page.locator("[data-tool-marks]");
const picker = (page: Page) => page.locator("[data-tool-picker]");

test("a drag from the tile to Rectangle takes the rectangle tool", async ({ page }) => {
  await open(page);
  const touch = await finger(page);
  const from = await tile(page);
  const before = await state(page);
  expect(before.mode).toBe(PAINT);
  await touch.down(from);
  await touch.drag(from, await slot(page, "Rectangle"));
  await expect(fan(page)).toBeVisible();
  await expect(page.locator("[data-marked]")).toHaveText("Rectangle");
  await expect(fan(page)).toContainText("Drag on the canvas to draw one.");
  // nothing has changed before the release
  expect(await state(page)).toEqual(before);
  await touch.up();
  await screenPasses(page, 3);
  await expect(fan(page)).toBeHidden();
  expect(await state(page)).toEqual({ mode: SHAPE, tool: RECT, steps: before.steps });
  await expect(picker(page)).toHaveCount(0);
  await expect(page.locator("[data-tool-tile]")).toContainText("Rectangle");
});

test("a held press opens the fan with no move, and Draw goes back to paint mode", async ({
  page,
}) => {
  await open(page);
  const touch = await finger(page);
  const from = await tile(page);
  for (const [name, mode, tool] of [
    ["Select", SHAPE, SELECT],
    ["Draw", PAINT, SELECT],
  ] as const) {
    await touch.down(from);
    await expect(fan(page)).toBeVisible();
    await touch.drag(from, await slot(page, name));
    await touch.up();
    await expect.poll(() => state(page)).toMatchObject({ mode, tool });
  }
});

test("back to the centre changes nothing, and opens no picker", async ({ page }) => {
  await open(page);
  const touch = await finger(page);
  const from = await tile(page);
  const before = await state(page);
  const to = await slot(page, "Ellipse");
  await touch.down(from);
  await touch.drag(from, to);
  await touch.drag(to, from);
  await expect(fan(page)).toBeVisible();
  await expect(page.locator("[data-marked]")).toHaveCount(0);
  await touch.up();
  await screenPasses(page, 3);
  await expect(fan(page)).toBeHidden();
  await expect(picker(page)).toHaveCount(0);
  expect(await state(page)).toEqual(before);
});

test("a touch the system takes away changes nothing, and the next press works", async ({
  page,
}) => {
  await open(page);
  const touch = await finger(page);
  const from = await tile(page);
  const before = await state(page);
  await touch.down(from);
  await touch.drag(from, await slot(page, "Rectangle"));
  await touch.cancel();
  await screenPasses(page, 3);
  await expect(fan(page)).toBeHidden();
  expect(await state(page)).toEqual(before);
  await page.touchscreen.tap(from.x, from.y);
  await expect(picker(page)).toHaveCount(1);
});

test("a press that chooses nothing does not count as a change to the picture", async ({ page }) => {
  await open(page);
  const unsaved = () => page.evaluate(() => (window as unknown as PaintWindow).C.doc.edited);
  const touch = await finger(page);
  const from = await tile(page);
  expect(await unsaved()).toBe(false);
  // a tap, a hold, and a drag out and back
  await page.touchscreen.tap(from.x, from.y);
  await screenPasses(page, 3);
  expect(await unsaved()).toBe(false);
  await page.touchscreen.tap(from.x, from.y);
  await screenPasses(page, 3);
  const to = await slot(page, "Rectangle");
  await touch.down(from);
  await expect(fan(page)).toBeVisible();
  await touch.drag(from, to);
  await touch.drag(to, from);
  await touch.up();
  await screenPasses(page, 3);
  expect(await unsaved()).toBe(false);
});

test("a tap opens the picker, and the next tap closes it", async ({ page }) => {
  await open(page);
  const from = await tile(page);
  await page.touchscreen.tap(from.x, from.y);
  await screenPasses(page, 3);
  await expect(picker(page)).toHaveCount(1);
  await expect(fan(page)).toBeHidden();
  await page.touchscreen.tap(from.x, from.y);
  await screenPasses(page, 3);
  await expect(picker(page)).toHaveCount(0);
});

for (const [width, height] of [
  [360, 640],
  [320, 568],
]) {
  test(`at ${width} px every slot is on the screen, apart and large enough`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const boxes = await page
      .locator("[data-marking-slot]")
      .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    expect(boxes).toHaveLength(5);
    for (const [i, a] of boxes.entries()) {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.right).toBeLessThanOrEqual(width);
      expect(a.top).toBeGreaterThanOrEqual(0);
      expect(a.bottom).toBeLessThanOrEqual(height);
      expect(Math.min(a.width, a.height)).toBeGreaterThanOrEqual(44);
      for (const b of boxes.slice(i + 1)) {
        const apart =
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        expect(apart).toBe(true);
      }
    }
  });
}
