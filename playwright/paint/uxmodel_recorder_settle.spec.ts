import { expect, test, type Page } from "@playwright/test";

import { type TraceJSON, type TraceStateJSON } from "../../scripts/uxmodel/json_trace";
import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { docToPage, nextFrames, screenPasses } from "./app";
import { run, shapeSetup } from "./gestures";
import {
  canvasInstance,
  canvasViews,
  commandAt,
  pointAtCanvas,
  splitCanvas,
} from "./uxmodel_canvases";
import { openRows } from "./uxmodel_dom";
import {
  expectResults,
  finish,
  traceFindings,
  readModel,
  startRecording,
  type RecorderWindow,
} from "./uxmodel_recorder_session";

// Two things the recorder must not get wrong in an honest session. An input that begins while an
// earlier input's change is still being drawn waits for that drawing before it settles. And the
// canvas in use is the one the person worked in: a press in it, a wheel event it handled, or a
// key its own keymap took, never a modifier alone, a key the screen took or the pointer passing.
// Run `pnpm run build` first

let schema: SchemaJSON;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  schema = await readModel(page);
  await page.close();
});

type ScreenWindow = { C: { screen: { update?: () => void } } };

/**
 * Stops the screen's update passes, or lets them run again. A stopped screen draws no change, so
 * a record that settles meanwhile without waiting for the passes reads a state not yet drawn.
 */
function holdPasses(page: Page, held: boolean) {
  return page.evaluate((held) => {
    const screen = (window as unknown as ScreenWindow).C.screen;
    if (held) {
      screen.update = () => {};
    } else {
      delete screen.update;
    }
  }, held);
}

/** Waits until the recorder has closed every input on its own. */
async function allClosed(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (window as unknown as RecorderWindow).uxRecorder.current().open === undefined
        ),
      { timeout: 8000 }
    )
    .toBe(true);
}

/** Each record that settled and whose state after is not the state the next input found. */
function settledThenChanged(json: TraceJSON): string[] {
  const at = (s: TraceStateJSON | number) =>
    JSON.stringify(typeof s === "number" ? json.states?.[s] : s);
  return json.events.flatMap((event, i) => {
    const next = json.events[i + 1];
    return event.settled && next !== undefined && at(event.after) !== at(next.before)
      ? [`${i} ${event.input}, then ${i + 1} ${next.input}`]
      : [];
  });
}

const traceOf = (page: Page) =>
  page.evaluate(() => (window as unknown as RecorderWindow).uxRecorder.trace());

/**
 * A drag released with the screen's passes stopped, and a key pressed at once: the release's
 * change is not drawn until the passes run again, and the key must wait for that.
 */
async function releaseThenKey(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) {
    await page.mouse.move(from.x + (dx * i) / 4, from.y + (dy * i) / 4);
  }
  await holdPasses(page, true);
  await page.mouse.up();
  await page.keyboard.press("F7");
  // long enough for the release's flush and debounces to run, with no pass to draw them
  await page.waitForTimeout(600);
  await holdPasses(page, false);
  await screenPasses(page, 3);
  await page.keyboard.press("F7");
  await allClosed(page);
}

test("a key at once after a new shape's release waits for the shape's panel to be drawn", async ({
  page,
}) => {
  await startRecording(page, schema, async () => {
    await shapeSetup(page);
    await run(page, "toolmode.set_shape_tool(tool='RECT')");
    await nextFrames(page);
  });
  await releaseThenKey(page, await docToPage(page, 300, 300), 80, 60);
  const json = await traceOf(page);
  const done = await finish(page, schema, "settle-create-then-key");
  expectResults("settle-create-then-key", done);
  expect(settledThenChanged(json)).toEqual([]);

  const keys = json.events.filter((event) => event.input === "key F7");
  expect(keys.map((event) => event.settled)).toEqual([true, true]);
  // the press starts the shape's gesture, which is no command of the model, so nothing ran
  const press = json.events.find((event) => event.input.startsWith("pointer down"));
  expect(press).toMatchObject({ ran: false, step: { from: "idle", to: "creating" } });
  expect(press?.command).toBeUndefined();
});

test("a key at once after a picked shape's release waits for the shape's panel to be drawn", async ({
  page,
}) => {
  await startRecording(page, schema, async () => {
    await shapeSetup(page);
    await run(page, "shape.add(x1=300 y1=100 x2=400 y2=200)");
    await run(page, "shape.select_none()");
    await run(page, "toolmode.set_shape_tool(tool='SELECT')");
    await nextFrames(page);
  });
  await releaseThenKey(page, await docToPage(page, 350, 150), 40, 30);
  const json = await traceOf(page);
  const done = await finish(page, schema, "settle-pick-then-key");
  expectResults("settle-pick-then-key", done);
  expect(settledThenChanged(json)).toEqual([]);
  expect(json.events.filter((event) => event.input === "key F7").map((e) => e.settled)).toEqual([
    true,
    true,
  ]);
});

test("keys each cutting the one before, just after a new shape's release", async ({ page }) => {
  await startRecording(page, schema, async () => {
    await shapeSetup(page);
    await run(page, "toolmode.set_shape_tool(tool='RECT')");
    await nextFrames(page);
  });
  const from = await docToPage(page, 300, 300);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 80, from.y + 60, { steps: 4 });
  await page.mouse.up();
  for (const key of ["F7", "F8", "F9"]) {
    await page.keyboard.press(key);
  }
  await page.waitForTimeout(600);
  await page.keyboard.press("F7");
  await allClosed(page);
  // which of the inputs settled is left to timing; none may settle on a state that then changes
  expect(settledThenChanged(await traceOf(page))).toEqual([]);
  await finish(page, schema, "settle-keys-cutting");
});

async function zoomInFromMenu(page: Page) {
  await page.locator('dropbox-x[name="View"]').click();
  await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);
  await screenPasses(page);
  const row = await commandAt(page, "view.zoom(dir=1)");
  await page.mouse.click(row.x, row.y);
  await screenPasses(page);
}

/** The instance the record of View > Zoom In names, and the canvases it zoomed. */
async function zoomRecord(page: Page, name: string, ids: string[], before: number[]) {
  await allClosed(page);
  const after = (await canvasViews(page)).map((view) => view.zoom);
  const json = await traceOf(page);
  const done = await finish(page, schema, name);
  expectResults(name, done);
  const zoom = json.events.find((e) => e.input === "click menu.View/cmd:view.zoom(dir=1)");
  return { named: zoom?.instance, zoomed: ids.filter((_, i) => after[i] !== before[i]) };
}

test("a wheel event a canvas handled puts that canvas in use", async ({ page }) => {
  await startRecording(page, schema, () => splitCanvas(page));
  const ids = (await canvasViews(page)).map((view) => canvasInstance(view.areaId));
  const press = await docToPage(page, 200, 200, 1);
  await page.mouse.click(press.x, press.y);
  await screenPasses(page);
  const over = await docToPage(page, 200, 200, 0);
  await page.mouse.move(over.x, over.y);
  await page.mouse.wheel(0, -120);
  await screenPasses(page);
  const before = (await canvasViews(page)).map((view) => view.zoom);
  await zoomInFromMenu(page);
  const { named, zoomed } = await zoomRecord(page, "in-use-wheel", ids, before);
  expect(named).toBe(ids[0]);
  expect(zoomed).toEqual([ids[0]]);
});

test("a press in the Layers editor leaves the pressed canvas in use", async ({ page }) => {
  await startRecording(page, schema, () => splitCanvas(page));
  const ids = (await canvasViews(page)).map((view) => canvasInstance(view.areaId));
  const press = await docToPage(page, 200, 200, 1);
  await page.mouse.click(press.x, press.y);
  await screenPasses(page);
  // the Layers editor is no instanced scope, so it cannot take the canvas's place
  const add = await commandAt(page, "layer.add(type='VECTOR')", "button");
  await page.mouse.click(add.x, add.y);
  await screenPasses(page);
  const before = (await canvasViews(page)).map((view) => view.zoom);
  await zoomInFromMenu(page);
  const { named, zoomed } = await zoomRecord(page, "in-use-layers", ids, before);
  expect(named).toBe(ids[1]);
  // the app zooms the first canvas instead, the pinned wrong-canvas fault, which the checker reports
  expect(zoomed).toEqual([ids[0]]);
});

for (const key of ["Shift", "Control+z"]) {
  test(`${key} with the pointer over the other canvas leaves the pressed canvas in use`, async ({
    page,
  }) => {
    await startRecording(page, schema, () => splitCanvas(page));
    const ids = (await canvasViews(page)).map((view) => canvasInstance(view.areaId));
    const press = await docToPage(page, 200, 200, 0);
    await page.mouse.click(press.x, press.y);
    await screenPasses(page);
    await pointAtCanvas(page, 1);
    await screenPasses(page);
    await page.keyboard.press(key);
    await screenPasses(page);
    const before = (await canvasViews(page)).map((view) => view.zoom);
    await zoomInFromMenu(page);
    const name = `in-use-${key === "Shift" ? "shift" : "ctrl-z"}`;
    const { named, zoomed } = await zoomRecord(page, name, ids, before);
    expect(named).toBe(ids[0]);
    expect(zoomed).toEqual([ids[0]]);
  });
}

test("with the canvas used last joined away, a View command names no instance", async ({
  page,
}) => {
  await startRecording(page, schema, () => splitCanvas(page));
  const press = await docToPage(page, 200, 200, 1);
  await page.mouse.click(press.x, press.y);
  await screenPasses(page);
  // the canvas just pressed is merged into the other, as dragging the border away does
  await page.evaluate(() => {
    type Sarea = { area?: { constructor: { define(): { areaname: string } } } };
    type Screen = { sareas: Sarea[]; collapseArea(sarea: Sarea): void };
    const screen = (window as unknown as { C: { screen: Screen } }).C.screen;
    const canvases = screen.sareas.filter(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    );
    screen.collapseArea(canvases[1]);
  });
  await expect.poll(async () => (await canvasViews(page)).length).toBe(1);
  await screenPasses(page);
  await zoomInFromMenu(page);
  await allClosed(page);
  const json = await traceOf(page);
  const done = await finish(page, schema, "in-use-closed");
  expectResults("in-use-closed", done);
  const zoom = json.events.find((e) => e.input === "click menu.View/cmd:view.zoom(dir=1)");
  expect(zoom?.command).toBe("view.zoom(dir=1)");
  expect(zoom?.instance).toBeUndefined();
  // what the command wrote to a canvas cannot be held to one, so the checker doubts it
  const doubts = traceFindings(done.model, done.trace).findings.filter(
    (f) => f.status === "unverified" && f.message.includes("input " + json.events.indexOf(zoom!))
  );
  expect(doubts.map((f) => `${f.rule}: ${f.message}`)).toContainEqual(
    expect.stringMatching(/instance/)
  );
});
