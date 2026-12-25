import { describe, expect, expectTypeOf, test } from "vitest";
import { DataAPI, type DataStruct } from "../scripts/path-controller/controller/controller";
import { DataFlags, DataPath } from "../scripts/path-controller/controller/controller_base";
import { Curve1DProperty } from "../scripts/path-controller/curve/curve1d_toolprop";
import * as toolprop from "../scripts/path-controller/toolsys/toolprop";

const { Access, FloatProperty, Numeric, StringSetProperty, ToolPropertyBase } = toolprop;

/** A property of an app's own, which has `Numeric` and is of no built-in class. */
class Gauge extends ToolPropertyBase<
  number,
  "test.gauge",
  readonly [typeof Access, typeof Numeric]
> {
  static readonly type = "test.gauge";
  static categories = [Access, Numeric] as const;
  declare numeric: toolprop.Numeric;
}

class Model {}

const struct = (): DataStruct => new DataAPI().mapStruct(Model);
const Modes = { DRAW: 1, ERASE: 2 };

describe("a builder method", () => {
  test("sets the field of the property's category", () => {
    const st = struct();
    const float = st.float("f", "f", "F");
    const same = float
      .range(0, 5)
      .uiRange(1, 4)
      .step(0.25)
      .decimalPlaces(2)
      .expRate(1.5)
      .slideSpeed(3)
      .sliderDisplayExp(2)
      .rollerSlider()
      .baseUnit("meter")
      .displayUnit("foot")
      .editAsBaseUnit();
    expect(same).toBe(float);

    const { numeric, units } = float.data;
    expect(numeric).toMatchObject({ range: [0, 5], uiRange: [1, 4], step: 0.25, decimalPlaces: 2 });
    expect(numeric).toMatchObject({ expRate: 1.5, slideSpeed: 3, sliderDisplayExp: 2 });
    expect(numeric.stepIsRelative).toBe(false);
    expect(numeric.ui.sliderStyle).toBe("roller");
    expect([units.base, units.display, units.ui.editAsBaseUnit]).toEqual(["meter", "foot", true]);
    // which is what makes a slider round
    expect(numeric.explicit.has("decimalPlaces")).toBe(true);

    float.relativeStep(0.5).simpleSlider().noUnits();
    expect([numeric.step, numeric.stepIsRelative]).toEqual([0.5, true]);
    expect(numeric.ui.sliderStyle).toBe("simple");
    expect([units.base, units.display]).toEqual(["none", "none"]);
    float.unit("degree");
    expect([units.base, units.display]).toEqual(["degree", "degree"]);

    expect(st.int("i", "i").radix(16).data.integer.radix).toBe(16);
    expect(st.vec3("v", "v").uniformSlider().data.numeric.ui.uniformSlider).toBe(true);
  });

  test("sets what every property has", () => {
    const path = struct().bool("b", "b").description("Turns it on").icon(3).icon2(4);
    path.readOnly().noUndo();
    expect(path.data).toMatchObject({ description: "Turns it on", icon: 3, icon2: 4 });
    expect([path.data.access.readOnly, path.data.access.undo]).toEqual([true, false]);
    expect(path.flag & DataFlags.READ_ONLY).toBeTruthy();
  });

  test("names, describes and draws the items of an enum, flags or a string set", () => {
    const st = struct();
    const set = new StringSetProperty([], { values: Object.keys(Modes) });
    for (const items of [
      st.enum("e", "e", Modes).checkStrip().icons({ DRAW: 5 }).icons2({ DRAW: 6 }).data.enum,
      st.flags("g", "g", Modes).icons({ DRAW: 5 }).icons2({ DRAW: 6 }).data.enum,
      st.fromToolProp("s", set).icons({ DRAW: 5 }).icons2({ DRAW: 6 }).data.stringSet,
    ]) {
      expect([items.icons.DRAW, items.icons2.DRAW]).toEqual([5, 6]);
      expect(items.uiNames).toEqual({ DRAW: "Draw", ERASE: "Erase" });
    }

    const path = st.enum("e2", "e2", Modes).uiNames({ ERASE: "Rub" }).descriptions({ DRAW: "Ink" });
    expect(path.data.enum.uiNames).toEqual({ DRAW: "Draw", ERASE: "Rub" });
    expect(path.data.enum.hasDescription("DRAW")).toBe(true);
    expect(path.data.enum.hasDescription("ERASE")).toBe(false);
  });

  test("describes the components of a vector", () => {
    const path = struct().vec2("v", "v").descriptions({ 0: "Across" }).icons({ 1: 7 });
    expect(path.data.vector.descriptions).toEqual({ 0: "Across" });
    expect(path.data.vector.icons).toEqual({ 1: 7 });
  });

  test("dynamicMeta gives the callback the property as its own class", () => {
    const path = struct().enum("e", "e", Modes);
    path.dynamicMeta((prop) => {
      expectTypeOf(prop).toEqualTypeOf<toolprop.EnumProperty>();
      prop.updateDefinition({ ONLY: 9 });
    });
    path.data.checkMeta();
    expect(path.data.enum.values).toEqual({ ONLY: 9 });
  });

  test("a range without an end is refused, for JavaScript", () => {
    const path = struct().float("f", "f");
    expect(() => path.range(0, undefined as never)).toThrow("cannot be undefined");
    expect(() => path.uiRange(undefined as never, 1)).toThrow("cannot be undefined");
  });

  test("makes a list read only, though a list has no categories", () => {
    const path = struct().list("l", "l", { getLength: () => 0 } as never);
    expect(path.readOnly().flag & DataFlags.READ_ONLY).toBeTruthy();
  });
});

describe("the type of a path", () => {
  test("has the class of its property", () => {
    const st = struct();
    expectTypeOf(st.bool("a", "a").data).toEqualTypeOf<toolprop.BoolProperty>();
    expectTypeOf(st.int("b", "b").data).toEqualTypeOf<toolprop.IntProperty>();
    expectTypeOf(st.float("c", "c").step(1).data).toEqualTypeOf<toolprop.FloatProperty>();
    expectTypeOf(st.color4("d", "d", "D").data).toEqualTypeOf<toolprop.Vec4Property>();
    expectTypeOf(st.textblock("e", "e").data).toEqualTypeOf<toolprop.StringProperty>();
    expectTypeOf(st.enum("f", "f", Modes).data).toEqualTypeOf<toolprop.EnumProperty>();
    expectTypeOf(st.flags("g", "g", Modes).data).toEqualTypeOf<toolprop.FlagProperty>();
    expectTypeOf(st.curve1d("h", "h").data).toEqualTypeOf<Curve1DProperty>();
    expect(st.color3("i", "i", "I").data.units.dimension).toBe("color");
  });

  test("has the methods of the categories that the class has", () => {
    const st = struct();
    const text = st.string("s", "s");
    // each of these is a type error, and throws where nothing checks the types
    // @ts-expect-error: a string has no range
    expect(() => text.range(0, 1)).toThrow();
    // @ts-expect-error: a string has no unit
    expect(() => text.noUnits()).toThrow();
    // @ts-expect-error: a float has no radix
    expect(() => st.float("f", "f").radix(2)).toThrow();
    // @ts-expect-error: an int is not a choice of items
    expect(() => st.int("i", "i").checkStrip()).toThrow();
    // @ts-expect-error: a boolean has no items
    expect(() => st.bool("b", "b").uiNames({})).toThrow();
    const list = st.list("l", "l", { getLength: () => 0 } as never);
    // @ts-expect-error: a list is not a property
    expect(() => list.noUndo()).toThrow();
    const unknown: DataPath = st.float("g", "g");
    // @ts-expect-error: nothing says what this path is to
    unknown.range(0, 1);
  });

  test("covers a class of an app's own", () => {
    const path = struct().fromToolProp("level", new Gauge()).range(0, 3).noUndo();
    expect(path.data.numeric.range).toEqual([0, 3]);
    expectTypeOf(path.data).toEqualTypeOf<Gauge>();
    // @ts-expect-error: the class does not list UnitSpec
    expect(() => path.noUnits()).toThrow();
  });

  test("fromToolProp has the property's value type", () => {
    const path = struct().fromToolProp("size", new FloatProperty(1));
    path.customGetSet(
      () => 2,
      function (value) {
        expectTypeOf(value).toEqualTypeOf<number>();
      }
    );
    // @ts-expect-error: a float is not a string
    path.customGet(() => "2");
  });
});

test("a property has no setters but those of its value", () => {
  const setters = new Set<string>();
  for (const cls of [...Object.values(toolprop), Curve1DProperty]) {
    if (typeof cls !== "function" || !(cls.prototype instanceof ToolPropertyBase)) {
      continue;
    }
    for (
      let proto = cls.prototype;
      proto !== Object.prototype;
      proto = Object.getPrototypeOf(proto)
    ) {
      for (const name of Object.getOwnPropertyNames(proto)) {
        if (/^set[A-Z]/.test(name)) {
          setters.add(name);
        }
      }
    }
  }
  expect([...setters].sort()).toEqual(["setListItem", "setValue"]);
});
