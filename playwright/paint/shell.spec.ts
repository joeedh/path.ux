import { type Page } from "@playwright/test";
import { expect, test } from "./app";
import { PAINT_PAGE } from "../location";
import { gotoApp } from "./spec_traces";

// The paint app's shell in Chromium: the editors, the main menu, splitting and hotkeys.
// Run `pnpm run build` first, since the page loads paint/dist/app.js

type Area = { constructor: { define(): { areaname: string } } };
type ScreenArea = { area?: Area; pos: number[]; size: number[] };
type PaintWindow = {
  C: {
    screen: {
      sareas: ScreenArea[];
      splitArea(sarea: ScreenArea, t?: number, horiz?: boolean): ScreenArea;
      keymap: unknown[] & { add(hk: unknown): void };
    };
  };
};

async function openApp(page: Page) {
  // the file pickers would open a dialog, so each refuses as a dismissed one does
  await page.addInitScript(() => {
    const dismissed = () => Promise.reject(new DOMException("dismissed", "AbortError"));
    const w = window as unknown as Record<string, unknown>;
    w.showOpenFilePicker = dismissed;
    w.showSaveFilePicker = dismissed;
  });

  await gotoApp(page, PAINT_PAGE);
  await page.waitForFunction(
    () => (window as unknown as Partial<PaintWindow>).C?.screen !== undefined
  );
}

function areaNames(page: Page) {
  return page.evaluate(() =>
    (window as unknown as PaintWindow).C.screen.sareas
      .map((s) => s.area?.constructor.define().areaname)
      .sort()
  );
}

test("the shell holds the menu bar, a canvas, Properties and Layers", async ({ page }) => {
  await openApp(page);

  expect(await areaNames(page)).toEqual([
    "menu",
    "paint_canvas",
    "paint_layers",
    "paint_properties",
  ]);
});

test("the File menu opens and lists its commands", async ({ page }) => {
  await openApp(page);

  await page.locator('dropbox-x[name="File"]').click();

  await expect(page.getByText("Save As", { exact: true })).toBeVisible();
  await expect(page.getByText("Open", { exact: true })).toBeVisible();
});

test("splitting the canvas area makes two canvases", async ({ page }) => {
  await openApp(page);

  await page.evaluate(() => {
    const screen = (window as unknown as PaintWindow).C.screen;
    const canvas = screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    )!;
    screen.splitArea(canvas, 0.5, true);
  });

  const names = await areaNames(page);
  expect(names.filter((name) => name === "paint_canvas").length).toBe(2);
  await expect(page.locator("paint-canvas-view-x")).toHaveCount(2);

  // the data API reaches each canvas by its area id, not only the one the context names; the
  // second canvas gets its own view first, so a lookup that always found one would show
  const views = await page.evaluate(() => {
    type Canvas = Area & {
      _area_id: number;
      zoom: number;
      panX: number;
      panY: number;
      setView(panX: number, panY: number, zoom: number): void;
    };
    const C = (window as unknown as PaintWindow).C as PaintWindow["C"] & {
      api: { getValue(ctx: unknown, path: string): unknown };
    };
    const canvases = C.screen.sareas
      .map((s) => s.area as Canvas | undefined)
      .filter((a) => a?.constructor.define().areaname === "paint_canvas")
      .map((a) => a!);
    canvases[1].setView(canvases[0].panX + 37, canvases[0].panY - 11, canvases[0].zoom * 1.5);

    return canvases.map((a) => ({
      own : [a.zoom, a.panX, a.panY],
      read: ["zoom", "panX", "panY"].map((key) =>
        C.api.getValue(C, `canvases[${a._area_id}].${key}`)
      ),
    }));
  });
  expect(views.length).toBe(2);
  expect(views[0].own).not.toEqual(views[1].own);
  for (const view of views) {
    expect(view.read).toEqual(view.own);
  }
});

test("a matched hotkey stops the browser's own action", async ({ page }) => {
  await openApp(page);

  await page.evaluate(() => {
    const seen: Record<string, boolean> = {};
    (window as unknown as { hotkeySeen: Record<string, boolean> }).hotkeySeen = seen;
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.key !== "Control") {
        seen[e.key.toLowerCase()] = e.defaultPrevented;
      }
    });
  });

  const box = (await page.locator("paint-canvas-view-x").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  // Ctrl+D and Ctrl+A belong to shape mode; with nothing selected both are refused, and the
  // browser's action must still be stopped
  await page.keyboard.press("v");

  for (const key of ["s", "o", "d", "a"]) {
    await page.keyboard.press(`Control+${key.toUpperCase()}`);
  }

  const seen = await page.evaluate(
    () => (window as unknown as { hotkeySeen: Record<string, boolean> }).hotkeySeen
  );
  expect(seen).toEqual({ s: true, o: true, d: true, a: true });
});
