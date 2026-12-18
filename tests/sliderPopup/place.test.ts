import { describe, expect, test } from "vitest";
import { placePanel } from "../../scripts/widgets/numslider/panel_place";

// Where a slider panel goes, against the visible part of a 393 × 727 phone

const view = { left: 0, top: 0, width: 393, height: 727 };
const opts = { maxWidth: 360, gap: 4, edge: 8 };
const trigger = (top: number) => ({ left: 8, top, width: 377, height: 44 });

describe("panel placement", () => {
  test("below the trigger when it fits, 4 px under it", () => {
    const p = placePanel(trigger(300), 230, view, opts);
    expect(p).toMatchObject({ where: "below", top: 348, width: 360 });
  });

  test("above the trigger when there is no room below", () => {
    const p = placePanel(trigger(560), 230, view, opts);
    expect(p).toMatchObject({ where: "above", top: 326 });
  });

  test("pinned over the bottom edge when neither side fits", () => {
    const p = placePanel(trigger(200), 500, view, opts);
    expect(p).toMatchObject({ where: "pinned", top: 219 });
  });

  test("across, centred on the trigger and kept 8 px inside", () => {
    expect(placePanel(trigger(300), 230, view, opts).left).toBeCloseTo(16.5);
    const right = placePanel({ left: 360, top: 300, width: 30, height: 44 }, 230, view, opts);
    expect(right.left).toBe(393 - 8 - 360);
  });

  test("narrow screens give the panel the width less 8 px a side", () => {
    const p = placePanel(trigger(300), 230, { ...view, width: 320 }, opts);
    expect(p.width).toBe(304);
  });

  test("the typing layout rests on a keyboard-shrunk visual viewport", () => {
    const keyboard = { left: 0, top: 0, width: 393, height: 420 };
    const p = placePanel(trigger(300), 175, keyboard, { ...opts, pinned: true });
    expect(p).toMatchObject({ where: "pinned", top: 420 - 8 - 175 });
  });
});
