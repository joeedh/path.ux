import {
  ToolOp,
  ToolRefusedError,
  type CanRunResult,
  type ContextLike,
  type PropertySlots,
} from "path.ux";

import type { PaintDocument } from "../model/document";
import type { ToolSettings } from "../model/toolsettings";
import type { CanvasEditor } from "../editors/canvas/canvas_editor";
import type { UserSettings } from "../core/settings";

/** The context an app op receives: the library's, plus the paint context's members. */
export type PaintCtx = ContextLike & {
  doc: PaintDocument;
  tools: ToolSettings;
  settings: UserSettings;
  canvas: CanvasEditor | undefined;
  state?: { currentFileRef: unknown };
};

/** Reads a context as the paint app's. */
export function paintCtx(ctx: unknown): PaintCtx {
  return ctx as PaintCtx;
}

/** The active layer and the shape selection, as an undo step began with them. */
export interface SelectionState {
  readonly activeLayer: number;
  readonly selection: readonly number[];
  readonly activeShape: number;
}

/** The document's active layer and shape selection now. */
export function selectionOf(doc: PaintDocument): SelectionState {
  return {
    activeLayer: doc.activeLayer,
    selection  : doc.selection.slice(),
    activeShape: doc.activeShape,
  };
}

/** Puts back an active layer and a selection that `selectionOf` read. */
export function restoreSelection(ctx: ContextLike, state: SelectionState) {
  const doc = paintCtx(ctx).doc;
  doc.setActiveLayer(state.activeLayer);
  doc.setSelection(state.selection, state.activeShape);
  ctx.api.notifyChange();
}

/**
 * Throws a refusal when `result` is one. An op's `exec` passes its own `canRun` through this,
 * so a run that skipped the check is refused for the same reason.
 */
export function checkAgain(op: ToolOp, result: CanRunResult): void {
  if (result === true) {
    return;
  }
  const reason = result === false ? "This command cannot run now." : result.reason;
  throw new ToolRefusedError(reason, op);
}

/**
 * The base of every op that changes the document. It saves the active layer and the shape
 * selection before the op runs and restores them on undo; a subclass undoes its own change in
 * `undoDoc`, which runs first. A redo starts from them again, since selecting is no undo step
 * and may have changed them since the undo (F16).
 */
export abstract class DocOp<
  Inputs extends PropertySlots = {},
  Outputs extends PropertySlots = {},
> extends ToolOp<Inputs, Outputs, ContextLike> {
  private _savedSelection: SelectionState | undefined;

  undoPre(ctx: ContextLike) {
    const doc = paintCtx(ctx).doc;
    this._savedSelection = selectionOf(doc);
    this.undoPreDoc(ctx);
  }

  undo(ctx: ContextLike) {
    this.undoDoc(ctx);
    this.restoreBegun(ctx);
  }

  redo(ctx: ContextLike) {
    this.restoreBegun(ctx);
    return super.redo(ctx);
  }

  /** Puts back the active layer and the selection this op began with. */
  protected restoreBegun(ctx: ContextLike) {
    if (this._savedSelection) {
      restoreSelection(ctx, this._savedSelection);
    }
  }

  /** Saves what the subclass needs to undo its change. */
  abstract undoPreDoc(ctx: ContextLike): void;

  /** Undoes the subclass's change. */
  abstract undoDoc(ctx: ContextLike): void;
}
