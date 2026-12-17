import {
  PinchViewOp,
  reportIfRefused,
  type ContextLike,
  type HandedPointer,
  type PinchHost,
  type ToolOp,
  type ToolStack,
} from "path.ux";

// a second finger during a one-finger gesture: the gesture is withdrawn and both fingers pinch
// the view (stage 5, D2)

/** Where an op's own pointer was last seen, in client pixels. */
export class OwnPointer {
  x = 0;
  y = 0;

  /** Notes the position of `e`, the press or a move of the op's own pointer. */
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
 * Claims the second pointer `e` of the modal `op` when both are touch: `withdraw` records the
 * gesture's cancel, the op ends as cancelled with nothing committed, and both fingers then pinch
 * the canvas's view. A pen or a mouse pointer is never claimed, so a palm resting beside a pen
 * leaves the stroke alone and the press is held as before (F24).
 */
export function claimSecondTouch(
  op: ToolOp,
  own: OwnPointer,
  e: PointerEvent,
  source: PinchSource | undefined,
  withdraw: () => void
): boolean {
  const ctx = op.modal_ctx as ContextLike | undefined;
  const host = source?.pinchHost?.();
  const ownId = op._pointerId;
  if (!ctx || !host || ownId === undefined) {
    return false;
  }
  if (op._pointerType !== "touch" || e.pointerType !== "touch") {
    return false;
  }

  withdraw();
  const pointers: HandedPointer[] = [
    { pointerId: ownId, pointerType: "touch", x: own.x, y: own.y },
    { pointerId: e.pointerId, pointerType: "touch", x: e.clientX, y: e.clientY },
  ];
  // the paint app's toolstack is always a ToolStack, and ContextLike's IToolStack lacks handOver
  const stack = ctx.toolstack as unknown as ToolStack;
  stack.handOver(ctx, op, new PinchViewOp(host, pointers), pointers).catch((err: unknown) => {
    if (!reportIfRefused(err, ctx)) {
      console.error(err);
    }
  });
  return true;
}
