import type { Page } from "@playwright/test";

import { docToPage, expect, nextFrames, paintedPixels, test } from "./app";
import { Fingers, finish, startProbe } from "./gestures";
import { canvasViews } from "./uxmodel_canvases";
import { openReader } from "./uxmodel_states";

// D2 of stage 5: two fingers on a canvas pinch its view. A second finger during a one-finger
// gesture withdraws the gesture, with nothing committed, and the two fingers pinch instead

type StackWindow = { C: { toolstack: { cur: number; length: number; modal_running: boolean } } };

function stack(page: Page) {
  return page.evaluate(() => {
    const { cur, length, modal_running } = (window as unknown as StackWindow).C.toolstack;
    return { cur, length, modal_running };
  });
}

test("two fingers spread on the canvas zoom its view, and leave the undo stack alone", async ({
  page,
}) => {
  await openReader(page);
  const fingers = await Fingers.on(page);
  const before = (await canvasViews(page))[0];
  const painted = await paintedPixels(page);
  const beforeStack = await stack(page);
  const a = await docToPage(page, 300, 300);
  const b = await docToPage(page, 400, 300);

  await fingers.press(1, a);
  await fingers.press(2, b);
  for (let i = 1; i <= 5; i++) {
    await fingers.move({ 1: { x: a.x - i * 10, y: a.y }, 2: { x: b.x + i * 10, y: b.y } });
  }
  await fingers.lift(2);
  await fingers.lift(1);
  await nextFrames(page);

  const after = (await canvasViews(page))[0];
  // the fingers' spread grew by 100 CSS pixels, and the zoom by the same ratio
  const spread = b.x - a.x;
  expect(after.zoom).toBeCloseTo((before.zoom * (spread + 100)) / spread, 2);
  // the document point under the centroid, (350, 300), stayed under it
  const under = await docToPage(page, 350, 300);
  expect(under.x).toBeCloseTo((a.x + b.x) / 2, 0);
  expect(under.y).toBeCloseTo(a.y, 0);
  expect(await paintedPixels(page)).toBe(painted);
  expect(await stack(page)).toEqual({ ...beforeStack, modal_running: false });
});

test("a second finger during a stroke withdraws it, and the two fingers pinch", async ({
  page,
}) => {
  await openReader(page);
  const fingers = await Fingers.on(page);
  const before = (await canvasViews(page))[0];
  const painted = await paintedPixels(page);
  const beforeStack = await stack(page);
  await startProbe(page);
  const a = await docToPage(page, 300, 300);
  const b = await docToPage(page, 400, 300);

  await fingers.press(1, a);
  await fingers.move({ 1: { x: a.x + 20, y: a.y } });
  await fingers.press(2, b);
  for (let i = 1; i <= 5; i++) {
    await fingers.move({ 1: { x: a.x + 20 + i * 10, y: a.y }, 2: { x: b.x + i * 10, y: b.y } });
  }
  await fingers.lift(1);
  await fingers.lift(2);
  await nextFrames(page);

  const done = await finish(page);
  const started = done.events.filter((e) => e.phase === "start").map((e) => e.toolpath);
  expect(started).toEqual(["paint.stroke", "panzoom.pinch"]);
  expect(await paintedPixels(page)).toBe(painted);
  expect(await stack(page)).toEqual({ ...beforeStack, modal_running: false });
  const after = (await canvasViews(page))[0];
  // both fingers moved 50 pixels right, so the view did too
  expect(after.panX - before.panX).toBeCloseTo(50, 0);
  expect(after.zoom).toBeCloseTo(before.zoom, 3);
});

test("F24: a touch beside a pen stroke is held, and the stroke commits", async ({ page }) => {
  await openReader(page);
  const fingers = await Fingers.on(page);
  const pen = await page.context().newCDPSession(page);
  const penAt = (
    type: "mousePressed" | "mouseMoved" | "mouseReleased",
    at: { x: number; y: number }
  ) =>
    pen.send("Input.dispatchMouseEvent", {
      type,
      x          : at.x,
      y          : at.y,
      button     : "left",
      buttons    : type === "mouseReleased" ? 0 : 1,
      clickCount : 1,
      pointerType: "pen",
    });
  const beforeStack = await stack(page);
  await startProbe(page);
  const a = await docToPage(page, 300, 300);
  const b = await docToPage(page, 500, 300);

  await penAt("mousePressed", a);
  await penAt("mouseMoved", { x: a.x + 40, y: a.y });
  await fingers.press(1, b);
  await fingers.move({ 1: { x: b.x + 30, y: b.y } });
  await fingers.lift(1);
  await penAt("mouseMoved", { x: a.x + 80, y: a.y });
  await penAt("mouseReleased", { x: a.x + 80, y: a.y });

  const done = await finish(page);
  const started = done.events.filter((e) => e.phase === "start").map((e) => e.toolpath);
  expect(started).toEqual(["paint.stroke"]);
  expect(await stack(page)).toEqual({
    cur          : beforeStack.cur + 1,
    length       : beforeStack.length + 1,
    modal_running: false,
  });
});
