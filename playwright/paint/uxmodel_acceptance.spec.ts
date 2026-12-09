import { expect, test, type Page } from "@playwright/test";

import { docToPage } from "./app";
import { run } from "./gestures";
import { commandAt } from "./uxmodel_canvases";
import { otherBrushRowAt } from "./uxmodel_dom";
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

// review 60: a declared write of the brush outside paint mode, then a return that resets it
test("row 2, planted: the brush reset after an undo wrote it in shape mode (review 60)", async ({
  page,
}) => {
  await startSession(page, app, () => plantReset(page, "brush"));
  await clickAt(page, commandAt(page, "brush.add()", "button"));
  const canvas = await docToPage(page, 300, 300);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  for (const chord of ["v", "Control+z", "b"]) {
    await key(page, chord);
  }
  const { findings } = await finishSession(page, app, "acceptance-row2-planted-review60");
  // the undo's declared write of the owned slot ends the comparison, so the reset goes unseen
  expect(resultsOf(findings, BRUSH_KEPT)).toEqual([
    "unverified trace: no recorded input was compared, so the trace does not test it; 1 matching input(s) had nothing to be compared with",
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

for (const mode of ["PAINT", "SHAPE"] as const) {
  for (const where of ["canvas", "layers"] as const) {
    test(`row 8: the mode keys pressed in ${mode.toLowerCase()} mode over the ${where}`, async ({
      page,
    }) => {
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
      await page.mouse.move(at[where].x, at[where].y);
      for (const chord of [...MODE_KEYS.PAINT, ...MODE_KEYS.SHAPE]) {
        await key(page, chord);
      }
      const { trace } = await finishSession(page, app, `acceptance-row8-${mode}-${where}`);
      const records = keyRecords(trace);
      expect(records.map((r) => r.input)).toEqual(Object.keys(OWN));
      for (const r of records) {
        const own = PAINT_KEYS.has(r.input) === (mode === "PAINT");
        // in the other mode the screen keymap's inert binding takes the key, and runs nothing
        expect(r.taken, r.input).toBe(own ? OWN[r.input] : "keymap screen.keymap | nothing");
        if (!own) {
          expect(r.ran, r.input).toBe(false);
        }
      }
    });
  }
}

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
