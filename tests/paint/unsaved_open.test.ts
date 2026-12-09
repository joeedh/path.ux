import { describe, expect, test, vi } from "vitest";
import { ToolOp, type ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { ToolSettings } from "../../paint/model/toolsettings";
import { ViewZoomOp, type ViewHost } from "../../paint/ops/view_ops";
import { register, registerUndoRedo, SimpleAppNewOp } from "../../scripts/simple/app_ops";

// F23: a change made while an open dialog is open is not lost. The app's Open notes the picture
// as it lets the library's Open go ahead, and every load from a dialog refuses a changed picture

registerUndoRedo();
if (!ToolOp.isRegistered(SimpleAppNewOp)) {
  register();
}

const NO_SCREEN = { doScreen: false };
// a load as the library's open dialog makes it (app_ops.ts openAppFile)
const FROM_DIALOG = { doScreen: false, fromFileOp: true };

function app() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const unsaved = () => state.api.getValue(ctx, "doc.unsaved");
  const run = async (path: string) => {
    await state.api.execTool(ctx, path).catch(() => undefined);
    await state.toolstack.idle();
  };
  return { state, ctx, unsaved, run };
}

const REFUSED = "The picture changed while the file dialog was open, so nothing was opened.";

/** A file of three layers to open. */
async function threeLayers() {
  const from = app();
  await from.run("layer.add(type='RASTER')");
  await from.run("layer.add(type='RASTER')");
  return from.state.saveFileSync(undefined, NO_SCREEN);
}

describe("a load from an open dialog", () => {
  test("is refused when the picture changed while the dialog was open, and keeps everything", async () => {
    const { state, unsaved, run } = app();
    const file = await threeLayers();
    await run("paint.open()");
    await run("layer.add(type='RASTER')");
    const doc = state.doc;
    expect(() => state.loadFileSync(file, FROM_DIALOG)).toThrow(REFUSED);
    expect(state.doc).toBe(doc);
    expect(state.doc.layers.length).toBe(2);
    expect(state.toolstack.length).toBe(1);
    expect(unsaved()).toBe(true);
  });

  test("is refused after a change and its exact undo", async () => {
    const { state, run } = app();
    const file = await threeLayers();
    await run("paint.open()");
    await run("layer.add(type='RASTER')");
    await run("app.undo()");
    expect(state.doc.layers.length).toBe(1);
    expect(() => state.loadFileSync(file, FROM_DIALOG)).toThrow(REFUSED);
  });

  test("is refused when a tool setting changed while the dialog was open", async () => {
    const { state, run } = app();
    const file = await threeLayers();
    await run("paint.open()");
    state.tools.strokeWidth += 3;
    expect(() => state.loadFileSync(file, FROM_DIALOG)).toThrow(REFUSED);
  });

  test("goes ahead when nothing changed, a setting changed back, or only the view moved", async () => {
    const { state, ctx, unsaved, run } = app();
    await run("paint.open()");
    state.tools.strokeWidth += 3;
    state.tools.strokeWidth -= 3;
    const host: ViewHost = {
      getView: () => ({ panX: 0, panY: 0, zoom: 1 }),
      setView() {},
      zoomStep() {},
      fitView() {},
      actualSize() {},
    };
    await state.toolstack.execTool(ctx, ViewZoomOp.about(1, 10, 10, host));
    state.loadFileSync(await threeLayers(), FROM_DIALOG);
    expect(state.doc.layers.length).toBe(3);
    expect(unsaved()).toBe(false);
  });

  // C10: a load never uses the note up, so each dialog answered after the change is refused
  test("with two dialogs open and a change, both loads are refused", async () => {
    const { state, run } = app();
    const file = await threeLayers();
    await run("paint.open()");
    await run("paint.open()");
    await run("layer.add(type='RASTER')");
    expect(() => state.loadFileSync(file, FROM_DIALOG)).toThrow(REFUSED);
    expect(() => state.loadFileSync(file, FROM_DIALOG)).toThrow(REFUSED);
    expect(state.doc.layers.length).toBe(2);
  });

  // once too cautious, and nothing is lost: the first load is a change of its own
  test("with two dialogs open and no change, the first loads and the second is refused", async () => {
    // a load's settings never compare equal to the old ones, so they are made to, and only the
    // load's own count tells the two loads apart
    const same = vi.spyOn(ToolSettings.prototype, "fingerprint").mockReturnValue("same");
    try {
      const { state, run } = app();
      const file = state.saveFileSync(undefined, NO_SCREEN);
      await run("paint.open()");
      await run("paint.open()");
      state.loadFileSync(file, FROM_DIALOG);
      expect(state.doc.layers.length).toBe(1);
      expect(() => state.loadFileSync(file, FROM_DIALOG)).toThrow(REFUSED);
    } finally {
      same.mockRestore();
    }
  });

  test("the count is not reset by New: three edits after it do not match a note taken at three", async () => {
    const { state, run } = app();
    const file = await threeLayers();
    for (let i = 0; i < 3; i++) {
      await run("layer.add(type='RASTER')");
    }
    await run("paint.discard_and_open()");
    await run("app.new()");
    for (let i = 0; i < 3; i++) {
      await run("layer.add(type='RASTER')");
    }
    expect(() => state.loadFileSync(file, FROM_DIALOG)).toThrow(REFUSED);
  });

  test("a dismissed dialog, a change, then Discard and Open: its load goes ahead", async () => {
    const { state, run } = app();
    await run("paint.open()");
    await run("layer.add(type='RASTER')");
    await run("paint.discard_and_open()");
    state.loadFileSync(await threeLayers(), FROM_DIALOG);
    expect(state.doc.layers.length).toBe(3);
  });

  // no route in the app loads from a dialog the app's Open did not let through
  test("a dismissed dialog, a change, then a dialog's load the app's Open did not let through: refused", async () => {
    const { state, run } = app();
    const file = await threeLayers();
    await run("paint.open()");
    await run("layer.add(type='RASTER')");
    expect(() => state.loadFileSync(file, FROM_DIALOG)).toThrow(REFUSED);
  });

  test("a dismissed dialog, a change, then a load that is no dialog's: it goes ahead", async () => {
    const { state, run } = app();
    await run("paint.open()");
    await run("layer.add(type='RASTER')");
    state.loadFileSync(await threeLayers(), NO_SCREEN);
    expect(state.doc.layers.length).toBe(3);
  });
});

// C8: the question's Cancel, and Discard before an Open whose dialog is dismissed, keep a flag
// that a setting put back has cleared
describe("the question's buttons", () => {
  async function askedThenPutBack() {
    const { state, unsaved, run } = app();
    const radius = state.tools.brush.radius;
    state.tools.brush.radius = radius + 5;
    expect(unsaved()).toBe(true);
    await run("paint.open()");
    state.tools.brush.radius = radius;
    expect(unsaved()).toBe(false);
    return { unsaved, run };
  }

  test("Cancel leaves a cleared flag clear", async () => {
    const { unsaved, run } = await askedThenPutBack();
    await run("paint.keep_unsaved()");
    expect(unsaved()).toBe(false);
  });

  test("Discard before an Open whose dialog is dismissed leaves a cleared flag clear", async () => {
    const { unsaved, run } = await askedThenPutBack();
    await run("paint.discard_and_open()");
    expect(unsaved()).toBe(false);
  });
});
