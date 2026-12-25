import {
  ArrayBufferProperty,
  BoolProperty,
  EnumProperty,
  FlagProperty,
  FloatArrayProperty,
  FloatProperty,
  IntProperty,
  ListProperty,
  Mat4Property,
  QuatProperty,
  ReportProperty,
  StringProperty,
  StringSetProperty,
  type ToolPropertyBase,
  Vec2Property,
  Vec3Property,
  Vec4Property,
} from "../../scripts/path-controller/toolsys/toolprop";
import { Curve1D } from "../../scripts/path-controller/curve/curve1d";
import { Curve1DProperty } from "../../scripts/path-controller/curve/curve1d_toolprop";
import { Matrix4 } from "../../scripts/path-controller/util/vectormath";

type AnyProperty = ToolPropertyBase<any>;

/** One property class, as its constructor leaves it and with every field it uses changed. */
interface PropertyCase {
  fresh: () => AnyProperty;
  changed: () => AnyProperty;
}

function common<P extends AnyProperty>(prop: P): P {
  prop.apiname = "api_name";
  prop.uiname = "Shown Name";
  prop.description = "What it is for";
  prop.icon = 11;
  prop.icon2 = 12;
  prop.access.assign({ private: true, readOnly: true, optional: true, noDefault: true });
  prop.access.assign({ undo: false, saveLastValue: false, realtime: false });
  prop.wasSet = true;
  return prop;
}

type NumericProperty = IntProperty | FloatProperty | Vec2Property | Vec3Property | Vec4Property;

function numeric<P extends NumericProperty>(prop: P): P {
  common(prop);
  prop.numeric.ui.sliderStyle = "simple";
  prop.units.ui.editAsBaseUnit = true;
  prop.units.assign({ base: "meter", display: "foot" });
  prop.numeric.assign({ range: [-8, 24], uiRange: [-2, 6] });
  prop.numeric.assign({ step: 0.25, stepIsRelative: true });
  prop.numeric.assign({ expRate: 1.75, slideSpeed: 2.5, sliderDisplayExp: 3 });
  return prop;
}

function places<P extends NumericProperty>(prop: P, decimalPlaces: number): P {
  prop.numeric.decimalPlaces = decimalPlaces;
  return prop;
}

function vector<P extends Vec2Property | Vec3Property | Vec4Property>(prop: P): P {
  places(numeric(prop), 2);
  prop.numeric.ui.assign({ sliderStyle: "roller", uniformSlider: true });
  prop.addDescriptions({ 0: "Across", 1: "Up" });
  prop.units.dimension = "color";
  return prop;
}

function enumLike<P extends EnumProperty | FlagProperty>(prop: P): P {
  common(prop);
  prop.enum.ui.assign({ useIcons: true, checkboxes: true });
  prop.addUINames({ ONE: "First" }).addDescriptions({ TWO: "The second one" });
  prop.addIcons({ ONE: 3, TWO: 4 }).addIcons2({ ONE: 5, TWO: 6 });
  return prop;
}

function text<P extends StringProperty | ReportProperty>(prop: P): P {
  common(prop);
  prop.text.ui.assign({ multiline: true, richText: true });
  prop.text.assign({ richTextFormat: "markdown", idleTimeout: 750 });
  return prop;
}

function curve() {
  const c = new Curve1D();
  c.setGenerator("EquationCurve");
  return c;
}

/**
 * Every built-in property class. A number field is changed only on a class that shows numbers,
 * although the format has a place for one on every property.
 */
export const PROPERTY_CASES: Record<string, PropertyCase> = {
  BoolProperty: { fresh: () => new BoolProperty(), changed: () => common(new BoolProperty(true)) },
  IntProperty: {
    fresh  : () => new IntProperty(),
    changed: () => {
      const prop = places(numeric(new IntProperty(7)), 2);
      prop.integer.radix = 16;
      return prop;
    },
  },
  FloatProperty: {
    fresh  : () => new FloatProperty(),
    changed: () => places(numeric(new FloatProperty(0.75)), 2),
  },
  StringProperty: {
    fresh  : () => new StringProperty(),
    changed: () => text(new StringProperty("some text")),
  },
  ReportProperty: {
    fresh  : () => new ReportProperty(),
    changed: () => text(new ReportProperty("a report")),
  },
  EnumProperty: {
    fresh  : () => new EnumProperty(),
    changed: () => enumLike(new EnumProperty("TWO", { enum: { ONE: 1, TWO: 2, FOUR: 4 } })),
  },
  FlagProperty: {
    fresh  : () => new FlagProperty(),
    changed: () => enumLike(new FlagProperty(5, { enum: { ONE: 1, TWO: 2, FOUR: 4 } })),
  },
  Vec2Property: {
    fresh  : () => new Vec2Property(),
    changed: () => vector(new Vec2Property([1, 2])),
  },
  Vec3Property: {
    fresh  : () => new Vec3Property(),
    changed: () => vector(new Vec3Property([1, 2, 3])),
  },
  Vec4Property: {
    fresh  : () => new Vec4Property(),
    changed: () => vector(new Vec4Property([1, 2, 3, 4])),
  },
  QuatProperty: {
    fresh  : () => new QuatProperty(),
    changed: () => {
      const prop = common(new QuatProperty([0.5, 0.5, 0.5, 0.5]));
      prop.numeric.ui.sliderStyle = "simple";
      prop.numeric.assign({ range: [-1, 1], uiRange: [-0.5, 0.5] });
      prop.numeric.assign({ step: 0.25, stepIsRelative: true });
      prop.numeric.assign({ expRate: 1.75, decimalPlaces: 2 });
      return prop;
    },
  },
  Mat4Property: {
    fresh  : () => new Mat4Property(),
    changed: () => common(new Mat4Property(new Matrix4().translate(1, 2, 3))),
  },
  FloatArrayProperty: {
    fresh  : () => new FloatArrayProperty(),
    changed: () => common(new FloatArrayProperty([1, 2.5, -3])),
  },
  ArrayBufferProperty: {
    fresh  : () => new ArrayBufferProperty(),
    changed: () => common(new ArrayBufferProperty(new Uint8Array([1, 2, 250]).buffer)),
  },
  ListProperty: {
    fresh  : () => new ListProperty(new IntProperty()),
    changed: () => common(new ListProperty(new IntProperty(1, { range: [-8, 24] }), [2, 3])),
  },
  StringSetProperty: {
    fresh  : () => new StringSetProperty(),
    changed: () => common(new StringSetProperty(["a", "c"], { values: ["a", "b", "c"] })),
  },
  Curve1DProperty: {
    fresh  : () => new Curve1DProperty(),
    changed: () => common(new Curve1DProperty(curve())),
  },
};
