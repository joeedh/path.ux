import { expect, test, type Page } from "@playwright/test";

import { docToPage } from "./app";
import { run } from "./gestures";
import { commandAt } from "./uxmodel_canvases";
import { otherBrushRowAt } from "./uxmodel_dom";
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
