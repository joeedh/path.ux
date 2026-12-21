import { simple, nstructjs, Vector4, type DataAPI, type DataStruct } from "path.ux";

/** The kinds of shape, as `shape.add` and the shape tools name them. */
export const ShapeTypes = {
  RECT   : 0,
  ELLIPSE: 1,
  LINE   : 2,
} as const;

/** A shape's two corners: FIRST is `x1`, `y1` and SECOND is `x2`, `y2`, wherever each one lies. */
export const ShapeCorners = {
  FIRST : 1,
  SECOND: 2,
} as const;

/** A rectangle in document pixels, edges included. */
export interface ShapeBounds {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Whatever holds a shape and wants to hear that it changed: its vector layer. */
export interface ShapeOwner {
  shapeChanged(): void;
}

/**
 * The base of every shape. A shape is stored as two corner points, `x1`, `y1` and `x2`,
 * `y2`, in document pixels; a line runs from one to the other. Not used on its own.
 */
export class Shape extends simple.DataModel {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
paint.Shape {
  id          : int;
  fill        : vec4;
  stroke      : vec4;
  strokeWidth : double;
  useFill     : bool;
  useStroke   : bool;
  x1          : double;
  y1          : double;
  x2          : double;
  y2          : double;
}
`
  );

  id = -1;
  fill = new Vector4([0.85, 0.85, 0.85, 1]);
  stroke = new Vector4([0.1, 0.1, 0.1, 1]);
  strokeWidth = 2;
  useFill = true;
  useStroke = true;
  x1 = 0;
  y1 = 0;
  x2 = 0;
  y2 = 0;

  /** The layer holding the shape, told of every change. Not saved. */
  owner: ShapeOwner | undefined;

  get shapeType(): number {
    throw new Error("Shape is a base class");
  }

  /** The name a list shows for the shape. */
  get typeName(): string {
    throw new Error("Shape is a base class");
  }

  /** Tells the owning layer the shape changed. */
  changed() {
    this.owner?.shapeChanged();
  }

  /** The corners as a rectangle whatever their order, without the stroke. */
  bounds(): ShapeBounds {
    return {
      x1: Math.min(this.x1, this.x2),
      y1: Math.min(this.y1, this.y2),
      x2: Math.max(this.x1, this.x2),
      y2: Math.max(this.y1, this.y2),
    };
  }

  /** Whether (x, y) touches the shape, allowing `tolerance` document pixels. */
  hitTest(_x: number, _y: number, _tolerance: number): boolean {
    throw new Error("Shape is a base class");
  }

  translate(dx: number, dy: number) {
    this.x1 += dx;
    this.y1 += dy;
    this.x2 += dx;
    this.y2 += dy;
    this.changed();
  }

  /** Moves one corner, a value of `ShapeCorners`, and leaves the other where it is. */
  translateCorner(corner: number, dx: number, dy: number) {
    if (corner === ShapeCorners.FIRST) {
      this.x1 += dx;
      this.y1 += dy;
    } else {
      this.x2 += dx;
      this.y2 += dy;
    }
    this.changed();
  }

  /** A copy with the same contents and the given id, held by no layer. */
  copy(id: number): Shape {
    const ret = new (this.constructor as new () => Shape)();
    this.copyTo(ret);
    ret.id = id;
    return ret;
  }

  copyTo(b: Shape) {
    b.fill.load(this.fill);
    b.stroke.load(this.stroke);
    b.strokeWidth = this.strokeWidth;
    b.useFill = this.useFill;
    b.useStroke = this.useStroke;
    b.x1 = this.x1;
    b.y1 = this.y1;
    b.x2 = this.x2;
    b.y2 = this.y2;
  }

  /** How far a hit may land from the outline: half the stroke, plus the caller's tolerance. */
  edgeReach(tolerance: number) {
    return tolerance + (this.useStroke ? this.strokeWidth / 2 : 0);
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    // the write goes through the api, which gives the callback its shape as dataref
    const changed = function (this: { dataref?: Shape }) {
      this.dataref?.changed();
    };
    const coord = (key: "x1" | "y1" | "x2" | "y2", name: string) =>
      st.float(key, key, name).decimalPlaces(1).step(1).noUnits().on("change", changed);

    st.int("id", "id", "Id").readOnly();
    st.int("shapeType", "shapeType", "Type").readOnly();
    st.color4("fill", "fill", "Fill").on("change", changed);
    st.color4("stroke", "stroke", "Stroke").on("change", changed);
    st.float("strokeWidth", "strokeWidth", "Stroke Width")
      .range(0, 64)
      .step(0.5)
      .decimalPlaces(1)
      .noUnits()
      .on("change", changed);
    st.bool("useFill", "useFill", "Fill").on("change", changed);
    st.bool("useStroke", "useStroke", "Stroke").on("change", changed);
    coord("x1", "X1");
    coord("y1", "Y1");
    coord("x2", "X2");
    coord("y2", "Y2");
    return st;
  }
}
simple.DataModel.register(Shape);

export class RectShape extends Shape {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
paint.RectShape {
}
`
  );

  get shapeType() {
    return ShapeTypes.RECT;
  }

  get typeName() {
    return "Rectangle";
  }

  hitTest(x: number, y: number, tolerance: number) {
    const b = this.bounds();
    const reach = this.edgeReach(tolerance);
    const inside = x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2;
    if (inside && this.useFill) {
      return true;
    }

    const outside = Math.hypot(Math.max(b.x1 - x, 0, x - b.x2), Math.max(b.y1 - y, 0, y - b.y2));
    const fromEdge = inside ? Math.min(x - b.x1, b.x2 - x, y - b.y1, b.y2 - y) : outside;
    return fromEdge <= reach;
  }
}
simple.DataModel.register(RectShape);

export class EllipseShape extends Shape {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
paint.EllipseShape {
}
`
  );

  get shapeType() {
    return ShapeTypes.ELLIPSE;
  }

  get typeName() {
    return "Ellipse";
  }

  hitTest(x: number, y: number, tolerance: number) {
    const b = this.bounds();
    const rx = (b.x2 - b.x1) / 2;
    const ry = (b.y2 - b.y1) / 2;
    const dx = x - (b.x1 + rx);
    const dy = y - (b.y1 + ry);
    const reach = this.edgeReach(tolerance);

    if (rx <= 0 || ry <= 0) {
      // a flat ellipse is a line between its corners
      return distanceToSegment(x, y, b.x1, b.y1, b.x2, b.y2) <= reach;
    }

    const r = Math.hypot(dx / rx, dy / ry);
    if (r <= 1 && this.useFill) {
      return true;
    }
    // near the outline the gap from it is about |r - 1| times the radius along that direction
    const along = Math.hypot(dx, dy) / Math.max(r, 1e-9);
    return Math.abs(r - 1) * along <= reach;
  }
}
simple.DataModel.register(EllipseShape);

export class LineShape extends Shape {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
paint.LineShape {
}
`
  );

  get shapeType() {
    return ShapeTypes.LINE;
  }

  get typeName() {
    return "Line";
  }

  hitTest(x: number, y: number, tolerance: number) {
    // a line has no fill, and is hit near its stroke however thin
    const reach = tolerance + this.strokeWidth / 2;
    return distanceToSegment(x, y, this.x1, this.y1, this.x2, this.y2) <= reach;
  }
}
simple.DataModel.register(LineShape);

/** The shape class for each value of `ShapeTypes`. */
export const ShapeClasses: Record<number, new () => Shape> = {
  [ShapeTypes.RECT]   : RectShape,
  [ShapeTypes.ELLIPSE]: EllipseShape,
  [ShapeTypes.LINE]   : LineShape,
};

/** A new shape of `type` with the given id and corners, held by no layer. */
export function makeShape(
  type: number,
  id: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): Shape {
  const cls = ShapeClasses[type];
  if (!cls) {
    throw new Error(`no shape of type ${type}`);
  }

  const shape = new cls();
  shape.id = id;
  shape.x1 = x1;
  shape.y1 = y1;
  shape.x2 = x2;
  shape.y2 = y2;
  return shape;
}

function distanceToSegment(x: number, y: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(Math.max(((x - x1) * dx + (y - y1) * dy) / len2, 0), 1) : 0;
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

/** A shape as plain data, for the clipboard. It carries no id. */
export interface ShapeData {
  type: number;
  fill: number[];
  stroke: number[];
  strokeWidth: number;
  useFill: boolean;
  useStroke: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function shapeToData(shape: Shape): ShapeData {
  return {
    type       : shape.shapeType,
    fill       : Array.from(shape.fill),
    stroke     : Array.from(shape.stroke),
    strokeWidth: shape.strokeWidth,
    useFill    : shape.useFill,
    useStroke  : shape.useStroke,
    x1         : shape.x1,
    y1         : shape.y1,
    x2         : shape.x2,
    y2         : shape.y2,
  };
}

/** A shape made from `data` with the given id, or undefined when the data is not a shape. */
export function shapeFromData(data: unknown, id: number): Shape | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }

  const d = data as Partial<ShapeData>;
  const numbers = [d.type, d.strokeWidth, d.x1, d.y1, d.x2, d.y2];
  const colors = [d.fill, d.stroke];
  if (
    !numbers.every((n) => typeof n === "number" && Number.isFinite(n)) ||
    !colors.every(
      (c) => Array.isArray(c) && c.length === 4 && c.every((n) => typeof n === "number")
    ) ||
    ShapeClasses[d.type!] === undefined
  ) {
    return undefined;
  }

  const shape = makeShape(d.type!, id, d.x1!, d.y1!, d.x2!, d.y2!);
  shape.fill.load(d.fill!);
  shape.stroke.load(d.stroke!);
  shape.strokeWidth = d.strokeWidth!;
  shape.useFill = !!d.useFill;
  shape.useStroke = !!d.useStroke;
  return shape;
}
