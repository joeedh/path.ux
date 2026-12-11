import { type Page } from "@playwright/test";

import { docToPage, expect, memoryPickers, nextFrames, openApp, screenPasses, test } from "./app";
import { finish, rows, run, startProbe } from "./gestures";
import { commandAt, questionsOpen } from "./uxmodel_canvases";
import { openReader } from "./uxmodel_states";

// The paint app's use of the library's file hooks: AppState.fileSaved clears the unsaved flag
// after a Save (J68), and AppState.fileLoading drops a press on the canvas while an Open's file is
// read and loaded (J72). Moved from faults_pinned.spec.ts, where the J68 test was a pinned FAULT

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

// was a FAULT until the library's AppState.fileSaved hook let the app clear its flag (J68)
test("J68: after an edit and a finished Save, New asks nothing and starts a new picture", async ({
  page,
}) => {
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
  expect(await question(page)).toMatchObject({ questions: 0, length: 1, unsaved: false });
  const file = await page.locator('dropbox-x[name="File"]').boundingBox();
  await page.mouse.click(file!.x + file!.width / 2, file!.y + file!.height / 2);
  await screenPasses(page);
  const row = await commandAt(page, "paint.new()", "row");
  await page.mouse.move(row.x, row.y);
  await page.mouse.click(row.x, row.y);
  await screenPasses(page);
  await expect
    .poll(() => question(page))
    .toMatchObject({ questions: 0, length: 0, unsaved: false });
});

/** Whether the app counts an Open's file as being read or loaded. */
const loadRunning = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { C: { state: { loadRunning: boolean } } }).C.state.loadRunning
  );

const layerCount = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { C: { doc: { layers: unknown[] } } }).C.doc.layers.length
  );

/** Makes the next file an open picker returns wait for `__release` before it can be read. */
function holdOpenRead(page: Page) {
  return page.evaluate(() => {
    type Handle = { name: string; getFile(): Promise<File> };
    const win = window as unknown as {
      showOpenFilePicker: () => Promise<Handle[]>;
      __release?: () => void;
      __reads?: number;
    };
    const picker = win.showOpenFilePicker;
    const held = new Promise<void>((resolve) => (win.__release = resolve));
    win.__reads = 0;
    win.showOpenFilePicker = async () => {
      const [handle] = await picker();
      const getFile = async () => {
        win.__reads!++;
        await held;
        return handle.getFile();
      };
      return [{ name: handle.name, getFile }];
    };
  });
}

// the library's fileLoading hook tells the app while an Open's file is read and loaded, and the
// canvas drops a press meanwhile (J72); the file then opens, and the probe reads the press as blocked
test("J72: a click while an Open's file loads starts nothing, and the file opens", async ({
  page,
}) => {
  await page.addInitScript(memoryPickers);
  await openReader(page);
  await run(page, "layer.add(type='RASTER')");
  await run(page, "app.save()");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as QuestionWindow).__files.size))
    .toBe(1);
  await run(page, "app.new()");
  await screenPasses(page);
  await holdOpenRead(page);
  await startProbe(page);
  await page.keyboard.press("Control+o");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __reads: number }).__reads))
    .toBe(1);
  expect(await loadRunning(page)).toBe(true);
  await strokeAt(page, 300, 300);
  expect(await question(page)).toMatchObject({ questions: 0, length: 0, unsaved: false });

  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await expect.poll(() => loadRunning(page)).toBe(false);
  await nextFrames(page);
  await screenPasses(page);
  const done = await finish(page);
  expect(rows(done)).toEqual(["canvas.paint press.ignored"]);
  expect(done.records.flatMap((r) => r.problems)).toEqual([]);
  expect(done.unaccounted).toEqual([]);
  expect(await layerCount(page)).toBe(2);
  expect(await question(page)).toMatchObject({ questions: 0, length: 0, unsaved: false });
  // no input follows: the checker would wrongly charge the load to the gap before it (J82,
  // pinned in uxmodel_j82_gap.spec.ts). The test below strokes after a load has ended
});

// a file that fails to load ends the load all the same, so the canvas takes the next press
test("J72: after an Open whose file is refused, a click strokes", async ({ page }) => {
  await page.addInitScript(memoryPickers);
  await openApp(page);
  await page.evaluate(() => {
    const win = window as unknown as QuestionWindow;
    win.__files.set("drawing.pxpaint", new Blob([new Uint8Array([1, 2, 3])]));
  });
  await holdOpenRead(page);
  await page.keyboard.press("Control+o");
  await expect.poll(() => loadRunning(page)).toBe(true);
  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await expect.poll(() => loadRunning(page)).toBe(false);
  await screenPasses(page);
  expect(await layerCount(page)).toBe(1);
  await strokeAt(page, 300, 300);
  expect(await question(page)).toMatchObject({ length: 1, unsaved: true });
});
