import { describe, expect, test } from "vitest";
import {
  ArrayBufferProperty,
  Bitfield,
  BoolProperty,
  Enum,
  EnumProperty,
  FlagProperty,
  FloatArrayProperty,
  IntProperty,
  ListProperty,
  ReportProperty,
  StringProperty,
  StringSetProperty,
  Text,
  ToolPropertyBase,
} from "../scripts/path-controller/toolsys/toolprop";
import { FLAG_BITS } from "../scripts/path-controller/toolsys/props/flag_bits";
import { Curve1DProperty } from "../scripts/path-controller/curve/curve1d_toolprop";

enum Mode {
  DRAW = 0,
  ERASE = 1,
}

const KEYS = ["text", "enum", "bitfield", "elements", "stringSet", "buffer", "curve"];
const keysOf = (prop: object) => KEYS.filter((key) => key in prop);

test("each kind of property has the categories that fit it", () => {
  expect(keysOf(new StringProperty())).toEqual(["text"]);
  expect(keysOf(new ReportProperty())).toEqual(["text"]);
  expect(keysOf(new EnumProperty())).toEqual(["enum"]);
  expect(keysOf(new FlagProperty())).toEqual(["enum", "bitfield"]);
  expect(keysOf(new ListProperty(new IntProperty()))).toEqual(["elements"]);
  expect(keysOf(new StringSetProperty())).toEqual(["stringSet"]);
  expect(keysOf(new FloatArrayProperty())).toEqual(["buffer"]);
  expect(keysOf(new ArrayBufferProperty())).toEqual(["buffer"]);
  expect(keysOf(new Curve1DProperty())).toEqual(["curve"]);
  expect(keysOf(new BoolProperty())).toEqual([]);
});

describe("a string's text category", () => {
  test("takes the constructor's options", () => {
    const prop = new StringProperty("a", { idleTimeout: 50, richTextFormat: "markdown" });
    expect(prop.getValue()).toBe("a");
    expect(prop.text.idleTimeout).toBe(50);
    expect(prop.text.richTextFormat).toBe("markdown");
  });

  test("has its hints in the flag", () => {
    const prop = new StringProperty().setMultiline(true).setRichText("markdown");
    expect(prop.flag & FLAG_BITS.MULTILINE_STRING).toBeTruthy();
    expect(prop.flag & FLAG_BITS.RICH_TEXT_STRING).toBeTruthy();
    prop.setRichText(false);
    expect(prop.flag & FLAG_BITS.RICH_TEXT_STRING).toBe(0);
    expect(prop.text.richTextFormat).toBeUndefined();
    prop.flag = 0;
    expect(prop.text.ui.multiline).toBe(false);
  });
});

describe("an enum's category", () => {
  test("takes the items and what is said of them from the constructor's options", () => {
    const prop = new EnumProperty(Mode.ERASE, {
      enum        : Mode,
      uiNames     : { DRAW: "Paint" },
      descriptions: { ERASE: "Remove paint" },
      icons       : { DRAW: 3 },
      icons2      : { DRAW: 4 },
      uiname      : "Mode",
    });
    expect(prop.getValue()).toBe(1);
    expect(prop.uiname).toBe("Mode");
    expect(prop.enum.values).toEqual({ DRAW: 0, ERASE: 1 });
    expect(prop.enum.keys).toEqual({ 0: "DRAW", 1: "ERASE" });
    expect(prop.enum.uiNames).toEqual({ DRAW: "Paint", ERASE: "Erase" });
    expect(prop.enum.descriptions).toEqual({ DRAW: "Draw", ERASE: "Remove paint" });
    expect(prop.enum.hasDescription("DRAW")).toBe(false);
    expect(prop.enum.icons).toEqual({ DRAW: 3 });
    expect(prop.enum.icons2).toEqual({ DRAW: 4 });
  });

  test("takes a list of keys, which are their own values, and starts at the first item", () => {
    const list = new EnumProperty(undefined, { enum: ["b", "a"] });
    expect(list.enum.values).toEqual({ b: "b", a: "a" });
    expect(list.getValue()).toBe("b");
    expect(new EnumProperty(undefined, { enum: { X: 5, Y: 6 } }).getValue()).toBe(5);
  });

  test("a key named like an object's own method gets a name and a description", () => {
    const prop = new EnumProperty(undefined, { enum: ["toString"] });
    expect(prop.enum.uiNames.toString).toBe(ToolPropertyBase.makeUIName("toString"));
    expect(prop.enum.descriptions.toString).toBe(ToolPropertyBase.makeUIName("toString"));
  });

  test("has its hints in the flag", () => {
    const prop = new EnumProperty(0, { enum: Mode });
    prop.enum.ui.useIcons = true;
    prop.enum.ui.checkboxes = true;
    expect(prop.flag & FLAG_BITS.USE_ICONS).toBeTruthy();
    expect(prop.flag & FLAG_BITS.FORCE_ENUM_CHECKBOXES).toBeTruthy();
  });

  test("a copy, a new definition and a new property share nothing with the first", () => {
    const prop = new EnumProperty(0, { enum: Mode });
    const taken = new EnumProperty();
    taken.updateDefinition(prop);
    for (const other of [prop.copy(), taken]) {
      other.addUINames({ DRAW: "Other" });
      other.addDescriptions({ DRAW: "Other" });
      other.addIcons({ DRAW: 9 });
      other.enum.values.EXTRA = 7;
    }
    expect(prop.enum.uiNames.DRAW).toBe("Draw");
    expect(prop.enum.descriptions.DRAW).toBe("Draw");
    expect(prop.enum.hasDescription("DRAW")).toBe(false);
    expect(prop.enum.icons).toEqual({});
    expect(prop.enum.values).toEqual({ DRAW: 0, ERASE: 1 });

    new EnumProperty().addIcons({ A: 1 });
    new EnumProperty().enum.describe({ A: "a" });
    expect(new EnumProperty().enum.icons).toEqual({});
    expect(new EnumProperty().enum.given.size).toBe(0);
  });

  test("a flag property has it as well, with Bitfield to tell the two apart", () => {
    const flag: ToolPropertyBase = new FlagProperty(3, { enum: { A: 1, B: 2 } });
    const one: ToolPropertyBase = new EnumProperty(1, { enum: { A: 1, B: 2 } });
    expect([flag.has(Enum), flag.has(Bitfield)]).toEqual([true, true]);
    expect([one.has(Enum), one.has(Bitfield)]).toEqual([true, false]);
    expect(flag.getValue()).toBe(3);
  });
});

test("has() narrows a property to the category's fields", () => {
  const props: ToolPropertyBase[] = [new StringProperty("a"), new EnumProperty(0, { enum: Mode })];
  const seen = props.map((prop) => {
    if (prop.has(Text)) {
      return prop.text.ui.multiline;
    }
    return prop.has(Enum) ? prop.enum.values.ERASE : undefined;
  });
  expect(seen).toEqual([false, 1]);
});

describe("a list's elements category", () => {
  test("holds the template, which new elements are copied from", () => {
    const template = new IntProperty(4).setRange(0, 9);
    const list = new ListProperty<IntProperty>(template, [1, 2], { apiname: "counts" });
    expect(list.apiname).toBe("counts");
    expect(list.elements.template).not.toBe(template);
    expect(list.push().numeric.range).toEqual([0, 9]);
    expect([...list]).toEqual([1, 2, 4]);
  });

  test("a copy has a template and elements of its own", () => {
    const list = new ListProperty(new IntProperty(4), [1]);
    const copy = list.copy();
    copy.elements.template!.setValue(5);
    copy.value[0].setValue(6);
    expect(list.elements.template!.getValue()).toBe(4);
    expect([...list]).toEqual([1]);
    expect([...copy]).toEqual([6]);
  });

  test("a list's last value is not kept unless its options say so", () => {
    expect(new ListProperty(new IntProperty()).access.saveLastValue).toBe(false);
    const kept = new ListProperty(new IntProperty(), [], { saveLastValue: true });
    expect(kept.access.saveLastValue).toBe(true);
  });
});

describe("a string set's category", () => {
  test("takes the strings and what is said of them from the constructor's options", () => {
    const prop = new StringSetProperty(["a"], {
      values : ["a", "b_c"],
      uiNames: { a: "First" },
      icons  : { a: 1 },
    });
    expect([...prop.getValue()]).toEqual(["a"]);
    expect(prop.stringSet.values).toEqual({ a: "a", b_c: "b_c" });
    expect(prop.stringSet.uiNames).toEqual({ a: "First", b_c: ToolPropertyBase.makeUIName("b_c") });
    expect(prop.stringSet.icons).toEqual({ a: 1 });
  });

  test("a copy keeps them, and shares nothing", () => {
    const prop = new StringSetProperty(["a"], { values: ["a", "b"] });
    const copy = prop.copy() as StringSetProperty;
    copy.addUINames({ a: "Other" });
    copy.setValue("b");
    expect([...prop.getValue()]).toEqual(["a"]);
    expect(prop.stringSet.uiNames.a).toBe("A");
    expect(copy.stringSet.values).toEqual({ a: "a", b: "b" });
  });
});
