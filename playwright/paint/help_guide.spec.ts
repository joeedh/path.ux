import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, nextFrames, screenPasses, test } from "./app";
import { Fingers } from "./gestures";
import { gotoApp } from "./spec_traces";

// The guide to the help picker, in the desktop shell and, on "Mobile Chrome", in the touch shell.
// Run `pnpm run build` first

const GUIDE = "paint-help-guide-x";
const READ = 800;

type GuideWindow = {
  C: {
    settings: { helpUses: number };
    api: { execTool(ctx: unknown, path: string): Promise<unknown> };
  };
};

async function open(page: Page, phone: boolean) {
  await gotoApp(page, `${PAINT_PAGE}${phone ? "?mobile=1" : ""}`);
  await page.waitForFunction(() => (window as unknown as Partial<GuideWindow>).C?.settings);
  await screenPasses(page, 3);
}

/** Turns the picker on as a person does: the phone's help button, or the desktop's Help menu. */
async function turnOn(page: Page, phone: boolean, row = "Read About a Control") {
  if (phone) {
    await page.locator("paint-phone-top-bar-x iconbutton-x").last().tap();
  } else {
    await page.locator('dropbox-x[name="Help"]').click();
    await page.locator("li").filter({ hasText: row }).first().click();
  }
  await screenPasses(page, 2);
}

const uses = (page: Page) =>
  page.evaluate(() => (window as unknown as GuideWindow).C.settings.helpUses);

/** A control with help, and a place that stops the picker. */
async function places(page: Page, phone: boolean) {
  const centre = async (selector: string) => {
    const box = (await page.locator(selector).first().boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  return phone
    ? { control: await centre('[data-tile="Layers"]'), stop: { x: 150, y: 24 } }
    : {
        control: await centre("paint-canvas-editor-x iconbutton-x"),
        stop   : { x: 400, y: 500 },
      };
}

/** Reads about a control for `ms`, as a finger holds it or as the mouse rests on it. */
async function read(page: Page, phone: boolean, ms: number) {
  const { control, stop } = await places(page, phone);
  const tip = page.locator("tool-tip-x");
  if (phone) {
    const fingers = await Fingers.on(page);
    await fingers.press(1, control);
    await expect(tip).toHaveCount(1);
    await page.waitForTimeout(ms);
    await fingers.lift(1);
  } else {
    await page.mouse.move(control.x, control.y);
    await expect(tip).toHaveCount(1);
    await page.waitForTimeout(ms);
    await page.mouse.move(stop.x, stop.y);
  }
  await expect(tip).toHaveCount(0);
}

async function stop(page: Page, phone: boolean) {
  const at = (await places(page, phone)).stop;
  await (phone ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
  await nextFrames(page);
}

test("the guide says what to do, and goes once help was read", async ({ page, hasTouch }) => {
  await open(page, hasTouch);
  await turnOn(page, hasTouch);
  const guide = page.locator(GUIDE);
  await expect(guide).toBeVisible();
  await expect(guide.getByText(hasTouch ? /Hold a finger/ : /Point at a control/)).toBeVisible();
  // a glance is no reading, and the guide comes back after it
  await read(page, hasTouch, 0);
  await expect(guide).toBeVisible();
  expect(await uses(page)).toBe(0);

  await read(page, hasTouch, READ);
  await expect(guide).toHaveCount(0);
  expect(await uses(page)).toBe(1);
  // the picker is still on, and its next help brings no guide back
  await read(page, hasTouch, READ);
  await expect(guide).toHaveCount(0);
  expect(await uses(page)).toBe(1);
  await stop(page, hasTouch);
});

test("the guide's last line is true: that press stops the picker and takes the guide away", async ({
  page,
  hasTouch,
}) => {
  await open(page, hasTouch);
  await turnOn(page, hasTouch);
  await expect(page.locator(GUIDE)).toBeVisible();
  await stop(page, hasTouch);
  await expect(page.locator(GUIDE)).toHaveCount(0);
  expect(await uses(page)).toBe(0);
  // with the picker off, a hold or a hover raises no help from it
  const { control } = await places(page, hasTouch);
  if (hasTouch) {
    const fingers = await Fingers.on(page);
    await fingers.press(1, control);
    await nextFrames(page);
    await expect(page.locator("tool-tip-x")).toHaveCount(0);
    await fingers.cancel();
  }
});

test("Escape stops the picker and takes the guide away", async ({ page, hasTouch }) => {
  await open(page, hasTouch);
  await turnOn(page, hasTouch);
  await expect(page.locator(GUIDE)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(GUIDE)).toHaveCount(0);
});

test("the guide stops coming after two uses, is remembered, and can be shown again", async ({
  page,
  hasTouch,
}) => {
  await open(page, hasTouch);
  for (let use = 1; use <= 2; use++) {
    await turnOn(page, hasTouch);
    await expect(page.locator(GUIDE)).toBeVisible();
    await read(page, hasTouch, READ);
    await stop(page, hasTouch);
    expect(await uses(page)).toBe(use);
  }
  await open(page, hasTouch);
  expect(await uses(page)).toBe(2);
  await turnOn(page, hasTouch);
  await expect(page.locator(GUIDE)).toHaveCount(0);
  await stop(page, hasTouch);

  // Help > Show the Help Guide, which a phone has in its list of commands
  if (hasTouch) {
    await page.locator("[data-commands-button]").tap();
    const row = page.getByText("Show the Help Guide");
    await row.scrollIntoViewIfNeeded();
    await row.tap();
  } else {
    await turnOn(page, false, "Show the Help Guide");
  }
  await expect(page.locator(GUIDE)).toBeVisible();
  await read(page, hasTouch, READ);
  await expect(page.locator(GUIDE)).toHaveCount(0);
});

test("no press lands on the guide: the control under it gives its help", async ({
  page,
  hasTouch,
}) => {
  await open(page, hasTouch);
  await turnOn(page, hasTouch);
  const box = (await page.locator(GUIDE).boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const hit = await page.evaluate(
    ({ x, y }) => document.elementsFromPoint(x, y).map((el) => el.localName),
    at
  );
  expect(hit).not.toContain(GUIDE);
  if (hasTouch) {
    // the phone's canvas has help of its own
    const fingers = await Fingers.on(page);
    await fingers.press(1, at);
    await expect(page.locator("tool-tip-x")).toHaveCount(1);
    await expect(page.locator(GUIDE)).toBeHidden();
    await fingers.lift(1);
  }
});

for (const [width, height] of [
  [360, 640],
  [393, 727],
]) {
  test(`at ${width} by ${height} the guide is on the screen and cuts no words`, async ({
    page,
    hasTouch,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, hasTouch);
    await page.evaluate(() => {
      const { C } = window as unknown as GuideWindow;
      void C.api.execTool(C, "help.pick(guide=true)");
    });
    const guide = page.locator(GUIDE);
    await expect(guide.locator("li")).toHaveCount(3);
    const box = (await guide.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeLessThan(height / 3);
    for (const line of await guide.locator("li").all()) {
      const { x, y, width: w, height: h } = (await line.boundingBox())!;
      expect(x + w).toBeLessThanOrEqual(box.x + box.width);
      expect(y).toBeGreaterThanOrEqual(box.y);
      expect(y + h).toBeLessThanOrEqual(box.y + box.height);
      expect(await line.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  });
}

test("a screen reader hears the lines, and reduced motion keeps the picture still", async ({
  page,
  hasTouch,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, hasTouch);
  await turnOn(page, hasTouch);
  const status = page.getByRole("status").filter({ hasText: /read about it/ });
  await expect(status.getByRole("listitem")).toHaveCount(3);
  const moving = () =>
    page
      .locator(GUIDE)
      .evaluate((el) => (el as unknown as { shadow: ShadowRoot }).shadow.getAnimations().length);
  expect(await moving()).toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await moving()).toBeGreaterThan(0);
});
