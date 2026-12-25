import { afterEach, describe, expect, test } from "vitest";
import { FirstEditor, SecondEditor, layoutOf, startApp, tabBars } from "./app";
import { modalstack } from "../../scripts/path-controller/util/simple_events";
import { setRefusalReporter } from "../../scripts/path-controller/toolsys/refusal";
import { FIXED_LAYOUT_REASON } from "../../scripts/screen/fixed_layout";
import type { Area } from "../../scripts/screen/ScreenArea";
import { SplitTool } from "../../scripts/screen/FrameManager_ops";
import type { AppState } from "../../scripts/simple/app";

// Under the fixedLayout start argument nothing on the screen changes the layout, while code
// still builds one with splitArea

const refusals: string[] = [];
setRefusalReporter((refusal) => refusals.push(refusal.reason));

afterEach(() => {
  refusals.length = 0;
});

/** Splits the one area in two, as an app's own layout code does. */
function splitInTwo(state: AppState) {
  const screen = state.screen!;
  const right = screen.splitArea(screen.sareas[0], 0.5, false);
  right.switchEditor(SecondEditor, { deleteExisting: true });
  screen.completeSetCSS();
  screen.completeUpdate();
}

describe("a fixed layout", () => {
  test("splitArea called by code still splits", () => {
    const state = startApp(true);
    splitInTwo(state);
    expect(state.screen!.sareas).toHaveLength(2);
  });

  test("no border can move, and no area has a tab bar", () => {
    const state = startApp(true);
    splitInTwo(state);
    const screen = state.screen!;

    expect(screen.screenborders.length).toBeGreaterThan(0);
    for (const border of screen.screenborders) {
      expect(screen.isBorderMovable(border)).toBe(false);
    }
    expect(tabBars(screen)).toEqual([]);
  });

  test("the screen's tools refuse with a reason and start no modal", () => {
    const state = startApp(true);
    splitInTwo(state);
    const screen = state.screen!;
    const before = layoutOf(screen);
    const sarea = screen.sareas[0];

    screen.splitTool();
    screen.removeAreaTool();
    screen.areaDragTool(sarea);
    screen.moveAttachTool(sarea, [10, 10]);
    screen.collapseArea(sarea);
    screen.floatArea(sarea.area!);

    expect(modalstack).toHaveLength(0);
    expect(refusals).toEqual(Array(6).fill(FIXED_LAYOUT_REASON));
    expect(layoutOf(screen)).toEqual(before);
    expect(sarea.area).toBeInstanceOf(FirstEditor);
  });

  test("dock panels cannot be rearranged", () => {
    const state = startApp(true);
    const area = state.screen!.sareas[0].area as Area;
    expect(area.layoutFixed).toBe(true);
    expect(area.panelLayoutEditable).toBe(false);
  });

  test("New and Open keep it, and leave no tab bar", () => {
    const state = startApp(true);
    const file = state.saveFileSync([], {});

    state.createNewFile();
    expect(state.screen!.fixedLayout).toBe(true);
    expect(tabBars(state.screen!)).toEqual([]);

    state.loadFileSync(file, {});
    expect(state.screen!.fixedLayout).toBe(true);
    expect(tabBars(state.screen!)).toEqual([]);
    expect(state.screen!.sareas[0].area).toBeInstanceOf(FirstEditor);
  });
});

describe("without it", () => {
  test("the screen builds tab bars, and its tools run", () => {
    const state = startApp(false);
    splitInTwo(state);
    const screen = state.screen!;

    expect(screen.fixedLayout).toBe(false);
    expect(tabBars(screen).length).toBeGreaterThan(0);
    expect((screen.sareas[0].area as Area).panelLayoutEditable).toBe(true);

    screen.splitTool();
    expect(modalstack).toHaveLength(1);
    expect(refusals).toEqual([]);
  });
});

describe("a split", () => {
  /** Counts the focus and blur calls each area of the screen hears. */
  function watchFocus(state: AppState) {
    const calls: string[] = [];
    for (const sarea of state.screen!.sareas) {
      const area = sarea.area!;
      area.on_area_focus = () => calls.push("focus");
      area.on_area_blur = () => calls.push("blur");
    }
    return calls;
  }

  test("made by the user makes the new area the active one, so it takes the keys at once", () => {
    const state = startApp(false);
    const screen = state.screen!;
    const first = screen.sareas[0];
    screen.sareas.active = first;
    const calls = watchFocus(state);

    const tool = new SplitTool(screen);
    tool.start(screen.ctx);
    Object.assign(tool, { sarea: first, t: 0.5, horiz: false });
    tool.end();

    const added = screen.sareas.find((sarea) => sarea !== first);
    expect(added).toBeDefined();
    expect(screen.sareas.active).toBe(added);
    expect(calls).toContain("blur");
  });

  test("made by code leaves the active area alone", () => {
    const state = startApp(false);
    const screen = state.screen!;
    const first = screen.sareas[0];
    screen.sareas.active = first;
    const calls = watchFocus(state);

    const added = screen.splitArea(first, 0.5, false);
    expect(added).not.toBe(first);
    expect(screen.sareas.active).toBe(first);
    expect(calls).toEqual([]);
  });
});
