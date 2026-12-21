import { VectorLayer } from "../model/layer";
import { ShapeCorners, ShapeTypes, type Shape } from "../model/shape";
import type { ViewTransform } from "./view_render";

/** What a shape gesture shows on the canvas before it commits. The canvas editor holds it. */
export type ShapePreview =
  | { kind: "create"; type: number; x1: number; y1: number; x2: number; y2: number }
  | { kind: "move"; ids: number[]; dx: number; dy: number }
  // `corner` is a value of ShapeCorners (model/shape.ts)
  | { kind: "corner"; id: number; corner: number; dx: number; dy: number }
  | { kind: "box"; x1: number; y1: number; x2: number; y2: number };

/** How a shape is painted: the fields of `Shape` that drawing reads. */
export interface ShapeStyle {
  fill: Iterable<number>;
  stroke: Iterable<number>;
  strokeWidth: number;
  useFill: boolean;
  useStroke: boolean;
}

/** The theme colours the overlay is drawn with. */
export interface OverlayStyle {
  outline: string;
  halo: string;
  boxFill: string;
  boxEdge: string;
  handleSize: number;
  /** The gap between a selected shape's stroke and its dashed box, in CSS pixels. */
  selectionGap: number;
  /** A traced outline's light halo and dark line widths, in CSS pixels. */
  haloWidth: number;
  outlineWidth: number;
  /** The dash and the gap of a dashed box, in CSS pixels. */
  dash: [number, number];
}

export function cssColor(c: Iterable<number>) {
  const [r, g, b, a] = c;
  return `rgba(${r * 255}, ${g * 255}, ${b * 255}, ${a})`;
}

/** Starts a path for a shape of `type` between two corners, in the context's current units. */
export function traceShape(
  g: CanvasRenderingContext2D,
  type: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
) {
  g.beginPath();
  if (type === ShapeTypes.LINE) {
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    return;
  }

  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  if (type === ShapeTypes.ELLIPSE) {
    g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else {
    g.rect(x, y, w, h);
  }
}

/** Fills and strokes a shape's outline in document pixels. A line has no fill. */
export function paintShape(
  g: CanvasRenderingContext2D,
  type: number,
  corners: [number, number, number, number],
  style: ShapeStyle
) {
  traceShape(g, type, ...corners);
  if (style.useFill && type !== ShapeTypes.LINE) {
    g.fillStyle = cssColor(style.fill);
    g.fill();
  }
  if (style.useStroke && style.strokeWidth > 0) {
    g.lineWidth = style.strokeWidth;
    g.lineJoin = "miter";
    g.lineCap = "butt";
    g.strokeStyle = cssColor(style.stroke);
    g.stroke();
  }
}

/** A shape's corners, as a gesture's preview has them when it holds the shape. */
export function shapeCorners(
  shape: Shape,
  preview: ShapePreview | undefined
): [number, number, number, number] {
  if (preview?.kind === "move" && preview.ids.includes(shape.id)) {
    const { dx, dy } = preview;
    return [shape.x1 + dx, shape.y1 + dy, shape.x2 + dx, shape.y2 + dy];
  }
  if (preview?.kind === "corner" && preview.id === shape.id) {
    const { corner, dx, dy } = preview;
    return corner === ShapeCorners.FIRST
      ? [shape.x1 + dx, shape.y1 + dy, shape.x2, shape.y2]
      : [shape.x1, shape.y1, shape.x2 + dx, shape.y2 + dy];
  }
  return [shape.x1, shape.y1, shape.x2, shape.y2];
}

const scratch = new WeakMap<CanvasRenderingContext2D, HTMLCanvasElement>();

/**
 * Draws a vector layer's shapes under the context's current transform. Below full opacity
 * the shapes are drawn on a scratch canvas first, so where they overlap they do not show
 * through each other.
 */
export function drawVectorLayer(
  g: CanvasRenderingContext2D,
  layer: VectorLayer,
  preview: ShapePreview | undefined
) {
  if (layer.opacity >= 1) {
    g.globalAlpha = 1;
    for (const shape of layer.shapes) {
      paintShape(g, shape.shapeType, shapeCorners(shape, preview), shape);
    }
    return;
  }

  let canvas = scratch.get(g);
  if (!canvas) {
    canvas = document.createElement("canvas");
    scratch.set(g, canvas);
  }
  if (canvas.width !== g.canvas.width || canvas.height !== g.canvas.height) {
    canvas.width = g.canvas.width;
    canvas.height = g.canvas.height;
  }

  const sg = canvas.getContext("2d")!;
  sg.setTransform(1, 0, 0, 1, 0, 0);
  sg.clearRect(0, 0, canvas.width, canvas.height);
  sg.setTransform(g.getTransform());
  for (const shape of layer.shapes) {
    paintShape(sg, shape.shapeType, shapeCorners(shape, preview), shape);
  }

  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = layer.opacity;
  g.drawImage(canvas, 0, 0);
  g.restore();
}

/**
 * Draws the selection and a gesture's preview over a view. `g` is in CSS pixels at `dpi`;
 * marks are stroked in CSS pixels, so they keep their width at any zoom. A selected shape
 * gets a dashed box clear of its stroke, since an outline on the stroke would vanish into a
 * dark one; the active shape adds squares on its two corner points.
 */
export function drawShapeOverlay(
  g: CanvasRenderingContext2D,
  t: ViewTransform,
  dpi: number,
  selected: Shape[],
  active: Shape | undefined,
  preview: ShapePreview | undefined,
  newStyle: ShapeStyle,
  style: OverlayStyle
) {
  const toDoc = () => g.setTransform(dpi * t.zoom, 0, 0, dpi * t.zoom, t.panX * dpi, t.panY * dpi);
  const toView = () => g.setTransform(dpi, 0, 0, dpi, 0, 0);
  const outline = () => {
    toView();
    g.lineWidth = style.haloWidth;
    g.strokeStyle = style.halo;
    g.stroke();
    g.lineWidth = style.outlineWidth;
    g.strokeStyle = style.outline;
    g.stroke();
  };

  if (preview?.kind === "create") {
    toDoc();
    paintShape(g, preview.type, [preview.x1, preview.y1, preview.x2, preview.y2], newStyle);
    traceShape(g, preview.type, preview.x1, preview.y1, preview.x2, preview.y2);
    outline();
  }

  toView();
  for (const shape of selected) {
    const [x1, y1, x2, y2] = shapeCorners(shape, preview);
    const reach = (shape.useStroke ? shape.strokeWidth / 2 : 0) * t.zoom + style.selectionGap;
    const left = Math.round(t.panX + Math.min(x1, x2) * t.zoom - reach) + 0.5;
    const top = Math.round(t.panY + Math.min(y1, y2) * t.zoom - reach) + 0.5;
    const right = Math.round(t.panX + Math.max(x1, x2) * t.zoom + reach) + 0.5;
    const bottom = Math.round(t.panY + Math.max(y1, y2) * t.zoom + reach) + 0.5;

    g.lineWidth = style.outlineWidth;
    g.strokeStyle = style.halo;
    g.strokeRect(left, top, right - left, bottom - top);
    g.setLineDash(style.dash);
    g.strokeStyle = style.outline;
    g.strokeRect(left, top, right - left, bottom - top);
    g.setLineDash([]);
  }

  if (active && selected.includes(active)) {
    const [x1, y1, x2, y2] = shapeCorners(active, preview);
    const size = style.handleSize;
    toView();
    for (const [x, y] of [
      [x1, y1],
      [x2, y2],
    ]) {
      const vx = Math.round(t.panX + x * t.zoom) - size / 2;
      const vy = Math.round(t.panY + y * t.zoom) - size / 2;
      g.fillStyle = style.halo;
      g.fillRect(vx - 1, vy - 1, size + 2, size + 2);
      g.fillStyle = style.outline;
      g.fillRect(vx, vy, size, size);
    }
  }

  if (preview?.kind === "box") {
    toView();
    const x = t.panX + Math.min(preview.x1, preview.x2) * t.zoom;
    const y = t.panY + Math.min(preview.y1, preview.y2) * t.zoom;
    const w = Math.abs(preview.x2 - preview.x1) * t.zoom;
    const h = Math.abs(preview.y2 - preview.y1) * t.zoom;
    g.fillStyle = style.boxFill;
    g.fillRect(x, y, w, h);
    g.setLineDash(style.dash);
    g.lineWidth = style.outlineWidth;
    g.strokeStyle = style.boxEdge;
    g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
    g.setLineDash([]);
  }

  toView();
}
