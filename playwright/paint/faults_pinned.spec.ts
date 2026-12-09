import { type Page } from "@playwright/test";

import { docToPage, expect, memoryPickers, nextFrames, openApp, screenPasses, test } from "./app";
import { finish, rows, type Finished, run, shapeSetup, startProbe, touchScreen } from "./gestures";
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
      modal_running: boolean;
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

test("FAULT: only the name text takes the double-click that renames a layer", async ({ page }) => {
  await openApp(page);
  const id = await activeLayer(page);
  const name = (await row(page, id).locator("[data-name]").boundingBox())!;
  const whole = (await row(page, id).boundingBox())!;

  // the name element is about 17 pixels high, inside a taller row
  expect(Math.min(name.width, name.height)).toBeCloseTo(17, 0);
  expect(whole.height).toBeGreaterThan(name.height + 2);

  // a double-click on the row above the name text starts no rename
  await page.mouse.dblclick(name.x + name.width / 2, whole.y + 1);
  await nextFrames(page);
  await expect(page.locator("paint-layer-list-x input")).toHaveCount(0);
  await page.mouse.dblclick(name.x + name.width / 2, name.y + name.height / 2);
  await expect(page.locator("paint-layer-list-x input")).toHaveCount(1);
});

// A second pointer pressed on the canvas during a gesture starts a second gesture beside the
// first. The pointer modal of the first op captures only its own pointer and the keys, so the
// second press reaches the canvas's raw pointerdown listener, which starts a run of the mode's
// machine with no check for one in progress, and the toolstack runs a second modal op. It should
// be held: the table has no press row out of any state but idle. The gesture probe keeps one
// machine state for each canvas, so both sessions fail its table check, as pinned here

test("FAULT: a second pointer during a stroke starts a second stroke", async ({ page }) => {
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
    // should be held, with no op started
    "canvas.paint stroke.press",
    "canvas.paint stroke.move",
    "canvas.paint stroke.release",
    // the first stroke goes on, on a machine the second has put back in idle
    "canvas.paint stroke.move",
    "canvas.paint stroke.release",
  ]);
  const [area] = done.areas;
  expect(done.records.flatMap((r) => r.problems)).toEqual([
    `canvas ${area} is in stroking, and stroke.press was reported from idle`,
    `canvas ${area} is in idle, and stroke.move was reported from stroking`,
  ]);
  expect(done.unaccounted).toEqual([
    `input 6, a pointermove on canvas ${area} in idle, took 1 reports and should take 0`,
  ]);
  expect(done.events.filter((e) => e.phase === "start").map((e) => e.toolpath)).toEqual([
    "paint.stroke",
    "paint.stroke",
  ]);
});

test("FAULT: a second pointer during a pick drags a second shape", async ({ page }) => {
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
    // should be held, with no op started and the second shape left where it is
    "canvas.shape pick.press",
    "canvas.shape pick.move.drag",
    "canvas.shape pick.moving.release",
    "canvas.shape pick.moving.release",
  ]);
  const [area] = done.areas;
  expect(done.records.flatMap((r) => r.problems)).toEqual([
    `canvas ${area} is in moving, and pick.press was reported from idle`,
    `canvas ${area} is in idle, and pick.moving.release was reported from moving`,
  ]);
  expect(done.unaccounted).toEqual([
    `input 9, a pointerup on canvas ${area} in idle, took 1 reports and should take 0`,
  ]);
  const ran = done.events.filter((e) => e.phase === "start").map((e) => e.toolpath);
  expect(ran.filter((path) => path === "shape.translate")).toHaveLength(2);
  // both shapes moved
  const after = await at();
  expect(after.map((p, i) => p[0] !== before[i][0] || p[1] !== before[i][1])).toEqual([true, true]);
});

test("FAULT: a click while the toolstack's lock is busy leaves a stroke running with no button held", async ({
  page,
}) => {
  await openReader(page);
  await startProbe(page);
  const at = await docToPage(page, 300, 300);

  // the lock is the toolstack's own (toolstack.ts:202, private); a test holds it until it lets go
  await page.evaluate(() => {
    const w = window as unknown as LockWindow;
    void w.C.toolstack.protect(
      "pinned fault",
      () => new Promise<void>((resolve) => (w.letGo = resolve))
    );
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y);
  await page.mouse.up();
  await page.evaluate(() => (window as unknown as LockWindow).letGo());
  await page.waitForFunction(() => (window as unknown as LockWindow).C.toolstack.modal_running);
  await nextFrames(page);

  // the press and the release both came before modalStart, so the stroke starts once the lock
  // is free and waits for a release that has already happened; it should see the button is up
  // and end at once, or not start. The press's report comes after the release and names the press
  const done = await page.evaluate(() => (window as unknown as LockWindow).gestureProbe.finish());
  expect(rows(done)).toEqual(["canvas.paint stroke.press"]);
  const [area] = done.areas;
  expect(done.end).toEqual([`canvas ${area} ended in stroking, where stroke.press left it`]);
  expect(done.records.map((r) => r.input)).toEqual([1]);
  expect(done.unaccounted).toEqual([]);

  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !(window as unknown as LockWindow).C.toolstack.modal_running);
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
              // the screen sends keys to the area its last mouse move was over
              document.elementFromPoint(x, y)?.dispatchEvent(
                new MouseEvent("mousemove", {
                  clientX : x,
                  clientY : y,
                  bubbles : true,
                  composed: true,
                })
              );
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

// A fault of the library, pinned in the app that meets it: checkenumImpl (container_enum.ts)
// looks an icon button's description up by its key read as a number, finds none, and falls back
// to the item's name. The app sets the text itself (describeIconEnum in button_text.ts)
test("FAULT: an icon enum's button shows its item's name, not the description it was given", async ({
  page,
}) => {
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
  // tools.mode's items are described as "Paint with brushes (B)" and "Draw and edit shapes (V)"
  expect(shown).toEqual([
    ["tools.mode[PAINT]", "Paint"],
    ["tools.mode[SHAPE]", "Shape"],
  ]);
});

// two writers send each key: the composite's handler, chosen in init() (ui_numsliders.ts:2029),
// and the inner textbox until it is updated; a flip need not mean both are fixed
test("FAULT: a built number field still writes each typed key after realtime = false, through two writers (check typedOnEnter against the library before removing it)", async ({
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
  // written before Enter
  expect(start).not.toBe(0.5);
  expect(value).toBe(0.5);
});

// a click on the canvas takes no focus, so a field with a typed value keeps it uncommitted; the
// shape's x1 to y2 and stroke width do the same when the click leaves the panel built (on the
// selected shape), and tools.strokeWidth on any click. Owner's decision, on the task list
test("FAULT: a click on the canvas leaves a typed opacity in its field: the focus stays, nothing is written, and B is typed into it", async ({
  page,
}) => {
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
        C: { api: { getValue(c: unknown, p: string): unknown }; tools: { mode: unknown } };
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
        focused: box?.shadowRoot?.activeElement === box?.dom,
        text   : box?.dom.value,
        value  : C.api.getValue(C, path),
        mode   : C.tools.mode,
      };
    }, path);
  const before = await read();
  await typeInto(page, path, "0.25");
  const at = await docToPage(page, 600, 500);
  await page.mouse.click(at.x, at.y);
  await screenPasses(page);
  expect(await read()).toEqual({ ...before, focused: true, text: "0.25" });
  // B is the paint mode's key, and it goes into the field instead
  await page.keyboard.press("b");
  await screenPasses(page);
  expect(await read()).toEqual({ ...before, focused: true, text: "0.25b" });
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

// flips when the library tells the app a save has written: an AppState.fileSaved(path) hook
// that saveOnce calls after each successful write (fix list, F23)
test("FAULT: after an edit and a finished Save, New still asks", async ({ page }) => {
  await page.addInitScript(memoryPickers);
  await openApp(page);
  await strokeAt(page, 300, 300);
  await page.keyboard.press("Control+s");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as QuestionWindow).__files.size))
    .toBe(1);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const C = (window as unknown as QuestionWindow).C;
        return C.api.getValue(C, "saveRunning");
      })
    )
    .toBe(false);
  const file = await page.locator('dropbox-x[name="File"]').boundingBox();
  await page.mouse.click(file!.x + file!.width / 2, file!.y + file!.height / 2);
  await screenPasses(page);
  const row = await commandAt(page, "paint.new()", "row");
  await page.mouse.move(row.x, row.y);
  await page.mouse.click(row.x, row.y);
  await screenPasses(page);
  expect(await question(page)).toMatchObject({ questions: 1, length: 1, unsaved: true });
});

// group 7's guard drops a press while something else holds the pointer, and the question joins it
test("FAULT: with the question open, a press on the canvas closes it and starts a stroke", async ({
  page,
}) => {
  await openApp(page);
  await strokeAt(page, 300, 300);
  await page.keyboard.press("Control+o");
  await screenPasses(page);
  expect(await question(page)).toMatchObject({ questions: 1, length: 1 });
  await strokeAt(page, 500, 400);
  expect(await question(page)).toMatchObject({ questions: 0, length: 2 });
});
