import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { Curve1D } from "../scripts/path-controller/curve/curve1d";
import type { BSplineCurve } from "../scripts/path-controller/curve/curve1d_bspline";
import {
  type BSplineTransformHandler,
  Curve1dBSplineResetOp,
} from "../scripts/path-controller/curve/curve1d_bspline_ops";
import { UndoFlags } from "../scripts/path-controller/toolsys/toolop";
import { CurveFlags } from "../scripts/path-controller/curve/curve1d_base";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
// registers the widgets the tests build
import "../scripts/pathux";
import type { Curve1DWidget } from "../scripts/widgets/ui_curvewidget";
import { BSplineCurveEditor } from "../scripts/widgets/curve1d/bspline_editor";
import type { Container } from "../scripts/core/ui";

// The B-spline editor's tools leave an undo step only when the widget's `toolUndo` says so, and
// Escape puts a point drag back in either position (J53)

/** Doubles as the data-api root, since path resolution starts at the context. */
class Ctx {
  curve = new Curve1D();
  quiet = new Curve1D();
  state = {};
  api!: DataAPI;
  toolstack!: ToolStack;
  screen = {} as never;

  toLocked() {
    return this;
  }
}

let ctx: Ctx;

function buildAPI() {
  const api = new DataAPI();
  const st = api.mapStruct(Ctx);
  st.curve1d("curve", "curve", "Curve");
  st.curve1d("quiet", "quiet", "Quiet").noUndo();
  api.rootContextStruct = st;
  buildToolSysAPI(api as DataAPI, false);
  return api;
}

const spline = () => ctx.curve.generators.active as unknown as BSplineCurve;
const points = () => Array.from(spline().points).map((p) => [p.co[0], p.co[1]]);
// lets the toolstack's lock and the queued tool run
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The B-spline editor on `ctx.curve` without its controls: enough for its tools and its press. Its
 * canvas sits at the origin and draws `scale` pixels to a curve unit.
 */
function editor(toolUndo: boolean, scale = UIBase.getDPI()) {
  const ed = new BSplineCurveEditor();
  ed.binding = {
    path         : "curve",
    ctx          : () => ctx as never,
    toolUndo     : () => toolUndo,
    massPath     : () => undefined,
    canvas       : { getBoundingClientRect: () => ({ left: 0, top: 0 }), focus() {} } as never,
    // a scale of the dpi makes the drag tool's unit one client pixel
    drawTransform: [scale, [0, 0]],
    redraw() {},
    disabled: () => false,
  };
  return ed;
}

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

beforeEach(() => {
  ctx = new Ctx();
  ctx.api = buildAPI();
  ctx.toolstack = new ToolStack(ctx as never);
  ctx.toolstack.ctx = ctx as never;
  ctx.curve.setGenerator("bspline");
});

const TOOLS: [string, Record<string, unknown>][] = [
  ["curve1d.bspline_add_point", { x: 0.5, y: 0.25 }],
  ["curve1d.bspline_delete_point", {}],
  ["curve1d.bspline_load_template", { template: 2 }],
  ["curve1d.reset_bspline", {}],
];

describe("the curve editor's tools follow the widget's toolUndo", () => {
  for (const [path, inputs] of TOOLS) {
    for (const toolUndo of [true, false]) {
      test(`${path} ${toolUndo ? "leaves" : "leaves no"} step`, async () => {
        spline().points[0].flag |= CurveFlags.SELECT;
        void editor(toolUndo).runTool(path, inputs);
        await settle();
        expect(ctx.toolstack.length).toBe(toolUndo ? 1 : 0);
        expect(ctx.toolstack.cur).toBe(toolUndo ? 0 : -1);
      });
    }
  }

  // selection is view state, so it is no step in either position (J99)
  for (const toolUndo of [true, false]) {
    test(`curve1d.bspline_select_point leaves no step, toolUndo ${toolUndo}`, async () => {
      void editor(toolUndo).runTool("curve1d.bspline_select_point", {
        point: spline().points[0].eid,
      });
      await settle();
      expect(spline().points[0].flag & CurveFlags.SELECT).toBeTruthy();
      expect(ctx.toolstack.length).toBe(0);
    });
  }

  test("run through the api with no editor, a tool leaves its step", async () => {
    await ctx.api.execTool(ctx as never, "curve1d.reset_bspline", { dataPath: "curve" });
    await settle();
    expect(ctx.toolstack.length).toBe(1);
  });
});

/** A curve tool whose tooldef carries a flag of its own, which the editor must keep. */
class FlaggedResetOp extends Curve1dBSplineResetOp {
  static override tooldef() {
    return { ...super.tooldef(), undoflag: UndoFlags.HAS_UNDO_DATA };
  }
}

describe("the flags a tool runs with", () => {
  for (const toolUndo of [true, false]) {
    test(`are the tooldef's${toolUndo ? "" : " with NO_UNDO added"} when toolUndo is ${toolUndo}`, async () => {
      const op = new FlaggedResetOp();
      op.inputs.dataPath.setValue("curve");
      void editor(toolUndo).runTool(op);
      const added = toolUndo ? 0 : UndoFlags.NO_UNDO;
      expect(op.undoflag).toBe(UndoFlags.HAS_UNDO_DATA | added);
      await settle();
    });
  }
});

/** Starts a drag of the selected points, as the editor's press does once it has selected. */
async function startDrag(toolUndo: boolean, gestureStart?: Curve1D) {
  const drag = editor(toolUndo).startDrag(gestureStart);
  await settle();
  // the first move only sets where the drag starts
  drag.on_pointermove({ x: 0, y: 0 });
  return drag;
}

describe("a curve gesture is one undo step (J99)", () => {
  for (const toolUndo of [true, false]) {
    test(`a press and release with no move leaves no step, toolUndo ${toolUndo}`, async () => {
      spline().points[1].flag |= CurveFlags.SELECT;
      const before = points();
      const drag = await startDrag(toolUndo);
      drag.on_pointerup({} as PointerEvent);
      await settle();
      expect(points()).toEqual(before);
      expect(ctx.toolstack.length).toBe(0);
    });

    test(`a drag leaves ${toolUndo ? "exactly one step" : "no step"}, toolUndo ${toolUndo}`, async () => {
      spline().points[1].flag |= CurveFlags.SELECT;
      const drag = await startDrag(toolUndo);
      drag.on_pointermove({ x: 0.1, y: 0.1 });
      drag.on_pointermove({ x: 0.2, y: 0.1 });
      drag.on_pointerup({} as PointerEvent);
      await settle();
      expect(ctx.toolstack.length).toBe(toolUndo ? 1 : 0);
    });
  }

  test("one undo puts the dragged curve back, and a redo moves it again", async () => {
    spline().points[1].flag |= CurveFlags.SELECT;
    const before = points();
    const drag = await startDrag(true);
    drag.on_pointermove({ x: 0.2, y: 0.1 });
    drag.on_pointerup({} as PointerEvent);
    await settle();
    const moved = points();
    expect(moved).not.toEqual(before);

    await ctx.toolstack.undo();
    expect(points()).toEqual(before);
    await ctx.toolstack.redo();
    expect(points()).toEqual(moved);
  });

  test("a point added at the press and dragged is one step, and one undo removes it", async () => {
    const before = points();
    const start = ctx.curve.copy();
    // the editor's press: the add runs as part of the gesture, then the drag of the new point
    void editor(true).runTool("curve1d.bspline_add_point", { x: 0.5, y: 0.5 }, false);
    await settle();
    expect(points().length).toBe(before.length + 1);
    const drag = await startDrag(true, start);
    drag.on_pointermove({ x: 0.1, y: 0.1 });
    drag.on_pointerup({} as PointerEvent);
    await settle();
    expect(ctx.toolstack.length).toBe(1);

    await ctx.toolstack.undo();
    expect(points()).toEqual(before);
  });

  test("a click that adds a point and does not move is one step", async () => {
    const before = points();
    const start = ctx.curve.copy();
    void editor(true).runTool("curve1d.bspline_add_point", { x: 0.5, y: 0.5 }, false);
    await settle();
    const drag = await startDrag(true, start);
    drag.on_pointerup({} as PointerEvent);
    await settle();
    expect(ctx.toolstack.length).toBe(1);
    await ctx.toolstack.undo();
    expect(points()).toEqual(before);
  });

  test("Escape after a point added at the press removes the point and leaves no step", async () => {
    const before = points();
    const start = ctx.curve.copy();
    void editor(true).runTool("curve1d.bspline_add_point", { x: 0.5, y: 0.5 }, false);
    await settle();
    const drag = await startDrag(true, start);
    drag.on_pointermove({ x: 0.1, y: 0.1 });
    drag.on_keydown({ key: "Escape" } as KeyboardEvent);
    await settle();
    expect(points()).toEqual(before);
    expect(ctx.toolstack.length).toBe(0);
  });
});

/** The pointer event of a press at `co`, in curve units, on an editor drawn at `scale`. */
function pressAt(co: number[], scale: number, shiftKey = false) {
  const dpi = UIBase.getDPI();
  return {
    x     : (co[0] * scale) / dpi,
    y     : (-co[1] * scale) / dpi,
    button: 0,
    shiftKey,
    preventDefault : () => {},
    stopPropagation: () => {},
  } as unknown as PointerEvent;
}

/** An editor drawn at 100 pixels a unit, whose press returns the drag it starts. */
function pressable(toolUndo: boolean) {
  const ed = editor(toolUndo, 100);
  let drag: BSplineTransformHandler<ContextLike> | undefined;
  const startDrag = ed.startDrag.bind(ed);
  ed.startDrag = (gestureStart, e) => (drag = startDrag(gestureStart, e));

  return {
    ed,
    async press(co: number[]) {
      ed.onPointerDown(pressAt(co, 100));
      await settle();
      expect(drag?.running).toBe(true);
      // the first move only sets where the drag starts
      drag!.on_pointermove({ x: 0, y: 0 });
      return drag!;
    },
  };
}

// The press itself: what it selects or adds belongs to the gesture's one step, not a step of its own
describe("a press in the editor", () => {
  test("on empty space adds a point as one step, which one undo removes", async () => {
    const before = points();
    const drag = await pressable(true).press([0.5, 0.5]);
    drag.on_pointerup({} as PointerEvent);
    await settle();
    expect(points().length).toBe(before.length + 1);
    expect(ctx.toolstack.length).toBe(1);
    await ctx.toolstack.undo();
    expect(points()).toEqual(before);
  });

  test("on a point and dragged is one step, which one undo takes back", async () => {
    const before = points();
    const drag = await pressable(true).press(before[1]);
    expect(spline().points[1].flag & CurveFlags.SELECT).toBeTruthy();
    drag.on_pointermove({ x: 10, y: 10 });
    drag.on_pointerup({} as PointerEvent);
    await settle();
    expect(ctx.toolstack.length).toBe(1);
    await ctx.toolstack.undo();
    expect(points()).toEqual(before);
  });

  test("with shift on an unselected point selects it, and keeps the others", async () => {
    spline().points[0].flag |= CurveFlags.SELECT;
    const { ed } = pressable(true);
    ed.onPointerDown(pressAt(points()[1], 100, true));
    await settle();
    expect(spline().points[0].flag & CurveFlags.SELECT).toBeTruthy();
    expect(spline().points[1].flag & CurveFlags.SELECT).toBeTruthy();
  });
});

/** A curve unlike the default one, to stand in for another brush's falloff. */
function otherCurve() {
  const curve = new Curve1D();
  curve.setGenerator("bspline");
  const other = curve.generators.active as unknown as BSplineCurve;
  other.points[1].co[1] = 0.125;
  return curve;
}

// New, Open or another brush can rebind the datapath mid-drag; the gesture must not reach the new curve
describe("a drag whose datapath comes to name another curve", () => {
  test("commits nothing at the release, and leaves the new curve alone", async () => {
    spline().points[1].flag |= CurveFlags.SELECT;
    const drag = await startDrag(true);
    drag.on_pointermove({ x: 0.2, y: 0.1 });
    ctx.curve = otherCurve();
    const json = JSON.stringify(ctx.curve);
    drag.on_pointermove({ x: 0.3, y: 0.1 });
    drag.on_pointerup({} as PointerEvent);
    await settle();
    expect(ctx.toolstack.length).toBe(0);
    expect(JSON.stringify(ctx.curve)).toBe(json);
  });

  test("at Escape puts back the curve it edited, and leaves the new one alone", async () => {
    const edited = ctx.curve;
    const before = points();
    spline().points[1].flag |= CurveFlags.SELECT;
    const drag = await startDrag(true, edited.copy());
    drag.on_pointermove({ x: 0.2, y: 0.1 });
    expect(points()).not.toEqual(before);
    ctx.curve = otherCurve();
    const json = JSON.stringify(ctx.curve);
    drag.on_keydown({ key: "Escape" } as KeyboardEvent);
    await settle();
    expect(JSON.stringify(ctx.curve)).toBe(json);
    expect(ctx.toolstack.length).toBe(0);
    ctx.curve = edited;
    expect(points()).toEqual(before);
  });
});

describe("Escape during a point drag", () => {
  for (const toolUndo of [true, false]) {
    test(`puts the points back ${toolUndo ? "with" : "without"} a step, and leaves none`, async () => {
      spline().points[1].flag |= CurveFlags.SELECT;
      const before = points();

      const drag = await startDrag(toolUndo, ctx.curve.copy());
      expect(drag.running).toBe(true);
      drag.on_pointermove({ x: 0.2, y: 0.3 });
      expect(points()).not.toEqual(before);

      drag.on_keydown({ key: "Escape" } as KeyboardEvent);
      await settle();
      expect(points()).toEqual(before);
      expect(ctx.toolstack.length).toBe(0);
      expect(ctx.toolstack.cur).toBe(-1);
    });
  }

  test("a drag that ends normally keeps its move, as a step only when toolUndo is true", async () => {
    for (const toolUndo of [true, false]) {
      spline().points[1].flag |= CurveFlags.SELECT;
      const before = points();
      const length = ctx.toolstack.length;

      const drag = await startDrag(toolUndo);
      drag.on_pointermove({ x: 0.2, y: 0.3 });
      drag.on_pointerup({} as PointerEvent);
      await settle();
      expect(points()).not.toEqual(before);
      expect(ctx.toolstack.length - length).toBe(toolUndo ? 1 : 0);
    }
  });
});

// A drag ends with its fast preview off however it ends (J93), and a pointercancel ends it as
// Escape does (J92)
describe("the end of a drag", () => {
  for (const end of ["release", "Escape", "pointercancel"] as const) {
    test(`at ${end} leaves fastmode off`, async () => {
      spline().points[1].flag |= CurveFlags.SELECT;
      const drag = await startDrag(true, ctx.curve.copy());
      drag.on_pointermove({ x: 0.2, y: 0.1 });
      expect(spline().fastmode).toBe(true);

      if (end === "release") {
        drag.on_pointerup({} as PointerEvent);
      } else if (end === "Escape") {
        drag.on_keydown({ key: "Escape" } as KeyboardEvent);
      } else {
        drag.on_cancel();
      }
      await settle();
      expect(spline().fastmode).toBe(false);
    });
  }

  test("at pointercancel puts the points back and leaves no step", async () => {
    spline().points[1].flag |= CurveFlags.SELECT;
    const before = points();
    const drag = await startDrag(true, ctx.curve.copy());
    drag.on_pointermove({ x: 0.2, y: 0.1 });
    drag.on_cancel();
    await settle();
    expect(points()).toEqual(before);
    expect(ctx.toolstack.length).toBe(0);
  });
});

/** A key press the editor can tell was taken, by `defaultPrevented`. */
function keydown(keyCode: number) {
  const e = new KeyboardEvent("keydown", { cancelable: true });
  Object.defineProperty(e, "keyCode", { value: keyCode });
  return e;
}

describe("hover and the delete keys (D7)", () => {
  /** Moves the pointer over the editor at `co`, in curve units. */
  function hover(ed: BSplineCurveEditor, co: number[]) {
    ed.onPointerMove(pressAt(co, 100));
  }

  test("hover marks the point under the pointer, and leaves the curve as it was", () => {
    const ed = editor(true, 100);
    const json = JSON.stringify(ctx.curve);
    const copy = ctx.curve.copy();
    hover(ed, points()[1]);
    expect(ed.hover).toBe(spline().points[1].eid);
    expect(JSON.stringify(ctx.curve)).toBe(json);
    expect(ctx.curve.equals(copy)).toBe(true);
    expect(spline().points.highlight).toBeUndefined();
  });

  for (const key of ["X", "Delete"] as const) {
    test(`${key} deletes the hovered point as one step, and leaves the selected ones`, async () => {
      const ed = editor(true, 100);
      spline().points[0].flag |= CurveFlags.SELECT;
      const kept = spline().points[0].eid;
      const gone = spline().points[1].eid;
      hover(ed, points()[1]);

      const e = keydown(key === "X" ? 88 : 46);
      ed.onKeyDown(e);
      await settle();

      const eids = Array.from(spline().points).map((p) => p.eid);
      expect(eids).toContain(kept);
      expect(eids).not.toContain(gone);
      expect(e.defaultPrevented).toBe(true);
      expect(ctx.toolstack.length).toBe(1);
    });
  }

  test("X with no point under the pointer does nothing, and is left to the app", async () => {
    const ed = editor(true, 100);
    hover(ed, [0.5, 0.25]);
    expect(ed.hover).toBeUndefined();
    const e = keydown(88);
    ed.onKeyDown(e);
    await settle();
    expect(points().length).toBe(2);
    expect(e.defaultPrevented).toBe(false);
  });
});

describe("the widget's toolUndo", () => {
  beforeAll(() => {
    const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
    proto.getContext = () =>
      new Proxy(
        {},
        {
          get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
          set: () => true,
        }
      );
    const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
    for (const sheet of sheets) {
      sheet.image ||= { src: "" };
    }
  });

  /** A column on `ctx`, built with the undo flag `undo`. */
  function column(undo: boolean) {
    const con = UIBase.createElement("colframe-x") as unknown as Container;
    document.body.appendChild(con);
    con.ctx = ctx as never;
    con.setUndo(undo);
    return con;
  }

  test("is true by default, and Container.prop sets it from the container and the property", () => {
    const fresh = UIBase.createElement("curve-widget-x") as unknown as Curve1DWidget;
    expect(fresh.toolUndo).toBe(true);

    const cases: [boolean, string, boolean][] = [
      [true, "curve", true],
      [false, "curve", false],
      [true, "quiet", false],
    ];
    for (const [undo, path, expected] of cases) {
      const widget = column(undo).prop(path as never) as unknown as Curve1DWidget;
      expect(widget.toolUndo).toBe(expected);
    }
  });

  test("init() leaves it alone, and a change of it rebuilds the editor to follow", () => {
    const widget = column(false).prop("curve" as never) as unknown as Curve1DWidget;
    widget.checkInit();
    expect(widget.useDataPathUndo).toBe(false);
    expect(widget.toolUndo).toBe(false);

    const first = widget.editor;
    expect(first?.binding.toolUndo()).toBe(false);
    widget.toolUndo = true;
    expect(widget.editor).not.toBe(first);
    expect(widget.editor?.binding.toolUndo()).toBe(true);
  });
});

describe("a point drag with the widget bound to the curve", () => {
  /** The widget on `ctx.curve`, built and listening to the curve's events. */
  function boundWidget(undo: boolean) {
    const con = UIBase.createElement("colframe-x") as unknown as Container;
    document.body.appendChild(con);
    con.ctx = ctx as never;
    con.setUndo(undo);
    const widget = con.prop("curve" as never) as unknown as Curve1DWidget;
    widget.checkInit();
    return widget;
  }

  // the widget once copied the curve's moves into a curve of its own, and wrote that copy back into
  // the bound curve with start positions of zero, so every other point went to (0, 0) (F19)
  for (const undo of [true, false]) {
    test(`moves the dragged point by the drag and leaves the others, ${undo ? "with" : "without"} a step`, async () => {
      const bspline = spline();
      const middle = bspline.add(0.5, 0.5);
      bspline.updateKnots();
      bspline.update();
      boundWidget(undo);
      for (const p of spline().points) {
        p.flag &= ~CurveFlags.SELECT;
      }
      const dragged = spline().points.findIndex((p) => p.eid === middle.eid);
      spline().points[dragged].flag |= CurveFlags.SELECT;
      const before = points();

      const drag = await startDrag(undo);
      drag.on_pointermove({ x: 0.1, y: 0.1 });
      drag.on_pointermove({ x: 0.2, y: 0.1 });
      drag.on_pointerup({} as PointerEvent);
      await settle();

      const after = points();
      expect(after.filter((_, i) => i !== dragged)).toEqual(before.filter((_, i) => i !== dragged));
      expect(after[dragged][0]).toBeCloseTo(0.7);
      expect(after[dragged][1]).toBeCloseTo(0.4);
    });
  }

  test("fires on_change at each move of a drag, and as often as before by its end", async () => {
    const bspline = spline();
    const middle = bspline.add(0.5, 0.5);
    bspline.updateKnots();
    bspline.update();
    const widget = boundWidget(true);
    for (const p of spline().points) {
      p.flag &= ~CurveFlags.SELECT;
    }
    spline().points.find((p) => p.eid === middle.eid)!.flag |= CurveFlags.SELECT;
    const calls: unknown[] = [];
    widget.on_change = (value) => calls.push(value);

    const drag = editor(true).startDrag(undefined);
    await settle();
    const counts: number[] = [];
    for (const at of [
      { x: 0, y: 0 },
      { x: 0.1, y: 0.1 },
      { x: 0.2, y: 0.1 },
    ]) {
      drag.on_pointermove(at);
      counts.push(calls.length);
    }
    drag.on_pointerup({} as PointerEvent);
    await settle();
    counts.push(calls.length);
    // once at each move after the first, which only sets where the drag starts, and the release
    // adds none
    expect(counts).toEqual([0, 1, 2, 2]);
    expect(calls.every((value) => value === widget.value)).toBe(true);
  });
});
