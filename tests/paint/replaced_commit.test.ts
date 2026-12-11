import { describe, expect, test } from "vitest";
import { ToolOp, type ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";

// F19: a step asked for before New or a load replaced the document does not run on the one
// that replaced it; an edit typed for one document is never written to another

/** A step that holds the toolstack until `release` is called. */
class HoldOp extends ToolOp {
  static tooldef() {
    return { toolpath: "test.hold", uiname: "Hold", inputs: {}, outputs: {} };
  }
  release!: () => void;
  readonly held = new Promise<void>((resolve) => (this.release = resolve));
  async exec() {
    await this.held;
  }
  undoPre() {}
  undo() {}
}

/** An undoable step that counts its runs. */
class CountOp extends ToolOp {
  static tooldef() {
    return { toolpath: "test.count", uiname: "Count", inputs: {}, outputs: {} };
  }
  runs = 0;
  exec() {
    this.runs++;
  }
  undoPre() {}
  undo() {}
}

describe("a step asked for before the document was replaced", () => {
  test("is refused, and the new document does not get it", async () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    const hold = new HoldOp();
    const holding = state.toolstack.execTool(ctx, hold);
    const asked = state.api.execTool(ctx, "layer.add(type='RASTER')").then(
      () => "ran",
      (error: Error) => error.message
    );
    await Promise.resolve();
    state.createNewFile();
    const layers = state.doc.layers.length;
    hold.release();
    await holding;

    expect(await asked).toBe("The document was replaced before the change could be made");
    expect(state.doc.layers.length).toBe(layers);
  });

  test("a step asked for after the replacement runs", async () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    state.createNewFile();
    const layers = state.doc.layers.length;
    await state.api.execTool(ctx, "layer.add(type='RASTER')");
    expect(state.doc.layers.length).toBe(layers + 1);
  });

  test("one step run again after the replacement runs again", async () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    const op = new CountOp();
    await state.toolstack.execTool(ctx, op);
    state.createNewFile();
    await state.toolstack.execTool(ctx, op);
    expect(op.runs).toBe(2);
  });
});
