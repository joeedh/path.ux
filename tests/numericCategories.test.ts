import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import "../scripts/pathux";
import { Container } from "../scripts/core/ui";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { flushPathNotifications } from "../scripts/path-controller/controller/pathwatch";
import {
  FloatProperty,
  Integer,
  IntProperty,
  Numeric,
  QuatProperty,
  StringProperty,
  UnitSpec,
  Vec3Property,
  Vector,
} from "../scripts/path-controller/toolsys/toolprop";
import { FLAG_BITS } from "../scripts/path-controller/toolsys/props/flag_bits";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { Vector3 } from "../scripts/path-controller/util/vectormath";
import type { TextBox } from "../scripts/widgets/ui_textbox";
import type { NumSlider, NumSliderWithTextBox } from "../scripts/widgets/ui_numsliders";
import type { VectorPanel } from "../scripts/widgets/ui_widgets2";

describe("the numeric categories of a property", () => {
  test("each kind of number has the ones that fit it", () => {
    const keys = (prop: object) =>
      ["numeric", "integer", "vector", "quaternion", "units"].filter((key) => key in prop);
    expect(keys(new IntProperty())).toEqual(["numeric", "integer", "units"]);
    expect(keys(new FloatProperty())).toEqual(["numeric", "units"]);
    expect(keys(new Vec3Property())).toEqual(["numeric", "vector", "units"]);
    expect(keys(new QuatProperty())).toEqual(["numeric", "vector", "quaternion"]);
    expect(keys(new StringProperty())).toEqual([]);
  });

  test("the constructor's options reach them, and count as choices", () => {
    const prop = new IntProperty(3, { range: [0, 8], radix: 16, base: "meter", apiname: "n" });
    expect(prop.getValue()).toBe(3);
    expect(prop.apiname).toBe("n");
    expect(prop.numeric.range).toEqual([0, 8]);
    expect(prop.integer.radix).toBe(16);
    expect(prop.units.base).toBe("meter");
    expect([...prop.numeric.explicit]).toEqual(["range"]);
  });

  test("the slider bits of the flag are the hints", () => {
    const prop = new FloatProperty(0);
    prop.numeric.ui.sliderStyle = "simple";
    prop.units.ui.editAsBaseUnit = true;
    expect(prop.flag & FLAG_BITS.SIMPLE_SLIDER).toBeTruthy();
    expect(prop.flag & FLAG_BITS.EDIT_AS_BASE_UNIT).toBeTruthy();
    prop.flag |= FLAG_BITS.FORCE_ROLLER_SLIDER;
    expect(prop.numeric.ui.sliderStyle).toBe("roller");
    prop.flag = 0;
    expect(prop.numeric.ui.sliderStyle).toBe("auto");
    expect(prop.units.ui.editAsBaseUnit).toBe(false);
  });

  test("a copy keeps every field, and which were chosen", () => {
    const float = new FloatProperty(1).setDecimalPlaces(2).setRelativeStep(0.5).copy();
    expect(float.numeric.decimalPlaces).toBe(2);
    expect(float.numeric.explicit.has("decimalPlaces")).toBe(true);
    expect(float.numeric.stepIsRelative).toBe(true);
    expect(new IntProperty(1).setRadix(2).copy().integer.radix).toBe(2);
  });

  test("a merge or a copy from one with no hints or choices takes their absence", () => {
    const widget = new Numeric();
    const linked = new Numeric();
    linked.ui.uniformSlider = true;
    widget.merge(linked);
    expect(widget.ui.uniformSlider).toBe(true);
    widget.merge(new Numeric());
    expect(widget.ui.uniformSlider).toBe(false);

    linked.step = 2;
    new Numeric().copyTo(linked);
    expect(linked.explicit.size).toBe(0);
    expect(linked.ui.uniformSlider).toBe(false);
  });

  test("a setter of a category that a property lacks does nothing", () => {
    const prop = new StringProperty("a").setUnit("pixel").setRange(0, 1).setDecimalPlaces(2);
    expect(prop.getValue()).toBe("a");
    expect("numeric" in prop || "units" in prop).toBe(false);
  });
});

/** Doubles as the data-api root, since path resolution starts at the context. */
class Model {
  size = 1.23456;
  count = 10;
  loc = new Vector3([1, 2, 3]);
  api!: DataAPI<never>;
  toolstack!: ToolStack<never>;
  state = {};
  screen = { _enterPopupSafe() {}, _exitPopupSafe() {} } as never;

  toLocked() {
    return this;
  }
}

let model: Model;
const props: { size: FloatProperty; count: IntProperty; loc: Vec3Property } = {} as never;

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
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
  model = new Model();
  const api = new DataAPI<never>();
  const def = api.mapStruct(Model);
  def.float("size", "size", "Size").range(0, 5).step(0.25).decimalPlaces(3).noUnits();
  def.int("count", "count", "Count").range(0, 100).noUnits();
  def.vec3("loc", "loc", "Location").range(0, 5).decimalPlaces(1).noUnits();
  for (const key of ["size", "count", "loc"] as const) {
    props[key] = def.pathmap[key].data as never;
  }
  api.rootContextStruct = def;
  buildToolSysAPI(api as unknown as DataAPI, false);
  model.api = api;
  model.toolstack = new ToolStack(model as never);
  model.toolstack.ctx = model as never;
});

afterEach(() => {
  document.body.innerHTML = "";
});

function mount<T>(tag: string, attrs: Record<string, string>): T {
  const widget = UIBase.createElement(tag);
  for (const name in attrs) {
    widget.setAttribute(name, attrs[name]);
  }
  document.body.appendChild(widget);
  widget.ctx = model as never;
  widget.checkInit();
  widget.update();
  flushPathNotifications();
  return widget as T;
}

test("every component of a vector is clamped to the range, the first one too", () => {
  for (const i of [0, 1, 2]) {
    model.api.setValue(model as never, `loc[${i}]`, 50);
  }
  expect([...model.loc]).toEqual([5, 5, 5]);
});

describe("a slider's constraints", () => {
  test("come from its property, and follow it", () => {
    const slider = mount<NumSlider>("numslider-x", { datapath: "size" });
    expect(slider.numeric.range).toEqual([0, 5]);
    expect(slider.numeric.step).toBe(0.25);
    expect(slider.numeric.explicit.size).toBe(0);
    props.size.numeric.range = [0, 7];
    slider.update();
    expect(slider.numeric.range).toEqual([0, 7]);
    expect(slider.numeric.range).not.toBe(props.size.numeric.range);
  });

  test("an attribute wins, one end of the range at a time, until it is removed", () => {
    const slider = mount<NumSlider>("numslider-x", { datapath: "size", max: "3", step: "0.5" });
    expect(slider.numeric.range).toEqual([0, 3]);
    expect(slider.numeric.step).toBe(0.5);
    slider.removeAttribute("max");
    slider.update();
    expect(slider.numeric.range).toEqual([0, 5]);
  });

  test("a value set on the slider wins over the property's", () => {
    const slider = mount<NumSlider>("numslider-x", { datapath: "size" });
    slider.numeric.range = [1, 2];
    slider.units.assign({ base: "meter", display: "meter" });
    slider.update();
    expect(slider.numeric.range).toEqual([1, 2]);
    expect(slider.numeric.step).toBe(0.25);
    expect(slider.units.base).toBe("meter");
  });

  test("an update that changes nothing reports nothing", () => {
    const slider = mount<NumSlider>("numslider-x", { datapath: "size", max: "3" });
    let changes = 0;
    const load = () => slider.loadNumConstraints(undefined, slider, () => changes++);
    load();
    expect(changes).toBe(0);
    props.size.numeric.step = 0.125;
    load();
    load();
    expect(changes).toBe(1);
  });

  test("it is an integer slider by its property or by the attribute", () => {
    const at = (attrs: Record<string, string>) => mount<NumSlider>("numslider-x", attrs);
    expect(at({ datapath: "size" }).integer).toBeUndefined();
    expect(at({ datapath: "count" }).integer).toBeInstanceOf(Integer);
    expect(at({ datapath: "size", integer: "" }).integer).toBeInstanceOf(Integer);
    expect(at({ datapath: "size", integer: "true" }).integer).toBeInstanceOf(Integer);
    expect(at({ datapath: "count", integer: "false" }).integer).toBeUndefined();
  });

  test("units and flags read from attributes", () => {
    const slider = mount<NumSlider>("numslider-x", {
      baseUnit      : "meter",
      displayUnit   : "centimeter",
      stepIsRelative: "true",
    });
    expect(slider.units.base).toBe("meter");
    expect(slider.units.display).toBe("centimeter");
    expect(slider.numeric.stepIsRelative).toBe(true);
  });

  test("decimalPlaces given to Container.slider wins over the property's", () => {
    const con = mount<Container>("container-x", {});
    const slider = con.slider("size", { decimalPlaces: 1 }) as unknown as NumSliderWithTextBox;
    slider.update();
    expect(slider.numeric.decimalPlaces).toBe(1);
  });
});

describe("a text box", () => {
  test("beside a slider shows what the slider does, and follows a change of its units", () => {
    const outer = mount<NumSliderWithTextBox>("numslider-textbox-x", { datapath: "size" });
    const box = outer._textbox as TextBox;
    expect(box.text).toBe("1.235");
    expect(outer.numeric).toBe(outer.numslider.numeric);
    outer.numeric.decimalPlaces = 1;
    outer.update();
    expect(box.text).toBe("1.2");
    outer.units.assign({ base: "meter", display: "centimeter" });
    outer.update();
    expect(box.text).toContain("cm");
  });

  test("beside a slider reads the slider's attributes", () => {
    const outer = mount<NumSliderWithTextBox>("numslider-textbox-x", {
      datapath     : "size",
      decimalPlaces: "2",
    });
    outer.update();
    expect((outer._textbox as TextBox).text).toBe("1.23");
  });

  test("in hex follows the model", () => {
    props.count.setRadix(16);
    const box = mount<TextBox>("textbox-x", { datapath: "count" });
    expect(box.text).toBe("ah");
    model.api.setValue(model as never, "count", 31);
    flushPathNotifications();
    expect(box.text).toBe("1fh");
  });
});

test("a vector panel gives its sliders its property's constraints, and later changes", () => {
  const panel = mount<VectorPanel>("vector-panel-x", { datapath: "loc" });
  panel.update();
  expect(panel.sliders).toHaveLength(3);
  expect(panel.sliders.map((s) => s.numeric.decimalPlaces)).toEqual([1, 1, 1]);
  panel.numeric.decimalPlaces = 0;
  panel.update();
  expect(panel.sliders.map((s) => s.numeric.decimalPlaces)).toEqual([0, 0, 0]);
});

test("the category classes are what has() takes", () => {
  const prop = new Vec3Property();
  expect([Numeric, Vector, UnitSpec].every((category) => prop.has(category))).toBe(true);
});
