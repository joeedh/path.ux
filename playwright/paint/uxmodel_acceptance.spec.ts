import { expect, test, type Page } from "@playwright/test";

import { docToPage, nextFrames } from "./app";
import { run } from "./gestures";
import { commandAt } from "./uxmodel_canvases";
import { boundAt, brushField, otherBrushRowAt } from "./uxmodel_dom";
import { changedPaths } from "../../scripts/uxmodel/trace_values";
import { finishSession, readApp, startSession, step, type AppRead } from "./uxmodel_review_session";

// The parts of the stage 4 acceptance checks (documentation/plans/2026-12-05-paint-app-stage-4-
// checks.md, section 7) that no earlier test did. Each row's result is written in
// documentation/plans/2026-12-09-paint-app-acceptance-results.md. Run `pnpm run build` first

let app: AppRead;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  app = await readApp(page);
  await page.close();
});

type Finding = { rule: string; status: string; subject: string; message: string };

/** A rule's results as `status subject: message`. */
function resultsOf(findings: readonly Finding[], rule: string) {
  return findings
    .filter((f) => f.rule === rule)
    .map((f) => `${f.status} ${f.subject}: ${f.message}`);
}

const key = (page: Page, chord: string) => step(page, () => page.keyboard.press(chord));

async function clickAt(
  page: Page,
  at: { x: number; y: number } | Promise<{ x: number; y: number }>
) {
  const { x, y } = await at;
  await page.mouse.move(x, y);
  await step(page, () => page.mouse.click(x, y));
}

// row 2 -----------------------------------------------------------------------------------------

const BRUSH_KEPT = "paint.brush-kept-by-paint-mode";
const TOOL_KEPT = "paint.tool-kept-by-shape-mode";

/** Plants a mode switch that resets a slot on entering a mode, as a faulty build would. */
function plantReset(page: Page, slot: "brush" | "tool") {
  return page.evaluate((slot) => {
    type Tools = {
      mode: number;
      activeBrush: number;
      brushes: { id: number }[];
      shapeTool: number;
    };
    type Api = { toolPaths: Map<string, { cls: { prototype: { exec(ctx: unknown): void } } }> };
    const C = (window as unknown as { C: { api: Api; tools: Tools } }).C;
    const proto = C.api.toolPaths.get("toolmode.set")!.cls.prototype;
    const exec = proto.exec;
    proto.exec = function (this: unknown, ctx: unknown) {
      exec.call(this, ctx);
      if (slot === "brush" && C.tools.mode === 0) {
        C.tools.activeBrush = C.tools.brushes[0].id;
      } else if (slot === "tool" && C.tools.mode === 1) {
        C.tools.shapeTool = 0;
      }
    };
  }, slot);
}

/** Picks the second brush, then V, E, B, V, B over the canvas: each mode left and entered again. */
async function leaveAndReturn(page: Page) {
  await clickAt(page, otherBrushRowAt(page));
  const canvas = await docToPage(page, 300, 300);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  for (const chord of ["v", "e", "b", "v", "b"]) {
    await key(page, chord);
  }
}

test("row 2: a recorded leave and return holds the brush and the shape tool", async ({ page }) => {
  await startSession(page, app, () => run(page, "layer.add(type='VECTOR')"));
  await leaveAndReturn(page);
  const { findings } = await finishSession(page, app, "acceptance-row2-modes");
  // B is compared twice; V twice, the first with nothing before it
  expect(resultsOf(findings, BRUSH_KEPT)).toEqual([
    "observed trace: held at each of 2 matching input(s)",
  ]);
  expect(resultsOf(findings, TOOL_KEPT)).toEqual([
    "observed trace: held at each of 1 matching input(s); 1 matching input(s) had nothing to be compared with",
  ]);
});

for (const slot of ["brush", "tool"] as const) {
  test(`row 2, planted: a mode switch that resets the ${slot} on entering its mode`, async ({
    page,
  }) => {
    await startSession(page, app, async () => {
      await run(page, "layer.add(type='VECTOR')");
      await plantReset(page, slot);
    });
    await leaveAndReturn(page);
    const { findings } = await finishSession(page, app, `acceptance-row2-planted-${slot}`);
    // the first return finds the slot reset; the second finds it as the reset left it
    const reset =
      slot === "brush"
        ? "violated input 4 (key B): tools.activeBrush changed since before input 2 (key V)"
        : "violated input 5 (key V): tools.shapeTool changed since before input 4 (key B)";
    expect(resultsOf(findings, slot === "brush" ? BRUSH_KEPT : TOOL_KEPT)).toEqual([reset]);
  });
}

/** The active brush's id and the ids of every brush, in order. */
function brushIds(page: Page) {
  return page.evaluate(() => {
    const tools = (
      window as unknown as { C: { tools: { activeBrush: number; brushes: { id: number }[] } } }
    ).C.tools;
    return { active: tools.activeBrush, all: tools.brushes.map((b) => b.id) };
  });
}

// review 60: a declared write of the brush outside paint mode, then a return that resets it
test("row 2, planted: the brush reset after an undo wrote it in shape mode (review 60)", async ({
  page,
}) => {
  await startSession(page, app, async () => {
    await plantReset(page, "brush");
    // the second brush, so that the reset to the first is a change
    await page.evaluate(() => {
      const tools = (
        window as unknown as { C: { tools: { activeBrush: number; brushes: { id: number }[] } } }
      ).C.tools;
      tools.activeBrush = tools.brushes[1].id;
    });
  });
  const { all } = await brushIds(page);
  await clickAt(page, commandAt(page, "brush.add()", "button"));
  const canvas = await docToPage(page, 300, 300);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  await key(page, "v");
  await key(page, "Control+z");
  // the undo puts the second brush back, and the return to paint mode resets it to the first
  expect((await brushIds(page)).active).toBe(all[1]);
  await key(page, "b");
  expect((await brushIds(page)).active).toBe(all[0]);
  const reviewed = resultsOf(
    (await finishSession(page, app, "acceptance-row2-planted-review60")).findings,
    BRUSH_KEPT
  );
  // the undo's declared write of the owned slot ends the comparison, so the reset goes unseen
  expect(reviewed).toEqual([
    "unverified trace: no recorded input was compared, so the trace does not test it; 1 matching input(s) had nothing to be compared with",
  ]);
});

test("row 2, planted: a later leave and return after review 60's case", async ({ page }) => {
  await startSession(page, app, () => plantReset(page, "brush"));
  const { all } = await brushIds(page);
  await clickAt(page, commandAt(page, "brush.add()", "button"));
  const canvas = await docToPage(page, 300, 300);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  for (const chord of ["v", "Control+z", "b"]) {
    await key(page, chord);
  }
  // then a brush other than the first, and a leave and return with no undo between
  await clickAt(page, otherBrushRowAt(page));
  const chosen = (await brushIds(page)).active;
  expect(chosen).not.toBe(all[0]);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  await key(page, "v");
  await key(page, "b");
  expect((await brushIds(page)).active).toBe(all[0]);
  const { findings } = await finishSession(page, app, "acceptance-row2-planted-review60-later");
  // with no undo between, the return is compared with the leave, and the reset is seen
  expect(resultsOf(findings, BRUSH_KEPT)).toEqual([
    "violated input 9 (key B): tools.activeBrush changed since before input 8 (key V)",
  ]);
});

// row 6 -----------------------------------------------------------------------------------------

const RESTORING = "trace.restoring-rows";

/** Plants a cancel that leaves the stroke's pixels: Escape takes the step off and restores nothing. */
function plantSkippedRestore(page: Page) {
  return page.evaluate(() => {
    type Api = { toolPaths: Map<string, { cls: { prototype: { undoDoc(ctx: unknown): void } } }> };
    const C = (window as unknown as { C: { api: Api } }).C;
    C.api.toolPaths.get("paint.stroke")!.cls.prototype.undoDoc = () => {};
  });
}

/** A stroke at `y` on the canvas, ended by Escape before the release when `escape`. */
async function stroke(page: Page, y: number, escape: boolean) {
  const at = await docToPage(page, 300, y);
  await step(page, () => page.mouse.move(at.x, at.y));
  await step(page, () => page.mouse.down());
  await step(page, () => page.mouse.move(at.x + 30, at.y));
  await step(page, () => page.mouse.move(at.x + 60, at.y + 10));
  if (escape) {
    await key(page, "Escape");
  }
  await step(page, () => page.mouse.up());
}

for (const planted of [false, true]) {
  const name = planted
    ? "planted: a cancel that skips the pixel restore"
    : "a stroke Escape cancels";
  test(`row 6, ${name}`, async ({ page }) => {
    await startSession(page, app, async () => {
      if (planted) {
        await plantSkippedRestore(page);
      }
    });
    // on the empty layer, then on the painted one
    await stroke(page, 300, true);
    await stroke(page, 400, false);
    await stroke(page, 500, true);
    const { findings } = await finishSession(
      page,
      app,
      `acceptance-row6-${planted ? "planted" : "escape"}`
    );
    // the pixels are no term: a skip is seen only where it leaves an emptied layer not empty
    expect(resultsOf(findings, RESTORING)).toEqual([
      planted
        ? "violated input 4 (key Escape): canvas.paint: activeLayer.isEmpty changed since before input 1 (pointer down paint_canvas/surface:view)"
        : "observed trace: held at each of 2 matching input(s)",
    ]);
  });
}

// row 8 -----------------------------------------------------------------------------------------

/** Each binding the screen keymap or a mode keymap holds with a `when`, by its mode. */
const MODE_KEYS = {
  PAINT: ["[", "]"],
  SHAPE: [
    "s",
    "r",
    "e",
    "l",
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Control+a",
    "Control+d",
    "Delete",
    "Alt+a",
    "Control+c",
    "Control+x",
    "Control+v",
  ],
};

/** Where the pointer rests for a key: the canvas, and a row of the Layers list. */
async function places(page: Page) {
  const canvas = await docToPage(page, 600, 500);
  const row = (await page.locator("paint-layer-list-x [data-layer-id]").first().boundingBox())!;
  return { canvas, layers: { x: row.x + row.width - 20, y: row.y + row.height / 2 } };
}

const MODES = { PAINT: "b", SHAPE: "v" } as const;

// what each key runs in its own mode: the screen keymap's tool keys, or the shape mode's keymap
const OWN: Record<string, string> = {
  "key ["     : "keymap screen.keymap | brush.step_radius(dir=-1)",
  "key ]"     : "keymap screen.keymap | brush.step_radius(dir=1)",
  "key S"     : "keymap screen.keymap | toolmode.set_shape_tool(tool='SELECT')",
  "key R"     : "keymap screen.keymap | toolmode.set_shape_tool(tool='RECT')",
  "key E"     : "keymap screen.keymap | toolmode.set_shape_tool(tool='ELLIPSE')",
  "key L"     : "keymap screen.keymap | toolmode.set_shape_tool(tool='LINE')",
  "key Left"  : "keymap toolmode.shape | shape.translate(dx=-1)",
  "key Right" : "keymap toolmode.shape | shape.translate(dx=1)",
  "key Up"    : "keymap toolmode.shape | shape.translate(dy=-1)",
  "key Down"  : "keymap toolmode.shape | shape.translate(dy=1)",
  "key ctrl+A": "keymap toolmode.shape | shape.select_all()",
  "key ctrl+D": "keymap toolmode.shape | shape.duplicate()",
  "key Delete": "keymap toolmode.shape | shape.delete()",
  "key alt+A" : "keymap toolmode.shape | shape.select_none()",
  "key ctrl+C": "keymap toolmode.shape | shape.copy()",
  "key ctrl+X": "keymap toolmode.shape | shape.cut()",
  "key ctrl+V": "keymap toolmode.shape | shape.paste()",
};
const PAINT_KEYS = new Set(["key [", "key ]"]);

/** Each key press after the mode key, as `input | taken by | command`, with its modifiers' own presses left out. */
function keyRecords(
  trace: readonly { input: string; takenBy: string; command?: string; ran: boolean }[]
) {
  return trace
    .filter((e) => /^key /.test(e.input) && !/\+(Control|Alt)$/.test(e.input))
    .slice(1)
    .map((e) => ({
      input: e.input,
      taken: `${e.takenBy} | ${e.command ?? "nothing"}`,
      ran  : e.ran,
    }));
}

/** What breaks row 8's claim in the records of a session in `mode`, as `input: what took it`. */
function wrongKeys(records: ReturnType<typeof keyRecords>, mode: "PAINT" | "SHAPE") {
  return records.flatMap((r) => {
    const own = PAINT_KEYS.has(r.input) === (mode === "PAINT");
    // in the other mode the screen keymap's inert binding takes the key, and runs nothing
    const inert = r.taken === "keymap screen.keymap | nothing" && !r.ran;
    return (own ? r.taken === OWN[r.input] : inert) ? [] : [`${r.input}: ${r.taken}, ran ${r.ran}`];
  });
}

/** A session in `mode` with the pointer over `where`, pressing every mode key; `plant` runs after the mode key. */
async function modeKeys(
  page: Page,
  mode: "PAINT" | "SHAPE",
  where: "canvas" | "layers",
  name: string,
  plant?: () => Promise<void>
) {
  await startSession(page, app, async () => {
    await run(page, "layer.add(type='VECTOR')");
    await run(page, "shape.add(type=0 x1=100 y1=100 x2=200 y2=200)");
    await run(page, "shape.select_none()");
    // the browser's clipboard never answers a page without focus, so copy and paste use memory
    await page.evaluate(() =>
      (window as unknown as { useMemoryClipboard(delay: number): void }).useMemoryClipboard(0)
    );
  });
  const at = await places(page);
  await step(page, () => page.mouse.move(at.canvas.x, at.canvas.y));
  await key(page, MODES[mode]);
  await plant?.();
  await page.mouse.move(at[where].x, at[where].y);
  for (const chord of [...MODE_KEYS.PAINT, ...MODE_KEYS.SHAPE]) {
    await key(page, chord);
  }
  const { trace } = await finishSession(page, app, name);
  const records = keyRecords(trace);
  expect(records.map((r) => r.input)).toEqual(Object.keys(OWN));
  return records;
}

for (const mode of ["PAINT", "SHAPE"] as const) {
  for (const where of ["canvas", "layers"] as const) {
    test(`row 8: the mode keys pressed in ${mode.toLowerCase()} mode over the ${where}`, async ({
      page,
    }) => {
      const records = await modeKeys(page, mode, where, `acceptance-row8-${mode}-${where}`);
      expect(wrongKeys(records, mode)).toEqual([]);
    });
  }
}

test("row 8, planted: a shape mode key that runs its command in paint mode", async ({ page }) => {
  const plant = () =>
    page.evaluate(() => {
      type Key = { key: number; mods: string[]; action: unknown };
      const keymap = (window as unknown as { C: { screen: { keymap: Iterable<Key> } } }).C.screen
        .keymap;
      // the inert binding of Ctrl+V, the last key pressed, made to run shape mode's paste
      const paste = [...keymap].find(
        (hk) => hk.key === "V".charCodeAt(0) && hk.mods.join() === "ctrl"
      )!;
      paste.action = "shape.paste()";
    });
  const records = await modeKeys(page, "PAINT", "canvas", "acceptance-row8-planted", plant);
  // the paste refuses with nothing copied, and the record names it, which the claim does not allow
  expect(wrongKeys(records, "PAINT")).toEqual([
    "key ctrl+V: keymap screen.keymap | shape.paste(), ran false",
  ]);
});

// row 10 ----------------------------------------------------------------------------------------

/** A vector layer with two shapes, none selected, in shape mode with the select tool. */
async function twoShapes(page: Page) {
  await run(page, "layer.add(type='VECTOR')");
  await run(page, "toolmode.set(mode='SHAPE')");
  await run(page, "shape.add(type=0 x1=100 y1=100 x2=200 y2=200)");
  await run(page, "shape.add(type=0 x1=300 y1=300 x2=400 y2=400)");
  await run(page, "shape.select_none()");
  await run(page, "toolmode.set_shape_tool(tool='SELECT')");
}

/** The inputs that ran a command, each as its command, the terms it changed and the paths notified. */
function changes(trace: Awaited<ReturnType<typeof finishSession>>["trace"]) {
  return trace
    .filter((e) => e.command !== undefined)
    .map((e) => ({
      input   : e.input,
      takenBy : e.takenBy,
      settled : e.settled !== false,
      command : e.command,
      ran     : e.ran,
      changed : changedPaths(e.before, e.after).sort(),
      // what each changed term became
      values: JSON.stringify(
        [...e.after.values.entries()]
          .filter(([term]) => changedPaths(e.before, e.after).includes(term.path))
          .map(([term, value]) => [
            term.path,
            value instanceof Set || value instanceof Map ? [...value] : value,
          ])
          .sort()
      ),
      notified: [...e.notified].sort(),
    }));
}

test("row 10: a shape selected in the Layers list and on the canvas is one change", async ({
  browser,
}) => {
  const recorded = [];
  for (const where of ["layers", "canvas"] as const) {
    const page = await browser.newPage();
    await startSession(page, app, () => twoShapes(page));
    const id = await page.evaluate(
      () =>
        (window as unknown as { C: { doc: { allShapes: { id: number }[] } } }).C.doc.allShapes[0].id
    );
    if (where === "layers") {
      await clickAt(
        page,
        page
          .locator(`paint-layer-list-x [data-shape-id="${id}"]`)
          .boundingBox()
          .then((b) => ({ x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 }))
      );
    } else {
      const at = await docToPage(page, 150, 150);
      await step(page, () => page.mouse.move(at.x, at.y));
      await step(page, () => page.mouse.down());
      await step(page, () => page.mouse.up());
    }
    const { trace } = await finishSession(page, app, `acceptance-row10-${where}`, /^other tool/);
    recorded.push(changes(trace));
    await page.close();
  }
  const [layers, canvas] = recorded;
  // the Layers list's row is no control of the model, so its click is no input: the trace has the
  // tool alone, started by code, and still waiting on its answer when the record closed
  expect(layers.map((r) => [r.input, r.takenBy, r.settled])).toEqual([
    [
      "other tool shape.select",
      "unknown the tool started outside the dispatch of any input, by code",
      false,
    ],
  ]);
  expect(canvas.map((r) => [r.input, r.takenBy, r.settled])).toEqual([
    ["pointer up paint_canvas/surface:view", "machine canvas.shape", true],
  ]);
  // the change itself is the same
  const change = (r: (typeof layers)[number]) => ({
    ...r,
    input  : undefined,
    takenBy: undefined,
    settled: undefined,
  });
  expect(change(layers[0])).toEqual(change(canvas[0]));
  expect(canvas[0].changed).toEqual([
    "activeLayer.selectionAtTop",
    "doc.activeShape",
    "doc.selection",
  ]);
});

// row 11 ----------------------------------------------------------------------------------------

/** A drag of the drawn control bound to `path`: a press, `moves` moves and a release, as one step. */
async function dragBound(page: Page, path: string, part: string | undefined, moves = 4) {
  const at = await boundAt(page, path, part);
  await page.mouse.move(at.x, at.y);
  // a press on a control is recorded with its release, and settles only then
  await step(page, async () => {
    await page.mouse.down();
    for (let i = 1; i <= moves; i++) {
      await page.mouse.move(at.x + i * 10, at.y + (part === undefined ? i * 4 : 0));
      await nextFrames(page);
    }
    await page.mouse.up();
  });
}

const DECLARED = "conformance.declared-change";

/** The drag's input, after the pointer move before it, as its input, what took it and what it changed. */
function dragRecord(trace: Awaited<ReturnType<typeof finishSession>>["trace"]) {
  const [, drag] = trace;
  return {
    input  : drag.input,
    takenBy: drag.takenBy,
    changed: changedPaths(drag.before, drag.after).sort(),
  };
}

/** A shape in shape mode, whose x1 field is drawn; answers the field's path. */
async function shapeField(page: Page) {
  await run(page, "toolmode.set(mode='SHAPE')");
  await run(page, "layer.add(type='VECTOR')");
  await run(page, "shape.add(x1=100 y1=100 x2=300 y2=250)");
  const id = await page.evaluate(
    () => (window as unknown as { C: { doc: { activeShape: number } } }).C.doc.activeShape
  );
  return `doc.shapes[${id}].x1`;
}

/** Plants a brush whose radius also writes its strength, as a slider bound wrongly would. */
function plantRadiusWritesStrength(page: Page) {
  return page.evaluate(() => {
    const brush = (
      window as unknown as { C: { tools: { brush: { radius: number; strength: number } } } }
    ).C.tools.brush;
    let radius = brush.radius;
    Object.defineProperty(brush, "radius", {
      get: () => radius,
      set: (value: number) => {
        radius = value;
        brush.strength = 0.25;
      },
    });
  });
}

/** A pointer move over the canvas, so that the drag after it has an earlier state to compare with. */
async function settleFirst(page: Page) {
  const canvas = await docToPage(page, 600, 500);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
}

/** Turns "Undo brush changes" on with a click on its check box, before the session records. */
async function switchOn(page: Page) {
  const at = await boundAt(page, "settings.brushUndo");
  await page.mouse.click(at.x, at.y);
  await nextFrames(page);
}

const UNDO_MOVED = ["toolstack.canUndo", "toolstack.cur", "toolstack.length"];
const RADIUS_WRITES =
  "tools.brush.radius, brushAtLargest, brushAtSmallest, toolstack.cur, toolstack.length, toolstack.canUndo, toolstack.canRedo, toolstack.dropped, doc.unsaved";

for (const on of [false, true]) {
  const position = on ? "on" : "off";

  test(`row 11: a drag of the brush radius, with Undo brush changes ${position}, changes the radius alone`, async ({
    page,
  }) => {
    await startSession(page, app, on ? () => switchOn(page) : undefined);
    await settleFirst(page);
    await dragBound(page, await brushField(page, "radius"), "numslider-x");
    const { trace, findings } = await finishSession(
      page,
      app,
      `acceptance-row11-radius-${position}`
    );
    // the drag is one input, held from the press to the release, and a step with the switch on
    expect(dragRecord(trace)).toEqual({
      input  : "edit paint_properties/prop:tools.brushes[n].radius",
      takenBy: "control paint_properties/prop:tools.brushes[n].radius",
      changed: ["doc.unsaved", "tools.brush.radius", ...(on ? UNDO_MOVED : [])].sort(),
    });
    expect(resultsOf(findings, DECLARED)).toEqual([
      "observed state: no state changed undeclared in each of 1 recorded input(s)",
    ]);
  });

  test(`row 11, planted: a radius drag that also writes the strength, with the switch ${position}`, async ({
    page,
  }) => {
    await startSession(page, app, async () => {
      if (on) {
        await switchOn(page);
      }
      await plantRadiusWritesStrength(page);
    });
    await settleFirst(page);
    await dragBound(page, await brushField(page, "radius"), "numslider-x");
    const { trace, findings } = await finishSession(
      page,
      app,
      `acceptance-row11-planted-radius-${position}`
    );
    expect(dragRecord(trace).changed).toEqual(
      [
        "doc.unsaved",
        "tools.brush.radius",
        "tools.brush.strength",
        ...(on ? UNDO_MOVED : []),
      ].sort()
    );
    // the field's node is declared by hand with its own term and the undo stack (F19, J81)
    expect(resultsOf(findings, DECLARED)).toEqual([
      `violated state: input 1 (edit paint_properties/prop:tools.brushes[n].radius): tools.brush.strength changed, and the control writes only ${RADIUS_WRITES}`,
    ]);
  });
}

test("row 11: a drag of a shape's x1, an undoable property, leaves one step", async ({ page }) => {
  let path = "";
  await startSession(page, app, async () => {
    path = await shapeField(page);
  });
  await settleFirst(page);
  await dragBound(page, path, "numslider-x");
  const { trace, findings } = await finishSession(page, app, "acceptance-row11-x1");
  // a shape's field is a keyed member, which is no term: the record sees the step it left
  expect(dragRecord(trace)).toEqual({
    input  : "edit paint_properties/prop:doc.shapes[n].x1",
    takenBy: "control paint_properties/prop:doc.shapes[n].x1",
    changed: ["toolstack.cur", "toolstack.length"],
  });
  // and its node declares no writes, so the change is in doubt, not passed
  expect(resultsOf(findings, DECLARED)).toEqual([
    "unverified state: input 1 (edit paint_properties/prop:doc.shapes[n].x1): toolstack.cur, toolstack.length changed, and the control paint_properties/prop:doc.shapes[n].x1 declares no writes, so nothing says what it may change",
  ]);
});

/** Plants a shape whose x1 also writes the brush's radius, as review 64 did. */
function plantX1WritesRadius(page: Page) {
  return page.evaluate(() => {
    type Shape = { id: number; x1: number };
    const C = (
      window as unknown as {
        C: {
          doc: { activeShape: number; allShapes: Shape[] };
          tools: { brush: { radius: number } };
        };
      }
    ).C;
    const shape = C.doc.allShapes.find((s) => s.id === C.doc.activeShape)!;
    let x1 = shape.x1;
    Object.defineProperty(shape, "x1", {
      get: () => x1,
      set: (value: number) => {
        x1 = value;
        C.tools.brush.radius = 77;
      },
    });
  });
}

test("row 11, planted: an x1 drag that also writes the brush radius", async ({ page }) => {
  let path = "";
  await startSession(page, app, async () => {
    path = await shapeField(page);
    await plantX1WritesRadius(page);
  });
  await settleFirst(page);
  await dragBound(page, path, "numslider-x");
  const { trace, findings } = await finishSession(page, app, "acceptance-row11-planted-x1");
  expect(dragRecord(trace).changed).toEqual([
    "tools.brush.radius",
    "toolstack.cur",
    "toolstack.length",
  ]);
  // the node says nothing of what x1 writes, so the stray radius is a doubt and not a violation
  expect(resultsOf(findings, DECLARED)).toEqual([
    "unverified state: input 1 (edit paint_properties/prop:doc.shapes[n].x1): tools.brush.radius, toolstack.cur, toolstack.length changed, and the control paint_properties/prop:doc.shapes[n].x1 declares no writes, so nothing says what it may change",
  ]);
});

test("row 11: a drag of the falloff curve still does not settle", async ({ page }) => {
  await startSession(page, app);
  await settleFirst(page);
  const falloff = await brushField(page, "falloff");
  await dragBound(page, falloff, undefined);
  const { trace, findings } = await finishSession(page, app, "acceptance-row11-falloff", /./);
  // the curve widget adds its point with a tool of the library's that the model does not
  // declare, started by code after the press, and commits the gesture with another after the
  // release (J99); the change is the debounced write's
  expect(trace.map((e) => [e.input, e.settled !== false])).toEqual([
    ["pointer move paint_canvas/surface:view", true],
    ["edit paint_properties/prop:tools.brushes[n].falloff", false],
    ["other tool curve1d.bspline_add_point", false],
    ["other tool curve1d.bspline_commit", false],
    ["edit paint_properties/prop:tools.brushes[n].falloff", true],
  ]);
  const held = "the timer the tool curve1d.bspline_add_point, which the model does not declare";
  const commit = "the timer the tool curve1d.bspline_commit, which the model does not declare";
  // the second timer input 2 waits on is the debounced write, or the update pass when the
  // write has gone out first, which a loaded machine reaches
  const last = `the timer the debounce of ${falloff}`;
  const results = resultsOf(findings, DECLARED).map((line) =>
    line.replace(/the timer the screen's update pass$/, last)
  );
  // the commit can be asked for before the debounced write has started, which input 2 then also
  // waits on, or after it: each wording is checked whole
  const beforeCommit = (waits: string) =>
    `unverified state: before input 3 (other tool curve1d.bspline_commit): not compared, because the input before it, input 2 (other tool curve1d.bspline_add_point), had not settled when the state after it was recorded: it was waiting on ${waits}`;
  expect([
    beforeCommit(`${commit} and ${held}`),
    beforeCommit(`${commit}, ${held} and ${last}`),
  ]).toContain(results[3]);
  // the field's node declares its writes (F19), so each of its inputs is compared or in doubt
  expect(results).toEqual([
    `unverified state: input 1 (edit paint_properties/prop:tools.brushes[n].falloff): not compared, because input 1 (edit paint_properties/prop:tools.brushes[n].falloff) had not settled when the state after it was recorded: it was waiting on ${held} and the timer the release of the press, still held`,
    `unverified state: before input 2 (other tool curve1d.bspline_add_point): not compared, because the input before it, input 1 (edit paint_properties/prop:tools.brushes[n].falloff), had not settled when the state after it was recorded: it was waiting on ${held} and the timer the release of the press, still held`,
    // with Undo brush changes off the curve's tools leave no step, and its text term moves (F19)
    "unverified state: input 2 (other tool curve1d.bspline_add_point): doc.unsaved, tools.brush.falloffText changed in an input the language has no word for, so no declaration of the model could have covered it",
    results[3],
    `unverified state: before input 4 (edit paint_properties/prop:tools.brushes[n].falloff): not compared, because the input before it, input 3 (other tool curve1d.bspline_commit), had not settled when the state after it was recorded: it was waiting on ${commit} and ${last}`,
    `unverified state: input 4 (edit paint_properties/prop:tools.brushes[n].falloff): not compared, because the input before it, input 3 (other tool curve1d.bspline_commit), had not settled when the state after it was recorded: it was waiting on ${commit} and ${last}`,
  ]);
});
