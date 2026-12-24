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
  PropFlags,
  PropSubTypes,
  QuatProperty,
  ReportProperty,
  StringProperty,
  StringSetProperty,
  type ToolProperty,
  Vec2Property,
  Vec3Property,
  Vec4Property,
} from "../../scripts/path-controller/toolsys/toolprop";
import { Curve1D } from "../../scripts/path-controller/curve/curve1d";
import { Curve1DProperty } from "../../scripts/path-controller/curve/curve1d_toolprop";
import { Matrix4 } from "../../scripts/path-controller/util/vectormath";

type AnyProperty = ToolProperty<any>;

/** One property class, as its constructor leaves it and with every field it uses changed. */
interface PropertyCase {
  fresh: () => AnyProperty;
  changed: () => AnyProperty;
}

const { PRIVATE, READ_ONLY, NO_UNDO, NO_DEFAULT, NO_REALTIME, OPTIONAL } = PropFlags;

/** The flags any property may carry, with `SAVE_LAST_VALUE` cleared. */
const ANY_FLAGS = PRIVATE | READ_ONLY | NO_UNDO | NO_DEFAULT | NO_REALTIME | OPTIONAL;

function common<P extends AnyProperty>(prop: P, flags = 0): P {
  prop.apiname = "api_name";
  prop.setUIName("Shown Name").setDescription("What it is for");
  prop.setIcon(11).setIcon2(12);
  prop.setFlag(ANY_FLAGS | flags);
  prop.wasSet = true;
  return prop;
}

type NumericProperty = IntProperty | FloatProperty | Vec2Property | Vec3Property | Vec4Property;

function numeric<P extends NumericProperty>(prop: P, flags: number = PropFlags.SIMPLE_SLIDER): P {
  common(prop, flags | PropFlags.EDIT_AS_BASE_UNIT);
  prop.setRange(-8, 24).setUIRange(-2, 6);
  prop.setBaseUnit("meter").setDisplayUnit("foot");
  prop.setRelativeStep(0.25).setExpRate(1.75).setSlideSpeed(2.5).setSliderDisplayExp(3);
  return prop;
}

function vector<P extends Vec2Property | Vec3Property | Vec4Property>(prop: P): P {
  numeric(prop, PropFlags.FORCE_ROLLER_SLIDER).setDecimalPlaces(2);
  prop.uniformSlider().addDescriptions({ 0: "Across", 1: "Up" });
  prop.subtype = PropSubTypes.COLOR;
  return prop;
}

function enumLike<P extends EnumProperty | FlagProperty>(prop: P): P {
  common(prop, PropFlags.USE_ICONS | PropFlags.FORCE_ENUM_CHECKBOXES);
  prop.addUINames({ ONE: "First" }).addDescriptions({ TWO: "The second one" });
  prop.addIcons({ ONE: 3, TWO: 4 }).addIcons2({ ONE: 5, TWO: 6 });
  return prop;
}

function text<P extends StringProperty | ReportProperty>(prop: P): P {
  common(prop);
  prop.setMultiline(true).setRichText("markdown").setIdleTimeout(750);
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
      const prop = numeric(new IntProperty(7));
      prop.numeric.decimalPlaces = 2;
      prop.setRadix(16);
      return prop;
    },
  },
  FloatProperty: {
    fresh  : () => new FloatProperty(),
    changed: () => numeric(new FloatProperty(0.75)).setDecimalPlaces(2),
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
      const prop = common(new QuatProperty([0.5, 0.5, 0.5, 0.5]), PropFlags.SIMPLE_SLIDER);
      prop.setRange(-1, 1).setUIRange(-0.5, 0.5).setRelativeStep(0.25);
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
    changed: () => common(new ListProperty(new IntProperty(1).setRange(-8, 24), [2, 3])),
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
