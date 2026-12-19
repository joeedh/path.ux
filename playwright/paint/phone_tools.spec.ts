import type { Locator, Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, screenPasses, test } from "./app";
import { modelValue, stackTop } from "./field_drag";
import { gotoApp } from "./spec_traces";

// Stage 6 of the touch shell: the tool picker over the main bar and the context row above it,
// and a press on a disabled Undo that says why (L8). Run `pnpm run build` first

test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

type ToolsWindow = {
  C: {
    screen: { sareas: { area?: unknown }[] };
    api: { setValue(ctx: unknown, path: string, value: unknown): void };
    tools: {
      mode: number;
      shapeTool: number;
      activeBrush: number;
      brushes: { id: number; name: string }[];
    };
  };
};

async function open(page: Page) {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForSelector("[data-tool-tile]");
  await screenPasses(page, 3);
}

const tools = (page: Page) =>
  page.evaluate(() => {
    const { mode, shapeTool, activeBrush } = (window as unknown as ToolsWindow).C.tools;
    return { mode, shapeTool, activeBrush };
  });

/** Taps the centre of `target`, with a finger. */
async function tap(page: Page, target: Locator) {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await screenPasses(page, 3);
}

const picker = (page: Page) => page.locator("[data-tool-picker]");
const toolTile = (page: Page) => page.locator("[data-tool-tile]");
const choice = (page: Page, text: string) => picker(page).getByText(text, { exact: true });

/** The context row's trigger for the slider `name`. */
const trigger = (page: Page, name: string) =>
  page.locator(`[data-context-row] [role=slider][aria-label="${name}"]`);

/** A part of the open slider panel by its accessible name or its text. */
const panelPart = (page: Page, name: string) =>
  page
    .locator("slider-panel-x")
    .locator(`[aria-label="${name}"]`)
    .or(page.locator("slider-panel-x").getByText(name, { exact: true }))
    .first();

test("the picker switches mode, tool and brush, and names them on the tool tile", async ({
  page,
}) => {
  await open(page);
  await expect(toolTile(page)).toContainText("Paint");
  // the picker's settings carry noUndo, as on the desktop
  const before = await stackTop(page);

  await tap(page, toolTile(page));
  await expect(picker(page)).toBeVisible();
  await expect(toolTile(page)).toHaveAttribute("aria-pressed", "true");

  // the switch keeps the picker open and shows the shape tools
  await tap(page, choice(page, "Shape"));
  expect((await tools(page)).mode).toBe(1);
  await expect(picker(page)).toBeVisible();
  await expect(choice(page, "Rectangle")).toBeVisible();

  // choosing a tool closes the picker
  await tap(page, choice(page, "Rectangle"));
  expect((await tools(page)).shapeTool).toBe(1);
  await expect(picker(page)).toHaveCount(0);
  await expect(toolTile(page)).toContainText("Rectangle");
  await expect(toolTile(page)).toContainText("Shape");

  // back in paint mode, choosing a brush makes it active and closes the picker
  await tap(page, toolTile(page));
  await tap(page, choice(page, "Paint"));
  const blur = await page.evaluate(
    () => (window as unknown as ToolsWindow).C.tools.brushes.find((b) => b.name === "Blur")!.id
  );
  await tap(page, choice(page, "Blur"));
  expect(await tools(page)).toMatchObject({ mode: 0, activeBrush: blur });
  await expect(picker(page)).toHaveCount(0);
  await expect(toolTile(page)).toContainText("Blur");
  expect(await stackTop(page)).toBe(before);
});

test("a second tap on the tool tile closes the picker", async ({ page }) => {
  await open(page);
  await tap(page, toolTile(page));
  await expect(picker(page)).toBeVisible();
  await tap(page, toolTile(page));
  await expect(picker(page)).toHaveCount(0);
});

test("a press outside the picker closes it and changes nothing", async ({ page }) => {
  await open(page);
  const before = await tools(page);
  await tap(page, toolTile(page));
  await page.touchscreen.tap(196, 120);
  await screenPasses(page, 3);
  await expect(picker(page)).toHaveCount(0);
  expect(await tools(page)).toEqual(before);
});

for (const undo of [true, false]) {
  test(`Radius in the context row ${undo ? "makes a step" : "makes no step"} with brush undo ${undo ? "on" : "off"}`, async ({
    page,
  }) => {
    await open(page);
    const path = await page.evaluate((undo) => {
      const C = (window as unknown as ToolsWindow).C;
      C.api.setValue(C, "settings.brushUndo", undo);
      return `tools.brushes[${C.tools.activeBrush}].radius`;
    }, undo);
    // the switch rebuilds the row
    await screenPasses(page, 3);
    const start = (await modelValue(page, path)) as number;
    const before = await stackTop(page);

    await tap(page, trigger(page, "Radius"));
    await tap(page, panelPart(page, "Increase by 1"));
    await tap(page, panelPart(page, "Done"));
    expect(await modelValue(page, path)).toBe(start + 1);
    expect((await stackTop(page)) - before).toBe(undo ? 1 : 0);
  });
}

test("shape mode's context row holds the new shape's fill and stroke", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const C = (window as unknown as ToolsWindow).C;
    C.api.setValue(C, "tools.mode", 1);
  });
  await screenPasses(page, 3);
  const row = page.locator("[data-context-row]");
  for (const path of ["tools.useFill", "tools.fill", "tools.useStroke", "tools.strokeWidth"]) {
    expect(await row.locator(`[datapath="${path}"]`).count()).toBeGreaterThan(0);
  }
  await expect(row.locator('[aria-label="Radius"]')).toHaveCount(0);
});

/** How many pixels of a trigger's name run past the room it has; 0 when it reads in full. */
const nameCut = (trigger: Locator) =>
  trigger.evaluate((box) => {
    const name = box.querySelector("span")!;
    return name.scrollWidth - name.clientWidth;
  });

test("Radius and Strength read in full beside their longest values", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const C = (window as unknown as ToolsWindow).C;
    const brush = `tools.brushes[${C.tools.activeBrush}]`;
    C.api.setValue(C, `${brush}.radius`, 123.45);
    C.api.setValue(C, `${brush}.strength`, 0.12);
  });
  await screenPasses(page, 3);
  for (const name of ["Radius", "Strength"]) {
    await expect(trigger(page, name)).toContainText(name);
    expect(await nameCut(trigger(page, name)), name).toBe(0);
  }
});

test("a brush row shows the brush's colour and size, and follows both", async ({ page }) => {
  await open(page);
  await tap(page, toolTile(page));
  const rows = picker(page).locator("listitem-x");
  const dot = rows.nth(0).locator("[data-brush-dot]");
  const size = rows.nth(0).locator("[data-brush-size]");
  await expect(size).toContainText("12 px");
  await expect(dot).toHaveCSS("background-color", "rgb(25, 25, 25)");
  // a blur brush lays no colour
  await expect(rows.nth(1).locator("[data-brush-dot]")).toHaveCSS(
    "background-image",
    /radial-gradient/
  );

  await page.evaluate(() => {
    const C = (window as unknown as ToolsWindow).C;
    const brush = `tools.brushes[${C.tools.activeBrush}]`;
    C.api.setValue(C, `${brush}.radius`, 30);
    C.api.setValue(C, `${brush}.color`, [0, 0.2, 1, 1]);
  });
  await screenPasses(page, 3);
  await expect(picker(page)).toBeVisible();
  await expect(size).toContainText("30 px");
  await expect(dot).toHaveCSS("background-color", "rgb(0, 51, 255)");
});

test("a tap on a disabled Undo says why above the finger", async ({ page }) => {
  await open(page);
  await tap(page, page.locator("[data-tile=Undo] iconbutton-x"));
  const tip = page.locator("tool-tip-x");
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("Nothing to undo");
});
