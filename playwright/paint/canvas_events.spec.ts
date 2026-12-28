import { type Page } from "@playwright/test";

import {
  docToPage,
  expect,
  memoryPickers,
  nextFrames,
  openApp,
  test,
  type PaintWindow,
} from "./app";

// What a canvas listens to: the wheel over it, and the window's keys while it is active

type ViewWindow = PaintWindow & {
  C: { api: { execTool(ctx: unknown, path: string): Promise<unknown> } };
  /** How many capturing keyup listeners the window holds, counted as they come and go. */
  __keyupWatchers: number;
};

/** Counts the window's capturing keyup listeners, which a canvas adds while it is active. */
function countKeyupWatchers() {
  const win = window as unknown as ViewWindow;
  win.__keyupWatchers = 0;
  const capturing = (options: unknown) =>
    options === true ||
    (typeof options === "object" && !!(options as { capture?: boolean })?.capture);
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  window.addEventListener = ((type: string, listener: EventListener, options?: unknown) => {
    if (type === "keyup" && capturing(options)) {
      win.__keyupWatchers++;
    }
    add(type, listener, options as AddEventListenerOptions);
  }) as typeof window.addEventListener;
  window.removeEventListener = ((type: string, listener: EventListener, options?: unknown) => {
    if (type === "keyup" && capturing(options)) {
      win.__keyupWatchers--;
    }
    remove(type, listener, options as EventListenerOptions);
  }) as typeof window.removeEventListener;
}

function run(page: Page, path: string) {
  return page.evaluate((path) => {
    const C = (window as unknown as ViewWindow).C;
    return C.api.execTool(C, path).then(() => undefined);
  }, path);
}

function zooms(page: Page) {
  return page.evaluate(() =>
    (window as unknown as PaintWindow).C.screen.sareas
      .map((s) => s.area)
      .filter((a) => a?.constructor.define().areaname === "paint_canvas")
      .map((a) => a!.zoom)
  );
}

test("the wheel zooms the canvas it turns over, not the one last active", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const screen = (window as unknown as PaintWindow).C.screen;
    const canvas = screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    )!;
    screen.splitArea(canvas, 0.5, false);
  });
  await expect.poll(async () => (await zooms(page)).length).toBe(2);
  await nextFrames(page);

  // the first canvas is the active one
  const first = await docToPage(page, 100, 100, 0);
  await page.mouse.move(first.x, first.y);
  await nextFrames(page);
  const before = await zooms(page);

  // a wheel over the second canvas, with no pointer move to make it active first
  await page.evaluate(() => {
    const editors = (window as unknown as PaintWindow).C.screen.sareas
      .map((s) => s.area)
      .filter((a) => a?.constructor.define().areaname === "paint_canvas");
    const canvas = editors[1]!.view.canvas;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY    : -100,
        clientX   : rect.left + rect.width / 2,
        clientY   : rect.top + rect.height / 2,
        bubbles   : true,
        cancelable: true,
      })
    );
  });

  await expect.poll(async () => (await zooms(page))[1]).toBeGreaterThan(before[1]);
  expect((await zooms(page))[0]).toBe(before[0]);
});

test("an open leaves only the new screen's canvas watching the window's keys", async ({ page }) => {
  await page.addInitScript(countKeyupWatchers);
  await page.addInitScript(memoryPickers);
  await openApp(page);
  const canvas = await docToPage(page, 100, 100);
  await page.mouse.move(canvas.x, canvas.y);
  await nextFrames(page);
  const watching = await page.evaluate(() => (window as unknown as ViewWindow).__keyupWatchers);

  await run(page, "app.save()");
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as ViewWindow & { __files: Map<string, Blob> }).__files.size
      )
    )
    .toBe(1);
  await run(page, "app.open()");
  await nextFrames(page);
  const reopened = await docToPage(page, 100, 100);
  await page.mouse.move(reopened.x + 5, reopened.y + 5);
  await nextFrames(page);

  await expect
    .poll(() => page.evaluate(() => (window as unknown as ViewWindow).__keyupWatchers))
    .toBe(watching);
});
