import { ToolOp, ToolRefusedError, UndoFlags } from "../path-controller/toolsys/toolop";
import {
  ToolHandler,
  type AnyToolHandler,
  type GestureStart,
} from "../path-controller/toolsys/toolhandler";
import type { ContextLike, ToolOpAny } from "../path-controller/controller/controller_abstract";
import type { HandedPointer } from "../path-controller/util/extra_pointers";
import type { ToolStack } from "../path-controller/toolsys/toolstack";

export type { HandedPointer } from "../path-controller/util/extra_pointers";

/** What a two-finger pinch needs from the view it moves. */
export interface PinchHost {
  /** The view's pan, in the view's own pixels, and its zoom. */
  getView(): { panX: number; panY: number; zoom: number };
  /** Sets the view. A host may clamp the zoom; the pinch reads the view back. */
  setView(panX: number, panY: number, zoom: number): void;
  /** Turns a client point into the view's own pixels. Without it, client pixels are used. */
  clientToView?(x: number, y: number): [number, number];
}

/**
 * Pans and zooms a view with two pointers, in the gesture {@link PinchViewHandler}. It changes only
 * the view, so it is not on the undo stack.
 *
 * Started with two pointers already down, by `ToolStack.handOver` or with `start`.
 */
export class PinchViewOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Pinch",
      description: "Pan and zoom the view with two fingers",
      toolpath   : "panzoom.pinch",
      modal      : PinchViewHandler,
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }

  /**
   * Starts a pinch of `host` with two pointers that are down and not held by another modal.
   * The first becomes the gesture's own pointer.
   */
  static start(ctx: ContextLike, host: PinchHost, pointers: HandedPointer[]) {
    const handler = new PinchViewHandler(host);
    return ctx.toolstack.execTool(ctx, new PinchViewOp(), undefined, { handler, pointers });
  }

  /**
   * For a gesture's `on_extrapointerdown`: when the gesture's own pointer and `e` are both touch,
   * ends `from` as cancelled and hands both to a pinch of `host`. `own` is where the gesture's
   * pointer was last seen, in client pixels. Answers whether `e` was claimed.
   */
  static claimSecondTouch(
    from: ToolOpAny | AnyToolHandler,
    own: { x: number; y: number },
    e: PointerEvent,
    host: PinchHost | undefined
  ): boolean {
    const { ctx, id, type } = gesturePointer(from);
    if (!ctx || !host || id === undefined) {
      return false;
    }
    if (type !== "touch" || e.pointerType !== "touch") {
      return false;
    }
    const pointers: HandedPointer[] = [
      { pointerId: id, pointerType: "touch", x: own.x, y: own.y },
      { pointerId: e.pointerId, pointerType: "touch", x: e.clientX, y: e.clientY },
    ];
    // ContextLike's toolstack interface does not declare handOver
    const stack = ctx.toolstack as unknown as ToolStack;
    stack
      .handOver(ctx, from, new PinchViewOp(), new PinchViewHandler(host), pointers)
      .catch((err: unknown) => {
        console.error(err);
      });
    return true;
  }
}

/** The context and the own pointer of a gesture, run by a handler or by an op with `is_modal`. */
function gesturePointer(from: ToolOpAny | AnyToolHandler): {
  ctx: ContextLike | undefined;
  id: number | undefined;
  type: string | undefined;
} {
  if (from instanceof ToolHandler) {
    return { ctx: from.ctx, id: from.ownPointer?.id, type: from.ownPointer?.type };
  }
  return { ctx: from.modal_ctx, id: from._pointerId, type: from._pointerType };
}

/**
 * The gesture of {@link PinchViewOp}. The view follows the pointers' centroid, and zooms by the
 * change in their distance about that centroid, so the point under the fingers stays there.
 * Lifting either pointer ends it and keeps the view. Escape or a cancelled pointer puts the view
 * back.
 */
export class PinchViewHandler extends ToolHandler<PinchViewOp> {
  host: PinchHost | undefined;

  // the two pointers, the gesture's own first, at their latest positions in client pixels
  private _fingers: HandedPointer[] = [];
  private _start = { panX: 0, panY: 0, zoom: 1 };
  // the document point under the centroid at the start, and the pointers' distance then
  private _anchor: [number, number] = [0, 0];
  private _distance = 1;

  constructor(host?: PinchHost) {
    super();
    this.host = host;
  }

  override start(ctx: ContextLike, how?: GestureStart) {
    const host = this.host;
    // shared with a hand-over, which moves them until the pinch takes the pointers
    this._fingers = how?.pointers ?? [];
    if (host === undefined || this._fingers.length < 2) {
      throw new ToolRefusedError("A pinch starts from two fingers on a view", this.op);
    }

    this._start = host.getView();
    const { center, distance } = this._measure();
    const { panX, panY, zoom } = this._start;
    this._anchor = [(center[0] - panX) / zoom, (center[1] - panY) / zoom];
    this._distance = Math.max(distance, 1);
    super.start(ctx, how);
  }

  on_pointermove(e: PointerEvent) {
    this._follow(e);
  }

  on_extrapointermove(e: PointerEvent) {
    this._follow(e);
  }

  on_pointerup(e: PointerEvent) {
    this.end(e.type === "pointercancel");
  }

  on_extrapointerup(e: PointerEvent) {
    this.on_pointerup(e);
  }

  on_pointercancel(_e: PointerEvent) {
    this.end(true);
  }

  /** A third pointer is left to the page. */
  on_extrapointerdown(_e: PointerEvent) {
    return false;
  }

  override on_keydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      this.end(true);
    }
  }

  override end(cancelled?: boolean) {
    const start = this._start;
    if (cancelled && this.running) {
      this.host?.setView(start.panX, start.panY, start.zoom);
    }
    this.host = undefined;
    super.end(cancelled);
  }

  // the centroid in the view's pixels, and the distance between the two pointers
  private _measure() {
    const host = this.host;
    const points = this._fingers
      .slice(0, 2)
      .map((p) => host?.clientToView?.(p.x, p.y) ?? ([p.x, p.y] as [number, number]));
    const [a, b] = points;
    return {
      center  : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number],
      distance: Math.hypot(a[0] - b[0], a[1] - b[1]),
    };
  }

  private _follow(e: PointerEvent) {
    const host = this.host;
    const pointer = this._fingers.find((p) => p.pointerId === e.pointerId);
    if (host === undefined || pointer === undefined) {
      return;
    }
    pointer.x = e.clientX;
    pointer.y = e.clientY;

    const { center, distance } = this._measure();
    const zoom = (this._start.zoom * distance) / this._distance;
    const [ax, ay] = this._anchor;
    host.setView(center[0] - ax * zoom, center[1] - ay * zoom, zoom);

    // a host that clamped the zoom gets the pan that keeps the anchor under the centroid
    const set = host.getView();
    if (set.zoom !== zoom) {
      host.setView(center[0] - ax * set.zoom, center[1] - ay * set.zoom, set.zoom);
    }
  }
}
ToolOp.register(PinchViewOp as unknown as Parameters<typeof ToolOp.register>[0]);
