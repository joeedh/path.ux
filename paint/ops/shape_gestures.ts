import {
  IntProperty,
  reportIfRefused,
  ToolHandler,
  ToolOp,
  UndoFlags,
  type CanRunResult,
  type ContextLike,
  type GestureStart,
  type ToolOpAny,
} from "path.ux";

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
 * `shape.pick_drag` after its press. The gesture runs from these rows: it finds the row for each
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
 * The base of the shape gestures. Their ops are off the undo stack: a gesture changes only the
 * host's preview, and on release runs one undoable command. Escape and a pointer cancel end it with
 * the preview removed and nothing run.
 */
export abstract class ShapeGesture<Op extends ToolOpAny = ToolOpAny> extends ToolHandler<Op> {
  /** The editor the gesture started in, until it ends. */
  host: ShapeGestureHost | undefined;
  /** The command run on release, once it has been started. A test awaits it. */
  followUp: Promise<void> | undefined;
  /** The press that started the gesture, set by the canvas, and the run it began once started. */
  press: GesturePress | undefined;
  gesture: GestureRun | undefined;

  protected _startX: number;
  protected _startY: number;
  // the press in client pixels, to tell a click from a drag
  protected _pressX: number;
  protected _pressY: number;
  protected readonly _own = new OwnPointer();

  /** A gesture in `host` from the press `e`, which is at (x, y) in document pixels. */
  constructor(host?: ShapeGestureHost, e?: PointerEvent, x = 0, y = 0) {
    super();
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
   * Checks the op's `canRun` again as the gesture starts, since a hotkey or a script can start it
   * past a disabled control, and refuses a gesture with no press on a canvas behind it.
   */
  start(ctx: ContextLike, how?: GestureStart): void {
    const cls = this.op.constructor as unknown as {
      canRun(ctx: ContextLike, toolop?: ToolOpAny): CanRunResult;
    };
    checkAgain(this.op, cls.canRun(ctx, this.op));
    checkAgain(
      this.op,
      this.host ? true : { reason: "A shape gesture starts from a press on a canvas." }
    );
    this.gesture = startGesture(this.press);
    super.start(ctx, how);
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

  end(cancelled?: boolean) {
    if (this.host) {
      this.host.shapePreview = undefined;
    }
    this.host = undefined;
    this.gesture = this.press = undefined;
    super.end(cancelled);
  }

  protected isOwn(e: PointerEvent) {
    return this.ownPointer === undefined || e.pointerId === this.ownPointer.id;
  }
}

/**
 * A shape gesture whose code decides each event and reports the row it took: a drag past
 * `CLICK_DISTANCE` latches, and a release asks `commit` for its command.
 */
abstract class CodedGesture<Op extends ToolOpAny> extends ShapeGesture<Op> {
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
    if (!host || !this.isOwn(e)) {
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
    if (!host || !this.isOwn(e)) {
      return;
    }
    this._track(e, host);

    const ctx = this.ctx!;
    const op = this.commit(ctx, e);
    this.gesture?.take(op ? this.rows.commit : this.rows.none, () => this.releaseFacts(e), e);
    this.end();
    this.runAfter(ctx, op);
  }

  on_pointercancel(e: PointerEvent) {
    if (this.isOwn(e)) {
      this.gesture?.take(this.rows.cancel, noFacts, e);
      this.end(true);
    }
  }

  on_keydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      this.gesture?.take(this.rows.escape, noFacts, e);
      this.end(true);
    } else {
      this.gesture?.hold(keyEvent(e), noFacts, e);
    }
  }
}

/** Draws a new shape of the active shape tool, in the gesture {@link CreateShapeHandler}. */
export class CreateShapeOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Draw Shape",
      toolpath   : "shape.create",
      description: "Drag out a new shape",
      undoflag   : UndoFlags.NO_UNDO,
      modal      : CreateShapeHandler,
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsVectorLayer(ctx);
  }
}

/** Drags out a new shape, then runs `shape.add`. */
export class CreateShapeHandler extends CodedGesture<CreateShapeOp> {
  protected readonly rows = {
    short : "create.move.short",
    drag  : "create.move.drag",
    commit: "create.release.add",
    none  : "create.release.none",
    cancel: "create.cancel",
    escape: "create.escape",
  };

  /** A gesture making a shape of `type` from the press at (x, y) in document pixels. */
  constructor(
    host?: ShapeGestureHost,
    e?: PointerEvent,
    x?: number,
    y?: number,
    private readonly type = 0
  ) {
    super(host, e, x, y);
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
export abstract class TableGesture<Op extends ToolOpAny> extends ShapeGesture<Op> {
  /** The table the gesture runs from when no canvas started it. */
  protected abstract readonly alone: GestureTable;
  /** The state once the drag is past `CLICK_DISTANCE`. */
  protected abstract readonly dragging: string;
  private _run: GestureRun | undefined;

  /** The command a release's row names, built from the release's facts and the preview. */
  protected abstract commandOf(command: string, facts: GestureFacts): ToolOp | undefined;

  start(ctx: ContextLike, how?: GestureStart) {
    super.start(ctx, how);
    this._run = this.gesture ?? new GestureRun(this.alone, -1);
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
    if (this.host && this.isOwn(e)) {
      this._own.follow(e);
      this._step("move", e, this.facts(e));
    }
  }

  on_pointerup(e: PointerEvent) {
    if (!this.host || !this.isOwn(e)) {
      return;
    }
    const facts = this.facts(e);
    const row = this._step("release", e, facts);
    const ctx = this.ctx!;
    const op = row?.command === undefined ? undefined : this.commandOf(row.command, facts);
    this.end();
    this.runAfter(ctx, op);
  }

  on_pointercancel(e: PointerEvent) {
    if (this.isOwn(e) && this._step("cancel", e, {})?.to === IDLE) {
      this.end(true);
    }
  }

  on_keydown(e: KeyboardEvent) {
    if (this._step(keyEvent(e), e, {})?.to === IDLE) {
      this.end(true);
    }
  }

  end(cancelled?: boolean) {
    this._run = undefined;
    super.end(cancelled);
  }
}

/** The command each row of `PICK_ROWS` may run, built from the release's facts and preview. */
const PICK_COMMANDS: Record<
  string,
  (gesture: PickDragHandler, facts: GestureFacts) => ToolOp | undefined
> = {
  "shape.select": ({ inputs }, facts) =>
    SelectShapesOp.of(
      [inputs.shape.getValue()],
      facts["pointer.shift"] ? SelectModes.TOGGLE : SelectModes.SET
    ),
  // the row's handler has just set the preview to the release point
  "shape.translate": ({ host }) => {
    const p = host?.shapePreview;
    return p?.kind === "move" ? TranslateShapesOp.of(p.ids, p.dx, p.dy) : undefined;
  },
};

/** Selects the shape `shape` or moves it, in the gesture {@link PickDragHandler}. */
export class PickDragOp extends ToolOp<{ shape: IntProperty }, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Select or Move",
      toolpath   : "shape.pick_drag",
      description: "Select a shape, or drag to move it",
      undoflag   : UndoFlags.NO_UNDO,
      modal      : PickDragHandler,
      inputs     : { shape: new IntProperty(-1).ignoreLastValue() },
      outputs    : {},
    };
  }

  /** The op for a press on the shape `id`. */
  static of(id: number) {
    const op = new PickDragOp();
    op.inputs.shape.setValue(id);
    return op;
  }

  static canRun(ctx: ContextLike, toolop?: PickDragOp): CanRunResult {
    if (!toolop) {
      return true;
    }
    const found = layerOfShapes(docOf(ctx), [toolop.inputs.shape.getValue()]);
    return "reason" in found ? found : true;
  }
}

/**
 * A press on a shape. A release within `CLICK_DISTANCE` selects it, with Shift to toggle;
 * a drag moves the selection when the shape is in it, and the shape alone when not. Each
 * event is decided by the first row of `PICK_ROWS` that matches it.
 */
export class PickDragHandler extends TableGesture<PickDragOp> {
  protected readonly alone = PICK_ALONE;
  protected readonly dragging = MOVING;
  private _ids: number[] = [];

  protected preview(x: number, y: number) {
    if (this._ids.length === 0) {
      const doc = docOf(this.ctx!);
      const pressed = this.inputs.shape.getValue();
      const selected = doc.selection.includes(pressed);
      this._ids = selected ? doc.selectedShapes.map((shape) => shape.id) : [pressed];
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

/** Selects the shapes a rectangle touches, in the gesture {@link BoxSelectHandler}. */
export class BoxSelectOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Box Select",
      toolpath   : "shape.box_select",
      description: "Drag a rectangle to select shapes",
      undoflag   : UndoFlags.NO_UNDO,
      modal      : BoxSelectHandler,
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsVectorLayer(ctx);
  }
}

/** Drags a rectangle over the active layer, then selects the shapes it touches. */
export class BoxSelectHandler extends CodedGesture<BoxSelectOp> {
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
