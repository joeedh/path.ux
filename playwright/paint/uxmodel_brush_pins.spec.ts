import { expect, test, type Page } from "@playwright/test";

import { check } from "../../scripts/uxmodel/check";
import { traceFromJSON, type TraceJSON } from "../../scripts/uxmodel/json_trace";
import { screenPasses } from "./app";
import { paintDesktopRules } from "../../paint/uxmodel/rules";
import { readApp, startSession, step, type AppRead } from "./uxmodel_review_session";
import { readSchema } from "./uxmodel_run";
import { boundAt, menuRowAt, otherBrushRowAt } from "./uxmodel_dom";

// J89 and J90, known faults of the checker and the recorder, pinned on the brush fields. Each
// session is recorded and checked here and its trace is written nowhere, so no kept view reads it.
// It imports Playwright's own `test`, so UXMODEL_RECORD_SPECS does not record it either

type PinWindow = {
  C: { tools: { activeBrush: number }; api: { getValue(ctx: unknown, path: string): unknown } };
  uxRecorder: { stop(): void; trace(): TraceJSON };
};

let app: AppRead;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  app = await readApp(page);
  await page.close();
});

const activeBrush = (page: Page) =>
  page.evaluate(() => (window as unknown as PinWindow).C.tools.activeBrush);

/** Clicks `at` as one recorded input. */
async function click(page: Page, at: () => Promise<{ x: number; y: number }>) {
  const { x, y } = await at();
  await step(page, () => page.mouse.click(x, y));
  await screenPasses(page);
}

/** Stops the recorder and gives the checker's violated declared-change lines on its trace. */
async function declaredChangeViolations(page: Page) {
  await page.evaluate(() => (window as unknown as PinWindow).uxRecorder.stop());
  const json = await page.evaluate(() => (window as unknown as PinWindow).uxRecorder.trace());
  const read = readSchema(app.schema);
  const trace = traceFromJSON(json, read);
  return check(read.model, paintDesktopRules(read.model, app.text), { trace })
    .filter((f) => f.rule === "conformance.declared-change" && f.status === "violated")
    .map((f) => f.message.replace(/input \d+/g, "input n"));
}

test("KNOWN FAULT (J89): a radius committed at blur is charged to the brush list's press", async ({
  page,
}) => {
  await startSession(page, app);
  await click(page, () => boundAt(page, "settings.brushUndo"));
  const id = await activeBrush(page);
  const field = await boundAt(page, `tools.brushes[${id}].radius`, "textbox-x");
  await step(page, () => page.mouse.click(field.x, field.y));
  for (const key of ["Control+a", "7", "7"]) {
    await step(page, () => page.keyboard.press(key));
  }
  await page.mouse.move(field.x, field.y);
  await page.mouse.wheel(0, -1000);
  await screenPasses(page);
  await click(page, () => otherBrushRowAt(page));
  expect(await activeBrush(page)).not.toBe(id);

  // a fix of J89 empties this: the blur's step is the radius field's, as
  // paint.typed-value-steps already charges it
  expect(await declaredChangeViolations(page)).toEqual([
    "input n (edit paint_properties/list:tools.brushes): toolstack.cur, toolstack.length, toolstack.canUndo changed, and the control writes only tools.activeBrush, tools.brush.name, tools.brush.type, tools.brush.radius, tools.brush.spacing, tools.brush.strength, tools.brush.colorText, tools.brush.falloffText, doc.unsaved",
  ]);
});

test("KNOWN FAULT (J89): a radius committed at blur is charged to the switch's press", async ({
  page,
}) => {
  await startSession(page, app);
  const id = await activeBrush(page);
  const field = await boundAt(page, `tools.brushes[${id}].radius`, "textbox-x");
  await step(page, () => page.mouse.click(field.x, field.y));
  for (const key of ["Control+a", "7", "7"]) {
    await step(page, () => page.keyboard.press(key));
  }
  await click(page, () => boundAt(page, "settings.brushUndo"));

  // a fix of J89 empties this: the radius is the field's, committed as the focus left it
  expect(await declaredChangeViolations(page)).toEqual([
    "input n (edit paint_properties/prop:settings.brushUndo): tools.brush.radius changed, and the control writes only settings.brushUndo, doc.unsaved",
  ]);
});

test("KNOWN FAULT (J90): a pick in the type list is written outside any input", async ({
  page,
}) => {
  await startSession(page, app);
  const id = await activeBrush(page);
  await click(page, () => boundAt(page, `tools.brushes[${id}].type`));
  // the press on the popup's row is no input of the recorder's (F19)
  const row = await menuRowAt(page, "Blur");
  await page.mouse.click(row.x, row.y);
  await screenPasses(page);
  await click(page, () => boundAt(page, `tools.brushes[${id}].type`));
  expect(
    await page.evaluate((id) => {
      const C = (window as unknown as PinWindow).C;
      return C.api.getValue(C, `tools.brushes[${id}].type`);
    }, id)
  ).toBe(1);

  // so the write it makes is seen before the next input; a fix of J90 empties this
  expect(await declaredChangeViolations(page)).toEqual([
    "before input n (edit paint_properties/prop:tools.brushes[n].type): doc.unsaved, tools.brush.type changed outside any input",
  ]);
});
