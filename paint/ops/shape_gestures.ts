import { ToolOp, UndoFlags, reportIfRefused, type CanRunResult, type ContextLike } from "path.ux";

import { VectorLayer } from "../model/layer";
import type { ShapePreview } from "../render/shape_render";
import { AddShapeOp, SelectModes, SelectShapesOp, TranslateShapesOp } from "./shape_ops";
import { docOf, layerOfShapes, needsVectorLayer } from "./shape_common";
import { checkAgain } from "./op_base";

/** A drag shorter than this, in CSS pixels, is a click. */
export const CLICK_DISTANCE = 4;

/** What a shape gesture needs from the canvas editor it started in. */
export interface ShapeGestureHost {
  eventToDoc(e: PointerEvent): [number, number];
  shapePreview: ShapePreview | undefined;
}

/**
 * The base of the three shape gestures. Each is modal and off the undo stack: it changes
 * only the host's preview, and on release runs one undoable command. Escape and a pointer
 * cancel end it with the preview removed and nothing run.
 */
abstract class ShapeGesture extends ToolOp<{}, {}, ContextLike> {
  /** The editor the gesture started in. Held only while it is modal. */
  host: ShapeGestureHost | undefined;
  /** The command run on release, once it has been started. A test awaits it. */
  followUp: Promise<void> | undefined;

  protected _startX = 0;
  protected _startY = 0;
  // the press in client pixels, to tell a click from a drag
  protected _pressX = 0;
  protected _pressY = 0;
  protected _dragged = false;

  protected begin(host: ShapeGestureHost, e: PointerEvent | undefined, x: number, y: number) {
    this.host = host;
    this._startX = x;
    this._startY = y;
    this._pressX = e?.clientX ?? 0;
    this._pressY = e?.clientY ?? 0;
  }

  /**
   * Checks the gesture's `canRun` again as it starts, since a hotkey or a script can start it
   * past a disabled control, and refuses a gesture with no press on a canvas behind it.
   */
  modalStart(ctx: ContextLike) {
    const cls = this.constructor as unknown as {
      canRun(ctx: ContextLike, toolop?: ToolOp): CanRunResult;
    };
    checkAgain(this, cls.canRun(ctx, this));
    checkAgain(
      this,
      this.host ? true : { reason: "A shape gesture starts from a press on a canvas." }
    );
    return super.modalStart(ctx);
  }

  /** Updates the preview for the pointer at (x, y) in document pixels. */
  protected abstract preview(x: number, y: number): void;

  /** The command a release runs, or undefined to run none. */
  protected abstract commit(ctx: ContextLike, e: PointerEvent): ToolOp | undefined;

  on_pointermove(e: PointerEvent) {
    const host = this.host;
    if (!host || !this._ownPointer(e)) {
      return;
    }
    if (Math.hypot(e.clientX - this._pressX, e.clientY - this._pressY) > CLICK_DISTANCE) {
      this._dragged = true;
    }
    if (this._dragged) {
      const [x, y] = host.eventToDoc(e);
      this.preview(x, y);
    }
  }

  on_pointerup(e: PointerEvent) {
    if (!this.host || !this._ownPointer(e)) {
      return;
    }
    this.on_pointermove(e);

    const ctx = this.modal_ctx as ContextLike;
    const op = this.commit(ctx, e);
    this.modalEnd(false);

    if (op) {
      this.followUp = ctx.toolstack.execTool(ctx, op).catch((err: unknown) => {
        if (!reportIfRefused(err, ctx)) {
          console.error(err);
        }
      });
    }
  }

  on_pointercancel(e: PointerEvent) {
    if (this._ownPointer(e)) {
      this.modalEnd(true);
    }
  }

  on_keydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      this.modalEnd(true);
    }
  }

  on_keyup(_e: KeyboardEvent) {}

  modalEnd(wasCancelled?: boolean) {
    if (this.host) {
      this.host.shapePreview = undefined;
    }
    this.host = undefined;
    super.modalEnd(wasCancelled);
  }

  private _ownPointer(e: PointerEvent) {
    return this._pointerId === undefined || e.pointerId === this._pointerId;
  }
}

/** Drags out a new shape of the active shape tool, then runs `shape.add`. */
export class CreateShapeOp extends ShapeGesture {
  type = 0;

  static tooldef() {
    return {
      uiname     : "Draw Shape",
      toolpath   : "shape.create",
      description: "Drag out a new shape",
      undoflag   : UndoFlags.NO_UNDO,
      is_modal   : true,
      inputs     : {},
      outputs    : {},
    };
  }

  /** A gesture making a shape of `type` from the press at (x, y) in document pixels. */
  static fromPress(
    host: ShapeGestureHost,
    e: PointerEvent | undefined,
    type: number,
    x: number,
    y: number
  ) {
    const op = new CreateShapeOp();
    op.type = type;
    op.begin(host, e, x, y);
    return op;
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsVectorLayer(ctx);
  }

  protected preview(x: number, y: number) {
    this.host!.shapePreview = {
      kind: "create",
      type: this.type,
      x1  : this._startX,
      y1  : this._startY,
      x2  : x,
      y2  : y,
    };
  }

  protected commit(ctx: ContextLike) {
    const p = this.host?.shapePreview;
    if (!this._dragged || p?.kind !== "create") {
      return undefined;
    }
    return AddShapeOp.fromTools(ctx, this.type, p.x1, p.y1, p.x2, p.y2);
  }
}

/**
 * A press on a shape. A release within `CLICK_DISTANCE` selects it, with Shift to toggle;
 * a drag moves the selection when the shape is in it, and the shape alone when not.
 */
export class PickDragOp extends ShapeGesture {
  shape = -1;
  private _ids: number[] = [];

  static tooldef() {
    return {
      uiname     : "Select or Move",
      toolpath   : "shape.pick_drag",
      description: "Select a shape, or drag to move it",
      undoflag   : UndoFlags.NO_UNDO,
      is_modal   : true,
      inputs     : {},
      outputs    : {},
    };
  }

  /** A press on the shape `id` at (x, y) in document pixels. */
  static fromPress(
    host: ShapeGestureHost,
    e: PointerEvent | undefined,
    id: number,
    x: number,
    y: number
  ) {
    const op = new PickDragOp();
    op.shape = id;
    op.begin(host, e, x, y);
    return op;
  }

  static canRun(ctx: ContextLike, toolop?: PickDragOp): CanRunResult {
    if (!toolop) {
      return true;
    }
    const found = layerOfShapes(docOf(ctx), [toolop.shape]);
    return "reason" in found ? found : true;
  }

  protected preview(x: number, y: number) {
    if (this._ids.length === 0) {
      const doc = docOf(this.modal_ctx as ContextLike);
      const selected = doc.selection.includes(this.shape);
      this._ids = selected ? doc.selectedShapes.map((shape) => shape.id) : [this.shape];
    }
    this.host!.shapePreview = {
      kind: "move",
      ids : this._ids,
      dx  : x - this._startX,
      dy  : y - this._startY,
    };
  }

  protected commit(_ctx: ContextLike, e: PointerEvent) {
    const p = this.host?.shapePreview;
    if (this._dragged && p?.kind === "move") {
      return TranslateShapesOp.of(p.ids, p.dx, p.dy);
    }
    return SelectShapesOp.of([this.shape], e.shiftKey ? SelectModes.TOGGLE : SelectModes.SET);
  }
}

/** Drags a rectangle over the active layer, then selects the shapes it touches. */
export class BoxSelectOp extends ShapeGesture {
  static tooldef() {
    return {
      uiname     : "Box Select",
      toolpath   : "shape.box_select",
      description: "Drag a rectangle to select shapes",
      undoflag   : UndoFlags.NO_UNDO,
      is_modal   : true,
      inputs     : {},
      outputs    : {},
    };
  }

  /** A box from the press at (x, y) in document pixels. */
  static fromPress(host: ShapeGestureHost, e: PointerEvent | undefined, x: number, y: number) {
    const op = new BoxSelectOp();
    op.begin(host, e, x, y);
    return op;
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsVectorLayer(ctx);
  }

  protected preview(x: number, y: number) {
    this.host!.shapePreview = { kind: "box", x1: this._startX, y1: this._startY, x2: x, y2: y };
  }

  protected commit(ctx: ContextLike, e: PointerEvent) {
    const doc = docOf(ctx);
    const layer = doc.active;
    const p = this.host?.shapePreview;
    const mode = e.shiftKey ? SelectModes.ADD : SelectModes.SET;
    let ids: number[] = [];

    if (this._dragged && p?.kind === "box" && layer instanceof VectorLayer) {
      const x1 = Math.min(p.x1, p.x2);
      const y1 = Math.min(p.y1, p.y2);
      const x2 = Math.max(p.x1, p.x2);
      const y2 = Math.max(p.y1, p.y2);
      ids = layer.shapes
        .filter((shape) => {
          const b = shape.bounds();
          return b.x1 <= x2 && b.x2 >= x1 && b.y1 <= y2 && b.y2 >= y1;
        })
        .map((shape) => shape.id);
    }

    // a click on empty canvas selects nothing, and changes nothing when nothing was selected
    if (ids.length === 0 && (mode === SelectModes.ADD || doc.selection.length === 0)) {
      return undefined;
    }
    return SelectShapesOp.of(ids, mode);
  }
}
