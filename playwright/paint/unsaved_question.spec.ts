import { type Page } from "@playwright/test";

import { docToPage, expect, memoryPickers, nextFrames, openApp, screenPasses, test } from "./app";
import { run, shapeSetup, touchScreen } from "./gestures";
import { commandAt, questionsOpen } from "./uxmodel_canvases";

// F23: the question File > New and Open (Ctrl+O) ask while the document holds unsaved work, each
// session driven through real input

type QuestionWindow = {
  C: {
    api: { getValue(ctx: unknown, path: string): unknown };
    doc: { layers: unknown[] };
    tools: { mode: number };
    toolstack: { cur: number; length: number };
  };
  __release?: () => void;
  __releases?: (() => void)[];
  __files: Map<string, Blob>;
};

/** What the sessions read: the question, the document, the stack and the flag. */
async function state(page: Page) {
  const rest = await page.evaluate(() => {
    const C = (window as unknown as QuestionWindow).C;
    return {
      layers : C.doc.layers.length,
      mode   : C.tools.mode,
      cur    : C.toolstack.cur,
      length : C.toolstack.length,
      unsaved: C.api.getValue(C, "doc.unsaved"),
      saving : C.api.getValue(C, "saveRunning"),
    };
  });
  return { questions: await questionsOpen(page), ...rest };
}

// an opened file replaces the screen, whose update passes a wait would then never see
const settle = (page: Page, replaces: boolean) =>
  replaces ? nextFrames(page) : screenPasses(page);

async function click(
  page: Page,
  at: { x: number; y: number } | Promise<{ x: number; y: number }>,
  replaces = false
) {
  const { x, y } = await at;
  await page.mouse.move(x, y);
  await page.mouse.click(x, y);
  await settle(page, replaces);
}

async function fileMenu(page: Page, command: "paint.new()" | "paint.open()") {
  const box = await page.locator('dropbox-x[name="File"]').boundingBox();
  await click(page, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 });
  await click(page, commandAt(page, command, "row"));
}

const answer = (page: Page, command: string, replaces = false) =>
  click(page, commandAt(page, command, "button"), replaces);

async function key(page: Page, chord: string, replaces = false) {
  await page.keyboard.press(chord);
  await settle(page, replaces);
}

/** A press, two moves and a release on the canvas, with `during` run before the release. */
async function stroke(page: Page, during?: () => Promise<void>) {
  const at = await docToPage(page, 300, 300);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 30, at.y + 10, { steps: 3 });
  await during?.();
  await page.mouse.move(at.x + 60, at.y + 20, { steps: 3 });
  await page.mouse.up();
  await screenPasses(page);
}

/** A saved file of two layers to open, and a new document left with nothing unsaved. */
async function savedFileThenNew(page: Page) {
  await run(page, "layer.add(type='RASTER')");
  await run(page, "app.save()");
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __files: Map<string, Blob> }).__files.size)
    )
    .toBe(1);
  await run(page, "app.new()");
  await screenPasses(page);
  expect(await state(page)).toMatchObject({ layers: 1, length: 0, unsaved: false });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(memoryPickers);
  await openApp(page);
});

test("New with nothing unsaved asks nothing", async ({ page }) => {
  await run(page, "layer.add(type='RASTER')");
  await run(page, "app.new()");
  await fileMenu(page, "paint.new()");
  expect(await state(page)).toMatchObject({ questions: 0, layers: 1, length: 0, unsaved: false });
});

test("a stroke, New, Cancel: the stroke and its undo step are kept", async ({ page }) => {
  await stroke(page);
  expect(await state(page)).toMatchObject({ cur: 0, length: 1, unsaved: true });
  await fileMenu(page, "paint.new()");
  expect((await state(page)).questions).toBe(1);
  await answer(page, "paint.keep_unsaved()");
  expect(await state(page)).toMatchObject({ questions: 0, cur: 0, length: 1, unsaved: true });
});

test("a stroke, New, Discard: a new document with nothing to undo or redo", async ({ page }) => {
  await stroke(page);
  await fileMenu(page, "paint.new()");
  await answer(page, "paint.discard_and_new()");
  await expect.poll(() => state(page)).toMatchObject({ questions: 0, length: 0, unsaved: false });
  await key(page, "Control+z");
  await key(page, "Control+Shift+z");
  expect(await state(page)).toMatchObject({ length: 0, cur: -1, unsaved: false });
});

test("Open with nothing unsaved asks nothing", async ({ page }) => {
  await savedFileThenNew(page);
  await key(page, "Control+o", true);
  await expect.poll(() => state(page)).toMatchObject({ questions: 0, layers: 2, unsaved: false });
});

test("a stroke, Open, Cancel: the stroke is kept", async ({ page }) => {
  await savedFileThenNew(page);
  await stroke(page);
  await fileMenu(page, "paint.open()");
  expect((await state(page)).questions).toBe(1);
  await answer(page, "paint.keep_unsaved()");
  expect(await state(page)).toMatchObject({ questions: 0, layers: 1, length: 1, unsaved: true });
});

test("a stroke, Ctrl+O, Discard: the file opens", async ({ page }) => {
  await savedFileThenNew(page);
  await stroke(page);
  await key(page, "Control+o");
  expect((await state(page)).questions).toBe(1);
  await answer(page, "paint.discard_and_open()", true);
  await expect
    .poll(() => state(page))
    .toMatchObject({ questions: 0, layers: 2, length: 0, unsaved: false });
});

// the flag records that a tool ran, not how far the stack is from the file, so it may ask too often
test("a stroke, undone back to the new document, New: New still asks", async ({ page }) => {
  await stroke(page);
  await key(page, "Control+z");
  await fileMenu(page, "paint.new()");
  expect(await state(page)).toMatchObject({ questions: 1, cur: -1, length: 1 });
});

// a press outside the question is pinned in faults_pinned.spec.ts: it also reaches the canvas
test("Escape closes the question and keeps the document", async ({ page }) => {
  await stroke(page);
  await fileMenu(page, "paint.new()");
  await key(page, "Escape");
  expect(await state(page)).toMatchObject({ questions: 0, length: 1, unsaved: true });
});

/** One wheel step over the canvas, which zooms it, and the zoom after it. */
async function wheelZoom(page: Page) {
  const at = await docToPage(page, 300, 300);
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -100);
  await screenPasses(page);
  return page.evaluate(() => {
    type Area = { constructor: { define(): { areaname: string } }; zoom: number };
    const C = (window as unknown as { C: { screen: { sareas: { area?: Area }[] } } }).C;
    const canvas = C.screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    );
    return canvas!.area!.zoom;
  });
}

// the view is saved, but it is not work, so New after only looking asks nothing (F23)
test("a zoom, New: nothing is asked", async ({ page }) => {
  expect(await wheelZoom(page)).not.toBe(1);
  await fileMenu(page, "paint.new()");
  expect(await state(page)).toMatchObject({ questions: 0, length: 0, unsaved: false });
});

test("a stroke, a zoom, New: New asks", async ({ page }) => {
  await stroke(page);
  expect(await wheelZoom(page)).not.toBe(1);
  await fileMenu(page, "paint.new()");
  expect(await state(page)).toMatchObject({ questions: 1, length: 1, unsaved: true });
});

// as with any undo back to the file, the flag records that a tool ran, so New asks
test("a zoom, a stroke, its undo, New: New asks", async ({ page }) => {
  expect(await wheelZoom(page)).not.toBe(1);
  await stroke(page);
  await key(page, "Control+z");
  await fileMenu(page, "paint.new()");
  expect(await state(page)).toMatchObject({ questions: 1, cur: -1, length: 1 });
});

test("a second New while the question is open leaves one question", async ({ page }) => {
  await stroke(page);
  await fileMenu(page, "paint.new()");
  await key(page, "Control+o");
  expect(await state(page)).toMatchObject({ questions: 1, length: 1 });
});

// the question is not modal: the screen's keys still run beneath it
test("Ctrl+Z and a mode key while the question is open run, and leave it open", async ({
  page,
}) => {
  await stroke(page);
  await fileMenu(page, "paint.new()");
  await key(page, "Control+z");
  await key(page, "v");
  expect(await state(page)).toMatchObject({ questions: 1, cur: -1, mode: 1, unsaved: true });
  await answer(page, "paint.discard_and_new()");
  await expect.poll(() => state(page)).toMatchObject({ questions: 0, length: 0, unsaved: false });
});

// the stroke holds every key but Escape (stroke.ts on_keydown), so nothing runs and nothing is lost
test("Ctrl+O during a stroke is held by it and asks nothing; the stroke is one step", async ({
  page,
}) => {
  await stroke(page, () => key(page, "Control+o"));
  expect(await state(page)).toMatchObject({ questions: 0, cur: 0, length: 1, unsaved: true });
});

const filesSaved = (page: Page) =>
  page.evaluate(() => (window as unknown as QuestionWindow).__files.size);

test("Ctrl+O during a save asks, and the save still finishes", async ({ page }) => {
  await page.evaluate(() => {
    const win = window as unknown as QuestionWindow & {
      showSaveFilePicker: () => Promise<unknown>;
    };
    const picker = win.showSaveFilePicker;
    const held = new Promise<void>((resolve) => (win.__release = resolve));
    win.showSaveFilePicker = async () => {
      await held;
      return picker();
    };
  });
  await stroke(page);
  await key(page, "Control+s");
  expect((await state(page)).saving).toBe(true);
  await key(page, "Control+o");
  expect((await state(page)).questions).toBe(1);
  await page.evaluate(() => (window as unknown as QuestionWindow).__release!());
  // nothing changed since the save serialized, so its write clears the flag (J68)
  await expect
    .poll(() => state(page))
    .toMatchObject({ questions: 1, saving: false, length: 1, unsaved: false });
});

// the save serialized the picture before its dialog opened, and the dialog leaves the canvas free,
// so a stroke made meanwhile is not in the file: the flag stays set and New asks (J68)
test("a stroke while the Save dialog is open: the save finishes, and the flag stays set", async ({
  page,
}) => {
  await page.evaluate(() => {
    const win = window as unknown as QuestionWindow & {
      showSaveFilePicker: () => Promise<unknown>;
    };
    const picker = win.showSaveFilePicker;
    const held = new Promise<void>((resolve) => (win.__release = resolve));
    win.showSaveFilePicker = async () => {
      await held;
      return picker();
    };
  });
  await stroke(page);
  await key(page, "Control+s");
  expect((await state(page)).saving).toBe(true);
  await stroke(page);
  expect(await state(page)).toMatchObject({ length: 2, unsaved: true });
  await page.evaluate(() => (window as unknown as QuestionWindow).__release!());
  await expect.poll(() => filesSaved(page)).toBe(1);
  await expect.poll(() => state(page)).toMatchObject({ saving: false, length: 2, unsaved: true });
  // no input follows: the trace checker would charge the save's late write, which no recorded
  // input made, to the gap before it. With the flag set, New asks, as the sessions above show
});

test("an export of a clean picture, then New: nothing is asked", async ({ page }) => {
  await run(page, "paint.export_png()");
  await expect.poll(() => filesSaved(page)).toBe(1);
  await fileMenu(page, "paint.new()");
  expect(await state(page)).toMatchObject({ questions: 0, unsaved: false });
});

// the app's Open decides before the dialog and the load comes after it, so the load refuses a
// picture that changed in between; the library reports the error and nothing is replaced (P5)
test("a stroke while the Open dialog is open: the file is not opened, and the stroke is kept", async ({
  page,
}) => {
  await savedFileThenNew(page);
  await page.evaluate(() => {
    const win = window as unknown as QuestionWindow & {
      showOpenFilePicker: () => Promise<unknown>;
    };
    const picker = win.showOpenFilePicker;
    const held = new Promise<void>((resolve) => (win.__release = resolve));
    win.showOpenFilePicker = async () => {
      await held;
      return picker();
    };
  });
  await key(page, "Control+o");
  await stroke(page);
  expect(await state(page)).toMatchObject({ layers: 1, length: 1, unsaved: true });
  await page.evaluate(() => (window as unknown as QuestionWindow).__release!());
  await nextFrames(page);
  await screenPasses(page);
  expect(await state(page)).toMatchObject({ layers: 1, length: 1, unsaved: true });
  await key(page, "Control+o");
  expect((await state(page)).questions).toBe(1);
});

// a box select is no undo step, so Escape puts its flag back at once, but only if nothing else
// marked the picture while it ran (B2). A touch was the way to mark it, and a press during a
// gesture is now dropped (F24), so nothing does; tests/paint/unsaved_marks.test.ts keeps the case
test("a box select withdrawn while a touch pressed a shape: nothing moved, and Escape leaves nothing unsaved", async ({
  page,
}) => {
  await shapeSetup(page);
  await run(page, "app.save()");
  await expect.poll(() => filesSaved(page)).toBe(1);
  await run(page, "app.open()");
  await expect.poll(() => state(page)).toMatchObject({ length: 0, unsaved: false });
  await screenPasses(page);
  const touch = await touchScreen(page);
  const at = await docToPage(page, 600, 500);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y + 40, { steps: 4 });
  const shape = await docToPage(page, 150, 150);
  await touch.start(shape);
  for (let i = 1; i <= 5; i++) {
    await touch.move({ x: shape.x + i * 10, y: shape.y + i * 10 });
  }
  await touch.end();
  await screenPasses(page);
  expect(await state(page)).toMatchObject({ length: 0, unsaved: true });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await screenPasses(page);
  expect(await state(page)).toMatchObject({ length: 0, unsaved: false });
});

// a load never uses up the note the app's Open took, so each dialog answered after the change is
// refused, however many are open (C10)
test("two Open dialogs held open, a stroke, both answered: neither file is opened", async ({
  page,
}) => {
  await savedFileThenNew(page);
  await page.evaluate(() => {
    const win = window as unknown as QuestionWindow & {
      showOpenFilePicker: () => Promise<unknown>;
    };
    const picker = win.showOpenFilePicker;
    const releases: (() => void)[] = [];
    win.__releases = releases;
    win.showOpenFilePicker = async () => {
      await new Promise<void>((resolve) => releases.push(resolve));
      return picker();
    };
  });
  await key(page, "Control+o");
  await key(page, "Control+o");
  expect(await page.evaluate(() => (window as unknown as QuestionWindow).__releases!.length)).toBe(
    2
  );
  await stroke(page);
  for (const at of [0, 1]) {
    await page.evaluate((at) => (window as unknown as QuestionWindow).__releases![at](), at);
    await nextFrames(page);
    await screenPasses(page);
    expect(await state(page)).toMatchObject({ layers: 1, length: 1, unsaved: true });
  }
});
