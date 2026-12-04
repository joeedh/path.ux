import { expect, test, type Page } from "@playwright/test";
import { PAINT_PAGE } from "../location";

// The canvas in Chromium: painting, undo, a single dab, two views of one document, and
// panning with Space held. Run `pnpm run build` first, since the page loads paint/dist/app.js

type CanvasEditorLike = {
  panX: number;
  panY: number;
  zoom: number;
  view: { canvas: HTMLCanvasElement };
  constructor: { define(): { areaname: string } };
};
type ScreenAreaLike = { area?: CanvasEditorLike };
type PaintWindow = {
  C: {
    doc: { active: { pixels: Uint8ClampedArray } };
    toolstack: { cur: number; length: number };
    screen: {
      sareas: ScreenAreaLike[];
      splitArea(sarea: ScreenAreaLike, t?: number, horiz?: boolean): ScreenAreaLike;
    };
  };
};

async function openApp(page: Page) {
  await page.goto(PAINT_PAGE);
  await page.waitForFunction(() => {
    const C = (window as unknown as Partial<PaintWindow>).C;
    return C?.screen?.sareas.some((s) => s.area?.view?.canvas.width);
  });
  await nextFrames(page);
}

/** Waits for two animation frames, so the frame loop has drawn what changed. */
function nextFrames(page: Page) {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );
}

/** The page position of a document point in the n-th canvas. */
async function docToPage(page: Page, x: number, y: number, n = 0) {
  return page.evaluate(
    ({ x, y, n }) => {
      const C = (window as unknown as PaintWindow).C;
      const editor = C.screen.sareas
        .map((s) => s.area)
        .filter((a) => a?.constructor.define().areaname === "paint_canvas")[n]!;
      const rect = editor.view.canvas.getBoundingClientRect();
      return {
        x: rect.left + editor.panX + x * editor.zoom,
        y: rect.top + editor.panY + y * editor.zoom,
      };
    },
    { x, y, n }
  );
}

/** How many pixels of the active layer are not fully transparent. */
function paintedPixels(page: Page) {
  return page.evaluate(() => {
    const pixels = (window as unknown as PaintWindow).C.doc.active.pixels;
    let n = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] > 0) {
        n++;
      }
    }
    return n;
  });
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
  }
  await page.mouse.up();
}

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
