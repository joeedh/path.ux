import { expect, test, type Page } from "@playwright/test";

import { check } from "../../scripts/uxmodel/check";
import { traceFromJSON, type TraceJSON } from "../../scripts/uxmodel/json_trace";
import { docToPage, memoryPickers } from "./app";
import { run } from "./gestures";
import { paintDesktopRules } from "../../paint/uxmodel/rules";
import { readApp, startSession, step, type AppRead } from "./uxmodel_review_session";
import { readSchema } from "./uxmodel_run";

// J82, a known fault of the checker, pinned on the paint app. The session is recorded and checked
// here and its trace is written nowhere, so no kept view reads it. It imports Playwright's own
// `test`, so UXMODEL_RECORD_SPECS does not record it either. Run `pnpm run build` first

type GapWindow = {
  __release?: () => void;
  showSaveFilePicker: () => Promise<unknown>;
  C: { api: { getValue(ctx: unknown, path: string): unknown } };
  uxRecorder: { stop(): void; trace(): TraceJSON };
};

let app: AppRead;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  app = await readApp(page);
  await page.close();
});

/** A pointer move over the canvas: an input that settles at once and changes nothing. */
async function moveOverCanvas(page: Page, dx: number) {
  const at = await docToPage(page, 300 + dx, 300);
  await step(page, () => page.mouse.move(at.x, at.y));
}

test("KNOWN FAULT (J82): a Save answered after a later input is charged to the gap before the next one", async ({
  page,
}) => {
  await page.addInitScript(memoryPickers);
  await startSession(page, app, async () => {
    await run(page, "layer.add(type='RASTER')");
    await page.evaluate(() => {
      const win = window as unknown as GapWindow;
      const picker = win.showSaveFilePicker;
      const held = new Promise<void>((resolve) => (win.__release = resolve));
      win.showSaveFilePicker = async () => {
        await held;
        return picker();
      };
    });
  });
  await moveOverCanvas(page, 0);
  await step(page, () => page.keyboard.press("Control+s"));
  await moveOverCanvas(page, 20);
  // the test answers the held dialog, as a user would outside the page
  await page.evaluate(() => (window as unknown as GapWindow).__release!());
  await expect
    .poll(() =>
      page.evaluate(() => {
        const C = (window as unknown as GapWindow).C;
        return C.api.getValue(C, "saveRunning");
      })
    )
    .toBe(false);
  await moveOverCanvas(page, 40);

  await page.evaluate(() => (window as unknown as GapWindow).uxRecorder.stop());
  const json = await page.evaluate(() => (window as unknown as GapWindow).uxRecorder.trace());
  const read = readSchema(app.schema);
  const trace = traceFromJSON(json, read);
  const findings = check(read.model, paintDesktopRules(read.model, app.text), { trace });
  const lines = findings
    .filter((f) => f.rule === "conformance.declared-change" && f.status === "violated")
    .map((f) => f.message);
  // a fix of J82 flips this: app.save is declared to finish later and to write both terms, so the
  // drift is unverified, naming app.save
  expect(lines).toEqual([
    "before input 4 (pointer move paint_canvas/surface:view): doc.unsaved, saveRunning changed outside any input",
  ]);
});
