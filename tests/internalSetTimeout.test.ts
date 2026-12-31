import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { internalSetTimeout } from "../scripts/core/ui_base";

// The timer behind internalSetTimeout when a test runner takes the window away while it is pending

const realWindow = globalThis.window;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.stubGlobal("window", realWindow);
  vi.runAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("runs each callback once its delay has passed", () => {
  const now = vi.fn();
  const later = vi.fn();
  internalSetTimeout(now);
  internalSetTimeout(later, 50);

  vi.advanceTimersByTime(10);
  expect(now).toHaveBeenCalledTimes(1);
  expect(later).not.toHaveBeenCalled();

  vi.advanceTimersByTime(60);
  expect(later).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

test("stops without an error when the window is gone, and starts again when there is one", () => {
  const pending = vi.fn();
  internalSetTimeout(pending, 50);

  vi.stubGlobal("window", undefined);
  expect(() => vi.advanceTimersByTime(100)).not.toThrow();
  expect(pending).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);

  vi.stubGlobal("window", realWindow);
  const next = vi.fn();
  internalSetTimeout(next);
  vi.advanceTimersByTime(10);
  expect(next).toHaveBeenCalledTimes(1);
  expect(pending).toHaveBeenCalledTimes(1);
});
