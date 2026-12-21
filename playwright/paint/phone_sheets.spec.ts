import type { Locator, Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { docToPage, expect, nextFrames, screenPasses, test } from "./app";
import { Fingers } from "./gestures";
import { gotoApp } from "./spec_traces";

// Stage 5 of the touch shell: the Properties and Layers sheets over the canvas, and the layer bar
// at the foot of the Layers sheet. Run `pnpm run build` first

test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

type SheetWindow = {
  C: {
    screen: { sareas: { area?: { constructor: { define(): { areaname: string } } } }[] };
    toolstack: { cur: number; undo(): Promise<void>; redo(): Promise<void> };
    api: {
      execTool(ctx: unknown, path: string): Promise<unknown>;
      getValue(ctx: unknown, path: string): unknown;
    };
    doc: {
      layers: { id: number; name: string }[];
      activeLayer: number;
      selection: number[];
      allShapes: { id: number }[];
    };
  };
};

async function open(page: Page) {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForFunction(() => {
    const C = (window as unknown as Partial<SheetWindow>).C;
    return C?.screen?.sareas.some((s) => s.area?.constructor.define().areaname === "paint_canvas");
  });
  await screenPasses(page);
}

/** Taps the centre of `target`, with a finger. */
async function tap(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await nextFrames(page);
}

const openSheet = (page: Page) =>
  page.evaluate(() => {
    const C = (window as unknown as SheetWindow).C;
    return C.api.getValue(C, "phone.sheet");
  });

const sheetTile = (page: Page, name: string) => page.locator(`[data-sheet-tile="${name}"]`);
const sheet = (page: Page, name: string) => page.locator(`[data-sheet="${name}"]`);
const layerBar = (page: Page) => page.locator("[data-layer-bar]");

/** A button in `scope` whose help text starts with `text`, found through the shadow roots. */
async function buttonBy(page: Page, scope: string, text: string) {
  const handle = await page.evaluateHandle(
    ([scope, text]) => {
      const visit = (root: ParentNode): Element | undefined => {
        for (const el of Array.from(root.querySelectorAll("*"))) {
          const described = (el as { description?: unknown }).description;
          if (typeof described === "string" && described.startsWith(text)) {
            return el;
          }
          const inner = el.shadowRoot && visit(el.shadowRoot);
          if (inner) {
            return inner;
          }
        }
        return undefined;
      };
      const findScope = (root: ParentNode): Element | undefined => {
        const hit = root.querySelector(scope);
        if (hit) {
          return hit;
        }
        for (const el of Array.from(root.querySelectorAll("*"))) {
          const inner = el.shadowRoot && findScope(el.shadowRoot);
          if (inner) {
            return inner;
          }
        }
        return undefined;
      };
      const host = findScope(document)!;
      return visit(host.shadowRoot ?? host)!;
    },
    [scope, text] as const
  );
  const box = await handle.asElement()!.boundingBox();
  return box!;
}

async function tapBox(page: Page, box: { x: number; y: number; width: number; height: number }) {
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await nextFrames(page);
}

/** Taps the menu entry `name` once the menu has been moved inside the screen. */
async function tapEntry(page: Page, name: string) {
  const entry = page.getByText(name, { exact: true }).last();
  await expect
    .poll(async () => {
      const box = await entry.boundingBox();
      return box !== null && box.x + box.width <= 393;
    })
    .toBe(true);
  await tap(page, entry);
}

const layerNames = (page: Page) =>
  page.evaluate(() => (window as unknown as SheetWindow).C.doc.layers.map((l) => l.name));

const undoCursor = (page: Page) =>
  page.evaluate(() => (window as unknown as SheetWindow).C.toolstack.cur);

async function undo(page: Page) {
  await tap(page, page.locator("paint-phone-main-bar-x").getByText("Undo", { exact: true }));
}

async function redo(page: Page) {
  await tap(page, page.locator("paint-phone-main-bar-x").getByText("Redo", { exact: true }));
}

test("a tile opens its sheet, the other tile swaps it, and Close hides it", async ({ page }) => {
  await open(page);
  expect(await openSheet(page)).toBe("");

  await tap(page, sheetTile(page, "layers"));
  expect(await openSheet(page)).toBe("layers");
  await expect(sheet(page, "layers")).toBeVisible();
  await expect(sheetTile(page, "layers")).toHaveAttribute("aria-pressed", "true");

  await tap(page, sheetTile(page, "properties"));
  expect(await openSheet(page)).toBe("properties");
  await expect(sheet(page, "layers")).toBeHidden();
  await expect(sheetTile(page, "layers")).toHaveAttribute("aria-pressed", "false");
  await expect(sheetTile(page, "properties")).toHaveAttribute("aria-pressed", "true");

  // the open sheet's tile closes it
  await tap(page, sheetTile(page, "properties"));
  expect(await openSheet(page)).toBe("");

  await tap(page, sheetTile(page, "layers"));
  await tapBox(page, await buttonBy(page, '[data-sheet="layers"]', "Close Layers"));
  expect(await openSheet(page)).toBe("");
  await expect(sheet(page, "layers")).toBeHidden();
});

/** The rects of the screen borders that are drawn, rounded, sorted. */
function shownBorders(page: Page) {
  return page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    return all(document)
      .filter(
        (el) => el.tagName === "SCREENBORDER-X" && getComputedStyle(el).visibility !== "hidden"
      )
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => [r.x, r.y, r.width, r.height].map(Math.round).join(","))
      .sort();
  });
}

test("a sheet draws no borders, open or after it closes", async ({ page }) => {
  await open(page);
  const before = await shownBorders(page);
  // the canvas and the bars have borders of their own
  expect(before.length).toBeGreaterThan(0);

  for (const name of ["properties", "layers"]) {
    await tap(page, sheetTile(page, name));
    await screenPasses(page);
    expect(await shownBorders(page)).toEqual(before);
    await tap(page, sheetTile(page, name));
    await screenPasses(page);
    expect(await shownBorders(page)).toEqual(before);
  }
});

test("the chevron raises a sheet to full height and lowers it again", async ({ page }) => {
  await open(page);
  await tap(page, sheetTile(page, "properties"));
  const half = (await sheet(page, "properties").boundingBox())!;

  await tapBox(page, await buttonBy(page, '[data-sheet="properties"]', "Raise the sheet"));
  const full = (await sheet(page, "properties").boundingBox())!;
  expect(full.height).toBeGreaterThan(half.height + 100);
  // the top bar stays in view, and the sheet's foot stays on the main bar
  expect(full.y).toBeGreaterThanOrEqual(48 - 1);
  expect(full.y + full.height).toBeCloseTo(half.y + half.height, 0);

  await tapBox(page, await buttonBy(page, '[data-sheet="properties"]', "Lower the sheet"));
  expect((await sheet(page, "properties").boundingBox())!.height).toBeCloseTo(half.height, 0);
});

/**
 * Finds, through the shadow roots, the first shown element that `kind` names: the Properties tab
 * bar's tab `name`, a slider trigger, a slider panel, or the Properties sheet's scrolling box.
 * Its box is returned, and the element kept on `window.__found`.
 */
function deep(page: Page, kind: "tab" | "trigger" | "panel" | "scroller", name = "") {
  return page.evaluate(
    ([kind, name]) => {
      type Bar = Element & {
        tabs: { name: string; pos: number[]; size: number[] }[];
        canvas: HTMLCanvasElement;
        getDPI(): number;
      };
      const all = (root: ParentNode): Element[] =>
        Array.from(root.querySelectorAll("*")).flatMap((el) => [
          el,
          ...(el.shadowRoot ? all(el.shadowRoot) : []),
        ]);
      const shown = (el: Element) => el.getBoundingClientRect().width > 0;
      const win = window as unknown as { __found?: Element };
      const sheet = all(document).find((el) => el.getAttribute("data-sheet") === "properties");
      const inSheet = sheet
        ? [...all(sheet), ...(sheet.shadowRoot ? all(sheet.shadowRoot) : [])]
        : [];

      if (kind === "tab") {
        const bar = inSheet.find(
          (el) => el.tagName === "TABBAR-X" && (el as Bar).tabs.some((t) => t.name === name)
        ) as Bar | undefined;
        if (!bar) {
          return undefined;
        }
        const tab = bar.tabs.find((t) => t.name === name)!;
        const r = bar.canvas.getBoundingClientRect();
        const dpi = bar.getDPI();
        return {
          x     : r.x + tab.pos[0] / dpi,
          y     : r.y + tab.pos[1] / dpi,
          width : tab.size[0] / dpi,
          height: tab.size[1] / dpi,
        };
      }
      const el =
        kind === "trigger"
          ? inSheet.find((el) => {
              // one the sheet shows, not one scrolled under its foot
              const r = el.getBoundingClientRect();
              const bottom = sheet!.getBoundingClientRect().bottom;
              return el.tagName === "NUMSLIDER-TRIGGER-X" && shown(el) && r.y + r.height < bottom;
            })
          : kind === "panel"
            ? all(document).find((el) => el.tagName === "SLIDER-PANEL-X" && shown(el))
            : inSheet.find((el) => {
                const overflow = getComputedStyle(el).overflowY;
                return (
                  shown(el) &&
                  (overflow === "auto" || overflow === "scroll") &&
                  el.scrollHeight > el.clientHeight + 20
                );
              });
      win.__found = el;
      const r = el?.getBoundingClientRect();
      return r && { x: r.x, y: r.y, width: r.width, height: r.height };
    },
    [kind, name] as const
  );
}

/** Scrolls the Properties sheet's first slider trigger into view, once there is one. */
function scrollToTrigger(page: Page) {
  return page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const sheet = all(document).find((el) => el.getAttribute("data-sheet") === "properties");
    const inSheet = sheet
      ? [...all(sheet), ...(sheet.shadowRoot ? all(sheet.shadowRoot) : [])]
      : [];
    const trigger = inSheet.find(
      (el) => el.tagName === "NUMSLIDER-TRIGGER-X" && el.getBoundingClientRect().width > 0
    );
    const scroller = inSheet.find((el) => {
      const overflow = getComputedStyle(el).overflowY;
      return (overflow === "auto" || overflow === "scroll") && el.scrollHeight > el.clientHeight;
    });
    if (!trigger || !scroller) {
      return false;
    }
    const below = trigger.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
    scroller.scrollTop += Math.max(0, below + 8);
    return true;
  });
}

test("a sheet shows its settings in the frame it opens in", async ({ page }) => {
  await open(page);
  const [before, after] = await sheetTile(page, "properties").evaluate((tile: HTMLElement) => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    // the context row draws a radius control all along
    const drawn = () =>
      all(document).filter(
        (el) => el.getAttribute("datapath")?.endsWith(".radius") && el.checkVisibility()
      ).length;
    const before = drawn();
    tile.click();
    return [before, drawn()];
  });
  expect(after).toBeGreaterThan(before);
});

test("a closed sheet keeps its tab and its scroll", async ({ page }) => {
  await open(page);
  await tap(page, sheetTile(page, "properties"));
  await tapBox(page, (await deep(page, "tab", "Document"))!);
  const activeTab = () =>
    page.evaluate(() => {
      const all = (root: ParentNode): Element[] =>
        Array.from(root.querySelectorAll("*")).flatMap((el) => [
          el,
          ...(el.shadowRoot ? all(el.shadowRoot) : []),
        ]);
      type Bar = Element & { tabs: { name: string }[] & { active?: { name: string } } };
      const bar = all(document).find(
        (el) => el.tagName === "TABBAR-X" && (el as Bar).tabs.some((t) => t.name === "Document")
      ) as Bar;
      return bar.tabs.active?.name;
    });
  expect(await activeTab()).toBe("Document");

  await tap(page, sheetTile(page, "properties"));
  await tap(page, sheetTile(page, "properties"));
  expect(await activeTab()).toBe("Document");

  // the Tool tab is longer than the half-height sheet, so it scrolls once its fields are built
  await tapBox(page, (await deep(page, "tab", "Tool"))!);
  expect(await activeTab()).toBe("Tool");
  await expect.poll(() => deep(page, "scroller")).toBeDefined();
  // the tab's fields settle to their heights over a few frames, and the browser keeps what is in
  // view in place by moving the scroll when they do
  await page.evaluate(async () => {
    const scroller = (window as unknown as { __found: Element }).__found;
    for (let height = -1, same = 0; same < 10;) {
      same = scroller.scrollHeight === height ? same + 1 : 0;
      height = scroller.scrollHeight;
      await new Promise((done) => requestAnimationFrame(done));
    }
    scroller.scrollTop = 60;
  });
  await tap(page, sheetTile(page, "properties"));
  await tap(page, sheetTile(page, "properties"));
  const scrolled = await page.evaluate(
    () => (window as unknown as { __found: Element }).__found.scrollTop
  );
  expect(scrolled).toBe(60);
});

test("a stroke on the canvas above an open sheet paints and leaves the sheet open", async ({
  page,
}) => {
  await open(page);
  await tap(page, sheetTile(page, "layers"));
  const top = (await sheet(page, "layers").boundingBox())!.y;
  const start = await undoCursor(page);

  const fingers = await Fingers.on(page);
  const a = { x: 80, y: Math.min(top - 60, 150) };
  await fingers.press(1, a);
  for (let i = 1; i <= 6; i++) {
    await fingers.move({ 1: { x: a.x + i * 20, y: a.y + i * 3 } });
  }
  await fingers.lift(1);
  await nextFrames(page);

  expect(await undoCursor(page)).toBe(start + 1);
  expect(await openSheet(page)).toBe("layers");
});

test("a slider in the Properties sheet is a trigger whose panel floats over the sheet", async ({
  page,
}) => {
  await open(page);
  await tap(page, sheetTile(page, "properties"));
  // the Tool tab is built a few frames after the sheet first opens, and its sliders can sit
  // below the sheet's foot
  await expect.poll(() => scrollToTrigger(page)).toBe(true);
  await expect.poll(() => deep(page, "trigger")).toBeDefined();
  await tapBox(page, (await deep(page, "trigger"))!);
  await expect.poll(() => deep(page, "panel")).toBeDefined();
  expect(await openSheet(page)).toBe("properties");
});

test("each layer bar command runs, undoes and redoes", async ({ page }) => {
  await open(page);
  await tap(page, sheetTile(page, "layers"));
  const bar = layerBar(page);
  await expect(bar).toBeVisible();
  const names0 = await layerNames(page);

  // Add, by its menu
  await tap(page, bar.getByText("Add", { exact: true }));
  await tapEntry(page, "Vector");
  const names1 = await layerNames(page);
  expect(names1.length).toBe(names0.length + 1);
  await undo(page);
  expect(await layerNames(page)).toEqual(names0);
  await redo(page);
  expect(await layerNames(page)).toEqual(names1);

  // Duplicate
  await tap(page, bar.getByText("Duplicate", { exact: true }));
  const names2 = await layerNames(page);
  expect(names2.length).toBe(names1.length + 1);
  await undo(page);
  expect(await layerNames(page)).toEqual(names1);
  await redo(page);
  expect(await layerNames(page)).toEqual(names2);

  // Down, then Up
  await tap(page, bar.getByText("Down", { exact: true }));
  const names3 = await layerNames(page);
  expect(names3).not.toEqual(names2);
  await undo(page);
  expect(await layerNames(page)).toEqual(names2);
  await redo(page);
  expect(await layerNames(page)).toEqual(names3);
  await tap(page, bar.getByText("Up", { exact: true }));
  expect(await layerNames(page)).toEqual(names2);

  // More: Delete
  await tap(page, bar.getByText("More", { exact: true }));
  await tapEntry(page, "Delete");
  expect((await layerNames(page)).length).toBe(names2.length - 1);
  await undo(page);
  expect(await layerNames(page)).toEqual(names2);
  await redo(page);
  expect((await layerNames(page)).length).toBe(names2.length - 1);
});

test("More, Clear empties the active layer, and undoes and redoes", async ({ page }) => {
  await open(page);
  const fingers = await Fingers.on(page);
  const a = await docToPage(page, 200, 200);
  await fingers.press(1, a);
  for (let i = 1; i <= 6; i++) {
    await fingers.move({ 1: { x: a.x + i * 10, y: a.y + i * 4 } });
  }
  await fingers.lift(1);
  await nextFrames(page);
  const painted = await undoCursor(page);

  await tap(page, sheetTile(page, "layers"));
  await tap(page, layerBar(page).getByText("More", { exact: true }));
  await tapEntry(page, "Clear");
  expect(await undoCursor(page)).toBe(painted + 1);
  await undo(page);
  expect(await undoCursor(page)).toBe(painted);
  await redo(page);
  expect(await undoCursor(page)).toBe(painted + 1);
});

test("More, Rename opens the active layer's name field", async ({ page }) => {
  await open(page);
  await tap(page, sheetTile(page, "layers"));
  await tap(page, layerBar(page).getByText("More", { exact: true }));
  await tapEntry(page, "Rename");

  const field = sheet(page, "layers").locator("input[aria-label='Layer name']");
  await expect(field).toBeVisible();
  await field.fill("Sky");
  await field.press("Enter");
  await nextFrames(page);
  const active = await page.evaluate(() => {
    const doc = (window as unknown as SheetWindow).C.doc;
    return doc.layers.find((l) => l.id === doc.activeLayer)?.name;
  });
  expect(active).toBe("Sky");
  await expect(layerBar(page).getByText("Sky", { exact: true })).toBeVisible();
});

test("a panel's title folds it from anywhere in its row", async ({ page }) => {
  await open(page);
  await page.evaluate(async () => {
    const C = (window as unknown as SheetWindow).C;
    await C.api.execTool(C, "toolmode.set(mode='SHAPE')");
  });
  await tap(page, sheetTile(page, "properties"));
  await screenPasses(page);

  const title = sheet(page, "properties").locator("panelframe-x rowframe-x").first();
  const strokeWidth = sheet(page, "properties").getByText("Stroke Width").first();
  await expect(strokeWidth).toBeVisible();
  const box = (await title.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);

  // the far right, then above the triangle
  await page.touchscreen.tap(box.x + box.width - 8, box.y + box.height - 5);
  await screenPasses(page);
  await expect(strokeWidth).toBeHidden();
  await page.touchscreen.tap(box.x + 10, box.y + 5);
  await screenPasses(page);
  await expect(strokeWidth).toBeVisible();
});

test("two check boxes select two shapes", async ({ page }) => {
  await open(page);
  await page.evaluate(async () => {
    const C = (window as unknown as SheetWindow).C;
    await C.api.execTool(C, "layer.add(type='VECTOR')");
    await C.api.execTool(C, "shape.add(type='RECT' x1=50 y1=50 x2=150 y2=150)");
    await C.api.execTool(C, "shape.add(type='ELLIPSE' x1=200 y1=50 x2=300 y2=150)");
    await C.api.execTool(C, "shape.select_none()");
  });
  await tap(page, sheetTile(page, "layers"));
  const ids = await page.evaluate(() =>
    (window as unknown as SheetWindow).C.doc.allShapes.map((s) => s.id)
  );
  expect(ids.length).toBe(2);

  const check = (id: number) =>
    sheet(page, "layers").locator(`[data-shape-id="${id}"] [data-toggle="select"]`);
  await tap(page, check(ids[0]));
  // the list builds its rows again for the new selection
  await screenPasses(page);
  await tap(page, check(ids[1]));
  const selection = await page.evaluate(() =>
    (window as unknown as SheetWindow).C.doc.selection.slice().sort()
  );
  expect(selection).toEqual(ids.slice().sort());
  await expect(check(ids[0])).toHaveAttribute("aria-checked", "true");

  // a second tap takes one out again
  await tap(page, check(ids[0]));
  expect(
    await page.evaluate(() => (window as unknown as SheetWindow).C.doc.selection.slice())
  ).toEqual([ids[1]]);
});

for (const [width, height] of [
  [393, 727],
  [360, 640],
]) {
  test(`the settings are as wide as the Properties sheet at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await tap(page, sheetTile(page, "properties"));
    // the sheet's body has 8 px of padding on each side
    const room = width - 16;
    const wide = async (tag: string) =>
      Math.round((await sheet(page, "properties").locator(tag).first().boundingBox())!.width);

    // read in the first frames, since a sheet that widens after it opens would show it
    expect(await wide("listbox-x")).toBe(room);
    const name = sheet(page, "properties").locator("textbox-x").first();
    expect(await wide("textbox-x")).toBe(room);
    expect(
      await name.evaluate((el) => [
        getComputedStyle(el).borderTopWidth,
        getComputedStyle(el.shadowRoot!.querySelector("input")!).borderTopWidth,
      ])
    ).toEqual(["1px", "0px"]);
    expect(await wide("curve-widget-x canvas")).toBe(room);

    await page.evaluate(() => {
      const C = (window as unknown as SheetWindow).C;
      return C.api.execTool(C, "toolmode.set(mode='SHAPE')").then(() => undefined);
    });
    await screenPasses(page);
    expect(await wide("panel-contents-x")).toBe(room);

    await tap(page, sheet(page, "properties").locator("tab-item-x").nth(1));
    await screenPasses(page);
    expect(await wide("tab-item-container-x")).toBe(room);
  });
}
