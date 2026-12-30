import { describe, expect, test } from "vitest";
import { FirstEditor, SecondEditor } from "../fixedLayout/app";
import { borderBetween, box, leftAndStack, leftRight, oneTile, pointer, settle } from "./support";
import { ScreenVert } from "../../scripts/screen/FrameManager_mesh";
import {
  AreaDragTool,
  AreaResizeTool,
  RemoveAreaTool,
  SplitTool,
} from "../../scripts/screen/FrameManager_ops";
import type { Screen } from "../../scripts/screen/FrameManager";
import type { Area, ScreenArea } from "../../scripts/screen/ScreenArea";

// After any layout operation the tiles fill the screen, the mesh fits them, and the mesh finds each
// vert at the position the vert has

function expectCommitted(screen: Screen) {
  let space = 0;
  for (const sarea of screen.sareas) {
    const [x, y, w, h] = box(sarea);
    space += w * h;
    const corners = [...new Set(sarea._borders.flatMap((b) => [b.v1, b.v2]))];
    expect(corners.map((v) => [...v].map(Math.round).join()).sort()).toEqual(
      [
        [x, y],
        [x, y + h],
        [x + w, y],
        [x + w, y + h],
      ]
        .map((p) => p.join())
        .sort()
    );
    for (const b of sarea._borders) {
      expect(screen.screenborders).toContain(b);
    }
  }
  expect(space).toBe(screen.size[0] * screen.size[1]);

  for (const v of screen.screenverts) {
    expect(screen._vertmap[ScreenVert.hash(v, "", screen.snapLimit)]).toBe(v);
  }
}

/** A bar over two rows, all as wide as the screen. */
function rows() {
  const screen = oneTile();
  const bar = screen.sareas[0];
  const middle = screen.splitArea(bar, 0.1, true);
  const low = screen.splitArea(middle, 0.5, true);
  settle(screen);
  return { screen, bar, middle, low };
}

/** Runs `tool` from (`x`, `y`) to its release there. */
function release(screen: Screen, tool: SplitTool | RemoveAreaTool, x: number, y: number) {
  tool.start(screen.ctx);
  tool.on_pointermove(pointer("pointermove", x, y));
  tool.end();
}

describe("the mesh fits the tiles", () => {
  test("after removeArea takes a tile that spans the screen", () => {
    const { screen, low } = rows();
    screen.removeArea(low);
    expectCommitted(screen);
  });

  test("after collapseArea takes the only neighbour of a tile", () => {
    const { screen, left } = leftRight();
    screen.collapseArea(left);
    expectCommitted(screen);
  });

  test("after replaceArea", () => {
    const { screen, left, right } = leftRight();
    const next = right.copy(screen) as ScreenArea;
    screen.replaceArea(left, next);
    expectCommitted(screen);
  });

  test("after setSize", () => {
    const { screen, left } = leftAndStack();
    screen.setSize(600, 300);
    expectCommitted(screen);
    expect(box(left)).toEqual([0, 0, 300, 300]);
  });

  test("after the split tool and the remove tool", () => {
    const { screen, left } = leftRight();
    release(screen, new SplitTool(screen), 100, 380);
    expect(screen.sareas).toHaveLength(3);
    expectCommitted(screen);
    release(screen, new RemoveAreaTool(screen), 100, 700);
    expect(screen.sareas).toHaveLength(2);
    expect(box(left)).toEqual([0, 0, 512, 768]);
    expectCommitted(screen);
  });

  test("after a border drag, and after one that is cancelled", () => {
    const { screen, left, right } = leftRight();
    for (const cancelled of [false, true]) {
      const before = box(left);
      const tool = new AreaResizeTool(screen, borderBetween(left, right), [512, 100]);
      tool.start(screen.ctx);
      tool.on_pointermove(pointer("pointermove", 612, 100));
      expect(box(left)[2]).toBe(before[2] + 100);
      tool.end(cancelled);
      expect(box(left)[2]).toBe(cancelled ? before[2] : before[2] + 100);
      expectCommitted(screen);
    }
  });

  test.each([
    [-1, -1],
    [true, "t"],
    [false, "r"],
  ])("after a drop with horiz %s on side %s", (horiz, side) => {
    const { screen, bar, low } = rows();
    new AreaDragTool(screen, low, [0, 0]).doSplitDrop({ sarea: bar, horiz, t: 0.5, side });
    expectCommitted(screen);
  });
});

test("a size limit holds as soon as the operation returns", () => {
  const { screen, bar, low } = rows();
  bar.area!.maxSize = bar.area!.minSize = [undefined, 40] as unknown as Area["minSize"];
  settle(screen);
  screen.removeArea(low);
  expect(box(bar)[3]).toBe(40);
  expectCommitted(screen);
});

test("removeArea and replaceArea leave the updates to the timed pass", () => {
  const { screen, left, right } = leftRight();
  right.switchEditor(FirstEditor);
  settle(screen);
  let complete = 0;
  const { completeUpdate } = screen;
  screen.completeUpdate = function () {
    complete++;
    completeUpdate.call(this);
  };
  screen.replaceArea(right, left.copy(screen) as ScreenArea);
  screen.removeArea(left);
  expect(complete).toBe(0);
  screen.splitArea(screen.sareas[0], 0.5, true).switchEditor(SecondEditor);
  screen.collapseArea(screen.sareas[1]);
  expect(complete).toBe(2);
});
