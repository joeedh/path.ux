import { expect, test } from "@playwright/test";

import { docToPage, drag, nextFrames, openApp, paintedPixels, type PaintWindow } from "./app";

// The canvas in Chromium: painting, undo, a single dab, two views of one document, and
// panning with Space held. Run `pnpm run build` first, since the page loads paint/dist/app.js

test("a drag paints, and Ctrl+Z takes the stroke back", async ({ page }) => {
  await openApp(page);

  await drag(page, await docToPage(page, 100, 100), await docToPage(page, 600, 300));
  expect(await paintedPixels(page)).toBeGreaterThan(1000);

  await page.keyboard.press("Control+z");
  await expect.poll(() => paintedPixels(page)).toBe(0);
});

test("a click without movement leaves one dab", async ({ page }) => {
  await openApp(page);

  const p = await docToPage(page, 200, 200);
  await page.mouse.click(p.x, p.y);

  // the default brush has a radius of 12, so one dab covers about pi * 12 * 12 pixels
  const n = await paintedPixels(page);
  expect(n).toBeGreaterThan(300);
  expect(n).toBeLessThan(26 * 26);
  expect(await page.evaluate(() => (window as unknown as PaintWindow).C.toolstack.length)).toBe(1);
});

test("a stroke in one canvas is drawn in a second", async ({ page }) => {
  await openApp(page);

  await page.evaluate(() => {
    const C = (window as unknown as PaintWindow).C;
    const sarea = C.screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    )!;
    C.screen.splitArea(sarea, 0.5, false);
  });
  await page.waitForFunction(
    () =>
      (window as unknown as PaintWindow).C.screen.sareas.filter(
        (s) =>
          s.area?.constructor.define().areaname === "paint_canvas" && s.area.view.canvas.width > 1
      ).length === 2
  );
  await nextFrames(page);

  await drag(page, await docToPage(page, 300, 380), await docToPage(page, 700, 380));
  await nextFrames(page);

  // read the second canvas's backing store at the middle of the stroke
  const shade = await page.evaluate(() => {
    const C = (window as unknown as PaintWindow).C;
    const editor = C.screen.sareas
      .map((s) => s.area)
      .filter((a) => a?.constructor.define().areaname === "paint_canvas")[1]!;
    const canvas = editor.view.canvas;
    const scale = canvas.width / canvas.getBoundingClientRect().width;
    const x = (editor.panX + 500 * editor.zoom) * scale;
    const y = (editor.panY + 380 * editor.zoom) * scale;
    return Array.from(canvas.getContext("2d")!.getImageData(x, y, 1, 1).data);
  });

  // the default brush is near black on a white background
  expect(shade[0]).toBeLessThan(80);
});

test("holding Space pans instead of painting, and releasing it paints again", async ({ page }) => {
  await openApp(page);

  const start = await docToPage(page, 400, 400);
  await page.mouse.move(start.x, start.y);
  const panBefore = await page.evaluate(() => {
    const editor = (window as unknown as PaintWindow).C.screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    )!.area!;
    return [editor.panX, editor.panY];
  });

  await page.keyboard.down("Space");
  await drag(page, start, { x: start.x + 120, y: start.y + 60 });
  await page.keyboard.up("Space");

  const panAfter = await page.evaluate(() => {
    const editor = (window as unknown as PaintWindow).C.screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    )!.area!;
    return [editor.panX, editor.panY];
  });

  expect(panAfter[0] - panBefore[0]).toBeCloseTo(120, 0);
  expect(panAfter[1] - panBefore[1]).toBeCloseTo(60, 0);
  expect(await paintedPixels(page)).toBe(0);

  await drag(page, await docToPage(page, 100, 100), await docToPage(page, 300, 100));
  expect(await paintedPixels(page)).toBeGreaterThan(0);
});
