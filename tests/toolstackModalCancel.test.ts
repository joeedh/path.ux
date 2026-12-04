import { describe, expect, test } from "vitest";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { ToolOp } from "../scripts/path-controller/toolsys/toolop";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";

// A modal op that is cancelled leaves the stack as it found it, and the memory size cached
// while it ran is cleared when it ends

// the screen module normally sets this; a modal push locks the active area through it
_setModalAreaClass({ lock() {}, unlock() {} });

const ctx = { state: {}, api: {}, toolstack: undefined, screen: {} } as unknown as ContextLike;

function stack() {
  const ts = new ToolStack(ctx);
  (ctx as unknown as { toolstack: unknown }).toolstack = ts;
  return ts;
}

let counter = 0;

/** An undoable op that adds one to `counter`. */
class AddOp extends ToolOp {
  static tooldef() {
    return { toolpath: "test_cancel.add", uiname: "Add", inputs: {}, outputs: {} };
  }

  undoPre() {}

  undo() {
    counter--;
  }

  exec() {
    counter++;
  }
}

/** An undoable modal op whose size grows while it runs, as a stroke's does. */
class GrowOp extends ToolOp {
  bytes = 10;
  undone = false;

  static tooldef() {
    return {
      toolpath: "test_cancel.grow",
      uiname  : "Grow",
      is_modal: true,
      inputs  : {},
      outputs : {},
    };
  }

  undoPre() {}

  undo() {
    this.undone = true;
  }

  exec() {}

  calcUndoMem() {
    return this.bytes;
  }
}

describe("modal cancel", () => {
  test("a cancelled modal op puts back the redo entries its start displaced", async () => {
    counter = 0;
    const ts = stack();
    const a = new AddOp();
    const b = new AddOp();

    await ts.execTool(ctx, a);
    await ts.execTool(ctx, b);
    await ts.undo();
    expect(counter).toBe(1);

    const modal = new GrowOp();
    await ts.execTool(ctx, modal);
    expect(ts.modal_running).toBe(true);
    modal.modalEnd(true);
    await ts.idle();

    expect(modal.undone).toBe(true);
    expect(ts.cur).toBe(0);
    expect(Array.from(ts)).toEqual([a, b]);

    await ts.redo();
    expect(counter).toBe(2);
  });

  test("a cancel finds another op at the head, and leaves it and the stack alone", async () => {
    counter = 0;
    const ts = stack();
    const modal = new GrowOp();

    await ts.execTool(ctx, modal);
    // a gesture that commits by running another op before it ends
    const commit = new AddOp();
    await ts.execTool(ctx, commit);
    expect(counter).toBe(1);

    modal.modalEnd(true);
    await ts.idle();

    expect(counter).toBe(1);
    expect(modal.undone).toBe(false);
    expect(Array.from(ts)).toEqual([modal, commit]);
    expect(ts.cur).toBe(1);
  });

  test("the size cached while a modal op ran is cleared when it ends", async () => {
    const ts = stack();
    const modal = new GrowOp();

    await ts.execTool(ctx, modal);
    expect(ts.modal_running).toBe(true);
    expect(ts.calcMemSize(ctx)).toBe(10);

    modal.bytes = 5000;
    modal.modalEnd(false);
    await ts.idle();

    expect(ts.calcMemSize(ctx)).toBe(5000);
  });
});
