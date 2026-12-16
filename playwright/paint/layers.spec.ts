import { type Page } from "@playwright/test";

import { docToPage, drag, expect, nextFrames, openApp, test } from "./app";
import { brushField } from "./uxmodel_dom";

// The Properties and Layers editors in Chromium: the radius slider, a layer's visibility
// toggle, renaming, and the layer buttons. Run `pnpm run build` first

type LayersWindow = {
  C: {
    doc: {
      activeLayer: number;
      layers: { id: number; name: string; visible: boolean; pixels: Uint8ClampedArray }[];
      width: number;
    };
    tools: { brush: { radius: number } };
    toolstack: { undo(): Promise<void> };
  };
};

/** How many rows of the active layer a horizontal stroke covers in document column `x`. */
function strokeHeight(page: Page, x: number) {
  return page.evaluate((x) => {
    const doc = (window as unknown as LayersWindow).C.doc;
    const layer = doc.layers.find((l) => l.id === doc.activeLayer)!;
    let n = 0;
    for (let y = 0; y < layer.pixels.length / 4 / doc.width; y++) {
      if (layer.pixels[(y * doc.width + x) * 4 + 3] > 0) {
        n++;
      }
    }
    return n;
  }, x);
}

/** The colour the canvas shows at a document point, read back from the view's own canvas. */
function shownAt(page: Page, x: number, y: number) {
  return page.evaluate(
    ({ x, y }) => {
      type View = { panX: number; panY: number; zoom: number; view: { canvas: HTMLCanvasElement } };
      const C = (window as unknown as { C: { screen: { sareas: { area?: View }[] } } }).C;
      const editor = C.screen.sareas.map((s) => s.area).find((a) => a?.view)!;
      const dpi = editor.view.canvas.width / editor.view.canvas.getBoundingClientRect().width;
      const px = (editor.panX + x * editor.zoom) * dpi;
      const py = (editor.panY + y * editor.zoom) * dpi;
      return Array.from(editor.view.canvas.getContext("2d")!.getImageData(px, py, 1, 1).data);
    },
    { x, y }
  );
}

function layers(page: Page) {
  return page.evaluate(() =>
    (window as unknown as LayersWindow).C.doc.layers.map((l) => ({
      id     : l.id,
      name   : l.name,
      visible: l.visible,
    }))
  );
}

const row = (page: Page, id: number) => page.locator(`paint-layer-list-x [data-layer-id="${id}"]`);

test("dragging the radius slider right gives a wider stroke", async ({ page }) => {
  await openApp(page);

  await drag(page, await docToPage(page, 100, 200), await docToPage(page, 500, 200));
  const before = await strokeHeight(page, 300);
  await page.evaluate(() => (window as unknown as LayersWindow).C.toolstack.undo());

  const slider = page.locator(`numslider-x[datapath="${await brushField(page, "radius")}"]`);
  const box = (await slider.boundingBox())!;
  await drag(
    page,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { x: box.x + box.width / 2 + 120, y: box.y + box.height / 2 }
  );
  const radius = await page.evaluate(
    () => (window as unknown as LayersWindow).C.tools.brush.radius
  );
  expect(radius).toBeGreaterThan(12);

  await drag(page, await docToPage(page, 100, 200), await docToPage(page, 500, 200));
  expect(await strokeHeight(page, 300)).toBeGreaterThan(before);
});

test("hiding a layer takes its paint off the canvas, and Ctrl+Z puts it back", async ({ page }) => {
  await openApp(page);

  await drag(page, await docToPage(page, 100, 200), await docToPage(page, 500, 200));
  await nextFrames(page);
  const painted = await shownAt(page, 300, 200);

  const id = (await layers(page))[0].id;
  await row(page, id).locator('[data-toggle="visible"]').click();
  await nextFrames(page);
  expect((await layers(page))[0].visible).toBe(false);
  expect(await shownAt(page, 300, 200)).not.toEqual(painted);

  await page.keyboard.press("Control+z");
  await nextFrames(page);
  expect((await layers(page))[0].visible).toBe(true);
  expect(await shownAt(page, 300, 200)).toEqual(painted);
});

test("double-clicking a layer's name renames it, and Escape leaves it as it was", async ({
  page,
}) => {
  await openApp(page);
  const id = (await layers(page))[0].id;

  await row(page, id).locator("[data-name]").dblclick();
  const input = page.locator("paint-layer-list-x input");
  await input.fill("Sky");
  await input.press("Enter");
  await expect.poll(async () => (await layers(page))[0].name).toBe("Sky");

  await row(page, id).locator("[data-name]").dblclick();
  await input.fill("Ground");
  await input.press("Escape");
  await nextFrames(page);
  expect((await layers(page))[0].name).toBe("Sky");
});

test("the Raster button adds a layer above, and clicking a row makes it active", async ({
  page,
}) => {
  await openApp(page);
  const [first] = await layers(page);

  await page.locator('paint-layers-editor-x button-x[name="Raster"]').click();
  await expect.poll(async () => (await layers(page)).length).toBe(2);

  const active = () => page.evaluate(() => (window as unknown as LayersWindow).C.doc.activeLayer);
  expect(await active()).not.toBe(first.id);
  await expect(row(page, await active())).toHaveAttribute("aria-selected", "true");

  await row(page, first.id).click();
  await expect.poll(active).toBe(first.id);
  await expect(row(page, first.id)).toHaveAttribute("aria-selected", "true");
});

test("the paint mode's keys work with the pointer over the Layers editor", async ({ page }) => {
  await openApp(page);
  const box = (await page.locator("paint-layer-list-x").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 5);

  const radius = () =>
    page.evaluate(() => (window as unknown as LayersWindow).C.tools.brush.radius);
  const before = await radius();
  await page.keyboard.press("]");
  await expect.poll(radius).toBeGreaterThan(before);
});

test("Ctrl+Shift+N adds a raster layer", async ({ page }) => {
  await openApp(page);
  const at = await docToPage(page, 300, 200);
  await page.mouse.move(at.x, at.y);

  await page.keyboard.press("Control+Shift+N");
  await expect.poll(async () => (await layers(page)).length).toBe(2);
});

test("a refused tool button is drawn disabled, names its reason and runs nothing (F1)", async ({
  page,
}) => {
  await openApp(page);

  const button = page.locator('paint-layers-editor-x button-x[title*="Delete the active layer"]');
  await expect(button).toHaveAttribute("title", /^The last layer cannot be deleted\./);
  expect(await button.evaluate((el) => (el as unknown as { disabled: boolean }).disabled)).toBe(
    true
  );

  await button.click();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  expect(
    await page.evaluate(
      () => (window as unknown as { C: { state: { lastRefusal: string } } }).C.state.lastRefusal
    )
  ).toBe("");
  expect((await layers(page)).length).toBe(1);

  // a second layer lets the command run, and the button follows at once
  const at = await docToPage(page, 300, 200);
  await page.mouse.move(at.x, at.y);
  await page.keyboard.press("Control+Shift+N");
  await expect
    .poll(() => button.evaluate((el) => (el as unknown as { disabled: boolean }).disabled))
    .toBe(false);
});

// J55: the refusal leaves the status line after the app state's delay, here shortened from 4 s;
// page.clock is not used, since it would stall the path-watch flush and the screen's updates
test("J55: a refusal clears from the status line after the delay", async ({ page }) => {
  await openApp(page);
  type StatusWindow = {
    C: {
      state: { refusalTimeout: number; lastRefusal: string; showRefusal(reason: string): void };
      canvas: { status?: { refusal?: Element } };
    };
  };
  const shown = () =>
    page.evaluate(() => {
      const label = (window as unknown as StatusWindow).C.canvas.status?.refusal;
      return label?.shadowRoot?.textContent ?? label?.textContent ?? "";
    });
  const show = (timeout: number) =>
    page.evaluate((timeout) => {
      const { state } = (window as unknown as StatusWindow).C;
      state.refusalTimeout = timeout;
      state.showRefusal("The last layer cannot be deleted.");
    }, timeout);
  // shown with no timeout first, so a slow page cannot clear it before the label is read
  await show(Infinity);
  await expect.poll(shown).toContain("The last layer cannot be deleted.");
  // a second refusal starts the timer again, now with the short delay
  await show(200);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as StatusWindow).C.state.lastRefusal))
    .toBe("");
  await expect.poll(shown).not.toContain("The last layer cannot be deleted.");
});
