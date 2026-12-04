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

  // several dabs on one spot cover the same pixels, so count the points the stroke placed
  const points = await page.evaluate(() => {
    const op = (window as unknown as { C: { toolstack: unknown[] } }).C.toolstack[0] as {
      inputs: { points: { getValue(): number[] } };
    };
    return op.inputs.points.getValue().length;
  });
  expect(points).toBe(2);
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

test("releasing Space before the button still ends the pan, and the next drag paints", async ({
  page,
}) => {
  await openApp(page);

  const start = await docToPage(page, 400, 400);
  await page.mouse.move(start.x, start.y);
  await page.keyboard.down("Space");
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) {
    await page.mouse.move(start.x + i * 20, start.y);
  }
  // Space goes up while the pan is still running, so the pan swallows the key-up
  await page.keyboard.up("Space");
  await page.mouse.up();
  expect(await paintedPixels(page)).toBe(0);

  await drag(page, await docToPage(page, 100, 100), await docToPage(page, 300, 100));
  expect(await paintedPixels(page)).toBeGreaterThan(0);
});

test("a window blur while Space is held does not leave the next drag panning", async ({ page }) => {
  await openApp(page);

  const over = await docToPage(page, 400, 400);
  await page.mouse.move(over.x, over.y);
  await page.keyboard.down("Space");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));

  await drag(page, await docToPage(page, 100, 100), await docToPage(page, 300, 100));
  expect(await paintedPixels(page)).toBeGreaterThan(0);
  await page.keyboard.up("Space");
});

test("the wheel zooms through view.zoom about the point under the pointer", async ({ page }) => {
  await openApp(page);

  const at = await docToPage(page, 300, 200);
  await page.mouse.move(at.x, at.y);
  const zoomBefore = await page.evaluate(
    () =>
      (window as unknown as PaintWindow).C.screen.sareas.find(
        (s) => s.area?.constructor.define().areaname === "paint_canvas"
      )!.area!.zoom
  );

  await page.mouse.wheel(0, -100);
  await nextFrames(page);

  const zoomAfter = await page.evaluate(
    () =>
      (window as unknown as PaintWindow).C.screen.sareas.find(
        (s) => s.area?.constructor.define().areaname === "paint_canvas"
      )!.area!.zoom
  );
  expect(zoomAfter).toBeGreaterThan(zoomBefore);

  // the document point that was under the pointer is under it still
  const still = await docToPage(page, 300, 200);
  expect(still.x).toBeCloseTo(at.x, 0);
  expect(still.y).toBeCloseTo(at.y, 0);
});
