import { expect, test, type Page } from "@playwright/test";
import { PAINT_PAGE } from "../location";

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

  await page.goto(PAINT_PAGE);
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
});

test("a matched hotkey stops the browser's own action", async ({ page }) => {
  await openApp(page);

  await page.evaluate(() => {
    const screen = (window as unknown as PaintWindow).C.screen;

    // Ctrl+D and Ctrl+A belong to the shape mode, written later; bind them here
    const HotKey = screen.keymap[0]!.constructor as new (
      key: string,
      mods: string[],
      action: string
    ) => unknown;
    screen.keymap.add(new HotKey("D", ["ctrl"], "app.undo()"));
    screen.keymap.add(new HotKey("A", ["ctrl"], "app.undo()"));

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

  for (const key of ["s", "o", "d", "a"]) {
    await page.keyboard.press(`Control+${key.toUpperCase()}`);
  }

  const seen = await page.evaluate(
    () => (window as unknown as { hotkeySeen: Record<string, boolean> }).hotkeySeen
  );
  expect(seen).toEqual({ s: true, o: true, d: true, a: true });
});
