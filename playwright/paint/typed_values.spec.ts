import { type Page } from "@playwright/test";

import { expect, openApp, screenPasses, test } from "./app";
import { dragField, modelValue as valueOf, pageErrors, stackTop } from "./field_drag";
import { typeInto } from "./uxmodel_dom";

// F18 (U25): a number typed into a field is written once, at Enter, as one undo step, and a drag
// on the same field's slider still follows the pointer and leaves one step at the release. Each
// typed value is a step of its own. Run `pnpm run build` first

type TypedWindow = {
  C: {
    api: {
      execTool(ctx: unknown, path: string): Promise<unknown>;
      getValue(ctx: unknown, path: string): unknown;
      setValue(ctx: unknown, path: string, value: unknown): void;
    };
    toolstack: { undo(): Promise<void> };
    doc: { activeShape: number; activeLayer: number };
  };
};

const undo = async (page: Page) => {
  await page.evaluate(() => (window as unknown as TypedWindow).C.toolstack.undo());
  await screenPasses(page);
};

/** Types `text` into the field bound to `path` and ends it with `key`. */
async function typed(page: Page, path: string, text: string, key = "Enter") {
  await typeInto(page, path, text);
  await page.keyboard.press(key);
  await screenPasses(page);
}

/** Shape mode, with a rectangle on a half-opaque vector layer active, so the shape's panel is drawn. */
async function withShape(page: Page) {
  await openApp(page);
  const id = await page.evaluate(async () => {
    const C = (window as unknown as TypedWindow).C;
    await C.api.execTool(C, "toolmode.set(mode='SHAPE')");
    await C.api.execTool(C, "layer.add(type='VECTOR')");
    await C.api.execTool(C, "shape.add(x1=100 y1=100 x2=300 y2=250)");
    // the layer's opacity starts at its top, where a drag to the right moves nothing
    C.api.setValue(C, `doc.layers[${C.doc.activeLayer}].opacity`, 0.5);
    return { shape: C.doc.activeShape, layer: C.doc.activeLayer };
  });
  await screenPasses(page);
  return id;
}

/** Takes the focus from the field bound to `path`, as a click elsewhere would. */
function blurField(page: Page, path: string) {
  return page.evaluate((path) => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const box = all(document).find(
      (el) => el.tagName.toLowerCase() === "textbox-x" && el.getAttribute("datapath") === path
    ) as (Element & { dom: HTMLInputElement }) | undefined;
    box!.dom.blur();
  }, path);
}

// a value under tools is no undo step at all (paint/CLAUDE.md), so it leaves none
const stepsFor = (path: string) => (path.startsWith("tools.") ? 0 : 1);

type Ids = { shape: number; layer: number };

// each field's values are its scale times 17, 30 and 40, as opacity runs from 0 to 1
const FIELDS: { pathOf: (ids: Ids) => string; scale: number }[] = [
  ...["x1", "y1", "x2", "y2", "strokeWidth"].map((field) => ({
    pathOf: (ids: Ids) => `doc.shapes[${ids.shape}].${field}`,
    scale : 1,
  })),
  { pathOf: () => "tools.strokeWidth", scale: 1 },
  { pathOf: (ids: Ids) => `doc.layers[${ids.layer}].opacity`, scale: 0.01 },
];

/** A field's tests: `open` opens the app and gives the field's path. */
type FieldCase = {
  name: string;
  open: (page: Page) => Promise<string>;
  scale: number;
  steps: number;
};

const CASES: FieldCase[] = FIELDS.map(({ pathOf, scale }) => {
  const path0 = pathOf({ shape: 0, layer: 0 });
  return {
    name: path0.replace("[0]", "[id]"),
    open: async (page: Page) => pathOf(await withShape(page)),
    scale,
    steps: stepsFor(path0),
  };
});

/** Paint mode with the switch "Undo brush changes" set to `undo`, giving the active brush's id. */
async function withBrush(page: Page, undo: boolean) {
  await openApp(page);
  const id = await page.evaluate((undo) => {
    const C = (window as unknown as TypedWindow).C;
    C.api.setValue(C, "settings.brushUndo", undo);
    const id = C.api.getValue(C, "tools.activeBrush") as number;
    // the strength starts at its top, where a drag to the right moves nothing
    C.api.setValue(C, `tools.brushes[${id}].strength`, 0.5);
    return id;
  }, undo);
  await screenPasses(page);
  return id;
}

// F19: the brush's number fields, with the switch off (no step) and on (a step each)
for (const undo of [false, true]) {
  for (const [field, scale] of [
    ["radius", 1],
    ["spacing", 0.01],
    ["strength", 0.01],
  ] as const) {
    CASES.push({
      name: `tools.brushes[id].${field}, switch ${undo ? "on" : "off"}`,
      open: async (page: Page) => `tools.brushes[${await withBrush(page, undo)}].${field}`,
      scale,
      steps: undo ? 1 : 0,
    });
  }
}

for (const { name, open, scale, steps } of CASES) {
  const [v17, v30, v40] = [17, 30, 40].map((n) => n * scale);

  test(`${name}: a typed number is written once, at Enter, as one undo step`, async ({ page }) => {
    const path = await open(page);
    const before = await stackTop(page);
    const start = await valueOf(page, path);
    await typeInto(page, path, String(v17));
    // nothing is written while the number is being typed
    expect(await valueOf(page, path)).toBe(start);
    await page.keyboard.press("Enter");
    await screenPasses(page);
    expect(await valueOf(page, path)).toBe(v17);
    expect((await stackTop(page)) - before).toBe(steps);
  });

  test(`${name}: a blur while typing writes the number, as one undo step`, async ({ page }) => {
    const path = await open(page);
    const before = await stackTop(page);
    await typeInto(page, path, String(v17));
    await blurField(page, path);
    await screenPasses(page);
    expect(await valueOf(page, path)).toBe(v17);
    expect((await stackTop(page)) - before).toBe(steps);
  });

  test(`${name}: Escape while typing writes nothing and leaves no step`, async ({ page }) => {
    const path = await open(page);
    const before = await stackTop(page);
    const start = await valueOf(page, path);
    await typeInto(page, path, String(v17));
    await page.keyboard.press("Escape");
    await screenPasses(page);
    expect(await valueOf(page, path)).toBe(start);
    expect((await stackTop(page)) - before).toBe(0);
  });

  test(`${name}: a drag follows the slider at each move, as one step`, async ({ page }) => {
    const errors = pageErrors(page);
    const path = await open(page);
    const before = await stackTop(page);
    const start = await valueOf(page, path);
    // a slider writes values rounded to the field's places (J101), so a spacing of two places
    // needs a longer drag than 36 pixels to move at the middle
    const { middle, end } = await dragField(page, path, 6, 30);
    expect(middle.slider).not.toBe(start);
    expect(middle.model).toBeCloseTo(middle.slider, 5);
    expect(end.model).toBeCloseTo(end.slider, 5);
    expect((await stackTop(page)) - before).toBe(steps);
    expect(errors).toEqual([]);
  });

  test(`${name}: two typed values are two steps, undone one at a time`, async ({ page }) => {
    const path = await open(page);
    const before = await stackTop(page);
    const start = await valueOf(page, path);
    await typed(page, path, String(v30));
    await typed(page, path, String(v40));
    expect(await valueOf(page, path)).toBe(v40);
    expect((await stackTop(page)) - before).toBe(2 * steps);
    if (steps > 0) {
      await undo(page);
      expect(await valueOf(page, path)).toBe(v30);
      await undo(page);
      expect(await valueOf(page, path)).toBe(start);
    }
  });

  test(`${name}: a drag and then a typed value are two steps`, async ({ page }) => {
    const path = await open(page);
    const before = await stackTop(page);
    await dragField(page, path);
    await typed(page, path, String(v30));
    expect(await valueOf(page, path)).toBe(v30);
    expect((await stackTop(page)) - before).toBe(2 * steps);
  });

  test(`${name}: a typed value and then a drag are two steps`, async ({ page }) => {
    const path = await open(page);
    const before = await stackTop(page);
    await typed(page, path, String(v30));
    const { end } = await dragField(page, path);
    expect(end.model).toBeCloseTo(end.slider, 5);
    expect(end.model).not.toBe(v30);
    expect((await stackTop(page)) - before).toBe(2 * steps);
  });

  test(`${name}: Tab writes the typed value, as one step`, async ({ page }) => {
    const path = await open(page);
    const before = await stackTop(page);
    await typed(page, path, String(v30), "Tab");
    expect(await valueOf(page, path)).toBe(v30);
    expect((await stackTop(page)) - before).toBe(steps);
  });

  test(`${name}: a value that is no number writes nothing`, async ({ page }) => {
    const path = await open(page);
    const before = await stackTop(page);
    const start = await valueOf(page, path);
    await typed(page, path, "abc");
    expect(await valueOf(page, path)).toBe(start);
    expect((await stackTop(page)) - before).toBe(0);
  });
}
