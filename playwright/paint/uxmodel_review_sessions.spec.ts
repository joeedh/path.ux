import fs from "fs";
import { expect, test, type Page } from "@playwright/test";

import { docToPage, nextFrames } from "./app";
import { run } from "./gestures";
import { commandAt } from "./uxmodel_canvases";
import { boundAt, brushFieldAt, otherBrushRowAt } from "./uxmodel_dom";
import { check } from "../../scripts/uxmodel/check";
import { QuietPressTrace } from "../../scripts/uxmodel/library";
import { paintDesktopRules } from "../../paint/uxmodel/rules";
import {
  finishSession,
  findingLines,
  readApp,
  snapshotFindings,
  startSession,
  step,
  subjects,
  type AppRead,
} from "./uxmodel_review_session";

// The sessions that follow the UX review's steps (documentation/plans/2026-12-04-paint-app-ux-
// review.md), each named by its finding. A test whose finding a rule reports pins the result as a
// known fault of the app, which the step that fixes it flips. Run `pnpm run build` first

let app: AppRead;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  app = await readApp(page);
  await page.close();
});

type Point = { x: number; y: number };

/** The review's document: a raster Background, and a vector layer with three shapes. */
async function reviewDocument(page: Page) {
  await run(page, "layer.add(type='VECTOR')");
  await run(page, "toolmode.set(mode='SHAPE')");
  await run(page, "shape.add(type=0 x1=100 y1=100 x2=200 y2=200)");
  await run(page, "shape.add(type=1 x1=250 y1=100 x2=350 y2=200)");
  await run(page, "shape.add(type=2 x1=100 y1=250 x2=300 y2=300)");
  await run(page, "shape.select_none()");
  await run(page, "toolmode.set_shape_tool(tool='SELECT')");
  await nextFrames(page);
}

const onCanvas = (page: Page, x: number, y: number) => docToPage(page, x, y);

/** A press and a release at a point of the canvas, each let settle. */
async function clickCanvas(page: Page, at: Point) {
  await step(page, () => page.mouse.move(at.x, at.y));
  await step(page, () => page.mouse.down());
  await step(page, () => page.mouse.up());
}

/** A press, two moves and a release on the canvas, each let settle. */
async function strokeCanvas(page: Page, at: Point, escape = false) {
  await step(page, () => page.mouse.move(at.x, at.y));
  await step(page, () => page.mouse.down());
  await step(page, () => page.mouse.move(at.x + 30, at.y));
  await step(page, () => page.mouse.move(at.x + 60, at.y + 10));
  if (escape) {
    await step(page, () => page.keyboard.press("Escape"));
  }
  await step(page, () => page.mouse.up());
}

/** A click on a control, the pointer brought to it first; a hover over a control is no input. */
async function clickAt(page: Page, at: Point | Promise<Point>) {
  const { x, y } = await at;
  await page.mouse.move(x, y);
  await step(page, () => page.mouse.click(x, y));
}

const key = (page: Page, chord: string) => step(page, () => page.keyboard.press(chord));

async function layerIds(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    (window as unknown as { C: { doc: { layers: { id: number }[] } } }).C.doc.layers.map(
      (l) => l.id
    )
  );
}

const stackTop = (page: Page) =>
  page.evaluate(() => (window as unknown as { C: { toolstack: { cur: number } } }).C.toolstack.cur);

async function rowAt(page: Page, id: number, part?: string): Promise<Point> {
  const row = page.locator(`paint-layer-list-x [data-layer-id="${id}"]`);
  const box = await (part === undefined ? row : row.locator(part)).first().boundingBox();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

async function openMenu(page: Page, title: string) {
  const box = await page.locator(`dropbox-x[name="${title}"]`).boundingBox();
  await clickAt(page, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 });
}

/** Writes a session's results beside its trace when REVIEW_LOG names a file, to read them. */
function log(name: string, findings: Parameters<typeof findingLines>[0]) {
  const file = process.env.REVIEW_LOG;
  if (file !== undefined) {
    fs.appendFileSync(file, [`== ${name}`, ...findingLines(findings), ""].join("\n"));
  }
}

const KEYS = ["b", "]", "v", "r", "s", "Control+a", "Alt+a", "=", "-", "Home", "1", "Control+d"];

test("U1: the undo button is drawn disabled while undo refuses (F1)", async ({ page }) => {
  await startSession(page, app);
  const snapshot = await snapshotFindings(page, app);
  log("U1 snapshot", snapshot);
  const rule = "house.controls-follow-commands";
  expect(subjects(snapshot, rule)).not.toContain("paint_canvas/cmd:app.undo()");
  expect(subjects(snapshot, rule, "observed")).toContain("paint_canvas/cmd:app.undo()");
  await clickAt(page, commandAt(page, "app.undo()", "button"));
  const done = await finishSession(page, app, "U1");
  log("U1", done.findings);
  // a click on the disabled button runs nothing and leaves no refusal
  expect(done.trace.at(-1)).toMatchObject({ ran: false, notified: [] });
  expect(done.trace.at(-1)?.command).toBeUndefined();
});

test("U2: the layer buttons are drawn disabled while their commands refuse (F1)", async ({
  page,
}) => {
  await startSession(page, app);
  await openMenu(page, "Layer");
  const snapshot = await snapshotFindings(page, app);
  log("U2 snapshot", snapshot);
  const rule = "house.controls-follow-commands";
  const buttons = [
    "paint_layers/cmd:layer.delete()",
    "paint_layers/cmd:layer.move(dir=-1)",
    "paint_layers/cmd:layer.move(dir=1)",
  ];
  expect(subjects(snapshot, rule).filter((id) => buttons.includes(id))).toEqual([]);
  expect(subjects(snapshot, rule, "observed")).toEqual(expect.arrayContaining(buttons));
  await key(page, "Escape");
  await clickAt(page, commandAt(page, "layer.delete()", "button"));
  await clickAt(page, commandAt(page, "layer.move(dir=1)", "button"));
  const done = await finishSession(page, app, "U2");
  log("U2", done.findings);
  for (const event of done.trace.slice(-2)) {
    expect(event).toMatchObject({ ran: false, notified: [] });
    expect(event.command).toBeUndefined();
  }
});

for (const [finding, over, place] of [
  ["U9", "Properties", (page: Page) => boundAt(page, "tools.strokeWidth", "numslider-x")],
  [
    "U9",
    "the menu bar",
    async (page: Page) => {
      const box = await page.locator('dropbox-x[name="View"]').boundingBox();
      return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
    },
  ],
] as const) {
  test(`${finding}: the tool keys work over ${over} (F5)`, async ({ page }) => {
    await startSession(page, app, async () => {
      await reviewDocument(page);
      await run(page, "shape.select_all()");
    });
    const at = await place(page);
    await page.mouse.move(at.x, at.y);
    for (const chord of KEYS) {
      await key(page, chord);
    }
    const done = await finishSession(page, app, `${finding} over ${over}`);
    log(`${finding} over ${over}`, done.findings);
    // the mode and tool keys ran there, and the canvas's own keys and the shape edits did not
    expect(done.trace.filter((e) => e.command !== undefined).map((e) => e.input)).toEqual(
      ["B", "]", "V", "R", "S"].map((chord) => `key ${chord}`)
    );
    const rule = {
      Properties    : "paint.tool-keys-over-properties",
      "the menu bar": "paint.tool-keys-over-menu-bar",
    }[over];
    expect(subjects(done.findings, rule), rule).toEqual([]);
    expect(subjects(done.findings, rule, "proved").length, rule).toBeGreaterThan(0);
  });
}

test("U11: over Layers every canvas key runs its command (F6)", async ({ page }) => {
  await startSession(page, app, async () => {
    await reviewDocument(page);
    await run(page, "shape.select_all()");
  });
  const at = await rowAt(page, (await layerIds(page))[0]);
  await page.mouse.move(at.x, at.y);
  for (const chord of KEYS) {
    await key(page, chord);
  }
  const done = await finishSession(page, app, "U11 over Layers");
  log("U11 over Layers", done.findings);
  // B leaves shape mode for paint mode, where ] steps the radius, and V goes back
  expect(done.trace.filter((e) => e.command !== undefined).map((e) => e.input)).toEqual(
    ["B", "]", "V", "R", "S", "ctrl+A", "alt+A", "=", "-", "Home", "Key1", "ctrl+D"].map(
      (chord) => `key ${chord}`
    )
  );
  expect(subjects(done.findings, "paint.canvas-keys-over-layers")).toEqual([]);
  expect(subjects(done.findings, "paint.canvas-keys-over-layers", "proved").length).toBeGreaterThan(
    0
  );
});

test("U10: over Properties, the menu bar and Layers, bound keys are held from the browser (F7)", async ({
  page,
}) => {
  // paint mode, where no keymap of those places binds the keys
  await startSession(page, app, async () => {
    await reviewDocument(page);
    await run(page, "toolmode.set(mode='PAINT')");
  });
  for (const place of [
    brushFieldAt(page, "radius", "numslider-x"),
    page.locator('dropbox-x[name="View"]').boundingBox(),
    rowAt(page, (await layerIds(page))[0]).then((at) => ({ x: at.x - 1, y: at.y - 1 })),
  ]) {
    const box = await place;
    await page.mouse.move(box!.x + 1, box!.y + 1);
    for (const chord of ["Control+a", "Control+d"]) {
      await key(page, chord);
    }
  }
  const done = await finishSession(page, app, "U10");
  log("U10", done.findings);
  // the screen keymap's inert entries take them
  expect(done.trace.filter((e) => e.command !== undefined)).toEqual([]);
  expect(subjects(done.findings, "paint.bound-keys-held")).toEqual([]);
  // each key, once over each place
  expect(subjects(done.findings, "paint.bound-keys-held", "observed")).toEqual([
    ...Array(3).fill("key ctrl+a"),
    ...Array(3).fill("key ctrl+d"),
  ]);
});

test("U12: a command that runs clears the refusal in the status line (F3)", async ({ page }) => {
  await startSession(page, app);
  const canvas = await onCanvas(page, 300, 300);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  // (c) Ctrl+Z with nothing to undo, then a stroke
  await key(page, "Control+z");
  await strokeCanvas(page, canvas);
  // (b) the brush on a vector layer, then a raster layer made active in Layers
  await clickAt(page, commandAt(page, "layer.add(type='VECTOR')", "button"));
  await clickCanvas(page, await onCanvas(page, 400, 400));
  await clickAt(page, rowAt(page, (await layerIds(page))[0]));
  const done = await finishSession(page, app, "U12");
  log("U12", done.findings);
  expect(subjects(done.findings, "paint.refusal-clears")).toEqual([]);
  expect(subjects(done.findings, "paint.refusal-clears", "observed").length).toBeGreaterThan(0);
});

test("D2: a stroke's press breaks quiet-press, and a waiver cannot name it", async ({ page }) => {
  await startSession(page, app);
  await strokeCanvas(page, await onCanvas(page, 300, 300));
  await strokeCanvas(page, await onCanvas(page, 300, 500), true);
  const done = await finishSession(page, app, "D2");
  log("D2", done.findings);
  const press = (n: number) => `input ${n} (pointer down paint_canvas/surface:view)`;
  const read = done;
  const set = paintDesktopRules(read.model, app.text);
  const library = { ...set, rules: [...set.rules, QuietPressTrace] };
  const quiet = (evidence: object) =>
    check(read.model, library, evidence).filter((f) => f.rule === "trace.quiet-press");
  // the library's rule reports both presses of the stroke
  expect(subjects(quiet({ trace: done.trace }), "trace.quiet-press")).toEqual([press(1), press(6)]);
  // a waiver names one input of one trace, so it excuses that press alone, and is stale elsewhere
  read.model.waive({
    rule   : "trace.quiet-press",
    subject: press(1),
    why    : "A stroke marks the canvas on the press by design.",
  });
  expect(subjects(quiet({ trace: done.trace }), "trace.quiet-press")).toEqual([press(6)]);
  expect(subjects(quiet({}), "trace.quiet-press")).toEqual([press(1)]);
  // the narrower rules of the rule set hold at both presses, and Escape put everything back
  for (const rule of ["paint.quiet-press.away", "trace.restoring-rows"]) {
    expect(subjects(done.findings, rule, "observed"), rule).toEqual(["trace"]);
  }
});

test("U13: shape mode on a raster layer shows nothing until a press is refused", async ({
  page,
}) => {
  await startSession(page, app);
  const canvas = await onCanvas(page, 300, 300);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  await key(page, "v");
  await key(page, "r");
  await step(page, () => page.mouse.down());
  await step(page, () => page.mouse.up());
  const done = await finishSession(page, app, "U13");
  log("U13", done.findings);
});

test("U14: every reason the status line shows ends with a period (F4)", async ({ page }) => {
  await startSession(page, app);
  const canvas = await onCanvas(page, 300, 300);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  await key(page, "Control+z");
  await key(page, "v");
  await key(page, "Control+x");
  const done = await finishSession(page, app, "U14");
  log("U14", done.findings);
  expect(subjects(done.findings, "paint.refusal-text")).toEqual([]);
  expect(subjects(done.findings, "paint.refusal-text", "observed")).toContain('"Nothing to undo."');
});

test("U21: in paint mode Edit > Delete is refused, with the selection the canvas does not show (F15)", async ({
  page,
}) => {
  await startSession(page, app, () => reviewDocument(page));
  await clickCanvas(page, await onCanvas(page, 150, 150));
  await key(page, "b");
  await openMenu(page, "Edit");
  const snapshot = await snapshotFindings(page, app);
  log("U21 snapshot", snapshot);
  // the disabled row's hover text is the one place the reason shows: paint mode binds no shape key
  const title = await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from<Element>(root.querySelectorAll("li")).concat(
        Array.from(root.querySelectorAll("*")).flatMap((el) =>
          el.shadowRoot ? all(el.shadowRoot) : []
        )
      );
    const rows = all(document).filter(
      (li) => li.checkVisibility() && li.textContent?.startsWith("Delete")
    );
    return rows.map((li) => li.getAttribute("title"));
  });
  expect(title).toEqual([expect.stringContaining("Shapes can be edited only in shape mode.")]);
  await clickAt(page, commandAt(page, "shape.delete()", "row"));
  await key(page, "Escape");
  const done = await finishSession(page, app, "U21");
  log("U21", done.findings);
  expect(done.trace.some((event) => event.command === "shape.delete()" && event.ran)).toBe(false);
  expect(subjects(done.findings, "paint.paint-mode-hides-shape-edits")).toEqual([]);
  expect(subjects(done.findings, "paint.paint-mode-hides-shape-edits", "proved")).toEqual([
    "shape.copy()",
    "shape.cut()",
    "shape.delete()",
    "shape.duplicate()",
    "shape.order(dir=-1)",
    "shape.order(dir=1)",
    "shape.select_all()",
  ]);
});

test("U24: clicks that only select leave no undo step (F16)", async ({ page }) => {
  await startSession(page, app, () => reviewDocument(page));
  const before = await stackTop(page);
  await clickCanvas(page, await onCanvas(page, 150, 150));
  await clickCanvas(page, await onCanvas(page, 300, 150));
  await clickCanvas(page, await onCanvas(page, 300, 150));
  await key(page, "Control+a");
  await key(page, "Alt+a");
  const [background, shapes] = await layerIds(page);
  await clickAt(page, rowAt(page, background));
  await clickAt(page, rowAt(page, shapes));
  await clickAt(page, rowAt(page, background, '[data-toggle="visible"]'));
  const done = await finishSession(page, app, "U24");
  log("U24", done.findings);
  expect(subjects(done.findings, "paint.selection-steps")).toEqual([]);
  // only the visibility toggle, an edit, left a step
  expect((await stackTop(page)) - before).toBe(1);
});

test("U24: locking and hiding the active layer are edits and not selection steps", async ({
  page,
}) => {
  await startSession(page, app, () => reviewDocument(page));
  const [, shapes] = await layerIds(page);
  const before = await stackTop(page);
  for (const toggle of ["locked", "visible"]) {
    await clickAt(page, rowAt(page, shapes, `[data-toggle="${toggle}"]`));
  }
  const done = await finishSession(page, app, "U24-lock");
  log("U24 lock", done.findings);
  // each toggle left an undo step and changed only the active layer's own state
  expect((await stackTop(page)) - before).toBe(2);
  expect(subjects(done.findings, "paint.selection-steps")).toEqual([]);
  expect(subjects(done.findings, "paint.selection-steps", "observed")).toEqual([
    "input 0 (click paint_layers/item:Layer/2)",
    "input 1 (click paint_layers/item:Layer/2)",
  ]);
});

test("U25: a typed number is one undo step (F18)", async ({ page }) => {
  await startSession(page, app, async () => {
    await reviewDocument(page);
    await run(page, "shape.select_all()");
  });
  const field = await page.evaluate(
    () => (window as unknown as { C: { doc: { activeShape: number } } }).C.doc.activeShape
  );
  await clickAt(page, boundAt(page, `doc.shapes[${field}].x1`, "textbox-x"));
  const before = await stackTop(page);
  for (const chord of ["Control+a", "5", "0", "Enter"]) {
    await key(page, chord);
  }
  // the typed number is one step, which one Ctrl+Z takes back
  expect((await stackTop(page)) - before).toBe(1);
  await key(page, "Control+z");
  await key(page, "Control+z");
  const done = await finishSession(page, app, "U25");
  log("U25", done.findings);
  expect(subjects(done.findings, "paint.typed-value-steps")).toEqual([]);
});

test("U26: each nudge of a held arrow key is a step", async ({ page }) => {
  await startSession(page, app, async () => {
    await reviewDocument(page);
    await run(page, "shape.select_all()");
  });
  const canvas = await onCanvas(page, 500, 500);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  // a key held down repeats with no release between
  for (let i = 0; i < 4; i++) {
    await step(page, () => page.keyboard.down("ArrowRight"));
  }
  await page.keyboard.up("ArrowRight");
  const done = await finishSession(page, app, "U26");
  log("U26", done.findings);
});

/** Turns "Undo brush changes" on, as a click on its check box does, before a session records. */
async function brushUndoOn(page: Page) {
  // the switch builds the brush's fields again: mark the radius field's widgets, then wait until
  // none of them is left
  const radiusFields = (mark: boolean) =>
    page.evaluate((mark) => {
      type Field = Element & { __beforeSwitch?: boolean };
      const all = (root: ParentNode): Field[] =>
        Array.from(root.querySelectorAll("*")).flatMap((el) => [
          el,
          ...(el.shadowRoot ? all(el.shadowRoot) : []),
        ]);
      const fields = all(document).filter((el) =>
        /^tools\.brushes\[\d+\]\.radius$/.test(el.getAttribute("datapath") ?? "")
      );
      if (mark) {
        fields.forEach((el) => (el.__beforeSwitch = true));
      }
      return fields.length > 0 && fields.every((el) => !el.__beforeSwitch);
    }, mark);
  await radiusFields(true);
  await page.evaluate(() => {
    (window as unknown as { C: { settings: { brushUndo: boolean } } }).C.settings.brushUndo = true;
  });
  await expect.poll(() => radiusFields(false)).toBe(true);
}

for (const on of [false, true]) {
  test(`U27: the radius and the falloff undo alike, with Undo brush changes ${on ? "on" : "off"} (F19)`, async ({
    page,
  }) => {
    await startSession(page, app, on ? () => brushUndoOn(page) : undefined);
    for (const field of ["radius", "falloff"]) {
      const at = await brushFieldAt(page, field, field === "radius" ? "numslider-x" : undefined);
      // the middle of the falloff's widget is the curve's bottom edge, with its buttons below
      at.y -= field === "falloff" ? 40 : 0;
      await page.mouse.move(at.x, at.y);
      // a press on a control is recorded with its release, and settles only then
      await step(page, async () => {
        await page.mouse.down();
        for (let i = 1; i <= 4; i++) {
          await page.mouse.move(at.x + i * 12, at.y + i * 3);
          await nextFrames(page);
        }
        await page.mouse.up();
      });
      await key(page, "Control+z");
    }
    const name = `U27-${on ? "on" : "off"}`;
    const done = await finishSession(page, app, name, /^(edit .*falloff|other tool curve1d)/);
    log(name, done.findings);
    expect(subjects(done.findings, "paint.brush-settings-undo-alike")).toEqual([]);
    expect(subjects(done.findings, "paint.brush-settings-undo-alike", "observed").length).toBe(2);
  });
}

test("J87: with the switch on, the curve's Interpolating check is a falloff change with one step", async ({
  page,
}) => {
  await startSession(page, app, () => brushUndoOn(page));
  const at = await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const curve = all(document).find((el) => el.tagName === "CURVE-WIDGET-X")!;
    // the curve editor's first check is Interpolating
    const target = all(curve.shadowRoot!).find((el) => el.tagName === "CHECK-X")!;
    target.scrollIntoView({ block: "center" });
    const r = target.getBoundingClientRect();
    return { x: r.left + 8, y: r.top + r.height / 2 };
  });
  await clickAt(page, at);
  const done = await finishSession(page, app, "J87");
  log("J87", done.findings);
  // the check writes a path below the curve, and the model charges it to the falloff control
  expect(subjects(done.findings, "paint.brush-settings-undo-alike")).toEqual([]);
  expect(
    done.findings
      .filter((f) => f.rule === "paint.brush-settings-undo-alike" && f.status === "observed")
      .map((f) => [f.subject.replace(/^input \d+ /, ""), f.message])
  ).toEqual([
    [
      "(edit paint_properties/prop:tools.brushes[n].falloff)",
      "falloffText changed with Undo brush changes on, and 1 undo step was left",
    ],
  ]);
});

test("U28: a deleted brush is got back by Ctrl+Z (F20)", async ({ page }) => {
  await startSession(page, app);
  await clickAt(page, otherBrushRowAt(page));
  const brushes = () =>
    page.evaluate(() => {
      const tools = (
        window as unknown as { C: { tools: { activeBrush: number; brushes: { id: number }[] } } }
      ).C.tools;
      return [tools.activeBrush, ...tools.brushes.map((b) => b.id)];
    });
  const before = await brushes();
  await clickAt(page, commandAt(page, "brush.delete()", "button"));
  expect(await brushes()).not.toEqual(before);
  await key(page, "Control+z");
  const done = await finishSession(page, app, "U28");
  log("U28", done.findings);
  expect(await brushes()).toEqual(before);
  expect(subjects(done.findings, "paint.removals-undoable")).toEqual([]);
});

test("U32: the Blur brush shows no Color control", async ({ page }) => {
  await startSession(page, app);
  await clickAt(page, otherBrushRowAt(page));
  const snapshot = await snapshotFindings(page, app);
  log("U32 snapshot", snapshot);
  expect(subjects(snapshot, "paint.blur-hides-color", "observed")).toEqual([
    "paint_properties/prop:tools.brushes[n].color",
  ]);
  expect(subjects(snapshot, "paint.blur-hides-color")).toEqual([]);
  await finishSession(page, app, "U32");
});

test("one drag of a falloff curve point leaves one undo step (J99)", async ({ page }) => {
  // the curve widget's press adds the point and the drag moves it; the release commits both as
  // one step, which one Ctrl+Z takes back; with the switch off it is no step
  await startSession(page, app, () => brushUndoOn(page));
  const before = await stackTop(page);
  const falloff = () =>
    page.evaluate(() => {
      const C = (window as unknown as { C: { tools: { brush: { falloffText: string } } } }).C;
      return C.tools.brush.falloffText;
    });
  const start = await falloff();
  const at = await brushFieldAt(page, "falloff");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 10, at.y + 10, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => stackTop(page)).toBe(before + 1);
  const path = await page.evaluate(() => {
    type Op = { constructor: { tooldef(): { toolpath: string } } };
    const stack = (window as unknown as { C: { toolstack: Op[] & { cur: number } } }).C.toolstack;
    return stack[stack.cur].constructor.tooldef().toolpath;
  });
  expect(path).toBe("curve1d.bspline_commit");
  expect(await falloff()).not.toBe(start);
  await page.keyboard.press("Control+z");
  await expect.poll(falloff).toBe(start);
});

test("U38: New asks before throwing away a stroke (F23)", async ({ page }) => {
  await startSession(page, app);
  await strokeCanvas(page, await onCanvas(page, 300, 300));
  await openMenu(page, "File");
  await clickAt(page, commandAt(page, "paint.new()", "row"));
  const done = await finishSession(page, app, "U38");
  log("U38", done.findings);
  expect(subjects(done.findings, "paint.new-keeps-unsaved-work")).toEqual([]);
  expect(subjects(done.findings, "paint.new-keeps-unsaved-work", "observed")).toEqual(["trace"]);
});

test("U46: New in the brush list copies the active brush (F21)", async ({ page }) => {
  await startSession(page, app);
  await clickAt(page, otherBrushRowAt(page));
  await clickAt(page, commandAt(page, "brush.add()", "button"));
  const done = await finishSession(page, app, "U46");
  log("U46", done.findings);
  expect(subjects(done.findings, "paint.new-brush-copies-the-active")).toEqual([]);
  expect(subjects(done.findings, "paint.new-brush-copies-the-active", "observed").length).toBe(1);
});

test("section 4: the brush and the shape tool carry over a mode switch", async ({ page }) => {
  await startSession(page, app, () => run(page, "layer.add(type='VECTOR')"));
  await clickAt(page, otherBrushRowAt(page));
  const canvas = await onCanvas(page, 300, 300);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  for (const chord of ["v", "e", "b", "v", "b"]) {
    await key(page, chord);
  }
  const done = await finishSession(page, app, "slots");
  log("slots", done.findings);
});

const BRUSH_KEPT = "paint.brush-kept-by-paint-mode";
const statusesOf = (findings: readonly { rule: string; status: string }[], rule: string) =>
  findings.filter((finding) => finding.rule === rule).map((finding) => finding.status);

// review 59: an undo in shape mode writes the brush, and the language cannot say what it wrote
test("review 59: New brush, V, Ctrl+Z, B is not a brush lost by the mode switch", async ({
  page,
}) => {
  await startSession(page, app);
  await clickAt(page, commandAt(page, "brush.add()", "button"));
  for (const chord of ["v", "Control+z", "b"]) {
    await key(page, chord);
  }
  const done = await finishSession(page, app, "review59-undo-in-shape-mode");
  log("review59-undo-in-shape-mode", done.findings);
  expect(subjects(done.findings, BRUSH_KEPT)).toEqual([]);
  console.log("OBSERVE", statusesOf(done.findings, BRUSH_KEPT));
});

test("review 59: a shape deleted in shape mode, then undone, loses no slot", async ({ page }) => {
  await startSession(page, app, async () => {
    await reviewDocument(page);
    await run(page, "shape.select_all()");
  });
  const canvas = await onCanvas(page, 300, 300);
  await step(page, () => page.mouse.move(canvas.x, canvas.y));
  for (const chord of ["b", "v", "Delete", "Control+z", "b", "v"]) {
    await key(page, chord);
  }
  const done = await finishSession(page, app, "review59-delete-in-shape-mode");
  log("review59-delete-in-shape-mode", done.findings);
  expect(done.trace.some((event) => event.command === "shape.delete()" && event.ran)).toBe(true);
  expect(subjects(done.findings, BRUSH_KEPT)).toEqual([]);
  expect(subjects(done.findings, "paint.tool-kept-by-shape-mode")).toEqual([]);
  console.log(
    "OBSERVE",
    statusesOf(done.findings, BRUSH_KEPT),
    statusesOf(done.findings, "paint.tool-kept-by-shape-mode")
  );
});
