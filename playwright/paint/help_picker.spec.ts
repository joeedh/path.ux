import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, nextFrames, test } from "./app";
import { Fingers } from "./gestures";
import { gotoApp } from "./spec_traces";
import { openPhoneSheet } from "./phone_sheet_open";

// stage 5.5: the help picker on a phone. A finger on a control raises its help above the finger,
// inside the screen; a cancelled finger closes the tip and leaves the picker running

test.use({ viewport: { width: 393, height: 851 }, hasTouch: true, isMobile: true });

type PickerWindow = {
  C: { screen: { hintPickerTool(): void; sareas: unknown[] } };
};

async function openMobile(page: Page) {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForFunction(() => (window as unknown as Partial<PickerWindow>).C?.screen?.sareas);
  await nextFrames(page);
  // the controls the picker is tried on are in the Properties sheet
  await openPhoneSheet(page, "properties");
}

// the centre of the first control with a description, searched through shadow roots
function describedControl(page: Page) {
  return page.evaluate(() => {
    const walk = (root: Document | ShadowRoot): HTMLElement | undefined => {
      for (const el of root.querySelectorAll<HTMLElement>("*")) {
        const r = el.getBoundingClientRect();
        if (el.title && r.width > 0 && r.top > 120 && r.bottom < innerHeight - 40) {
          return el;
        }
        const inner = el.shadowRoot && walk(el.shadowRoot);
        if (inner) {
          return inner;
        }
      }
      return undefined;
    };
    const el = walk(document)!;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

function tip(page: Page) {
  return page.evaluate(() => {
    const find = (root: Document | ShadowRoot): Element | undefined => {
      for (const el of root.querySelectorAll("*")) {
        if (el.tagName.toLowerCase() === "tool-tip-x") {
          return el;
        }
        const inner = el.shadowRoot && find(el.shadowRoot);
        if (inner) {
          return inner;
        }
      }
      return undefined;
    };
    const r = find(document)?.getBoundingClientRect();
    return r && { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  });
}

test("a finger on a control raises its help above the finger, inside the screen", async ({
  page,
}) => {
  await openMobile(page);
  const at = await describedControl(page);
  const fingers = await Fingers.on(page);
  await page.evaluate(() => (window as unknown as PickerWindow).C.screen.hintPickerTool());

  await fingers.press(1, at);
  await nextFrames(page);
  const shown = await tip(page);
  expect(shown).toBeDefined();
  expect(shown!.bottom).toBeLessThan(at.y);
  expect(shown!.left).toBeGreaterThanOrEqual(0);
  expect(shown!.right).toBeLessThanOrEqual(393);
  await page.screenshot({ path: "test-results/help-picker-mobile.png" });

  await fingers.cancel();
  await nextFrames(page);
  expect(await tip(page)).toBeUndefined();

  // the picker is still running: the next press raises the tip again
  await fingers.press(2, at);
  await nextFrames(page);
  expect(await tip(page)).toBeDefined();
});
