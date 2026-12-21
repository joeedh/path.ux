import { UndoFlags, type CanRunResult, type ContextLike, type ToolOp } from "path.ux";

import type { GestureFacts } from "../core/gesture_report";
import { ShapeCorners } from "../model/shape";
import { fact, IDLE, type GestureRow, type GestureTable } from "../core/gestures";
import { docOf, layerOfShapes } from "./shape_common";
import { endRows, past, short, TableGesture, type ShapeGestureHost } from "./shape_gestures";
import { SelectModes, SelectShapesOp, TranslateShapesOp } from "./shape_ops";

/** The states of the shape mode's machine while a corner is pressed, before and after a drag. */
export const CORNERING = "cornering";
export const RESIZING = "resizing";

/**
 * `shape.corner_drag` after its press. A press that does not become a drag is a click on what
 * lies under the corner, as it is anywhere else on the canvas.
 */
export const CORNER_ROWS: readonly GestureRow[] = [
  { name: "corner.move.short", from: CORNERING, on: "move", to: CORNERING, when: short },
  {
    name: "corner.move.drag",
    from: CORNERING,
    on  : "move",
    to  : RESIZING,
    when: past,
    does: "corner.preview",
  },
  { name: "corner.moving.move", from: RESIZING, on: "move", to: RESIZING, does: "corner.preview" },
  {
    name   : "corner.release.click",
    from   : CORNERING,
    on     : "release",
    to     : IDLE,
    when: {
      all: [short, { any: [fact("corner.hits", true), fact("pointer.shift", false)] }],
    },
    command: "shape.select",
  },
  { name: "corner.release.none", from: CORNERING, on: "release", to: IDLE, when: short },
  {
    name   : "corner.release.drag",
    from   : CORNERING,
    on     : "release",
    to     : IDLE,
    when   : past,
    does   : "corner.preview",
    command: "shape.translate",
  },
  {
    name   : "corner.moving.release",
    from   : RESIZING,
    on     : "release",
    to     : IDLE,
    does   : "corner.preview",
    command: "shape.translate",
  },
  ...endRows("corner", CORNERING),
  ...endRows("corner.moving", RESIZING),
];

// the table a corner drag runs from when no canvas started it, as a test does
const CORNER_ALONE: GestureTable = {
  machine      : "shape.corner_drag",
  mode         : "SHAPE",
  initial      : CORNERING,
  rows         : CORNER_ROWS,
  writes       : {},
  preconditions: {},
};

/** The corner a press took, and the shape under it, or -1 for none. */
export interface PressedCorner {
  id: number;
  corner: number;
  under: number;
}

/**
 * A press on a corner of the active shape. A drag moves that corner by as much as the pointer
 * moves, so the corner stays the same one when it passes the other; a click picks what lies
 * under the corner, with Shift to toggle, or clears the selection over empty canvas.
 */
export class CornerDragOp extends TableGesture {
  protected readonly alone = CORNER_ALONE;
  protected readonly dragging = RESIZING;
  target: PressedCorner = { id: -1, corner: ShapeCorners.SECOND, under: -1 };

  static tooldef() {
    return {
      uiname     : "Resize Shape",
      toolpath   : "shape.corner_drag",
      description: "Drag one corner of a shape",
      undoflag   : UndoFlags.NO_UNDO,
      is_modal   : true,
      inputs     : {},
      outputs    : {},
    };
  }

  /** A press on the corner `target` at (x, y) in document pixels. */
  static fromPress(
    host: ShapeGestureHost,
    e: PointerEvent | undefined,
    target: PressedCorner,
    x: number,
    y: number
  ) {
    const op = new CornerDragOp();
    op.target = { id: target.id, corner: target.corner, under: target.under };
    op.begin(host, e, x, y);
    return op;
  }

  static canRun(ctx: ContextLike, toolop?: CornerDragOp): CanRunResult {
    if (!toolop) {
      return true;
    }
    const found = layerOfShapes(docOf(ctx), [toolop.target.id]);
    return "reason" in found ? found : true;
  }

  protected preview(x: number, y: number) {
    const { id, corner } = this.target;
    const [dx, dy] = [x - this._startX, y - this._startY];
    this.host!.shapePreview = { kind: "corner", id, corner, dx, dy };
  }

  protected facts(e: PointerEvent): GestureFacts {
    return { ...super.facts(e), "corner.hits": this.target.under >= 0 };
  }

  protected commandOf(command: string, facts: GestureFacts): ToolOp | undefined {
    if (command === "shape.select") {
      const { under } = this.target;
      const mode = facts["pointer.shift"] ? SelectModes.TOGGLE : SelectModes.SET;
      return under >= 0 ? SelectShapesOp.of([under], mode) : SelectShapesOp.of([], SelectModes.SET);
    }
    // the row's handler has just set the preview to the release point
    const p = this.host?.shapePreview;
    return p?.kind === "corner" ? TranslateShapesOp.of([p.id], p.dx, p.dy, p.corner) : undefined;
  }
}
