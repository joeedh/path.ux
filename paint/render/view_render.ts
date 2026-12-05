import type { PaintDocument } from "../model/document";
import { RasterLayer, VectorLayer } from "../model/layer";
import { layerCanvas } from "./layer_cache";
import { cssColor, drawVectorLayer, type ShapePreview } from "./shape_render";

/** Where the document sits in a view: CSS pixels of view per document pixel, and its offset. */
export interface ViewTransform {
  panX: number;
  panY: number;
  zoom: number;
}

/** The theme colours a view is drawn with. */
export interface ViewStyle {
  well: string;
  edge: string;
  checkerLight: string;
  checkerDark: string;
}

/** The side of one square of the transparency pattern, in CSS pixels. */
const CHECKER = 8;

const patterns = new WeakMap<CanvasRenderingContext2D, { key: string; pattern: CanvasPattern }>();

function checkerPattern(g: CanvasRenderingContext2D, style: ViewStyle, dpi: number) {
  const key = `${style.checkerLight} ${style.checkerDark} ${dpi}`;
  const cached = patterns.get(g);
  if (cached?.key === key) {
    return cached.pattern;
  }

  const size = Math.max(1, Math.round(CHECKER * dpi));
  const tile = document.createElement("canvas");
  tile.width = tile.height = size * 2;
  const tg = tile.getContext("2d")!;
  tg.fillStyle = style.checkerLight;
  tg.fillRect(0, 0, size * 2, size * 2);
  tg.fillStyle = style.checkerDark;
  tg.fillRect(size, 0, size, size);
  tg.fillRect(0, size, size, size);

  const pattern = g.createPattern(tile, "repeat")!;
  patterns.set(g, { key, pattern });
  return pattern;
}

/**
 * Draws the background and every visible layer under the context's current transform, in
 * document pixels. Shapes a move preview holds are drawn moved.
 */
export function drawLayers(
  g: CanvasRenderingContext2D,
  doc: PaintDocument,
  preview?: ShapePreview
) {
  g.fillStyle = cssColor(doc.background);
  g.fillRect(0, 0, doc.width, doc.height);

  for (const layer of doc.layers) {
    if (!layer.visible) {
      continue;
    }
    if (layer instanceof RasterLayer) {
      g.globalAlpha = layer.opacity;
      g.drawImage(layerCanvas(layer, doc.width, doc.height), 0, 0);
    } else if (layer instanceof VectorLayer) {
      drawVectorLayer(g, layer, preview);
    }
  }
  g.globalAlpha = 1;
}

/**
 * Draws the well, the transparency pattern, the background and every visible layer under
 * `t`. Shapes a move preview holds are drawn moved. The context's transform is reset to CSS
 * pixels when it returns.
 */
export function drawDocument(
  g: CanvasRenderingContext2D,
  doc: PaintDocument,
  t: ViewTransform,
  cssWidth: number,
  cssHeight: number,
  dpi: number,
  style: ViewStyle,
  preview?: ShapePreview
) {
  g.setTransform(dpi, 0, 0, dpi, 0, 0);
  g.globalAlpha = 1;
  g.fillStyle = style.well;
  g.fillRect(0, 0, cssWidth, cssHeight);

  const w = doc.width * t.zoom;
  const h = doc.height * t.zoom;

  // the pattern is drawn in device pixels so it stays crisp at any zoom
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = checkerPattern(g, style, dpi);
  g.fillRect(t.panX * dpi, t.panY * dpi, w * dpi, h * dpi);

  g.setTransform(dpi * t.zoom, 0, 0, dpi * t.zoom, t.panX * dpi, t.panY * dpi);
  g.imageSmoothingEnabled = t.zoom < 1;

  drawLayers(g, doc, preview);

  g.globalAlpha = 1;
  g.setTransform(dpi, 0, 0, dpi, 0, 0);
  g.strokeStyle = style.edge;
  g.lineWidth = 1;
  g.strokeRect(
    Math.round(t.panX) - 0.5,
    Math.round(t.panY) - 0.5,
    Math.round(w) + 1,
    Math.round(h) + 1
  );
}
