import { afterEach, describe, expect, test } from "vitest";
import { UndoFlags, type ContextLike, type ToolOp } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { PaintAppState } from "../../paint/core/appstate";
import { setClipboardBackend, writeShapes } from "../../paint/core/clipboard";
import { ToolPaths } from "../../paint/core/toolpaths";
import { RasterLayer } from "../../paint/model/layer";
import { ShapeTypes, makeShape, shapeToData } from "../../paint/model/shape";
import { paintOps } from "../../paint/ops/index";
import { SelectModes, SelectShapesOp, TranslateShapesOp } from "../../paint/ops/shape_ops";
import { StrokeOp } from "../../paint/ops/stroke";
import { docFields } from "./fields";

// Every op the app puts on the undo stack, run, undone, redone and undone again, comparing
// the whole document each time. A test fails when an op on the stack has no case here

// the screen module normally sets this; a modal push locks the active area through it
_setModalAreaClass({ lock() {}, unlock() {} });

afterEach(() => setClipboardBackend());

/**
 * A painted raster layer at the bottom, a vector layer of three rectangles in the middle
 * and an empty raster layer on top. The vector layer is active and nothing is selected.
 */
function setup() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const doc = state.doc;

  const bottom = doc.active as RasterLayer;
  for (let i = 0; i < 4096; i++) {
    bottom.pixels[i] = (i * 13) & 255;
  }

  const vector = doc.makeVectorLayer();
  const ids: number[] = [];
  for (let i = 0; i < 3; i++) {
    const shape = makeShape(ShapeTypes.RECT, doc.newId(), i * 100, 0, i * 100 + 50, 50);
    vector.insertShape(shape);
    ids.push(shape.id);
  }

  const top = doc.makeRasterLayer();
  doc.layers.push(vector, top);
  doc.setActiveLayer(vector.id);

  return { state, ctx, doc, bottom, vector, top, ids };
}

type Setup = ReturnType<typeof setup>;

type UndoCase = {
  /** Puts the document in the state the op needs, beyond what `setup` gives. */
  prepare?: (s: Setup) => void | Promise<void>;
  /** The op, or a toolpath the data API builds it from. */
  op: (s: Setup) => ToolOp | string;
};

function select(s: Setup, ids: number[]) {
  s.doc.setSelection(ids, ids[ids.length - 1]);
}

/** A clipboard that holds text in memory, as the system's would. */
function memoryClipboard() {
  let text = "";
  setClipboardBackend({
    readText : () => Promise.resolve(text),
    writeText: (next: string) => {
      text = next;
      return Promise.resolve();
    },
  });
}

const cases: Record<string, UndoCase> = {
  "paint.stroke": {
    prepare: (s) => s.doc.setActiveLayer(s.top.id),
    op: (s) => {
      const op = StrokeOp.fromBrush(s.ctx, 100, 100);
      op.inputs.points.setValue([100, 100, 300, 140, 420, 300]);
      op.is_modal = false;
      return op;
    },
  },
  "layer.add"        : { op: () => ToolPaths.LAYER_NEW_VECTOR },
  "layer.delete"     : { op: () => ToolPaths.LAYER_DELETE },
  "layer.duplicate"  : { op: () => ToolPaths.LAYER_DUPLICATE },
  "layer.move"       : { op: () => ToolPaths.LAYER_UP },
  "layer.set_active" : { op: (s) => `layer.set_active(id=${s.top.id})` },
  "layer.clear": {
    prepare: (s) => s.doc.setActiveLayer(s.bottom.id),
    op     : () => ToolPaths.LAYER_CLEAR,
  },
  "shape.add": { op: () => `shape.add(type=${ShapeTypes.ELLIPSE} x1=10 y1=20 x2=90 y2=60)` },
  "shape.translate"  : { op: (s) => TranslateShapesOp.of([s.ids[0], s.ids[2]], 7, -3) },
  "shape.select": {
    prepare: (s) => select(s, [s.ids[0]]),
    op     : (s) => SelectShapesOp.of([s.ids[1]], SelectModes.ADD),
  },
  "shape.select_all" : { op: () => ToolPaths.SHAPE_SELECT_ALL },
  "shape.select_none": {
    prepare: (s) => select(s, [s.ids[0], s.ids[1]]),
    op     : () => ToolPaths.SHAPE_SELECT_NONE,
  },
  "shape.delete": {
    prepare: (s) => select(s, [s.ids[0], s.ids[2]]),
    op     : () => ToolPaths.SHAPE_DELETE,
  },
  "shape.duplicate": {
    prepare: (s) => select(s, [s.ids[1]]),
    op     : () => ToolPaths.SHAPE_DUPLICATE,
  },
  "shape.order": {
    prepare: (s) => select(s, [s.ids[0]]),
    op     : () => ToolPaths.SHAPE_RAISE,
  },
  "shape.cut": {
    prepare: (s) => {
      memoryClipboard();
      select(s, [s.ids[1]]);
    },
    op     : () => ToolPaths.SHAPE_CUT,
  },
  "shape.paste": {
    prepare: async (s) => {
      memoryClipboard();
      await writeShapes([shapeToData(s.vector.shapes[0]), shapeToData(s.vector.shapes[1])]);
    },
    op     : () => ToolPaths.SHAPE_PASTE,
  },
};

type OpClass = (typeof paintOps)[number];

function toolpathOf(cls: OpClass) {
  return cls.tooldef().toolpath;
}

function isOnStack(cls: OpClass) {
  const def = cls.tooldef() as { undoflag?: number };
  return ((def.undoflag ?? 0) & UndoFlags.NO_UNDO) === 0;
}

// the id counter moves on with each id an op makes and does not move back on undo
function snapshot(s: Setup) {
  return { ...docFields(s.doc), idgen: 0 };
}

const onStack = paintOps.filter(isOnStack);

describe("undo for every op on the stack", () => {
  test("every op on the undo stack has a case, and every case names one", () => {
    const paths = onStack.map(toolpathOf).sort();
    expect(Object.keys(cases).sort()).toEqual(paths);
  });

  test.each(onStack.map((cls) => [toolpathOf(cls), cls] as const))(
    "%s undoes and redoes the whole document",
    async (toolpath, cls) => {
      const s = setup();
      const undoCase = cases[toolpath];
      expect(undoCase, `no undo case for ${toolpath}`).toBeDefined();

      await undoCase.prepare?.(s);
      const made = undoCase.op(s);
      const op = typeof made === "string" ? s.state.api.createTool(s.ctx, made) : made;
      expect(op.constructor).toBe(cls);

      const toolstack = s.state.toolstack;
      const before = snapshot(s);

      await toolstack.execTool(s.ctx, op);
      const after = snapshot(s);
      expect(after).not.toEqual(before);

      await toolstack.undo();
      expect(snapshot(s)).toEqual(before);

      await toolstack.redo();
      expect(snapshot(s)).toEqual(after);

      await toolstack.undo();
      expect(snapshot(s)).toEqual(before);
    }
  );
});
