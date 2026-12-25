import { afterEach, describe, expect, test } from "vitest";
import type { ContextLike, ToolOp } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { getDataPathToolOp } from "../../scripts/path-controller/controller/controller";
import { PaintAppState } from "../../paint/core/appstate";
import { setClipboardBackend } from "../../paint/core/clipboard";
import { VectorLayer } from "../../paint/model/layer";
import { ToolModes } from "../../paint/model/toolsettings";
import {
  EllipseShape,
  LineShape,
  RectShape,
  ShapeTypes,
  makeShape,
  shapeFromData,
  shapeToData,
} from "../../paint/model/shape";
import {
  AddShapeOp,
  DUPLICATE_OFFSET,
  DeleteShapesOp,
  DuplicateShapesOp,
  OrderShapesOp,
  SelectAllShapesOp,
  SelectModes,
  SelectNoneOp,
  SelectShapesOp,
  TranslateShapesOp,
  steppedOrder,
} from "../../paint/ops/shape_ops";
import { CopyShapesOp, CutShapesOp, PasteShapesOp } from "../../paint/ops/clipboard_ops";
import {
  BoxSelectHandler,
  BoxSelectOp,
  CreateShapeHandler,
  CreateShapeOp,
  PickDragHandler,
  PickDragOp,
  type ShapeGesture,
} from "../../paint/ops/shape_gestures";
import type { ShapePreview } from "../../paint/render/shape_render";

// The shape model, every shape command run, undone and redone, the three gestures, and the
// clipboard with its backend replaced

// the screen module normally sets this; a modal push locks the active area through it
_setModalAreaClass({ lock() {}, unlock() {} });

afterEach(() => setClipboardBackend());

/**
 * A document whose active layer is a vector layer holding three rectangles, ids in `ids`, in
 * shape mode, the one mode that runs shape edits.
 */
function setup() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const doc = state.doc;
  state.tools.mode = ToolModes.SHAPE;

  const layer = doc.makeVectorLayer();
  doc.layers.push(layer);
  doc.setActiveLayer(layer.id);

  const ids: number[] = [];
  for (let i = 0; i < 3; i++) {
    const shape = makeShape(ShapeTypes.RECT, doc.newId(), i * 100, 0, i * 100 + 50, 50);
    layer.insertShape(shape);
    ids.push(shape.id);
  }

  return { state, ctx, doc, layer, ids, toolstack: state.toolstack };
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
    active     : doc.activeLayer,
    selection  : doc.selection.slice(),
    activeShape: doc.activeShape,
  };
}

/** Runs `op`, undoes and redoes it, checking the document against snapshots each time. */
async function roundTrip(s: Setup, op: ToolOp) {
  const before = snapshot(s);

  await s.toolstack.execTool(s.ctx, op);
  const after = snapshot(s);
  expect(after).not.toEqual(before);

  await s.toolstack.undo();
  expect(snapshot(s)).toEqual(before);

  await s.toolstack.redo();
  expect(snapshot(s)).toEqual(after);

  return { before, after };
}

/** Runs a selecting `op`, which changes the document and is no undo step (F16). */
async function selects(s: Setup, op: ToolOp) {
  const before = snapshot(s);
  const length = s.toolstack.length;
  await s.toolstack.execTool(s.ctx, op);
  const after = snapshot(s);
  expect(after).not.toEqual(before);
  expect(s.toolstack.length).toBe(length);
  return { before, after };
}

/** A clipboard that holds text in memory, as the system's would. */
function memoryClipboard() {
  const board = { text: "" };
  setClipboardBackend({
    readText : () => Promise.resolve(board.text),
    writeText: (text: string) => {
      board.text = text;
      return Promise.resolve();
    },
  });
  return board;
}

describe("the shape model", () => {
  test("a filled rectangle is hit inside, near its edge, and not beyond the tolerance", () => {
    const rect = makeShape(ShapeTypes.RECT, 1, 10, 10, 50, 30);
    rect.strokeWidth = 2;

    expect(rect.hitTest(30, 20, 0)).toBe(true);
    expect(rect.hitTest(53, 20, 2)).toBe(true);
    expect(rect.hitTest(56, 20, 2)).toBe(false);

    rect.useFill = false;
    expect(rect.hitTest(30, 20, 2)).toBe(false);
    expect(rect.hitTest(11, 20, 2)).toBe(true);
  });

  test("an ellipse is hit inside its outline and not in its bounding box's corner", () => {
    const ellipse = makeShape(ShapeTypes.ELLIPSE, 1, 0, 0, 100, 50);
    expect(ellipse).toBeInstanceOf(EllipseShape);

    expect(ellipse.hitTest(50, 25, 0)).toBe(true);
    expect(ellipse.hitTest(3, 3, 1)).toBe(false);
    expect(ellipse.hitTest(101, 25, 2)).toBe(true);
  });

  test("a line is hit along it and not off its ends", () => {
    const line = makeShape(ShapeTypes.LINE, 1, 0, 0, 100, 0);
    expect(line).toBeInstanceOf(LineShape);

    expect(line.hitTest(50, 3, 2)).toBe(true);
    expect(line.hitTest(50, 6, 2)).toBe(false);
    expect(line.hitTest(108, 0, 2)).toBe(false);
  });

  test("bounds and translate work whichever way the corners lie", () => {
    const rect = makeShape(ShapeTypes.RECT, 1, 50, 40, 10, 0);
    expect(rect).toBeInstanceOf(RectShape);
    expect(rect.bounds()).toEqual({ x1: 10, y1: 0, x2: 50, y2: 40 });

    rect.translate(5, -5);
    expect(rect.bounds()).toEqual({ x1: 15, y1: -5, x2: 55, y2: 35 });
  });

  test("a change to a held shape raises its layer's revision", () => {
    const { layer, doc, ids } = setup();
    const revision = layer.revision;

    doc.getShape(ids[0])!.translate(1, 1);
    expect(layer.revision).toBeGreaterThan(revision);
  });

  test("shape data round-trips, and data that is not a shape is refused", () => {
    const ellipse = makeShape(ShapeTypes.ELLIPSE, 4, 1, 2, 3, 4);
    ellipse.useFill = false;
    ellipse.fill.load([1, 0, 0, 0.5]);

    const back = shapeFromData(JSON.parse(JSON.stringify(shapeToData(ellipse))), 9)!;
    expect(back).toBeInstanceOf(EllipseShape);
    expect(back.id).toBe(9);
    expect(shapeToData(back)).toEqual(shapeToData(ellipse));

    expect(shapeFromData({ type: 99, x1: 0 }, 1)).toBeUndefined();
    expect(shapeFromData("rect", 1)).toBeUndefined();
  });

  test("doc.shapes reaches a shape by id through the data API, with its class's fields", () => {
    const s = setup();
    const api = s.ctx.api;

    expect(api.getValue(s.ctx, `doc.shapes[${s.ids[1]}].x1`)).toBe(100);
    expect(api.getValue(s.ctx, `doc.shapes[${s.ids[1]}].shapeType`)).toBe(ShapeTypes.RECT);
  });

  test("a shape's coordinate set by datapath undoes onto the same shape, and marks its layer", async () => {
    const s = setup();
    const id = s.ids[2];
    const revision = s.layer.revision;

    const set = getDataPathToolOp().create(s.ctx, `doc.shapes[${id}].x1`, 7, "test");
    await s.toolstack.execTool(s.ctx, set as ToolOp);
    expect(s.doc.getShape(id)!.x1).toBe(7);
    expect(s.layer.revision).toBeGreaterThan(revision);

    // another shape made active first, so a path through the active shape would miss
    s.doc.setSelection([s.ids[0]], s.ids[0]);
    await s.toolstack.undo();
    expect(s.doc.getShape(id)!.x1).toBe(200);
    expect(s.doc.getShape(s.ids[0])!.x1).toBe(0);
  });
});

describe("shape commands", () => {
  test("shape.add adds a shape on top and selects it, and redo makes the same id", async () => {
    const s = setup();
    const op = AddShapeOp.fromTools(s.ctx, ShapeTypes.ELLIPSE, 10, 20, 30, 40);

    const { after } = await roundTrip(s, op);
    const added = after.layers[1].shapes[3];

    expect(added.type).toBe(ShapeTypes.ELLIPSE);
    expect(after.selection).toEqual([added.id]);
    expect(after.activeShape).toBe(added.id);
  });

  test("shape.add then shape.translate, both undone and both redone, moves the same id", async () => {
    const s = setup();
    await s.toolstack.execTool(s.ctx, AddShapeOp.fromTools(s.ctx, ShapeTypes.RECT, 0, 0, 10, 10));
    const id = s.doc.activeShape;

    await s.toolstack.execTool(s.ctx, TranslateShapesOp.of([id], 5, 6));
    expect(s.doc.getShape(id)!.x1).toBe(5);

    await s.toolstack.undo();
    await s.toolstack.undo();
    expect(s.doc.getShape(id)).toBeUndefined();

    await s.toolstack.redo();
    await s.toolstack.redo();
    const shape = s.doc.getShape(id)!;
    expect([shape.x1, shape.y1, shape.x2, shape.y2]).toEqual([5, 6, 15, 16]);
  });

  test("shape.translate with no ids moves the selection, and is refused without one", async () => {
    const s = setup();
    expect(TranslateShapesOp.canRun(s.ctx, new TranslateShapesOp())).toMatchObject({
      reason: expect.stringContaining("selected"),
    });

    s.doc.setSelection([s.ids[0], s.ids[2]], s.ids[2]);
    const op = new TranslateShapesOp();
    op.inputs.dx.setValue(-1);

    const { after } = await roundTrip(s, op);
    expect(after.layers[1].shapes.map((shape) => shape.x1)).toEqual([-1, 100, 199]);
  });

  test("shape.select sets, adds to and toggles the selection", async () => {
    const s = setup();
    const [a, b] = s.ids;

    await selects(s, SelectShapesOp.of([a]));
    expect(s.doc.selection).toEqual([a]);

    await selects(s, SelectShapesOp.of([b], SelectModes.ADD));
    expect(s.doc.selection).toEqual([a, b]);

    await selects(s, SelectShapesOp.of([a], SelectModes.TOGGLE));
    expect(s.doc.selection).toEqual([b]);
    expect(s.doc.activeShape).toBe(b);
  });

  test("shape.select makes the shapes' layer active first", async () => {
    const s = setup();
    const raster = s.doc.layers[0];
    s.doc.setActiveLayer(raster.id);

    const { after } = await selects(s, SelectShapesOp.of([s.ids[1]]));
    expect(after.active).toBe(s.layer.id);
    expect(after.selection).toEqual([s.ids[1]]);
  });

  test("shape.select_all and shape.select_none", async () => {
    const s = setup();

    await selects(s, new SelectAllShapesOp());
    expect(s.doc.selection).toEqual(s.ids);

    await selects(s, new SelectNoneOp());
    expect(s.doc.selection).toEqual([]);
    expect(SelectNoneOp.canRun(s.ctx)).toMatchObject({
      reason: expect.stringContaining("selected"),
    });
  });

  test("shape.delete removes the selection and undo puts each shape back in its place", async () => {
    const s = setup();
    s.doc.setSelection([s.ids[0], s.ids[2]], s.ids[0]);

    const { after } = await roundTrip(s, new DeleteShapesOp());
    expect(after.layers[1].shapes.map((shape) => shape.id)).toEqual([s.ids[1]]);
    expect(after.selection).toEqual([]);
  });

  test("shape.duplicate copies the selection, offset, and selects the copies under the same ids on redo", async () => {
    const s = setup();
    s.doc.setSelection([s.ids[1]], s.ids[1]);

    const { after } = await roundTrip(s, new DuplicateShapesOp());
    const copy = after.layers[1].shapes[3];
    expect(copy.x1).toBe(100 + DUPLICATE_OFFSET);
    expect(after.selection).toEqual([copy.id]);
  });

  test("shape.order raises and lowers the selection by one place, and refuses at the end", async () => {
    const s = setup();
    const [a, b, c] = s.ids;
    s.doc.setSelection([a], a);

    const raise = new OrderShapesOp();
    raise.inputs.dir.setValue(1);
    await roundTrip(s, raise);
    expect(s.layer.shapes.map((shape) => shape.id)).toEqual([b, a, c]);

    s.doc.setSelection([c], c);
    const again = new OrderShapesOp();
    again.inputs.dir.setValue(1);
    expect(OrderShapesOp.canRun(s.ctx, again)).toMatchObject({
      reason: expect.stringContaining("top"),
    });

    expect(steppedOrder([1, 2, 3], new Set([1, 2]), 1)).toEqual([3, 1, 2]);
    expect(steppedOrder([1, 2, 3], new Set([2, 3]), -1)).toEqual([2, 3, 1]);
  });

  test("each shape command is refused on a raster, hidden or locked layer, each with its own reason", () => {
    const s = setup();
    s.doc.setSelection([s.ids[0]], s.ids[0]);

    s.layer.visible = false;
    const hidden = DeleteShapesOp.canRun(s.ctx);
    s.layer.visible = true;
    s.layer.locked = true;
    const locked = DeleteShapesOp.canRun(s.ctx);
    s.layer.locked = false;
    s.doc.setActiveLayer(s.doc.layers[0].id);
    const raster = AddShapeOp.canRun(s.ctx);

    expect(hidden).toMatchObject({ reason: expect.stringContaining("hidden") });
    expect(locked).toMatchObject({ reason: expect.stringContaining("locked") });
    expect(raster).toMatchObject({ reason: expect.stringContaining("raster") });
  });

  test("F15 (U21): in paint mode the shape edits are refused, and a redo there still reapplies", async () => {
    const s = setup();
    s.doc.setSelection([s.ids[0]], s.ids[0]);
    await s.toolstack.execTool(s.ctx, new DeleteShapesOp());
    await s.toolstack.undo();

    s.state.tools.mode = ToolModes.PAINT;
    const refused = { reason: "Shapes can be edited only in shape mode." };
    for (const op of [
      CopyShapesOp,
      CutShapesOp,
      DuplicateShapesOp,
      DeleteShapesOp,
      SelectAllShapesOp,
    ]) {
      expect(op.canRun(s.ctx), op.name).toEqual(refused);
    }
    expect(OrderShapesOp.canRun(s.ctx)).toEqual(refused);

    // the canvas shows no selection in paint mode, but the redo restores what undo put back
    await s.toolstack.redo();
    expect(s.layer.shapes.map((shape) => shape.id)).toEqual(s.ids.slice(1));
  });
});

describe("the clipboard", () => {
  test("paste is refused with an empty clipboard and allowed after a copy", async () => {
    const s = setup();
    memoryClipboard();

    await expect(PasteShapesOp.canRun(s.ctx)).resolves.toMatchObject({
      reason: expect.stringContaining("no shapes"),
    });

    s.doc.setSelection([s.ids[0]], s.ids[0]);
    await s.toolstack.execTool(s.ctx, new CopyShapesOp());
    expect(s.toolstack.length).toBe(0);

    await expect(PasteShapesOp.canRun(s.ctx)).resolves.toBe(true);
  });

  test("paste adds copies with new ids, selects them, and redo keeps the ids", async () => {
    const s = setup();
    memoryClipboard();
    s.doc.setSelection([s.ids[0], s.ids[1]], s.ids[1]);
    await s.toolstack.execTool(s.ctx, new CopyShapesOp());

    const { after } = await roundTrip(s, new PasteShapesOp());
    const pasted = after.layers[1].shapes.slice(3);
    expect(pasted.map((shape) => shape.x1)).toEqual([0, 100]);
    expect(pasted.every((shape) => !s.ids.includes(shape.id))).toBe(true);
    expect(after.selection).toEqual(pasted.map((shape) => shape.id));
  });

  test("text without the marker on the clipboard is not shapes", async () => {
    const s = setup();
    const board = memoryClipboard();
    board.text = '[{"type":0}]';

    await expect(PasteShapesOp.canRun(s.ctx)).resolves.toMatchObject({
      reason: expect.any(String),
    });
  });

  test("shapes whose marker line came back with a CRLF ending still paste", async () => {
    const s = setup();
    const board = memoryClipboard();
    s.doc.setSelection([s.ids[0]], s.ids[0]);
    await s.toolstack.execTool(s.ctx, new CopyShapesOp());
    board.text = board.text.replace("\n", "\r\n");

    await expect(PasteShapesOp.canRun(s.ctx)).resolves.toBe(true);
  });

  test("where the system clipboard cannot be read, the copy kept in the app is pasted", async () => {
    const s = setup();
    setClipboardBackend({
      readText : () => Promise.reject(new Error("not allowed")),
      writeText: () => Promise.reject(new Error("not allowed")),
    });
    s.doc.setSelection([s.ids[2]], s.ids[2]);
    await s.toolstack.execTool(s.ctx, new CopyShapesOp());

    await expect(PasteShapesOp.canRun(s.ctx)).resolves.toBe(true);
  });

  test("cut copies, then deletes as shape.delete does", async () => {
    const s = setup();
    const board = memoryClipboard();
    s.doc.setSelection([s.ids[1]], s.ids[1]);

    const { after } = await roundTrip(s, new CutShapesOp());
    expect(after.layers[1].shapes.map((shape) => shape.id)).toEqual([s.ids[0], s.ids[2]]);
    expect(board.text).toContain('"x1":100');
  });
});

describe("shape gestures", () => {
  type Host = {
    eventToDoc(e: PointerEvent): [number, number];
    shapePreview: ShapePreview | undefined;
  };

  function host(): Host {
    return { eventToDoc: (e) => [e.clientX, e.clientY], shapePreview: undefined };
  }

  function pointer(type: string, x: number, y: number, shiftKey = false) {
    return new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, shiftKey });
  }

  interface Moves {
    on_pointermove(e: PointerEvent): void;
    on_pointerup(e: PointerEvent): void;
    on_pointercancel(e: PointerEvent): void;
  }

  /** A gesture's op with the handler that hears its events. */
  type Gesture = [ToolOp, ShapeGesture & Moves];

  const create = (h: Host, x: number, y: number, type: number): Gesture => [
    new CreateShapeOp(),
    new CreateShapeHandler(h, press(x, y), x, y, type),
  ];
  const pick = (h: Host, x: number, y: number, id: number): Gesture => [
    PickDragOp.of(id),
    new PickDragHandler(h, press(x, y), x, y),
  ];
  const box = (h: Host, x: number, y: number): Gesture => [
    new BoxSelectOp(),
    new BoxSelectHandler(h, press(x, y), x, y),
  ];

  /** Starts a gesture, drags it through `points` and releases at the last one. */
  async function gesture(
    s: Setup,
    [op, handler]: Gesture,
    points: [number, number][],
    shiftKey = false
  ) {
    await s.toolstack.execTool(s.ctx, op, undefined, { handler });
    for (const [x, y] of points) {
      handler.on_pointermove(pointer("pointermove", x, y));
    }
    const [x, y] = points[points.length - 1];
    handler.on_pointerup(pointer("pointerup", x, y, shiftKey));
    await handler.followUp;
    await s.toolstack.idle();
  }

  function press(x: number, y: number) {
    return pointer("pointerdown", x, y);
  }

  test("shape.create leaves one entry, a new shape between the press and the release", async () => {
    const s = setup();
    const h = host();

    await gesture(s, create(h, 300, 300, ShapeTypes.ELLIPSE), [
      [320, 310],
      [360, 340],
    ]);

    expect(s.toolstack.length).toBe(1);
    const shape = s.doc.getShape(s.doc.activeShape)!;
    expect(shape).toBeInstanceOf(EllipseShape);
    expect([shape.x1, shape.y1, shape.x2, shape.y2]).toEqual([300, 300, 360, 340]);
    expect(h.shapePreview).toBeUndefined();
  });

  test("shape.pick_drag without a drag selects the shape, with Shift toggling, and leaves no entry", async () => {
    const s = setup();
    const [a, b] = s.ids;
    s.doc.setSelection([a], a);

    await gesture(s, pick(host(), 110, 10, b), [[111, 11]], true);
    expect(s.doc.selection).toEqual([a, b]);
    expect(s.toolstack.length).toBe(0);
  });

  test("a press and drag on an unselected shape moves it alone and leaves one entry", async () => {
    const s = setup();
    const [a, b] = s.ids;
    s.doc.setSelection([a], a);

    await gesture(s, pick(host(), 110, 10, b), [
      [130, 15],
      [150, 20],
    ]);

    expect(s.toolstack.length).toBe(1);
    expect(s.doc.getShape(a)!.x1).toBe(0);
    expect(s.doc.getShape(b)!.x1).toBe(140);
    expect(s.doc.selection).toEqual([b]);
  });

  test("a drag on a selected shape moves the whole selection", async () => {
    const s = setup();
    const [a, b] = s.ids;
    s.doc.setSelection([a, b], a);

    await gesture(s, pick(host(), 10, 10, a), [[30, 10]]);

    expect(s.doc.getShape(a)!.x1).toBe(20);
    expect(s.doc.getShape(b)!.x1).toBe(120);
    expect(s.toolstack.length).toBe(1);
  });

  test("shape.box_select selects the shapes the box touches, and leaves no entry", async () => {
    const s = setup();

    await gesture(s, box(host(), 40, 40), [
      [80, 60],
      [120, 70],
    ]);

    expect(s.doc.selection).toEqual([s.ids[0], s.ids[1]]);
    expect(s.toolstack.length).toBe(0);
  });

  test("a click on empty canvas with nothing selected leaves no entry", async () => {
    const s = setup();

    await gesture(s, box(host(), 500, 500), [[501, 500]]);
    expect(s.toolstack.length).toBe(0);
  });

  test("each gesture cancelled with Escape leaves no entry and no preview", async () => {
    const s = setup();
    const h = host();
    const gestures = [
      create(h, 300, 300, ShapeTypes.RECT),
      pick(h, 10, 10, s.ids[0]),
      box(h, 400, 400),
    ];
    const before = snapshot(s);

    for (const [op, handler] of gestures) {
      await s.toolstack.execTool(s.ctx, op, undefined, { handler });
      handler.on_pointermove(pointer("pointermove", 450, 450));
      expect(h.shapePreview).toBeDefined();

      handler.on_keydown(new KeyboardEvent("keydown", { key: "Escape" }));
      await s.toolstack.idle();
      expect(h.shapePreview).toBeUndefined();
      expect(handler.followUp).toBeUndefined();
    }

    expect(s.toolstack.length).toBe(0);
    expect(snapshot(s)).toEqual(before);
  });

  test("a gesture checks again as it starts, and needs a press on a canvas", async () => {
    const s = setup();
    s.layer.locked = true;
    // started past the toolstack, which asks `canRun` itself
    const [op, handler] = create(host(), 5, 5, ShapeTypes.RECT);
    handler.op = op as CreateShapeOp;
    expect(() => handler.start(s.ctx)).toThrow(/locked/);

    s.layer.locked = false;
    const run = s.toolstack.execTool(s.ctx, new BoxSelectOp());
    await expect(run).rejects.toThrow(/press on a canvas/);
  });

  test("a pointer cancel ends a gesture the same way", async () => {
    const s = setup();
    const h = host();
    const [op, handler] = pick(h, 10, 10, s.ids[0]);

    await s.toolstack.execTool(s.ctx, op, undefined, { handler });
    handler.on_pointermove(pointer("pointermove", 60, 10));
    handler.on_pointercancel(pointer("pointercancel", 60, 10));
    await s.toolstack.idle();

    expect(s.toolstack.length).toBe(0);
    expect(s.doc.getShape(s.ids[0])!.x1).toBe(0);
    expect(handler.host).toBeUndefined();
  });
});
