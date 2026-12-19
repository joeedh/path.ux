import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, nextFrames, screenPasses, test } from "./app";
import { touchScreen } from "./gestures";
import { gotoApp } from "./spec_traces";

// Stage 1 of the touch shell plan: a scroll that a finger starts on a library button scrolls the
// column it is in, and the button does not run. Run `pnpm run build` first

test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

type ProbeWindow = {
  C: {
    screen: {
      sareas: {
        area?: {
          container: ProbeContainer;
          constructor: { define(): { areaname: string } };
        };
      }[];
    };
    api: { execTool(ctx: unknown, tool: unknown): Promise<unknown> };
  };
  __probeColumn?: HTMLElement;
  __toolsRun?: number;
};
type ProbeContainer = {
  col(): ProbeContainer & HTMLElement & { flushUpdate(): void };
  tool(path: string): HTMLElement;
  menu(title: string, template: string[]): HTMLElement;
};

/** Builds a column of zoom buttons, or of menus of them, too tall for its box, in the phone's top bar. */
async function buildColumn(page: Page, kind: "tool" | "menu" = "tool") {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForFunction(() => {
    const C = (window as unknown as Partial<ProbeWindow>).C;
    return C?.screen?.sareas.some(
      (s) => s.area?.constructor.define().areaname === "paint_phone_top_bar"
    );
  });
  await nextFrames(page);
  return page.evaluate((kind) => {
    const win = window as unknown as ProbeWindow;
    const bar = win.C.screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_phone_top_bar"
    )!.area!;
    const col = bar.container.col();
    // fixed over the page, so the probe is the same whatever the layout around it
    Object.assign(col.style, {
      position  : "fixed",
      left      : "40px",
      top       : "120px",
      width     : "200px",
      height    : "240px",
      overflowY : "auto",
      zIndex    : "100000",
      background: "white",
    });
    for (let i = 0; i < 20; i++) {
      if (kind === "menu") {
        col.menu(`Menu ${i}`, ["view.zoom(dir=1)"]);
      } else {
        col.tool("view.zoom(dir=1)");
      }
    }
    // an area is a containing block (contain: layout), so the column leaves it for the page
    document.body.appendChild(col);
    // the screen's update pass no longer reaches it, and a tool button enables in its update
    const tick = () => {
      if (col.isConnected) {
        col.flushUpdate();
        requestAnimationFrame(tick);
      }
    };
    tick();
    win.__probeColumn = col;
    win.__toolsRun = 0;
    const api = win.C.api;
    const exec = api.execTool.bind(api);
    api.execTool = (ctx, tool) => {
      win.__toolsRun!++;
      return exec(ctx, tool);
    };
  }, kind);
}

/** The centre of the n-th button in the column, on the page. */
function buttonCentre(page: Page, n: number) {
  return page.evaluate((n) => {
    const col = (window as unknown as ProbeWindow).__probeColumn!;
    const buttons = [...col.shadowRoot!.querySelectorAll("*")].filter(
      (el) => el.tagName.startsWith("BUTTON-X") || el.tagName.startsWith("DROPBOX-X")
    );
    const r = buttons[n].getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, n);
}

function scrollTop(page: Page) {
  return page.evaluate(() => (window as unknown as ProbeWindow).__probeColumn!.scrollTop);
}

/** How many of the column's menus are open. */
function menusOpen(page: Page) {
  return page.evaluate(() => {
    const col = (window as unknown as ProbeWindow).__probeColumn!;
    return [...col.shadowRoot!.querySelectorAll("*")].filter(
      (el) => (el as Element & { _menu?: unknown })._menu !== undefined
    ).length;
  });
}

/** How many tools the app's api has been asked to run since the column was built. */
function toolsRun(page: Page) {
  return page.evaluate(() => (window as unknown as ProbeWindow).__toolsRun ?? 0);
}

test("a finger dragged up from a button scrolls its column and runs nothing", async ({ page }) => {
  await buildColumn(page);
  await screenPasses(page);
  expect(await scrollTop(page)).toBe(0);

  const touch = await touchScreen(page);
  const { x, y } = await buttonCentre(page, 7);
  await touch.start({ x, y });
  for (let i = 1; i <= 10; i++) {
    await touch.move({ x, y: y - i * 15 });
    await nextFrames(page);
  }
  await touch.end();
  await screenPasses(page);

  expect(await scrollTop(page)).toBeGreaterThan(40);
  expect(await toolsRun(page)).toBe(0);
});

test("a tap on a button in the column still runs it", async ({ page }) => {
  await buildColumn(page);
  await screenPasses(page);

  const { x, y } = await buttonCentre(page, 1);
  await page.touchscreen.tap(x, y);
  await screenPasses(page);

  expect(await toolsRun(page)).toBe(1);
});

// L7, a press arms and a release acts: a menu opens at the release of a finger, and not at all
// for one that moves off to scroll
test("a finger dragged up from a menu button scrolls its column and opens nothing", async ({
  page,
}) => {
  await buildColumn(page, "menu");
  await screenPasses(page);

  const touch = await touchScreen(page);
  const { x, y } = await buttonCentre(page, 7);
  await touch.start({ x, y });
  await nextFrames(page);
  expect(await menusOpen(page)).toBe(0);
  for (let i = 1; i <= 10; i++) {
    await touch.move({ x, y: y - i * 15 });
    await nextFrames(page);
  }
  await touch.end();
  await screenPasses(page);

  expect(await scrollTop(page)).toBeGreaterThan(40);
  expect(await menusOpen(page)).toBe(0);
});

test("a tap on a menu button opens its menu", async ({ page }) => {
  await buildColumn(page, "menu");
  await screenPasses(page);

  const { x, y } = await buttonCentre(page, 1);
  await page.touchscreen.tap(x, y);
  await expect.poll(() => menusOpen(page)).toBe(1);
});

test("a mouse opens a menu at the press, as before", async ({ page }) => {
  await buildColumn(page, "menu");
  await screenPasses(page);

  const { x, y } = await buttonCentre(page, 1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect.poll(() => menusOpen(page)).toBe(1);
  await page.mouse.up();
});
