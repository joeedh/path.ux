import { afterEach, describe, expect, test } from "vitest";
import type { ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { PaintToolStack } from "../../paint/core/toolstack";
import { reportIfRefused, setRefusalReporter } from "../../scripts/path-controller/toolsys/refusal";

// F3 (U12): every command attempt clears the status line's refusal, and a refused one sets it again

afterEach(() => setRefusalReporter(undefined));

function app() {
  const state = new PaintAppState();
  // as paint/app.ts does
  setRefusalReporter((refusal) => state.showRefusal(refusal.reason));
  const ctx = state.ctx as unknown as ContextLike;
  const run = (path: string) =>
    state.api.execTool(ctx, path).catch((error: unknown) => {
      if (!reportIfRefused(error, ctx)) {
        throw error;
      }
    });
  return { state, run };
}

describe("the status line's refusal", () => {
  test("the app's toolstack is the one that clears it", () => {
    expect(new PaintAppState().toolstack).toBeInstanceOf(PaintToolStack);
  });

  test("a command that runs clears it", async () => {
    const { state, run } = app();
    state.showRefusal("The last layer cannot be deleted.");
    await run("layer.add(type='RASTER')");
    expect(state.lastRefusal).toBe("");
  });

  test("a refused attempt sets its own reason again", async () => {
    const { state, run } = app();
    state.showRefusal("an older reason");
    await run("layer.delete()");
    await run("layer.delete()");
    expect(state.lastRefusal).toBe("The last layer cannot be deleted.");
  });

  test("a reason the library words without a final period is given one (F4)", () => {
    const { state } = app();
    // the library's own wording (scripts/simple/app_ops.ts)
    state.showRefusal("Nothing to undo");
    expect(state.lastRefusal).toBe("Nothing to undo.");
    state.showRefusal("Done!");
    expect(state.lastRefusal).toBe("Done!");
  });

  test("an undo and a redo that run clear it", async () => {
    const { state, run } = app();
    await run("layer.add(type='RASTER')");
    state.showRefusal("a reason");
    await state.toolstack.undo();
    expect(state.lastRefusal).toBe("");

    state.showRefusal("a reason");
    await state.toolstack.redo();
    expect(state.lastRefusal).toBe("");
  });
});
