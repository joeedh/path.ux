import { EnumProperty, IntProperty, type CanRunResult, type ContextLike } from "path.ux";
import type { Availability, PathPreds } from "path.ux/uxadapter";

import type { PaintDocument } from "../model/document";
import { LayerTypes, RasterLayer, VectorLayer, type Layer } from "../model/layer";
import type { Shape } from "../model/shape";
import { TileStore } from "../brush/tiles";
import { DocOp, checkAgain, paintCtx } from "./op_base";

function docOf(ctx: ContextLike): PaintDocument {
  return paintCtx(ctx).doc;
}

function indexOf(doc: PaintDocument, id: number) {
  return doc.layers.findIndex((layer) => layer.id === id);
}

function removeLayer(doc: PaintDocument, id: number) {
  const i = indexOf(doc, id);
  if (i >= 0) {
    doc.layers.splice(i, 1);
  }
}

/** Refuses when the document has no active layer. */
function needsActive(ctx: ContextLike): CanRunResult {
  return docOf(ctx).active ? true : { reason: "There is no active layer." };
}

/** `needsActive` lets a command run: the active layer's id names a layer of the document. */
const hasActive = (p: PathPreds) => p.memberOf("doc.activeLayer", "doc.layers");

/** A layer list or the active layer changed, so every watcher looks again. */
function notifyLayers(ctx: ContextLike) {
  ctx.api.notifyChange();
}

/** Adds a layer above the active one and makes it active. A redo makes the same id again. */
export class AddLayerOp extends DocOp<{ type: EnumProperty }> {
  private _id: number | undefined;

  static tooldef() {
    return {
      uiname     : "New Layer",
      toolpath   : "layer.add",
      description: "Add a layer above the active one",
      inputs: {
        type: new EnumProperty(LayerTypes.RASTER, LayerTypes).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  undoPreDoc() {}

  calcUndoMem() {
    return 64;
  }

  exec(ctx: ContextLike) {
    const doc = docOf(ctx);
    const layer =
      this.inputs.type.getValue() === LayerTypes.VECTOR
        ? doc.makeVectorLayer(this._id)
        : doc.makeRasterLayer(this._id);
    this._id = layer.id;
    layer.name = `Layer ${layer.id}`;

    const above = indexOf(doc, doc.activeLayer);
    doc.layers.splice(above + 1, 0, layer);
    doc.setActiveLayer(layer.id);
    notifyLayers(ctx);
  }

  undoDoc(ctx: ContextLike) {
    if (this._id !== undefined) {
      removeLayer(docOf(ctx), this._id);
      notifyLayers(ctx);
    }
  }
}

/** Deletes the active layer. Undo puts it back in its place. */
export class DeleteLayerOp extends DocOp {
  private _removed: { layer: Layer; index: number } | undefined;

  static tooldef() {
    return {
      uiname     : "Delete Layer",
      toolpath   : "layer.delete",
      description: "Delete the active layer",
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    const doc = docOf(ctx);
    if (doc.layers.length <= 1) {
      return { reason: "The last layer cannot be deleted." };
    }
    return needsActive(ctx);
  }

  static readonly availability: Record<string, Availability> = {
    "layer.delete()": { requires: (p) => p.and(p.atLeast("doc.layers", 2), hasActive(p)) },
  };

  undoPreDoc() {}

  calcUndoMem() {
    const layer = this._removed?.layer;
    return layer instanceof RasterLayer ? layer.pixels.length : 64;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, DeleteLayerOp.canRun(ctx));

    const doc = docOf(ctx);
    const index = indexOf(doc, doc.activeLayer);

    // the removed layer is out of the document, so holding it holds no live reference
    const [layer] = doc.layers.splice(index, 1);
    this._removed = { layer, index };

    const next = doc.layers[Math.min(index, doc.layers.length - 1)];
    doc.setActiveLayer(next.id);
    notifyLayers(ctx);
  }

  undoDoc(ctx: ContextLike) {
    const removed = this._removed;
    if (removed) {
      docOf(ctx).layers.splice(removed.index, 0, removed.layer);
      // the layer is back in the document, so the op no longer holds it; a redo removes it again
      this._removed = undefined;
      notifyLayers(ctx);
    }
  }
}

/**
 * Copies the active layer above itself and makes the copy active. A vector layer's shapes
 * get new ids, and a redo makes the same ones.
 */
export class DuplicateLayerOp extends DocOp {
  private _id: number | undefined;
  private _shapeIds: number[] | undefined;

  static tooldef() {
    return {
      uiname     : "Duplicate Layer",
      toolpath   : "layer.duplicate",
      description: "Copy the active layer above itself",
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsActive(ctx);
  }

  static readonly availability: Record<string, Availability> = {
    "layer.duplicate()": { requires: hasActive },
  };

  undoPreDoc() {}

  calcUndoMem() {
    return 64;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, DuplicateLayerOp.canRun(ctx));

    const doc = docOf(ctx);
    const source = doc.active!;

    const id = this._id ?? doc.newId();
    doc.reserveId(id);
    this._id = id;

    const copy = source.copy(id);
    copy.name = `${source.name} copy`;
    if (copy instanceof RasterLayer) {
      copy.markAllDirty(doc.width, doc.height);
    }
    if (copy instanceof VectorLayer) {
      const ids = (this._shapeIds ??= copy.shapes.map(() => doc.newId()));
      copy.shapes.forEach((shape, i) => {
        doc.reserveId(ids[i]);
        shape.id = ids[i];
      });
    }

    doc.layers.splice(indexOf(doc, source.id) + 1, 0, copy);
    doc.setActiveLayer(id);
    notifyLayers(ctx);
  }

  undoDoc(ctx: ContextLike) {
    if (this._id !== undefined) {
      removeLayer(docOf(ctx), this._id);
      notifyLayers(ctx);
    }
  }
}

/** Moves the active layer up (`dir` 1, towards the top) or down (`dir` -1). */
export class MoveLayerOp extends DocOp<{ dir: IntProperty }> {
  private _moved: { id: number; from: number } | undefined;

  static tooldef() {
    return {
      uiname     : "Move Layer",
      toolpath   : "layer.move",
      description: "Move the active layer up or down",
      inputs: {
        dir: new IntProperty(1).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike, toolop?: MoveLayerOp): CanRunResult {
    const doc = docOf(ctx);
    const index = indexOf(doc, doc.activeLayer);
    if (index < 0) {
      return { reason: "There is no active layer." };
    }

    const dir = toolop?.inputs.dir.getValue() ?? 1;
    if (dir === 0) {
      return { reason: "Moving a layer needs a direction, up or down." };
    }
    if (dir > 0 && index === doc.layers.length - 1) {
      return { reason: "The active layer is already at the top." };
    }
    if (dir < 0 && index === 0) {
      return { reason: "The active layer is already at the bottom." };
    }
    return true;
  }

  static readonly availability: Record<string, Availability> = {
    "layer.move(dir=1)": { requires: (p) => p.and(hasActive(p), p.eq("activeLayer.isTop", false)) },
    "layer.move(dir=-1)": {
      requires: (p) => p.and(hasActive(p), p.eq("activeLayer.isBottom", false)),
    },
  };

  undoPreDoc() {}

  calcUndoMem() {
    return 32;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, MoveLayerOp.canRun(ctx, this));

    const doc = docOf(ctx);
    const from = indexOf(doc, doc.activeLayer);
    const to = from + Math.sign(this.inputs.dir.getValue());

    const [layer] = doc.layers.splice(from, 1);
    doc.layers.splice(to, 0, layer);
    this._moved = { id: layer.id, from };
    notifyLayers(ctx);
  }

  undoDoc(ctx: ContextLike) {
    const moved = this._moved;
    if (!moved) {
      return;
    }

    const doc = docOf(ctx);
    const index = indexOf(doc, moved.id);
    if (index >= 0) {
      const [layer] = doc.layers.splice(index, 1);
      doc.layers.splice(moved.from, 0, layer);
      notifyLayers(ctx);
    }
  }
}

/** Makes a layer active. Undo restores the layer that was active before. */
export class SetActiveLayerOp extends DocOp<{ id: IntProperty }> {
  static tooldef() {
    return {
      uiname     : "Set Active Layer",
      toolpath   : "layer.set_active",
      description: "Make a layer the active one",
      inputs: {
        id: new IntProperty(-1).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike, toolop?: SetActiveLayerOp): CanRunResult {
    if (toolop && !docOf(ctx).getLayer(toolop.inputs.id.getValue())) {
      return { reason: "That layer no longer exists." };
    }
    return true;
  }

  undoPreDoc() {}

  calcUndoMem() {
    return 32;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, SetActiveLayerOp.canRun(ctx, this));

    docOf(ctx).setActiveLayer(this.inputs.id.getValue());
    notifyLayers(ctx);
  }

  undoDoc(ctx: ContextLike) {
    // DocOp restores the active layer; the list only needs to look again
    notifyLayers(ctx);
  }
}

/** Empties the active layer. A raster layer undoes from tiles, a vector layer from its shape list. */
export class ClearLayerOp extends DocOp {
  private _tiles: TileStore | undefined;
  // the removed shapes are out of the document, so holding them holds no live reference
  private _shapes: Shape[] = [];
  private _id = -1;

  static tooldef() {
    return {
      uiname     : "Clear Layer",
      toolpath   : "layer.clear",
      description: "Erase everything on the active layer",
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    const layer = docOf(ctx).active;
    if (!layer) {
      return { reason: "There is no active layer." };
    }
    if (layer.locked) {
      return { reason: "The active layer is locked. Unlock it to clear it." };
    }
    return true;
  }

  static readonly availability: Record<string, Availability> = {
    "layer.clear()": {
      requires: (p) => p.and(hasActive(p), p.eq("activeLayer.locked", false)),
    },
  };

  undoPreDoc(ctx: ContextLike) {
    const doc = docOf(ctx);
    this._tiles = new TileStore(doc.width, doc.height);
  }

  calcUndoMem() {
    return (this._tiles?.memSize() ?? 0) + this._shapes.length * 256;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, ClearLayerOp.canRun(ctx));

    const doc = docOf(ctx);
    const layer = doc.active!;
    this._id = layer.id;

    if (layer instanceof RasterLayer && this._tiles) {
      const buf = { pixels: layer.pixels, width: doc.width, height: doc.height };
      this._tiles.touch(buf, { x1: 0, y1: 0, x2: doc.width, y2: doc.height });
      layer.pixels.fill(0);
      this._tiles.finish(buf);
      layer.markAllDirty(doc.width, doc.height);
    }
    if (layer instanceof VectorLayer) {
      this._shapes = layer.shapes.slice();
      for (const shape of this._shapes) {
        layer.removeShape(shape.id);
      }
      doc.setSelection([], -1);
    }
    notifyLayers(ctx);
  }

  undoDoc(ctx: ContextLike) {
    const doc = docOf(ctx);
    const layer = doc.getLayer(this._id);

    if (layer instanceof VectorLayer) {
      for (const shape of this._shapes) {
        layer.insertShape(shape);
      }
      this._shapes = [];
    }

    if (layer instanceof RasterLayer && this._tiles) {
      this._tiles.restoreBefore({ pixels: layer.pixels, width: doc.width, height: doc.height });
      layer.markAllDirty(doc.width, doc.height);
    }
    notifyLayers(ctx);
  }
}
