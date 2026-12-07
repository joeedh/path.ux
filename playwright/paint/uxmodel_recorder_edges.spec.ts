import { expect, test, type Page } from "@playwright/test";

import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { screenPasses } from "./app";
import {
  canvasInstance,
  canvasViews,
  commandAt,
  pointAtCanvas,
  splitCanvas,
} from "./uxmodel_canvases";
import { boundAt, openRows } from "./uxmodel_dom";
import {
  actor,
  disagreements,
  expectResults,
  finish,
  inputCount,
  readModel,
  recorded,
  startRecording,
  type Expected,
  type RecorderWindow,
} from "./uxmodel_recorder_session";
import { takeStep } from "./uxmodel_states";

// Inputs at the edges of what the recorder can know: a key held by a modal tool or a menu, a
// click with no pointer, two keys in one task, a press held on a menu row, a text field, and a
// command still running when the recording stops. Each record must say what is known and no more

let schema: SchemaJSON;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  schema = await readModel(page);
  await page.close();
});

async function aimAt(page: Page, n: number) {
  await pointAtCanvas(page, n);
  await screenPasses(page);
}

async function openMenu(page: Page, title: string) {
  await page.locator(`dropbox-x[name="${title}"]`).click();
  await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);
  await screenPasses(page);
}

const layerCount = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { C: { doc: { layers: unknown[] } } }).C.doc.layers.length
  );

test("keys typed into a text field are the field's", async ({ page }) => {
  await startRecording(page, schema);
  const field = "paint_properties/prop:tools.brush.name";
  const expected: Expected[] = [];
  const act = actor(page, expected);
  const at = await boundAt(page, "tools.brush.name");
  await act(`edit ${field}`, { takenBy: `control ${field}`, ran: false }, () =>
    page.mouse.click(at.x, at.y)
  );
  await act("key A", { takenBy: `field ${field}`, ran: false }, () => page.keyboard.press("a"));
  const done = await finish(page, schema, "edge-field");
  expectResults("edge-field", done);
  expect(disagreements(done.trace, expected)).toEqual([]);
  expect(done.trace[expected[1].index].before.focus).toBe(field);
});

test("a key during a stroke is held by the stroke's machine, which reports it held", async ({
  page,
}) => {
  await startRecording(page, schema);
  const view = await pointAtCanvas(page, 0);
  await page.mouse.down();
  await page.mouse.move(view.middle.x + 20, view.middle.y + 10, { steps: 3 });
  const from = await inputCount(page);
  await page.keyboard.press("]");
  const index = await recorded(page, "key ]", from);
  await page.mouse.up();
  await screenPasses(page);
  const done = await finish(page, schema, "edge-stroke-key");
  expectResults("edge-stroke-key", done);
  const key = done.trace[index];
  expect(key.takenBy).toBe("machine canvas.paint");
  expect(key.step).toBeUndefined();
  expect(key.command).toBeUndefined();
  expect(key.ran).toBe(false);
});

test("Escape in an open menu is the menu's, and a bare modifier is not known to be anyone's", async ({
  page,
}) => {
  await startRecording(page, schema);
  await aimAt(page, 0);
  const expected: Expected[] = [];
  const act = actor(page, expected);
  await act(
    "key shift+Shift",
    { takenBy: /^unknown paint_canvas\.on_keydown saw the key/, ran: false },
    () => page.keyboard.press("Shift")
  );
  await act(
    "click menu/open:menu.View",
    { takenBy: "control menu/open:menu.View", ran: false },
    () => openMenu(page, "View")
  );
  await act(
    "key Escape",
    { takenBy: /^unknown the open menu menu\.View held the key/, ran: false },
    () => page.keyboard.press("Escape")
  );
  const done = await finish(page, schema, "edge-menu-escape");
  expectResults("edge-menu-escape", done);
  expect(disagreements(done.trace, expected)).toEqual([]);
  expect(await openRows(page)).toEqual([]);
});

test("refusals: a hotkey and a tool button carry the reason, a disabled menu row runs nothing", async ({
  page,
}) => {
  await startRecording(page, schema);
  await aimAt(page, 0);
  const expected: Expected[] = [];
  const act = actor(page, expected);
  await act(
    "key ctrl+Z",
    {
      command: "app.undo()",
      takenBy: "keymap screen.keymap",
      ran    : false,
      refusal: "Nothing to undo",
    },
    () => page.keyboard.press("Control+z")
  );
  const button = "paint_layers/cmd:layer.delete()";
  await act(
    `click ${button}`,
    {
      command: "layer.delete()",
      takenBy: `control ${button}`,
      ran    : false,
      refusal: "The last layer cannot be deleted.",
    },
    async () => {
      const at = await commandAt(page, "layer.delete()", "button");
      await page.mouse.click(at.x, at.y);
    }
  );
  await act(
    "click menu/open:menu.Layer",
    { takenBy: "control menu/open:menu.Layer", ran: false },
    () => openMenu(page, "Layer")
  );
  const row = "menu.Layer/cmd:layer.delete()";
  await act(`click ${row}`, { takenBy: `control ${row}`, ran: false }, async () => {
    const at = await commandAt(page, "layer.delete()");
    await page.mouse.click(at.x, at.y);
  });
  const done = await finish(page, schema, "edge-refusals");
  expectResults("edge-refusals", done);
  expect(disagreements(done.trace, expected)).toEqual([]);
});

test("a paste still waiting on the clipboard when the recording stops has no outcome", async ({
  page,
}) => {
  await startRecording(page, schema, async () => {
    await takeStep(page, "shape mode");
    await takeStep(page, "exec", "layer.add(type='VECTOR')");
    await page.evaluate(() => (window as unknown as RecorderWindow).useMemoryClipboard(800));
  });
  await aimAt(page, 0);
  const from = await inputCount(page);
  await page.keyboard.press("Control+v");
  // stopped at once, while the clipboard has not answered
  const done = await finish(page, schema, "edge-paste-stopped");
  expectResults("edge-paste-stopped", done);
  const paste = done.trace.slice(from).find((e) => e.input === "key ctrl+V")!;
  expect(paste.input).toBe("key ctrl+V");
  expect(paste.command).toBe("shape.paste()");
  expect(paste.ran).toBe(false);
  expect(paste.refusal).toBeUndefined();
  expect(paste.settled).toBe(false);
  expect(paste.waitingOn).toContainEqual(expect.objectContaining({ command: "shape.paste()" }));
});

test("a click with no pointer is an input of its own, and a key nothing takes runs nothing", async ({
  page,
}) => {
  await startRecording(page, schema);
  const at = await boundAt(page, "tools.brush.radius");
  await page.mouse.move(at.x, at.y + 60);
  await screenPasses(page);
  const before = await layerCount(page);
  const from = await inputCount(page);
  await page.keyboard.press("q");
  // a click with no pointer down, as a key on a focused button or code sends it
  await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const button = all(document).find((el) => {
      const symbol = Object.getOwnPropertySymbols(el).find((s) => s.description === "uxMeta");
      const tags = symbol && (el as unknown as Record<symbol, Map<string, unknown>>)[symbol];
      const tools = [...(tags?.values() ?? [])].flatMap(
        (tag) => (tag as { tools?: { fullPath?: string }[] }).tools ?? []
      );
      return (
        !(el instanceof HTMLLIElement) &&
        tools.some((t) => t.fullPath === "layer.add(type='VECTOR')")
      );
    }) as HTMLElement | undefined;
    button?.click();
  });
  const click = await recorded(page, "click paint_layers/cmd:layer.add(type='VECTOR')", from);
  await screenPasses(page);
  const done = await finish(page, schema, "edge-click-from-code");
  expectResults("edge-click-from-code", done);
  expect(await layerCount(page)).toBe(before + 1);
  const key = done.trace.slice(from).find((e) => e.input === "key Q")!;
  expect(key.command).toBeUndefined();
  expect(key.ran).toBe(false);
  expect(done.trace[click].command).toBe("layer.add(type='VECTOR')");
  expect(done.trace[click].ran).toBe(true);
});

test("a tool a test's code runs at once after a key is the code's, not the key's", async ({
  page,
}) => {
  await startRecording(page, schema);
  const from = await inputCount(page);
  // the browser runs a test's evaluate ahead of the timer that ends the key's dispatch
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("F7");
    await page.evaluate(() => {
      type Api = { execTool(ctx: unknown, path: string): unknown };
      const C = (window as unknown as { C: { api: Api } }).C;
      return C.api.execTool(C, "layer.add(type='RASTER')");
    });
  }
  await screenPasses(page);
  const done = await finish(page, schema, "edge-code-after-key");
  expectResults("edge-code-after-key", done);
  const after = done.trace.slice(from);
  expect(after.filter((e) => e.input === "key F7").map((e) => e.command)).toEqual(
    Array(8).fill(undefined)
  );
  expect(after.filter((e) => e.input === "other tool layer.add(type='RASTER')")).toHaveLength(8);
});

test("two keys dispatched in one task are two inputs, the first closed by the second", async ({
  page,
}) => {
  await startRecording(page, schema);
  await aimAt(page, 0);
  const from = await inputCount(page);
  await page.evaluate(() => {
    const send = () => {
      const e = new KeyboardEvent("keydown", { key: "]", code: "BracketRight", bubbles: true });
      Object.defineProperty(e, "keyCode", { get: () => 221 });
      document.body.dispatchEvent(e);
    };
    send();
    send();
  });
  await screenPasses(page);
  const done = await finish(page, schema, "edge-two-keys");
  expectResults("edge-two-keys", done);
  const keys = done.trace.slice(from).filter((e) => e.input === "key ]");
  expect(keys).toHaveLength(2);
  expect(keys.map((e) => e.command)).toEqual([
    "brush.step_radius(dir=1)",
    "brush.step_radius(dir=1)",
  ]);
  // the first had not finished when the second came, so it has no outcome
  expect(keys[0].settled).toBe(false);
  expect(keys[0].ran).toBe(false);
  expect(keys[1].ran).toBe(true);
});

test("a press held on a menu row stays open until its release runs the command", async ({
  page,
}) => {
  await startRecording(page, schema);
  await aimAt(page, 0);
  await openMenu(page, "Layer");
  const before = await layerCount(page);
  const at = await commandAt(page, "layer.duplicate()");
  await page.mouse.move(at.x, at.y);
  const from = await inputCount(page);
  await page.mouse.down();
  // held longer than an input takes to settle
  await page.waitForTimeout(700);
  await page.mouse.up();
  const index = await recorded(page, "click menu.Layer/cmd:layer.duplicate()", from);
  await screenPasses(page);
  const done = await finish(page, schema, "edge-held-row");
  expectResults("edge-held-row", done);
  expect(await layerCount(page)).toBe(before + 1);
  expect(done.trace[index].command).toBe("layer.duplicate()");
  expect(done.trace[index].ran).toBe(true);
  expect(done.trace.slice(from).filter((e) => e.input.startsWith("other tool"))).toEqual([]);
});

test("a menu command after hovering the canvas not in use", async ({ page }) => {
  await startRecording(page, schema, () => splitCanvas(page));
  const ids = (await canvasViews(page)).map((v) => canvasInstance(v.areaId));
  await aimAt(page, 0);
  await page.keyboard.press("=");
  await screenPasses(page);
  // the pointer rests on the other canvas, with no press and no key
  await pointAtCanvas(page, 1);
  await openMenu(page, "View");
  const before = (await canvasViews(page)).map((v) => v.zoom);
  const from = await inputCount(page);
  const row = await commandAt(page, "view.zoom(dir=1)");
  await page.mouse.click(row.x, row.y);
  const index = await recorded(page, "click menu.View/cmd:view.zoom(dir=1)", from);
  await screenPasses(page);
  const after = (await canvasViews(page)).map((v) => v.zoom);
  const done = await finish(page, schema, "edge-hover-menu");
  expectResults("edge-hover-menu", done);
  const zoomed = ids.filter((_, i) => after[i] !== before[i]);
  console.log(
    JSON.stringify({ hoverMenu: { recordedIn: done.trace[index].instance, zoomed, before, after } })
  );
  // the record names the canvas in use, which the model defines as the one last pressed or keyed
  expect(done.trace[index].instance).toBe(ids[0]);
  expect(zoomed).toHaveLength(1);
});

// the pinned fault "after an update pass a View menu command acts on the last canvas in screen
// order" (faults_pinned.spec.ts), recorded: the user works in the second canvas, an update pass
// moves the context to the first, and View > Zoom In zooms the first
test("View > Zoom In after an update pass, from the canvas the pass did not leave the context on", async ({
  page,
}) => {
  await startRecording(page, schema, () => splitCanvas(page));
  const ids = (await canvasViews(page)).map((v) => canvasInstance(v.areaId));
  await pointAtCanvas(page, 1);
  await screenPasses(page);
  await page.keyboard.press("=");
  await screenPasses(page);
  await openMenu(page, "View");
  const before = (await canvasViews(page)).map((v) => v.zoom);
  const from = await inputCount(page);
  const row = await commandAt(page, "view.zoom(dir=1)");
  await page.mouse.click(row.x, row.y);
  const index = await recorded(page, "click menu.View/cmd:view.zoom(dir=1)", from);
  await screenPasses(page);
  const after = (await canvasViews(page)).map((v) => v.zoom);
  const done = await finish(page, schema, "edge-wrong-canvas");
  expectResults("edge-wrong-canvas", done);
  // the record names the canvas in use, the second; the zoom landed on the first
  expect(done.trace[index].instance).toBe(ids[1]);
  expect(after.map((zoom, i) => zoom !== before[i])).toEqual([true, false]);
});
