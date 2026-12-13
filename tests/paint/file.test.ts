import { describe, expect, test } from "vitest";

import { FILE_VERSION, PaintAppState } from "../../paint/core/appstate";
import { ToolPaths } from "../../paint/core/toolpaths";
import { PaintDocument } from "../../paint/model/document";
import { RasterLayer, VectorLayer } from "../../paint/model/layer";
import { makeShape, ShapeTypes } from "../../paint/model/shape";
import { ToolSettings, ToolModes, ShapeTools } from "../../paint/model/toolsettings";
import { BrushTypes } from "../../paint/model/brush";
import { docFields, toolFields } from "./fields";

// The paint app's file format, saved and loaded through an app state that has no screen

const NO_SCREEN = { doScreen: false };

/** A small document whose fields all differ from a new one's, so a lost field shows. */
function makeEditedState() {
  const state = new PaintAppState();

  const doc = new PaintDocument(16, 8);
  doc.background.loadXYZW(0.25, 0.5, 0.75, 1);

  const bottom = doc.makeRasterLayer();
  bottom.name = "Bottom";
  bottom.opacity = 0.5;
  bottom.locked = true;
  for (let i = 0; i < bottom.pixels.length; i++) {
    bottom.pixels[i] = (i * 7) & 255;
  }

  const top = doc.makeRasterLayer();
  top.name = "Top";
  top.visible = false;
  top.pixels[3] = 200;

  // a vector layer holding one shape of each kind, each styled away from the defaults
  const shapes = doc.makeVectorLayer();
  shapes.name = "Shapes";
  shapes.opacity = 0.75;
  for (const type of [ShapeTypes.RECT, ShapeTypes.ELLIPSE, ShapeTypes.LINE]) {
    const shape = makeShape(type, doc.newId(), type + 0.5, 1.25, 10 + type, 7.75);
    shape.fill.loadXYZW(0.1 * type, 0.2, 0.3, 0.9);
    shape.stroke.loadXYZW(0.4, 0.5 * type, 0.6, 0.8);
    shape.strokeWidth = 1.5 + type;
    shape.useFill = type !== ShapeTypes.ELLIPSE;
    shape.useStroke = type !== ShapeTypes.RECT;
    shapes.insertShape(shape);
  }

  doc.layers.push(bottom, shapes, top);
  doc.setActiveLayer(shapes.id);
  doc.setSelection([shapes.shapes[0].id, shapes.shapes[2].id], shapes.shapes[2].id);
  doc.newId();

  const tools = ToolSettings.create();
  tools.mode = ToolModes.SHAPE;
  tools.shapeTool = ShapeTools.ELLIPSE;
  tools.fill.loadXYZW(1, 0, 0, 1);
  tools.stroke.loadXYZW(0, 0, 1, 0.5);
  tools.strokeWidth = 4.5;
  tools.useFill = false;
  const brush = tools.addBrush("Soft", BrushTypes.DRAW);
  brush.radius = 40;
  brush.spacing = 0.3;
  brush.strength = 0.25;
  brush.color.loadXYZW(0.1, 0.2, 0.3, 0.4);
  tools.activeBrush = brush.id;

  state.doc = doc;
  state.tools = tools;
  return state;
}

describe("paint file", () => {
  test("an app state is built without a screen", () => {
    const state = new PaintAppState();

    expect(state.screen).toBeUndefined();
    expect(state.doc.layers.length).toBe(1);
    expect(state.doc.active).toBeInstanceOf(RasterLayer);
    expect(state.tools.brushes.map((b) => b.type)).toEqual([BrushTypes.DRAW, BrushTypes.BLUR]);
    const ctx = state.ctx as unknown as Parameters<typeof state.api.getValue>[0];
    expect(state.api.getValue(ctx, "doc.width")).toBe(1024);
    expect(state.api.getValue(ctx, "tools.brush.name")).toBe("Draw");
  });

  test("a new document saves and loads with every field", () => {
    const state = new PaintAppState();
    const before = { doc: docFields(state.doc), tools: toolFields(state.tools) };

    const data = state.saveFileSync(undefined, NO_SCREEN);
    const loaded = new PaintAppState();
    loaded.loadFileSync(data, NO_SCREEN);

    expect({ doc: docFields(loaded.doc), tools: toolFields(loaded.tools) }).toEqual(before);
  });

  test("an edited document saves and loads with every field", () => {
    const state = makeEditedState();
    const before = { doc: docFields(state.doc), tools: toolFields(state.tools) };

    const data = state.saveFileSync(undefined, NO_SCREEN);
    const loaded = new PaintAppState();
    loaded.loadFileSync(data, NO_SCREEN);

    expect({ doc: docFields(loaded.doc), tools: toolFields(loaded.tools) }).toEqual(before);
    expect((loaded.doc.layers[0] as RasterLayer).pixels).toBeInstanceOf(Uint8ClampedArray);
  });

  test("a file whose pixels do not fit its size is refused and changes nothing", async () => {
    const bad = makeEditedState();
    (bad.doc.layers[2] as RasterLayer).pixels = new Uint8ClampedArray(12);
    const data = bad.saveFileSync(undefined, NO_SCREEN);

    const state = new PaintAppState();
    const ctx = state.ctx as unknown as Parameters<typeof state.api.execTool>[0];
    await state.api.execTool(ctx, ToolPaths.LAYER_NEW_RASTER);
    const doc = state.doc;
    const remembered = { data: "/files/mine.pxpaint", filename: "mine.pxpaint" };
    state.currentFileRef = remembered;
    const generation = state.fileGeneration;

    const damaged = { data: "/files/damaged.pxpaint", filename: "damaged.pxpaint" };
    expect(() => state.loadFileSync(data, { ...NO_SCREEN, fileRef: damaged })).toThrow(/damaged/);

    // a save after the refusal writes to the file the document came from, not the damaged one
    expect(state.doc).toBe(doc);
    expect(state.currentFileRef).toBe(remembered);
    expect(state.fileGeneration).toBe(generation);
    expect(state.toolstack.length).toBe(1);
  });

  test("a file that uses one id twice is refused", () => {
    const bad = makeEditedState();
    bad.doc.layers[2].id = bad.doc.layers[0].id;
    const data = bad.saveFileSync(undefined, NO_SCREEN);

    expect(() => new PaintAppState().loadFileSync(data, NO_SCREEN)).toThrow(/used twice/);
  });

  test("a file saved by a later major version is refused", () => {
    const state = makeEditedState();
    const data = state.saveFileSync(undefined, {
      ...NO_SCREEN,
      version: [FILE_VERSION[0] + 1, 0, 0],
    });

    expect(() => new PaintAppState().loadFileSync(data, NO_SCREEN)).toThrow(/later version/);
  });

  // a file keeps the falloff's generators at 32 bits and their checks as numbers, which once
  // changed the term at every Open with no change to the falloff
  test("a save and a load leave every brush's falloffText as it was", () => {
    const state = new PaintAppState();
    const before = state.tools.brushes.map((b) => b.falloffText);
    const loaded = new PaintAppState();
    loaded.loadFileSync(state.saveFileSync(undefined, NO_SCREEN), NO_SCREEN);
    expect(loaded.tools.brushes.map((b) => b.falloffText)).toEqual(before);
  });

  test("a file carries the app's version", () => {
    const state = makeEditedState();
    const data = state.saveFileSync(undefined, NO_SCREEN);

    const file = new PaintAppState().loadFileSync(data, NO_SCREEN);
    expect([file.version_major, file.version_minor, file.version_micro]).toEqual(FILE_VERSION);
  });

  test("a low id counter and a selection naming nothing are put right on load", () => {
    const odd = makeEditedState();
    const shapes = odd.doc.layers[1] as VectorLayer;
    const kept = shapes.shapes[0].id;
    odd.doc.idgen = 1;
    // a shape that is gone, the active one among them, and one id twice
    odd.doc.selection = [kept, 999, kept];
    odd.doc.activeShape = 999;
    const data = odd.saveFileSync(undefined, NO_SCREEN);

    const state = new PaintAppState();
    state.loadFileSync(data, NO_SCREEN);

    const ids = [...state.doc.layers.map((l) => l.id), ...state.doc.allShapes.map((s) => s.id)];
    expect(state.doc.newId()).toBeGreaterThan(Math.max(...ids));
    expect(state.doc.selection).toEqual([kept]);
    expect(state.doc.activeShape).toBe(-1);
  });

  test("app.new makes a new document and empties the undo stack", () => {
    const state = makeEditedState();

    state.createNewFile();

    expect(state.doc.width).toBe(1024);
    expect(state.doc.layers.length).toBe(1);
    expect(state.tools.mode).toBe(ToolModes.PAINT);
    expect(state.toolstack.length).toBe(0);
  });
});
