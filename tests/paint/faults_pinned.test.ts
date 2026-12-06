import { describe, expect, test } from "vitest";
import type { ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { PaintDocument } from "../../paint/model/document";
import { ToolSettings } from "../../paint/model/toolsettings";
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

describe("files the app loads and should refuse", () => {
  test("FAULT: a file with no layers loads, and the document is left with none", () => {
    const { state, ctx, api } = loaded((s) => {
      s.doc = new PaintDocument(16, 8);
    });
    expect(state.doc.layers.length).toBe(0);
    expect(api.getValue(ctx, "doc.activeLayer")).toBe(-1);
    // every precondition term still answers
    expect(api.getValue(ctx, "activeLayer.isVector")).toBe(false);
    expect(api.getValue(ctx, "activeLayer.isBottom")).toBe(false);
  });

  test("FAULT: a file with no brushes loads, and brush.step_radius's canRun throws", () => {
    const { state, ctx, api } = loaded((s) => {
      const tools = ToolSettings.create();
      tools.brushes = [];
      tools.activeBrush = -1;
      s.tools = tools;
    });
    expect(state.tools.brushes.length).toBe(0);
    expect(() => StepRadiusOp.canRun(ctx)).toThrow(TypeError);
    // the model's terms answer even so; this breaks the invariant has-a-brush
    expect(api.getValue(ctx, "brushAtLargest")).toBe(false);
    expect(api.getValue(ctx, "brushAtSmallest")).toBe(false);
  });
});

describe("commands that may run, change nothing and leave an undo step", () => {
  test("FAULT: layer.clear on an empty layer", async () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    const layer = state.doc.makeVectorLayer();
    state.doc.layers.push(layer);
    state.doc.setActiveLayer(layer.id);

    expect(ClearLayerOp.canRun(ctx)).toBe(true);
    await state.toolstack.execTool(ctx, new ClearLayerOp());
    expect(layer.shapes).toEqual([]);
    expect([state.toolstack.cur, state.toolstack.length]).toEqual([0, 1]);
  });

  test("FAULT: shape.select_all with every shape selected", async () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    const doc = state.doc;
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
    expect([state.toolstack.cur, state.toolstack.length]).toEqual([0, 1]);
  });
});
