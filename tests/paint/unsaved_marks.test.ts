import { describe, expect, test } from "vitest";
import { ToolHandler, ToolOp, UndoFlags, type ContextLike, type ToolHandlerClass } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { PaintAppState } from "../../paint/core/appstate";
import { StrokeOp } from "../../paint/ops/stroke";
import { register, registerUndoRedo, SimpleAppNewOp } from "../../scripts/simple/app_ops";

// F23: what marks the document edited, beyond doc.unsaved's own tests: a gesture withdrawn while
// another tool changed the document, a fold that never runs exec, and the tools that mark nothing

registerUndoRedo();
if (!ToolOp.isRegistered(SimpleAppNewOp)) {
  register();
}
_setModalAreaClass({ lock() {}, unlock() {} });

function app() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const unsaved = () => state.api.getValue(ctx, "doc.unsaved");
  const run = (path: string) => state.api.execTool(ctx, path).catch(() => undefined);
  return { state, ctx, unsaved, run };
}

/** A gesture that is no undo step, as a box select is, and puts nothing back of its own. */
class HoldOp extends ToolOp<{}, {}> {
  static tooldef() {
    return {
      toolpath: "test.hold",
      uiname  : "Hold",
      undoflag: UndoFlags.NO_UNDO,
      modal   : ToolHandler as ToolHandlerClass,
      inputs  : {},
      outputs : {},
    };
  }
}

/** A step whose fold changes the document without running exec. */
class FoldOp extends ToolOp<{}, {}> {
  folds = 0;

  static tooldef() {
    return { toolpath: "test.fold", uiname: "Fold", inputs: {}, outputs: {} };
  }

  undoPre() {}
  exec() {}
  undo() {}

  foldKey() {
    return "fold";
  }

  foldFrom() {
    this.folds++;
  }
}

describe("a withdrawn gesture and the flag", () => {
  test("a withdrawn stroke after an earlier edit leaves it set", async () => {
    const { state, ctx, unsaved, run } = app();
    await run("layer.add(type='RASTER')");
    const op = StrokeOp.fromBrush(ctx, 40, 40);
    await state.toolstack.execTool(ctx, op);
    state.toolstack.gestureOf(op)!.end(true);
    await state.toolstack.idle();
    expect(state.toolstack.length).toBe(1);
    expect(unsaved()).toBe(true);
  });

  // the stroke's undo puts back the active layer it began with (F16), but the count still moved
  test("a stroke withdrawn after another tool ran during it leaves the flag set", async () => {
    const { state, ctx, unsaved, run } = app();
    await run("layer.add(type='RASTER')");
    const bottom = state.doc.layers[0].id;
    state.doc.edited = false;
    const op = StrokeOp.fromBrush(ctx, 40, 40);
    await state.toolstack.execTool(ctx, op);
    await run(`layer.set_active(id=${bottom})`);
    state.toolstack.gestureOf(op)!.end(true);
    await state.toolstack.idle();
    expect(state.toolstack.length).toBe(1);
    expect(unsaved()).toBe(true);
  });

  test("a gesture with no undo step, withdrawn after a layer was added during it, leaves it set (B1)", async () => {
    const { state, ctx, unsaved, run } = app();
    const op = new HoldOp();
    await state.toolstack.execTool(ctx, op);
    await run("layer.add(type='RASTER')");
    expect(state.doc.layers.length).toBe(2);
    state.toolstack.gestureOf(op)!.end(true);
    await state.toolstack.idle();
    expect(unsaved()).toBe(true);
  });

  test("a gesture with no undo step, withdrawn with nothing else run, puts the flag back", async () => {
    const { state, ctx, unsaved } = app();
    const op = new HoldOp();
    await state.toolstack.execTool(ctx, op);
    expect(unsaved()).toBe(true);
    state.toolstack.gestureOf(op)!.end(true);
    expect(unsaved()).toBe(false);
  });
});

describe("what marks the document edited", () => {
  test("a fold that never runs exec sets it", async () => {
    const { state, ctx, unsaved } = app();
    const first = new FoldOp();
    await state.toolstack.foldOrExec(ctx, first);
    state.doc.edited = false;
    await state.toolstack.foldOrExec(ctx, new FoldOp());
    expect(first.folds).toBe(1);
    expect(unsaved()).toBe(true);
  });

  test("a Save of a clean picture leaves it clear, whether or not the save writes", async () => {
    const { unsaved, run } = app();
    await run("app.save()");
    await run("app.save_as()");
    expect(unsaved()).toBe(false);
  });

  test("an export of a clean picture leaves it clear", async () => {
    const { unsaved, run } = app();
    await run("paint.export_png()");
    expect(unsaved()).toBe(false);
  });

  test("the library's Open, which may be dismissed, leaves it clear", async () => {
    const { unsaved, run } = app();
    await run("app.open()");
    expect(unsaved()).toBe(false);
  });
});
