import { afterEach, describe, expect, test, vi } from "vitest";
import type { ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { PaintDocument } from "../../paint/model/document";
import { ToolModes, ToolSettings } from "../../paint/model/toolsettings";
import { RasterLayer } from "../../paint/model/layer";
import { makeShape, ShapeTypes } from "../../paint/model/shape";
import { StepRadiusOp } from "../../paint/ops/brush_ops";
import { ClearLayerOp } from "../../paint/ops/layer_ops";
import { SelectAllShapesOp } from "../../paint/ops/shape_ops";

// Faults of the paint app as they behave today, each pinned so that the step that fixes one
// flips its test; the UX model's side tables name the same faults (paint/uxmodel)

const NO_SCREEN = { doScreen: false };

/** A fresh app state that has loaded the file `edit` makes of a new one. */
function loaded(edit: (state: PaintAppState) => void) {
  const source = new PaintAppState();
  edit(source);
  const data = source.saveFileSync(undefined, NO_SCREEN);
  const state = new PaintAppState();
  state.loadFileSync(data, NO_SCREEN);
  return { state, ctx: state.ctx as unknown as ContextLike, api: state.api };
}

describe("files the app repairs on load (F2)", () => {
  afterEach(() => vi.restoreAllMocks());

  test("the user is told what a load added, once, since the next save writes it", () => {
    const notice = vi.spyOn(PaintAppState.prototype, "showNotice");
    loaded((s) => {
      s.doc = new PaintDocument(16, 8);
      const tools = ToolSettings.create();
      tools.brushes = [];
      s.tools = tools;
    });
    expect(notice.mock.calls).toEqual([
      [
        "The file had no layers and no brushes, so an empty layer and the default brushes were added.",
      ],
    ]);

    notice.mockClear();
    loaded(() => {});
    expect(notice).not.toHaveBeenCalled();
  });

  test("a file with no layers loads with one empty raster layer, active", () => {
    const { state, ctx, api } = loaded((s) => {
      s.doc = new PaintDocument(16, 8);
    });
    expect(state.doc.layers.length).toBe(1);
    expect(state.doc.layers[0].name).toBe("Background");
    expect(api.getValue(ctx, "doc.activeLayer")).toBe(state.doc.layers[0].id);
    expect(api.getValue(ctx, "activeLayer.isVector")).toBe(false);
  });

  test("a file with no brushes loads with the default brushes, and step_radius answers", () => {
    const { state, ctx } = loaded((s) => {
      const tools = ToolSettings.create();
      tools.brushes = [];
      tools.activeBrush = -1;
      s.tools = tools;
    });
    expect(state.tools.brushes.map((b) => b.name)).toEqual(["Draw", "Blur"]);
    expect(state.tools.getBrush(state.tools.activeBrush)).toBe(state.tools.brushes[0]);
    expect(new Set(state.tools.brushes.map((b) => b.id)).size).toBe(2);
    expect(StepRadiusOp.canRun(ctx)).toBe(true);
  });

  test("step_radius refuses rather than throws with no brush at all", () => {
    const state = new PaintAppState();
    state.tools.brushes = [];
    expect(StepRadiusOp.canRun(state.ctx as unknown as ContextLike)).toEqual({
      reason: "There is no brush.",
    });
  });
});

describe("commands that would change nothing leave no undo step", () => {
  test("layer.clear refuses an empty vector layer (F17)", () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    const layer = state.doc.makeVectorLayer();
    state.doc.layers.push(layer);
    state.doc.setActiveLayer(layer.id);

    expect(state.api.getValue(ctx, "activeLayer.isEmpty")).toBe(true);
    expect(ClearLayerOp.canRun(ctx)).toEqual({ reason: "The layer is already empty." });
  });

  test("layer.clear refuses an empty raster layer, and runs once a pixel is painted (F17)", async () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    const layer = state.doc.active as RasterLayer;
    const isEmpty = () => state.api.getValue(ctx, "activeLayer.isEmpty");

    expect(isEmpty()).toBe(true);
    expect(ClearLayerOp.canRun(ctx)).toEqual({ reason: "The layer is already empty." });

    // a pixel write marks the layer dirty, which is what asks the question again
    layer.pixels[4 * 100 + 3] = 255;
    layer.markDirty({ x1: 100, y1: 0, x2: 101, y2: 1 });
    expect(isEmpty()).toBe(false);
    await state.toolstack.execTool(ctx, new ClearLayerOp());
    expect(isEmpty()).toBe(true);
    await state.toolstack.undo();
    expect(isEmpty()).toBe(false);
    expect(ClearLayerOp.canRun(ctx)).toBe(true);
  });

  test("shape.select_all with every shape selected leaves no undo step (F16)", async () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    const doc = state.doc;
    state.tools.mode = ToolModes.SHAPE;
    const layer = doc.makeVectorLayer();
    doc.layers.push(layer);
    doc.setActiveLayer(layer.id);
    const ids = [0, 1].map((i) => {
      const shape = makeShape(ShapeTypes.RECT, doc.newId(), i * 20, 0, i * 20 + 10, 10);
      layer.insertShape(shape);
      return shape.id;
    });
    doc.setSelection(ids, ids[1]);

    expect(SelectAllShapesOp.canRun(ctx)).toBe(true);
    await state.toolstack.execTool(ctx, new SelectAllShapesOp());
    expect([doc.selection, doc.activeShape]).toEqual([ids, ids[1]]);
    expect([state.toolstack.cur, state.toolstack.length]).toEqual([-1, 0]);
  });
});
