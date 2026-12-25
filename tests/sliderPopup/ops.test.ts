import { describe, expect, test } from "vitest";
import { PackFlags, UIBase } from "../../scripts/core/ui_base";
import type { NumSlider, NumSliderSimpleBase } from "../../scripts/widgets/ui_numsliders";
import {
  SliderRulerHandler,
  SliderRulerOp,
  SliderTrackHandler,
  SliderTrackOp,
} from "../../scripts/widgets/ui_numsliders";
import {
  SliderTarget,
  trackFractionOf,
  type SliderDragHost,
} from "../../scripts/widgets/numslider/touch_mode";
import { container, env, pointer, settle, setupSliderTests } from "./harness";

// The panel's two drags, their handlers driven by hand on a stub panel

setupSliderTests();

function host(target: SliderTarget, fine = false) {
  const shown: number[] = [];
  const ended: boolean[] = [];
  const h: SliderDragHost & { shown: number[]; ended: boolean[]; fine: boolean } = {
    target,
    fine,
    shown,
    ended,
    dragShow     : (v) => shown.push(v),
    // a 200 px track starting at x 0
    trackFraction: (x) => Math.min(Math.max(x / 200, 0), 1),
    trackLength  : () => 200,
    dragEnded    : (c) => ended.push(c),
  };
  return h;
}

function roller(packflag = PackFlags.NO_NUMSLIDER_TEXTBOX) {
  const con = container();
  const slider = con.slider("x" as never, { packflag }) as NumSlider<never>;
  return new SliderTarget({ slider: slider as never, style: "roller" });
}

function simple() {
  const con = container();
  const slider = con.slider("y" as never, {
    packflag: PackFlags.SIMPLE_NUMSLIDERS | PackFlags.NO_NUMSLIDER_TEXTBOX,
  }) as NumSliderSimpleBase<never>;
  return new SliderTarget({ slider: slider as never, style: "simple" });
}

/** Moves a mouse ruler drag far enough that its two-sample average settles at `x`. */
function moveTo(drag: { on_pointermove(e: PointerEvent): void }, x: number) {
  drag.on_pointermove(pointer("pointermove", x));
  drag.on_pointermove(pointer("pointermove", x));
}

describe("the ruler's drag", () => {
  test("a linear drag moves the value by dx × step × 0.1", async () => {
    const target = roller();
    target.slider.setAttribute("linear", "");
    const h = host(target);
    const drag = new SliderRulerHandler(h, pointer("pointerdown", 0));
    moveTo(drag, 100);
    await settle();
    // step 1, 100 px: 10 units from 5
    expect(env.model.x).toBeCloseTo(15);
    drag.end();
    expect(h.ended).toEqual([false]);
  });

  test("expRate bends the travel, as the roller's drag does", async () => {
    const target = roller();
    const h = host(target);
    const drag = new SliderRulerHandler(h, pointer("pointerdown", 0));
    moveTo(drag, 100);
    await settle();
    const exp = target.slider.numeric.expRate;
    expect(env.model.x).toBeCloseTo(5 + Math.pow(10, exp), 3);
  });

  test("Fine moves at a tenth of the rate", async () => {
    const target = roller();
    target.slider.setAttribute("linear", "");
    const drag = new SliderRulerHandler(host(target, true), pointer("pointerdown", 0));
    moveTo(drag, 100);
    await settle();
    expect(env.model.x).toBeCloseTo(6);
  });

  test("the ruler stops at a hard limit and answers a turn back at once", async () => {
    const target = roller();
    target.slider.setAttribute("linear", "");
    const drag = new SliderRulerHandler(host(target), pointer("pointerdown", 0));
    moveTo(drag, -500);
    await settle();
    expect(env.model.x).toBe(0);
    moveTo(drag, -490);
    await settle();
    expect(env.model.x).toBeCloseTo(1);
  });

  test("a cancel puts the press value back", async () => {
    const target = roller();
    const h = host(target);
    const drag = new SliderRulerHandler(h, pointer("pointerdown", 0));
    moveTo(drag, 80);
    await settle();
    drag.on_cancel();
    await settle();
    expect(env.model.x).toBe(5);
    expect(h.ended).toEqual([true]);
  });

  test("with realtime off the drag writes once, at the release", async () => {
    const target = roller();
    target.slider.setAttribute("linear", "");
    target.slider.realtime = false;
    const drag = new SliderRulerHandler(host(target), pointer("pointerdown", 0));
    moveTo(drag, 100);
    await settle();
    expect(env.model.x).toBe(5);
    drag.end();
    await settle();
    expect(env.model.x).toBeCloseTo(15);
  });
});

describe("the track's drag", () => {
  test("the press moves the thumb to the finger", async () => {
    const target = simple();
    new SliderTrackHandler(host(target), pointer("pointerdown", 50));
    await settle();
    expect(env.model.y).toBeCloseTo(0.25);
  });

  test("Fine moves from where the thumb was, at a tenth of the rate", async () => {
    const target = simple();
    const drag = new SliderTrackHandler(host(target, true), pointer("pointerdown", 0));
    drag.on_pointermove(pointer("pointermove", 200));
    await settle();
    expect(env.model.y).toBeCloseTo(0.6);
  });

  test("sliderDisplayExp bends the track", () => {
    const target = simple();
    target.slider.numeric.sliderDisplayExp = 2;
    expect(trackFractionOf(target, 0.25).fraction).toBeCloseTo(0.0625);
  });

  test("a cancel puts the press value back, and nothing lands on the undo stack", async () => {
    const target = simple();
    const drag = new SliderTrackHandler(host(target), pointer("pointerdown", 150));
    await settle();
    drag.on_cancel();
    await settle();
    expect(env.model.y).toBe(0.5);
    expect(env.model.toolstack.some((t) => t instanceof SliderTrackOp)).toBe(false);
  });
});

test("the ops are registered under their toolpaths", () => {
  expect(SliderRulerOp.tooldef().toolpath).toBe("numslider.ruler");
  expect(SliderTrackOp.tooldef().toolpath).toBe("numslider.track");
  expect(UIBase).toBeDefined();
});
