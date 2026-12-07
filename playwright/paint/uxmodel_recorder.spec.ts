import { expect, test, type Page } from "@playwright/test";

import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { nextFrames, screenPasses } from "./app";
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
  finish,
  inputCount,
  readModel,
  recorded,
  report,
  expectResults,
  startRecording,
  type Expected,
  type RecorderWindow,
} from "./uxmodel_recorder_session";
import { takeStep } from "./uxmodel_states";

// Sessions recorded as traces of the UX model, written as JSON and read back in Node. Each is
// compared with what the session did and what Playwright reads from the page by itself, and the
// last spec plants faults in the recorder to show that the comparisons catch them. Run
// `pnpm run build` first

let schema: SchemaJSON;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  schema = await readModel(page);
  await page.close();
});

/** Points at a canvas, and waits until the screen sends keys to it. */
async function aimAt(page: Page, n: number) {
  await pointAtCanvas(page, n);
  await screenPasses(page);
}

async function openMenu(page: Page, title: string) {
  await page.locator(`dropbox-x[name="${title}"]`).click();
  await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);
}

async function pressAt(page: Page, at: Promise<{ x: number; y: number }>) {
  const { x, y } = await at;
  await page.mouse.click(x, y);
}

const UNKNOWN = /^unknown /;
const CANVAS_KEYMAP = /^keymap paint_canvas\.keymap/;

test("session (a): keys, menu rows, tool buttons, widget edits and a key's release", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await startRecording(page, schema);
  const canvas = canvasInstance((await canvasViews(page))[0].areaId);
  const expected: Expected[] = [];
  const act = actor(page, expected);

  await aimAt(page, 0);
  // the mode and tool keys are the screen keymap's (F5)
  const mode = (m: string) => ({
    command: `toolmode.set(mode='${m}')`,
    takenBy: "keymap screen.keymap",
    ran    : true,
  });
  await act("key V", mode("SHAPE"), () => page.keyboard.press("v"));
  await act("key B", mode("PAINT"), () => page.keyboard.press("b"));
  await act(
    "key ]",
    {
      command : "brush.step_radius(dir=1)",
      takenBy : "keymap screen.keymap",
      ran     : true,
      notifies: ["tools.brush.radius"],
    },
    () => page.keyboard.press("]")
  );
  // Space is the canvas's own handler's, and its release is heard by a window listener
  const space = [`canvases[n].spaceDown@${canvas}`];
  await act(
    "key Space",
    { takenBy: "keymap paint_canvas.on_keydown", ran: false, notifies: space },
    () => page.keyboard.down(" ")
  );
  await act("other keyup Space", { takenBy: UNKNOWN, ran: false, notifies: space }, () =>
    page.keyboard.up(" ")
  );
  const add = "paint_layers/cmd:layer.add(type='VECTOR')";
  await act(
    `click ${add}`,
    { command: "layer.add(type='VECTOR')", takenBy: `control ${add}`, ran: true },
    () => pressAt(page, commandAt(page, "layer.add(type='VECTOR')", "button"))
  );
  // the undo of the layer just added
  await act(
    "key ctrl+Z",
    { command: "app.undo()", takenBy: "keymap screen.keymap", ran: true },
    () => page.keyboard.press("Control+z")
  );
  await act(
    "click menu/open:menu.Layer",
    { takenBy: "control menu/open:menu.Layer", ran: false },
    () => openMenu(page, "Layer")
  );
  const row = "menu.Layer/cmd:layer.duplicate()";
  await act(
    `click ${row}`,
    { command: "layer.duplicate()", takenBy: `control ${row}`, ran: true },
    () => pressAt(page, commandAt(page, "layer.duplicate()"))
  );
  // these widgets write their datapath directly, through no tool, so nothing ran
  for (const bound of [
    "paint_canvas/prop:tools.mode[SHAPE]",
    "paint_properties/prop:tools.useFill",
  ]) {
    const term = bound.slice(bound.indexOf(":") + 1).replace(/\[.*$/, "");
    await act(`edit ${bound}`, { takenBy: `control ${bound}`, ran: false, notifies: [term] }, () =>
      pressAt(page, boundAt(page, bound.slice(bound.indexOf(":") + 1)))
    );
  }
  await nextFrames(page);

  const done = await finish(page, schema, "session-a");
  report("a", done);
  expect(disagreements(done.trace, expected)).toEqual([]);
  expectResults("session-a", done);
});

test("session (b): two canvases, a view command from the menu and from each canvas", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await startRecording(page, schema, () => splitCanvas(page));
  const [first, second] = (await canvasViews(page)).map((v) => canvasInstance(v.areaId));
  const expected: Expected[] = [];
  const act = actor(page, expected);
  const zoom = (dir: number, instance: string) => ({
    command: `view.zoom(dir=${dir})`,
    instance,
    takenBy : CANVAS_KEYMAP,
    ran     : true,
    notifies: [`canvases[n].zoom@${instance}`],
  });

  await aimAt(page, 1);
  await act("key =", zoom(1, second), () => page.keyboard.press("="));
  await aimAt(page, 0);
  await act("key -", zoom(-1, first), () => page.keyboard.press("-"));
  await act(
    "click menu/open:menu.View",
    { takenBy: "control menu/open:menu.View", ran: false },
    () => openMenu(page, "View")
  );
  // the menu is no canvas, so the canvas in use is the one the last key went to
  const row = "menu.View/cmd:view.zoom(dir=1)";
  const fromMenu = await act(`click ${row}`, { ...zoom(1, first), takenBy: `control ${row}` }, () =>
    pressAt(page, commandAt(page, "view.zoom(dir=1)"))
  );
  await aimAt(page, 1);
  await act(
    "key Home",
    { command: "view.fit()", instance: second, takenBy: CANVAS_KEYMAP, ran: true },
    () => page.keyboard.press("Home")
  );
  // the canvas's wheel listener runs view.zoom as an op built in code, which is no declared
  // command, so nothing the model names ran
  await act(
    "pointer wheel paint_canvas/surface:view",
    { instance: second, takenBy: UNKNOWN, ran: false, notifies: [`canvases[n].zoom@${second}`] },
    () => page.mouse.wheel(0, -120)
  );
  await nextFrames(page);

  const done = await finish(page, schema, "session-b");
  const menu = expected.find((e) => e.index === fromMenu)!;
  console.log(
    JSON.stringify({
      menuZoom: Object.keys(menu.before.views).map(
        (id) => `${id}: ${menu.before.views[id].zoom} -> ${menu.after.views[id].zoom}`
      ),
    })
  );
  report("b", done);
  expect(disagreements(done.trace, expected)).toEqual([]);
  expectResults("session-b", done);
});

/** Sets up a vector layer with a shape copied, and a clipboard that answers `delay` ms late. */
async function shapesCopied(page: Page, delay: number) {
  await takeStep(page, "shape mode");
  await takeStep(page, "exec", "layer.add(type='VECTOR')");
  await takeStep(page, "exec", "shape.add(x1=10 y1=10 x2=60 y2=60)");
  await takeStep(page, "exec", "shape.select_all()");
  await page.evaluate(
    (delay) => (window as unknown as RecorderWindow).useMemoryClipboard(delay),
    delay
  );
  await takeStep(page, "exec", "shape.copy()");
}

/** Presses paste and, at once, another key, and answers the index of the paste. */
async function pasteThenKey(page: Page) {
  await aimAt(page, 0);
  const from = await inputCount(page);
  await page.keyboard.press("Control+v");
  await page.keyboard.press("ArrowRight");
  return recorded(page, "key ctrl+V", from);
}

/**
 * What the session knows of a paste answered late and followed at once by a key: it had not
 * settled, it waited on the paste, and with the paste not ended it had no outcome.
 */
function pasteDisagreements(trace: readonly TraceEvent[], index: number): string[] {
  const event = trace[index];
  const waits = (event.waitingOn ?? []).filter(
    (w) => (w.kind === "answer" || w.kind === "tool") && w.command === "shape.paste()"
  );
  return [
    ...(event.command === "shape.paste()" ? [] : [`input ${index}: command ${event.command}`]),
    ...(event.settled === false ? [] : [`input ${index}: recorded settled`]),
    ...(waits.length > 0 ? [] : [`input ${index}: waits on ${JSON.stringify(event.waitingOn)}`]),
    ...(event.ran === false && event.refusal === undefined
      ? []
      : [`input ${index}: recorded ran ${event.ran} ${event.refusal ?? ""} before its tool ended`]),
  ];
}

async function waitForTools(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as RecorderWindow).toolActivity.settled()), {
      timeout: 5000,
    })
    .toBe(true);
}

test("session (c): a paste answered late, with another key at once", async ({ page }) => {
  test.setTimeout(180_000);
  await startRecording(page, schema, () => shapesCopied(page, 800));
  const paste = await pasteThenKey(page);
  await waitForTools(page);
  const expected: Expected[] = [];
  await actor(page, expected)(
    "key Up",
    { command: "shape.translate(dy=-1)", takenBy: /^keymap toolmode\.shape/, ran: true },
    () => page.keyboard.press("ArrowUp")
  );
  const done = await finish(page, schema, "session-c");
  report("c", done);
  expect(pasteDisagreements(done.trace, paste)).toEqual([]);
  expect(done.trace[paste + 1].input).toBe("key Right");
  expect(disagreements(done.trace, expected)).toEqual([]);
  expectResults("session-c", done);
});

test("a stroke of 500 pointer moves, and what it costs", async ({ page }) => {
  test.setTimeout(180_000);
  await startRecording(page, schema);
  const view = await pointAtCanvas(page, 0);
  await page.mouse.down();
  await page.mouse.move(view.middle.x + 200, view.middle.y + 100, { steps: 500 });
  await page.mouse.up();
  await recorded(page, "pointer up paint_canvas/surface:view", 0);
  const done = await finish(page, schema, "stroke");
  expectResults("stroke", done);
  const moves = done.trace.filter((e) => e.input === "pointer move paint_canvas/surface:view");
  expect(moves.length).toBeGreaterThanOrEqual(500);
  // the stroke waits for input between moves, so the state after each move is a state of the app,
  // once the press's change is drawn: the first moves after the press wait for that, and only that
  const press = done.trace.findIndex((e) => e.input === "pointer down paint_canvas/surface:view");
  const stroke = done.trace
    .slice(press + 1)
    .filter((e) => e.input === "pointer move paint_canvas/surface:view");
  const drawn = stroke.findIndex((e) => e.settled !== false);
  expect(drawn).toBeGreaterThanOrEqual(0);
  expect(stroke.slice(drawn).flatMap((e, i) => (e.settled === false ? [drawn + i] : []))).toEqual(
    []
  );
  expect(new Set(stroke.slice(0, drawn).map((e) => JSON.stringify(e.waitingOn)))).toEqual(
    new Set(
      drawn === 0 ? [] : [JSON.stringify([{ kind: "timer", name: "the screen's update pass" }])]
    )
  );
  console.log(
    JSON.stringify({
      stroke: {
        inputs: done.trace.length,
        moves : moves.length,
        bytes : done.bytes,
        reads : done.stats.reads,
      },
    })
  );
});

const PLANTS = [
  "stale after",
  "after read one input late",
  "wrong instance",
  "ran always true",
  "wrong keymap",
  "settled while a tool is open",
] as const;
type Plant = (typeof PLANTS)[number];

/** Plants a fault in the running recorder, by replacing one of its parts in the page. */
function plant(page: Page, fault: Plant) {
  return page.evaluate((fault) => {
    type Area = { constructor: { define(): { areaname: string } } };
    type Event = { after: unknown; settled?: boolean; waitingOn?: unknown };
    type Rec = {
      open?: { before: unknown; takenBy: string };
      trace: Event[];
      close(by: string, read?: unknown): void;
      outcome(...args: unknown[]): unknown;
      onKeyDispatch(...args: unknown[]): void;
      inUseTracker: { noteKey(dispatch: unknown): Area | undefined };
    };
    const r = (window as unknown as RecorderWindow).uxRecorder.current() as unknown as Rec;
    const close = r.close.bind(r);
    if (fault === "stale after") {
      r.close = (by) => close(by, r.open!.before);
    } else if (fault === "after read one input late") {
      // each input is given the state after the input that follows it
      r.close = (by, read) => {
        close(by, read);
        const n = r.trace.length;
        if (n >= 2) {
          r.trace[n - 2] = { ...r.trace[n - 2], after: r.trace[n - 1].after };
        }
      };
    } else if (fault === "wrong instance") {
      const C = (window as unknown as { C: { screen: { sareas: { area?: Area }[] } } }).C;
      // the canvas whose keymap took a key is named as the other one
      const note = r.inUseTracker.noteKey.bind(r.inUseTracker);
      r.inUseTracker.noteKey = (dispatch) => {
        const area = note(dispatch);
        const name = (a: Area) => a.constructor.define().areaname;
        const other = C.screen.sareas
          .map((s) => s.area)
          .find(
            (a) => a !== undefined && area !== undefined && a !== area && name(a) === name(area)
          );
        return other ?? area;
      };
    } else if (fault === "ran always true") {
      r.outcome = () => ({ ran: true });
    } else if (fault === "wrong keymap") {
      const hear = r.onKeyDispatch.bind(r);
      r.onKeyDispatch = (...args) => {
        hear(...args);
        // the session's keys are the screen keymap's (F5), so they are given the canvas's
        if (r.open?.takenBy.startsWith("keymap ") === true) {
          r.open.takenBy =
            r.open.takenBy === "keymap screen.keymap"
              ? "keymap paint_canvas.keymap"
              : "keymap screen.keymap";
        }
      };
    } else {
      // every input is written as settled, whatever is still running
      r.close = (by, read) => {
        close(by, read);
        const n = r.trace.length;
        r.trace[n - 1] = { ...r.trace[n - 1], settled: true, waitingOn: undefined };
      };
    }
  }, fault);
}

/** Keys on one canvas: a refused undo, two steps of the brush up and one down. */
async function keySession(page: Page, fault?: Plant) {
  await startRecording(page, schema);
  if (fault !== undefined) {
    await plant(page, fault);
  }
  const expected: Expected[] = [];
  const act = actor(page, expected);
  await aimAt(page, 0);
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
  const step = (dir: number) => ({
    command: `brush.step_radius(dir=${dir})`,
    takenBy: "keymap screen.keymap",
    ran    : true,
  });
  await act("key ]", step(1), () => page.keyboard.press("]"));
  await act("key ]", step(1), () => page.keyboard.press("]"));
  await act("key [", step(-1), () => page.keyboard.press("["));
  return disagreements((await finished(page, `keys`, fault)).trace, expected);
}

/** Finishes a session, and holds the checker's results to its entry unless a fault was planted. */
async function finished(page: Page, kind: string, fault?: Plant) {
  const done = await finish(page, schema, `${kind}-${fault ?? "unplanted"}`);
  if (fault === undefined) {
    expectResults(`${kind}-unplanted`, done);
  }
  return done;
}

/** Two canvases, a key zooming the second. */
async function canvasSession(page: Page, fault?: Plant) {
  await startRecording(page, schema, () => splitCanvas(page));
  if (fault !== undefined) {
    await plant(page, fault);
  }
  const second = canvasInstance((await canvasViews(page))[1].areaId);
  const expected: Expected[] = [];
  await aimAt(page, 1);
  await actor(page, expected)(
    "key =",
    { command: "view.zoom(dir=1)", instance: second, takenBy: CANVAS_KEYMAP, ran: true },
    () => page.keyboard.press("=")
  );
  return disagreements((await finished(page, `canvas`, fault)).trace, expected);
}

async function pasteSession(page: Page, fault?: Plant) {
  await startRecording(page, schema, () => shapesCopied(page, 800));
  if (fault !== undefined) {
    await plant(page, fault);
  }
  const paste = await pasteThenKey(page);
  await waitForTools(page);
  return pasteDisagreements((await finished(page, `paste`, fault)).trace, paste);
}

const SESSION_OF: Record<Plant, typeof keySession> = {
  "stale after"                 : keySession,
  "after read one input late"   : keySession,
  "wrong instance"              : canvasSession,
  "ran always true"             : keySession,
  "wrong keymap"                : keySession,
  "settled while a tool is open": pasteSession,
};

test("the sessions the faults are planted in agree with the page when nothing is planted", async ({
  page,
}) => {
  test.setTimeout(180_000);
  expect(await keySession(page)).toEqual([]);
  expect(await canvasSession(page)).toEqual([]);
  expect(await pasteSession(page)).toEqual([]);
});

for (const fault of PLANTS) {
  test(`a fault planted in the recorder fails a comparison: ${fault}`, async ({ page }) => {
    test.setTimeout(180_000);
    const caught = await SESSION_OF[fault](page, fault);
    console.log(JSON.stringify({ fault, caught: caught.slice(0, 3) }));
    expect(caught.length).toBeGreaterThan(0);
  });
}
