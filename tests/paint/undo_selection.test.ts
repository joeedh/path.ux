import { describe, expect, test } from "vitest";
import { type ContextLike, type ToolOp } from "path.ux";

import { getDataPathToolOp } from "../../scripts/path-controller/controller/controller";
import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { PaintAppState } from "../../paint/core/appstate";
import { setClipboardBackend } from "../../paint/core/clipboard";
import { ToolPaths } from "../../paint/core/toolpaths";
import { VectorLayer } from "../../paint/model/layer";
import { ShapeTypes, makeShape, shapeToData } from "../../paint/model/shape";
import { ToolModes } from "../../paint/model/toolsettings";
import { PickDragHandler, PickDragOp } from "../../paint/ops/shape_gestures";
import { SelectModes, SelectShapesOp } from "../../paint/ops/shape_ops";

// F16: selecting is no undo step, so an edit's undo puts back the selection and the active layer
// the edit began with, and its redo what the edit left, whatever was selected in between

// the screen module normally sets this; a modal push locks the active area through it
_setModalAreaClass({ lock() {}, unlock() {} });

/** A raster layer, then a vector layer of three rectangles, active, in shape mode. */
function setup() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const doc = state.doc;
  state.tools.mode = ToolModes.SHAPE;
  const vector = doc.makeVectorLayer();
  const ids = [0, 1, 2].map((i) => {
    const shape = makeShape(ShapeTypes.RECT, doc.newId(), i * 100, 0, i * 100 + 50, 50);
    vector.insertShape(shape);
    return shape.id;
  });
  doc.layers.push(vector);
  doc.setActiveLayer(vector.id);
  doc.setSelection([ids[0], ids[1]], ids[1]);
  let text = "";
  setClipboardBackend({
    readText : () => Promise.resolve(text),
    writeText: (t: string) => ((text = t), Promise.resolve()),
  });
  return { state, ctx, doc, vector, raster: doc.layers[0], ids, stack: state.toolstack };
}

type Setup = ReturnType<typeof setup>;

function snapshot({ doc }: Setup) {
  return {
    layers: doc.layers.map((layer) => ({
      id    : layer.id,
      shapes:
        layer instanceof VectorLayer
          ? layer.shapes.map((s) => ({ ...shapeToData(s), id: s.id }))
          : [],
    })),
    activeLayer: doc.activeLayer,
    selection  : doc.selection.slice(),
    activeShape: doc.activeShape,
  };
}

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y });
}

/** Each kind of edit, from the selection of the first two shapes on the vector layer. */
const EDITS: Record<string, (s: Setup) => Promise<unknown>> = {
  "add": (s) =>
    s.stack.execTool(
      s.ctx,
      s.state.api.createTool(s.ctx, `shape.add(type=${ShapeTypes.ELLIPSE} x1=10 y1=20 x2=90 y2=60)`)
    ),
  "delete"                        : (s) => s.state.api.execTool(s.ctx, ToolPaths.SHAPE_DELETE),
  "cut"                           : (s) => s.state.api.execTool(s.ctx, ToolPaths.SHAPE_CUT),
  "duplicate"                     : (s) => s.state.api.execTool(s.ctx, ToolPaths.SHAPE_DUPLICATE),
  "translate by key"              : (s) => s.state.api.execTool(s.ctx, ToolPaths.SHAPE_RIGHT),
  "translate by drag": async (s) => {
    const host = {
      eventToDoc  : (e: PointerEvent) => [e.clientX, e.clientY] as [number, number],
      shapePreview: undefined,
    };
    const handler = new PickDragHandler(host, pointer("pointerdown", 110, 10), 110, 10);
    await s.stack.execTool(s.ctx, PickDragOp.of(s.ids[1]), undefined, { handler });
    handler.on_pointermove(pointer("pointermove", 130, 20));
    handler.on_pointerup(pointer("pointerup", 130, 20));
    await handler.followUp;
    await s.stack.idle();
  },
  "order"                         : (s) => s.state.api.execTool(s.ctx, ToolPaths.SHAPE_RAISE),
  "property change from the panel": (s) =>
    s.stack.foldOrExec(
      s.ctx,
      getDataPathToolOp().create(s.ctx, `doc.shapes[${s.ids[1]}].strokeWidth`, 9, "test") as ToolOp
    ),
  "layer delete"                  : (s) => s.state.api.execTool(s.ctx, ToolPaths.LAYER_DELETE),
  "layer move"                    : (s) => s.state.api.execTool(s.ctx, ToolPaths.LAYER_DOWN),
};

/** Selects the third shape alone, then makes the raster layer active: neither is a step. */
async function selectBetween(s: Setup) {
  const at = [s.stack.length, s.stack.cur];
  if (s.doc.getShape(s.ids[2]) !== undefined) {
    await s.stack.execTool(s.ctx, SelectShapesOp.of([s.ids[2]], SelectModes.SET));
  }
  await s.state.api.execTool(s.ctx, `layer.set_active(id=${s.raster.id})`);
  expect([s.stack.length, s.stack.cur]).toEqual(at);
}

describe("an edit's undo and redo, with the selection changed in between (F16)", () => {
  test.each(Object.keys(EDITS))("%s", async (name) => {
    const s = setup();
    const before = snapshot(s);
    await EDITS[name](s);
    await s.stack.idle();
    const after = snapshot(s);
    expect(after, "the edit changed nothing").not.toEqual(before);
    expect(s.stack.length).toBe(1);

    await selectBetween(s);
    await s.stack.undo();
    expect(snapshot(s)).toEqual(before);

    // a selection after the undo leaves the redo in place, and the redo acts as the edit did
    await selectBetween(s);
    expect(s.stack.cur + 1 < s.stack.length).toBe(true);
    await s.stack.redo();
    expect(snapshot(s)).toEqual(after);
  });
});

describe("queued undos and redos (review 59)", () => {
  /** Two panel edits, each begun with its own selection, then a third selection. */
  async function twoEdits() {
    const s = setup();
    const edit = (field: string, value: number) =>
      s.stack.foldOrExec(
        s.ctx,
        getDataPathToolOp().create(
          s.ctx,
          `doc.shapes[${s.ids[0]}].${field}`,
          value,
          "test"
        ) as ToolOp
      );
    const select = (i: number) =>
      s.stack.execTool(s.ctx, SelectShapesOp.of([s.ids[i]], SelectModes.SET));

    await select(0);
    const first = snapshot(s);
    await edit("strokeWidth", 7);
    await select(1);
    const second = snapshot(s);
    await edit("x1", 3);
    const left = snapshot(s);
    await select(2);
    return { s, first, second, left };
  }

  test("two undos queued together each put back the selection their step began with", async () => {
    const { s, first } = await twoEdits();
    await Promise.all([s.stack.undo(), s.stack.undo()]);
    expect(snapshot(s)).toEqual(first);
  });

  test("two redos queued together each start from the selection their step began with", async () => {
    const { s, left } = await twoEdits();
    await s.stack.undo();
    await s.stack.undo();
    await s.stack.execTool(s.ctx, SelectShapesOp.of([s.ids[2]], SelectModes.SET));
    await Promise.all([s.stack.redo(), s.stack.redo()]);
    expect(snapshot(s)).toEqual(left);
  });
});
