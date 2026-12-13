import { test as unrecorded, type Page } from "@playwright/test";

import { expect, memoryPickers, nextFrames, openApp, screenPasses, test } from "./app";
import { modelValue, stackTop } from "./field_drag";
import { boundAt, menuRowAt, otherBrushRowAt, typeInto } from "./uxmodel_dom";

// F19: the switch "Undo brush changes" and the brush's fields it governs. With it off no change
// of a brush's settings is a step; with it on each edit is one. Run `pnpm run build` first
//
// Recording policy (UXMODEL_RECORD_SPECS): a test driven by real input is a model session and is
// recorded. Those that are not use Playwright's own `test`: the type picks and the commits at a
// press on the list or the switch reach a known fault (J90, J89, pinned in
// uxmodel_brush_pins.spec.ts), the rebuild test chooses a brush from code, which is no user
// input, and the blocked-storage test checks only that the app starts

type BrushWindow = {
  C: {
    api: {
      execTool(ctx: unknown, path: string): Promise<unknown>;
      getValue(ctx: unknown, path: string): unknown;
      setValue(ctx: unknown, path: string, value: unknown): void;
    };
    toolstack: { cur: number; length: number; undo(): Promise<void>; redo(): Promise<void> };
    tools: { activeBrush: number; brushes: { id: number }[] };
  };
};

const get = (page: Page, path: string) =>
  page.evaluate((path) => {
    const C = (window as unknown as BrushWindow).C;
    return C.api.getValue(C, path);
  }, path);

// a save or an open finishes later, so the caller polls for what it waits on
const run = (page: Page, toolpath: string) =>
  page.evaluate(async (toolpath) => {
    const C = (window as unknown as BrushWindow).C;
    await C.api.execTool(C, toolpath);
  }, toolpath);

const undo = async (page: Page) => {
  await page.evaluate(() => (window as unknown as BrushWindow).C.toolstack.undo());
  await screenPasses(page);
};

const redo = async (page: Page) => {
  await page.evaluate(() => (window as unknown as BrushWindow).C.toolstack.redo());
  await screenPasses(page);
};

type Points = Record<string, [number, number]>;

/** The B-spline points of brush `id`'s falloff, by their ids. */
async function curvePoints(page: Page, id: number): Promise<Points> {
  const text = (await get(page, `tools.brushes[${id}].falloffText`)) as string;
  type Gen = { points?: { eid: number; co: [number, number] }[] };
  const curve = JSON.parse(text) as { generators: Gen[] };
  const spline = curve.generators.find((g) => g.points !== undefined)!;
  return Object.fromEntries(spline.points!.map((p) => [String(p.eid), [p.co[0], p.co[1]]]));
}

/**
 * Presses the falloff at `at`, which adds a point, and drags 12 pixels right and up. Checks that
 * every point of `was` is where it was, and that the new point moved right and up by about as
 * much on each axis. Gives the points after the release.
 */
async function dragNewPoint(page: Page, id: number, at: { x: number; y: number }, was: Points) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await screenPasses(page);
  const pressed = await curvePoints(page, id);
  const added = Object.keys(pressed).filter((eid) => !(eid in was));
  expect(added.length).toBe(1);
  await page.mouse.move(at.x + 12, at.y - 12, { steps: 4 });
  await page.mouse.up();
  await screenPasses(page);
  const after = await curvePoints(page, id);
  for (const [eid, co] of Object.entries(was)) {
    expect(after[eid], `point ${eid}`).toEqual(co);
  }
  const [x0, y0] = pressed[added[0]];
  const [x1, y1] = after[added[0]];
  expect(x1 - x0).toBeGreaterThan(0.01);
  expect(y1 - y0).toBeCloseTo(x1 - x0, 2);
  return after;
}

const activeBrush = (page: Page) => get(page, "tools.activeBrush") as Promise<number>;

/** Clicks the drawn point `at`, then lets the screen catch up. */
async function clickAt(page: Page, at: Promise<{ x: number; y: number }>) {
  const { x, y } = await at;
  await page.mouse.click(x, y);
  await screenPasses(page);
}

/** Opens the app with the switch set to `on` through the check box, giving the active brush. */
async function withSwitch(page: Page, on: boolean) {
  await openApp(page);
  if (on) {
    await clickAt(page, boundAt(page, "settings.brushUndo"));
  }
  expect(await get(page, "settings.brushUndo")).toBe(on);
  return activeBrush(page);
}

test("the switch starts off, is no step, survives a reload, and New and Open leave it", async ({
  page,
}) => {
  await page.addInitScript(memoryPickers);
  await openApp(page);
  expect(await get(page, "settings.brushUndo")).toBe(false);

  await clickAt(page, boundAt(page, "settings.brushUndo"));
  expect(await get(page, "settings.brushUndo")).toBe(true);
  expect(await page.evaluate(() => (window as unknown as BrushWindow).C.toolstack.length)).toBe(0);

  // a second load of the page, which a recorded run follows where it would not follow a reload
  await openApp(page);
  expect(await get(page, "settings.brushUndo")).toBe(true);

  await run(page, "app.save()");
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __files: Map<string, Blob> }).__files.size)
    )
    .toBe(1);
  await clickAt(page, boundAt(page, "settings.brushUndo"));
  expect(await get(page, "settings.brushUndo")).toBe(false);
  // the file was saved with the switch on, and opening it leaves the switch off
  const opened = await page.evaluate(() => (window as unknown as { C: { doc: object } }).C.doc);
  await run(page, "app.open()");
  await expect
    .poll(() =>
      page.evaluate((d) => (window as unknown as { C: { doc: object } }).C.doc !== d, opened)
    )
    .toBe(true);
  expect(await get(page, "settings.brushUndo")).toBe(false);
  await screenPasses(page);
  // and Open leaves a switch that is on as it is, rather than putting back the default
  await clickAt(page, boundAt(page, "settings.brushUndo"));
  const reopened = await page.evaluate(() => (window as unknown as { C: { doc: object } }).C.doc);
  await run(page, "app.open()");
  await expect
    .poll(() =>
      page.evaluate((d) => (window as unknown as { C: { doc: object } }).C.doc !== d, reopened)
    )
    .toBe(true);
  expect(await get(page, "settings.brushUndo")).toBe(true);
  await screenPasses(page);
  await run(page, "app.new()");
  await screenPasses(page);
  expect(await get(page, "settings.brushUndo")).toBe(true);
});

unrecorded(
  "the app starts with the switch kept for the run alone when site data is blocked",
  async ({ page }) => {
    // reading window.localStorage throws a SecurityError when the browser blocks site data
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("Access is denied", "SecurityError");
        },
      });
    });
    await openApp(page);
    expect(await get(page, "settings.brushUndo")).toBe(false);
    await clickAt(page, boundAt(page, "settings.brushUndo"));
    expect(await get(page, "settings.brushUndo")).toBe(true);
  }
);

for (const on of [false, true]) {
  const position = on ? "on" : "off";

  test(`switch ${position}: two renames are ${on ? "two steps" : "no step"}, each written at Enter`, async ({
    page,
  }) => {
    const id = await withSwitch(page, on);
    const path = `tools.brushes[${id}].name`;
    const before = await stackTop(page);
    const start = await get(page, path);

    await typeInto(page, path, "Soft");
    // nothing is written while the name is being typed
    expect(await get(page, path)).toBe(start);
    await page.keyboard.press("Enter");
    await screenPasses(page);
    await typeInto(page, path, "Hard");
    await page.keyboard.press("Enter");
    await screenPasses(page);

    expect(await get(page, path)).toBe("Hard");
    expect((await stackTop(page)) - before).toBe(on ? 2 : 0);
    if (on) {
      await undo(page);
      expect(await get(page, path)).toBe("Soft");
      await undo(page);
      expect(await get(page, path)).toBe(start);
    }
  });

  test(`switch ${position}: Escape in the name field writes nothing`, async ({ page }) => {
    const id = await withSwitch(page, on);
    const path = `tools.brushes[${id}].name`;
    const before = await stackTop(page);
    const start = await get(page, path);
    await typeInto(page, path, "Soft");
    await page.keyboard.press("Escape");
    await screenPasses(page);
    expect(await get(page, path)).toBe(start);
    expect((await stackTop(page)) - before).toBe(0);
  });

  unrecorded(
    `switch ${position}: two picks in the type list are ${on ? "two steps" : "no step"}`,
    async ({ page }) => {
      const id = await withSwitch(page, on);
      const path = `tools.brushes[${id}].type`;
      const before = await stackTop(page);
      const start = await get(page, path);

      for (const name of ["Blur", "Draw"]) {
        await clickAt(page, boundAt(page, path));
        await clickAt(page, menuRowAt(page, name));
      }
      expect(await get(page, path)).toBe(start);
      expect((await stackTop(page)) - before).toBe(on ? 2 : 0);
      if (on) {
        await undo(page);
        expect(await get(page, path)).not.toBe(start);
      }
    }
  );

  test(`switch ${position}: a falloff drag moves its point and no other, alone and after another`, async ({
    page,
  }) => {
    const id = await withSwitch(page, on);
    const at = await boundAt(page, `tools.brushes[${id}].falloff`);
    const before = await stackTop(page);
    const start = await curvePoints(page, id);

    // the first drag adds a point at the press and moves it; the second does so elsewhere
    const first = await dragNewPoint(page, id, { x: at.x - 30, y: at.y }, start);
    const second = await dragNewPoint(page, id, { x: at.x + 40, y: at.y - 40 }, first);
    expect(Object.keys(second).length).toBe(Object.keys(start).length + 2);
    // with the switch on each drag, its add included, is one step (J99)
    await expect.poll(() => stackTop(page)).toBe(before + (on ? 2 : 0));
    if (on) {
      await undo(page);
      expect(await curvePoints(page, id)).toEqual(first);
      await redo(page);
      expect(await curvePoints(page, id)).toEqual(second);
    }
  });

  test(`switch ${position}: Escape during a falloff drag puts the curve back`, async ({ page }) => {
    const id = await withSwitch(page, on);
    const path = `tools.brushes[${id}].falloffText`;

    const at = await boundAt(page, `tools.brushes[${id}].falloff`);
    const start = await get(page, path);
    const before = await stackTop(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await nextFrames(page);
    // the press adds a point, and the drag moves it
    const added = await get(page, path);
    expect(added).not.toBe(start);

    await page.mouse.move(at.x + 10, at.y + 15, { steps: 4 });
    await nextFrames(page);
    expect(await get(page, path)).not.toBe(added);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await screenPasses(page);
    // the add is part of the gesture, so Escape takes it back too, and leaves no step (J99)
    expect(await get(page, path)).toBe(start);
    expect(await stackTop(page)).toBe(before);
  });
}

test("the fields follow the brush chosen in the list: a rename reaches it and not the first", async ({
  page,
}) => {
  const first = await withSwitch(page, false);
  const firstName = await get(page, `tools.brushes[${first}].name`);
  await clickAt(page, otherBrushRowAt(page));
  const second = await activeBrush(page);
  expect(second).not.toBe(first);

  await typeInto(page, `tools.brushes[${second}].name`, "Chosen");
  await page.keyboard.press("Enter");
  await screenPasses(page);
  expect(await get(page, `tools.brushes[${second}].name`)).toBe("Chosen");
  expect(await get(page, `tools.brushes[${first}].name`)).toBe(firstName);
});

test("a radius dragged in the panel changes the active brush and no other", async ({ page }) => {
  // the model has no term for a brush that is not active (J100), so this test is what sees it
  const id = await withSwitch(page, true);
  const others = () =>
    page.evaluate(
      (id) =>
        (
          window as unknown as { C: { tools: { brushes: { id: number; radius: number }[] } } }
        ).C.tools.brushes
          .filter((b) => b.id !== id)
          .map((b) => b.radius),
      id
    );
  const before = await others();
  const start = await modelValue(page, `tools.brushes[${id}].radius`);
  const at = await boundAt(page, `tools.brushes[${id}].radius`, "numslider-x");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y, { steps: 8 });
  await page.mouse.up();
  await screenPasses(page);
  expect(await modelValue(page, `tools.brushes[${id}].radius`)).not.toBe(start);
  expect(await others()).toEqual(before);
});

unrecorded(
  "a radius typed and not committed when another brush is chosen never reaches that brush",
  async ({ page }) => {
    const first = await withSwitch(page, true);
    const radius = (id: number) => modelValue(page, `tools.brushes[${id}].radius`);
    const firstBefore = await radius(first);
    const others = await page.evaluate(() =>
      (window as unknown as BrushWindow).C.tools.brushes.map((b) => b.id)
    );
    const second = others.find((id) => id !== first)!;
    const secondBefore = await radius(second);

    await typeInto(page, `tools.brushes[${first}].radius`, "77");
    // the field was scrolled into view, which can leave the list under the editor's header
    const field = await boundAt(page, `tools.brushes[${first}].radius`);
    await page.mouse.move(field.x, field.y);
    await page.mouse.wheel(0, -1000);
    await nextFrames(page);
    await clickAt(page, otherBrushRowAt(page));
    expect(await activeBrush(page)).toBe(second);

    expect(await radius(second)).toBe(secondBefore);
    // the press on the list takes the focus first, and the blur writes the value to its own brush
    expect(firstBefore).not.toBe(77);
    expect(await radius(first)).toBe(77);
  }
);

unrecorded(
  "a radius typed and not committed when the switch flips is written to its brush",
  async ({ page }) => {
    const id = await withSwitch(page, false);
    const path = `tools.brushes[${id}].radius`;
    const start = await modelValue(page, path);

    await typeInto(page, path, "77");
    await clickAt(page, boundAt(page, "settings.brushUndo"));
    expect(await get(page, "settings.brushUndo")).toBe(true);
    expect(start).not.toBe(77);
    expect(await modelValue(page, path)).toBe(77);
  }
);

unrecorded(
  "a radius typed and not committed when the fields are rebuilt with the focus in it is written to its brush",
  async ({ page }) => {
    const first = await withSwitch(page, true);
    const radius = (id: number) => modelValue(page, `tools.brushes[${id}].radius`);
    const firstBefore = await radius(first);
    await typeInto(page, `tools.brushes[${first}].radius`, "77");

    // a choice of brush that takes no focus, as a command run from elsewhere would make it
    const second = await page.evaluate(() => {
      const C = (window as unknown as BrushWindow).C;
      const id = C.tools.brushes.find((b) => b.id !== C.tools.activeBrush)!.id;
      C.api.setValue(C, "tools.activeBrush", id);
      return id;
    });
    const secondBefore = await radius(second);
    await screenPasses(page);
    await page.keyboard.press("Enter");
    await screenPasses(page);

    expect(await radius(second)).toBe(secondBefore);
    expect(firstBefore).not.toBe(77);
    expect(await radius(first)).toBe(77);
  }
);

/** The rectangle of the visible element with tag `tag`, and bound to `datapath` when given, scrolled into view. */
function rectOf(page: Page, tag: string, datapath?: string) {
  return page.evaluate(
    ({ tag, datapath }) => {
      const all = (root: ParentNode): Element[] =>
        Array.from(root.querySelectorAll("*")).flatMap((el) => [
          el,
          ...(el.shadowRoot ? all(el.shadowRoot) : []),
        ]);
      const el = all(document).find(
        (el) =>
          el.tagName.toLowerCase() === tag &&
          (datapath === undefined || el.getAttribute("datapath") === datapath) &&
          el.checkVisibility()
      );
      // an editor clips what is below its fold
      el?.scrollIntoView({ block: "center" });
      const r = el?.getBoundingClientRect();
      return r && { x: r.left, y: r.top, width: r.width, height: r.height };
    },
    { tag, datapath }
  );
}

/** Presses at (x, y), moves 20 pixels in four steps, and releases. */
async function dragFrom(page: Page, x: number, y: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 20, { steps: 4 });
  await page.mouse.up();
  await screenPasses(page);
}

test("J85: two clicks on a number field's arrow are two undo steps", async ({ page }) => {
  // each click on an arrow starts a new undo step in the library (UIBase.beginUndoStep)
  const id = await withSwitch(page, true);
  const path = `tools.brushes[${id}].radius`;
  const before = await stackTop(page);
  const start = await modelValue(page, path);

  const r = (await rectOf(page, "numslider-x", path))!;
  // the slider reads the arrow under the pointer from a move before the press
  await page.mouse.move(r.x + r.width - 4, r.y + r.height / 2);
  await nextFrames(page);
  for (let i = 0; i < 2; i++) {
    await page.mouse.down();
    await page.mouse.up();
    await screenPasses(page);
  }
  expect(await modelValue(page, path)).toBe(start + 2);
  expect((await stackTop(page)) - before).toBe(2);
  await undo(page);
  expect(await modelValue(page, path)).toBe(start + 1);
  await undo(page);
  expect(await modelValue(page, path)).toBe(start);
});

test("J86: a hue drag after another colour drag is an undo step of its own", async ({ page }) => {
  // the colour picker's hue field starts a new undo step at a press, as its saturation field does
  const id = await withSwitch(page, true);
  const path = `tools.brushes[${id}].colorText`;
  const before = await stackTop(page);
  // opening the picker leaves no step (J91)
  await clickAt(page, boundAt(page, `tools.brushes[${id}].color`));
  expect((await stackTop(page)) - before).toBe(0);

  const sv = await rectOf(page, "satvalfield-x");
  expect(sv).toBeDefined();
  await dragFrom(page, sv!.x + sv!.width / 3, sv!.y + sv!.height / 3);
  const afterSatVal = await get(page, path);
  expect((await stackTop(page)) - before).toBe(1);

  const hue = (await rectOf(page, "huefield-x"))!;
  await dragFrom(page, hue.x + hue.width / 4, hue.y + hue.height / 2);
  expect(await get(page, path)).not.toBe(afterSatVal);
  expect((await stackTop(page)) - before).toBe(2);
  await undo(page);
  expect(await get(page, path)).toBe(afterSatVal);
});

for (const on of [false, true]) {
  test(`J91: switch ${on ? "on" : "off"}, opening the colour picker leaves no step and keeps a saved picture saved`, async ({
    page,
  }) => {
    // the button sets the popup's picker to its colour through an undoable set
    // (ui_colorpicker2.ts:1557, 1384-1388); the app's toolstack declines a write of the held value
    await page.addInitScript(memoryPickers);
    const id = await withSwitch(page, on);
    await run(page, "app.save()");
    await expect.poll(() => get(page, "doc.unsaved")).toBe(false);
    const path = `tools.brushes[${id}].colorText`;
    const before = await stackTop(page);
    const start = await get(page, path);
    await clickAt(page, boundAt(page, `tools.brushes[${id}].color`));
    expect(await get(page, path)).toBe(start);
    expect(await stackTop(page)).toBe(before);
    expect(await get(page, "doc.unsaved")).toBe(false);
  });
}

test("J98: a colour typed into the picker's text box is an undo step of its own", async ({
  page,
}) => {
  // the picker's text box starts a new undo step when it takes the focus, and the break reaches
  // the picker, which writes the colour
  const id = await withSwitch(page, true);
  const path = `tools.brushes[${id}].colorText`;
  const before = await stackTop(page);
  await clickAt(page, boundAt(page, `tools.brushes[${id}].color`));
  const sv = (await rectOf(page, "satvalfield-x"))!;
  await dragFrom(page, sv.x + sv.width / 3, sv.y + sv.height / 3);
  expect((await stackTop(page)) - before).toBe(1);
  const afterDrag = await get(page, path);

  const box = await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const picker = all(document).find((el) => el.tagName === "COLORPICKER-X")!;
    // the picker's own text box, not one inside its sliders
    const text = all(picker.shadowRoot ?? picker).find(
      (el) => el.tagName === "TEXTBOX-X" && (el.getRootNode() as ShadowRoot).host === picker
    )!;
    const r = text.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
  await page.keyboard.press("Control+a");
  await page.keyboard.type("#ff0000");
  await page.keyboard.press("Enter");
  await screenPasses(page);
  expect(await get(page, path)).toContain("1,0,0");
  expect((await stackTop(page)) - before).toBe(2);
  await undo(page);
  expect(await get(page, path)).toBe(afterDrag);
});

test("J99: with the switch on, each falloff gesture is one step, and a still click on a point is none", async ({
  page,
}) => {
  // the curve editor's press selects or adds, then drags; the select and the drag are no steps,
  // and the release commits one step for a curve it changed (curve1d_bspline.ts)
  const id = await withSwitch(page, true);
  const path = `tools.brushes[${id}].falloffText`;
  const at = await boundAt(page, `tools.brushes[${id}].falloff`);
  const point = { x: at.x - 30, y: at.y };
  const before = await stackTop(page);
  const start = await get(page, path);

  // a click on empty space adds a point: one step, which one Ctrl+Z takes back
  await page.mouse.click(point.x, point.y);
  await screenPasses(page);
  const added = await get(page, path);
  expect(added).not.toBe(start);
  expect((await stackTop(page)) - before).toBe(1);
  await undo(page);
  expect(await get(page, path)).toBe(start);
  await redo(page);
  await screenPasses(page);
  expect(await get(page, path)).toBe(added);

  // a click on that point selects it and moves nothing, which leaves no step
  await page.mouse.click(point.x, point.y);
  await screenPasses(page);
  expect(await get(page, path)).toBe(added);
  expect((await stackTop(page)) - before).toBe(1);

  // a drag of it is one step, which one Ctrl+Z takes back
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 10, point.y - 10, { steps: 4 });
  await page.mouse.up();
  await screenPasses(page);
  expect(await get(page, path)).not.toBe(added);
  expect((await stackTop(page)) - before).toBe(2);
  await undo(page);
  expect(await get(page, path)).toBe(added);
});

test("J87: with the switch on, the curve's Interpolating check is one step, which one undo takes back", async ({
  page,
}) => {
  // the check is bound to falloff.active.interpolating, a path below the curve, so its write is an
  // ordinary datapath set; it once wrote the curve in place, which the undoable write saw as no change
  const id = await withSwitch(page, true);
  const path = `tools.brushes[${id}].falloffText`;
  const before = await stackTop(page);
  const start = await get(page, path);

  const at = await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const curve = all(document).find((el) => el.tagName === "CURVE-WIDGET-X")!;
    const inside = all(curve.shadowRoot!);
    // the editor builds two checks, Interpolating and then Clip To Range in its Range panel
    const target = inside.find((el) => el.tagName === "CHECK-X");
    target!.scrollIntoView({ block: "center" });
    const r = target!.getBoundingClientRect();
    return { x: r.left + 8, y: r.top + r.height / 2 };
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  await screenPasses(page);

  const checked = await get(page, path);
  expect(checked).not.toBe(start);
  expect(JSON.parse(checked as string).generators[1].interpolating).toBe(true);
  expect((await stackTop(page)) - before).toBe(1);
  await undo(page);
  expect(await get(page, path)).toBe(start);
  await redo(page);
  expect(await get(page, path)).toBe(checked);
});
