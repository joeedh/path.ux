import { describe, expect, test } from "vitest";
import type { ContextLike, ToolOp } from "path.ux";

import { getDataPathToolOp } from "../../scripts/path-controller/controller/controller";
import { PaintAppState } from "../../paint/core/appstate";
import { LayerTypes, RasterLayer, VectorLayer, rasterPixelHash } from "../../paint/model/layer";
import { makeShape, ShapeTypes } from "../../paint/model/shape";
import { AddBrushOp, DeleteBrushOp } from "../../paint/ops/brush_ops";
import { BrushTypes } from "../../paint/model/brush";
import {
  AddLayerOp,
  ClearLayerOp,
  DeleteLayerOp,
  DuplicateLayerOp,
  MoveLayerOp,
  SetActiveLayerOp,
} from "../../paint/ops/layer_ops";

// Each layer command run, undone and redone, comparing the layer list, the active layer
// and the selection each time

function setup(layerCount = 3) {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const doc = state.doc;

  for (let i = 1; i < layerCount; i++) {
    const layer = doc.makeRasterLayer();
    layer.name = `L${layer.id}`;
    doc.layers.push(layer);
  }

  // a middle layer active, with a selection the commands must restore
  doc.setActiveLayer(doc.layers[Math.min(1, doc.layers.length - 1)].id);
  doc.setSelection([41, 42], 42);

  return { state, ctx, doc, toolstack: state.toolstack };
}

type Setup = ReturnType<typeof setup>;

function snapshot({ doc }: Setup) {
  return {
    layers: doc.layers.map((layer) => ({
      id     : layer.id,
      name   : layer.name,
      cls    : layer.constructor.name,
      visible: layer.visible,
      locked : layer.locked,
      opacity: layer.opacity,
      pixels : layer instanceof RasterLayer ? rasterPixelHash(layer) : 0,
      painted: layer instanceof RasterLayer ? layer.pixels.some((v) => v !== 0) : false,
    })),
    active     : doc.activeLayer,
    selection  : doc.selection.slice(),
    activeShape: doc.activeShape,
  };
}

/** Runs `op`, undoes and redoes it, checking the document against snapshots each time. */
async function roundTrip(s: Setup, op: ToolOp) {
  const before = snapshot(s);

  await s.toolstack.execTool(s.ctx, op);
  const after = snapshot(s);
  expect(after).not.toEqual(before);

  await s.toolstack.undo();
  expect(snapshot(s)).toEqual(before);

  await s.toolstack.redo();
  expect(snapshot(s)).toEqual(after);

  return { before, after };
}

describe("layer commands", () => {
  test("layer.add puts a raster layer above the active one, and redo keeps its id", async () => {
    const s = setup();
    const op = new AddLayerOp();
    op.inputs.type.setValue(LayerTypes.RASTER);

    const { before, after } = await roundTrip(s, op);

    expect(after.layers.length).toBe(before.layers.length + 1);
    expect(after.layers[2].id).toBe(after.active);
    expect(after.selection).toEqual([]);
  });

  test("layer.add makes a vector layer, and redo keeps its id", async () => {
    const s = setup();
    const op = new AddLayerOp();
    op.inputs.type.setValue(LayerTypes.VECTOR);

    const { after } = await roundTrip(s, op);

    expect(after.layers[2].cls).toBe("VectorLayer");
    expect(after.layers[2].id).toBe(after.active);
  });

  test("layer.duplicate of a vector layer gives the copied shapes new ids, the same on redo", async () => {
    const s = setup(1);
    const layer = s.doc.makeVectorLayer();
    s.doc.layers.push(layer);
    layer.insertShape(makeShape(ShapeTypes.RECT, s.doc.newId(), 0, 0, 10, 10));
    s.doc.setActiveLayer(layer.id);

    await s.toolstack.execTool(s.ctx, new DuplicateLayerOp());
    const copy = s.doc.active as VectorLayer;
    const ids = copy.shapes.map((shape) => shape.id);
    expect(ids[0]).not.toBe(layer.shapes[0].id);

    await s.toolstack.undo();
    await s.toolstack.redo();
    expect((s.doc.active as VectorLayer).shapes.map((shape) => shape.id)).toEqual(ids);
    expect(s.doc.getShape(ids[0])?.owner).toBe(s.doc.active);
  });

  test("layer.clear empties a vector layer and undo puts its shapes back", async () => {
    const s = setup(1);
    const layer = s.doc.makeVectorLayer();
    s.doc.layers.push(layer);
    for (let i = 0; i < 3; i++) {
      layer.insertShape(makeShape(ShapeTypes.ELLIPSE, s.doc.newId(), i, i, 10 + i, 10));
    }
    s.doc.setActiveLayer(layer.id);
    const ids = layer.shapes.map((shape) => shape.id);

    await s.toolstack.execTool(s.ctx, new ClearLayerOp());
    expect(layer.shapes).toEqual([]);

    await s.toolstack.undo();
    expect(layer.shapes.map((shape) => shape.id)).toEqual(ids);

    await s.toolstack.redo();
    expect(layer.shapes).toEqual([]);
  });

  test("layer.delete removes the active layer, and undo puts it back in its place", async () => {
    const s = setup();
    const removed = s.doc.activeLayer;

    const { after } = await roundTrip(s, new DeleteLayerOp());

    expect(after.layers.map((l) => l.id)).not.toContain(removed);
  });

  test("layer.delete refuses the last layer", () => {
    const s = setup(1);
    expect(DeleteLayerOp.canRun(s.ctx)).toMatchObject({ reason: expect.stringContaining("last") });
  });

  test("layer.duplicate copies the pixels above the source, and redo keeps the copy's id", async () => {
    const s = setup();
    (s.doc.active as RasterLayer).pixels[0] = 255;

    const { after } = await roundTrip(s, new DuplicateLayerOp());

    expect(after.layers[2]).toMatchObject({ name: "L2 copy", painted: true, id: after.active });
    expect(after.layers[2].pixels).toBe(after.layers[1].pixels);
  });

  test("layer.move up moves the active layer up, and refuses at the top", async () => {
    const s = setup();
    const up = new MoveLayerOp();
    up.inputs.dir.setValue(1);
    const { after } = await roundTrip(s, up);
    expect(after.layers[2].id).toBe(after.active);
    expect(MoveLayerOp.canRun(s.ctx, up)).toMatchObject({ reason: expect.stringContaining("top") });
  });

  test("layer.move down moves the active layer down, and refuses at the bottom", async () => {
    const s = setup();
    const down = new MoveLayerOp();
    down.inputs.dir.setValue(-1);
    const { after } = await roundTrip(s, down);
    expect(after.layers[0].id).toBe(after.active);
    expect(MoveLayerOp.canRun(s.ctx, down)).toMatchObject({
      reason: expect.stringContaining("bottom"),
    });
  });

  test("layer.move with no direction is refused, and leaves no undo entry", async () => {
    const s = setup();
    const still = new MoveLayerOp();
    still.inputs.dir.setValue(0);

    expect(MoveLayerOp.canRun(s.ctx, still)).toMatchObject({ reason: expect.any(String) });
    await expect(s.toolstack.execTool(s.ctx, still)).rejects.toThrow();
    expect(s.toolstack.length).toBe(0);
  });

  test("layer.set_active changes the active layer and is no undo step (F16)", async () => {
    const s = setup();
    const op = new SetActiveLayerOp();
    op.inputs.id.setValue(s.doc.layers[0].id);
    const length = s.toolstack.length;

    await s.toolstack.execTool(s.ctx, op);

    expect(s.doc.activeLayer).toBe(s.doc.layers[0].id);
    expect(s.doc.selection).toEqual([]);
    expect(s.toolstack.length).toBe(length);
  });

  test("layer.clear empties the active layer and undo brings the pixels back", async () => {
    const s = setup();
    (s.doc.active as RasterLayer).pixels.fill(7, 0, 4096);

    const { before, after } = await roundTrip(s, new ClearLayerOp());

    expect(before.layers[1].painted).toBe(true);
    expect(after.layers[1].painted).toBe(false);
  });

  test("layer.clear refuses a locked layer", () => {
    const s = setup();
    s.doc.active!.locked = true;
    expect(ClearLayerOp.canRun(s.ctx)).toMatchObject({ reason: expect.stringContaining("locked") });
  });
});

describe("a layer's properties by datapath", () => {
  test("opacity set through the data API undoes and redoes on the same layer", async () => {
    const s = setup();
    const add = new AddLayerOp();
    await s.toolstack.execTool(s.ctx, add);
    const id = s.doc.activeLayer;

    const path = `doc.layers[${id}].opacity`;
    const set = getDataPathToolOp().create(s.ctx, path, 0.25, "test");
    expect(set).toBeTruthy();
    await s.toolstack.execTool(s.ctx, set as ToolOp);
    expect(s.doc.getLayer(id)!.opacity).toBeCloseTo(0.25);

    // undo both: the opacity, then the layer
    await s.toolstack.undo();
    expect(s.doc.getLayer(id)!.opacity).toBe(1);
    await s.toolstack.undo();
    expect(s.doc.getLayer(id)).toBeUndefined();

    // redo both: the layer comes back with its id, and the opacity lands on it
    await s.toolstack.redo();
    await s.toolstack.redo();
    expect(s.doc.getLayer(id)!.opacity).toBeCloseTo(0.25);
    expect(s.state.api.getValue(s.ctx as never, path)).toBeCloseTo(0.25);
  });
});

describe("the shape selection by datapath", () => {
  test("doc.selectionCount and doc.selection[id] read the selection", () => {
    const s = setup();
    const api = s.state.api;
    const ctx = s.ctx as never;
    s.doc.setSelection([4, 7], 7);

    expect(api.getValue(ctx, "doc.selectionCount")).toBe(2);
    expect(api.getValue(ctx, "doc.selection[7].id")).toBe(7);
    expect(api.getValue(ctx, "doc.activeShape")).toBe(7);

    s.doc.setSelection([]);
    expect(api.getValue(ctx, "doc.selectionCount")).toBe(0);
  });
});

describe("brush commands", () => {
  test("brush.add copies the active brush's settings into a new brush and makes it active (F21)", async () => {
    const s = setup();
    const tools = s.state.tools;
    const count = tools.brushes.length;
    const from = tools.brushes.find((b) => b.type === BrushTypes.BLUR)!;
    tools.activeBrush = from.id;
    from.radius = 37;
    from.spacing = 0.3;
    from.strength = 0.4;
    from.color.load([0.2, 0.5, 0.7, 1]);
    from.falloff.loadJSON(JSON.parse(JSON.stringify(from.falloff.toJSON())));

    await s.toolstack.execTool(s.ctx, new AddBrushOp());

    const made = tools.brush;
    expect(tools.brushes.length).toBe(count + 1);
    expect(tools.activeBrush).toBe(tools.brushes[count].id);
    expect(made.id).not.toBe(from.id);
    expect(made.name).toBe(`Blur ${count + 1}`);
    const settings = (b: typeof made) => [
      b.type,
      b.radius,
      b.spacing,
      b.strength,
      [...b.color],
      JSON.stringify(b.falloff.toJSON()),
    ];
    expect(settings(made)).toEqual(settings(from));
    // a copy: the new brush's colour and curve are its own
    expect(made.color).not.toBe(from.color);
    expect(made.falloff).not.toBe(from.falloff);
  });

  test("brush.delete removes the active brush, the next one becomes active, and the last is refused", async () => {
    const s = setup();
    const tools = s.state.tools;
    const [first, second] = tools.brushes;
    tools.activeBrush = first.id;

    await s.toolstack.execTool(s.ctx, new DeleteBrushOp());
    expect(tools.brushes.map((b) => b.id)).not.toContain(first.id);
    expect(tools.activeBrush).toBe(second.id);

    while (tools.brushes.length > 1) {
      await s.toolstack.execTool(s.ctx, new DeleteBrushOp());
    }
    expect(DeleteBrushOp.canRun(s.ctx)).toMatchObject({ reason: expect.stringContaining("last") });
    expect(() => new DeleteBrushOp().exec(s.ctx)).toThrow();
  });
});
