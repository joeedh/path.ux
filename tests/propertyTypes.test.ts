import { describe, expect, expectTypeOf, test } from "vitest";
import nstructjs from "../scripts/path-controller/util/struct";
import { getTempProp } from "../scripts/path-controller/controller/controller_base";
import { Curve1DProperty } from "../scripts/path-controller/curve/curve1d_toolprop";
import * as toolprop from "../scripts/path-controller/toolsys/toolprop";
import { SAVED_TYPES } from "../scripts/path-controller/toolsys/props/type_ids";
import type { ToolProperty } from "../scripts/path-controller/toolsys/toolprop";

const { FloatProperty, isBuiltin, ToolPropertyBase } = toolprop;

/** Each class with its tag and the number that files hold for it. */
const builtins: [new () => toolprop.ToolPropertyBase, ToolProperty["type"], number][] = [
  [toolprop.IntProperty, "int", 1],
  [toolprop.StringProperty, "string", 2],
  [toolprop.BoolProperty, "bool", 4],
  [toolprop.EnumProperty, "enum", 8],
  [toolprop.FlagProperty, "flag", 16],
  [toolprop.FloatProperty, "float", 32],
  [toolprop.Vec2Property, "vec2", 64],
  [toolprop.Vec3Property, "vec3", 128],
  [toolprop.Vec4Property, "vec4", 256],
  [toolprop.Mat4Property, "mat4", 512],
  [toolprop.QuatProperty, "quat", 1024],
  [toolprop.ListProperty, "list", 4096],
  [toolprop.StringSetProperty, "stringSet", 8192],
  [Curve1DProperty, "curve", 16384],
  [toolprop.FloatArrayProperty, "floatArray", 32768],
  [toolprop.ReportProperty, "report", 65536],
  [toolprop.ArrayBufferProperty, "arrayBuffer", 131072],
];

const read = <T extends object>(cls: new () => T, data: number[]) =>
  nstructjs.readObject(new DataView(new Uint8Array(data).buffer), cls) as T;

/** A property as an app defines one. */
class Tint extends ToolPropertyBase<number, "test.tint"> {
  static readonly type = "test.tint";
  static STRUCT = nstructjs.inlineRegister(this, `test.Tint { data : float; }`);

  constructor(value = 0) {
    super();
    this.data = value;
  }

  copyTo(b: this): void {
    super.copyTo(b);
    b.data = this.data;
  }
}

describe("the type of a property", () => {
  test.each(builtins)("%o is %s, and %i in a file", (cls, tag, id) => {
    const prop = new cls();
    expect(prop.type).toBe(tag);
    expect(prop.copy().type).toBe(tag);
    expect(isBuiltin(prop)).toBe(true);
    expect((prop.toJSON() as { type: number }).type).toBe(id);
    expect(Object.values(SAVED_TYPES)).toContain(id);
  });

  test("the list above has every number a file can hold", () => {
    expect(builtins.map(([, , id]) => id)).toEqual(
      Object.values(SAVED_TYPES).sort((a, b) => a - b)
    );
  });

  test("an app's class has its own tag, and 0 in a file", () => {
    const prop = new Tint(3);
    expect(prop.type).toBe("test.tint");
    expect(isBuiltin(prop)).toBe(false);
    expect((prop.toJSON() as { type: number }).type).toBe(0);
  });

  test("a loaded property has the tag of its class, not the number from the file", () => {
    for (const make of [() => new FloatProperty(2), () => new Tint(2)]) {
      const prop: toolprop.ToolPropertyBase = make();
      const out: number[] = [];
      nstructjs.writeObject(out, prop);
      const back = read(prop.constructor as new () => toolprop.ToolPropertyBase, out);
      expect([back.type, back.data]).toEqual([prop.type, 2]);
    }
  });

  test("a subclass keeps the type of its class", () => {
    class Percent extends FloatProperty {}
    const prop = new Percent(1);
    expect(prop.type).toBe("float");
    expect(isBuiltin(prop)).toBe(true);
  });

  test("narrows a built-in to its class", () => {
    const value = (prop: ToolProperty) => {
      if (prop.type === "vec3") {
        expectTypeOf(prop).toEqualTypeOf<toolprop.Vec3Property>();
      } else if (prop.type === "int") {
        expectTypeOf(prop.integer.radix).toEqualTypeOf<number>();
      }
    };
    value(new toolprop.IntProperty());

    const any: toolprop.ToolPropertyBase = new toolprop.IntProperty();
    if (isBuiltin(any)) {
      expectTypeOf(any).toExtend<ToolProperty>();
    }
  });
});

describe("a temporary property", () => {
  test("is of the class asked for, an app's too, and one of 32", () => {
    const first = getTempProp(Tint);
    expect(first).toBeInstanceOf(Tint);
    expect(getTempProp(Tint)).not.toBe(first);
    expect(getTempProp(FloatProperty)).toBeInstanceOf(FloatProperty);

    const seen = new Set(Array.from({ length: 64 }, () => getTempProp(Tint)));
    expect(seen.size).toBe(32);
  });
});
