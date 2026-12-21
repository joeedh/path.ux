import { ShapeCorners, type Shape } from "../../model/shape";

/**
 * How far a press may land from a corner's drawn stroke, across and down, and from a shape's
 * middle in a straight line, in document pixels.
 */
export interface CornerReach {
  corner: number;
  middle: number;
}

/**
 * The corner of `shape` that a press at (x, y) takes, or undefined for none: the nearer of the
 * two, whose target is a square. A square covers all of the shape's own target beyond the corner,
 * so no thin strip of a small shape's edge is left there to move it. A press on the shape itself (`onShape`) within `reach.middle` of its
 * middle takes no corner, so that a shape too small to hold a corner target and a body target
 * side by side can still be moved whole.
 */
export function cornerAt(
  shape: Shape,
  x: number,
  y: number,
  onShape: boolean,
  reach: CornerReach
): number | undefined {
  const { x1, y1, x2, y2 } = shape;
  if (onShape && Math.hypot(x - (x1 + x2) / 2, y - (y1 + y2) / 2) <= reach.middle) {
    return undefined;
  }
  const first = Math.max(Math.abs(x - x1), Math.abs(y - y1));
  const second = Math.max(Math.abs(x - x2), Math.abs(y - y2));
  if (Math.min(first, second) > shape.edgeReach(reach.corner)) {
    return undefined;
  }
  return first < second ? ShapeCorners.FIRST : ShapeCorners.SECOND;
}
