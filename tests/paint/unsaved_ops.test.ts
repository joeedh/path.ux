import { afterEach, describe, expect, test } from "vitest";
import { ToolOp, type ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { ToolPaths } from "../../paint/core/toolpaths";
import { setDiscardQuestion, type DiscardKind } from "../../paint/ops/unsaved_ops";
import { register, registerUndoRedo, SimpleAppNewOp } from "../../scripts/simple/app_ops";

// F23: New and Open run at once with nothing unsaved and ask first otherwise; Discard runs the
// library's New or Open, Cancel keeps the picture. None of the app's ops is an undo step

afterEach(() => setDiscardQuestion(undefined));

// the library's file commands, and undo and redo, as the app's start registers them
registerUndoRedo();
if (!ToolOp.isRegistered(SimpleAppNewOp)) {
  register();
}

function app() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const asked: (DiscardKind | "closed")[] = [];
  setDiscardQuestion({
    ask: (kind) => asked.push(kind),
    close: () => asked.push("closed"),
    openAt: () => false,
  });
  // the toolpaths each run reaches the stack with, the library's queued ones included
  const ran: string[] = [];
  const execTool = state.toolstack.execTool.bind(state.toolstack);
  state.toolstack.execTool = (c, op, e) => {
    ran.push((op.constructor as unknown as { tooldef(): { toolpath: string } }).tooldef().toolpath);
    return execTool(c, op, e);
  };
  const run = async (path: string) => {
    await state.api.execTool(ctx, path).catch(() => undefined);
    await state.toolstack.idle();
  };
  return { state, run, asked, ran };
}

describe("New and Open with nothing unsaved", () => {
  test("New makes a new picture at once and asks nothing", async () => {
    const { state, run, asked, ran } = app();
    const before = state.doc;
    await run(ToolPaths.NEW);
    expect(asked).toEqual([]);
    expect(ran).toEqual(["paint.new", "app.new"]);
    expect(state.doc === before).toBe(false);
  });

  test("Open runs the library's Open at once and asks nothing", async () => {
    const { run, asked, ran } = app();
    await run(ToolPaths.OPEN);
    expect(asked).toEqual([]);
    expect(ran).toEqual(["paint.open", "app.open"]);
  });
});

describe("New and Open with unsaved work", () => {
  test("New asks, and keeps the picture and its flag", async () => {
    const { state, run, asked, ran } = app();
    await run("layer.add(type='RASTER')");
    const before = state.doc;
    const steps = [state.toolstack.length, state.toolstack.cur];
    await run(ToolPaths.NEW);
    expect(asked).toEqual(["new"]);
    expect(ran).toEqual(["layer.add", "paint.new"]);
    expect(state.doc === before).toBe(true);
    expect(state.doc.edited).toBe(true);
    expect([state.toolstack.length, state.toolstack.cur]).toEqual(steps);
  });

  test("Open asks before opening", async () => {
    const { run, asked, ran } = app();
    await run("layer.add(type='RASTER')");
    await run(ToolPaths.OPEN);
    expect(asked).toEqual(["open"]);
    expect(ran).toEqual(["layer.add", "paint.open"]);
  });

  test("Cancel closes the question and keeps the picture, its flag and its undo", async () => {
    const { state, run, asked } = app();
    await run("layer.add(type='RASTER')");
    const before = state.doc;
    await run(ToolPaths.NEW);
    await run("paint.keep_unsaved()");
    expect(asked).toEqual(["new", "closed"]);
    expect(state.doc === before).toBe(true);
    expect(state.doc.edited).toBe(true);
    await run("app.undo()");
    expect(state.doc.layers.length).toBe(1);
  });

  test("Discard makes a new picture with nothing unsaved and nothing to undo or redo", async () => {
    const { state, run, asked, ran } = app();
    await run("layer.add(type='RASTER')");
    await run(ToolPaths.NEW);
    await run("paint.discard_and_new()");
    expect(asked).toEqual(["new", "closed"]);
    expect(ran.slice(-2)).toEqual(["paint.discard_and_new", "app.new"]);
    expect(state.doc.layers.length).toBe(1);
    expect(state.api.getValue(state.ctx as unknown as ContextLike, "doc.unsaved")).toBe(false);
    expect([state.toolstack.length, state.toolstack.cur]).toEqual([0, -1]);
  });

  test("Discard before Open runs the library's Open, which keeps the flag until it replaces the picture", async () => {
    const { state, run, ran } = app();
    await run("layer.add(type='RASTER')");
    await run(ToolPaths.OPEN);
    await run("paint.discard_and_open()");
    expect(ran.slice(-2)).toEqual(["paint.discard_and_open", "app.open"]);
    // no file was picked here, so the picture and its flag stay
    expect(state.doc.edited).toBe(true);
  });
});

test("the File menu's New and Open, and Ctrl+O, are the app's own", () => {
  expect([ToolPaths.NEW, ToolPaths.OPEN]).toEqual(["paint.new()", "paint.open()"]);
});
