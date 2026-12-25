import {
  PinchViewHandler,
  PinchViewOp,
  reportIfRefused,
  ToolHandler,
  type ContextLike,
  type HandedPointer,
  type PinchHost,
  type ToolOp,
  type ToolStack,
} from "path.ux";

// a second finger during a one-finger gesture: the gesture is withdrawn and both fingers pinch
// the view (stage 5, D2)

/** Where a gesture's own pointer was last seen, in client pixels. */
export class OwnPointer {
  x = 0;
  y = 0;

  /** Notes the position of `e`, the press or a move of the gesture's own pointer. */
  follow(e: { clientX: number; clientY: number } | undefined) {
    if (e) {
      this.x = e.clientX;
      this.y = e.clientY;
    }
  }
}

/** A host that a canvas gesture can hand its pointers to for a pinch of the view. */
export interface PinchSource {
  /** The canvas's view as a pinch moves it. */
  pinchHost?(): PinchHost;
}

/**
 * Claims the second pointer `e` of the gesture `from` when both are touch: `withdraw` records the
 * gesture's cancel, the gesture ends as cancelled with nothing committed, and both fingers then pinch
 * the canvas's view. A pen or a mouse pointer is never claimed, so a palm resting beside a pen
 * leaves the stroke alone and the press is held as before (F24).
 */
export function claimSecondTouch(
  from: ToolOp | ToolHandler<ToolOp>,
  own: OwnPointer,
  e: PointerEvent,
  source: PinchSource | undefined,
  withdraw: () => void
): boolean {
  // until stage 4 of the tool handlers plan `from` may be an op with `is_modal`
  const ctx = (from instanceof ToolHandler ? from.ctx : from.modal_ctx) as ContextLike | undefined;
  const { id, type } =
    from instanceof ToolHandler
      ? (from.ownPointer ?? {})
      : { id: from._pointerId, type: from._pointerType };
  const host = source?.pinchHost?.();
  if (!ctx || !host || id === undefined) {
    return false;
  }
  if (type !== "touch" || e.pointerType !== "touch") {
    return false;
  }

  withdraw();
  const pointers: HandedPointer[] = [
    { pointerId: id, pointerType: "touch", x: own.x, y: own.y },
    { pointerId: e.pointerId, pointerType: "touch", x: e.clientX, y: e.clientY },
  ];
  // the paint app's toolstack is always a ToolStack, and ContextLike's IToolStack lacks handOver
  const stack = ctx.toolstack as unknown as ToolStack;
  const handler = new PinchViewHandler(host);
  stack.handOver(ctx, from, new PinchViewOp(), handler, pointers).catch((err: unknown) => {
    if (!reportIfRefused(err, ctx)) {
      console.error(err);
    }
  });
  return true;
}
