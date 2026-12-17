import { ToolOp, UndoFlags } from "../path-controller/toolsys/toolop";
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
 * Pans and zooms a view with two pointers. The view follows the pointers' centroid, and zooms by
 * the change in their distance about that centroid, so the point under the fingers stays there.
 * Lifting either pointer ends it and keeps the view. Escape or a cancelled pointer puts the view
 * back. It changes only the view, so it is not on the undo stack.
 *
 * Started with two pointers already down, by `ToolStack.handOver` or with `start`.
 */
export class PinchViewOp extends ToolOp<{}, {}, ContextLike> {
  host: PinchHost | undefined;
  /**
   * The two pointers, the op's own first, at their latest positions in client pixels. Shared
   * with the caller, so a hand-over's updates during its gap reach the op.
   */
  pointers: HandedPointer[];

  private _start = { panX: 0, panY: 0, zoom: 1 };
  // the document point under the centroid at the start, and the pointers' distance then
  private _anchor: [number, number] = [0, 0];
  private _distance = 1;

  constructor(host?: PinchHost, pointers: HandedPointer[] = []) {
    super();
    this.host = host;
    this.pointers = pointers;
  }

  static tooldef() {
    return {
      uiname     : "Pinch",
      description: "Pan and zoom the view with two fingers",
      toolpath   : "panzoom.pinch",
      is_modal   : true,
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }

  /**
   * Starts a pinch of `host` with two pointers that are down and not held by another modal.
   * The first becomes the op's own pointer.
   */
  static start(ctx: ContextLike, host: PinchHost, pointers: HandedPointer[]) {
    const op = new PinchViewOp(host, pointers);
    op._pointerId = pointers[0].pointerId;
    op._pointerType = pointers[0].pointerType;
    op._extraPointerIds = pointers.slice(1).map((p) => p.pointerId);
    return ctx.toolstack.execTool(ctx, op);
  }

  /**
   * For a modal op's `on_extrapointerdown`: when the op's own pointer and `e` are both touch,
   * ends `op` as cancelled and hands both to a pinch of `host`. `own` is where the op's pointer
   * was last seen, in client pixels. Answers whether `e` was claimed.
   */
  static claimSecondTouch(
    op: ToolOpAny,
    own: { x: number; y: number },
    e: PointerEvent,
    host: PinchHost | undefined
  ): boolean {
    const ctx = op.modal_ctx as ContextLike | undefined;
    const ownId = op._pointerId;
    if (!ctx || !host || ownId === undefined) {
      return false;
    }
    if (op._pointerType !== "touch" || e.pointerType !== "touch") {
      return false;
    }
    const pointers: HandedPointer[] = [
      { pointerId: ownId, pointerType: "touch", x: own.x, y: own.y },
      { pointerId: e.pointerId, pointerType: "touch", x: e.clientX, y: e.clientY },
    ];
    // ContextLike's toolstack interface does not declare handOver
    const stack = ctx.toolstack as unknown as ToolStack;
    stack.handOver(ctx, op, new PinchViewOp(host, pointers), pointers).catch((err: unknown) => {
      console.error(err);
    });
    return true;
  }

  modalStart(ctx: ContextLike) {
    const host = this.host;
    if (host !== undefined && this.pointers.length >= 2) {
      this._start = host.getView();
      const { center, distance } = this._measure();
      const { panX, panY, zoom } = this._start;
      this._anchor = [(center[0] - panX) / zoom, (center[1] - panY) / zoom];
      this._distance = Math.max(distance, 1);
    }
    return super.modalStart(ctx);
  }

  on_pointermove(e: PointerEvent) {
    this._follow(e);
  }

  on_extrapointermove(e: PointerEvent) {
    this._follow(e);
  }

  on_pointerup(e: PointerEvent) {
    this.modalEnd(e.type === "pointercancel");
  }

  on_extrapointerup(e: PointerEvent) {
    this.on_pointerup(e);
  }

  on_pointercancel(_e: PointerEvent) {
    this.modalEnd(true);
  }

  /** A third pointer is left to the page. */
  on_extrapointerdown(_e: PointerEvent) {
    return false;
  }

  on_keydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      this.modalEnd(true);
    }
  }

  modalEnd(wasCancelled?: boolean) {
    const start = this._start;
    if (wasCancelled && this.host) {
      this.host.setView(start.panX, start.panY, start.zoom);
    }
    this.host = undefined;
    super.modalEnd(wasCancelled);
  }

  // the centroid in the view's pixels, and the distance between the two pointers
  private _measure() {
    const host = this.host;
    const points = this.pointers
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
    const pointer = this.pointers.find((p) => p.pointerId === e.pointerId);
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
