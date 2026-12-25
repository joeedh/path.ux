import { beforeAll, describe, expect, test } from "vitest";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import "../scripts/pathux";
import type { Container } from "../scripts/core/ui";
import { DataAPI, DataFlags } from "../scripts/path-controller/controller/controller";
import { pathAccess } from "../scripts/path-controller/controller/controller_abstract";
import { DataPathSetOp } from "../scripts/path-controller/controller/controller_ops";
import { flushPathNotifications } from "../scripts/path-controller/controller/pathwatch";
import { Curve1D } from "../scripts/path-controller/curve/curve1d";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import {
  FloatProperty,
  type ToolPropertyBase,
  Vec4Property,
} from "../scripts/path-controller/toolsys/toolprop";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { Vector3, Vector4 } from "../scripts/path-controller/util/vectormath";

/** Doubles as the data-api root, since path resolution starts at the context. */
class Ctx {
  num = 1;
  stored = 5;
  text = "a";
  vec = new Vector3([1, 2, 3]);
  color = new Vector4([0, 0, 0, 1]);
  items = [1, 2, 3];
  curve = new Curve1D();
  quiet = new Curve1D();
  fixed = new Curve1D();
  state = {};
  api: DataAPI;
  toolstack: ToolStack;
  screen = {} as never;

  constructor() {
    this.api = new DataAPI();
    const st = this.api.mapStruct(Ctx, true);
    st.float("num", "num", "Number");
    st.float("num", "computed", "Computed").customGetSet<Ctx>(
      function () {
        return this.dataref.stored;
      },
      function (value) {
        this.dataref.stored = value;
      }
    );
    st.string("text", "whole", "Whole").fullSaveUndo();
    st.vec3("vec", "vec", "Vector").noUndo();
    st.color3("vec", "rgb", "RGB");
    st.color4("color", "rgba", "RGBA");
    st.curve1d("curve", "curve", "Curve");
    st.curve1d("quiet", "quiet", "Quiet").noUndo();
    st.curve1d("fixed", "fixed", "Fixed").readOnly();
    st.arrayList("items", "items", st, "Items", "Items").noUndo().readOnly();
    this.api.rootContextStruct = st as never;
    buildToolSysAPI(this.api, false);
    this.toolstack = new ToolStack(this as never);
  }

  toLocked() {
    return this;
  }

  resolve(path: string) {
    return this.api.resolvePath(this as never, path)!;
  }
}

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

describe("what may be done with the value at a path", () => {
  test("is what its property says", () => {
    const ctx = new Ctx();
    expect(pathAccess(ctx.resolve("num"))).toEqual({ readOnly: false, undo: true });
    expect(pathAccess(ctx.resolve("vec"))).toEqual({ readOnly: false, undo: false });
    expect(pathAccess(ctx.resolve("vec[0]"))).toEqual({ readOnly: false, undo: false });
    expect(pathAccess(ctx.resolve("fixed"))).toEqual({ readOnly: true, undo: true });
  });

  test("is no more than the property that the path continues past allows", () => {
    const ctx = new Ctx();
    expect(pathAccess(ctx.resolve("curve.clipToRange"))).toEqual({ readOnly: false, undo: true });
    expect(pathAccess(ctx.resolve("quiet.clipToRange"))).toEqual({ readOnly: false, undo: false });
    expect(pathAccess(ctx.resolve("fixed.clipToRange"))).toEqual({ readOnly: true, undo: true });
  });

  test("is everything for a path that has no property, and for a list", () => {
    const ctx = new Ctx();
    expect(pathAccess(undefined)).toEqual({ readOnly: false, undo: true });
    expect(pathAccess(ctx.resolve("items"))).toEqual({ readOnly: false, undo: true });
  });

  test("an icon checkbox under a property without undo makes no undo step", () => {
    const ctx = new Ctx();
    const con = UIBase.createElement("colframe-x") as unknown as Container;
    document.body.appendChild(con);
    con.ctx = ctx as never;
    const undoOf = (path: string) => {
      const check = UIBase.createElement("iconcheck-x");
      check.setAttribute("datapath", path);
      con.add(check as never);
      check.flushUpdate();
      flushPathNotifications();
      return check.useDataPathUndo;
    };
    expect(undoOf("curve.clipToRange")).toBe(true);
    expect(undoOf("quiet.clipToRange")).toBe(false);
    con.remove();
  });
});

describe("what only the data path knows", () => {
  test("a getter and a setter are marked on the path, and not on its property", () => {
    const ctx = new Ctx();
    const { dpath, prop } = ctx.resolve("computed");
    expect(dpath.flag & DataFlags.USE_CUSTOM_GETSET).toBeTruthy();
    expect(prop!.flag).toBe(new FloatProperty().flag);

    expect(ctx.api.getValue(ctx as never, "computed")).toBe(5);
    ctx.api.setValue(ctx as never, "computed", 7);
    expect([ctx.stored, ctx.num]).toEqual([7, 1]);
  });

  test("the length of a list, which has no path of its own, can still be read", () => {
    const ctx = new Ctx();
    expect(ctx.api.getValue(ctx as never, "items.length")).toBe(3);
    expect(() => ctx.api.setValue(ctx as never, "items.length", 1)).toThrow("read only");
  });

  test("a set op saves the whole app where the path asks for it", () => {
    const ctx = new Ctx();
    const saves = (path: string, value: unknown) =>
      DataPathSetOp.create(ctx as never, path, value, 0)!.inputs.fullSaveUndo.getValue();
    expect(saves("whole", "b")).toBe(true);
    expect(saves("num", 2)).toBe(false);
  });
});

describe("a color", () => {
  test("is a dimension of the units", () => {
    expect(new Vec4Property().units.dimension).toBeUndefined();
    expect(new Vec4Property().isColor().units.dimension).toBe("color");
    expect(new Vec4Property([0, 0, 0, 1], { dimension: "color" }).copy().units.dimension).toBe(
      "color"
    );
    const ctx = new Ctx();
    for (const path of ["rgb", "rgba"]) {
      expect((ctx.resolve(path).prop as Vec4Property).units.dimension).toBe("color");
    }
  });

  test("is saved as the subtype that files have always had", () => {
    const color: ToolPropertyBase = new Vec4Property().isColor();
    const plain = new Vec4Property();
    expect(color.toJSON().subtype).toBe(1);
    expect(plain.toJSON().subtype).toBeUndefined();
    expect(plain.loadJSON(color.toJSON() as never).units.dimension).toBe("color");
    expect(plain.loadJSON(new Vec4Property().toJSON() as never).units.dimension).toBeUndefined();
  });
});
