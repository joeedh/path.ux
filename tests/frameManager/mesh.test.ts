import { describe, expect, test, vi } from "vitest";
import { FirstEditor, SecondEditor } from "../fixedLayout/app";
import { borderBetween, box, leftAndStack, leftRight, oneTile, settle } from "./support";
import { Screen } from "../../scripts/screen/FrameManager";
import { UIBase } from "../../scripts/core/ui_base";

// What the screen's mesh, its constraint solver and its layout operations do to a real screen

describe("the mesh", () => {
  test("neighbours share the verts and the border between them", () => {
    const { screen, left, right } = leftRight();
    expect(screen.screenverts).toHaveLength(6);
    expect(screen.screenborders).toHaveLength(7);
    expect(left._verts.filter((v) => right._verts.includes(v as never))).toHaveLength(2);
    expect(borderBetween(left, right).sareas).toHaveLength(2);
  });

  test("moving a border resizes the tiles on both sides", () => {
    const { screen, left, right } = leftRight();
    screen.moveBorder(borderBetween(left, right), 50);
    expect(box(left)).toEqual([0, 0, 562, 768]);
    expect(box(right)).toEqual([562, 0, 462, 768]);
  });

  test("moving a stacked tile's border takes the whole line with it", () => {
    const { screen, left, top, bottom } = leftAndStack();
    screen.moveBorder(top._borders[0], 50, false);
    expect(box(left)).toEqual([0, 0, 562, 768]);
    expect(box(top)).toEqual([562, 0, 462, 384]);
    expect(box(bottom)).toEqual([562, 384, 462, 384]);
  });

  test("the outer borders cannot move, and the inner one can", () => {
    const { screen, left, right } = leftRight();
    const inner = borderBetween(left, right);
    for (const border of screen.screenborders) {
      expect(screen.isBorderMovable(border)).toBe(border === inner);
    }
  });
});

describe("the constraint solver", () => {
  test("holds a tile to its minimum and its maximum", () => {
    const a = leftRight();
    a.left.area!.minSize = [700, undefined];
    a.screen.solveAreaConstraints();
    expect(box(a.left)).toEqual([0, 0, 700, 768]);
    expect(box(a.right)).toEqual([700, 0, 324, 768]);

    const b = leftRight();
    b.left.area!.maxSize = [300, undefined];
    b.screen.solveAreaConstraints();
    expect(box(b.left)).toEqual([0, 0, 300, 768]);
    expect(box(b.right)).toEqual([300, 0, 724, 768]);
  });

  test("holds two tiles in one line", () => {
    const { screen, left, right } = leftRight();
    const third = screen.splitArea(right, 0.5, false);
    settle(screen);
    left.area!.maxSize = [200, undefined];
    third.area!.maxSize = [200, undefined];
    screen.solveAreaConstraints();
    expect(left.size[0]).toBeCloseTo(200, 0);
    expect(third.size[0]).toBeCloseTo(200, 0);
  });
});

describe("a resize", () => {
  test("scales every tile", () => {
    const { screen, left, right } = leftRight();
    screen.on_resize([1024, 768], [2048, 384]);
    expect(box(left)).toEqual([0, 0, 1024, 384]);
    expect(box(right)).toEqual([1024, 0, 1024, 384]);
  });

  test("from a size with a zero axis leaves finite tiles", () => {
    const { screen, left, right } = leftRight();
    screen.on_resize([0, 768], [2048, 384]);
    expect([...box(left), ...box(right)].every(Number.isFinite)).toBe(true);
    expect(right.pos[0] + right.size[0]).toBeCloseTo(2048, 0);
  });
});

describe("layout operations", () => {
  test("collapse gives the space to the neighbour", () => {
    const { screen, left, right } = leftRight();
    screen.collapseArea(right);
    expect(screen.sareas).toEqual([left]);
    expect(box(left)).toEqual([0, 0, 1024, 768]);
  });

  test("replaceArea puts the new tile in the old one's place", () => {
    const { screen, left, right } = leftRight();
    const next = right.copy(screen);
    screen.sareas.active = right;
    screen.replaceArea(right, next);
    expect(screen.sareas).toHaveLength(2);
    expect(screen.sareas.includes(right)).toBe(false);
    expect(box(next)).toEqual([512, 0, 512, 768]);
    expect(box(left)).toEqual([0, 0, 512, 768]);
    expect(screen.sareas.active).toBe(next);
  });

  test("floatArea lifts one editor out of a tile that has two", () => {
    const { screen, right } = leftRight();
    right.switchEditor(FirstEditor);
    settle(screen);
    const area = right.area!;
    const floating = screen.floatArea(area);
    expect(floating.floating).toBeTruthy();
    expect(floating.area).toBe(area);
    expect(right.area).toBeInstanceOf(SecondEditor);
    expect(screen.sareas).toHaveLength(3);
  });

  test("copy makes tiles of the same boxes and editors", () => {
    const { screen } = leftRight();
    const twin = screen.copy();
    expect(twin.sareas.map(box)).toEqual(screen.sareas.map(box));
    expect(twin.sareas.map((s) => s.area!.constructor)).toEqual(
      screen.sareas.map((s) => s.area!.constructor)
    );
    twin.remove();
  });
});

class OverridingScreen extends Screen {
  static calls: string[] = [];
  static define() {
    return { tagname: "overriding-screen-x" };
  }
  override regenBorders() {
    OverridingScreen.calls.push("regenBorders");
    super.regenBorders();
  }
  override setCSS() {
    OverridingScreen.calls.push("setCSS");
    super.setCSS();
  }
  override on_resize(...args: Parameters<Screen["on_resize"]>) {
    OverridingScreen.calls.push("on_resize");
    super.on_resize(...args);
  }
}
UIBase.register(OverridingScreen);

describe("an app's override", () => {
  test("of regenBorders, setCSS and on_resize is called by the screen's own code", () => {
    const base = oneTile();
    const screen = UIBase.createElement("overriding-screen-x") as unknown as OverridingScreen;
    screen.ctx = base.ctx;
    document.body.appendChild(screen);
    screen.appendChild(base.sareas[0].copy(screen as never));
    screen.checkInit();

    const called = (act: () => void) => {
      OverridingScreen.calls = [];
      act();
      return new Set(OverridingScreen.calls);
    };
    expect(called(() => screen.regenScreenMesh())).toContain("regenBorders");
    expect(called(() => screen.splitArea(screen.sareas[0]))).toEqual(
      new Set(["regenBorders", "setCSS"])
    );
    expect(called(() => screen.collapseArea(screen.sareas[1]))).toEqual(
      new Set(["regenBorders", "setCSS"])
    );
    const size = vi.spyOn(window, "innerWidth", "get").mockReturnValue(1500);
    screen._last_ckey1 = undefined;
    expect(called(() => screen.updateSize())).toEqual(
      new Set(["on_resize", "regenBorders", "setCSS"])
    );
    size.mockRestore();
    screen.remove();
  });
});
