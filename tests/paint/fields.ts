import type { PaintDocument } from "../../paint/model/document";
import { RasterLayer, VectorLayer, rasterPixelHash, type Layer } from "../../paint/model/layer";
import { shapeToData } from "../../paint/model/shape";
import type { ToolSettings } from "../../paint/model/toolsettings";
import type { Brush } from "../../paint/model/brush";

// Plain records of the document and the tool settings, so two states compare with toEqual

export function layerFields(layer: Layer) {
  return {
    cls    : layer.constructor.name,
    id     : layer.id,
    name   : layer.name,
    visible: layer.visible,
    locked : layer.locked,
    opacity: layer.opacity,
    pixels:
      layer instanceof RasterLayer
        ? { length: layer.pixels.length, hash: rasterPixelHash(layer) }
        : undefined,
    shapes:
      layer instanceof VectorLayer
        ? layer.shapes.map((shape) => ({
            cls  : shape.constructor.name,
            id   : shape.id,
            owned: shape.owner === layer,
            ...shapeToData(shape),
          }))
        : undefined,
  };
}

export function docFields(doc: PaintDocument) {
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

export function brushFields(brush: Brush) {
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

export function toolFields(tools: ToolSettings) {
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
