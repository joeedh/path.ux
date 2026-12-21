import { ToolOp, UndoFlags, reportIfRefused, type CanRunResult, type ContextLike } from "path.ux";

import type { GestureFacts } from "../core/gesture_report";
import {
  fact,
  GestureRun,
  IDLE,
  keyEvent,
  noFacts,
  startGesture,
  type GestureEvent,
  type GesturePress,
  type GestureRow,
  type GestureTable,
} from "../core/gestures";
import { VectorLayer } from "../model/layer";
import type { ShapePreview } from "../render/shape_render";
import { AddShapeOp, SelectModes, SelectShapesOp, TranslateShapesOp } from "./shape_ops";
import { docOf, layerOfShapes, needsVectorLayer } from "./shape_common";
import { checkAgain } from "./op_base";
import { claimSecondTouch, OwnPointer, type PinchSource } from "./pinch";

/** A drag shorter than this, in CSS pixels, is a click. */
export const CLICK_DISTANCE = 4;

/** Guards that the pointer has, and has not, passed `CLICK_DISTANCE` since the press. */
export const past = fact("drag.past", true);
export const short = fact("drag.past", false);

/**
 * The rows that end a gesture from `state` on Escape or a pointer cancel. A shape gesture changes
 * only its preview, which is no term, so ending it restores everything it changed.
 */
export function endRows(gesture: string, state: string): GestureRow[] {
  return [
    { name: `${gesture}.cancel`, from: state, on: "cancel", to: IDLE, restores: true },
    { name: `${gesture}.escape`, from: state, on: "key:Escape", to: IDLE, restores: true },
  ];
}

/** The state of the shape mode's machine while a shape is dragged out. */
export const CREATING = "creating";

/** `shape.create` after its press: a drag past `CLICK_DISTANCE` previews, and a release adds. */
export const CREATE_ROWS: readonly GestureRow[] = [
  { name: "create.move.short", from: CREATING, on: "move", to: CREATING, when: short },
  {
    name: "create.move.drag",
    from: CREATING,
    on  : "move",
    to  : CREATING,
    when: past,
    does: "create.preview",
  },
  {
    name   : "create.release.add",
    from   : CREATING,
    on     : "release",
    to     : IDLE,
    when   : past,
    command: "shape.add",
  },
  { name: "create.release.none", from: CREATING, on: "release", to: IDLE, when: short },
  ...endRows("create", CREATING),
];

/** The states of the shape mode's machine while a shape is pressed, before and after a drag. */
export const PICKING = "picking";
export const MOVING = "moving";

/**
 * `shape.pick_drag` after its press. The op runs from these rows: it finds the row for each
 * event with `GestureRun.step`, then runs the row's handler and its command.
 */
export const PICK_ROWS: readonly GestureRow[] = [
  { name: "pick.move.short", from: PICKING, on: "move", to: PICKING, when: short },
  {
    name: "pick.move.drag",
    from: PICKING,
    on  : "move",
    to  : MOVING,
    when: past,
    does: "pick.preview",
  },
  { name: "pick.moving.move", from: MOVING, on: "move", to: MOVING, does: "pick.preview" },
  {
    name   : "pick.release.click",
    from   : PICKING,
    on     : "release",
    to     : IDLE,
    when   : short,
    command: "shape.select",
  },
  {
    name   : "pick.release.drag",
    from   : PICKING,
    on     : "release",
    to     : IDLE,
    when   : past,
    does   : "pick.preview",
    command: "shape.translate",
  },
  {
    name   : "pick.moving.release",
    from   : MOVING,
    on     : "release",
    to     : IDLE,
    does   : "pick.preview",
    command: "shape.translate",
  },
  ...endRows("pick", PICKING),
  ...endRows("pick.moving", MOVING),
];

/** The state of the shape mode's machine while a selection box is dragged. */
export const BOXING = "boxing";

/**
 * `shape.box_select` after its press. A release selects what the box touches, unless it touches
 * nothing and Shift is held or nothing was selected, when it runs nothing.
 */
export const BOX_ROWS: readonly GestureRow[] = [
  { name: "box.move.short", from: BOXING, on: "move", to: BOXING, when: short },
  { name: "box.move.drag", from: BOXING, on: "move", to: BOXING, when: past, does: "box.preview" },
  {
    name   : "box.release.select",
    from   : BOXING,
    on     : "release",
    to     : IDLE,
    when: {
      any: [
        fact("box.hits", true),
        { all: [fact("pointer.shift", false), { nonEmpty: "doc.selection" }] },
      ],
    },
    command: "shape.select",
  },
  { name: "box.release.none", from: BOXING, on: "release", to: IDLE },
  ...endRows("box", BOXING),
];

// the table a pick runs from when no canvas started it, as a test does
const PICK_ALONE: GestureTable = {
  machine      : "shape.pick_drag",
  mode         : "SHAPE",
  initial      : PICKING,
  rows         : PICK_ROWS,
  writes       : {},
  preconditions: {},
};

/** The names of the rows a shape gesture takes after its press. */
interface AfterPress {
  readonly short: string;
  readonly drag: string;
  readonly commit: string;
  readonly none: string;
  readonly cancel: string;
  readonly escape: string;
}

/** What a shape gesture needs from the canvas editor it started in. */
export interface ShapeGestureHost extends PinchSource {
  eventToDoc(e: PointerEvent): [number, number];
  shapePreview: ShapePreview | undefined;
}

/**
 * The base of the shape gestures. Each is modal and off the undo stack: it changes
 * only the host's preview, and on release runs one undoable command. Escape and a pointer
 * cancel end it with the preview removed and nothing run.
 */
export abstract class ShapeGesture extends ToolOp<{}, {}, ContextLike> {
  /** The editor the gesture started in. Held only while it is modal. */
  host: ShapeGestureHost | undefined;
  /** The command run on release, once it has been started. A test awaits it. */
  followUp: Promise<void> | undefined;
  /** The press that started the gesture, set by the canvas, and the run it began once started. */
  press: GesturePress | undefined;
  gesture: GestureRun | undefined;

  protected _startX = 0;
  protected _startY = 0;
  // the press in client pixels, to tell a click from a drag
  protected _pressX = 0;
  protected _pressY = 0;
  protected readonly _own = new OwnPointer();

  protected begin(host: ShapeGestureHost, e: PointerEvent | undefined, x: number, y: number) {
    this.host = host;
    this._startX = x;
    this._startY = y;
    this._pressX = e?.clientX ?? 0;
    this._pressY = e?.clientY ?? 0;
    this._own.follow(e);
  }

  /** Records the gesture's cancel row for `e`, a second touch that withdraws the gesture. */
  protected abstract withdrawRow(e: PointerEvent): void;

  /** A second touch withdraws the gesture, with nothing run, and pinches the view. */
  on_extrapointerdown(e: PointerEvent) {
    return claimSecondTouch(this, this._own, e, this.host, () => this.withdrawRow(e));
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
    this.gesture = startGesture(this.press);
    return super.modalStart(ctx);
  }

  /** Updates the preview for the pointer at (x, y) in document pixels. */
  protected abstract preview(x: number, y: number): void;

  /** Whether the pointer has gone past `CLICK_DISTANCE` from the press. */
  protected beyond(e: PointerEvent) {
    return Math.hypot(e.clientX - this._pressX, e.clientY - this._pressY) > CLICK_DISTANCE;
  }

  /** Runs the command a release chose, as a separate entry on the undo stack. */
  protected runAfter(ctx: ContextLike, op: ToolOp | undefined) {
    if (op) {
      this.followUp = ctx.toolstack.execTool(ctx, op).catch((err: unknown) => {
        if (!reportIfRefused(err, ctx)) {
          console.error(err);
        }
      });
    }
  }

  on_keyup(_e: KeyboardEvent) {}

  modalEnd(wasCancelled?: boolean) {
    if (this.host) {
      this.host.shapePreview = undefined;
    }
    this.host = undefined;
    this.gesture = this.press = undefined;
    super.modalEnd(wasCancelled);
  }

  protected ownPointer(e: PointerEvent) {
    return this._pointerId === undefined || e.pointerId === this._pointerId;
  }
}

/**
 * A shape gesture whose code decides each event and reports the row it took: a drag past
 * `CLICK_DISTANCE` latches, and a release asks `commit` for its command.
 */
abstract class CodedGesture extends ShapeGesture {
  protected _dragged = false;
  /** The rows this class takes. */
  protected abstract readonly rows: AfterPress;

  /** The command a release runs, or undefined to run none. */
  protected abstract commit(ctx: ContextLike, e: PointerEvent): ToolOp | undefined;

  // latches the drag and follows it with the preview
  private _track(e: PointerEvent, host: ShapeGestureHost) {
    if (this.beyond(e)) {
      this._dragged = true;
    }
    if (this._dragged) {
      const [x, y] = host.eventToDoc(e);
      this.preview(x, y);
    }
  }

  /** The facts of a release, as the release row's guard reads them. */
  protected releaseFacts(e: PointerEvent): GestureFacts {
    return { "drag.past": this._dragged, "pointer.shift": e.shiftKey };
  }

  protected withdrawRow(e: PointerEvent) {
    this.gesture?.take(this.rows.cancel, noFacts, e);
  }

  on_pointermove(e: PointerEvent) {
    const host = this.host;
    if (!host || !this.ownPointer(e)) {
      return;
    }
    this._own.follow(e);
    this._track(e, host);
    const dragged = this._dragged;
    this.gesture?.take(
      dragged ? this.rows.drag : this.rows.short,
      () => ({ "drag.past": dragged }),
      e
    );
  }

  on_pointerup(e: PointerEvent) {
    const host = this.host;
    if (!host || !this.ownPointer(e)) {
      return;
    }
    this._track(e, host);

    const ctx = this.modal_ctx as ContextLike;
    const op = this.commit(ctx, e);
    this.gesture?.take(op ? this.rows.commit : this.rows.none, () => this.releaseFacts(e), e);
    this.modalEnd(false);
    this.runAfter(ctx, op);
  }

  on_pointercancel(e: PointerEvent) {
    if (this.ownPointer(e)) {
      this.gesture?.take(this.rows.cancel, noFacts, e);
      this.modalEnd(true);
    }
  }

  on_keydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      this.gesture?.take(this.rows.escape, noFacts, e);
      this.modalEnd(true);
    } else {
      this.gesture?.hold(keyEvent(e), noFacts, e);
    }
  }
}

/** Drags out a new shape of the active shape tool, then runs `shape.add`. */
export class CreateShapeOp extends CodedGesture {
  type = 0;
  protected readonly rows = {
    short : "create.move.short",
    drag  : "create.move.drag",
    commit: "create.release.add",
    none  : "create.release.none",
    cancel: "create.cancel",
    escape: "create.escape",
  };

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
 * A shape gesture that runs from its table's rows: each event is decided by the first row that
 * matches it, whose handler, if any, updates the preview.
 */
export abstract class TableGesture extends ShapeGesture {
  /** The table the gesture runs from when no canvas started it. */
  protected abstract readonly alone: GestureTable;
  /** The state once the drag is past `CLICK_DISTANCE`. */
  protected abstract readonly dragging: string;
  private _run: GestureRun | undefined;

  /** The command a release's row names, built from the release's facts and the preview. */
  protected abstract commandOf(command: string, facts: GestureFacts): ToolOp | undefined;

  modalStart(ctx: ContextLike) {
    const promise = super.modalStart(ctx);
    this._run = this.gesture ?? new GestureRun(this.alone, -1);
    return promise;
  }

  // the latch is the state: once moving, the drag stays past the click distance
  protected facts(e: PointerEvent): GestureFacts {
    return {
      "drag.past"    : this._run?.state === this.dragging || this.beyond(e),
      "pointer.shift": e.shiftKey,
    };
  }

  // takes the row the table finds for the event and runs its handler; undefined when held
  private _step(on: GestureEvent, e: PointerEvent | KeyboardEvent, facts: GestureFacts) {
    const row = this._run?.step(on, facts, e);
    if (row?.does !== undefined && this.host && e instanceof PointerEvent) {
      const [x, y] = this.host.eventToDoc(e);
      this.preview(x, y);
    }
    return row;
  }

  protected withdrawRow(e: PointerEvent) {
    this._step("cancel", e, {});
  }

  on_pointermove(e: PointerEvent) {
    if (this.host && this.ownPointer(e)) {
      this._own.follow(e);
      this._step("move", e, this.facts(e));
    }
  }

  on_pointerup(e: PointerEvent) {
    if (!this.host || !this.ownPointer(e)) {
      return;
    }
    const facts = this.facts(e);
    const row = this._step("release", e, facts);
    const ctx = this.modal_ctx as ContextLike;
    const op = row?.command === undefined ? undefined : this.commandOf(row.command, facts);
    this.modalEnd(false);
    this.runAfter(ctx, op);
  }

  on_pointercancel(e: PointerEvent) {
    if (this.ownPointer(e) && this._step("cancel", e, {})?.to === IDLE) {
      this.modalEnd(true);
    }
  }

  on_keydown(e: KeyboardEvent) {
    if (this._step(keyEvent(e), e, {})?.to === IDLE) {
      this.modalEnd(true);
    }
  }

  modalEnd(wasCancelled?: boolean) {
    this._run = undefined;
    super.modalEnd(wasCancelled);
  }
}

/** The command each row of `PICK_ROWS` may run, built from the release's facts and preview. */
const PICK_COMMANDS: Record<string, (op: PickDragOp, facts: GestureFacts) => ToolOp | undefined> = {
  "shape.select": (op, facts) =>
    SelectShapesOp.of([op.shape], facts["pointer.shift"] ? SelectModes.TOGGLE : SelectModes.SET),
  // the row's handler has just set the preview to the release point
  "shape.translate": (op) => {
    const p = op.host?.shapePreview;
    return p?.kind === "move" ? TranslateShapesOp.of(p.ids, p.dx, p.dy) : undefined;
  },
};

/**
 * A press on a shape. A release within `CLICK_DISTANCE` selects it, with Shift to toggle;
 * a drag moves the selection when the shape is in it, and the shape alone when not. Each
 * event is decided by the first row of `PICK_ROWS` that matches it.
 */
export class PickDragOp extends TableGesture {
  protected readonly alone = PICK_ALONE;
  protected readonly dragging = MOVING;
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

  protected commandOf(command: string, facts: GestureFacts) {
    return PICK_COMMANDS[command](this, facts);
  }
}

/** Drags a rectangle over the active layer, then selects the shapes it touches. */
export class BoxSelectOp extends CodedGesture {
  protected readonly rows = {
    short : "box.move.short",
    drag  : "box.move.drag",
    commit: "box.release.select",
    none  : "box.release.none",
    cancel: "box.cancel",
    escape: "box.escape",
  };
  // whether the box touched a shape at the release
  private _hits = false;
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
    this._hits = ids.length > 0;

    // a click on empty canvas selects nothing, and changes nothing when nothing was selected
    if (ids.length === 0 && (mode === SelectModes.ADD || doc.selection.length === 0)) {
      return undefined;
    }
    return SelectShapesOp.of(ids, mode);
  }

  protected releaseFacts(e: PointerEvent): GestureFacts {
    return { ...super.releaseFacts(e), "box.hits": this._hits };
  }
}
