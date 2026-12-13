import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { flushPathNotifications } from "../scripts/path-controller/controller/pathwatch";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { keymap } from "../scripts/path-controller/util/events";
import { Curve1D } from "../scripts/path-controller/curve/curve1d";
import type { BSplineCurve } from "../scripts/path-controller/curve/curve1d_bspline";
import { CurveFlags } from "../scripts/path-controller/curve/curve1d_base";
import { iconmanager, PackFlags, UIBase } from "../scripts/core/ui_base";
import type { Curve1DWidget } from "../scripts/widgets/ui_curvewidget";
import { BSplineCurveEditor, EquationCurveEditor, type CurveEditor } from "../scripts/pathux";
import type { Container } from "../scripts/core/ui";

// The curve widget writes its curve through paths below its own (J87): each control is a bound
// control, and an unbound widget writes a curve of its own through a local context (D4)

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

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Every element below `root`, through shadow roots. */
function all(root: ParentNode): Element[] {
  return Array.from(root.querySelectorAll("*")).flatMap((el) => [
    el,
    ...(el.shadowRoot ? all(el.shadowRoot) : []),
  ]);
}

/** The control in `widget` bound to `path`. */
function control(widget: Curve1DWidget, path: string) {
  const found = all(widget.shadowRoot!).find((el) => el.getAttribute("datapath") === path);
  expect(found, path).toBeDefined();
  return found as unknown as UIBase;
}

/** A column on `ctx`, built with the undo flag `undo`. */
function column(undo = true) {
  const con = UIBase.createElement("colframe-x") as unknown as Container;
  document.body.appendChild(con);
  con.ctx = ctx as never;
  con.setUndo(undo);
  return con;
}

function bound(path = "curve", undo = true) {
  const widget = column(undo).prop(path as never) as unknown as Curve1DWidget;
  widget.checkInit();
  return widget;
}

function unbound() {
  const con = column();
  const widget = con.curve1d() as unknown as Curve1DWidget;
  widget.checkInit();
  return widget;
}

const spline = (curve: Curve1D) => curve.generators.active as unknown as BSplineCurve;

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });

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

beforeEach(() => {
  ctx = new Ctx();
  ctx.api = buildAPI();
  ctx.toolstack = new ToolStack(ctx as never);
  ctx.toolstack.ctx = ctx as never;
  ctx.curve.setGenerator("bspline");
});

// The routes J87 named: each control writes a path below the curve, and is one step when the
// curve allows undo and the widget's toolUndo is true (D3)
const ROUTES: [string, unknown][] = [
  ["active.deg", 3],
  ["active.interpolating", true],
  ["clipToRange", true],
  ["xRange[1]", 2],
  ["generatorType", 1],
];

describe("the bound widget's controls", () => {
  test("are bound to paths below the curve, with Interpolating the first check box", () => {
    const widget = bound();
    for (const [sub] of ROUTES) {
      control(widget, `curve.${sub}`);
    }
    const checks = all(widget.shadowRoot!).filter((el) => el.tagName === "CHECK-X");
    expect(checks[0].getAttribute("datapath")).toBe("curve.active.interpolating");
  });

  // paint's panels label their fields; labels inside the widget widened the whole panel, which
  // moved the press of every test that aims at a field's middle
  test("take no labels from a panel that labels its fields", () => {
    const con = column();
    con.inherit_packflag |= PackFlags.FORCE_PROP_LABELS;
    const widget = con.prop("curve" as never) as unknown as Curve1DWidget;
    widget.checkInit();

    control(widget, "curve.active.deg");
    expect(all(widget.shadowRoot!).filter((el) => el.tagName === "WIDGET-WITH-LABEL-X")).toEqual(
      []
    );
  });

  for (const [sub, value] of ROUTES) {
    for (const [path, undo, steps] of [
      ["curve", true, 1],
      ["curve", false, 0],
      ["quiet", true, 0],
    ] as const) {
      test(`${sub} is ${steps} step on ${path} with the column's undo ${undo}`, async () => {
        const widget = bound(path, undo);
        const target = path === "curve" ? ctx.curve : ctx.quiet;
        const before = JSON.stringify(target);

        const el = control(widget, `${path}.${sub}`);
        el.setPathValue(el.ctx, `${path}.${sub}`, value);
        await settle();

        expect(JSON.stringify(target)).not.toBe(before);
        expect(ctx.toolstack.length).toBe(steps);
        if (steps) {
          await ctx.toolstack.undo();
          expect(JSON.stringify(target)).toBe(before);
        }
      });
    }
  }

  // Container.prop folds a noUndo curve into toolUndo; Container.curve1d leaves that to the widget
  for (const [sub, value] of ROUTES) {
    test(`${sub} is no step on a noUndo curve, through Container.curve1d`, async () => {
      const widget = column(true).curve1d("quiet") as unknown as Curve1DWidget;
      widget.checkInit();
      expect(widget.writesUndo).toBe(false);

      const el = control(widget, `quiet.${sub}`);
      el.setPathValue(el.ctx, `quiet.${sub}`, value);
      await settle();
      expect(ctx.toolstack.length).toBe(0);
    });
  }

  test("a curve tool is no step on a noUndo curve, through Container.curve1d", async () => {
    const widget = column(true).curve1d("quiet") as unknown as Curve1DWidget;
    widget.checkInit();
    spline(ctx.quiet).points[1].co[1] = 0.9;
    const before = JSON.stringify(ctx.quiet);

    await (widget.editor as CurveEditor).runTool("curve1d.reset_bspline");
    expect(JSON.stringify(ctx.quiet)).not.toBe(before);
    expect(ctx.toolstack.length).toBe(0);
  });

  // each discrete action is its own step (widget undo runs, J85), Degree's arrow keys included
  test("two arrow keys on Degree are two steps, which undo takes back one at a time", async () => {
    const widget = bound();
    // the arrow keys belong to the slider inside the bound control's text box row
    const outer = control(widget, "curve.active.deg");
    const degree = all(outer.shadowRoot ?? outer).find(
      (el) => el.tagName === "NUMSLIDER-SIMPLE-BASE-X"
    )!;
    expect(degree).toBeDefined();
    expect(spline(ctx.curve).deg).toBe(6);

    for (let i = 0; i < 2; i++) {
      const e = new KeyboardEvent("keydown");
      Object.defineProperty(e, "keyCode", { value: keymap["Left"] });
      degree.dispatchEvent(e);
      await settle();
    }
    expect(spline(ctx.curve).deg).toBe(4);
    expect(ctx.toolstack.length).toBe(2);

    await ctx.toolstack.undo();
    expect(spline(ctx.curve).deg).toBe(5);
    await ctx.toolstack.undo();
    expect(spline(ctx.curve).deg).toBe(6);
  });

  test("a Degree drag does not rebuild the editor, and calls on_change at each write", () => {
    const widget = bound();
    const editor = widget.editor;
    const calls: unknown[] = [];
    widget.on_change = (value) => calls.push(value);

    for (const deg of [2, 3, 4]) {
      ctx.api.setValue(ctx as never, "curve.active.deg", deg);
    }

    expect(widget.editor).toBe(editor);
    expect(calls.length).toBe(3);
    expect(calls.every((value) => value === ctx.curve)).toBe(true);
  });

  test("a change of type builds the new type's editor", () => {
    const widget = bound();
    expect(widget.editor).toBeInstanceOf(BSplineCurveEditor);

    ctx.api.setValue(ctx as never, "curve.generatorType", 1);
    expect(widget.editor).toBeInstanceOf(EquationCurveEditor);
    control(widget, "curve.active.equation");
  });

  test("follows a curve object put in place of the one it was built on", () => {
    const widget = bound();
    const other = new Curve1D();
    other.setGenerator("equation");
    ctx.curve = other;
    widget.update();
    expect(widget.value).toBe(other);
    expect(widget.editor).toBeInstanceOf(EquationCurveEditor);
  });

  test("reports nothing while its path holds no curve, and nothing when the same curve returns", () => {
    // an equation curve, so the widget's own default curve would differ from the last report
    ctx.curve.setGenerator("equation");
    const widget = bound();
    const curve = ctx.curve;
    const calls: unknown[] = [];
    widget.on_change = (value) => calls.push(value);

    (ctx as { curve: Curve1D | undefined }).curve = undefined;
    ctx.api.notifyChange("curve");
    flushPathNotifications();
    widget.update();
    expect(widget.internalDisabled).toBe(true);
    expect(calls).toEqual([]);

    ctx.curve = curve;
    ctx.api.notifyChange("curve");
    flushPathNotifications();
    widget.update();
    expect(widget.internalDisabled).toBe(false);
    expect(calls).toEqual([]);
  });

  test("hover leaves the curve and its saved highlight alone", () => {
    const widget = bound();
    const editor = widget.editor as BSplineCurveEditor;
    const json = JSON.stringify(ctx.curve);
    editor.hover = spline(ctx.curve).points[1].eid;
    widget._redraw();
    expect(JSON.stringify(ctx.curve)).toBe(json);
  });
});

describe("the widget's value (D6)", () => {
  /** A curve unlike the default one. */
  function otherCurve() {
    const curve = new Curve1D();
    curve.setGenerator("bspline");
    spline(curve).points[1].co[1] = 0.125;
    return curve;
  }

  for (const undo of [true, false]) {
    test(`written on a bound widget goes through its path as ${undo ? "one step" : "no step"}`, async () => {
      const widget = bound("curve", undo);
      const before = JSON.stringify(ctx.curve);
      const next = otherCurve();

      widget.value = next;
      await settle();

      expect(ctx.curve.equals(next)).toBe(true);
      expect(ctx.toolstack.length).toBe(undo ? 1 : 0);
      if (undo) {
        await ctx.toolstack.undo();
        expect(JSON.stringify(ctx.curve)).toBe(before);
      }
    });
  }
});

describe("an unbound widget (D4)", () => {
  test("writes its own curve through its controls, and leaves no step anywhere", async () => {
    const widget = unbound();
    const curve = widget.value;
    const el = control(widget, "curve.active.deg");
    expect(el.ctx).not.toBe(ctx);

    el.setPathValue(el.ctx, "curve.active.deg", 2);
    await settle();

    expect(spline(curve).deg).toBe(2);
    expect(ctx.toolstack.length).toBe(0);
    expect((el.ctx as unknown as Ctx).toolstack.length).toBe(0);
  });

  test("drags a point of its own curve, and leaves no step anywhere", async () => {
    const widget = unbound();
    const curve = widget.value;
    spline(curve).points[1].flag |= CurveFlags.SELECT;
    const before = spline(curve).points[1].co[0];

    const editor = widget.editor as BSplineCurveEditor;
    const op = editor.startDrag(curve.copy());
    await settle();
    op.on_pointermove({ x: 0, y: 0 });
    op.on_pointermove({ x: -40, y: 0 });
    op.on_pointerup({} as PointerEvent);
    await settle();

    expect(spline(curve).points[1].co[0]).not.toBe(before);
    expect(ctx.toolstack.length).toBe(0);
    expect((editor.binding.ctx() as unknown as Ctx).toolstack.length).toBe(0);
  });

  test("keeps its controls on the local context when the app's is set again", () => {
    const widget = unbound();
    const local = control(widget, "curve.active.deg").ctx;
    const next = new Ctx();
    next.api = ctx.api;

    // as the widget's own ctx is set, and as the screen's walk sets it from the parent
    widget.ctx = next as never;
    expect(control(widget, "curve.active.deg").ctx).toBe(local);
    (widget.parentWidget as UIBase).ctx = next as never;
    expect(control(widget, "curve.active.deg").ctx).toBe(local);
    expect(widget.ctx).toBe(next);
  });

  test("two of them do not disturb each other", () => {
    const a = unbound();
    const b = unbound();
    const bBefore = JSON.stringify(b.value);
    const calls: unknown[] = [];
    b.on_change = (value) => calls.push(value);

    const el = control(a, "curve.active.deg");
    el.setPathValue(el.ctx, "curve.active.deg", 2);
    b.update();

    expect(spline(a.value).deg).toBe(2);
    expect(JSON.stringify(b.value)).toBe(bBefore);
    expect(calls.length).toBe(0);
  });

  test("takes a value as its own curve, and reports it", () => {
    const widget = unbound();
    const calls: unknown[] = [];
    widget.on_change = (value) => calls.push(value);

    const next = new Curve1D();
    next.setGenerator("guassian");
    widget.value = next;

    expect(widget.value.equals(next)).toBe(true);
    expect(widget.value).not.toBe(next);
    expect((widget.editor as CurveEditor).constructor.name).toBe("GuassianCurveEditor");
    expect(calls.length).toBe(1);
  });
});
