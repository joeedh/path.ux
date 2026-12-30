import { describe, expect, test, vi } from "vitest";
import { FirstEditor, SecondEditor } from "../fixedLayout/app";
import { box, leftAndStack, leftRight, oneTile, settle } from "./support";
import { AreaDragTool } from "../../scripts/screen/FrameManager_ops";
import { planDrop } from "../../scripts/screen/frame/drop";
import type { Screen } from "../../scripts/screen/FrameManager";
import type { ScreenAreaAny } from "../../scripts/screen/ScreenArea";

// Where a dragged tile lands for each box it can be dropped on

/** Drops `src` on `dst`: `side` names the half it takes, and a `horiz` of -1 replaces the tile. */
function drop(
  screen: Screen,
  src: ScreenAreaAny,
  dst: ScreenAreaAny,
  horiz: boolean | number,
  side: string | number
) {
  const tool = new AreaDragTool(screen, src, [0, 0]);
  tool.doSplitDrop({ sarea: dst, horiz, t: 0.5, side });
  settle(screen);
}

/** The tiles' boxes and editors, in reading order. */
function layout(screen: Screen) {
  return screen.sareas
    .map((s) => ({ box: box(s), editor: s.area!.constructor }))
    .sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
}

describe("a drop of a tile that spans the screen", () => {
  test.each([
    ["l", false, [0, 0, 512, 384], [512, 0, 512, 384]],
    ["r", false, [512, 0, 512, 384], [0, 0, 512, 384]],
  ])("on side %s of a tile it does not touch", (side, horiz, landed, other) => {
    // a bar of one tile over two rows, so the first row does not touch the last
    const { screen, left } = leftRight();
    screen.collapseArea(screen.sareas[1]);
    const middle = screen.splitArea(left, 0.25, true);
    const last = screen.splitArea(middle, 0.5, true);
    last.switchEditor(SecondEditor, { deleteExisting: true });
    settle(screen);

    drop(screen, last, left, horiz, side);
    expect(screen.sareas).toHaveLength(3);
    expect(screen.sareas.includes(last)).toBe(true);
    const found = layout(screen);
    const second = found.find((t) => t.editor === SecondEditor)!;
    const twin = found.find((t) => t.editor === FirstEditor && t.box[1] === 0)!;
    expect(second.box.slice(0, 3)).toEqual(landed.slice(0, 3));
    expect(twin.box.slice(0, 3)).toEqual(other.slice(0, 3));
  });
});

describe("a drop on a neighbour", () => {
  test("replacing it takes both tiles' space", () => {
    const { screen, left, right } = leftRight();
    drop(screen, right, left, -1, -1);
    expect([...screen.sareas]).toEqual([right]);
    expect(box(right)).toEqual([0, 0, 1024, 768]);
  });

  test.each([
    ["t", 0],
    ["b", 384],
  ])("on side %s copies the tile there and leaves the original", (side, y) => {
    const { screen, left, right } = leftRight();
    drop(screen, right, left, true, side);
    expect(screen.sareas).toHaveLength(3);
    expect(box(right)).toEqual([512, 0, 512, 768]);
    const landed = screen.sareas.find((s) => s !== right && s.area instanceof SecondEditor)!;
    expect(box(landed)).toEqual([0, y, 512, 384]);
  });
});

test("a drop on itself changes nothing", () => {
  const { screen, top } = leftAndStack();
  const before = layout(screen);
  drop(screen, top, top, -1, -1);
  expect(layout(screen)).toEqual(before);
});

describe("the dropped tile", () => {
  test("takes the keys where it lands", () => {
    const { screen, left, right } = leftRight();
    screen.sareas.active = left;
    drop(screen, right, left, -1, -1);
    expect(screen.sareas.active).toBe(right);
    expect(right.dead).toBe(false);
  });

  test("keeps the widgets of its background tabs", () => {
    const { screen, left, right } = leftRight();
    const hidden = right.area!;
    right.switchEditor(FirstEditor);
    settle(screen);
    const destroyed = vi.spyOn(hidden, "_ondestroy");
    drop(screen, right, left, -1, -1);
    expect(right.editors).toContain(hidden);
    expect(destroyed).not.toHaveBeenCalled();
  });

  test("hands its editors to the tile it replaces when it floats, and is destroyed", () => {
    const { screen, left, right } = leftRight();
    right.switchEditor(FirstEditor);
    settle(screen);
    const second = right.editors.find((e) => e instanceof SecondEditor)!;
    right.switchEditor(SecondEditor);
    const floating = screen.floatArea(second);
    drop(screen, floating, left, -1, -1);
    expect(left.area).toBe(second);
    expect(screen.sareas.active).toBe(left);
    expect(floating.dead).toBe(true);
    expect(screen.sareas.includes(floating)).toBe(false);
  });

  test("replaces an editor of the same kind when it floats, and destroys that one", () => {
    const { screen, left, right } = leftRight();
    right.switchEditor(FirstEditor);
    settle(screen);
    const old = left.area!;
    const moved = right.area!;
    const floating = screen.floatArea(moved);
    drop(screen, floating, left, -1, -1);
    expect(left.area).toBe(moved);
    expect(left.editors).toEqual([moved]);
    expect(old.dead).toBe(true);
    expect(old.isConnected).toBe(false);
  });

  test("leaves the other tiles their sizes when it grows over its neighbor", () => {
    const { screen, left, right } = leftRight();
    const last = screen.splitArea(right, 0.5, false);
    settle(screen);
    drop(screen, last, right, -1, -1);
    expect(box(left)).toEqual([0, 0, 512, 768]);
    expect(box(last)).toEqual([512, 0, 512, 768]);
    expect(screen.sareas).toHaveLength(2);
  });
});

describe("planDrop", () => {
  const whole = { horiz: -1, t: -1, side: -1 };
  const half = { horiz: true, t: 0.5, side: "t" };

  test("copies a tile that would leave a hole, and moves one that would not", () => {
    const { screen, left, top } = leftAndStack();
    expect(planDrop(screen, top, { sarea: left, ...whole })).toEqual({
      kind: "replace",
      copy: true,
    });
    expect(planDrop(screen, top, { sarea: left, ...half })).toEqual({ kind: "split", copy: true });
    expect(planDrop(screen, left, { sarea: top, ...whole })).toEqual({
      kind: "replace",
      copy: false,
    });
    expect(planDrop(screen, left, { sarea: top, ...half })).toEqual({ kind: "split", copy: false });
  });

  test("grows over a neighbor, and copies when splitting one", () => {
    const { screen, top, bottom } = leftAndStack();
    expect(planDrop(screen, top, { sarea: bottom, ...whole })).toEqual({ kind: "expand" });
    expect(planDrop(screen, top, { sarea: bottom, ...half })).toEqual({
      kind: "split",
      copy: true,
    });
  });

  test("merges a floating tile, or moves it into a split", () => {
    const { screen, left, right } = leftRight();
    right.switchEditor(FirstEditor);
    settle(screen);
    const floating = screen.floatArea(right.area!);
    expect(planDrop(screen, floating, { sarea: left, ...whole })).toEqual({ kind: "merge" });
    expect(planDrop(screen, floating, { sarea: left, ...half })).toEqual({
      kind: "split",
      copy: false,
    });
  });

  test("on the tile itself does nothing, or splits it", () => {
    const screen = oneTile();
    const tile = screen.sareas[0];
    const before = layout(screen);
    expect(planDrop(screen, tile, { sarea: tile, ...whole })).toEqual({ kind: "none" });
    expect(planDrop(screen, tile, { sarea: tile, ...half })).toEqual({ kind: "split", copy: true });
    expect(layout(screen)).toEqual(before);
  });
});
