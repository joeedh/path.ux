import { describe, expect, test } from "vitest";
import type { ContextLike } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { PaintAppState } from "../../paint/core/appstate";
import { cornerAt } from "../../paint/editors/canvas/corner_pick";
import { makeShape, ShapeCorners, ShapeTypes } from "../../paint/model/shape";
import { ToolModes } from "../../paint/model/toolsettings";
import { CornerDragHandler, CornerDragOp, type PressedCorner } from "../../paint/ops/shape_corner";
import { TranslateShapesOp } from "../../paint/ops/shape_ops";
import { shapeCorners, type ShapePreview } from "../../paint/render/shape_render";

// one corner of a shape: which press takes it, the gesture that drags it, and the undo step it
// leaves

_setModalAreaClass({ lock() {}, unlock() {} });

const { FIRST, SECOND } = ShapeCorners;

/** Two shapes on a vector layer, both selected, the first one active. */
function setup(type: number = ShapeTypes.RECT) {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const doc = state.doc;
  state.tools.mode = ToolModes.SHAPE;
  const layer = doc.makeVectorLayer();
  doc.layers.push(layer);
  doc.setActiveLayer(layer.id);
  const a = makeShape(type, doc.newId(), 100, 100, 200, 160);
  const b = makeShape(type, doc.newId(), 300, 100, 350, 150);
  layer.insertShape(a);
  layer.insertShape(b);
  doc.setSelection([a.id, b.id], a.id);
  return { ctx, doc, layer, a, b, toolstack: state.toolstack };
}

type Setup = ReturnType<typeof setup>;
type Point = [number, number];

const corners = (s: Setup) => [s.a.x1, s.a.y1, s.a.x2, s.a.y2];
const START = [100, 100, 200, 160];

function host() {
  return {
    eventToDoc  : (e: PointerEvent): Point => [e.clientX, e.clientY],
    shapePreview: undefined as ShapePreview | undefined,
  };
}

function pointer(type: string, [clientX, clientY]: Point, shiftKey = false) {
  return new PointerEvent(type, { pointerId: 1, clientX, clientY, shiftKey });
}

async function press(s: Setup, h: ReturnType<typeof host>, target: PressedCorner, at: Point) {
  const drag = new CornerDragHandler(h, pointer("pointerdown", at), ...at, target);
  await s.toolstack.execTool(s.ctx, CornerDragOp.of(s.a.id), undefined, { handler: drag });
  return drag;
}

async function release(s: Setup, drag: CornerDragHandler, at: Point, shift = false) {
  drag.on_pointerup(pointer("pointerup", at, shift));
  await drag.followUp;
  await s.toolstack.idle();
}

describe("the corner a press takes", () => {
  const reach = { corner: 22, middle: 22 };
  const rect = (x2: number, y2: number) => makeShape(ShapeTypes.RECT, 1, 0, 0, x2, y2);

  test("is the nearer one, inside the shape and outside it, within the corner's reach", () => {
    const shape = rect(200, 100);
    expect(cornerAt(shape, 10, 10, true, reach)).toBe(FIRST);
    expect(cornerAt(shape, -15, -15, true, reach)).toBe(FIRST);
    expect(cornerAt(shape, 205, 110, false, reach)).toBe(SECOND);
    expect(cornerAt(shape, 100, 50, true, reach)).toBeUndefined();
    expect(cornerAt(shape, 40, 0, true, reach)).toBeUndefined();
    // the other two corners of the box have no square, and no target
    expect(cornerAt(shape, 200, 0, true, reach)).toBeUndefined();
  });

  test("is the same corner when it has passed the other", () => {
    const shape = rect(-200, -100);
    expect(cornerAt(shape, -195, -95, true, reach)).toBe(SECOND);
    expect(cornerAt(shape, 5, 5, false, reach)).toBe(FIRST);
  });

  test.each([1, 6, 20, 40, 60])(
    "leaves the middle of a shape %d across to a move of the whole shape",
    (size) => {
      const shape = rect(size, 0);
      for (let t = -reach.middle; t <= reach.middle; t += 2) {
        expect(cornerAt(shape, size / 2 + t, 0, true, reach)).toBeUndefined();
        expect(cornerAt(shape, size / 2, t, true, reach)).toBeUndefined();
      }
    }
  );

  test("leaves no thin strip of a small shape's edge that would move it", () => {
    // 36 by 26, the size a 100 by 70 shape has on a phone that shows the whole picture
    const shape = rect(36, 26);
    const zones: string[] = [];
    for (let x = -40; x <= 76; x += 0.25) {
      const onShape = shape.hitTest(x, 13, reach.middle);
      const corner = cornerAt(shape, x, 13, onShape, reach);
      const zone = corner !== undefined ? `corner ${corner}` : onShape ? "body" : "none";
      if (zones[zones.length - 1] !== zone) {
        zones.push(zone);
      }
    }
    expect(zones).toEqual(["none", `corner ${FIRST}`, "body", `corner ${SECOND}`, "none"]);
  });

  test("can still be taken on a small shape, from outside its middle", () => {
    const shape = rect(30, 0);
    expect(cornerAt(shape, 15 + 24, 0, true, reach)).toBe(SECOND);
    expect(cornerAt(shape, 15 - 24, 0, true, reach)).toBe(FIRST);
  });

  test("is taken over a hole in the middle of a small shape, where no press would move it", () => {
    expect(cornerAt(rect(40, 40), 15, 15, false, reach)).toBe(FIRST);
  });
});

describe("shape.translate of one corner", () => {
  test.each([
    [FIRST, [110, 95, 200, 160]],
    [SECOND, [100, 100, 210, 155]],
  ])("moves corner %d alone, undoes exactly and redoes", async (corner, after) => {
    const s = setup();
    await s.toolstack.execTool(s.ctx, TranslateShapesOp.of([s.a.id], 10, -5, corner));
    expect(corners(s)).toEqual(after);
    // the shape selected with it stays selected, and stays where it was
    expect(s.doc.selection).toEqual([s.a.id, s.b.id]);
    expect(s.doc.activeShape).toBe(s.a.id);
    expect(s.b.x1).toBe(300);

    await s.toolstack.undo();
    expect(corners(s)).toEqual(START);
    await s.toolstack.redo();
    expect(corners(s)).toEqual(after);
  });

  test("marks the layer changed, so that it is drawn again", async () => {
    const s = setup();
    const before = s.layer.revision;
    await s.toolstack.execTool(s.ctx, TranslateShapesOp.of([s.a.id], 10, 0, SECOND));
    expect(s.layer.revision).toBeGreaterThan(before);
  });
});

describe("shape.corner_drag", () => {
  test.each(Object.entries(ShapeTypes))(
    "drags a corner of a %s past the other, by as much as the pointer moves, as one step",
    async (_name, type) => {
      const s = setup(type);
      const h = host();
      // pressed 5 px off the corner, which then keeps that distance from the pointer
      const drag = await press(s, h, { corner: SECOND, under: s.a.id }, [205, 165]);
      drag.on_pointermove(pointer("pointermove", [105, 105]));
      expect(shapeCorners(s.a, h.shapePreview)).toEqual([100, 100, 100, 100]);
      drag.on_pointermove(pointer("pointermove", [55, 45]));
      expect(shapeCorners(s.a, h.shapePreview)).toEqual([100, 100, 50, 40]);
      // only the preview moved
      expect(corners(s)).toEqual(START);
      expect(s.toolstack.length).toBe(0);

      await release(s, drag, [55, 45]);
      expect(corners(s)).toEqual([100, 100, 50, 40]);
      expect(h.shapePreview).toBeUndefined();
      expect(s.toolstack.length).toBe(1);

      await s.toolstack.undo();
      expect(corners(s)).toEqual(START);
    }
  );

  test("a click picks the shape under the corner, with Shift toggling, and leaves no step", async () => {
    const s = setup();
    const target = { corner: SECOND, under: s.b.id };
    let drag = await press(s, host(), target, [200, 160]);
    await release(s, drag, [201, 161], true);
    expect(s.doc.selection).toEqual([s.a.id]);

    s.doc.setSelection([s.a.id], s.a.id);
    drag = await press(s, host(), target, [200, 160]);
    await release(s, drag, [201, 161]);
    expect(s.doc.selection).toEqual([s.b.id]);
    expect(corners(s)).toEqual(START);
    expect(s.toolstack.length).toBe(0);
  });

  test("a click over empty canvas selects nothing, and with Shift changes nothing", async () => {
    const s = setup();
    const target = { corner: SECOND, under: -1 };
    let drag = await press(s, host(), target, [205, 165]);
    await release(s, drag, [205, 165], true);
    expect(drag.followUp).toBeUndefined();
    expect(s.doc.selection).toEqual([s.a.id, s.b.id]);

    drag = await press(s, host(), target, [205, 165]);
    await release(s, drag, [205, 165]);
    expect(s.doc.selection).toEqual([]);
  });

  test.each(["Escape", "cancel"])("%s puts the shape back, with no step left", async (how) => {
    const s = setup();
    const h = host();
    const drag = await press(s, h, { corner: FIRST, under: s.a.id }, [100, 100]);
    drag.on_pointermove(pointer("pointermove", [20, 30]));
    expect(shapeCorners(s.a, h.shapePreview)).toEqual([20, 30, 200, 160]);

    if (how === "Escape") {
      drag.on_keydown(new KeyboardEvent("keydown", { key: "Escape" }));
    } else {
      drag.on_pointercancel(pointer("pointercancel", [20, 30]));
    }
    await s.toolstack.idle();
    expect(h.shapePreview).toBeUndefined();
    expect(corners(s)).toEqual(START);
    expect(drag.followUp).toBeUndefined();
    expect(drag.host).toBeUndefined();
    expect(s.toolstack.length).toBe(0);
  });

  test("is refused on a locked layer, on a hidden one and for a shape that is gone", () => {
    const s = setup();
    const drag = new CornerDragHandler();
    drag.op = CornerDragOp.of(s.a.id);
    s.layer.locked = true;
    expect(() => drag.start(s.ctx)).toThrow(/locked/);
    s.layer.locked = false;
    s.layer.visible = false;
    expect(() => drag.start(s.ctx)).toThrow(/hidden/);
    s.layer.visible = true;
    expect(() => drag.start(s.ctx)).toThrow(/press on a canvas/);
    drag.op = CornerDragOp.of(999);
    expect(() => drag.start(s.ctx)).toThrow(/no longer exists/);
  });
});
