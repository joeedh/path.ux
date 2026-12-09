import { type Page } from "@playwright/test";

import { docToPage, drag, expect, nextFrames, openApp, test } from "./app";
import { otherBrushRowAt } from "./uxmodel_dom";

// Shape mode end to end: drawing, selecting by click and by box, moving, the Layers
// editor's shape rows, and the mode's controls in the header. Run `pnpm run build` first

type ShapeWindow = {
  C: {
    doc: {
      activeLayer: number;
      selection: number[];
      activeShape: number;
      allShapes: { id: number; x1: number; y1: number; x2: number; y2: number }[];
      layers: { id: number }[];
    };
    tools: { mode: number; activeBrush: number; brushes: { id: number }[] };
    api: { execTool(ctx: unknown, path: string): Promise<unknown> };
    screen: { sareas: { area?: CanvasArea }[] };
  };
};

type CanvasArea = HTMLElement & {
  view?: { canvas: HTMLCanvasElement };
  constructor: { define(): { areaname: string } };
};

/** The first canvas editor, found through the screen: it sits inside the screen's shadow root. */
function canvasEditor(): CanvasArea {
  return (window as unknown as ShapeWindow).C.screen.sareas
    .map((s) => s.area)
    .find((a) => a?.constructor.define().areaname === "paint_canvas")!;
}

function state(page: Page) {
  return page.evaluate(() => {
    const doc = (window as unknown as ShapeWindow).C.doc;
    return {
      selection: doc.selection.slice(),
      active   : doc.activeShape,
      shapes   : doc.allShapes.map(({ id, x1, y1, x2, y2 }) => ({ id, x1, y1, x2, y2 })),
    };
  });
}

/** Adds a vector layer and turns shape mode on, with the pointer over the canvas. */
async function shapeMode(page: Page) {
  await openApp(page);
  await page.evaluate(() => {
    const C = (window as unknown as ShapeWindow).C;
    return C.api.execTool(C, "layer.add(type='VECTOR')");
  });

  const center = await docToPage(page, 512, 384);
  await page.mouse.move(center.x, center.y);
  await page.keyboard.press("v");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as ShapeWindow).C.tools.mode))
    .toBe(1);

  // the mode's controls are built into the header; let them settle before measuring
  await expect.poll(() => headerHasShapeTools(page)).toBe(true);
  await nextFrames(page);
}

/** The colour of a canvas pixel at a page position, read from the backing store. */
function pixelAt(page: Page, at: { x: number; y: number }) {
  return page.evaluate(
    ({ at, find }) => {
      const canvas = (new Function(`return (${find})()`)() as CanvasArea).view!.canvas;
      const rect = canvas.getBoundingClientRect();
      const dpi = canvas.width / rect.width;
      const px = canvas
        .getContext("2d")!
        .getImageData(
          Math.round((at.x - rect.left) * dpi),
          Math.round((at.y - rect.top) * dpi),
          1,
          1
        ).data;
      return Array.from(px);
    },
    { at, find: canvasEditor.toString() }
  );
}

/** Whether the canvas header holds the shape tool strip. */
function headerHasShapeTools(page: Page) {
  return page.evaluate((findEditor) => {
    const find = (root: Element | ShadowRoot): boolean => {
      if (root instanceof Element && root.shadowRoot && find(root.shadowRoot)) {
        return true;
      }
      for (const el of Array.from(root.querySelectorAll("*"))) {
        if (el.getAttribute("datapath")?.startsWith("tools.shapeTool[")) {
          return true;
        }
        if (el.shadowRoot && find(el.shadowRoot)) {
          return true;
        }
      }
      return false;
    };
    return find(new Function(`return (${findEditor})()`)() as CanvasArea);
  }, canvasEditor.toString());
}

/** The fill behind the mode switch: the first opaque background above its icon. */
function headerFill(page: Page) {
  return page.evaluate((findEditor) => {
    const find = (root: Element | ShadowRoot): Element | undefined => {
      if (root instanceof Element && root.shadowRoot) {
        const inside = find(root.shadowRoot);
        if (inside) {
          return inside;
        }
      }
      for (const el of Array.from(root.querySelectorAll("*"))) {
        if (el.getAttribute("datapath") === "tools.mode[PAINT]") {
          return el;
        }
        const inside = el.shadowRoot && find(el.shadowRoot);
        if (inside) {
          return inside;
        }
      }
      return undefined;
    };

    let el: Element | undefined = find(new Function(`return (${findEditor})()`)() as CanvasArea);
    while (el) {
      const bg = getComputedStyle(el).backgroundColor;
      if (bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent" && el.tagName !== "ICONCHECK-X") {
        return bg;
      }
      el = el.parentElement ?? ((el.getRootNode() as ShadowRoot).host as Element | undefined);
    }
    return undefined;
  }, canvasEditor.toString());
}

const shapeRow = (page: Page, id: number) =>
  page.locator(`paint-layer-list-x [data-shape-id="${id}"]`);

test("draw, select by click and by box, move, and delete from the Layers editor", async ({
  page,
}) => {
  await shapeMode(page);

  // drag out a rectangle
  await page.keyboard.press("r");
  await drag(page, await docToPage(page, 100, 100), await docToPage(page, 300, 250));
  await expect.poll(async () => (await state(page)).shapes.length).toBe(1);
  const [rect] = (await state(page)).shapes;
  expect(rect.x1).toBeCloseTo(100, 0);
  expect(rect.y2).toBeCloseTo(250, 0);
  expect((await state(page)).selection).toEqual([rect.id]);

  // a click on empty canvas clears the selection, and a click on the shape selects it
  await page.keyboard.press("s");
  const empty = await docToPage(page, 600, 600);
  await page.mouse.click(empty.x, empty.y);
  await expect.poll(async () => (await state(page)).selection).toEqual([]);
  const inside = await docToPage(page, 200, 170);
  await page.mouse.click(inside.x, inside.y);
  await expect.poll(async () => (await state(page)).selection).toEqual([rect.id]);

  // a box over its corner selects it again
  await page.mouse.click(empty.x, empty.y);
  await expect.poll(async () => (await state(page)).selection).toEqual([]);
  await drag(page, await docToPage(page, 60, 60), await docToPage(page, 130, 130));
  await expect.poll(async () => (await state(page)).selection).toEqual([rect.id]);

  // move it, which leaves its row marked in the Layers editor
  await drag(page, await docToPage(page, 200, 170), await docToPage(page, 250, 200));
  await expect.poll(async () => (await state(page)).shapes[0].x1).toBeCloseTo(150, 0);
  await expect(shapeRow(page, rect.id)).toHaveAttribute("aria-selected", "true");

  // a second shape, then the first chosen from the Layers editor shows its handles on the canvas
  await page.keyboard.press("e");
  await drag(page, await docToPage(page, 500, 400), await docToPage(page, 700, 550));
  await expect.poll(async () => (await state(page)).shapes.length).toBe(2);
  const ellipse = (await state(page)).shapes[1];
  await expect(shapeRow(page, rect.id)).toHaveAttribute("aria-selected", "false");

  const moved = (await state(page)).shapes[0];
  const corner = await docToPage(page, moved.x1, moved.y1);
  const handle = { x: corner.x - 2, y: corner.y - 2 };
  await nextFrames(page);
  const before = await pixelAt(page, handle);

  await shapeRow(page, rect.id).click();
  await expect.poll(async () => (await state(page)).selection).toEqual([rect.id]);
  await expect(shapeRow(page, rect.id)).toHaveAttribute("aria-selected", "true");
  await expect(shapeRow(page, ellipse.id)).toHaveAttribute("aria-selected", "false");
  await nextFrames(page);
  expect(await pixelAt(page, handle)).not.toEqual(before);

  // Delete with the pointer over the Layers editor
  const list = (await page.locator("paint-layer-list-x").boundingBox())!;
  await page.mouse.move(list.x + list.width / 2, list.y + list.height - 4);
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await state(page)).shapes.map((s) => s.id)).toEqual([ellipse.id]);
  await expect(shapeRow(page, rect.id)).toHaveCount(0);
});

test("Alt+A selects nothing, Ctrl+A everything", async ({ page }) => {
  await shapeMode(page);
  await page.keyboard.press("r");
  await drag(page, await docToPage(page, 100, 100), await docToPage(page, 200, 200));
  await drag(page, await docToPage(page, 300, 100), await docToPage(page, 400, 200));
  await expect.poll(async () => (await state(page)).shapes.length).toBe(2);

  await page.keyboard.press("Alt+a");
  await expect.poll(async () => (await state(page)).selection).toEqual([]);

  await page.keyboard.press("Control+a");
  await expect.poll(async () => (await state(page)).selection.length).toBe(2);
});

test("leaving paint mode and coming back keeps the brush, and drops the shape tools", async ({
  page,
}) => {
  await openApp(page);
  // a brush other than the first, so keeping it is not an accident of the default; chosen with a
  // click on its row, so that a recording sees an input make the change
  const other = await otherBrushRowAt(page);
  await page.mouse.click(other.x, other.y);
  await nextFrames(page);
  const brush = await page.evaluate(() => (window as unknown as ShapeWindow).C.tools.activeBrush);
  expect(brush).not.toBe(
    await page.evaluate(() => (window as unknown as ShapeWindow).C.tools.brushes[0].id)
  );
  const center = await docToPage(page, 512, 384);
  await page.mouse.move(center.x, center.y);
  expect(await headerHasShapeTools(page)).toBe(false);
  const fill = await headerFill(page);
  expect(fill).toBeDefined();

  await page.keyboard.press("v");
  await expect.poll(() => headerHasShapeTools(page)).toBe(true);

  await page.keyboard.press("b");
  await expect.poll(() => headerHasShapeTools(page)).toBe(false);
  expect(await page.evaluate(() => (window as unknown as ShapeWindow).C.tools.activeBrush)).toBe(
    brush
  );
  expect(await page.evaluate(() => (window as unknown as ShapeWindow).C.tools.mode)).toBe(0);

  // the rebuilt header keeps its fill
  expect(await headerFill(page)).toBe(fill);
});
