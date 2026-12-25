import { afterEach, describe, expect, test } from "vitest";
import { UndoFlags, Vector4, type ContextLike, type ToolOp } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { setPathValueUndo } from "../../scripts/core/base/ui_base_datapath";
import { PaintAppState } from "../../paint/core/appstate";
import { setClipboardBackend, writeShapes } from "../../paint/core/clipboard";
import { ToolPaths } from "../../paint/core/toolpaths";
import { RasterLayer } from "../../paint/model/layer";
import { ShapeCorners, ShapeTypes, makeShape, shapeToData } from "../../paint/model/shape";
import { ToolModes } from "../../paint/model/toolsettings";
import { AddBrushOp, DeleteBrushOp } from "../../paint/ops/brush_ops";
import { paintOps } from "../../paint/ops/index";
import { TranslateShapesOp } from "../../paint/ops/shape_ops";
import { StrokeOp } from "../../paint/ops/stroke";
import { docFields } from "./fields";

// Every op the app puts on the undo stack, run, undone, redone and undone again, comparing
// the whole document each time, and checking the op holds nothing still in the document. A
// test fails when an op on the stack has no case here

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
  // shape edits run only in shape mode
  state.tools.mode = ToolModes.SHAPE;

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
  /** What this case adds to the others for the same op, when there are several. */
  variant?: string;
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

const cases: Record<string, UndoCase | UndoCase[]> = {
  "brush.add"        : { op: () => new AddBrushOp() },
  // a step only with the switch "Undo brush changes" on (F19)
  "brush.step_radius": {
    prepare: (s) => void (s.state.settings.brushUndo = true),
    op     : () => "brush.step_radius(dir=1)",
  },
  "brush.delete": [
    { op: () => new DeleteBrushOp() },
    {
      variant: "the last of the list, active",
      prepare: (s) => void (s.state.tools.activeBrush = s.state.tools.brushes[1].id),
      op     : () => new DeleteBrushOp(),
    },
  ],
  "paint.stroke": {
    prepare: (s) => s.doc.setActiveLayer(s.top.id),
    op: (s) => {
      const op = StrokeOp.fromBrush(s.ctx, 100, 100);
      op.inputs.points.setValue([100, 100, 300, 140, 420, 300]);
      return op;
    },
  },
  "layer.add"        : { op: () => ToolPaths.LAYER_NEW_VECTOR },
  "layer.delete": [
    { op: () => ToolPaths.LAYER_DELETE },
    {
      variant: "a vector layer holding a selection",
      prepare: (s) => select(s, [s.ids[0], s.ids[1]]),
      op     : () => ToolPaths.LAYER_DELETE,
    },
  ],
  "layer.duplicate"  : { op: () => ToolPaths.LAYER_DUPLICATE },
  "layer.move"       : { op: () => ToolPaths.LAYER_UP },
  "layer.clear": {
    prepare: (s) => s.doc.setActiveLayer(s.bottom.id),
    op     : () => ToolPaths.LAYER_CLEAR,
  },
  "shape.add": { op: () => `shape.add(type=${ShapeTypes.ELLIPSE} x1=10 y1=20 x2=90 y2=60)` },
  "shape.translate": [
    { op: (s) => TranslateShapesOp.of([s.ids[0], s.ids[2]], 7, -3) },
    {
      variant: "of the selection, with no ids",
      prepare: (s) => select(s, [s.ids[1], s.ids[2]]),
      op     : () => TranslateShapesOp.of([], 12, 5),
    },
    {
      variant: "of one corner, with another shape selected",
      prepare: (s) => select(s, [s.ids[1], s.ids[2]]),
      op     : (s) => TranslateShapesOp.of([s.ids[2]], 0.3, -61, ShapeCorners.FIRST),
    },
    {
      variant: "by a fraction, from a fractional corner",
      prepare: (s) => {
        s.vector.shapes[0].x1 = 0.1;
        s.vector.shapes[0].y1 = 0.7;
      },
      op     : (s) => TranslateShapesOp.of([s.ids[0]], 123.456789, -0.3),
    },
    {
      variant: "that makes the shapes' layer active",
      prepare: (s) => s.doc.setActiveLayer(s.top.id),
      op     : (s) => TranslateShapesOp.of([s.ids[1]], 4, 4),
    },
  ],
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
  const tools = s.state.tools;
  const brushes = tools.brushes.map((b) => ({
    id      : b.id,
    name    : b.name,
    type    : b.type,
    radius  : b.radius,
    spacing : b.spacing,
    strength: b.strength,
    color   : [...b.color],
    falloff : JSON.stringify(b.falloff.toJSON()),
  }));
  // the brush ids are given back on undo (F20); the document's are not
  return {
    ...docFields(s.doc),
    idgen: 0,
    brushes,
    activeBrush: tools.activeBrush,
    brushIds   : tools.idgen,
  };
}

// the toolstack's and the context's own fields, which reach the whole app state
const NOT_THE_OPS_OWN = new Set([
  "inputs",
  "outputs",
  "modal_ctx",
  "execCtx",
  "_accept",
  "_reject",
  "_on_cancel",
]);

/**
 * The paths through `op`'s own fields to a layer or a shape still in the document. An op holds
 * ids; it may keep only what it removed, as its undo data.
 */
function heldLive(op: ToolOp, s: Setup): string[] {
  const live = new Set<unknown>([...s.doc.layers, ...s.doc.allShapes, ...s.state.tools.brushes]);
  const seen = new Set<unknown>();
  const found: string[] = [];

  const visit = (value: unknown, path: string, depth: number) => {
    if (!value || typeof value !== "object" || seen.has(value) || depth > 4) {
      return;
    }
    seen.add(value);
    if (live.has(value)) {
      found.push(path);
      return;
    }
    if (value === s.doc || value === s.state || ArrayBuffer.isView(value)) {
      return;
    }
    const entries =
      value instanceof Map
        ? Array.from(value, ([k, v]) => [String(k), v] as const)
        : Object.entries(value);
    for (const [key, child] of entries) {
      visit(child, `${path}.${key}`, depth + 1);
    }
  };

  for (const [key, value] of Object.entries(op)) {
    if (!NOT_THE_OPS_OWN.has(key)) {
      visit(value, key, 0);
    }
  }
  return found;
}

const onStack = paintOps.filter(isOnStack);

/** Every case, one row each, named by its toolpath and its variant. */
const rows = onStack.flatMap((cls) => {
  const toolpath = toolpathOf(cls);
  const listed = cases[toolpath];
  const list = listed === undefined ? [undefined] : Array.isArray(listed) ? listed : [listed];
  return list.map(
    (undoCase) =>
      [undoCase?.variant ? `${toolpath}, ${undoCase.variant},` : toolpath, cls, undoCase] as const
  );
});

describe("undo for every op on the stack", () => {
  test("every op on the undo stack has a case, and every case names one", () => {
    const paths = onStack.map(toolpathOf).sort();
    expect(Object.keys(cases).sort()).toEqual(paths);
  });

  test.each(rows)("%s undoes and redoes the whole document", async (name, cls, undoCase) => {
    const s = setup();
    expect(undoCase, `no undo case for ${name}`).toBeDefined();

    await undoCase!.prepare?.(s);
    const made = undoCase!.op(s);
    const op = typeof made === "string" ? s.state.api.createTool(s.ctx, made) : made;
    expect(op.constructor).toBe(cls);

    const toolstack = s.state.toolstack;
    const before = snapshot(s);

    // the ops with a gesture run at once from their inputs
    await toolstack.execTool(s.ctx, op, undefined, { modal: false });
    const after = snapshot(s);
    expect(after).not.toEqual(before);
    expect(heldLive(op, s), "held after the run").toEqual([]);

    await toolstack.undo();
    expect(snapshot(s)).toEqual(before);
    expect(heldLive(op, s), "held after the undo").toEqual([]);

    // choosing another brush is no undo step; a redo must read nothing from it
    const tools = s.state.tools;
    const other = tools.brushes.find((b) => b.id !== tools.activeBrush)!.id;
    tools.activeBrush = other;
    // only adding and deleting a brush set the active brush, so for any other the choice stays
    const setsActive = name.startsWith("brush.add") || name.startsWith("brush.delete");
    const moved = (snap: ReturnType<typeof snapshot>) =>
      setsActive ? snap : { ...snap, activeBrush: other };

    await toolstack.redo();
    expect(snapshot(s)).toEqual(moved(after));
    expect(heldLive(op, s), "held after the redo").toEqual([]);

    await toolstack.undo();
    expect(snapshot(s)).toEqual(moved(before));
  });
});

// F19: with the switch on, a brush field's write is a DataPathSetOp, which keeps the path and
// resolves it again at undo time; the fields bind by id, so the step lands on its own brush
describe("a brush setting edited through a field, with the switch on", () => {
  let edits = 0;

  /** Writes `value` at `path` as a field does, each write a step of its own. */
  async function edit(s: Setup, path: string, value: unknown) {
    // the members setPathValueUndo reads off a widget; a new generation each time is a break
    const widget = {
      _id             : 1,
      ctx             : s.ctx,
      pathUndoGen     : ++edits,
      getAttribute    : () => null,
      pathSocketUpdate: () => {},
    };
    await setPathValueUndo(widget as never, s.ctx, path, value);
  }

  const settingCases: [string, (s: Setup) => unknown, (s: Setup) => unknown][] = [
    ["radius", () => 40, () => 60],
    ["name", () => "Soft", () => "Hard"],
    ["color", () => new Vector4([1, 0, 0, 1]), () => new Vector4([0, 0, 1, 1])],
    [
      "falloff",
      (s) => {
        const curve = s.state.tools.brush.falloff.copy();
        (curve.generators.active as unknown as { deg: number }).deg = 2;
        return curve;
      },
      (s) => {
        const curve = s.state.tools.brush.falloff.copy();
        (curve.generators.active as unknown as { deg: number }).deg = 1;
        return curve;
      },
    ],
  ];

  for (const [name, first, second] of settingCases) {
    test(`${name}: edit, edit again, then undo and redo both, holding nothing live`, async () => {
      const s = setup();
      s.state.settings.brushUndo = true;
      const id = s.state.tools.activeBrush;
      const path = `tools.brushes[${id}].${name}`;
      const toolstack = s.state.toolstack;

      const before = snapshot(s);
      const firstValue = first(s);
      await edit(s, path, firstValue);
      const once = snapshot(s);
      const secondValue = second(s);
      await edit(s, path, secondValue);
      const twice = snapshot(s);
      expect(once).not.toEqual(before);
      expect(twice).not.toEqual(once);
      expect(toolstack.length).toBe(2);

      for (const op of [toolstack[0], toolstack[1]]) {
        expect(heldLive(op, s)).toEqual([]);
      }
      // an edit in place, as the curve editor's routes of J87 make, must not reach what the ops
      // keep; it would if the brush held an op's value rather than a copy of it
      const brush = s.state.tools.getBrush(id)!;
      if (name === "color") {
        brush.color.loadXYZW(0.5, 0.5, 0.5, 1);
      } else if (name === "falloff") {
        (brush.falloff.generators.active as unknown as { deg: number }).deg = 4;
      }

      // choosing another brush is no undo step; the undo lands on the edited one
      const other = s.state.tools.brushes.find((b) => b.id !== id)!.id;
      s.state.tools.activeBrush = other;
      const chosen = (snap: ReturnType<typeof snapshot>) => ({ ...snap, activeBrush: other });

      await toolstack.undo();
      expect(snapshot(s)).toEqual(chosen(once));
      await toolstack.undo();
      expect(snapshot(s)).toEqual(chosen(before));
      await toolstack.redo();
      expect(snapshot(s)).toEqual(chosen(once));
      await toolstack.redo();
      expect(snapshot(s)).toEqual(chosen(twice));
    });
  }
});
