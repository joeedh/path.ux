import { describe, expect, test } from "vitest";
import { ToolOp, ToolRefusedError, type ContextLike } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { PaintAppState, UNDO_MEMORY_LIMIT } from "../../paint/core/appstate";
import { RasterLayer } from "../../paint/model/layer";
import { StrokeOp } from "../../paint/ops/stroke";
import { drawDab } from "../../paint/brush/draw";
import { sampleFalloff } from "../../paint/brush/falloff";
import { StepRadiusOp, steppedRadius } from "../../paint/ops/brush_ops";
import { BrushTypes } from "../../paint/model/brush";
import { paintOps } from "../../paint/ops/index";

// paint.stroke through the toolstack: run from points, undo, redo, cancel and refusals

// the screen module normally sets this; a modal push locks the active area through it
_setModalAreaClass({ lock() {}, unlock() {} });

function setup() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const layer = state.doc.active as RasterLayer;
  return { state, ctx, layer, toolstack: state.toolstack };
}

/** Whether two pixel arrays hold the same bytes. toEqual walks a 3 MB array far too slowly. */
function samePixels(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** A stroke from the active brush that runs at once from `points`. */
function strokeFrom(ctx: ContextLike, points: number[]) {
  const op = StrokeOp.fromBrush(ctx, points[0], points[1]);
  op.inputs.points.setValue(points);
  op.is_modal = false;
  return op;
}

describe("paint.stroke", () => {
  test("every app op is registered", () => {
    for (const cls of paintOps) {
      expect(ToolOp.isRegistered(cls as unknown as Parameters<typeof ToolOp.isRegistered>[0])).toBe(
        true
      );
    }
  });

  test("the app turns the undo memory limit on", () => {
    const { toolstack } = setup();
    expect(toolstack.enforceMemLimit).toBe(true);
    expect(toolstack.memLimit).toBe(UNDO_MEMORY_LIMIT);
  });

  test("runs from points, undoes and redoes, and the pixels match each time", async () => {
    const { ctx, layer, toolstack } = setup();
    const before = layer.pixels.slice();

    await toolstack.execTool(ctx, strokeFrom(ctx, [100, 100, 300, 120, 500, 400]));
    const after = layer.pixels.slice();
    expect(samePixels(after, before)).toBe(false);
    expect(toolstack.calcMemSize()).toBeGreaterThan(0);

    await toolstack.undo();
    expect(samePixels(layer.pixels, before)).toBe(true);

    await toolstack.redo();
    expect(samePixels(layer.pixels, after)).toBe(true);

    await toolstack.undo();
    expect(samePixels(layer.pixels, before)).toBe(true);
  });

  test("the inputs keep the points when the op is copied", () => {
    const { ctx } = setup();
    const op = strokeFrom(ctx, [1, 2, 3, 4]);
    const copy = op.inputs.points.copy();

    expect(Array.from(copy.getValue() as number[])).toEqual([1, 2, 3, 4]);
  });

  test("a click without movement leaves one dab", async () => {
    const { ctx, layer, toolstack } = setup();
    const op = StrokeOp.fromBrush(ctx, 50, 60);

    await toolstack.execTool(ctx, op);
    op.modalEnd(false);
    await toolstack.idle();

    // one dab drawn by hand with the same settings gives the same bytes; two would not
    const expected = new Uint8ClampedArray(layer.pixels.length);
    const inputs = op.inputs;
    drawDab({ pixels: expected, width: 1024, height: layer.pixels.length / 4 / 1024 }, 50, 60, {
      radius  : inputs.radius.getValue(),
      strength: inputs.strength.getValue(),
      color   : inputs.color.getValue(),
      falloff : sampleFalloff(inputs.falloff.getValue()),
    });
    expect(samePixels(layer.pixels, expected)).toBe(true);
  });

  test("a stroke ignores another pointer, and ends on its own pointer's release", async () => {
    const { ctx, layer, toolstack } = setup();
    const op = StrokeOp.fromBrush(ctx, 40, 40);
    op.host = { eventToDoc: (e: PointerEvent) => [e.clientX, e.clientY] };

    await toolstack.execTool(ctx, op);
    op._pointerId = 1;
    const afterPress = layer.pixels.slice();

    const other = { pointerId: 2, clientX: 600, clientY: 600 };
    op.on_pointermove(new PointerEvent("pointermove", other));
    op.on_pointerup(new PointerEvent("pointerup", other));
    expect(op.modalRunning).toBe(true);
    expect(samePixels(layer.pixels, afterPress)).toBe(true);

    op.on_pointerup(new PointerEvent("pointerup", { pointerId: 1 }));
    await toolstack.idle();
    expect(op.modalRunning).toBe(false);
    expect(op.host).toBeUndefined();
    expect(toolstack.length).toBe(1);
  });

  test("a pointer cancel restores the pixels and clears the host", async () => {
    const { ctx, layer, toolstack } = setup();
    const before = layer.pixels.slice();
    const op = StrokeOp.fromBrush(ctx, 40, 40);
    op.host = { eventToDoc: (e: PointerEvent) => [e.clientX, e.clientY] };

    await toolstack.execTool(ctx, op);
    op._pointerId = 1;
    op.on_pointermove(new PointerEvent("pointermove", { pointerId: 1, clientX: 200, clientY: 40 }));
    expect(samePixels(layer.pixels, before)).toBe(false);

    op.on_pointercancel(new PointerEvent("pointercancel", { pointerId: 1 }));
    await toolstack.idle();

    expect(samePixels(layer.pixels, before)).toBe(true);
    expect(op.host).toBeUndefined();
    expect(toolstack.cur).toBe(-1);
  });

  test("a cancelled modal stroke leaves the pixels and the redo entries as they were", async () => {
    const { ctx, layer, toolstack } = setup();

    const first = strokeFrom(ctx, [10, 10, 200, 10]);
    await toolstack.execTool(ctx, first);
    await toolstack.undo();
    const before = layer.pixels.slice();

    const op = StrokeOp.fromBrush(ctx, 300, 300);
    await toolstack.execTool(ctx, op);
    expect(samePixels(layer.pixels, before)).toBe(false);

    op.on_keydown(new KeyboardEvent("keydown", { key: "Escape" }));
    await toolstack.idle();

    expect(samePixels(layer.pixels, before)).toBe(true);
    expect(toolstack.cur).toBe(-1);
    expect(toolstack[0]).toBe(first);
  });

  test("Space and Enter do not end a stroke", async () => {
    const { ctx, toolstack } = setup();
    const op = StrokeOp.fromBrush(ctx, 30, 30);

    await toolstack.execTool(ctx, op);
    op.on_keydown(new KeyboardEvent("keydown", { key: " " }));
    op.on_keydown(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(op.modalRunning).toBe(true);

    op.modalEnd(false);
  });

  test("is refused on a hidden or locked layer, each with its own reason", () => {
    const { ctx, layer } = setup();

    layer.visible = false;
    const hidden = StrokeOp.canRun(ctx);
    layer.visible = true;
    layer.locked = true;
    const locked = StrokeOp.canRun(ctx);

    expect(hidden).toMatchObject({ reason: expect.stringContaining("hidden") });
    expect(locked).toMatchObject({ reason: expect.stringContaining("locked") });
  });

  test("exec checks again when canRun was bypassed", () => {
    const { ctx, layer } = setup();
    layer.locked = true;

    expect(() => strokeFrom(ctx, [1, 1]).exec(ctx)).toThrow(/locked/);
  });

  test("a stroke started past its check is refused, so the reporter hears of it", () => {
    const { ctx, layer } = setup();
    layer.locked = true;

    expect(() => strokeFrom(ctx, [1, 1]).modalStart(ctx)).toThrow(ToolRefusedError);
  });
});

describe("a blur stroke", () => {
  /** A drawn line to blur across, with the blur brush made active afterwards. */
  async function drawnLine() {
    const setupResult = setup();
    const { ctx, state, toolstack } = setupResult;
    await toolstack.execTool(ctx, strokeFrom(ctx, [100, 200, 500, 200]));

    const blur = state.tools.brushes.find((b) => b.type === BrushTypes.BLUR)!;
    blur.radius = 20;
    blur.strength = 1;
    state.tools.activeBrush = blur.id;
    return setupResult;
  }

  test("takes the blur brush's type, blurs the line, and undoes and redoes", async () => {
    const { ctx, layer, toolstack } = await drawnLine();
    const drawn = layer.pixels.slice();

    const op = strokeFrom(ctx, [300, 150, 300, 250]);
    expect(op.inputs.brushType.getValue()).toBe(BrushTypes.BLUR);
    await toolstack.execTool(ctx, op);
    const blurred = layer.pixels.slice();
    expect(samePixels(blurred, drawn)).toBe(false);

    await toolstack.undo();
    expect(samePixels(layer.pixels, drawn)).toBe(true);

    await toolstack.redo();
    expect(samePixels(layer.pixels, blurred)).toBe(true);
  });

  test("a cancelled modal blur stroke restores the pixels", async () => {
    const { ctx, layer, toolstack } = await drawnLine();
    const drawn = layer.pixels.slice();

    const op = StrokeOp.fromBrush(ctx, 300, 150);
    op.host = { eventToDoc: (e: PointerEvent) => [e.clientX, e.clientY] };
    await toolstack.execTool(ctx, op);
    op._pointerId = 1;
    op.on_pointermove(
      new PointerEvent("pointermove", { pointerId: 1, clientX: 300, clientY: 250 })
    );
    expect(samePixels(layer.pixels, drawn)).toBe(false);

    op.on_keydown(new KeyboardEvent("keydown", { key: "Escape" }));
    await toolstack.idle();

    expect(samePixels(layer.pixels, drawn)).toBe(true);
    expect(toolstack.cur).toBe(0);
  });
});

describe("brush.step_radius", () => {
  test("steps by about 15 percent, at least a pixel, within 1 to 256", () => {
    expect(steppedRadius(12, 1)).toBe(14);
    expect(steppedRadius(12, -1)).toBe(10);
    expect(steppedRadius(2, 1)).toBe(3);
    expect(steppedRadius(2, -1)).toBe(1);
    expect(steppedRadius(250, 1)).toBe(256);
  });

  test("changes the active brush and stays off the undo stack", async () => {
    const { state, ctx, toolstack } = setup();
    const op = new StepRadiusOp();
    op.inputs.dir.setValue(1);

    await toolstack.execTool(ctx, op);

    expect(state.tools.brush.radius).toBe(14);
    expect(toolstack.length).toBe(0);
  });

  test("is refused at either end of the range", () => {
    const { state, ctx } = setup();
    const op = new StepRadiusOp();

    state.tools.brush.radius = 256;
    op.inputs.dir.setValue(1);
    expect(StepRadiusOp.canRun(ctx, op)).toMatchObject({
      reason: expect.stringContaining("largest"),
    });

    state.tools.brush.radius = 1;
    op.inputs.dir.setValue(-1);
    expect(StepRadiusOp.canRun(ctx, op)).toMatchObject({
      reason: expect.stringContaining("smallest"),
    });
  });
});
