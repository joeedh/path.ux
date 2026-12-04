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

/** The context an app op receives: the library's, plus the paint context's members. */
export type PaintCtx = ContextLike & {
  doc: PaintDocument;
  tools: ToolSettings;
  canvas: CanvasEditor | undefined;
};

/** Reads a context as the paint app's. */
export function paintCtx(ctx: unknown): PaintCtx {
  return ctx as PaintCtx;
}

interface SelectionState {
  activeLayer: number;
  selection: number[];
  activeShape: number;
}

/**
 * The base of every op that changes the document. It saves the active layer and the shape
 * selection before the op runs and restores them on undo; a subclass undoes its own change in
 * `undoDoc`, which runs first.
 */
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

export abstract class DocOp<
  Inputs extends PropertySlots = {},
  Outputs extends PropertySlots = {},
> extends ToolOp<Inputs, Outputs, ContextLike> {
  private _savedSelection: SelectionState | undefined;

  undoPre(ctx: ContextLike) {
    const doc = paintCtx(ctx).doc;
    this._savedSelection = {
      activeLayer: doc.activeLayer,
      selection  : doc.selection.slice(),
      activeShape: doc.activeShape,
    };
    this.undoPreDoc(ctx);
  }

  undo(ctx: ContextLike) {
    this.undoDoc(ctx);

    const saved = this._savedSelection;
    if (saved) {
      const doc = paintCtx(ctx).doc;
      doc.setActiveLayer(saved.activeLayer);
      doc.setSelection(saved.selection, saved.activeShape);
    }
  }

  /** Saves what the subclass needs to undo its change. */
  abstract undoPreDoc(ctx: ContextLike): void;

  /** Undoes the subclass's change. */
  abstract undoDoc(ctx: ContextLike): void;
}
