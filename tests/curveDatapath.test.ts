import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { DataPathSetOp } from "../scripts/path-controller/controller/controller_ops";
import { flushPathNotifications } from "../scripts/path-controller/controller/pathwatch";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { PropTypes } from "../scripts/path-controller/toolsys/toolprop";
import { Curve1D } from "../scripts/path-controller/curve/curve1d";
import { CurveConstructors } from "../scripts/path-controller/curve/curve1d_base";
import { defineCurve1DAPI } from "../scripts/path-controller/curve/curve1d_api";
import type { BSplineCurve } from "../scripts/path-controller/curve/curve1d_bspline";
import type { GuassianCurve } from "../scripts/path-controller/curve/curve1d_basic";
import type { EaseCurve } from "../scripts/path-controller/curve/curve1d_anim";
import { UIBase } from "../scripts/core/ui_base";
import type { Container } from "../scripts/core/ui";
import "../scripts/pathux";

// A path may continue past a curve property into the curve, and every write through it is an
// ordinary datapath set: undoable, recomputing the curve, and heard by the curve's own callbacks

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
let curveChanges: number;

function buildAPI() {
  const api = new DataAPI();
  const st = api.mapStruct(Ctx);
  st.curve1d("curve", "curve", "Curve").on("change", () => {
    curveChanges++;
  });
  st.curve1d("quiet", "quiet", "Quiet").noUndo();
  api.rootContextStruct = st;
  buildToolSysAPI(api as DataAPI, false);
  return api;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const get = (path: string) => ctx.api.getValue(ctx as never, path);
const set = (path: string, value: unknown) => ctx.api.setValue(ctx as never, path, value);
const spline = () => ctx.curve.generators.active as unknown as BSplineCurve;
const typeIndex = (name: string) =>
  CurveConstructors.findIndex((cls) => cls.define().name === name);

/** Runs a datapath set as the toolstack would for a widget whose writes are steps. */
async function step(path: string, value: unknown) {
  const op = DataPathSetOp.create(ctx as never, path, value, "test");
  expect(op).toBeDefined();
  await ctx.toolstack.execTool(ctx as never, op!);
  await settle();
}

/** Samples the curve, to compare its output before and after a change. */
const samples = (curve: Curve1D) => [0, 0.2, 0.4, 0.6, 0.8, 1].map((s) => curve.evaluate(s));

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

beforeEach(() => {
  curveChanges = 0;
  ctx = new Ctx();
  ctx.api = buildAPI();
  ctx.toolstack = new ToolStack(ctx as never);
  ctx.toolstack.ctx = ctx as never;
  ctx.curve.setGenerator("bspline");
});

describe("paths below a curve property", () => {
  test("resolve, and name the curve they passed through", () => {
    const res = ctx.api.resolvePath(ctx as never, "curve.active.deg")!;
    expect(res.prop?.type).toBe(PropTypes.INT);
    expect(res.enclosing?.path).toBe("curve");
    expect(res.enclosing?.owner).toBe(ctx);
    expect(res.enclosing?.value).toBe(ctx.curve);
    expect(get("curve.active.deg")).toBe(spline().deg);
  });

  test("the curve path itself is still a curve", () => {
    const res = ctx.api.resolvePath(ctx as never, "curve")!;
    expect(res.prop?.type).toBe(PropTypes.CURVE);
    expect(res.enclosing).toBeUndefined();
    expect(get("curve")).toBe(ctx.curve);
  });

  test("a degree write rounds, clamps and recomputes the curve", () => {
    const expected = ctx.curve.copy();
    const gen = expected.generators.active as unknown as BSplineCurve;
    gen.deg = 4;
    gen.fullUpdate();

    set("curve.active.deg", 3.6);
    expect(spline().deg).toBe(4);
    expect(samples(ctx.curve)).toEqual(samples(expected));

    set("curve.active.deg", 12);
    expect(spline().deg).toBe(7);
    set("curve.active.deg", 0);
    expect(spline().deg).toBe(1);
  });

  test("interpolation, the range and the clip write the curve", () => {
    set("curve.active.interpolating", true);
    expect(spline().interpolating).toBe(true);

    set("curve.xRange[1]", 2);
    expect(ctx.curve.xRange[1]).toBe(2);
    expect(get("curve.xRange[1]")).toBe(2);

    set("curve.clipToRange", true);
    expect(ctx.curve.clipToRange).toBe(true);
  });

  test("the type list picks a generator, and the other types' fields follow it", () => {
    set("curve.generatorType", typeIndex("guassian"));
    expect(ctx.curve.generatorType).toBe("GuassianCurve");
    expect(get("curve.generatorType")).toBe(typeIndex("guassian"));

    set("curve.active.height", 2.5);
    expect((ctx.curve.generators.active as unknown as GuassianCurve).height).toBe(2.5);

    set("curve.generatorType", typeIndex("ease"));
    const ease = ctx.curve.generators.active as unknown as EaseCurve;
    set("curve.active.mode_in", false);
    expect(ease.params.mode_in).toBe(0);
    expect(get("curve.active.mode_in")).toBe(false);
    set("curve.active.mode_in", true);
    expect(ease.params.mode_in).toBe(1);

    set("curve.generatorType", typeIndex("equation"));
    set("curve.active.equation", "x*x");
    expect(get("curve.active.equation")).toBe("x*x");
  });

  test("a path into another type's field does not resolve", () => {
    expect(ctx.api.resolvePath(ctx as never, "curve.active.height")).toBeUndefined();
  });

  test("do not resolve, and run no getter, where the curve property holds nothing", () => {
    (ctx as { curve: Curve1D | undefined }).curve = undefined;
    expect(ctx.api.resolvePath(ctx as never, "curve.xRange[0]")).toBeUndefined();
    // an ordinary unresolved path records its reason; a getter that threw on nothing records none
    expect(ctx.api.lastResolveError).toBeDefined();
  });
});

describe("a write below a curve", () => {
  test("fires the curve property's change callbacks", () => {
    set("curve.active.deg", 4);
    expect(curveChanges).toBe(1);

    set("curve.generatorType", typeIndex("guassian"));
    expect(curveChanges).toBe(2);
  });

  test("by a curve tool fires them too, and again at its undo", async () => {
    await ctx.api.execTool(ctx as never, "curve1d.reset_bspline", { dataPath: "curve" });
    expect(curveChanges).toBe(1);

    await ctx.toolstack.undo();
    expect(curveChanges).toBe(2);
  });

  test("fires the curve's update event", () => {
    let updates = 0;
    ctx.curve.on("update", () => updates++);
    set("curve.active.interpolating", true);
    expect(updates).toBe(1);
  });

  test("wakes a watcher of the curve path", () => {
    const seen: unknown[] = [];
    ctx.api.watch(ctx as never, "curve", (value: unknown) => seen.push(value), {
      debounce: "immediate",
    });
    flushPathNotifications();
    seen.length = 0;

    set("curve.active.deg", 5);
    flushPathNotifications();
    expect(seen.length).toBeGreaterThan(0);
  });
});

describe("undo of a write below a curve", () => {
  test("a degree write is one step that undo and redo take back and repeat", async () => {
    const before = samples(ctx.curve);
    const deg = spline().deg;
    await step("curve.active.deg", deg - 2);
    expect(ctx.toolstack.length).toBe(1);
    const after = samples(ctx.curve);

    await ctx.toolstack.undo(ctx as never);
    expect(spline().deg).toBe(deg);
    expect(samples(ctx.curve)).toEqual(before);

    await ctx.toolstack.redo(ctx as never);
    expect(spline().deg).toBe(deg - 2);
    expect(samples(ctx.curve)).toEqual(after);
  });

  test("a type change's undo and redo bring back each generator with its fields", async () => {
    set("curve.generatorType", typeIndex("guassian"));
    set("curve.active.height", 3);
    set("curve.generatorType", typeIndex("bspline"));
    const bspline = ctx.curve.generators.active;

    await step("curve.generatorType", typeIndex("guassian"));
    expect((ctx.curve.generators.active as unknown as GuassianCurve).height).toBe(3);

    curveChanges = 0;
    await ctx.toolstack.undo(ctx as never);
    expect(ctx.curve.generators.active).toBe(bspline);
    expect(curveChanges).toBe(1);

    await ctx.toolstack.redo(ctx as never);
    expect((ctx.curve.generators.active as unknown as GuassianCurve).height).toBe(3);
  });

  test("a range write is one step", async () => {
    await step("curve.xRange[0]", -1);
    expect(ctx.curve.xRange[0]).toBe(-1);
    await ctx.toolstack.undo(ctx as never);
    expect(ctx.curve.xRange[0]).toBe(0);
  });

  test("an undo whose path no longer resolves does not throw", async () => {
    await step("curve.active.deg", 5);
    // a change that leaves no step, after which active.deg names nothing
    set("curve.generatorType", typeIndex("guassian"));
    await expect(ctx.toolstack.undo(ctx as never)).resolves.not.toThrow();
  });
});

describe("the curve structs", () => {
  test("are registered once per api, and two apis do not share them", () => {
    get("curve.active.deg");
    const first = ctx.api.propertyStruct(PropTypes.CURVE);
    expect(ctx.api.propertyStruct(PropTypes.CURVE)).toBe(first);
    expect(defineCurve1DAPI(ctx.api)).toBe(first);

    const other = buildAPI();
    expect(other.propertyStruct(PropTypes.CURVE)).not.toBe(first);
  });

  test("defineCurve1DAPI called first is the struct the resolver then uses", () => {
    const api = buildAPI();
    const st = defineCurve1DAPI(api);
    expect(api.propertyStruct(PropTypes.CURVE)).toBe(st);
  });
});

describe("Container.prop on a path below a curve", () => {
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
  });

  function column(undo: boolean) {
    const con = UIBase.createElement("colframe-x") as unknown as Container;
    document.body.appendChild(con);
    con.ctx = ctx as never;
    con.setUndo(undo);
    return con;
  }

  test("makes steps only where both the container and the curve property allow them", () => {
    const cases: [boolean, string, boolean][] = [
      [true, "curve.active.deg", true],
      [false, "curve.active.deg", false],
      [true, "quiet.active.deg", false],
      [false, "quiet.active.deg", false],
    ];
    for (const [undo, path, expected] of cases) {
      const widget = column(undo).prop(path as never) as unknown as UIBase<ContextLike>;
      expect(widget.useDataPathUndo).toBe(expected);
    }
  });
});
