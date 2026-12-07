import { ToolStack, type ContextLike } from "path.ux";

import {
  DocOp,
  paintCtx,
  restoreSelection,
  selectionOf,
  type SelectionState,
} from "../ops/op_base";

type StepOf = Parameters<ToolStack["execTool"]>[1];

// the steps already taught to keep what they began with
const taught = new WeakSet<object>();

/**
 * Makes a step that is no `DocOp` keep the selection it began with, as a `DocOp` does (F16): its
 * undo puts it back and its redo starts from it. Its own phases do it, since they run under the
 * stack's lock, so two undos or redos queued together each find their own step.
 */
function keepBegun(op: StepOf) {
  if (op instanceof DocOp || taught.has(op)) {
    return;
  }
  taught.add(op);
  let begun: SelectionState | undefined;
  const { undoPre, undo, redo } = op;
  op.undoPre = (ctx: ContextLike) => {
    begun ??= selectionOf(paintCtx(ctx).doc);
    return undoPre.call(op, ctx);
  };
  op.undo = async (ctx: ContextLike) => {
    await undo.call(op, ctx);
    if (begun) {
      restoreSelection(ctx, begun);
    }
  };
  op.redo = async (ctx: ContextLike) => {
    if (begun) {
      restoreSelection(ctx, begun);
    }
    await redo.call(op, ctx);
  };
}

/**
 * The app's toolstack. Every command attempt (a tool run, an undo, a redo or a rerun) first calls
 * `onAttempt`, which clears the refusal the status line shows; a refused attempt then sets its own
 * reason again through the refusal reporter. A bound control's edit, which goes through
 * `foldOrExec`, is not an attempt the status line speaks of.
 *
 * Selecting is no undo step (F16), so every step's undo puts back the active layer and the
 * selection it began with, and its redo starts from them. A `DocOp` does that itself. Any other
 * step (a bound control's edit, for one) is taught to by `keepBegun` when it runs.
 */
export class PaintToolStack extends ToolStack {
  // set after construction: Array methods build instances of this class with no arguments
  onAttempt: (() => void) | undefined;

  override execTool(...args: Parameters<ToolStack["execTool"]>) {
    this.onAttempt?.();
    keepBegun(args[1]);
    return super.execTool(...args);
  }

  override foldOrExec(...args: Parameters<ToolStack["foldOrExec"]>) {
    keepBegun(args[1]);
    return super.foldOrExec(...args);
  }

  override execOrRedo(...args: Parameters<ToolStack["execOrRedo"]>) {
    this.onAttempt?.();
    keepBegun(args[1]);
    return super.execOrRedo(...args);
  }

  override undo() {
    this.onAttempt?.();
    return super.undo();
  }

  override redo() {
    this.onAttempt?.();
    return super.redo();
  }

  override rerun(...args: Parameters<ToolStack["rerun"]>) {
    this.onAttempt?.();
    return super.rerun(...args);
  }
}
