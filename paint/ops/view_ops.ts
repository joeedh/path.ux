import {
  BoolProperty,
  FloatProperty,
  IntProperty,
  ToolOp,
  UndoFlags,
  type CanRunResult,
  type ContextLike,
  type PropertySlots,
} from "path.ux";
import type { Availability } from "path.ux/uxadapter";

import {
  all,
  fact,
  IDLE,
  keyEvent,
  noFacts,
  startGesture,
  type GesturePress,
  type GestureRow,
  type GestureRun,
} from "../core/gestures";
import { checkAgain, paintCtx } from "./op_base";
import { VIEW } from "./written";
import { claimSecondTouch, OwnPointer, type PinchSource } from "./pinch";

/** What the view commands need from a canvas editor. */
export interface ViewHost extends PinchSource {
  /** The view's pan in CSS pixels and its zoom. */
  getView(): { panX: number; panY: number; zoom: number };
  setView(panX: number, panY: number, zoom: number): void;
  /** Zooms by one step in or out about a point in the view, or its centre. */
  zoomStep(dir: number, center?: [number, number]): void;
  fitView(): void;
  actualSize(): void;
  /** Makes this the canvas in use, as a view command that acted on it does. */
  markInUse?(): void;
}

function viewOf(ctx: ContextLike): ViewHost | undefined {
  return paintCtx(ctx).canvas;
}

function needsCanvas(ctx: ContextLike): CanRunResult {
  return viewOf(ctx) ? true : { reason: "There is no canvas to change the view of." };
}

/** Why the model holds no precondition for a view command. */
// each acts on one canvas, the input's own, and moves its view: zoom about a point moves the pan
const VIEW_OPAQUE: Availability = {
  opaque:
    "reads ctx.canvas, the canvas in use (the last pressed, wheeled or keyed over), which no term holds; with that canvas closed, the editor the library counts as current, which still names a closed editor when no canvas is open",
  writes: VIEW,
};

/** The canvas a view command acts on; refuses when there is none. */
function viewFor(op: ToolOp, ctx: ContextLike): ViewHost {
  checkAgain(op, needsCanvas(ctx));
  const host = viewOf(ctx)!;
  host.markInUse?.();
  return host;
}

/**
 * The base of the commands that change only a canvas's view. A save writes the view, but the
 * unsaved flag does not protect it (F23), so `PaintToolStack` does not mark the document edited
 * for a tool that carries this marker.
 */
export abstract class ViewOp<Inputs extends PropertySlots = {}> extends ToolOp<
  Inputs,
  {},
  ContextLike
> {
  static readonly changesOnlyTheView: boolean = true;
}

/** The view commands share these settings: none is on the undo stack. */
function viewDef(toolpath: string, uiname: string, description: string) {
  return { toolpath, uiname, description, undoflag: UndoFlags.NO_UNDO, outputs: {} };
}

/**
 * Zooms one canvas in (`dir` 1) or out (`dir` -1) by a step, about the view's centre or,
 * with `atPoint`, about the view point `x`, `y` in CSS pixels (the pointer, for the wheel).
 */
export class ViewZoomOp extends ViewOp<{
  dir: IntProperty;
  atPoint: BoolProperty;
  x: FloatProperty;
  y: FloatProperty;
}> {
  /** The canvas a wheel turned over, which need not be the one the context names. Held only until the op runs. */
  host: ViewHost | undefined;

  static tooldef() {
    return {
      ...viewDef("view.zoom", "Zoom", "Zoom the view in or out"),
      inputs: {
        dir    : new IntProperty(1).ignoreLastValue(),
        atPoint: new BoolProperty(false).ignoreLastValue(),
        x      : new FloatProperty(0).ignoreLastValue(),
        y      : new FloatProperty(0).ignoreLastValue(),
      },
    };
  }

  /** A zoom by one step about a point of `host`'s view, or of the context's canvas without one. */
  static about(dir: number, x: number, y: number, host?: ViewHost) {
    const op = new ViewZoomOp();
    op.host = host;
    op.inputs.dir.setValue(dir);
    op.inputs.atPoint.setValue(true);
    op.inputs.x.setValue(x);
    op.inputs.y.setValue(y);
    return op;
  }

  static canRun(ctx: ContextLike, toolop?: ViewZoomOp): CanRunResult {
    return toolop?.host ? true : needsCanvas(ctx);
  }

  static readonly availability: Record<string, Availability> = {
    "view.zoom(dir=1)" : VIEW_OPAQUE,
    "view.zoom(dir=-1)": VIEW_OPAQUE,
  };

  exec(ctx: ContextLike) {
    const { dir, atPoint, x, y } = this.getInputs();
    const host = this.host ?? viewFor(this, ctx);
    this.host = undefined;
    host.markInUse?.();
    host.zoomStep(dir, atPoint ? [x, y] : undefined);
  }
}

/** Fits the whole document in one canvas. */
export class ViewFitOp extends ViewOp {
  static tooldef() {
    return { ...viewDef("view.fit", "Fit", "Fit the whole picture in the view"), inputs: {} };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsCanvas(ctx);
  }

  static readonly availability: Record<string, Availability> = {
    "view.fit()": VIEW_OPAQUE,
  };

  exec(ctx: ContextLike) {
    viewFor(this, ctx).fitView();
  }
}

/** Shows one document pixel per CSS pixel in one canvas. */
export class ViewActualSizeOp extends ViewOp {
  static tooldef() {
    return {
      ...viewDef("view.actual_size", "Actual Size", "Show the picture at 100%"),
      inputs: {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsCanvas(ctx);
  }

  static readonly availability: Record<string, Availability> = {
    "view.actual_size()": VIEW_OPAQUE,
  };

  exec(ctx: ContextLike) {
    viewFor(this, ctx).actualSize();
  }
}

/** The state of a canvas's machine while a pan runs. */
export const PANNING = "panning";

/**
 * The rows every mode's machine starts with. The canvas turns a middle press, or a left press
 * with Space held, into a pan before the mode sees it (canvas_editor.ts onViewPointerDown), and
 * the pan then takes the rest.
 */
export const PAN_ROWS: readonly GestureRow[] = [
  {
    name: "pan.press",
    from: IDLE,
    on  : "press",
    to  : PANNING,
    when: {
      any: [
        fact("pointer.button", "middle"),
        all(fact("pointer.button", "left"), fact("pointer.space", true)),
      ],
    },
  },
  { name: "pan.move", from: PANNING, on: "move", to: PANNING, does: "pan.move" },
  { name: "pan.release", from: PANNING, on: "release", to: IDLE },
  {
    name    : "pan.cancel",
    from    : PANNING,
    on      : "cancel",
    to      : IDLE,
    does    : "pan.restore",
    restores: true,
  },
  {
    name    : "pan.escape",
    from    : PANNING,
    on      : "key:Escape",
    to      : IDLE,
    does    : "pan.restore",
    restores: true,
  },
];

/**
 * Drags one canvas's view. Escape puts the view back where it was. Every other key is
 * ignored, since the library's default would end the drag on the first repeat of Space.
 */
export class ViewPanOp extends ViewOp {
  host: ViewHost | undefined;
  /** The press that started the op, set by the canvas, and the run it began once started. */
  press: GesturePress | undefined;
  gesture: GestureRun | undefined;

  private _start: { panX: number; panY: number; zoom: number } | undefined;
  private _lastX = 0;
  private _lastY = 0;
  private readonly _own = new OwnPointer();

  static tooldef() {
    return {
      ...viewDef("view.pan", "Pan", "Drag the view"),
      is_modal: true,
      inputs  : {},
    };
  }

  /** A pan started from a press has its canvas; one started by toolpath needs a canvas to pan. */
  static canRun(ctx: ContextLike, toolop?: ViewPanOp): CanRunResult {
    return toolop?.host ? true : needsCanvas(ctx);
  }

  modalStart(ctx: ContextLike) {
    checkAgain(this, ViewPanOp.canRun(ctx, this));
    this.host ??= viewOf(ctx);
    this._start ??= this.host!.getView();
    this.gesture = startGesture(this.press);
    return super.modalStart(ctx);
  }

  /** A pan of `host` from the press `e`. */
  static fromEvent(host: ViewHost, e: PointerEvent): ViewPanOp {
    const op = new ViewPanOp();
    op.host = host;
    op._start = host.getView();
    op._lastX = e.clientX;
    op._lastY = e.clientY;
    op._own.follow(e);
    return op;
  }

  on_pointermove(e: PointerEvent) {
    const host = this.host;
    if (!host || !this._ownPointer(e)) {
      return;
    }

    this._own.follow(e);
    this.gesture?.take("pan.move", noFacts, e);
    const view = host.getView();
    host.setView(
      view.panX + e.clientX - this._lastX,
      view.panY + e.clientY - this._lastY,
      view.zoom
    );
    this._lastX = e.clientX;
    this._lastY = e.clientY;
  }

  on_pointerup(e: PointerEvent) {
    if (this._ownPointer(e)) {
      this.gesture?.take("pan.release", noFacts, e);
      this.modalEnd(false);
    }
  }

  on_pointercancel(e: PointerEvent) {
    if (this._ownPointer(e)) {
      this.gesture?.take("pan.cancel", noFacts, e);
      this.modalEnd(true);
    }
  }

  /** A second touch ends the pan with the view put back, and pinches it instead. */
  on_extrapointerdown(e: PointerEvent) {
    return claimSecondTouch(this, this._own, e, this.host, () =>
      this.gesture?.take("pan.cancel", noFacts, e)
    );
  }

  on_keydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      this.gesture?.take("pan.escape", noFacts, e);
      this.modalEnd(true);
    } else {
      this.gesture?.hold(keyEvent(e), noFacts, e);
    }
  }

  on_keyup(_e: KeyboardEvent) {}

  modalEnd(wasCancelled?: boolean) {
    this.gesture = this.press = undefined;
    const start = this._start;
    if (wasCancelled && this.host && start) {
      this.host.setView(start.panX, start.panY, start.zoom);
    }

    this.host = undefined;
    super.modalEnd(wasCancelled);
  }

  private _ownPointer(e: PointerEvent) {
    return this._pointerId === undefined || e.pointerId === this._pointerId;
  }
}
