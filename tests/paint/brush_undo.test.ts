import { describe, expect, test } from "vitest";
import { getDataPathToolOp, type ContextLike, type ToolOp } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { PaintAppState } from "../../paint/core/appstate";
import { RasterLayer } from "../../paint/model/layer";
import { AddBrushOp, DeleteBrushOp } from "../../paint/ops/brush_ops";
import { StrokeOp } from "../../paint/ops/stroke";

// F20: adding and deleting a brush are undo steps, which put back the list, the active brush and
// the id generator

_setModalAreaClass({ lock() {}, unlock() {} });

/** The app's two brushes and a third, the middle one active. */
function setup() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const tools = state.tools;
  tools.addBrush("Third", 0);
  tools.activeBrush = tools.brushes[1].id;
  return { state, ctx, tools, stack: state.toolstack };
}

type Setup = ReturnType<typeof setup>;

const ids = (s: Setup) => s.tools.brushes.map((b) => b.id);

async function stroke(s: Setup) {
  const op = StrokeOp.fromBrush(s.ctx, 10, 10);
  op.inputs.points.setValue([10, 10, 60, 40]);
  await s.stack.execTool(s.ctx, op, undefined, { modal: false });
}

describe("brush.add and brush.delete on the undo stack (F20)", () => {
  test("an undone delete puts the brush back at its index, with its id, active", async () => {
    const s = setup();
    const before = ids(s);
    const deleted = s.tools.activeBrush;
    const radius = s.tools.brush.radius;

    await s.stack.execTool(s.ctx, new DeleteBrushOp());
    expect(ids(s)).toEqual(before.filter((id) => id !== deleted));
    expect(s.tools.activeBrush).not.toBe(deleted);

    await s.stack.undo();
    expect(ids(s)).toEqual(before);
    expect(s.tools.activeBrush).toBe(deleted);
    expect(s.tools.brush.radius).toBe(radius);

    await s.stack.redo();
    expect(ids(s)).toEqual(before.filter((id) => id !== deleted));
  });

  test("a redone add makes the same id, and the undo gives the id back", async () => {
    const s = setup();
    const active = s.tools.activeBrush;
    const idgen = s.tools.idgen;

    await s.stack.execTool(s.ctx, new AddBrushOp());
    const added = s.tools.activeBrush;
    expect(added).toBe(idgen);

    await s.stack.undo();
    expect(ids(s)).not.toContain(added);
    expect([s.tools.activeBrush, s.tools.idgen]).toEqual([active, idgen]);

    await s.stack.redo();
    expect(s.tools.activeBrush).toBe(added);
    expect(ids(s)[ids(s).length - 1]).toBe(added);
  });

  test("a stroke between an add and its undo is undone first, and both redo", async () => {
    const s = setup();
    const layer = s.state.doc.active as RasterLayer;
    const blank = layer.pixelHash();
    // the new brush copies the active one (F21), and a blur would leave a blank layer blank
    s.tools.activeBrush = s.tools.brushes[0].id;

    await s.stack.execTool(s.ctx, new AddBrushOp());
    const added = s.tools.activeBrush;
    await stroke(s);
    const painted = layer.pixelHash();
    expect(painted).not.toBe(blank);

    await s.stack.undo();
    expect([layer.pixelHash(), s.tools.activeBrush]).toEqual([blank, added]);
    await s.stack.undo();
    expect(ids(s)).not.toContain(added);

    await s.stack.redo();
    await s.stack.redo();
    expect([layer.pixelHash(), s.tools.activeBrush]).toEqual([painted, added]);
  });

  test("the last brush cannot be deleted, and undoing every delete gives back the list", async () => {
    const s = setup();
    const before = ids(s);
    const active = s.tools.activeBrush;

    while (DeleteBrushOp.canRun(s.ctx) === true) {
      await s.stack.execTool(s.ctx, new DeleteBrushOp());
    }
    expect(s.tools.brushes.length).toBe(1);
    expect(DeleteBrushOp.canRun(s.ctx)).toEqual({ reason: "The last brush cannot be deleted." });

    while (s.stack.cur >= 0) {
      await s.stack.undo();
    }
    expect([ids(s), s.tools.activeBrush]).toEqual([before, active]);
  });

  test("a redone delete deletes the brush it first deleted, whichever is active", async () => {
    const s = setup();
    const [first, , third] = ids(s);
    s.tools.activeBrush = first;

    await s.stack.execTool(s.ctx, new DeleteBrushOp());
    await s.stack.undo();
    // choosing a brush in the list is no undo step, so the redo survives it
    s.tools.activeBrush = third;
    await s.stack.redo();
    expect(ids(s)).not.toContain(first);
    expect(ids(s)).toContain(third);

    await s.stack.undo();
    expect([ids(s)[0], s.tools.activeBrush]).toEqual([first, first]);
  });

  test("a redone add puts back the brush the undo took, with the user's edits", async () => {
    const s = setup();
    const [draw, blur] = s.tools.brushes;
    s.tools.activeBrush = draw.id;

    await s.stack.execTool(s.ctx, new AddBrushOp());
    const made = s.tools.brush;
    const at = ids(s).indexOf(made.id);
    // brush settings are no undo step, so the redo must keep this
    made.radius = 40;
    const settings = (b: typeof made) => [b.id, b.name, b.type, b.radius, b.strength];
    const first = settings(made);

    await s.stack.undo();
    s.tools.activeBrush = blur.id;
    await s.stack.redo();
    expect(settings(s.tools.brush)).toEqual(first);
    expect(ids(s).indexOf(made.id)).toBe(at);
  });

  test("calcUndoMem counts the brush kept, and nothing once it is back in the list", async () => {
    const s = setup();
    const add = new AddBrushOp();
    await s.stack.execTool(s.ctx, add);
    expect(add.calcUndoMem()).toBe(32);

    const short = new DeleteBrushOp();
    const name = s.tools.brush.name;
    await s.stack.execTool(s.ctx, short);
    const shortMem = short.calcUndoMem();
    await s.stack.undo();
    expect(short.calcUndoMem()).toBe(32);

    // the undo put back a copy, which is the active brush again
    const brush = s.tools.brush;
    brush.name = "A brush with a much longer name";
    const long = new DeleteBrushOp();
    await s.stack.execTool(s.ctx, long);

    const curve = JSON.stringify(brush.falloff.toJSON()).length * 2;
    expect(shortMem).toBeGreaterThan(curve);
    expect(long.calcUndoMem() - shortMem).toBe((brush.name.length - name.length) * 2);
  });
});

// F19: with the switch "Undo brush changes" on, a brush field's edit is an undoable write that
// names the brush by id. The field decides that, not the stack, so these write as such a field
// does, and the orders below mix it with an add and a delete
describe("undoable brush edits, as a field makes them with the switch on, around brush.add and brush.delete", () => {
  /** Writes `value` at the setting `field` of the brush `id`, as a field does: one step. */
  async function edit(s: Setup, id: number, field: string, value: unknown) {
    const path = `tools.brushes[${id}].${field}`;
    const op = getDataPathToolOp().create(s.ctx, path, value, `edit ${s.stack.length}`) as ToolOp;
    await s.stack.foldOrExec(s.ctx, op);
  }

  test("add, edit, undo twice, redo twice: the brush is back with the edit", async () => {
    const s = setup();
    await s.stack.execTool(s.ctx, new AddBrushOp());
    const added = s.tools.activeBrush;
    await edit(s, added, "radius", 77);

    await s.stack.undo();
    expect(s.tools.getBrush(added)!.radius).not.toBe(77);
    await s.stack.undo();
    expect(s.tools.getBrush(added)).toBeUndefined();

    await s.stack.redo();
    await s.stack.redo();
    expect(s.tools.activeBrush).toBe(added);
    expect(s.tools.getBrush(added)!.radius).toBe(77);
  });

  test("edit, delete, undo twice: the brush is back with the value from before the edit", async () => {
    const s = setup();
    const id = s.tools.activeBrush;
    const before = s.tools.brush.radius;
    await edit(s, id, "radius", 77);
    await s.stack.execTool(s.ctx, new DeleteBrushOp());
    expect(s.tools.getBrush(id)).toBeUndefined();

    await s.stack.undo();
    expect(s.tools.getBrush(id)!.radius).toBe(77);
    await s.stack.undo();
    expect(s.tools.getBrush(id)!.radius).toBe(before);
  });

  test("edit brush A, choose brush B, undo: A's value goes back and B's does not change", async () => {
    const s = setup();
    const [a, b] = s.tools.brushes;
    s.tools.activeBrush = a.id;
    const aBefore = a.radius;
    const bBefore = b.radius;
    await edit(s, a.id, "radius", 77);

    s.tools.activeBrush = b.id;
    await s.stack.undo();
    expect(s.tools.getBrush(a.id)!.radius).toBe(aBefore);
    expect(s.tools.getBrush(b.id)!.radius).toBe(bBefore);
  });
});
