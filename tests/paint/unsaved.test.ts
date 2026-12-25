import { describe, expect, test } from "vitest";
import { getDataPathToolOp, ToolOp, type ContextLike } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { setPathValueUndo } from "../../scripts/core/base/ui_base_datapath";
import type { UIBase } from "../../scripts/core/ui_base";
import { PaintAppState } from "../../paint/core/appstate";
import { StrokeOp } from "../../paint/ops/stroke";
import { ViewZoomOp, type ViewHost } from "../../paint/ops/view_ops";
import { register, registerUndoRedo, SimpleAppNewOp } from "../../scripts/simple/app_ops";

// F23: doc.unsaved is true when a save would write what the file does not hold. It may be true
// once too often; it must not be false while something unsaved would be lost

const NO_SCREEN = { doScreen: false };

// the library's file commands, and undo and redo, as the app's start registers them
registerUndoRedo();
if (!ToolOp.isRegistered(SimpleAppNewOp)) {
  register();
}
// the screen module normally sets this; a modal push locks the active area through it
_setModalAreaClass({ lock() {}, unlock() {} });

function app(state = new PaintAppState()) {
  const ctx = state.ctx as unknown as ContextLike;
  const unsaved = () => state.api.getValue(ctx, "doc.unsaved");
  const run = (path: string) => state.api.execTool(ctx, path).catch(() => undefined);
  return { state, ctx, unsaved, run };
}

/** An app with a file just opened from `from`'s save. */
function opened(from: PaintAppState) {
  const { state } = app();
  state.loadFileSync(from.saveFileSync(undefined, NO_SCREEN), NO_SCREEN);
  return app(state);
}

describe("doc.unsaved", () => {
  test("a new app has nothing unsaved", () => {
    expect(app().unsaved()).toBe(false);
  });

  test("an undoable command sets it", async () => {
    const { run, unsaved } = app();
    await run("layer.add(type='RASTER')");
    expect(unsaved()).toBe(true);
  });

  test("a command that is no undo step sets it, since the active layer is saved", async () => {
    const { state, run, unsaved } = app();
    await run("layer.add(type='RASTER')");
    const bottom = state.doc.layers[0].id;
    state.doc.edited = false;
    await run(`layer.set_active(id=${bottom})`);
    expect(state.doc.activeLayer).toBe(bottom);
    expect(unsaved()).toBe(true);
  });

  test("a stroke's gesture sets it as it starts", async () => {
    const { state, ctx, unsaved } = app();
    const op = StrokeOp.fromBrush(ctx, 40, 40);
    await state.toolstack.execTool(ctx, op);
    const stroke = state.toolstack.gestureOf(op)!;
    expect(stroke.running).toBe(true);
    expect(unsaved()).toBe(true);
    stroke.end();
    await state.toolstack.idle();
    expect(unsaved()).toBe(true);
  });

  test("a withdrawn stroke puts back the flag it found, as it puts back the pixels", async () => {
    const { state, ctx, unsaved } = app();
    const op = StrokeOp.fromBrush(ctx, 40, 40);
    await state.toolstack.execTool(ctx, op);
    state.toolstack.gestureOf(op)!.end(true);
    await state.toolstack.idle();
    expect(state.toolstack.length).toBe(0);
    expect(unsaved()).toBe(false);
  });

  test("a view command leaves it clear: the view is saved, but it is not work", async () => {
    const { state, ctx, unsaved } = app();
    let steps = 0;
    const host: ViewHost = {
      getView: () => ({ panX: 0, panY: 0, zoom: 1 }),
      setView() {},
      zoomStep() {
        steps++;
      },
      fitView() {},
      actualSize() {},
    };
    await state.toolstack.execTool(ctx, ViewZoomOp.about(1, 10, 10, host));
    expect(steps).toBe(1);
    expect(unsaved()).toBe(false);
  });

  test("a refused command leaves it clear", async () => {
    const { state, run, unsaved } = app();
    await run("layer.delete()");
    expect(state.doc.layers.length).toBe(1);
    expect(unsaved()).toBe(false);
  });

  // a value typed into the Document tab's width box is such a widget edit, which builds no step
  test("a write to a read-only field leaves it clear", async () => {
    const { state, ctx, unsaved } = app();
    // the members a widget's edit reads off the widget
    const widget = {
      _id        : 1,
      pathUndoGen: 0,
      ctx,
      getAttribute: () => null,
      pathSocketUpdate() {},
    } as unknown as UIBase;
    await setPathValueUndo(widget, ctx, "doc.width", 9);
    expect(state.doc.width).not.toBe(9);
    expect(state.toolstack.length).toBe(0);
    expect(unsaved()).toBe(false);
  });

  test("an undo with nothing to undo leaves it clear", async () => {
    const { state, ctx, unsaved } = app();
    await expect(state.api.execTool(ctx, "app.undo()")).rejects.toThrow(/Nothing to undo/);
    expect(unsaved()).toBe(false);
  });

  test("an undo and a redo each set it again", async () => {
    const { state, run, unsaved } = app();
    await run("layer.add(type='RASTER')");
    state.doc.edited = false;
    await state.toolstack.undo();
    expect(unsaved()).toBe(true);
    state.doc.edited = false;
    await state.toolstack.redo();
    expect(unsaved()).toBe(true);
  });

  test("a fold into the last step sets it", async () => {
    const { state, ctx, unsaved } = app();
    const opacity = `doc.layers[${state.doc.layers[0].id}].opacity`;
    const set = (value: number) =>
      state.toolstack.foldOrExec(
        ctx,
        getDataPathToolOp().create(ctx, opacity, value, "test") as ToolOp
      );
    await set(0.5);
    const steps = state.toolstack.length;
    state.doc.edited = false;
    await set(0.25);
    expect(state.toolstack.length).toBe(steps);
    expect(unsaved()).toBe(true);
  });

  test("a tool setting changed with no tool sets it, and changed back clears it", () => {
    const { state, ctx, unsaved } = app();
    state.api.setValue(ctx, "tools.brush.radius", 30);
    expect(unsaved()).toBe(true);
    state.api.setValue(ctx, "tools.brush.radius", 12);
    expect(unsaved()).toBe(false);
  });

  // F19: with the switch off a brush field writes directly, as above; with it on the field writes
  // through an undoable set, which marks the picture edited, and an undo leaves the mark as an
  // undone stroke does. The field decides that, so this writes as such a field does
  test("an undoable write of a brush setting, as a field makes with the switch on, sets it, and its undo leaves it set", async () => {
    const { state, ctx, unsaved } = app();
    const radius = `tools.brushes[${state.tools.activeBrush}].radius`;
    await state.toolstack.foldOrExec(
      ctx,
      getDataPathToolOp().create(ctx, radius, 30, "t") as ToolOp
    );
    expect(state.toolstack.length).toBe(1);
    expect(unsaved()).toBe(true);
    await state.toolstack.undo();
    expect(state.api.getValue(ctx, radius)).toBe(12);
    expect(unsaved()).toBe(true);
  });

  test("brush.step_radius sets it in both positions, and its reverse leaves it set", async () => {
    for (const on of [false, true]) {
      const { state, run, unsaved } = app();
      state.settings.brushUndo = on;
      await run("brush.step_radius(dir=1)");
      expect(unsaved()).toBe(true);
      await run("brush.step_radius(dir=-1)");
      // a tool run marks the picture edited whether or not it is a step, as it did before F19
      expect(unsaved()).toBe(true);
    }
  });

  test("New clears it", async () => {
    const { state, run, unsaved } = app();
    await run("layer.add(type='RASTER')");
    state.api.setValue(state.ctx as unknown as ContextLike, "tools.strokeWidth", 7);
    state.createNewFile();
    expect(unsaved()).toBe(false);
  });

  test("a file opened is clear, and a fold after it sets it", async () => {
    const { state: from, run } = app();
    await run("layer.add(type='RASTER')");
    const { state, ctx, unsaved } = opened(from);
    expect(unsaved()).toBe(false);
    await state.toolstack.foldOrExec(
      ctx,
      getDataPathToolOp().create(
        ctx,
        `doc.layers[${state.doc.layers[0].id}].opacity`,
        0.5,
        "t"
      ) as ToolOp
    );
    expect(unsaved()).toBe(true);
  });

  test("a file the load had to repair is unsaved, since the repair is not in it yet", () => {
    const { state: from } = app();
    from.tools.brushes.length = 0;
    const { state, unsaved } = opened(from);
    expect(state.tools.brushes.length).toBeGreaterThan(0);
    expect(unsaved()).toBe(true);
  });

  test("the flag is not saved: a file saved while unsaved opens clear", async () => {
    const { state: from, run } = app();
    await run("layer.add(type='RASTER')");
    expect(app(from).unsaved()).toBe(true);
    expect(opened(from).unsaved()).toBe(false);
  });
});
