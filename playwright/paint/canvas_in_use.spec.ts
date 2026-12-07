import { type Page } from "@playwright/test";

import { expect, openApp, screenPasses, test } from "./app";
import { canvasViews, commandAt, pointAtCanvas, splitCanvas } from "./uxmodel_canvases";
import { openRows } from "./uxmodel_dom";

// F8: the context's canvas is the canvas in use, the last pressed, wheeled or keyed over. A hover
// does not change it, an update pass does not move it, and it is dropped once closed or replaced

type InUseWindow = {
  C: {
    canvas?: { _area_id: number; closed: boolean };
    screen: {
      sareas: { area?: { _area_id: number } }[];
      collapseArea(sarea: unknown): void;
    };
    state: {
      saveFileSync(objects: undefined, args: object): unknown;
      loadFileSync(data: unknown, args: object): unknown;
    };
  };
};

function contextCanvas(page: Page) {
  return page.evaluate(() => (window as unknown as InUseWindow).C.canvas?._area_id);
}

test("the context's canvas follows a key, a wheel turn and a press, and not a hover", async ({
  page,
}) => {
  await openApp(page);
  await splitCanvas(page);
  const [first, second] = (await canvasViews(page)).map((v) => v.areaId);

  // a key the canvas's own keymap takes
  await pointAtCanvas(page, 1);
  await page.keyboard.press("=");
  expect(await contextCanvas(page)).toBe(second);
  await screenPasses(page);
  expect(await contextCanvas(page)).toBe(second);

  // the pointer passing over the first changes nothing
  await pointAtCanvas(page, 0);
  await screenPasses(page);
  expect(await contextCanvas(page)).toBe(second);

  // a wheel turn the first canvas handled
  await page.mouse.wheel(0, -100);
  await expect.poll(() => contextCanvas(page)).toBe(first);

  // a press on the second canvas's status line, outside its view
  const header = await page.evaluate((id) => {
    const C = (window as unknown as InUseWindow).C;
    const area = C.screen.sareas.find((s) => s.area?._area_id === id)!.area as unknown as Element;
    const rect = area.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.bottom - 6 };
  }, second);
  await page.mouse.click(header.x, header.y);
  expect(await contextCanvas(page)).toBe(second);
});

test("a closed canvas in use, or one a load replaced, leaves the canvas the library names", async ({
  page,
}) => {
  await openApp(page);
  await splitCanvas(page);
  const [first, second] = (await canvasViews(page)).map((v) => v.areaId);
  await pointAtCanvas(page, 1);
  await page.keyboard.press("=");
  expect(await contextCanvas(page)).toBe(second);

  await page.evaluate((id) => {
    const C = (window as unknown as InUseWindow).C;
    C.screen.collapseArea(C.screen.sareas.find((s) => s.area?._area_id === id));
  }, second);
  await screenPasses(page);
  expect(await contextCanvas(page)).toBe(first);

  // a load that brings its own screen replaces every editor
  await page.keyboard.press("Home");
  const before = await contextCanvas(page);
  const after = await page.evaluate(() => {
    const C = (window as unknown as InUseWindow).C;
    C.state.loadFileSync(C.state.saveFileSync(undefined, {}), {});
    return { id: C.canvas?._area_id, closed: C.canvas?.closed };
  });
  await screenPasses(page);
  expect(after.closed).toBe(false);
  expect((await canvasViews(page)).map((v) => v.areaId)).toContain(await contextCanvas(page));
  expect(before).toBe(first);
});

test("with no canvas open, Layers returns the mode's keymap alone (F6)", async ({ page }) => {
  await openApp(page);
  const ids = await page.evaluate(() => {
    type Area = {
      constructor: { define(): { areaname: string } };
      getKeyMaps(): { pathid: string }[];
    };
    type Sarea = { area?: Area; editors: Area[]; switch_editor(cls: unknown): void };
    const C = (window as unknown as { C: { screen: { sareas: Sarea[] } } }).C;
    const named = (name: string) =>
      C.screen.sareas.find((s) => s.area?.constructor.define().areaname === name)!;
    const canvas = named("paint_canvas");
    const before = named("paint_layers")
      .area!.getKeyMaps()
      .map((k) => k.pathid);
    canvas.switch_editor(named("paint_properties").area!.constructor);
    const after = named("paint_layers")
      .area!.getKeyMaps()
      .map((k) => k.pathid);
    return {
      before,
      after,
      left: C.screen.sareas.filter((s) => s.area?.constructor.define().areaname === "paint_canvas")
        .length,
    };
  });
  expect(ids.left).toBe(0);
  expect(ids.before).toEqual(["toolmode.paint", "paint_canvas.keymap"]);
  expect(ids.after).toEqual(["toolmode.paint"]);
});

test("a canvas in use whose area turns to another editor is in use no longer", async ({ page }) => {
  await openApp(page);
  await splitCanvas(page);
  const [first, second] = (await canvasViews(page)).map((v) => v.areaId);
  await pointAtCanvas(page, 0);
  await page.keyboard.press("=");
  expect(await contextCanvas(page)).toBe(first);

  type Canvas = { _area_id: number; zoom: number; constructor: { define(): { areaname: string } } };
  type Sarea = { area?: Canvas; editors: Canvas[]; switch_editor(cls: unknown): void };
  const zooms = () =>
    page.evaluate(
      (ids) => {
        const C = (window as unknown as { C: { screen: { sareas: Sarea[] } } }).C;
        const all = C.screen.sareas.flatMap((s) => s.editors);
        return ids.map((id) => all.find((a) => a._area_id === id)!.zoom);
      },
      [first, second]
    );
  await page.evaluate((id) => {
    const C = (window as unknown as { C: { screen: { sareas: Sarea[] } } }).C;
    const named = (name: string) =>
      C.screen.sareas.find((s) => s.area?.constructor.define().areaname === name)!;
    const sarea = C.screen.sareas.find((s) => s.area?._area_id === id)!;
    sarea.switch_editor(named("paint_properties").area!.constructor);
  }, first);
  await screenPasses(page);
  expect(await contextCanvas(page)).toBe(second);

  // View > Zoom In zooms the canvas on screen, and not the hidden one
  const before = await zooms();
  await page.locator('dropbox-x[name="View"]').click();
  await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);
  const row = await commandAt(page, "view.zoom(dir=1)");
  await page.mouse.click(row.x, row.y);
  await screenPasses(page);
  const after = await zooms();
  expect(after.map((z, i) => z !== before[i])).toEqual([false, true]);
});
