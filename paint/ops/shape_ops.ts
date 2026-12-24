import {
  BoolProperty,
  EnumProperty,
  FloatArrayProperty,
  FloatProperty,
  IntProperty,
  UndoFlags,
  Vec4Property,
  type CanRunResult,
  type ContextLike,
} from "path.ux";
import type { Availability } from "path.ux/uxadapter";

import { makeShape, ShapeCorners, ShapeTypes, type Shape } from "../model/shape";
import { VectorLayer } from "../model/layer";
import type { PaintDocument } from "../model/document";
import { DocOp, checkAgain, paintCtx } from "./op_base";
import { SELECTION, SELECTION_PLACE, SHAPES, UNDO_STACK, terms } from "./written";
import {
  activeVector,
  docOf,
  editableSelection,
  editableVectorLayer,
  idList,
  inShapeMode,
  layerOfShapes,
  needsSelection,
  needsShapeMode,
  needsVectorLayer,
  notifyShapes,
} from "./shape_common";

/** How far `shape.duplicate` moves the copies from their originals, in document pixels. */
export const DUPLICATE_OFFSET = 10;

/** How `shape.select` combines the named shapes with the selection. */
export const SelectModes = {
  SET   : 0,
  ADD   : 1,
  TOGGLE: 2,
} as const;

/** What `shape.translate` moves of each shape: the whole of it, or one of its corners. */
export const MovedParts = {
  ALL: 0,
  ...ShapeCorners,
} as const;

function vectorLayer(doc: PaintDocument, id: number): VectorLayer | undefined {
  const layer = doc.getLayer(id);
  return layer instanceof VectorLayer ? layer : undefined;
}

/** Takes shapes out of a layer, and returns them with their places, lowest place first. */
export function removeShapes(layer: VectorLayer, ids: number[]) {
  const places = ids
    .map((id) => ({ id, index: layer.indexOfShape(id) }))
    .filter((p) => p.index >= 0)
    .sort((a, b) => b.index - a.index);

  const removed: { shape: Shape; index: number }[] = [];
  for (const { id } of places) {
    const taken = layer.removeShape(id);
    if (taken) {
      removed.unshift(taken);
    }
  }
  return removed;
}

/** Puts back what `removeShapes` took, each shape in its old place. */
export function restoreShapes(layer: VectorLayer, removed: { shape: Shape; index: number }[]) {
  for (const { shape, index } of removed) {
    layer.insertShape(shape, index);
  }
}

type AddInputs = {
  type: EnumProperty<number>;
  x1: FloatProperty;
  y1: FloatProperty;
  x2: FloatProperty;
  y2: FloatProperty;
  fill: Vec4Property;
  stroke: Vec4Property;
  strokeWidth: FloatProperty;
  useFill: BoolProperty;
  useStroke: BoolProperty;
};

/** Adds a shape on top of the active vector layer and selects it. A redo makes the same id. */
export class AddShapeOp extends DocOp<AddInputs> {
  private _id: number | undefined;
  private _layer = -1;

  static tooldef() {
    return {
      uiname     : "Add Shape",
      toolpath   : "shape.add",
      description: "Add a shape to the active vector layer",
      inputs: {
        type: new EnumProperty<number>(ShapeTypes.RECT, { enum: ShapeTypes }).ignoreLastValue(),
        x1         : new FloatProperty(0).ignoreLastValue(),
        y1         : new FloatProperty(0).ignoreLastValue(),
        x2         : new FloatProperty(100).ignoreLastValue(),
        y2         : new FloatProperty(100).ignoreLastValue(),
        fill       : new Vec4Property([0.85, 0.85, 0.85, 1]).ignoreLastValue(),
        stroke     : new Vec4Property([0.1, 0.1, 0.1, 1]).ignoreLastValue(),
        strokeWidth: new FloatProperty(2).ignoreLastValue(),
        useFill    : new BoolProperty(true).ignoreLastValue(),
        useStroke  : new BoolProperty(true).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  /** A shape of `type` between two corners, styled with the new-shape settings. */
  static fromTools(ctx: ContextLike, type: number, x1: number, y1: number, x2: number, y2: number) {
    const tools = paintCtx(ctx).tools;
    const op = new AddShapeOp();
    const inputs = op.inputs;

    inputs.type.setValue(type);
    inputs.x1.setValue(x1);
    inputs.y1.setValue(y1);
    inputs.x2.setValue(x2);
    inputs.y2.setValue(y2);
    inputs.fill.setValue(tools.fill);
    inputs.stroke.setValue(tools.stroke);
    inputs.strokeWidth.setValue(tools.strokeWidth);
    inputs.useFill.setValue(tools.useFill);
    inputs.useStroke.setValue(tools.useStroke);
    return op;
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsVectorLayer(ctx);
  }

  undoPreDoc() {}

  calcUndoMem() {
    return 64;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, AddShapeOp.canRun(ctx));

    const doc = docOf(ctx);
    const layer = activeVector(ctx);
    const i = this.getInputs();

    const id = this._id ?? doc.newId();
    doc.reserveId(id);
    this._id = id;
    this._layer = layer.id;

    const shape = makeShape(i.type, id, i.x1, i.y1, i.x2, i.y2);
    shape.fill.load(i.fill);
    shape.stroke.load(i.stroke);
    shape.strokeWidth = i.strokeWidth;
    shape.useFill = i.useFill;
    shape.useStroke = i.useStroke;

    layer.insertShape(shape);
    doc.setSelection([id], id);
    notifyShapes(ctx);
  }

  undoDoc(ctx: ContextLike) {
    const layer = vectorLayer(docOf(ctx), this._layer);
    if (layer && this._id !== undefined) {
      layer.removeShape(this._id);
    }
    notifyShapes(ctx);
  }
}

/**
 * Moves the named shapes, or the selection when no ids are given, and makes them the
 * selection, with their layer active.
 */
export class TranslateShapesOp extends DocOp<{
  ids: FloatArrayProperty;
  dx: FloatProperty;
  dy: FloatProperty;
  part: EnumProperty<number>;
}> {
  private _ids: number[] | undefined;
  /** Each moved shape's corners before the move, by id; undo puts them back exactly. */
  private _corners: Map<number, [number, number, number, number]> | undefined;

  static tooldef() {
    return {
      uiname     : "Move Shapes",
      toolpath   : "shape.translate",
      description: "Move the selected shapes",
      inputs: {
        ids : new FloatArrayProperty().ignoreLastValue(),
        dx  : new FloatProperty(0).ignoreLastValue(),
        dy  : new FloatProperty(0).ignoreLastValue(),
        part: new EnumProperty<number>(MovedParts.ALL, { enum: MovedParts }).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  /** A move of the shapes `ids` by (dx, dy), or of one corner of each. */
  static of(ids: number[], dx: number, dy: number, part: number = MovedParts.ALL) {
    const op = new TranslateShapesOp();
    op.inputs.ids.setValue(ids);
    op.inputs.dx.setValue(dx);
    op.inputs.dy.setValue(dy);
    op.inputs.part.setValue(part);
    return op;
  }

  static canRun(ctx: ContextLike, toolop?: TranslateShapesOp): CanRunResult {
    const ids = toolop ? idList(toolop.inputs.ids.getValue()) : [];
    if (ids.length === 0) {
      return needsSelection(ctx);
    }
    const found = layerOfShapes(docOf(ctx), ids);
    return "reason" in found ? found : true;
  }

  // the keymap's moves name no ids, so canRun asks needsSelection
  static readonly availability: Record<string, Availability> = Object.fromEntries(
    ["dx=-1", "dx=1", "dy=-1", "dy=1"].map((arg) => [
      `shape.translate(${arg})`,
      // the ids are the selection, on the active layer (the invariant selection-on-active-layer),
      // so the selection stays; a move may make the last moved shape the active one
      {
        requires: editableSelection,
        writes  : terms(["doc.activeShape"], UNDO_STACK),
        outside : "the shapes' corners, which no term holds",
      },
    ])
  );

  undoPreDoc() {}

  calcUndoMem() {
    return 64 + (this._ids?.length ?? 0) * 48;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, TranslateShapesOp.canRun(ctx, this));

    const doc = docOf(ctx);
    const named = idList(this.inputs.ids.getValue());
    const ids = (this._ids ??= named.length > 0 ? named : doc.selectedShapes.map((s) => s.id));
    const found = layerOfShapes(doc, ids);
    if ("reason" in found) {
      checkAgain(this, found);
      return;
    }

    const { dx, dy, part } = this.getInputs();
    // a redo starts where the undo left the shapes, which is where the first run found them
    this._corners ??= new Map(
      ids.map((id) => {
        const shape = doc.getShape(id)!;
        return [id, [shape.x1, shape.y1, shape.x2, shape.y2]];
      })
    );
    for (const id of ids) {
      if (part === MovedParts.ALL) {
        doc.getShape(id)?.translate(dx, dy);
      } else {
        doc.getShape(id)?.translateCorner(part, dx, dy);
      }
    }

    doc.setActiveLayer(found.layer.id);
    const active = ids.includes(doc.activeShape) ? doc.activeShape : ids[ids.length - 1];
    // a corner is the active shape's alone, so the shapes selected with it stay selected
    const kept = part !== MovedParts.ALL && ids.every((id) => doc.selection.includes(id));
    doc.setSelection(kept ? doc.selection : ids, active);
    notifyShapes(ctx);
  }

  undoDoc(ctx: ContextLike) {
    const doc = docOf(ctx);
    for (const [id, [x1, y1, x2, y2]] of this._corners ?? []) {
      const shape = doc.getShape(id);
      if (shape) {
        shape.x1 = x1;
        shape.y1 = y1;
        shape.x2 = x2;
        shape.y2 = y2;
      }
    }
    notifyShapes(ctx);
  }
}

/**
 * Sets, adds to or toggles the selection with the named shapes. Their layer is made active
 * first. With no ids and the SET mode it selects nothing.
 */
export class SelectShapesOp extends DocOp<{ ids: FloatArrayProperty; mode: EnumProperty<number> }> {
  static tooldef() {
    return {
      uiname     : "Select Shapes",
      toolpath   : "shape.select",
      description: "Select shapes",
      undoflag   : UndoFlags.NO_UNDO,
      inputs: {
        ids : new FloatArrayProperty().ignoreLastValue(),
        mode: new EnumProperty<number>(SelectModes.SET, { enum: SelectModes }).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  /** A selection of `ids` in `mode`. */
  static of(ids: number[], mode: number = SelectModes.SET) {
    const op = new SelectShapesOp();
    op.inputs.ids.setValue(ids);
    op.inputs.mode.setValue(mode);
    return op;
  }

  static canRun(ctx: ContextLike, toolop?: SelectShapesOp): CanRunResult {
    const ids = toolop ? idList(toolop.inputs.ids.getValue()) : [];
    if (ids.length === 0) {
      return needsVectorLayer(ctx);
    }
    const found = layerOfShapes(docOf(ctx), ids);
    return "reason" in found ? found : true;
  }

  // never on the undo stack (NO_UNDO), so it keeps nothing to undo from
  undoPreDoc() {}

  undoDoc() {}

  exec(ctx: ContextLike) {
    checkAgain(this, SelectShapesOp.canRun(ctx, this));

    const doc = docOf(ctx);
    const ids = idList(this.inputs.ids.getValue());
    const mode = this.inputs.mode.getValue();

    if (ids.length > 0) {
      const found = layerOfShapes(doc, ids);
      if (!("reason" in found)) {
        doc.setActiveLayer(found.layer.id);
      }
    }

    const selection = new Set(doc.selection);
    let active = ids.length > 0 ? ids[ids.length - 1] : -1;

    if (mode === SelectModes.SET) {
      selection.clear();
    }
    for (const id of ids) {
      if (mode === SelectModes.TOGGLE && selection.has(id)) {
        selection.delete(id);
      } else {
        selection.add(id);
      }
    }
    if (!selection.has(active)) {
      active = selection.has(doc.activeShape) ? doc.activeShape : -1;
    }

    doc.setSelection(selection, active);
    notifyShapes(ctx);
  }
}

/** Selects every shape of the active layer. */
export class SelectAllShapesOp extends DocOp {
  static tooldef() {
    return {
      uiname     : "Select All",
      toolpath   : "shape.select_all",
      description: "Select every shape of the active layer",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsShapeMode(ctx, () => SelectAllShapesOp.canSelect(ctx));
  }

  private static canSelect(ctx: ContextLike): CanRunResult {
    const result = needsVectorLayer(ctx);
    if (result !== true) {
      return result;
    }
    return activeVector(ctx).shapes.length > 0
      ? true
      : { reason: "The active layer has no shapes to select." };
  }

  static readonly availability: Record<string, Availability> = {
    "shape.select_all()": {
      requires: inShapeMode((p) => p.and(editableVectorLayer(p), p.nonEmpty("activeLayer.shapes"))),
      writes  : SELECTION,
    },
  };

  // never on the undo stack (NO_UNDO), so it keeps nothing to undo from
  undoPreDoc() {}

  undoDoc() {}

  exec(ctx: ContextLike) {
    checkAgain(this, SelectAllShapesOp.canSelect(ctx));

    const doc = docOf(ctx);
    const ids = activeVector(ctx).shapes.map((shape) => shape.id);
    const active = ids.includes(doc.activeShape) ? doc.activeShape : ids[ids.length - 1];
    doc.setSelection(ids, active);
    notifyShapes(ctx);
  }
}

/** Empties the shape selection. */
export class SelectNoneOp extends DocOp {
  static tooldef() {
    return {
      uiname     : "Select None",
      toolpath   : "shape.select_none",
      description: "Deselect every shape",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsSelection(ctx);
  }

  static readonly availability: Record<string, Availability> = {
    "shape.select_none()": { requires: editableSelection, writes: SELECTION },
  };

  // never on the undo stack (NO_UNDO), so it keeps nothing to undo from
  undoPreDoc() {}

  undoDoc() {}

  exec(ctx: ContextLike) {
    checkAgain(this, SelectNoneOp.canRun(ctx));

    docOf(ctx).setSelection([], -1);
    notifyShapes(ctx);
  }
}

/** Deletes the selected shapes. Undo puts each back in its place. */
export class DeleteShapesOp extends DocOp {
  protected _ids: number[] | undefined;
  private _layer = -1;
  // the removed shapes are out of the document, so holding them holds no live reference
  private _removed: { shape: Shape; index: number }[] = [];

  static tooldef() {
    return {
      uiname     : "Delete",
      toolpath   : "shape.delete",
      description: "Delete the selected shapes",
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsShapeMode(ctx, () => needsSelection(ctx));
  }

  static readonly availability: Record<string, Availability> = {
    "shape.delete()": {
      requires: inShapeMode(editableSelection),
      writes  : terms(SHAPES, UNDO_STACK),
    },
  };

  undoPreDoc() {}

  calcUndoMem() {
    return 64 + this._removed.length * 256;
  }

  exec(ctx: ContextLike): void | Promise<void> {
    checkAgain(this, needsSelection(ctx));

    const doc = docOf(ctx);
    const layer = activeVector(ctx);
    const ids = (this._ids ??= doc.selectedShapes.map((shape) => shape.id));

    this._layer = layer.id;
    this._removed = removeShapes(layer, ids);
    doc.setSelection([], -1);
    notifyShapes(ctx);
  }

  undoDoc(ctx: ContextLike) {
    const layer = vectorLayer(docOf(ctx), this._layer);
    if (layer) {
      restoreShapes(layer, this._removed);
    }
    this._removed = [];
    notifyShapes(ctx);
  }
}

/** Copies the selected shapes on top of the layer, offset, and selects the copies. */
export class DuplicateShapesOp extends DocOp {
  private _ids: number[] | undefined;
  private _layer = -1;

  static tooldef() {
    return {
      uiname     : "Duplicate",
      toolpath   : "shape.duplicate",
      description: "Copy the selected shapes",
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsShapeMode(ctx, () => needsSelection(ctx));
  }

  static readonly availability: Record<string, Availability> = {
    "shape.duplicate()": {
      requires: inShapeMode(editableSelection),
      writes  : terms(SHAPES, UNDO_STACK),
    },
  };

  undoPreDoc() {}

  calcUndoMem() {
    return 64;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, needsSelection(ctx));

    const doc = docOf(ctx);
    const layer = activeVector(ctx);
    const sources = doc.selectedShapes;
    const ids = (this._ids ??= sources.map(() => doc.newId()));
    this._layer = layer.id;

    sources.forEach((source, i) => {
      doc.reserveId(ids[i]);
      const copy = source.copy(ids[i]);
      copy.translate(DUPLICATE_OFFSET, DUPLICATE_OFFSET);
      layer.insertShape(copy);
    });

    doc.setSelection(ids, ids[ids.length - 1]);
    notifyShapes(ctx);
  }

  undoDoc(ctx: ContextLike) {
    const layer = vectorLayer(docOf(ctx), this._layer);
    if (layer) {
      removeShapes(layer, this._ids ?? []);
    }
    notifyShapes(ctx);
  }
}

/**
 * The order of `ids` after every selected shape moves one place up (`dir` 1) or down (-1),
 * none passing another selected shape. Returns undefined when nothing can move.
 */
export function steppedOrder(ids: number[], selected: Set<number>, dir: number) {
  const order = ids.slice();
  let moved = false;
  const step = dir > 0 ? 1 : -1;
  const start = dir > 0 ? order.length - 2 : 1;

  for (let i = start; i >= 0 && i < order.length; i -= step) {
    const next = i + step;
    if (selected.has(order[i]) && !selected.has(order[next])) {
      [order[i], order[next]] = [order[next], order[i]];
      moved = true;
    }
  }
  return moved ? order : undefined;
}

// a step in the order moves the shapes' places, and whether the selection can step again
const ORDERED = terms(["doc.shapes", "activeLayer.shapes"], SELECTION_PLACE, UNDO_STACK);

/** Raises (`dir` 1) or lowers (`dir` -1) the selected shapes by one place. */
export class OrderShapesOp extends DocOp<{ dir: IntProperty }> {
  private _before: number[] = [];
  private _layer = -1;

  static tooldef() {
    return {
      uiname     : "Order Shapes",
      toolpath   : "shape.order",
      description: "Raise or lower the selected shapes by one place",
      inputs: {
        dir: new IntProperty(1).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike, toolop?: OrderShapesOp): CanRunResult {
    return needsShapeMode(ctx, () => OrderShapesOp.canOrder(ctx, toolop));
  }

  private static canOrder(ctx: ContextLike, toolop?: OrderShapesOp): CanRunResult {
    const result = needsSelection(ctx);
    if (result !== true) {
      return result;
    }

    const dir = toolop?.inputs.dir.getValue() ?? 1;
    if (dir === 0) {
      return { reason: "Ordering shapes needs a direction, up or down." };
    }
    const layer = activeVector(ctx);
    const selected = new Set(docOf(ctx).selection);
    const ids = layer.shapes.map((shape) => shape.id);
    if (!steppedOrder(ids, selected, dir)) {
      return { reason: `The selected shapes are already at the ${dir > 0 ? "top" : "bottom"}.` };
    }
    return true;
  }

  static readonly availability: Record<string, Availability> = {
    "shape.order(dir=1)": {
      requires: inShapeMode((p) =>
        p.and(editableSelection(p), p.eq("activeLayer.selectionAtTop", false))
      ),
      writes  : ORDERED,
    },
    "shape.order(dir=-1)": {
      requires: inShapeMode((p) =>
        p.and(editableSelection(p), p.eq("activeLayer.selectionAtBottom", false))
      ),
      writes  : ORDERED,
    },
  };

  undoPreDoc() {}

  calcUndoMem() {
    return 64 + this._before.length * 8;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, OrderShapesOp.canOrder(ctx, this));

    const layer = activeVector(ctx);
    const ids = layer.shapes.map((shape) => shape.id);
    const order = steppedOrder(ids, new Set(docOf(ctx).selection), this.inputs.dir.getValue());

    this._before = ids;
    this._layer = layer.id;
    if (order) {
      layer.setOrder(order);
    }
    notifyShapes(ctx);
  }

  undoDoc(ctx: ContextLike) {
    vectorLayer(docOf(ctx), this._layer)?.setOrder(this._before);
    notifyShapes(ctx);
  }
}
