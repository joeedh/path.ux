import { describe, expect, test } from "vitest";

import { PaintAppState } from "../../paint/core/appstate";
import { PaintDocument } from "../../paint/model/document";
import { RasterLayer, type Layer } from "../../paint/model/layer";
import { ToolSettings, ToolModes, ShapeTools } from "../../paint/model/toolsettings";
import { BrushTypes, type Brush } from "../../paint/model/brush";

// The paint app's file format, saved and loaded through an app state that has no screen

const NO_SCREEN = { doScreen: false };

function layerFields(layer: Layer) {
  return {
    cls    : layer.constructor.name,
    id     : layer.id,
    name   : layer.name,
    visible: layer.visible,
    locked : layer.locked,
    opacity: layer.opacity,
    pixels : layer instanceof RasterLayer ? Array.from(layer.pixels) : undefined,
  };
}

function docFields(doc: PaintDocument) {
  return {
    width      : doc.width,
    height     : doc.height,
    background : Array.from(doc.background),
    layers     : doc.layers.map(layerFields),
    activeLayer: doc.activeLayer,
    selection  : Array.from(doc.selection),
    activeShape: doc.activeShape,
    idgen      : doc.idgen,
  };
}

function brushFields(brush: Brush) {
  // the falloff is compared by sampling it, since the curve holds caches
  const falloff: number[] = [];
  for (let i = 0; i <= 8; i++) {
    falloff.push(brush.falloff.evaluate(i / 8));
  }

  return {
    id      : brush.id,
    name    : brush.name,
    type    : brush.type,
    radius  : brush.radius,
    spacing : brush.spacing,
    strength: brush.strength,
    color   : Array.from(brush.color),
    falloff,
  };
}

function toolFields(tools: ToolSettings) {
  return {
    mode       : tools.mode,
    brushes    : tools.brushes.map(brushFields),
    activeBrush: tools.activeBrush,
    shapeTool  : tools.shapeTool,
    fill       : Array.from(tools.fill),
    stroke     : Array.from(tools.stroke),
    strokeWidth: tools.strokeWidth,
    useFill    : tools.useFill,
    useStroke  : tools.useStroke,
    idgen      : tools.idgen,
  };
}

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

  doc.layers.push(bottom, top);
  doc.setActiveLayer(bottom.id);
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

  test("a file whose pixels do not fit its size is refused and changes nothing", () => {
    const bad = makeEditedState();
    (bad.doc.layers[1] as RasterLayer).pixels = new Uint8ClampedArray(12);
    const data = bad.saveFileSync(undefined, NO_SCREEN);

    const state = new PaintAppState();
    const doc = state.doc;

    expect(() => state.loadFileSync(data, NO_SCREEN)).toThrow(/damaged/);
    expect(state.doc).toBe(doc);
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
