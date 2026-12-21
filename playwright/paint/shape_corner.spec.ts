import { type Page } from "@playwright/test";

import { docToPage, expect, nextFrames, screenPasses, test } from "./app";
import { Fingers, finish, run, shapeSetup, startProbe } from "./gestures";
import { openReader } from "./uxmodel_states";

// One corner of the active shape dragged on the canvas, on the desktop with a mouse and on the
// phone with a finger: the project says which. Run `pnpm run build` first

type Point = { x: number; y: number };
type CornerWindow = {
  C: {
    doc: {
      selection: number[];
      allShapes: { x1: number; y1: number; x2: number; y2: number }[];
      active: { locked: boolean; visible: boolean };
    };
    toolstack: { length: number; cur: number };
    screen: {
      sareas: {
        area?: {
          pick?(x: number, y: number): { kind: string };
          shapePreview?: unknown;
          view: { canvas: HTMLCanvasElement };
        };
      }[];
    };
  };
};

const corners = (page: Page, n = 0) =>
  page.evaluate((n) => {
    const { x1, y1, x2, y2 } = (window as unknown as CornerWindow).C.doc.allShapes[n];
    return [x1, y1, x2, y2].map((value) => Math.round(value));
  }, n);

const steps = (page: Page) =>
  page.evaluate(() => (window as unknown as CornerWindow).C.toolstack.length);

const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as CornerWindow).C.doc.selection.length);

/** What the canvas picks at a page position, and the cursor it shows. */
const canvasAt = (page: Page, at: Point) =>
  page.evaluate(({ x, y }) => {
    const area = (window as unknown as CornerWindow).C.screen.sareas
      .map((sarea) => sarea.area)
      .find((each) => each?.pick !== undefined)!;
    const rect = area.view.canvas.getBoundingClientRect();
    return {
      kind   : area.pick!(x - rect.left, y - rect.top).kind,
      cursor : area.view.canvas.style.cursor,
      preview: area.shapePreview !== undefined,
    };
  }, at);

/** One pointer, a mouse on the desktop and a finger on the phone. */
interface Hand {
  press(at: Point): Promise<void>;
  move(at: Point): Promise<void>;
  release(): Promise<void>;
}

async function handOf(page: Page, touch: boolean): Promise<Hand & { fingers?: Fingers }> {
  if (!touch) {
    return {
      press: async (at) => {
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
      },
      move   : (at) => page.mouse.move(at.x, at.y, { steps: 4 }),
      release: () => page.mouse.up(),
    };
  }
  const fingers = await Fingers.on(page);
  return {
    fingers,
    press  : (at) => fingers.press(1, at),
    move   : (at) => fingers.move({ 1: at }),
    release: () => fingers.lift(1),
  };
}

/** A rectangle from (100, 100) to (200, 200), or to the corner given, selected and active. */
async function open(page: Page, touch: boolean) {
  await openReader(page);
  await shapeSetup(page);
  await run(page, "shape.select_all()");
  await screenPasses(page);
  const hand = await handOf(page, touch);
  const base = await steps(page);
  return { hand, base };
}

async function setCorners(page: Page, to: [number, number, number, number]) {
  await page.evaluate(([x1, y1, x2, y2]) => {
    const shape = (window as unknown as CornerWindow).C.doc.allShapes[0];
    Object.assign(shape, { x1, y1, x2, y2 });
    (shape as unknown as { changed(): void }).changed();
  }, to);
  await nextFrames(page);
}

test("a drag of a corner resizes the shape past its other corner, as one step", async ({
  page,
  hasTouch,
}) => {
  const { hand, base } = await open(page, hasTouch);
  await startProbe(page);
  await hand.press(await docToPage(page, 200, 200));
  await hand.move(await docToPage(page, 150, 150));
  await hand.move(await docToPage(page, 0, 10));
  expect((await canvasAt(page, { x: 0, y: 0 })).preview).toBe(true);
  expect(await corners(page)).toEqual([100, 100, 200, 200]);
  await hand.release();
  const done = await finish(page);
  expect(done.records.flatMap((record) => record.problems)).toEqual([]);

  // the corner that was dragged is still x2, y2
  expect(await corners(page)).toEqual([100, 100, 0, 10]);
  expect(await steps(page)).toBe(base + 1);
  expect(await selected(page)).toBe(1);
  await run(page, "app.undo()");
  expect(await corners(page)).toEqual([100, 100, 200, 200]);
  await run(page, "app.redo()");
  expect(await corners(page)).toEqual([100, 100, 0, 10]);

  // the same corner is taken again where it now is
  await hand.press(await docToPage(page, 0, 10));
  await hand.move(await docToPage(page, 300, 260));
  await hand.release();
  await expect.poll(() => corners(page)).toEqual([100, 100, 300, 260]);
});

test("Escape and a lost finger put the shape back", async ({ page, hasTouch }) => {
  const { hand, base } = await open(page, hasTouch);
  const from = await docToPage(page, 100, 100);
  await hand.press(from);
  await hand.move({ x: from.x - 30, y: from.y - 30 });
  await page.keyboard.press("Escape");
  await hand.release();
  expect((await canvasAt(page, from)).preview).toBe(false);
  expect(await corners(page)).toEqual([100, 100, 200, 200]);

  const fingers = hand.fingers ?? (await Fingers.on(page));
  await fingers.press(1, from);
  await fingers.move({ 1: { x: from.x - 30, y: from.y - 30 } });
  expect((await canvasAt(page, from)).preview).toBe(true);
  await fingers.cancel();
  await nextFrames(page);
  expect((await canvasAt(page, from)).preview).toBe(false);
  expect(await corners(page)).toEqual([100, 100, 200, 200]);
  expect(await steps(page)).toBe(base);
});

test("a second finger puts the shape back, and the two fingers pinch the view", async ({
  page,
}) => {
  const { base } = await open(page, true);
  const fingers = await Fingers.on(page);
  await startProbe(page);
  const from = await docToPage(page, 200, 200);
  const other = await docToPage(page, 500, 400);
  await fingers.press(1, from);
  await fingers.move({ 1: { x: from.x + 20, y: from.y } });
  await fingers.press(2, other);
  await fingers.move({ 1: { x: from.x + 40, y: from.y }, 2: { x: other.x + 20, y: other.y } });
  await fingers.lift(2);
  await fingers.lift(1);
  const done = await finish(page);
  const started = done.events.filter((e) => e.phase === "start").map((e) => e.toolpath);
  expect(started).toEqual(["shape.corner_drag", "panzoom.pinch"]);
  expect(await corners(page)).toEqual([100, 100, 200, 200]);
  expect(await steps(page)).toBe(base);
});

test("a small shape moves from its middle, and resizes from outside it", async ({
  page,
  hasTouch,
}) => {
  const { hand } = await open(page, hasTouch);
  await setCorners(page, [100, 100, 104, 104]);
  const middle = await docToPage(page, 102, 102);
  expect((await canvasAt(page, middle)).kind).toBe("shape");
  await hand.press(middle);
  await hand.move(await docToPage(page, 202, 152));
  await hand.release();
  await expect.poll(() => corners(page)).toEqual([200, 150, 204, 154]);

  // the middle's target is a circle the corner's reaches past, on the far side of the corner
  await setCorners(page, [100, 100, 140, 140]);
  const corner = await docToPage(page, 140, 140);
  const press = { x: corner.x + (hasTouch ? 12 : 3), y: corner.y + (hasTouch ? 12 : 3) };
  expect((await canvasAt(page, press)).kind).toBe("corner");
  const zoom = ((await docToPage(page, 100, 0)).x - (await docToPage(page, 0, 0)).x) / 100;
  await hand.press(press);
  await hand.move({ x: press.x + 60 * zoom, y: press.y + 20 * zoom });
  await hand.release();
  await expect.poll(() => corners(page)).toEqual([100, 100, 200, 160]);
});

test("a corner on a locked or hidden layer cannot be dragged", async ({ page, hasTouch }) => {
  const { hand, base } = await open(page, hasTouch);
  const at = await docToPage(page, 200, 200);
  expect((await canvasAt(page, at)).kind).toBe("corner");
  for (const change of [{ locked: true }, { locked: false, visible: false }]) {
    await page.evaluate((change) => {
      Object.assign((window as unknown as CornerWindow).C.doc.active, change);
    }, change);
    expect((await canvasAt(page, at)).kind).toBe("canvas");
    await hand.press(at);
    await hand.move({ x: at.x + 40, y: at.y });
    await hand.release();
    await nextFrames(page);
  }
  expect(await corners(page)).toEqual([100, 100, 200, 200]);
  expect(await steps(page)).toBe(base);
});

test("a click on a corner picks what lies under it", async ({ page, hasTouch }) => {
  const { hand } = await open(page, hasTouch);
  await run(page, "shape.add(x1=202 y1=202 x2=300 y2=300)");
  await run(page, "shape.select_none()");
  await hand.press(await docToPage(page, 150, 150));
  await hand.release();
  await expect.poll(() => selected(page)).toBe(1);
  const at = await docToPage(page, 206, 206);
  expect((await canvasAt(page, at)).kind).toBe("corner");
  await hand.press(at);
  await hand.release();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { doc } = (window as unknown as CornerWindow).C;
        return doc.allShapes.findIndex(
          (shape) => (shape as unknown as { id: number }).id === doc.selection[0]
        );
      })
    )
    .toBe(1);
});

test("the mouse's cursor over a corner points along the shape's diagonal", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "a finger has no cursor");
  await open(page, false);
  const cursorAt = async (x: number, y: number) => {
    const at = await docToPage(page, x, y);
    await page.mouse.move(at.x, at.y);
    return (await canvasAt(page, at)).cursor;
  };
  expect(await cursorAt(200, 200)).toBe("nwse-resize");
  expect(await cursorAt(150, 150)).toBe("move");
  await setCorners(page, [200, 100, 100, 200]);
  expect(await cursorAt(100, 200)).toBe("nesw-resize");
});
