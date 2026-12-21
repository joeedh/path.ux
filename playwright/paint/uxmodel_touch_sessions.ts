import { type Page } from "@playwright/test";

import { docToPage, nextFrames, screenPasses } from "./app";
import { Fingers, run, shapeSetup, touchScreen } from "./gestures";
import { type RecorderWindow } from "./uxmodel_recorder_session";

// what a finger does in each recorded session on the touch shell, played by
// uxmodel_touch_sessions.spec.ts. A session that ends a gesture normally feeds the trace rules;
// one that loses the finger asks what the gesture leaves behind

type Point = { x: number; y: number };

/** What a session reads of the app before and after it, to say what it left. */
export interface Held {
  readonly steps: number;
  readonly mode: number;
  readonly tool: number;
  readonly radius: number;
  readonly shapes: string;
  readonly selection: string;
}

export interface TouchSession {
  /** Puts the app in the session's state before the recorder starts. */
  readonly setup?: (page: Page) => Promise<void>;
  readonly drive: (page: Page) => Promise<void>;
  /** Whether the session leaves the document, the tools and the undo stack as it found them. */
  readonly leaves: "changed" | "unchanged";
}

const STEPS = 5;

/** A finger that goes down at `from`, moves to `to`, and lifts or is taken away there. */
async function stroke(page: Page, from: Point, to: Point, end: "lift" | "cancel") {
  const touch = await touchScreen(page);
  await touch.start(from);
  for (let i = 1; i <= STEPS; i++) {
    const t = i / STEPS;
    await touch.move({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
    await nextFrames(page);
  }
  await (end === "lift" ? touch.end() : touch.cancel());
  await screenPasses(page, 3);
}

/** Waits until the recorder has closed the last input, so that the rules can judge it. */
async function settled(page: Page) {
  await screenPasses(page);
  await page.waitForFunction(
    () => (window as unknown as RecorderWindow).uxRecorder.current().open === undefined
  );
}

/** A finger that stays down where it lands until the app has settled, and then lifts. */
async function hold(page: Page, at: Point) {
  const touch = await touchScreen(page);
  await touch.start(at);
  await screenPasses(page, 6);
  await touch.end();
  await settled(page);
}

/** Taps a mode in the open tool picker, which stays open for the next. */
async function pickMode(page: Page, name: string) {
  const at = await middle(page, `[data-tool-picker] >> text="${name}"`);
  await page.touchscreen.tap(at.x, at.y);
  await settled(page);
}

const doc =
  (from: readonly [number, number], to: readonly [number, number]) =>
  async (page: Page, end: "lift" | "cancel") =>
    stroke(page, await docToPage(page, ...from), await docToPage(page, ...to), end);

const drawing = async (page: Page) => {
  await run(page, "layer.add(type='VECTOR')");
  await run(page, "toolmode.set(mode='SHAPE')");
  await run(page, "toolmode.set_shape_tool(tool='RECT')");
  await nextFrames(page);
};

/** The rectangle of `shapeSetup`, selected, so that its corners can be dragged. */
const cornered = async (page: Page) => {
  await shapeSetup(page);
  await run(page, "shape.select_all()");
  await nextFrames(page);
};

/** The middle of the element that `selector` finds in the page. */
async function middle(page: Page, selector: string): Promise<Point> {
  const box = (await page.locator(selector).first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A drag from the tool tile to the Rectangle of its marking menu. */
async function mark(page: Page, end: "lift" | "cancel") {
  const from = await middle(page, "[data-tool-tile]");
  await stroke(page, from, await middle(page, '[data-marking-slot="Rectangle"]'), end);
}

const RADIUS = '[data-context-row] [datapath$=".radius"]';

/** Opens the Radius panel from the context row, and drags its ruler. */
async function ruler(page: Page, end: "lift" | "cancel") {
  const { y, width, x } = (await page.locator("slider-ruler-x").boundingBox())!;
  await stroke(page, { x: x + width - 20, y: y + 20 }, { x: x + width - 180, y: y + 20 }, end);
}

async function openRadius(page: Page) {
  const at = await middle(page, RADIUS);
  await page.touchscreen.tap(at.x, at.y);
  await screenPasses(page, 3);
}

/** Each gesture finished, and the same one with the finger taken away. */
function both(
  name: string,
  drive: (page: Page, end: "lift" | "cancel") => Promise<void>,
  setup?: TouchSession["setup"]
): Record<string, TouchSession> {
  return {
    [name]                 : { setup, drive: (page) => drive(page, "lift"), leaves: "changed" },
    [`${name}, taken away`]: {
      setup,
      drive : (page) => drive(page, "cancel"),
      leaves: "unchanged",
    },
  };
}

export const TOUCH_SESSIONS: Readonly<Record<string, TouchSession>> = {
  ...both("a stroke", doc([200, 200], [500, 300])),
  ...both("a new shape drawn", doc([200, 200], [500, 400]), drawing),
  ...both("a shape moved", doc([150, 150], [350, 300]), shapeSetup),
  ...both("a shape's corner dragged", doc([200, 200], [350, 300]), cornered),
  ...both("a box around a shape", doc([40, 40], [400, 400]), shapeSetup),
  ...both("the marking menu's Rectangle", mark),
  ...both("the Radius ruler dragged", ruler, openRadius),
  "a pinch": {
    leaves: "unchanged",
    drive: async (page) => {
      const fingers = await Fingers.on(page);
      const [a, b] = [await docToPage(page, 300, 300), await docToPage(page, 600, 300)];
      await fingers.press(1, a);
      await fingers.press(2, b);
      for (let i = 1; i <= STEPS; i++) {
        await fingers.move({ 1: { x: a.x - i * 8, y: a.y }, 2: { x: b.x + i * 8, y: b.y } });
      }
      await fingers.lift(2);
      await fingers.lift(1);
      await screenPasses(page, 3);
    },
  },
  "a pinch, taken away": {
    leaves: "unchanged",
    drive: async (page) => {
      const fingers = await Fingers.on(page);
      const [a, b] = [await docToPage(page, 300, 300), await docToPage(page, 600, 300)];
      await fingers.press(1, a);
      await fingers.press(2, b);
      await fingers.move({ 1: { x: a.x - 20, y: a.y }, 2: { x: b.x + 20, y: b.y } });
      await fingers.cancel();
      await screenPasses(page, 3);
    },
  },
  // no event of the language is a second finger, so the spec asks for the result itself (N1)
  "a second finger during a stroke": {
    leaves: "unchanged",
    drive: async (page) => {
      const fingers = await Fingers.on(page);
      const [a, b] = [await docToPage(page, 300, 300), await docToPage(page, 600, 300)];
      await fingers.press(1, a);
      await fingers.move({ 1: { x: a.x + 20, y: a.y } });
      await fingers.press(2, b);
      await fingers.move({ 1: { x: a.x + 40, y: a.y }, 2: { x: b.x + 20, y: b.y } });
      await fingers.lift(1);
      await fingers.lift(2);
      await screenPasses(page, 3);
    },
  },
  "a value typed for the radius": {
    leaves: "changed",
    setup : openRadius,
    drive: async (page) => {
      const at = await middle(page, "slider-panel-x input");
      await page.touchscreen.tap(at.x, at.y);
      await page.keyboard.press("Control+A");
      await page.keyboard.type("40");
      await page.keyboard.press("Enter");
      await screenPasses(page, 3);
    },
  },
  "each mode left and entered again": {
    leaves: "changed",
    drive: async (page) => {
      const at = await middle(page, "[data-tool-tile]");
      await page.touchscreen.tap(at.x, at.y);
      await settled(page);
      for (const mode of ["Shape", "Paint", "Shape"]) {
        await pickMode(page, mode);
      }
    },
  },
  "a tap on Undo with nothing to undo": {
    leaves: "unchanged",
    drive: async (page) => {
      const at = await middle(page, '[data-tile="Undo"]');
      await page.touchscreen.tap(at.x, at.y);
      await settled(page);
    },
  },
  "a finger held on the canvas": {
    leaves: "changed",
    drive : async (page) => hold(page, await docToPage(page, 300, 300)),
  },
  "a refused finger held on the canvas": {
    leaves: "unchanged",
    setup : (page) => run(page, "layer.add(type='VECTOR')"),
    drive : async (page) => hold(page, await docToPage(page, 300, 300)),
  },
  "a tap on empty canvas after a refusal": {
    leaves: "unchanged",
    setup : (page) => run(page, "layer.add(type='VECTOR')"),
    drive: async (page) => {
      // paint mode cannot paint on a vector layer, so the press is refused and says why
      const at = await docToPage(page, 300, 300);
      await page.touchscreen.tap(at.x, at.y);
      await screenPasses(page, 3);
      await page.touchscreen.tap(at.x, at.y);
      await screenPasses(page, 3);
    },
  },
};

/** What the app holds that a gesture may change. */
export function held(page: Page): Promise<Held> {
  return page.evaluate(() => {
    type C = {
      toolstack: { cur: number };
      tools: { mode: number; shapeTool: number; brush: { radius: number } };
      doc: { selection: Iterable<number>; layers: { shapes?: { x1: number; y1: number }[] }[] };
    };
    const { toolstack, tools, doc } = (window as unknown as { C: C }).C;
    return {
      steps    : toolstack.cur,
      mode     : tools.mode,
      tool     : tools.shapeTool,
      radius   : tools.brush.radius,
      shapes   : JSON.stringify(doc.layers.map((l) => (l.shapes ?? []).map((s) => [s.x1, s.y1]))),
      selection: JSON.stringify([...doc.selection]),
    };
  });
}
