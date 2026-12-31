import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import type { ToolOp } from "../scripts/path-controller/toolsys/toolop";
import { FloatProperty } from "../scripts/path-controller/toolsys/toolprop";
import type { LastToolPanel } from "../scripts/widgets/ui_lasttool";

// The timers that path.ux starts on import for the whole page, which no widget or screen stops,
// when a test runner takes the window away while they run

beforeAll(async () => {
  vi.useFakeTimers();
  await import("../scripts/pathux");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(() => {
  vi.useRealTimers();
});

/** Runs the timers for `ms` with no window. */
function runWithoutWindow(ms: number) {
  vi.stubGlobal("window", undefined);
  vi.stubGlobal("document", undefined);
  vi.advanceTimersByTime(ms);
}

test("the menu timer stops, and starts again when asked to", async () => {
  const { menuWrangler } = await import("../scripts/menu/wrangler");
  menuWrangler.startTimer();
  expect(() => runWithoutWindow(200)).not.toThrow();
  expect(menuWrangler.timer).toBeUndefined();

  vi.unstubAllGlobals();
  menuWrangler.startTimer();
  const update = vi.spyOn(menuWrangler, "update");
  vi.advanceTimersByTime(200);
  expect(update).toHaveBeenCalledTimes(1);
  menuWrangler.stopTimer();
});

test("the timer that unlinks hidden last-tool panels stops", async () => {
  const { UIBase } = await import("../scripts/core/ui_base");
  // a panel outside the document that still listens to a tool is what the timer looks for
  const panel = UIBase.createElement("last-tool-panel-x") as LastToolPanel;
  const unlink = vi.spyOn(panel, "unlinkEvents");
  vi.spyOn(panel, "setCSS").mockImplementation(() => {});
  const tool = { flag: 0, inputs: { size: new FloatProperty(1) } } as unknown as ToolOp;
  panel.buildTool({} as never, tool, { label() {}, prop() {} });
  unlink.mockClear();

  const timers = vi.getTimerCount();
  expect(() => runWithoutWindow(600)).not.toThrow();
  expect(vi.getTimerCount()).toBe(timers - 1);
  expect(unlink).not.toHaveBeenCalled();
});
