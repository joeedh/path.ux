import type { Locator, Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { docToPage, expect, screenPasses, test } from "./app";
import { gotoApp } from "./spec_traces";

// Stage 7 of the touch shell: with shapes selected the context row turns into an action bar, and
// More opens the rest of the commands over the bars. Run `pnpm run build` first

test.use({
  viewport   : { width: 393, height: 727 },
  hasTouch   : true,
  isMobile   : true,
  permissions: ["clipboard-read", "clipboard-write"],
});

type PaintWindow = {
  C: {
    doc: {
      selection: number[];
      activeLayer: number;
      allShapes: { id: number; x1: number; y1: number }[];
      layers: { revision: number }[];
    };
    api: {
      execTool(ctx: unknown, path: string): Promise<unknown>;
      setValue(ctx: unknown, path: string, value: unknown): void;
    };
    toolstack: { length: number; cur: number };
    screen: { sareas: (HTMLElement & { area: { showTab(name: string): void } })[] };
  };
};

const state = (page: Page) =>
  page.evaluate(() => {
    const { doc, toolstack } = (window as unknown as PaintWindow).C;
    return {
      selection: doc.selection.slice(),
      shapes   : doc.allShapes.map(({ id, x1, y1 }) => ({ id, x1, y1 })),
      steps    : toolstack.length,
      revisions: doc.layers.map((layer) => layer.revision),
    };
  });

const ids = async (page: Page) => (await state(page)).shapes.map((shape) => shape.id);

const bar = (page: Page) => page.locator("[data-shape-actions]");
const tile = (page: Page, name: string) => page.locator(`[data-tile="${name}"]`);
const more = (page: Page) => page.locator("[data-shape-more]");
const row = (page: Page, name: string) => more(page).locator(`command-row-x[aria-label="${name}"]`);

/** Taps the centre of `target`, with a finger. */
async function tap(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await screenPasses(page, 3);
}

/** Drags one finger from `from` to `to`, page positions. */
async function touchDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  await send("touchStart", from);
  for (let i = 1; i <= 6; i++) {
    await send("touchMove", {
      x: from.x + ((to.x - from.x) * i) / 6,
      y: from.y + ((to.y - from.y) * i) / 6,
    });
  }
  await send("touchEnd");
  await screenPasses(page, 3);
}

/** Opens the phone with a rectangle and an ellipse on a vector layer, neither selected. */
async function open(page: Page) {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForSelector("[data-tool-tile]");
  await page.evaluate(async () => {
    const C = (window as unknown as PaintWindow).C;
    await C.api.execTool(C, "layer.add(type='VECTOR')");
    C.api.setValue(C, "tools.mode", 1);
    await C.api.execTool(C, "shape.add(type='RECT' x1=500 y1=100 x2=850 y2=320)");
    await C.api.execTool(C, "shape.add(type='ELLIPSE' x1=120 y1=360 x2=480 y2=600)");
    await C.api.execTool(C, "shape.select_none()");
  });
  await screenPasses(page, 3);
}

/** Selects both shapes with a finger dragged around them. */
async function boxSelect(page: Page) {
  await touchDrag(page, await docToPage(page, 40, 40), await docToPage(page, 980, 700));
  await expect(bar(page)).toBeVisible();
}

/** Selects the first shape alone, with a tap. */
async function tapFirst(page: Page) {
  const at = await docToPage(page, 675, 210);
  await page.touchscreen.tap(at.x, at.y);
  await screenPasses(page, 3);
  await expect(bar(page)).toContainText("1 shape");
}

test("a box drawn round the shapes turns the context row into the action bar", async ({ page }) => {
  await open(page);
  const strokeBox = page.locator("[data-context-row] [datapath='tools.useStroke']");
  await expect(strokeBox).toBeVisible();
  await expect(bar(page)).toBeHidden();

  await boxSelect(page);
  expect((await state(page)).selection).toHaveLength(2);
  await expect(bar(page)).toContainText("2 shapes");
  await expect(bar(page)).toContainText("Layer 2");
  await expect(strokeBox).toBeHidden();

  // every tile is whole and inside the row
  for (const name of ["Duplicate", "Raise", "Lower", "Delete", "More"]) {
    const box = (await tile(page, name).boundingBox())!;
    expect(box.width, name).toBeGreaterThanOrEqual(44);
    expect(box.height, name).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width, name).toBeLessThanOrEqual(393);
  }

  // in paint mode nothing can act on the shapes, so the brush comes back
  await page.evaluate(() => {
    const C = (window as unknown as PaintWindow).C;
    C.api.setValue(C, "tools.mode", 0);
  });
  await expect(bar(page)).toBeHidden();
});

test("Duplicate, Raise, Lower and Delete run from the bar, undo and redo", async ({ page }) => {
  await open(page);
  const [first, second] = await ids(page);

  const check = async (name: string, after: (found: number[]) => void) => {
    const before = await ids(page);
    await tap(page, tile(page, name));
    const done = await ids(page);
    after(done);
    await tap(page, tile(page, "Undo"));
    expect(await ids(page), `${name} undone`).toEqual(before);
    await tap(page, tile(page, "Redo"));
    expect(await ids(page), `${name} redone`).toEqual(done);
  };

  await tapFirst(page);
  await check("Raise", (found) => expect(found).toEqual([second, first]));
  await check("Lower", (found) => expect(found).toEqual([first, second]));
  await check("Duplicate", (found) => expect(found).toHaveLength(3));
  await check("Delete", (found) => expect(found).toHaveLength(2));
  await expect(bar(page)).toBeHidden();
});

test("a press on a tile that cannot run says why and changes nothing", async ({ page }) => {
  await open(page);
  await tapFirst(page);
  const before = await state(page);
  const box = (await tile(page, "Lower").boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + 16);
  await expect(page.locator("tool-tip-x")).toContainText("already at the bottom");
  expect(await state(page)).toEqual(before);
});

test("More keeps the shapes in view, and lists the selection's full set", async ({ page }) => {
  await open(page);
  await boxSelect(page);
  await tap(page, tile(page, "More"));
  await expect(more(page)).toContainText("2 shapes on Layer 2");

  const bottom = await docToPage(page, 300, 601);
  const box = (await more(page).boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(bottom.y);
  expect(Math.round(box.y + box.height)).toBe(727);

  const names = await more(page)
    .locator("command-row-x")
    .evaluateAll((rows) => rows.map((r) => r.getAttribute("aria-label")));
  expect(names).toEqual([
    "Cut",
    "Copy",
    "Paste",
    "Duplicate",
    "Delete",
    "Raise Shapes",
    "Lower Shapes",
    "Select All",
    "Select None",
  ]);
});

test("each command in More runs and closes the list, and the edits undo and redo", async ({
  page,
}) => {
  await open(page);
  const [first, second] = await ids(page);
  const run = async (name: string) => {
    await tap(page, tile(page, "More"));
    await tap(page, row(page, name));
    await expect(more(page)).toHaveCount(0);
  };

  await tapFirst(page);
  await run("Raise Shapes");
  expect(await ids(page)).toEqual([second, first]);
  await run("Lower Shapes");
  expect(await ids(page)).toEqual([first, second]);
  await run("Select All");
  expect((await state(page)).selection).toHaveLength(2);
  await run("Copy");
  expect(await ids(page)).toHaveLength(2);

  // Paste waits for the clipboard, so its row settles a moment after the list opens
  await tap(page, tile(page, "More"));
  await expect(row(page, "Paste")).toHaveAttribute("aria-disabled", "false");
  await tap(page, row(page, "Paste"));
  await expect.poll(async () => (await ids(page)).length).toBe(4);
  await run("Duplicate");
  expect(await ids(page)).toHaveLength(6);
  await run("Delete");
  expect(await ids(page)).toHaveLength(4);
  await tap(page, tile(page, "Undo"));
  expect(await ids(page)).toHaveLength(6);
  await tap(page, tile(page, "Redo"));
  expect(await ids(page)).toHaveLength(4);

  await tapFirst(page);
  await run("Cut");
  await expect.poll(async () => (await ids(page)).length).toBe(3);
  await page.evaluate(() => {
    const C = (window as unknown as PaintWindow).C;
    return C.api.execTool(C, "shape.select_all()");
  });
  await screenPasses(page, 3);
  await run("Select None");
  await expect(bar(page)).toBeHidden();
});

test("a nudge moves the shapes by 1 px, undoes and redoes, and leaves the list open", async ({
  page,
}) => {
  await open(page);
  await tapFirst(page);
  await tap(page, tile(page, "More"));
  const at = async () => (await state(page)).shapes[0];
  const start = await at();
  const nudge = (way: string) => more(page).locator(`[data-nudge="${way}"]`);

  for (const [way, dx, dy] of [
    ["left", -1, 0],
    ["up", 0, -1],
    ["right", 1, 0],
    ["down", 0, 1],
  ] as const) {
    const before = await at();
    const button = nudge(way);
    const box = (await button.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await tap(page, button);
    expect(await at(), way).toMatchObject({ x1: before.x1 + dx, y1: before.y1 + dy });
  }
  await expect(more(page)).toBeVisible();
  expect(await at()).toEqual(start);

  await tap(page, more(page).locator("[data-popup-close]"));
  await expect(more(page)).toHaveCount(0);
  await tap(page, tile(page, "Undo"));
  expect((await at()).y1).toBe(start.y1 - 1);
  await tap(page, tile(page, "Redo"));
  expect((await at()).y1).toBe(start.y1);
});

test("a press outside More closes it and reaches nothing", async ({ page }) => {
  await open(page);
  await boxSelect(page);
  await tap(page, tile(page, "More"));
  await expect(more(page)).toBeVisible();
  const before = await state(page);

  // empty canvas, where a press would clear the selection
  const at = await docToPage(page, 200, 100);
  await page.touchscreen.tap(at.x, at.y);
  await screenPasses(page, 3);
  await expect(more(page)).toHaveCount(0);
  expect(await state(page)).toEqual(before);
  await expect(bar(page)).toBeVisible();
});

test("Edit in Properties opens the sheet on the Tool tab, with the shape's own fields", async ({
  page,
}) => {
  await open(page);
  const [first] = await ids(page);
  await tapFirst(page);
  await tap(page, page.locator("[data-sheet-tile=properties]"));
  const sheet = page.locator('[data-sheet="properties"]');
  await page.evaluate(() => {
    const { screen } = (window as unknown as PaintWindow).C;
    const area = screen.sareas.find((s) => s.getAttribute("data-sheet") === "properties")!.area;
    area.showTab("Document");
  });
  await screenPasses(page, 3);
  await expect(sheet.locator('[datapath="doc.width"]').first()).toBeVisible();
  await tap(page, page.locator("[data-sheet-tile=properties]"));
  await expect(sheet).toBeHidden();

  await tap(page, tile(page, "More"));
  await tap(page, more(page).getByText("Edit in Properties"));
  await expect(more(page)).toHaveCount(0);
  await expect(sheet.locator(`[datapath="doc.shapes[${first}].x1"]`).first()).toBeVisible();
});
