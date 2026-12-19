import type { Page } from "@playwright/test";

import { TOUCH_ROUTES, type RouteStep } from "../../paint/editors/phone/routes";
import { PAINT_PAGE } from "../location";
import { expect, screenPasses, test } from "./app";
import { gotoApp } from "./spec_traces";
import { questionsOpen } from "./uxmodel_canvases";

// Stage 8 of the touch shell: the command sheet, and a way by finger to every command a key or a
// menu runs on the desktop. Run `pnpm run build` first

test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

type PaintWindow = {
  C: {
    doc: { layers: unknown[]; selection: number[] };
    settings: { pinnedCommands: string[] };
    tools: { activeBrush: number };
    toolstack: { length: number; cur: number };
    api: {
      execTool(ctx: unknown, path: string): Promise<unknown>;
      setValue(ctx: unknown, path: string, value: unknown): void;
    };
  };
};

const run = (page: Page, path: string) =>
  page.evaluate((path) => {
    const C = (window as unknown as PaintWindow).C;
    return C.api.execTool(C, path).then(() => undefined);
  }, path);

const state = (page: Page) =>
  page.evaluate(() => {
    const { doc, toolstack, settings } = (window as unknown as PaintWindow).C;
    return {
      layers: doc.layers.length,
      steps : toolstack.length,
      cur   : toolstack.cur,
      pins  : settings.pinnedCommands.slice(),
    };
  });

async function open(page: Page) {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForSelector("[data-tool-tile]");
  await screenPasses(page, 3);
}

/** Taps the centre of what `selector` finds, with a finger. */
async function tap(page: Page, selector: string) {
  const target = page.locator(selector);
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await screenPasses(page, 3);
}

const sheet = (page: Page) => page.locator("[data-commands]");
const rowIn = (label: string) => `[data-command-group] command-row-x[aria-label="${label}"]`;
const row = (page: Page, label: string) => sheet(page).locator(rowIn(label));
const openSheet = (page: Page) => tap(page, "[data-commands-button]");
const shownRows = (page: Page) =>
  sheet(page)
    .locator("[data-command-group] command-row-x")
    .evaluateAll((rows) =>
      rows.filter((r) => r.checkVisibility()).map((r) => r.getAttribute("aria-label"))
    );

test("the button opens every command of the menu by group, with notes and refusals", async ({
  page,
}) => {
  await open(page);
  await openSheet(page);
  await expect(sheet(page)).toBeVisible();
  expect(Math.round((await sheet(page).boundingBox())!.y)).toBe(60);
  const groups = await sheet(page)
    .locator("[data-command-group]")
    .evaluateAll((all) => all.map((g) => g.getAttribute("data-command-group")));
  expect(groups).toEqual(["File", "Edit", "Select", "Layer", "View"]);
  expect(await shownRows(page)).toHaveLength(27);

  await expect(row(page, "Open")).toContainText("Choose a .pxpaint file.");
  await expect(row(page, "Undo")).toContainText("Nothing to undo.");
  await expect(row(page, "Cut")).toHaveAttribute("aria-disabled", "true");
  // a phone has no keys to press
  await expect(sheet(page)).not.toContainText("Ctrl");
  // the keyboard stays down until the search is pressed
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("INPUT");

  for (const box of await Promise.all(
    ["New", "Open"].map((label) => row(page, label).boundingBox())
  )) {
    expect(box!.height).toBeGreaterThanOrEqual(48);
  }
});

test("a chip brings its group to the top, the last one too", async ({ page }) => {
  await open(page);
  await openSheet(page);
  const list = (await sheet(page).locator("[data-command-list]").boundingBox())!;
  for (const name of ["Layer", "View", "Edit"]) {
    await tap(page, `[data-command-chip="${name}"]`);
    const group = (await sheet(page).locator(`[data-command-group="${name}"]`).boundingBox())!;
    expect(Math.abs(group.y - list.y), name).toBeLessThan(2);
    await expect(page.locator('[data-command-chip][aria-pressed="true"]')).toHaveText(name);
  }
});

test("a search for png leaves Export PNG, and clearing it brings the groups back", async ({
  page,
}) => {
  await open(page);
  await openSheet(page);
  const field = sheet(page).locator("input");
  await tap(page, "[data-commands] input");
  await page.keyboard.type("png");
  await expect.poll(() => shownRows(page)).toEqual(["Export PNG"]);
  await field.fill("no such thing");
  await expect(sheet(page)).toContainText('No command matches "no such thing".');
  await field.fill("");
  await expect.poll(async () => (await shownRows(page)).length).toBe(27);
});

test("a row runs its command and closes the sheet; a refused one says why and runs nothing", async ({
  page,
}) => {
  await open(page);
  await openSheet(page);
  await tap(page, rowIn("New Raster Layer"));
  await expect(sheet(page)).toHaveCount(0);
  expect((await state(page)).layers).toBe(2);

  await openSheet(page);
  await expect(row(page, "Undo")).toContainText("New Layer");
  await expect(row(page, "Redo")).toContainText("Nothing to redo.");
  const before = await state(page);
  await tap(page, rowIn("Redo"));
  await expect(page.locator("tool-tip-x")).toContainText("Nothing to redo");
  expect(await state(page)).toEqual(before);
});

test("a press outside the sheet closes it and reaches nothing", async ({ page }) => {
  await open(page);
  await openSheet(page);
  // over the top bar's help button, which would start the help picker
  await page.touchscreen.tap(360, 24);
  await screenPasses(page, 3);
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator("help-picker-overlay-x")).toHaveCount(0);
});

test("a pin goes to the top of the sheet, survives a reload, and comes off", async ({ page }) => {
  await open(page);
  await openSheet(page);
  const star = `${rowIn("Export PNG")} button`;
  await tap(page, star);
  await expect(page.locator(star)).toHaveAttribute("aria-pressed", "true");
  expect((await state(page)).pins).toEqual(["paint.export_png()"]);
  const pill = '[data-command-list] > :first-child command-row-x[aria-label="Export PNG"]';
  await expect(page.locator(pill)).toBeVisible();

  await page.reload();
  await page.waitForSelector("[data-tool-tile]");
  await screenPasses(page, 3);
  await openSheet(page);
  await expect(page.locator(pill)).toBeVisible();
  await tap(page, star);
  await expect(page.locator(pill)).toHaveCount(0);
  expect((await state(page)).pins).toEqual([]);
});

test("New and Open ask first while there are unsaved changes", async ({ page }) => {
  await open(page);
  await run(page, "layer.add(type='RASTER')");
  for (const [label, kind] of [
    ["Open", "open"],
    ["New", "new"],
  ]) {
    await openSheet(page);
    await expect(row(page, label)).toContainText("Asks first");
    await tap(page, rowIn(label));
    await expect(sheet(page)).toHaveCount(0);
    expect(await questionsOpen(page)).toBe(1);
    const question = `[data-question="${kind}"]`;
    const buttons = await page.locator(`${question} button-x`).all();
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    const right = (await page.locator(question).boundingBox())!;
    expect(right.x + right.width).toBeLessThanOrEqual(393);
    // Cancel keeps the picture
    await tap(page, `${question} button-x >> nth=0`);
    expect(await questionsOpen(page)).toBe(0);
    expect((await state(page)).layers).toBe(2);
  }

  await openSheet(page);
  await tap(page, rowIn("New"));
  await tap(page, '[data-question="new"] button-x >> nth=1');
  await expect.poll(async () => (await state(page)).layers).toBe(1);
});

/** Finds a visible control by its command's meta tag, or by its datapath with `*` as `brush`. */
function findRoute(page: Page, toolpath: string, datapath: string | undefined) {
  return page.evaluate(
    ({ toolpath, datapath }) => {
      const brush = (window as unknown as PaintWindow).C.tools.activeBrush;
      const path = datapath?.replace("*", String(brush));
      const all = (root: ParentNode): Element[] =>
        Array.from(root.querySelectorAll("*")).flatMap((el) => [
          el,
          ...(el.shadowRoot ? all(el.shadowRoot) : []),
        ]);
      const tools = (el: Element) => {
        const symbol = Object.getOwnPropertySymbols(el).find((s) => s.description === "uxMeta");
        const tags = symbol && (el as unknown as Record<symbol, Map<string, unknown>>)[symbol];
        return [...(tags?.values() ?? [])].flatMap(
          (tag) => (tag as { tools?: { fullPath?: string }[] }).tools ?? []
        );
      };
      return all(document).some(
        (el) =>
          el.checkVisibility() &&
          (path === undefined
            ? tools(el).some((tool) => tool.fullPath === toolpath)
            : el.getAttribute("datapath") === path)
      );
    },
    { toolpath, datapath }
  );
}

test("every route in routes.ts leads to a control a finger can reach", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await run(page, "layer.add(type='VECTOR')");
  await run(page, "shape.add(type='RECT' x1=300 y1=200 x2=700 y2=500)");

  const press: Record<RouteStep, () => Promise<void>> = {
    commands        : () => openSheet(page),
    tool            : () => tap(page, "[data-tool-tile]"),
    "tool.shape"    : () => tap(page, "[data-tool-picker] >> text=Shape >> nth=0"),
    "selection.more": () => tap(page, '[data-tile="More"]'),
  };
  // the commands of one route are looked for together, so each place is opened once
  const places = new Map<string, string[]>();
  for (const [path, route] of Object.entries(TOUCH_ROUTES)) {
    const key = JSON.stringify([route.state ?? "paint", route.steps]);
    places.set(key, [...(places.get(key) ?? []), path]);
  }

  for (const [key, paths] of places) {
    const [needs, steps] = JSON.parse(key) as [string, RouteStep[]];
    await page.evaluate(
      (mode) => {
        const C = (window as unknown as PaintWindow).C;
        C.api.setValue(C, "tools.mode", mode);
      },
      needs === "selection" ? 1 : 0
    );
    await screenPasses(page, 3);
    for (const step of steps) {
      await press[step]();
    }
    for (const path of paths) {
      const route = TOUCH_ROUTES[path];
      const bound = route.kind === "datapath" ? route.path : undefined;
      expect(await findRoute(page, path, bound), `${path} by ${steps.join(", ")}`).toBe(true);
    }
    if (steps.length > 0) {
      await page.keyboard.press("Escape");
      await screenPasses(page, 3);
    }
  }
});
