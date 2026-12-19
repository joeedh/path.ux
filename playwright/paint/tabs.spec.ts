import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, nextFrames, test } from "./app";
import { Fingers } from "./gestures";
import { gotoApp } from "./spec_traces";
import { openPhoneSheet } from "./phone_sheet_open";
import { tabBarRects } from "./tab_geometry";

// stage 5.7: paint's tab bars on a phone. They meet the theme's touch sizes; one finger scrolls a
// bar, a tap opens a tab, and a long press starts dragging it

test.use({ viewport: { width: 393, height: 851 }, hasTouch: true, isMobile: true });

type Tab = { name: string; pos: number[]; size: number[] };
type Bar = Element & {
  tabs: Tab[] & { active?: Tab };
  tool?: unknown;
  maxExtent?: number;
  maxScroll: number;
  scrollPos: number;
  canvas: HTMLCanvasElement;
  getDPI(): number;
  getDefault(key: string): unknown;
  setScroll(value: number): boolean;
};
type BarWindow = { C?: { screen?: { sareas?: unknown[] } }; __tabBar?: Bar };

async function openMobile(page: Page) {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForFunction(() => (window as unknown as BarWindow).C?.screen?.sareas);
  await nextFrames(page);
  // the tab bars are in the Properties sheet
  await openPhoneSheet(page, "properties");
}

/** Finds the Properties editor's bar (Tool, Document) and keeps it on `window.__tabBar`. */
async function propertiesBar(page: Page) {
  await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const bar = all(document).find(
      (el) => el.tagName === "TABBAR-X" && (el as Bar).tabs.some((t) => t.name === "Document")
    ) as Bar | undefined;
    if (bar === undefined) {
      throw new Error("no tab bar has a Document tab");
    }
    (window as unknown as BarWindow).__tabBar = bar;
  });
}

/** A tab's centre in page coordinates. */
function tabCentre(page: Page, name: string) {
  return page.evaluate((name) => {
    const bar = (window as unknown as BarWindow).__tabBar!;
    const tab = bar.tabs.find((t) => t.name === name)!;
    const r = bar.canvas.getBoundingClientRect();
    const dpi = bar.getDPI();
    return {
      x: r.x + (tab.pos[0] + tab.size[0] / 2) / dpi,
      y: r.y + (tab.pos[1] + tab.size[1] / 2) / dpi,
    };
  }, name);
}

function barState(page: Page) {
  return page.evaluate(() => {
    const bar = (window as unknown as BarWindow).__tabBar!;
    return {
      active  : bar.tabs.active?.name,
      dragging: bar.tool !== undefined,
      scroll  : bar.scrollPos,
    };
  });
}

test("every tab bar meets the theme's touch sizes", async ({ page }) => {
  await openMobile(page);
  await propertiesBar(page);
  const sizes = await page.evaluate(() => {
    const bar = (window as unknown as BarWindow).__tabBar!;
    return {
      minHeight: bar.getDefault("TabMinHeight") as number,
      closePad : bar.getDefault("TabCloseHitPadding") as number,
    };
  });
  expect(sizes.minHeight).toBeGreaterThanOrEqual(44);

  const bars = await tabBarRects(page);
  expect(bars.length).toBeGreaterThan(0);
  for (const { bar, tabs } of bars) {
    for (const tab of tabs) {
      expect(tab.h, `${bar} ${tab.name}`).toBeGreaterThanOrEqual(sizes.minHeight);
      if (tab.close) {
        // the X and the padding around it make a target as tall as the tab
        expect(tab.close.h + 2 * sizes.closePad, `${bar} ${tab.name}`).toBeGreaterThanOrEqual(
          sizes.minHeight
        );
      }
    }
  }

  await page.screenshot({ path: process.env.TAB_SHOT ?? "test-results/tabs-phone.png" });
});

test("a tap opens a tab, and a long press starts dragging it", async ({ page }) => {
  await openMobile(page);
  await propertiesBar(page);
  const fingers = await Fingers.on(page);
  expect((await barState(page)).active).toBe("Tool");

  // the Document tab lies past the narrow pane's edge until the bar is scrolled to its end
  await page.evaluate(() => {
    const bar = (window as unknown as BarWindow).__tabBar!;
    bar.setScroll(bar.maxScroll);
  });
  await nextFrames(page);
  const doc = await tabCentre(page, "Document");
  await fingers.press(1, doc);
  await fingers.lift(1);
  await nextFrames(page);
  expect(await barState(page)).toMatchObject({ active: "Document", dragging: false });

  await page.evaluate(() => (window as unknown as BarWindow).__tabBar!.setScroll(0));
  await nextFrames(page);
  const tool = await tabCentre(page, "Tool");
  await fingers.press(1, tool);
  await page.waitForTimeout(700);
  expect(await barState(page)).toMatchObject({ active: "Tool", dragging: true });
  await fingers.lift(1);
  await nextFrames(page);
  expect((await barState(page)).dragging).toBe(false);
});

test("one finger scrolls the Properties tab bar, and opens nothing", async ({ page }) => {
  // a screen narrower than the bar's tabs, since a sheet is the screen's width
  await page.setViewportSize({ width: 160, height: 851 });
  await openMobile(page);
  await propertiesBar(page);
  // the editor gives the bar its width, which is less than its tabs need
  expect(
    await page.evaluate(() => (window as unknown as BarWindow).__tabBar!.maxScroll)
  ).toBeGreaterThan(0);
  const fingers = await Fingers.on(page);
  const start = await tabCentre(page, "Tool");

  await fingers.press(1, start);
  for (let i = 1; i <= 4; i++) {
    await fingers.move({ 1: { x: start.x - i * 10, y: start.y } });
  }
  await fingers.lift(1);
  await nextFrames(page);

  const state = await barState(page);
  expect(state.scroll).toBeGreaterThan(0);
  expect(state).toMatchObject({ active: "Tool", dragging: false });
});
