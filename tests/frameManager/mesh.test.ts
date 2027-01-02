import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FirstEditor, SecondEditor } from "../fixedLayout/app";
import { borderBetween, box, leftAndStack, leftRight, oneTile, pointer, settle } from "./support";
import { Screen } from "../../scripts/screen/FrameManager";
import { AreaDragTool, AreaResizeTool } from "../../scripts/screen/FrameManager_ops";
import { setRefusalReporter } from "../../scripts/path-controller/toolsys/refusal";
import { popModalLight, pushModalLight } from "../../scripts/path-controller/util/simple_events";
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

describe("a tile moved with loadFromPosSize", () => {
  test("leaves none of its old borders behind", () => {
    const { screen, right } = leftRight();
    const old = [...right._borders];
    right.pos[0] += 60;
    right.size[0] -= 60;
    right.loadFromPosSize();
    for (const border of old) {
      expect(border.sareas.includes(right)).toBe(false);
    }
    // the left tile keeps its four, and this one has four of its own
    expect(screen.screenborders).toHaveLength(8);
    expect(right._verts.every((v) => screen.screenverts.includes(v as never))).toBe(true);
  });

  test("shares verts with its neighbour again after a border has moved", () => {
    const { screen, left, right } = leftRight();
    screen.moveBorder(borderBetween(left, right), 50);
    left.loadFromPosSize();
    right.loadFromPosSize();
    expect(screen.screenborders).toHaveLength(7);
    expect(left._verts.filter((v) => right._verts.includes(v as never))).toHaveLength(2);
    for (const [key, vert] of Object.entries(screen._vertmap)) {
      expect(vert._key).toBe(key);
      expect(screen.screenverts).toContain(vert);
    }
  });
});

describe("a press on a border", () => {
  test("starts to resize the tiles beside it", () => {
    const { screen, left, right } = leftRight();
    const start = vi.spyOn(AreaResizeTool.prototype, "start");
    borderBetween(left, right).dispatchEvent(pointer("pointerdown", 512, 100));

    expect(start).toHaveBeenCalledExactlyOnceWith(screen.ctx);
    const tool = start.mock.contexts[0] as AreaResizeTool;
    start.mockRestore();
    tool.on_pointermove(pointer("pointermove", 592, 100));
    tool.end();
    expect(box(left)).toEqual([0, 0, 592, 768]);
    expect(box(right)).toEqual([592, 0, 432, 768]);
  });
});

describe("a cancelled border drag", () => {
  test.each([false, true])("puts the layout back, with the mesh rebuilt: %s", (rebuild) => {
    const { screen, left, right } = leftRight();
    const tool = new AreaResizeTool(screen, borderBetween(left, right), [512, 100]);
    tool.start(screen.ctx);
    tool.on_pointermove(pointer("pointermove", 592, 100));
    expect(box(right)[0]).toBe(592);
    if (rebuild) {
      screen.regenBorders();
    }
    tool.end(true);
    expect(box(left)).toEqual([0, 0, 512, 768]);
    expect(box(right)).toEqual([512, 0, 512, 768]);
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

describe("the resize listeners", () => {
  test("hear a window resize once, with the size it had before", () => {
    const { screen, right } = leftRight();
    const heard: number[][] = [];
    screen.addEventListener("resize", (old: number[]) => heard.push([...old, box(right)[0]]));
    const width = vi.spyOn(window, "innerWidth", "get").mockReturnValue(2048);
    const height = vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    screen.updateSize();
    width.mockRestore();
    height.mockRestore();
    expect(heard).toEqual([[1024, 768, 1024]]);
  });

  test("are all called when one of them removes itself", () => {
    const { screen } = leftRight();
    const second = vi.fn();
    const first = () => screen.removeEventListener("resize", first);
    screen.addEventListener("resize", first);
    screen.addEventListener("resize", second);
    screen.on_resize([1024, 768], [900, 768]);
    expect(second).toHaveBeenCalledOnce();
  });
});

describe("collapsing a tile", () => {
  const refusals: string[] = [];
  beforeEach(() => {
    refusals.length = 0;
    setRefusalReporter((refusal) => refusals.push(refusal.reason));
  });
  afterEach(() => setRefusalReporter(undefined));

  test("refuses to cross a locked border, given or not", () => {
    const { screen, left, right } = leftRight();
    const border = borderBetween(left, right);
    left.area!.borderLock = 15;
    expect(screen.collapseArea(right, border)).toBeUndefined();
    expect(screen.collapseArea(right)).toBeUndefined();
    expect(screen.sareas).toHaveLength(2);
    expect(refusals).toHaveLength(2);
  });

  test("that spans the screen beside a stack grows the whole stack", () => {
    const { screen, left, top, bottom } = leftAndStack();
    screen.collapseArea(left);
    expect(box(top)).toEqual([0, 0, 1024, 384]);
    expect(box(bottom)).toEqual([0, 384, 1024, 384]);
  });

  test("under a locked bar grows the stack beside it", () => {
    const { screen, left: bar } = leftRight();
    screen.collapseArea(screen.sareas[1]);
    const left = screen.splitArea(bar, 0.25, true);
    const top = screen.splitArea(left, 0.5, false);
    const bottom = screen.splitArea(top, 0.5, true);
    settle(screen);
    bar.area!.borderLock = 15;
    screen.collapseArea(left);
    expect(box(bar)).toEqual([0, 0, 1024, 192]);
    expect(box(top)).toEqual([0, 192, 1024, 288]);
    expect(box(bottom)).toEqual([0, 480, 1024, 288]);
    expect(refusals).toEqual([]);
  });

  test("ignores a border that is not its own", () => {
    const { screen, left, top, bottom } = leftAndStack();
    screen.collapseArea(bottom, left._borders[0]);
    expect(box(left)).toEqual([0, 0, 512, 768]);
    expect(box(top)).toEqual([512, 0, 512, 768]);
  });
});

describe("the active tile", () => {
  test("is none after removeArea, and the grown tile after collapseArea", () => {
    const a = leftRight();
    a.screen.sareas.active = a.right;
    a.screen.removeArea(a.right);
    expect(a.screen.sareas.active).toBeUndefined();

    const b = leftRight();
    b.screen.sareas.active = b.right;
    const focus = vi.spyOn(b.left.area!, "on_area_focus");
    b.screen.collapseArea(b.right);
    expect(b.screen.sareas.active).toBe(b.left);
    expect(focus).toHaveBeenCalledOnce();
  });

  test("stays when another tile is collapsed", () => {
    const { screen, left, top, bottom } = leftAndStack();
    screen.sareas.active = left;
    screen.collapseArea(bottom);
    expect(screen.sareas.active).toBe(left);
    expect(top.dead).toBe(false);
  });

  test("follows the first mouse move, and none during a modal", () => {
    const { screen, left, right } = leftRight();
    screen.sareas.active = left;
    const blur = vi.spyOn(left.area!, "on_area_blur");
    const move = () => new MouseEvent("mousemove", { bubbles: true, composed: true });
    const modal = pushModalLight({});
    right.dispatchEvent(move());
    right.dispatchEvent(new MouseEvent("mouseenter"));
    expect(screen.sareas.active).toBe(left);
    popModalLight(modal);
    right.dispatchEvent(move());
    expect(screen.sareas.active).toBe(right);
    expect(blur).toHaveBeenCalledOnce();
  });

  test("is the floating tile after floatArea", () => {
    const { screen, right } = leftRight();
    right.switchEditor(FirstEditor);
    expect(screen.floatArea(right.area!)).toBe(screen.sareas.active);
  });
});

test("a press of a border that is no drag keeps the border, so that it hears a double click", () => {
  const { screen, left, right } = leftRight();
  const border = borderBetween(left, right);
  const before = box(left);
  for (const [x, same] of [
    [514, true],
    [540, false],
  ] as const) {
    border.dispatchEvent(pointer("pointerdown", 512, 100));
    window.dispatchEvent(pointer("pointermove", x, 100));
    window.dispatchEvent(pointer("pointerup", x, 100));
    expect(screen.screenborders.includes(border)).toBe(same);
    expect(box(left)[2]).toBe(same ? before[2] : before[2] + 28);
  }
});

describe("two taps on a border", () => {
  /** Taps the border at (512, `y`), the finger moving `shake` in between. */
  function tap(border: HTMLElement, y: number, shake = 0) {
    for (const [type, x] of [
      ["pointerdown", 512],
      ["pointermove", 512 + shake],
      ["pointerup", 512 + shake],
    ] as const) {
      const e = pointer(type, x, y);
      Object.defineProperty(e, "pointerType", { value: "touch" });
      (type === "pointerdown" ? border : window).dispatchEvent(e);
    }
  }

  function setup() {
    const { screen, left, right } = leftRight();
    const border = borderBetween(left, right);
    const open = vi.spyOn(screen, "popupMenu").mockImplementation((menu) => menu);
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    return { border, open, clock };
  }

  afterEach(() => void vi.restoreAllMocks());

  test("open its menu once, though the finger shakes", () => {
    const { border, open } = setup();
    tap(border, 100, 6);
    expect(open).not.toHaveBeenCalled();
    tap(border, 110, 6);
    expect(open).toHaveBeenCalledOnce();
    tap(border, 110);
    expect(open).toHaveBeenCalledOnce();
  });

  test("open nothing when they are far apart, or slow", () => {
    const { border, open, clock } = setup();
    tap(border, 100);
    tap(border, 400);
    clock.mockReturnValue(2000);
    tap(border, 400);
    expect(open).not.toHaveBeenCalled();
  });
});

test("areaDragTool drags the tile it is given", () => {
  const { screen, left, right } = leftRight();
  screen.sareas.active = left;
  const dragged: unknown[] = [];
  const start = vi.spyOn(AreaDragTool.prototype, "start").mockImplementation(function (
    this: AreaDragTool
  ) {
    dragged.push(this.sarea);
  });
  screen.areaDragTool(right);
  start.mockRestore();
  expect(dragged).toEqual([right]);
});

describe("mergeGlobalCSS", () => {
  test("adds to a rule that is there, and replaces what both set", async () => {
    const { screen } = leftRight();
    await screen.mergeGlobalCSS(".merged-both { color : red; margin-top : 1px; }");
    await screen.mergeGlobalCSS(".merged-both { color : blue; padding-top : 2px; }");
    const rules = Array.from(screen.globalCSS.sheet!.cssRules) as CSSStyleRule[];
    const [rule, ...rest] = rules.filter((r) => r.selectorText === ".merged-both");
    expect(rest).toEqual([]);
    expect(rule.style.color).toBe("blue");
    expect(rule.style.marginTop).toBe("1px");
    expect(rule.style.paddingTop).toBe("2px");
  });

  test("resolves once the rules are in the sheet, also after clear()", async () => {
    const { screen } = leftRight();
    await screen.mergeGlobalCSS(".merged-one { color : red; }");
    screen.clear();
    await screen.mergeGlobalCSS(".merged-two { color : red; }");
    const rules = Array.from(screen.globalCSS.sheet!.cssRules).map((r) => r.cssText);
    expect(rules.some((r) => r.includes("merged-one"))).toBe(true);
    expect(rules.some((r) => r.includes("merged-two"))).toBe(true);
  });
});

test("loadJSON returns the screen, as fromJSON does", () => {
  const { screen } = leftRight();
  expect(screen.loadJSON({ sareas: [] })).toBe(screen);
});

test("the solver gives every tile its turn", () => {
  const { screen, left, right } = leftRight();
  const check = screen.checkAreaConstraint.bind(screen);
  const seen = new Set<unknown>();
  // the first tile never fits
  screen.checkAreaConstraint = (sarea) => {
    seen.add(sarea);
    check(sarea);
    return 1;
  };
  screen.solveAreaConstraints();
  expect(seen).toEqual(new Set([left, right]));
});

describe("layout operations", () => {
  test("collapse gives the space to the neighbour", () => {
    const { screen, left, right } = leftRight();
    screen.collapseArea(right);
    expect([...screen.sareas]).toEqual([left]);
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
