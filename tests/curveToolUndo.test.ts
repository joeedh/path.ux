import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { Curve1D } from "../scripts/path-controller/curve/curve1d";
import { BSplineCurve } from "../scripts/path-controller/curve/curve1d_bspline";
import {
  BSplineTransformOp,
  Curve1dBSplineResetOp,
} from "../scripts/path-controller/curve/curve1d_bspline_ops";
import { UndoFlags } from "../scripts/path-controller/toolsys/toolop";
import { CurveFlags } from "../scripts/path-controller/curve/curve1d_base";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import { Vector2 } from "../scripts/pathux";
import type { Curve1DWidget } from "../scripts/widgets/ui_curvewidget";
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

/** The editor as `makeGUI` leaves it, with no DOM: only what `runTool` reads. */
function editor(toolUndo: boolean) {
  const bspline = spline();
  (bspline as unknown as { uidata: unknown }).uidata = { toolUndo: () => toolUndo };
  return bspline;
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
        editor(toolUndo).runTool(ctx, path, { dataPath: "curve", ...inputs });
        await settle();
        expect(ctx.toolstack.length).toBe(toolUndo ? 1 : 0);
        expect(ctx.toolstack.cur).toBe(toolUndo ? 0 : -1);
      });
    }
  }

  // selection is view state, so it is no step in either position (J99)
  for (const toolUndo of [true, false]) {
    test(`curve1d.bspline_select_point leaves no step, toolUndo ${toolUndo}`, async () => {
      editor(toolUndo).runTool(ctx, "curve1d.bspline_select_point", {
        dataPath: "curve",
        point   : spline().points[0].eid,
      });
      await settle();
      expect(spline().points[0].flag & CurveFlags.SELECT).toBeTruthy();
      expect(ctx.toolstack.length).toBe(0);
    });
  }

  test("with no editor built, a tool leaves its step as before", async () => {
    spline().runTool(ctx, "curve1d.reset_bspline", { dataPath: "curve" });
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
      editor(toolUndo).runTool(ctx, op);
      const added = toolUndo ? 0 : UndoFlags.NO_UNDO;
      expect(op.undoflag).toBe(UndoFlags.HAS_UNDO_DATA | added);
      await settle();
    });
  }
});

/** Starts a drag of the selected points, as the editor's press does once it has selected. */
async function startDrag(toolUndo: boolean, gestureStart?: Curve1D) {
  const op = new BSplineTransformOp<ContextLike>();
  op.inputs.dataPath.setValue("curve");
  op.gestureStart = gestureStart as unknown as typeof op.gestureStart;
  editor(toolUndo).runTool(ctx, op);
  await settle();
  // the first move only sets where the drag starts
  op.on_pointermove({ x: 0, y: 0 });
  return op;
}

describe("a curve gesture is one undo step (J99)", () => {
  for (const toolUndo of [true, false]) {
    test(`a press and release with no move leaves no step, toolUndo ${toolUndo}`, async () => {
      spline().points[1].flag |= CurveFlags.SELECT;
      const before = points();
      const op = await startDrag(toolUndo);
      op.on_pointerup({} as PointerEvent);
      await settle();
      expect(points()).toEqual(before);
      expect(ctx.toolstack.length).toBe(0);
    });

    test(`a drag leaves ${toolUndo ? "exactly one step" : "no step"}, toolUndo ${toolUndo}`, async () => {
      spline().points[1].flag |= CurveFlags.SELECT;
      const op = await startDrag(toolUndo);
      op.on_pointermove({ x: 0.1, y: 0.1 });
      op.on_pointermove({ x: 0.2, y: 0.1 });
      op.on_pointerup({} as PointerEvent);
      await settle();
      expect(ctx.toolstack.length).toBe(toolUndo ? 1 : 0);
    });
  }

  test("one undo puts the dragged curve back, and a redo moves it again", async () => {
    spline().points[1].flag |= CurveFlags.SELECT;
    const before = points();
    const op = await startDrag(true);
    op.on_pointermove({ x: 0.2, y: 0.1 });
    op.on_pointerup({} as PointerEvent);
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
    editor(true).runTool(
      ctx,
      "curve1d.bspline_add_point",
      { dataPath: "curve", x: 0.5, y: 0.5 },
      false
    );
    await settle();
    expect(points().length).toBe(before.length + 1);
    const op = await startDrag(true, start);
    op.on_pointermove({ x: 0.1, y: 0.1 });
    op.on_pointerup({} as PointerEvent);
    await settle();
    expect(ctx.toolstack.length).toBe(1);

    await ctx.toolstack.undo();
    expect(points()).toEqual(before);
  });

  test("a click that adds a point and does not move is one step", async () => {
    const before = points();
    const start = ctx.curve.copy();
    editor(true).runTool(
      ctx,
      "curve1d.bspline_add_point",
      { dataPath: "curve", x: 0.5, y: 0.5 },
      false
    );
    await settle();
    const op = await startDrag(true, start);
    op.on_pointerup({} as PointerEvent);
    await settle();
    expect(ctx.toolstack.length).toBe(1);
    await ctx.toolstack.undo();
    expect(points()).toEqual(before);
  });

  test("Escape after a point added at the press removes the point and leaves no step", async () => {
    const before = points();
    const start = ctx.curve.copy();
    editor(true).runTool(
      ctx,
      "curve1d.bspline_add_point",
      { dataPath: "curve", x: 0.5, y: 0.5 },
      false
    );
    await settle();
    const op = await startDrag(true, start);
    op.on_pointermove({ x: 0.1, y: 0.1 });
    op.on_keydown({ keyCode: 27 } as KeyboardEvent);
    await settle();
    expect(points()).toEqual(before);
    expect(ctx.toolstack.length).toBe(0);
  });
});

/**
 * The editor as `makeGUI` leaves it, enough for a press: a canvas at the origin drawn at 100 pixels
 * a unit, so a press at (x, y) lands at curve (x / 100, -y / 100). Returns the press and the drag
 * it starts.
 */
function pressable(toolUndo: boolean) {
  const bspline = spline();
  const ui = {
    start_mpos : new Vector2(),
    transpoints: [],
    dom        : { ctx },
    toolUndo   : () => toolUndo,
    canvas     : { getClientRects: () => [{ left: 0, top: 0 }] },
    draw_trans : [100, [0, 0]],
    datapath   : "curve",
  };
  (bspline as unknown as { uidata: unknown }).uidata = ui;
  bspline.redraw = () => {};
  let drag: BSplineTransformOp<ContextLike> | undefined;
  const runTool = bspline.runTool.bind(bspline);
  bspline.runTool = (runCtx, tool, inputs, step) => {
    if (tool instanceof BSplineTransformOp) {
      drag = tool;
    }
    runTool(runCtx, tool, inputs, step);
  };
  return {
    async press(co: number[]) {
      bspline._on_mousedown({ x: co[0] * 100, y: -co[1] * 100, shiftKey: false } as MouseEvent);
      await settle();
      expect(drag?.modalRunning).toBe(true);
      // the first move only sets where the drag starts
      drag!.on_pointermove({ x: 0, y: 0 });
      return drag!;
    },
  };
}

// The press itself: what it selects or adds belongs to the gesture's one step, not a step of its own
describe("a press in the editor", () => {
  // the press's drag saves its dpi as the tool's default, which a drag built by hand then reads
  afterEach(() => {
    const op = new BSplineTransformOp();
    op.inputs.dpi.setValue(1);
    op.saveDefaultInputs();
  });

  test("on empty space adds a point as one step, which one undo removes", async () => {
    const before = points();
    const op = await pressable(true).press([0.5, 0.5]);
    op.on_pointerup({} as PointerEvent);
    await settle();
    expect(points().length).toBe(before.length + 1);
    expect(ctx.toolstack.length).toBe(1);
    await ctx.toolstack.undo();
    expect(points()).toEqual(before);
  });

  test("on a point and dragged is one step, which one undo takes back", async () => {
    const before = points();
    const op = await pressable(true).press(before[1]);
    expect(spline().points[1].flag & CurveFlags.SELECT).toBeTruthy();
    op.on_pointermove({ x: 0.1, y: 0.1 });
    op.on_pointerup({} as PointerEvent);
    await settle();
    expect(ctx.toolstack.length).toBe(1);
    await ctx.toolstack.undo();
    expect(points()).toEqual(before);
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
    const op = await startDrag(true);
    op.on_pointermove({ x: 0.2, y: 0.1 });
    ctx.curve = otherCurve();
    const json = JSON.stringify(ctx.curve);
    op.on_pointermove({ x: 0.3, y: 0.1 });
    op.on_pointerup({} as PointerEvent);
    await settle();
    expect(ctx.toolstack.length).toBe(0);
    expect(JSON.stringify(ctx.curve)).toBe(json);
  });

  test("at Escape puts back the curve it edited, and leaves the new one alone", async () => {
    const edited = ctx.curve;
    const before = points();
    spline().points[1].flag |= CurveFlags.SELECT;
    const op = await startDrag(true, edited.copy());
    op.on_pointermove({ x: 0.2, y: 0.1 });
    expect(points()).not.toEqual(before);
    ctx.curve = otherCurve();
    const json = JSON.stringify(ctx.curve);
    op.on_keydown({ keyCode: 27 } as KeyboardEvent);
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
      const bspline = spline();
      bspline.points[1].flag |= CurveFlags.SELECT;
      const before = points();

      const op = new BSplineTransformOp<ContextLike>();
      op.inputs.dataPath.setValue("curve");
      editor(toolUndo).runTool(ctx, op);
      await settle();
      expect(op.modalRunning).toBe(true);

      op.on_pointermove({ x: 0, y: 0 });
      op.on_pointermove({ x: 0.2, y: 0.3 });
      expect(points()).not.toEqual(before);

      op.on_keydown({ keyCode: 27 } as KeyboardEvent);
      await settle();
      expect(points()).toEqual(before);
      expect(ctx.toolstack.length).toBe(0);
      expect(ctx.toolstack.cur).toBe(-1);
    });
  }

  test("a drag that ends normally keeps its move, as a step only when toolUndo is true", async () => {
    for (const toolUndo of [true, false]) {
      const bspline = spline();
      bspline.points[1].flag |= CurveFlags.SELECT;
      const before = points();

      const op = new BSplineTransformOp<ContextLike>();
      op.inputs.dataPath.setValue("curve");
      const length = ctx.toolstack.length;
      editor(toolUndo).runTool(ctx, op);
      await settle();
      op.on_pointermove({ x: 0, y: 0 });
      op.on_pointermove({ x: 0.2, y: 0.3 });
      op.on_pointerup({} as PointerEvent);
      await settle();
      expect(points()).not.toEqual(before);
      expect(ctx.toolstack.length - length).toBe(toolUndo ? 1 : 0);
    }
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

  test("init() leaves it alone, and the editor reads it at each run", () => {
    const widget = column(false).prop("curve" as never) as unknown as Curve1DWidget;
    widget.checkInit();
    widget.rebuild();
    expect(widget.useDataPathUndo).toBe(false);
    expect(widget.toolUndo).toBe(false);

    const gen = widget.value.generators.active as unknown as {
      uidata: { toolUndo(): boolean } | undefined;
    };
    expect(gen.uidata?.toolUndo()).toBe(false);
    widget.toolUndo = true;
    expect(gen.uidata?.toolUndo()).toBe(true);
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
    widget.rebuild();
    widget.checkCurve1dEvents();
    return widget;
  }

  // the widget copies the curve's moves into its own curve, and wrote that copy back into the
  // bound curve with start positions of zero, so every other point went to (0, 0) (F19)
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

      const op = new BSplineTransformOp<ContextLike>();
      op.inputs.dataPath.setValue("curve");
      editor(undo).runTool(ctx, op);
      await settle();
      op.on_pointermove({ x: 0, y: 0 });
      op.on_pointermove({ x: 0.1, y: 0.1 });
      op.on_pointermove({ x: 0.2, y: 0.1 });
      op.on_pointerup({} as PointerEvent);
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

    const op = new BSplineTransformOp<ContextLike>();
    op.inputs.dataPath.setValue("curve");
    editor(true).runTool(ctx, op);
    await settle();
    const counts: number[] = [];
    for (const at of [
      { x: 0, y: 0 },
      { x: 0.1, y: 0.1 },
      { x: 0.2, y: 0.1 },
    ]) {
      op.on_pointermove(at);
      counts.push(calls.length);
    }
    op.on_pointerup({} as PointerEvent);
    await settle();
    counts.push(calls.length);
    // as before the fix: once at each move after the first, which only sets where the drag starts,
    // and the release adds none
    expect(counts).toEqual([0, 1, 2, 2]);
    expect(calls.every((value) => value === widget.value)).toBe(true);
  });
});
