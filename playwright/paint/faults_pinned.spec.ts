import { type Page } from "@playwright/test";

import { docToPage, expect, nextFrames, openApp, screenPasses, test } from "./app";
import {
  finish,
  plant,
  rows,
  type Finished,
  run,
  shapeSetup,
  startProbe,
  touchScreen,
} from "./gestures";
import {
  canvasViews,
  commandAt,
  pointAtCanvas,
  questionsOpen,
  splitCanvas,
} from "./uxmodel_canvases";
import { openRows, typeInto } from "./uxmodel_dom";
import { openReader } from "./uxmodel_states";

// Faults of the paint app's Layers list and canvas, pinned as the app behaves today. The step
// that fixes one flips its test. tests/paint/faults_pinned.test.ts pins the ones a unit test can
// reach

type FaultWindow = {
  C: {
    doc: { activeLayer: number; layers: { id: number; visible: boolean }[] };
    toolstack: { cur: number; length: number };
    api: { execTool(ctx: unknown, path: string): Promise<unknown> };
  };
};

type LockWindow = {
  C: {
    toolstack: {
      activeHandler: unknown;
      protect(label: string, cb: () => Promise<unknown>): Promise<unknown>;
    };
  };
  letGo(): void;
  gestureProbe: { finish(): Finished };
};
type PickWindow = { C: { doc: { allShapes: { x1: number; y1: number }[] } } };

const row = (page: Page, id: number) => page.locator(`paint-layer-list-x [data-layer-id="${id}"]`);

function activeLayer(page: Page) {
  return page.evaluate(() => (window as unknown as FaultWindow).C.doc.activeLayer);
}

function toolstack(page: Page) {
  return page.evaluate(() => {
    const { cur, length } = (window as unknown as FaultWindow).C.toolstack;
    return { cur, length };
  });
}

test("FAULT: the visibility toggle's step has no memory estimate, which the next command logs", async ({
  page,
}) => {
  await openApp(page);
  const logged: string[] = [];
  page.on("console", (message) => logged.push(message.text()));
  const warned = () => logged.filter((text) => text.includes("calcUndoMem: implement me!"));

  // the toggle writes through DataPathSetOp (controller_ops.ts), which keeps ToolOp's
  // calcUndoMem; the tool stack measures the steps it holds before it runs another command,
  // and a second write to the same path folds into the first without running one
  const id = await activeLayer(page);
  await row(page, id).locator('[data-toggle="visible"]').click();
  await nextFrames(page);
  expect(warned()).toEqual([]);
  await row(page, id).locator('[data-toggle="locked"]').click();
  await nextFrames(page);
  expect(warned()).not.toEqual([]);
});

test("FAULT: a press on the active layer's row runs nothing", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const C = (window as unknown as FaultWindow).C;
    return C.api.execTool(C, "layer.add(type='RASTER')");
  });
  await nextFrames(page);
  const active = await activeLayer(page);
  const before = await toolstack(page);

  // layer_list.ts:355 returns before running layer.set_active when the row is already active
  await row(page, active).locator("[data-name]").click();
  await nextFrames(page);
  expect(await toolstack(page)).toEqual(before);
  expect(await activeLayer(page)).toBe(active);
});

const editors = (page: Page) => page.locator("paint-layer-list-x input");

function layerNames(page: Page) {
  return page.evaluate(() =>
    (window as unknown as { C: { doc: { layers: { name: string }[] } } }).C.doc.layers.map(
      (l) => l.name
    )
  );
}

// the name text is about 17 pixels high, in a taller row, and the whole row takes the double-click
test("F26: the whole layer row takes the double-click that renames a layer", async ({ page }) => {
  await openApp(page);
  const id = await activeLayer(page);
  const name = (await row(page, id).locator("[data-name]").boundingBox())!;
  const whole = (await row(page, id).boundingBox())!;
  expect(Math.min(name.width, name.height)).toBeCloseTo(17, 0);
  expect(whole.height).toBeGreaterThan(name.height + 2);

  await page.mouse.dblclick(name.x + name.width / 2, whole.y + 1);
  await expect(editors(page)).toHaveCount(1);
  // a double-click in the field selects a word, and keeps the field open
  const field = (await editors(page).boundingBox())!;
  await page.mouse.dblclick(field.x + 5, field.y + field.height / 2);
  await nextFrames(page);
  await expect(editors(page)).toHaveCount(1);
});

test("F26: a double-click on a row's visibility or lock button starts no rename", async ({
  page,
}) => {
  await openApp(page);
  const id = await activeLayer(page);
  for (const toggle of ["visible", "locked"]) {
    await row(page, id).locator(`[data-toggle="${toggle}"]`).dblclick();
    await nextFrames(page);
    await expect(editors(page)).toHaveCount(0);
    // each click above rebuilt the row; one double-click alone is kept from the row by the button
    await row(page, id).locator(`[data-toggle="${toggle}"]`).dispatchEvent("dblclick");
    await nextFrames(page);
    await expect(editors(page)).toHaveCount(0);
  }
});

// a click on a row not active makes it active, as the first click of a double-click does too
test("F26: a click makes a layer active, and a double-click on another row makes it active and renames it", async ({
  page,
}) => {
  await openApp(page);
  await page.evaluate(() => {
    const C = (window as unknown as FaultWindow).C;
    return C.api.execTool(C, "layer.add(type='RASTER')");
  });
  await nextFrames(page);
  const [bottom, top] = (await page.evaluate(() =>
    (window as unknown as FaultWindow).C.doc.layers.map((l) => l.id)
  )) as number[];
  expect(await activeLayer(page)).toBe(top);
  const before = await toolstack(page);

  await row(page, bottom).locator("[data-name]").click();
  await nextFrames(page);
  expect(await activeLayer(page)).toBe(bottom);
  // layer.set_active is NO_UNDO since F16, so making a layer active is no step
  expect(await toolstack(page)).toEqual(before);
  await expect(editors(page)).toHaveCount(0);

  await row(page, top).dblclick();
  await nextFrames(page);
  expect(await activeLayer(page)).toBe(top);
  await expect(editors(page)).toHaveCount(1);
  expect(await toolstack(page)).toEqual(before);
});

// Enter and a click elsewhere keep the name as one undo step; Escape keeps nothing
test("F26: Enter, a click elsewhere and Escape end a rename; a kept name is one undo step", async ({
  page,
}) => {
  await openApp(page);
  const id = await activeLayer(page);
  const [first] = await layerNames(page);
  const rename = async (text: string, end: () => Promise<void>) => {
    await row(page, id).dblclick();
    await expect(editors(page)).toHaveCount(1);
    await nextFrames(page);
    await page.keyboard.type(text);
    await end();
    await nextFrames(page);
    await expect(editors(page)).toHaveCount(0);
  };
  const start = await toolstack(page);

  await rename("Ink", () => page.keyboard.press("Enter"));
  expect(await layerNames(page)).toEqual(["Ink"]);
  expect(await toolstack(page)).toEqual({ cur: start.cur + 1, length: start.length + 1 });
  await page.keyboard.press("Control+z");
  await screenPasses(page);
  expect(await layerNames(page)).toEqual([first]);
  expect(await toolstack(page)).toEqual({ cur: start.cur, length: start.length + 1 });

  await rename("Wash", () => page.keyboard.press("Escape"));
  expect(await layerNames(page)).toEqual([first]);
  expect(await toolstack(page)).toEqual({ cur: start.cur, length: start.length + 1 });

  // the canvas keeps focus where it was, so only the press itself can end the rename
  const at = await docToPage(page, 300, 300);
  await rename("Line", async () => {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.up();
  });
  await screenPasses(page);
  expect(await layerNames(page)).toEqual(["Line"]);
  // and the label under the list, which takes no focus either
  const list = (await page.locator("paint-layer-list-x").boundingBox())!;
  await rename("Fill", () => page.mouse.click(list.x + 150, list.y + list.height + 8));
  expect(await layerNames(page)).toEqual(["Fill"]);
});

// F24 and F25: a press while something else holds the app starts nothing. A second pointer's
// press during a gesture is held by the gesture's run, and its moves and release reach no op,
// since the op's pointer modal takes its own pointer alone

test("F24: a second pointer during a stroke starts nothing", async ({ page }) => {
  await openReader(page);
  const touch = await touchScreen(page);
  await startProbe(page);
  const a = await docToPage(page, 300, 300);
  const b = await docToPage(page, 500, 300);

  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y);
  await touch.start(b);
  await touch.move({ x: b.x + 30, y: b.y });
  await touch.end();
  await page.mouse.move(a.x + 80, a.y);
  await page.mouse.up();

  const done = await finish(page);
  expect(rows(done)).toEqual([
    "canvas.paint stroke.press",
    "canvas.paint stroke.move",
    "canvas.paint held press",
    "canvas.paint stroke.move",
    "canvas.paint stroke.release",
  ]);
  expect(done.records.flatMap((r) => r.problems)).toEqual([]);
  expect(done.unaccounted).toEqual([]);
  expect(done.events.filter((e) => e.phase === "start").map((e) => e.toolpath)).toEqual([
    "paint.stroke",
  ]);
  expect(await toolstack(page)).toEqual({ cur: 0, length: 1 });
});

test("F24: a second pointer during a pick drags nothing", async ({ page }) => {
  await openReader(page);
  await shapeSetup(page);
  await run(page, "shape.add(x1=300 y1=100 x2=400 y2=200)");
  await run(page, "shape.select_none()");
  const touch = await touchScreen(page);
  const at = () =>
    page.evaluate(() => (window as unknown as PickWindow).C.doc.allShapes.map((s) => [s.x1, s.y1]));
  const before = await at();
  await startProbe(page);
  const s1 = await docToPage(page, 100, 150);
  const s2 = await docToPage(page, 300, 150);

  await page.mouse.move(s1.x, s1.y);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) {
    await page.mouse.move(s1.x + i * 10, s1.y);
  }
  await touch.start(s2);
  await touch.move({ x: s2.x + 30, y: s2.y + 30 });
  await touch.end();
  await page.mouse.up();

  const done = await finish(page);
  expect(rows(done)).toEqual([
    "canvas.shape pick.press",
    "canvas.shape pick.move.drag",
    "canvas.shape pick.moving.move",
    "canvas.shape pick.moving.move",
    "canvas.shape pick.moving.move",
    "canvas.shape held press",
    "canvas.shape pick.moving.release",
  ]);
  expect(done.records.flatMap((r) => r.problems)).toEqual([]);
  expect(done.unaccounted).toEqual([]);
  const ran = done.events.filter((e) => e.phase === "start").map((e) => e.toolpath);
  expect(ran.filter((path) => path === "shape.translate")).toHaveLength(1);
  // the first shape moved, and the second stayed where it was
  const after = await at();
  expect(after.map((p, i) => p[0] !== before[i][0] || p[1] !== before[i][1])).toEqual([
    true,
    false,
  ]);
});

type DropWindow = LockWindow & {
  C: {
    lastRefusal: string;
    canvas: { _area_id: number };
    api: { getValue(ctx: unknown, path: string): unknown };
  };
};

/** What a dropped press must leave as it was. */
function untouched(page: Page) {
  return page.evaluate(() => {
    const C = (window as unknown as DropWindow).C;
    const { cur, length } = (C as unknown as FaultWindow["C"]).toolstack;
    return {
      cur,
      length,
      unsaved  : C.api.getValue(C, "doc.unsaved"),
      refusal  : C.lastRefusal,
      inUse    : C.canvas._area_id,
      selection: `${String(C.api.getValue(C, "doc.selectionCount"))} ${String(C.api.getValue(C, "doc.activeShape"))}`,
      modal    : C.toolstack.activeHandler !== undefined,
    };
  });
}

/** Holds the toolstack's lock (toolstack.ts, private) until `letGo`. */
function holdLock(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as LockWindow;
    void w.C.toolstack.protect(
      "a held lock",
      () => new Promise<void>((resolve) => (w.letGo = resolve))
    );
  });
}

// the press is dropped, not queued: nothing starts once the lock frees, on the canvas not in use
// as on the one in use, and a press on a locked layer shows no refusal
test("F25: a click while the toolstack's lock is busy starts nothing and changes nothing", async ({
  page,
}) => {
  await openReader(page);
  await splitCanvas(page);
  // an update pass moves the context's active area, which names the canvas while none is in use
  await screenPasses(page);
  await startProbe(page);
  const before = await untouched(page);
  expect(before).toMatchObject({ unsaved: false, refusal: "", modal: false });
  const areas = (await canvasViews(page)).map((v) => v.areaId);
  const other = areas.findIndex((id) => id !== before.inUse);

  for (const n of [other, 1 - other]) {
    const at = await docToPage(page, 300, 300, n);
    await page.mouse.move(at.x, at.y);
    await holdLock(page);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y);
    await page.mouse.up();
    await page.evaluate(() => (window as unknown as LockWindow).letGo());
    await screenPasses(page);
    expect(await untouched(page)).toEqual(before);
  }
  const done = await finish(page);
  expect(rows(done)).toEqual(["canvas.paint press.ignored", "canvas.paint press.ignored"]);
  expect(done.records.flatMap((r) => r.problems)).toEqual([]);
  expect(done.unaccounted).toEqual([]);

  await row(page, await activeLayer(page))
    .locator('[data-toggle="locked"]')
    .click();
  await screenPasses(page);
  const locked = await untouched(page);
  const at = await docToPage(page, 300, 300, 1 - other);
  await page.mouse.move(at.x, at.y);
  await holdLock(page);
  await page.mouse.down();
  await page.mouse.up();
  await page.evaluate(() => (window as unknown as LockWindow).letGo());
  await screenPasses(page);
  expect(await untouched(page)).toEqual(locked);
});

// a press on one canvas during a pan on the other, on a shape it would pick, picks nothing and
// leaves the canvas in use; once the pan ends, the same press picks the shape
test("F24: a press on another canvas during a gesture starts nothing and changes nothing", async ({
  page,
}) => {
  await openApp(page);
  await shapeSetup(page);
  await splitCanvas(page);
  const touch = await touchScreen(page);
  const before = await untouched(page);
  const inUse = before.inUse;
  const pan = (await canvasViews(page)).findIndex((v) => v.areaId === inUse);
  const other = 1 - pan;
  const from = await docToPage(page, 400, 400, pan);
  const shape = await docToPage(page, 150, 150, other);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(from.x + 30, from.y, { steps: 3 });
  await touch.start(shape);
  await touch.move({ x: shape.x + 20, y: shape.y + 20 });
  await touch.end();
  await screenPasses(page);
  expect(await untouched(page)).toEqual({ ...before, modal: true });
  await page.mouse.up({ button: "middle" });
  await screenPasses(page);
  expect(await untouched(page)).toEqual(before);

  await touch.start(shape);
  await touch.end();
  await screenPasses(page);
  const after = await untouched(page);
  expect(after.selection).not.toEqual(before.selection);
  expect(after.inUse).not.toEqual(inUse);
});

// No route in the app starts a stroke after its own release; the `late` plant does. The stroke
// then holds the modal with no button down, and every canvas drops presses until that pointer is
// released again: the next click's press is ignored, and its move and release end the stroke
test("PLANTED: a stroke started after its release blocks every canvas until the next release", async ({
  page,
}) => {
  await openReader(page);
  await splitCanvas(page);
  await plant(page, "late");
  await startProbe(page);
  const before = await untouched(page);
  const views = await canvasViews(page);
  const n = views.findIndex((v) => v.areaId === before.inUse);
  const first = await docToPage(page, 300, 300, n);
  const other = await docToPage(page, 300, 300, 1 - n);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(300);
  await screenPasses(page);
  const stuck = { ...before, cur: 0, length: 1, unsaved: true, modal: true };
  expect(await untouched(page)).toEqual(stuck);

  await page.mouse.move(other.x, other.y);
  await page.mouse.down();
  await page.mouse.up();
  await screenPasses(page);
  expect(await untouched(page)).toEqual({ ...stuck, modal: false });
  const done = await finish(page);
  expect(rows(done)).toEqual([
    "canvas.paint stroke.press",
    "canvas.paint stroke.move",
    "canvas.paint press.ignored",
    "canvas.paint stroke.release",
  ]);
  expect(done.records.flatMap((r) => r.problems)).toEqual([]);
  expect(done.unaccounted).toEqual([
    `stroke.move on canvas ${before.inUse} came after a pointermove on canvas ${views[1 - n].areaId}`,
    `stroke.release on canvas ${before.inUse} came after a pointerup on canvas ${views[1 - n].areaId}`,
  ]);
});

// F24 guards presses only: onViewWheel (canvas_editor.ts) zooms and marks its canvas in use with
// no look at pointer.blocked, so a wheel over the other canvas during a stroke zooms that canvas
// and moves the canvas in use while the stroke runs; the stroke ends as it would alone
test("FAULT: a wheel over another canvas during a stroke zooms it and takes the canvas in use", async ({
  page,
}) => {
  await openApp(page);
  await splitCanvas(page);
  const before = await untouched(page);
  const views = await canvasViews(page);
  const stroke = views.findIndex((v) => v.areaId === before.inUse);
  const other = 1 - stroke;
  const from = await docToPage(page, 300, 300, stroke);
  const over = await docToPage(page, 300, 300, other);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y, { steps: 3 });
  await nextFrames(page);
  // the held mouse goes on to the other canvas, where the wheel turns; the stroke holds the moves
  await page.mouse.move(over.x, over.y, { steps: 3 });
  await page.mouse.wheel(0, -100);
  await screenPasses(page);
  const during = await untouched(page);
  expect(during.modal).toBe(true);
  expect(during.inUse).toBe(views[other].areaId);
  expect((await canvasViews(page))[other].zoom).toBeGreaterThan(views[other].zoom);

  await page.mouse.up();
  await screenPasses(page);
  // the stroke is the one step: a zoom is no step
  const after = await untouched(page);
  expect(after).toMatchObject({ modal: false, length: before.length + 1, cur: before.cur + 1 });
  expect(after.inUse).toBe(views[other].areaId);
  expect((await canvasViews(page))[stroke].zoom).toBe(views[stroke].zoom);
});

// A canvas measures its view when it first draws, and a zoom key reads the middle of the view from
// that measure (canvas_editor.ts _viewCenter). A key that reaches a freshly split canvas before
// its first draw therefore zooms about the view's top left corner. The test sends the key from
// the task that finds the new view unmeasured, once the screen routes keys to it
test("FAULT: a zoom key on a canvas not yet drawn zooms about its corner", async ({ page }) => {
  await openReader(page);
  const zoomed = await page.evaluate(
    () =>
      new Promise<{ width: number; size: number[]; before: number[]; after: number[] }>(
        (resolve) => {
          type Canvas = {
            panX: number;
            panY: number;
            zoom: number;
            view?: { width: number; canvas: HTMLCanvasElement };
            constructor: { define(): { areaname: string } };
          };
          type Screen = {
            sareas: { area?: Canvas }[] & { active?: { area?: Canvas } };
            splitArea(sarea: unknown, t: number, horiz: boolean): void;
          };
          const screen = (window as unknown as { C: { screen: Screen } }).C.screen;
          // the frame loop measures a view on its first animation frame, so frames are held
          // until the key is sent; otherwise a frame that lands first makes the canvas drawn
          const raf = window.requestAnimationFrame;
          const held: FrameRequestCallback[] = [];
          window.requestAnimationFrame = (callback) => held.push(callback);
          const canvases = () =>
            screen.sareas
              .map((s) => s.area)
              .filter((a) => a?.constructor.define().areaname === "paint_canvas");
          screen.splitArea(
            screen.sareas.find((s) => s.area?.constructor.define().areaname === "paint_canvas"),
            0.5,
            false
          );
          const tick = () => {
            const canvas = canvases()[1];
            const view = canvas?.view;
            if (canvas !== undefined && view?.canvas.isConnected === true) {
              const rect = view.canvas.getBoundingClientRect();
              const [x, y] = [rect.left + rect.width / 2, rect.top + rect.height / 2];
              // the screen sends keys to the area the mouse last went over; the point is
              // looked up through shadow roots, since the screen's host hides the area
              let target = document.elementFromPoint(x, y);
              while (target?.shadowRoot) {
                const inner = target.shadowRoot.elementFromPoint(x, y);
                if (inner === null || inner === target) {
                  break;
                }
                target = inner;
              }
              for (const type of ["mouseover", "mousemove"]) {
                target?.dispatchEvent(
                  new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, composed: true })
                );
              }
              if (screen.sareas.active?.area === canvas) {
                const width = view.width;
                const before = [canvas.panX, canvas.panY, canvas.zoom];
                window.dispatchEvent(
                  new KeyboardEvent("keydown", {
                    key    : "=",
                    code   : "Equal",
                    keyCode: 187,
                    bubbles: true,
                  })
                );
                window.requestAnimationFrame = raf;
                held.forEach((callback) => raf(callback));
                setTimeout(
                  () =>
                    resolve({
                      width,
                      size: [rect.width, rect.height],
                      before,
                      after: [canvas.panX, canvas.panY, canvas.zoom],
                    }),
                  200
                );
                return;
              }
            }
            setTimeout(tick, 0);
          };
          tick();
        }
      )
  );
  expect(zoomed.width).toBe(0);
  const [panX, panY, zoom] = zoomed.before;
  const scale = zoomed.after[2] / zoom;
  expect(scale).toBeGreaterThan(1);
  // scaled about (0, 0), where the middle of the view would keep its document point
  expect(zoomed.after[0]).toBeCloseTo(panX * scale);
  expect(zoomed.after[1]).toBeCloseTo(panY * scale);
  const [cx, cy] = [zoomed.size[0] / 2, zoomed.size[1] / 2];
  expect(zoomed.after[0]).not.toBeCloseTo(cx + (panX - cx) * scale);
  expect(zoomed.after[1]).not.toBeCloseTo(cy + (panY - cy) * scale);
});

type ContextWindow = { C: { canvas?: { _area_id: number }; activeArea?: { _area_id: number } } };

function contextCanvas(page: Page) {
  return page.evaluate(() => {
    const C = (window as unknown as ContextWindow).C;
    return { canvas: C.canvas?._area_id, activeArea: C.activeArea?._area_id };
  });
}

// An update pass pushes every area's context (ScreenArea.update), leaving C.activeArea on the last
// canvas in screen order; the screen runs one every 150 ms, and whole (completeUpdate) on a
// resize, a regenerated layout, a loaded file and a theme edit
test("FAULT: after an update pass the context's active area is the last canvas in screen order", async ({
  page,
}) => {
  await openReader(page);
  await splitCanvas(page);
  const [first, second] = (await canvasViews(page)).map((v) => v.areaId);
  await pointAtCanvas(page, 1);
  await screenPasses(page);
  await page.keyboard.press("=");
  expect(await contextCanvas(page)).toEqual({ canvas: second, activeArea: second });
  await screenPasses(page);
  // the library's half; the app's canvas stays the one in use (F8)
  expect(await contextCanvas(page)).toEqual({ canvas: second, activeArea: first });
});

test("F8: after an update pass a View menu command acts on the canvas used last", async ({
  page,
}) => {
  await openReader(page);
  await splitCanvas(page);
  await pointAtCanvas(page, 1);
  await screenPasses(page);
  await page.keyboard.press("=");
  await screenPasses(page);

  const zoom = async () => (await canvasViews(page)).map((v) => v.zoom);
  const before = await zoom();
  await page.locator('dropbox-x[name="View"]').click();
  await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);
  const row = await commandAt(page, "view.zoom(dir=1)");
  await page.mouse.click(row.x, row.y);
  await screenPasses(page);
  const after = await zoom();
  // the second canvas, which the user zoomed last, zoomed, and the first did not
  expect(after.map((z, i) => z !== before[i])).toEqual([false, true]);
});

// Was a FAULT of the library until checkenum read the description the app gave (J54); the app's
// own copy of the descriptions (describeIconEnum) is gone, so the library alone sets them
test("an icon enum's button shows the description its item was given", async ({ page }) => {
  await openApp(page);
  const shown = await page.evaluate(() => {
    type Built = Element & { shadow: ShadowRoot; description?: string; remove(): void };
    type Editor = { container: { prop(path: string, packflag: number): Built } };
    const C = (
      window as unknown as {
        C: {
          screen: {
            sareas: { area?: Editor & { constructor: { define(): { areaname: string } } } }[];
          };
        };
      }
    ).C;
    const editor = C.screen.sareas
      .map((s) => s.area)
      .find((a) => a?.constructor.define().areaname === "paint_canvas")!;
    // 8 is PackFlags.USE_ICONS (ui_base_types.ts)
    const strip = editor.container.prop("tools.mode", 8);
    const buttons = Array.from(strip.shadow.querySelectorAll("[datapath]"));
    const text = buttons.map((child) => [
      child.getAttribute("datapath"),
      (child as Built).description,
    ]);
    strip.remove();
    return text;
  });
  expect(shown).toEqual([
    ["tools.mode[PAINT]", "Paint with brushes (B)"],
    ["tools.mode[SHAPE]", "Draw and edit shapes (V)"],
  ]);
});

// the app's own headers build their icon strips with prop() and set no text of their own
test("the mode and shape tool strips the app builds show their items' descriptions", async ({
  page,
}) => {
  await openApp(page);
  await page.evaluate(async () => {
    const C = (window as unknown as FaultWindow).C;
    await C.api.execTool(C, "toolmode.set(mode='SHAPE')");
  });
  await screenPasses(page);
  const shown = await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const text: Record<string, string | undefined> = {};
    for (const el of all(document)) {
      const path = el.getAttribute("datapath") ?? "";
      if (/^tools\.(mode|shapeTool)\[\w+\]$/.test(path) && (el as HTMLElement).checkVisibility()) {
        text[path] = (el as Element & { description?: string }).description;
      }
    }
    return text;
  });
  expect(shown).toEqual({
    "tools.mode[PAINT]"       : "Paint with brushes (B)",
    "tools.mode[SHAPE]"       : "Draw and edit shapes (V)",
    "tools.shapeTool[SELECT]" : "Select shapes, move them, or drag a corner to resize one (S)",
    "tools.shapeTool[RECT]"   : "Draw rectangles (R)",
    "tools.shapeTool[ELLIPSE]": "Draw ellipses (E)",
    "tools.shapeTool[LINE]"   : "Draw lines (L)",
  });
});

// the library reads the field's realtime at each key and keeps the inner textbox from writing
// (documentation/plans/2026-12-13-widget-undo-runs.md), so the field writes at Enter alone
test("a built number field set to realtime = false writes a typed value at Enter and not before", async ({
  page,
}) => {
  await openApp(page);
  const path = await page.evaluate(
    () => `doc.layers[${(window as unknown as FaultWindow).C.doc.activeLayer}].opacity`
  );
  await screenPasses(page);
  // the test builds its own opacity field, without typedOnEnter, in the Layers editor's place
  const built = await page.evaluate((path) => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    type Field = Element & { realtime: boolean; _textbox: { on_change: unknown } };
    type Props = { clear(): void; prop(path: string): Field };
    const editor = all(document).find((el) => el.tagName.toLowerCase() === "paint-layers-editor-x");
    const con = (editor as unknown as { _activeProps: Props })._activeProps;
    con.clear();
    const field = con.prop(path);
    const before = {
      realtime: field.realtime,
      handler : typeof field._textbox.on_change === "function",
    };
    field.realtime = false;
    return before;
  }, path);
  expect(built).toEqual({ realtime: true, handler: true });
  await screenPasses(page);
  const start = await page.evaluate((path) => {
    const C = (window as unknown as { C: { api: { getValue(c: unknown, p: string): unknown } } }).C;
    return C.api.getValue(C, path);
  }, path);
  await typeInto(page, path, "0.5");
  const value = await page.evaluate((path) => {
    const C = (window as unknown as { C: { api: { getValue(c: unknown, p: string): unknown } } }).C;
    return C.api.getValue(C, path);
  }, path);
  // nothing is written before Enter
  expect(start).not.toBe(0.5);
  expect(value).toBe(start);
  await page.keyboard.press("Enter");
  await screenPasses(page);
  const committed = await page.evaluate((path) => {
    const C = (window as unknown as { C: { api: { getValue(c: unknown, p: string): unknown } } }).C;
    return C.api.getValue(C, path);
  }, path);
  expect(committed).toBe(0.5);
});

// J65: a press outside a focused text box ends its edit. A valid value is committed as Enter
// would commit it, an invalid one resets to the model's value, and the press still does its work

/** Opens the app in shape mode with one shape, and returns the vector layer's opacity path. */
async function opacityField(page: Page) {
  await openApp(page);
  const path = await page.evaluate(async () => {
    const C = (window as unknown as FaultWindow).C;
    await C.api.execTool(C, "toolmode.set(mode='SHAPE')");
    await C.api.execTool(C, "layer.add(type='VECTOR')");
    await C.api.execTool(C, "shape.add(x1=100 y1=100 x2=300 y2=250)");
    return `doc.layers[${C.doc.activeLayer}].opacity`;
  });
  await screenPasses(page);
  const read = () =>
    page.evaluate((path) => {
      type Read = {
        C: {
          api: { getValue(c: unknown, p: string): unknown };
          tools: { mode: unknown };
          doc: { selection: number[] };
          toolstack: { cur: number; length: number };
        };
      };
      const C = (window as unknown as Read).C;
      const all = (root: ParentNode): Element[] =>
        Array.from(root.querySelectorAll("*")).flatMap((el) => [
          el,
          ...(el.shadowRoot ? all(el.shadowRoot) : []),
        ]);
      const box = all(document).find(
        (el) =>
          el.tagName.toLowerCase() === "textbox-x" &&
          el.getAttribute("datapath") === path &&
          (el as HTMLElement).checkVisibility()
      ) as (Element & { dom: HTMLInputElement }) | undefined;
      return {
        focused  : box?.shadowRoot?.activeElement === box?.dom,
        text     : box?.dom.value,
        value    : C.api.getValue(C, path),
        mode     : C.tools.mode,
        selection: [...C.doc.selection],
        cur      : C.toolstack.cur,
      };
    }, path);
  return { path, read };
}

test("J65: a click on the canvas commits a typed opacity, ends the edit, and still deselects", async ({
  page,
}) => {
  const { path, read } = await opacityField(page);
  const before = await read();
  expect(before.selection.length).toBe(1);
  await typeInto(page, path, "0.25");
  const at = await docToPage(page, 600, 500);
  await page.mouse.click(at.x, at.y);
  await screenPasses(page);
  const after = await read();
  expect(after).toEqual({
    ...before,
    focused  : false,
    text     : after.text,
    value    : 0.25,
    selection: [],
    cur      : before.cur + 1,
  });
  // the field shows the model's value, as it does once Enter ends an edit
  expect(Number(after.text)).toBe(0.25);
  // B is the paint mode's key, and it now reaches the keymaps
  await page.keyboard.press("b");
  await screenPasses(page);
  const painting = await read();
  expect(painting.mode).not.toBe(before.mode);
  expect(painting.text).toBe(after.text);
  // one undo step puts the opacity back
  await page.keyboard.press("Control+z");
  await screenPasses(page);
  expect((await read()).value).toBe(before.value);
});

test("J65: a click on the canvas after an invalid value resets the field and writes nothing", async ({
  page,
}) => {
  const { path, read } = await opacityField(page);
  const before = await read();
  await typeInto(page, path, "x");
  const at = await docToPage(page, 600, 500);
  await page.mouse.click(at.x, at.y);
  await screenPasses(page);
  expect(await read()).toEqual({ ...before, selection: [] });
});

type QuestionWindow = {
  C: {
    api: { getValue(ctx: unknown, path: string): unknown };
    toolstack: { cur: number; length: number };
  };
  __files: Map<string, Blob>;
};

/** The open questions, the stack, and the unsaved flag. */
async function question(page: Page) {
  const rest = await page.evaluate(() => {
    const C = (window as unknown as QuestionWindow).C;
    return { length: C.toolstack.length, unsaved: C.api.getValue(C, "doc.unsaved") };
  });
  return { questions: await questionsOpen(page), ...rest };
}

/** A stroke across the canvas, from a real press, moves and a release. */
async function strokeAt(page: Page, x: number, y: number) {
  const at = await docToPage(page, x, y);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y + 10, { steps: 4 });
  await page.mouse.up();
  await screenPasses(page);
}

// the screen closes the question at a press outside it before the canvas hears the press, which
// the canvas then drops (F25): the press changes nothing else, and the picture is still unsaved
test("F25: with the question open, a press on the canvas closes it and starts nothing", async ({
  page,
}) => {
  await openApp(page);
  await strokeAt(page, 300, 300);
  await page.keyboard.press("Control+o");
  await screenPasses(page);
  expect(await question(page)).toMatchObject({ questions: 1, length: 1, unsaved: true });
  const before = await untouched(page);
  await strokeAt(page, 500, 400);
  expect(await question(page)).toMatchObject({ questions: 0, length: 1, unsaved: true });
  expect(await untouched(page)).toEqual(before);
  // the next press is not dropped
  await strokeAt(page, 500, 400);
  expect(await question(page)).toMatchObject({ questions: 0, length: 2 });
});
