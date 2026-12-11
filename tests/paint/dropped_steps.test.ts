import { describe, expect, test } from "vitest";
import { ToolOp, UndoFlags, type ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { PaintToolStack } from "../../paint/core/toolstack";

// The uxmodel rule reads an undo step as `cur + dropped`, so that sum must move by exactly one at
// each push, undo and redo however many old steps the memory limit drops, and not at all otherwise

/** An undoable step that changes nothing. */
class StepOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return { toolpath: "dropped.step", uiname: "Step", inputs: {}, outputs: {} };
  }
  undoPre() {}
  undo() {}
  exec() {}
}

/** A step with no undo, which the stack runs without pushing. */
class ViewOp extends StepOp {
  static tooldef() {
    return { ...super.tooldef(), toolpath: "dropped.view", undoflag: UndoFlags.NO_UNDO };
  }
}

/** A stack whose memory limit drops every old step it may at each push, undo and redo. */
function setup() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const stack = state.toolstack;
  if (!(stack instanceof PaintToolStack)) {
    throw new Error("the app's toolstack is no PaintToolStack");
  }
  stack.memLimit = -1;
  const at = () => ({ step: stack.cur + stack.dropped, dropped: stack.dropped });
  return { stack, ctx, at };
}

describe("toolstack.dropped", () => {
  test("cur + dropped grows by one at each push past the limit", async () => {
    const { stack, ctx, at } = setup();
    for (let i = 0; i < 6; i++) {
      const before = at();
      await stack.execTool(ctx, new StepOp());
      expect(at().step).toBe(before.step + 1);
    }
    expect(stack.dropped).toBeGreaterThan(0);
  });

  test("an undo lowers it by one though it drops steps, and a redo raises it by one", async () => {
    const { stack, ctx, at } = setup();
    for (let i = 0; i < 4; i++) {
      await stack.execTool(ctx, new StepOp());
    }
    // a push leaves cur one past what the limit keeps, so the undo's own limit drops a step
    const before = at();
    await stack.undo();
    expect(at().dropped).toBeGreaterThan(before.dropped);
    expect(at().step).toBe(before.step - 1);
    await stack.redo();
    expect(at().step).toBe(before.step);
  });

  test("a push after an undo raises it by one", async () => {
    const { stack, ctx, at } = setup();
    for (let i = 0; i < 4; i++) {
      await stack.execTool(ctx, new StepOp());
    }
    await stack.undo();
    const before = at();
    await stack.execTool(ctx, new StepOp());
    expect(at().step).toBe(before.step + 1);
  });

  test("a run with no undo leaves it as it was, though its limit drops steps", async () => {
    const { stack, ctx, at } = setup();
    stack.enforceMemLimit = false;
    for (let i = 0; i < 5; i++) {
      await stack.execTool(ctx, new StepOp());
    }
    stack.enforceMemLimit = true;
    const before = at();
    await stack.execTool(ctx, new ViewOp());
    expect(at().dropped).toBeGreaterThan(before.dropped);
    expect(at().step).toBe(before.step);
  });
});
