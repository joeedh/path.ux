import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";

// J55: a refusal clears from the status line after 4 seconds, unless something clears it first

const NO_SCREEN = { doScreen: false };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the status line's refusal timeout", () => {
  test("keeps the refusal for 4 seconds and then clears it", () => {
    const state = new PaintAppState();
    state.showRefusal("The last layer cannot be deleted.");
    vi.advanceTimersByTime(3900);
    expect(state.lastRefusal).toBe("The last layer cannot be deleted.");
    vi.advanceTimersByTime(100);
    expect(state.lastRefusal).toBe("");
  });

  test("starts again at a second refusal", () => {
    const state = new PaintAppState();
    state.showRefusal("first");
    vi.advanceTimersByTime(3000);
    state.showRefusal("second");
    vi.advanceTimersByTime(3000);
    expect(state.lastRefusal).toBe("second.");
    vi.advanceTimersByTime(1000);
    expect(state.lastRefusal).toBe("");
  });

  test("is cancelled by a command attempt", async () => {
    const state = new PaintAppState();
    state.showRefusal("first");
    await state.api.execTool(state.ctx as unknown as ContextLike, "layer.add(type='RASTER')");
    expect(state.lastRefusal).toBe("");
    // a refusal shown just before the old timer would have run keeps its full time
    vi.advanceTimersByTime(3000);
    state.showRefusal("second");
    vi.advanceTimersByTime(1500);
    expect(state.lastRefusal).toBe("second.");
    expect(vi.getTimerCount()).toBe(1);
  });

  test("is cancelled by a load", () => {
    const source = new PaintAppState();
    const data = source.saveFileSync(undefined, NO_SCREEN);
    const state = new PaintAppState();
    state.showRefusal("a reason");
    state.loadFileSync(data, NO_SCREEN);
    expect(state.lastRefusal).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });

  test("is cancelled by New", () => {
    const state = new PaintAppState();
    state.showRefusal("a reason");
    state.createNewFile();
    expect(state.lastRefusal).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });

  test("is off at Infinity", () => {
    const state = new PaintAppState();
    state.refusalTimeout = Infinity;
    state.showRefusal("a reason");
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60000);
    expect(state.lastRefusal).toBe("a reason.");
  });
});
