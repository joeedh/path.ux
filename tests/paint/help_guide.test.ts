import { describe, expect, test, vi } from "vitest";
import type { ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { READ_MS, watchHelp } from "../../paint/editors/help_guide";
import { guideCSS, guidePicture } from "../../paint/editors/help_guide_picture";
import { setHelpPicker } from "../../paint/ops/help_ops";

// the guide to the help picker: when it makes room, when it goes, and what counts as a use

function run(guide = document.createElement("div")) {
  document.body.append(guide);
  let time = 0;
  const settings = { countHelpUse: vi.fn() };
  const watcher = watchHelp(guide, settings, () => time);
  const help = (ms: number) => {
    watcher.shown!(guide, true);
    const during = guide.style.visibility;
    time += ms;
    watcher.hidden!();
    return during;
  };
  return { guide, settings, watcher, help };
}

describe("the help picker's guide", () => {
  test("makes room while help is up, and comes back after help too short to read", () => {
    const { guide, settings, help } = run();
    expect(help(READ_MS - 1)).toBe("hidden");
    expect(guide.style.visibility).toBe("");
    expect(guide.isConnected).toBe(true);
    expect(settings.countHelpUse).not.toHaveBeenCalled();
  });

  test("goes once some help was read, and the run counts as one use", () => {
    const { guide, settings, help } = run();
    help(READ_MS);
    expect(guide.isConnected).toBe(false);
    help(READ_MS);
    expect(settings.countHelpUse).toHaveBeenCalledTimes(1);
  });

  test("goes with the picker, which is no use when nothing was read", () => {
    const { guide, settings, watcher } = run();
    watcher.ended!();
    expect(guide.isConnected).toBe(false);
    expect(settings.countHelpUse).not.toHaveBeenCalled();
  });

  test.each([true, false])("holds no colour of its own (touch %s)", (touch) => {
    const text = guideCSS(touch) + guidePicture(touch);
    expect(text).not.toMatch(/#[0-9a-f]{3}|rgb|(fill|stroke|color): *(?!var|none)[a-z]/i);
  });
});

describe("help.pick", () => {
  test("starts the picker, asks for the guide where told to, and leaves no undo step", async () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    const picker = vi.fn();
    setHelpPicker(picker);
    await state.api.execTool(ctx, "help.pick()");
    await state.api.execTool(ctx, "help.pick(guide=true)");
    // the guide asked for once is not asked for again by the plain command
    await state.api.execTool(ctx, "help.pick()");
    setHelpPicker(undefined);
    expect(picker.mock.calls.map((call) => call[1])).toEqual([false, true, false]);
    expect(state.toolstack.length).toBe(0);
    expect(state.api.getValue(ctx, "doc.unsaved")).toBe(false);
  });
});
