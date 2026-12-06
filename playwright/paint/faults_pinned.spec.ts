import { expect, test, type Page } from "@playwright/test";

import { nextFrames, openApp } from "./app";

// Faults of the paint app's Layers list, pinned as the app behaves today. The step that fixes
// one flips its test. tests/paint/faults_pinned.test.ts pins the ones a unit test can reach

type FaultWindow = {
  C: {
    doc: { activeLayer: number; layers: { id: number; visible: boolean }[] };
    toolstack: { cur: number; length: number };
    api: { execTool(ctx: unknown, path: string): Promise<unknown> };
  };
};

const row = (page: Page, id: number) => page.locator(`paint-layer-list-x [data-layer-id="${id}"]`);

function activeLayer(page: Page) {
  return page.evaluate(() => (window as unknown as FaultWindow).C.doc.activeLayer);
}

function toolstack(page: Page) {
  return page.evaluate(() => {
    const { cur, length } = (window as unknown as FaultWindow).C.toolstack;
    return { cur, length };
  });
}

test("FAULT: the visibility toggle's step has no memory estimate, which the next command logs", async ({
  page,
}) => {
  await openApp(page);
  const logged: string[] = [];
  page.on("console", (message) => logged.push(message.text()));
  const warned = () => logged.filter((text) => text.includes("calcUndoMem: implement me!"));

  // the toggle writes through DataPathSetOp (controller_ops.ts), which keeps ToolOp's
  // calcUndoMem; the tool stack measures the steps it holds before it runs another command,
  // and a second write to the same path folds into the first without running one
  const id = await activeLayer(page);
  await row(page, id).locator('[data-toggle="visible"]').click();
  await nextFrames(page);
  expect(warned()).toEqual([]);
  await row(page, id).locator('[data-toggle="locked"]').click();
  await nextFrames(page);
  expect(warned()).not.toEqual([]);
});

test("FAULT: a press on the active layer's row runs nothing", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const C = (window as unknown as FaultWindow).C;
    return C.api.execTool(C, "layer.add(type='RASTER')");
  });
  await nextFrames(page);
  const active = await activeLayer(page);
  const before = await toolstack(page);

  // layer_list.ts:355 returns before running layer.set_active when the row is already active
  await row(page, active).locator("[data-name]").click();
  await nextFrames(page);
  expect(await toolstack(page)).toEqual(before);
  expect(await activeLayer(page)).toBe(active);
});

test("FAULT: only the name text takes the double-click that renames a layer", async ({ page }) => {
  await openApp(page);
  const id = await activeLayer(page);
  const name = (await row(page, id).locator("[data-name]").boundingBox())!;
  const whole = (await row(page, id).boundingBox())!;

  // the name element is about 17 pixels high, inside a taller row
  expect(Math.min(name.width, name.height)).toBeCloseTo(17, 0);
  expect(whole.height).toBeGreaterThan(name.height + 2);

  // a double-click on the row above the name text starts no rename
  await page.mouse.dblclick(name.x + name.width / 2, whole.y + 1);
  await nextFrames(page);
  await expect(page.locator("paint-layer-list-x input")).toHaveCount(0);
  await page.mouse.dblclick(name.x + name.width / 2, name.y + name.height / 2);
  await expect(page.locator("paint-layer-list-x input")).toHaveCount(1);
});
