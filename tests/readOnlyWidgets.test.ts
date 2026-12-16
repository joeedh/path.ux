import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { flushPathNotifications } from "../scripts/path-controller/controller/pathwatch";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { keymap } from "../scripts/path-controller/util/events";
import { Curve1D } from "../scripts/path-controller/curve/curve1d";
import type { BSplineCurve } from "../scripts/path-controller/curve/curve1d_bspline";
import { Vector3, Vector4 } from "../scripts/path-controller/util/vectormath";
import { iconmanager, PackFlags, UIBase } from "../scripts/core/ui_base";
import type { Container } from "../scripts/core/ui";
import type { Curve1DWidget } from "../scripts/widgets/ui_curvewidget";
import type { ColorPickerButton } from "../scripts/widgets/ui_colorpicker2";
import { color2css } from "../scripts/core/ui_theme";
// registers every widget the container builds
import "../scripts/pathux";

// A property flagged READ_ONLY gets the widget its type normally gets, disabled; a string keeps
// its label. A press or a key on the disabled widget writes nothing

/** Doubles as the data-api root, since path resolution starts at the context. */
class Ctx {
  num = 0.5;
  check = true;
  mode = 1;
  flags = 1;
  vec = new Vector3([1, 2, 3]);
  color = new Vector4([0.25, 0.5, 0.75, 1]);
  curve = new Curve1D();
  name = "fixed";
  free = 0.5;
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
  st.float("num", "num", "Number").range(0, 1).readOnly();
  st.bool("check", "check", "Check").readOnly();
  st.enum("mode", "mode", { A: 0, B: 1, C: 2 }, "Mode").readOnly();
  st.flags("flags", "flags", { ONE: 1, TWO: 2 }, "Flags").readOnly();
  st.vec3("vec", "vec", "Vector").readOnly();
  st.color4("color", "color", "Color").readOnly();
  st.curve1d("curve", "curve", "Curve").readOnly();
  st.string("name", "name", "Name").readOnly();
  st.float("free", "free", "Free").range(0, 1);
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

function column() {
  const con = UIBase.createElement("colframe-x") as unknown as Container;
  document.body.appendChild(con);
  con.ctx = ctx as never;
  return con;
}

function build(path: string, packflag = 0) {
  const widget = column().prop(path as never, packflag) as unknown as UIBase;
  widget.checkInit();
  widget.flushUpdate();
  flushPathNotifications();
  return widget;
}

/** The model's values, to compare before and after a widget is poked. */
function model() {
  return JSON.stringify({
    num  : ctx.num,
    check: ctx.check,
    mode : ctx.mode,
    flags: ctx.flags,
    vec  : Array.from(ctx.vec),
    color: Array.from(ctx.color),
    curve: ctx.curve.toJSON(),
    name : ctx.name,
  });
}

const KEYS = ["Left", "Right", "Up", "Down", "Enter", "Space"] as const;

/** Presses and keys sent to the widget and to every element inside it. */
async function poke(widget: UIBase) {
  const targets = [widget, ...all(widget), ...all(widget.shadowRoot!)];
  for (const el of targets) {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const init = { bubbles: true, composed: true, button: 0, clientX: 5, clientY: 5 };
      el.dispatchEvent(
        type.startsWith("pointer") ? new PointerEvent(type, init) : new MouseEvent(type, init)
      );
    }
    for (const key of KEYS) {
      const e = new KeyboardEvent("keydown", { bubbles: true, composed: true });
      Object.defineProperty(e, "keyCode", { value: keymap[key] });
      el.dispatchEvent(e);
    }
  }
  await settle();
  flushPathNotifications();
}

/** Every fill a canvas makes, by its fill style, with "clear" for each clearRect. */
let drawn: string[] = [];

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });

  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () => {
    let fillStyle = "";
    return new Proxy(
      {},
      {
        get: (_t, key) => {
          if (key === "measureText") return () => ({ width: 10 });
          if (key === "fill") return () => drawn.push(fillStyle);
          if (key === "clearRect") return () => drawn.push("clear");
          return () => undefined;
        },
        set: (_t, key, v) => {
          if (key === "fillStyle") fillStyle = v as string;
          return true;
        },
      }
    );
  };
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

beforeEach(() => {
  document.body.innerHTML = "";
  ctx = new Ctx();
  ctx.api = buildAPI();
  ctx.toolstack = new ToolStack(ctx as never);
  ctx.toolstack.ctx = ctx as never;
  ctx.curve.setGenerator("bspline");
});

const value = (w: UIBase) => (w as unknown as { value: unknown }).value;

const CASES: [string, string, number, (w: UIBase) => unknown, unknown][] = [
  ["number", "num", 0, (w) => value(w), 0.5],
  ["simple slider", "num", PackFlags.SIMPLE_NUMSLIDERS, (w) => value(w), 0.5],
  ["check", "check", 0, (w) => value(w), true],
  ["enum", "mode", 0, (w) => w.getAttribute("name"), "B"],
  ["flags", "flags", 0, () => undefined, undefined],
  ["vector", "vec", 0, () => undefined, undefined],
  ["color", "color", 0, (w) => Array.from(value(w) as Vector4), [0.25, 0.5, 0.75, 1]],
  ["curve", "curve", 0, () => undefined, undefined],
];

describe("a read-only property's widget", () => {
  test.each(CASES)("%s is disabled, shows the value, and writes nothing", async (...c) => {
    const [, path, packflag, read, shown] = c;
    const widget = build(path, packflag);
    await settle();
    expect(widget.disabled).toBe(true);
    if (shown !== undefined) {
      expect(read(widget)).toEqual(shown);
    }

    const before = model();
    await poke(widget);
    expect(model()).toBe(before);
    expect(ctx.toolstack.length).toBe(0);
    if (shown !== undefined) {
      expect(read(widget)).toEqual(shown);
    }
  });

  test("a string keeps its label", () => {
    const widget = build("name");
    expect(widget.tagName).toBe("LABEL-X");
  });

  test("a writable property's widget is not disabled", () => {
    expect(build("free").disabled).toBe(false);
  });

  test("an enum dropdown stays disabled after its path resolves", async () => {
    const widget = build("mode");
    ctx.mode = 2;
    ctx.api.notifyChange();
    flushPathNotifications();
    await settle();
    expect(widget.disabled).toBe(true);
  });
});

describe("a read-only colour", () => {
  test("is drawn in its colour, under the disabled veil", async () => {
    const widget = build("color") as unknown as ColorPickerButton;
    await settle();
    drawn = [];
    widget._redraw();

    const shown = drawn.slice(drawn.lastIndexOf("clear") + 1);
    const swatch = shown.indexOf(color2css(ctx.color));
    expect(swatch).toBeGreaterThanOrEqual(0);
    expect(shown.indexOf(widget.getDefault("DisabledVeil") as string)).toBeGreaterThan(swatch);
  });
});

describe("a read-only curve", () => {
  test("refuses a write through a path below it", () => {
    const widget = build("curve") as unknown as Curve1DWidget;
    const deg = (ctx.curve.generators.active as unknown as BSplineCurve).deg;
    widget.setPathValue(ctx as never, "curve.active.deg", deg - 1);
    expect((ctx.curve.generators.active as unknown as BSplineCurve).deg).toBe(deg);
    expect(ctx.toolstack.length).toBe(0);
  });

  test("its tools refuse", async () => {
    const before = model();
    for (const tool of [
      "curve1d.reset_bspline()",
      `curve1d.bspline_add_point(dataPath="curve" x=0.5 y=0.5)`,
    ]) {
      const path = tool.includes("dataPath") ? tool : tool.replace("()", `(dataPath="curve")`);
      await expect(ctx.api.execTool(ctx as never, path)).rejects.toThrow(/read-only/);
    }
    expect(model()).toBe(before);
    expect(ctx.toolstack.length).toBe(0);
  });
});
