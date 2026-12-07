import { ToolOp, UndoFlags, type CanRunResult, type ContextLike } from "path.ux";
import type { Availability } from "path.ux/uxadapter";

import { readShapes, writeShapes } from "../core/clipboard";
import { shapeFromData, shapeToData } from "../model/shape";
import { VectorLayer } from "../model/layer";
import { DocOp, checkAgain } from "./op_base";
import { DeleteShapesOp, removeShapes } from "./shape_ops";
import { SHAPES, UNDO_STACK, terms } from "./written";
import {
  activeVector,
  docOf,
  editableSelection,
  inShapeMode,
  needsSelection,
  needsShapeMode,
  needsVectorLayer,
  notifyShapes,
} from "./shape_common";

/** The usable shapes in clipboard data: entries that are not shapes are dropped. */
function usableShapes(data: unknown[] | undefined): unknown[] {
  return (data ?? []).filter((entry) => shapeFromData(entry, -1) !== undefined);
}

const EMPTY_CLIPBOARD = "The clipboard holds no shapes.";

/** Puts the selected shapes on the clipboard. Not on the undo stack. */
export class CopyShapesOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Copy",
      toolpath   : "shape.copy",
      description: "Copy the selected shapes",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsShapeMode(ctx, () => needsSelection(ctx));
  }

  static readonly availability: Record<string, Availability> = {
    "shape.copy()": {
      requires: inShapeMode(editableSelection),
      writes  : [],
      outside : "the system clipboard",
    },
  };

  async exec(ctx: ContextLike) {
    checkAgain(this, needsSelection(ctx));
    await writeShapes(docOf(ctx).selectedShapes.map(shapeToData));
  }
}

/** Puts the selected shapes on the clipboard and deletes them. Undo puts them back. */
export class CutShapesOp extends DeleteShapesOp {
  static tooldef() {
    return {
      uiname     : "Cut",
      toolpath   : "shape.cut",
      description: "Copy the selected shapes and delete them",
      inputs     : {},
      outputs    : {},
    };
  }

  // canRun is DeleteShapesOp's
  static readonly availability: Record<string, Availability> = {
    "shape.cut()": {
      requires: inShapeMode(editableSelection),
      writes  : terms(SHAPES, UNDO_STACK),
      outside : "the system clipboard",
    },
  };

  async exec(ctx: ContextLike) {
    checkAgain(this, needsSelection(ctx));

    // a redo deletes again and leaves the clipboard alone
    if (this._ids === undefined) {
      await writeShapes(docOf(ctx).selectedShapes.map(shapeToData));
    }
    super.exec(ctx);
  }
}

/**
 * Adds the clipboard's shapes on top of the active vector layer and selects them. Its
 * `canRun` reads the clipboard, which is asynchronous, so it answers with a promise.
 */
export class PasteShapesOp extends DocOp {
  // read once, so a redo pastes the same shapes with the same ids
  private _data: unknown[] | undefined;
  private _ids: number[] | undefined;
  private _layer = -1;

  static tooldef() {
    return {
      uiname     : "Paste",
      toolpath   : "shape.paste",
      description: "Paste shapes from the clipboard",
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult | Promise<CanRunResult> {
    const result = needsVectorLayer(ctx);
    if (result !== true) {
      return result;
    }
    return readShapes().then((data) =>
      usableShapes(data).length > 0 ? true : { reason: EMPTY_CLIPBOARD }
    );
  }

  static readonly availability: Record<string, Availability> = {
    "shape.paste()": {
      opaque:
        "reads the system clipboard, which answers later and which other programs change, so no term holds whether it has shapes",
      writes: terms(SHAPES, UNDO_STACK),
    },
  };

  undoPreDoc() {}

  calcUndoMem() {
    return 64 + (this._data?.length ?? 0) * 256;
  }

  async exec(ctx: ContextLike) {
    checkAgain(this, needsVectorLayer(ctx));

    const data = (this._data ??= usableShapes(await readShapes()));
    if (data.length === 0) {
      checkAgain(this, { reason: EMPTY_CLIPBOARD });
    }

    const doc = docOf(ctx);
    const layer = activeVector(ctx);
    const ids = (this._ids ??= data.map(() => doc.newId()));
    this._layer = layer.id;

    data.forEach((entry, i) => {
      doc.reserveId(ids[i]);
      layer.insertShape(shapeFromData(entry, ids[i])!);
    });

    doc.setSelection(ids, ids[ids.length - 1]);
    notifyShapes(ctx);
  }

  undoDoc(ctx: ContextLike) {
    const layer = docOf(ctx).getLayer(this._layer);
    if (layer instanceof VectorLayer) {
      removeShapes(layer, this._ids ?? []);
    }
    notifyShapes(ctx);
  }
}
