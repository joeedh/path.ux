import { describe, expect, expectTypeOf, test } from "vitest";
import {
  Access,
  Category,
  type FieldsOf,
  FloatProperty,
  IntProperty,
  ListProperty,
  type OptionsOf,
  PropFlags,
  PropTypes,
  ToolProperty,
} from "../scripts/path-controller/toolsys/toolprop";

type Span = [number, number];

/** A category with a field of each kind, and one read from two attributes. */
class Sound extends Category<number> {
  static readonly key = "sound";
  static readonly fields: FieldsOf<Sound> = {
    span: {
      type   : "object",
      default: [0, 10],
      attrs: (dom, from) => {
        const at = (name: string, i: 0 | 1) =>
          dom.hasAttribute(name) ? parseFloat(dom.getAttribute(name)!) : from[i];
        return dom.hasAttribute("min") || dom.hasAttribute("max")
          ? [at("min", 0), at("max", 1)]
          : undefined;
      },
    },
    volume: { type: "float", default: 0.5, attrs: true },
    muted : { type: "bool", default: false, attrs: true },
    names : { type: "object", default: {} },
    hidden: { type: "int", default: 3 },
  };

  declare span: Span;
  declare volume: number;
  declare muted: boolean;
  declare names: Record<string, string>;
  declare hidden: number;
}

/** A property as an app defines one, with a category of its own. */
class SoundProperty extends ToolProperty<number, number, typeof SoundProperty.categories> {
  static PROP_TYPE_ID = 1 << 30;
  static categories = [Access, Sound] as const;
  declare sound: Sound;

  constructor(value = 0, options?: OptionsOf<typeof SoundProperty.categories>) {
    super(options);
    this.data = value;
  }

  copyTo(b: this): void {
    super.copyTo(b);
    b.data = this.data;
  }
}

/** An app's property that says nothing about categories. */
class PlainProperty extends ToolProperty<string> {
  static PROP_TYPE_ID = 1 << 29;
}

function element(attrs: Record<string, string>) {
  const dom = document.createElement("div");
  for (const name in attrs) {
    dom.setAttribute(name, attrs[name]);
  }
  return dom;
}

describe("a category", () => {
  test("starts at its defaults, with nothing chosen and nothing shared", () => {
    const a = new Sound();
    expect(a.span).toEqual([0, 10]);
    expect(a.explicit.size).toBe(0);
    a.span[0] = 5;
    a.names.x = "y";
    expect(new Sound().span).toEqual([0, 10]);
    expect(new Sound().names).toEqual({});
  });

  test("a field that is assigned is a choice, and a loaded one is not", () => {
    const a = new Sound();
    a.volume = 0.7;
    a.load({ muted: true });
    a.assign({ hidden: 4, span: undefined });
    expect([a.volume, a.muted, a.hidden]).toEqual([0.7, true, 4]);
    expect(Array.from(a.explicit)).toEqual(["volume", "hidden"]);
    expect(a.span).toEqual([0, 10]);
  });

  test("merge takes what was not chosen, and does not pass choices on", () => {
    const from = new Sound().assign({ volume: 0.9, span: [1, 2] });
    const to = new Sound().assign({ volume: 0.1 });
    to.merge(from);
    expect([to.volume, to.span]).toEqual([0.1, [1, 2]]);
    expect(Array.from(to.explicit)).toEqual(["volume"]);
    expect(to.span).not.toBe(from.span);
  });

  test("copy keeps the values and the choices, in objects of its own", () => {
    const a = new Sound().assign({ names: { x: "y" } });
    const b = a.copy();
    expect(b).toBeInstanceOf(Sound);
    expect(b.names).toEqual({ x: "y" });
    expect(b.names).not.toBe(a.names);
    b.volume = 1;
    expect(Array.from(a.explicit)).toEqual(["names"]);
    expect(Array.from(b.explicit)).toEqual(["names", "volume"]);
  });

  test("reads the attributes its table names", () => {
    expect(Sound.readAttrs(element({}))).toEqual({});
    expect(Sound.readAttrs(element({ volume: "0.25", muted: "", hidden: "9" }))).toEqual({
      volume: 0.25,
      muted : true,
    });
    expect(Sound.readAttrs(element({ muted: "false" }))).toEqual({ muted: false });
  });

  test("an attribute that sets one end of a range leaves the other to the property", () => {
    const from = new Sound().assign({ span: [-5, 5] });
    expect(Sound.readAttrs(element({ min: "0" }), from)).toEqual({ span: [0, 5] });
    expect(Sound.readAttrs(element({ max: "20" }))).toEqual({ span: [0, 20] });
  });
});

describe("a property's categories", () => {
  test("every property has access, whatever its class says", () => {
    const prop = new PlainProperty({ apiname: "plain", readOnly: true });
    expect(prop.has(Access)).toBe(true);
    expect(prop.access.readOnly).toBe(true);
    expect([prop.type, prop.apiname, prop.uiname, prop.icon2]).toEqual([1 << 29, "plain", "", -1]);
  });

  test("a class that lists categories without Access is refused", () => {
    class Bad extends ToolProperty<number> {
      static categories = [Sound];
    }
    expect(() => new Bad()).toThrow("Bad.categories must include Access");
  });

  test("the constructor's options reach the category that has them", () => {
    const prop = new SoundProperty(2, { volume: 0.8, undo: false, description: "a sound" });
    expect([prop.sound.volume, prop.access.undo, prop.description]).toEqual([
      0.8,
      false,
      "a sound",
    ]);
    expect(Array.from(prop.sound.explicit)).toEqual(["volume"]);
    expect(Array.from(prop.access.explicit)).toEqual(["undo"]);
  });

  test("copy gives the new property categories of its own", () => {
    const prop = new SoundProperty(2, { volume: 0.8 }).setReadOnly();
    const copy = prop.copy() as SoundProperty;
    expect([copy.sound.volume, copy.access.readOnly, copy.getValue()]).toEqual([0.8, true, 2]);
    expect(copy.sound).not.toBe(prop.sound);
    expect(copy.access).not.toBe(prop.access);
    expect(copy.sound.explicit.has("volume")).toBe(true);
  });

  test("copyTo keeps the category objects its target already has", () => {
    const target = new SoundProperty();
    const { sound } = target;
    new SoundProperty(1, { volume: 0.3 }).copyTo(target);
    expect(target.sound).toBe(sound);
    expect(sound.volume).toBe(0.3);
  });

  test("has() narrows to the category's member and value", () => {
    const prop: ToolProperty = new SoundProperty(3);
    expect(prop.has(Sound)).toBe(true);
    if (prop.has(Sound)) {
      expectTypeOf(prop.sound).toEqualTypeOf<Sound>();
      expectTypeOf(prop.getValue()).toEqualTypeOf<number>();
    }
    expect(new PlainProperty().has(Sound)).toBe(false);

    // @ts-expect-error a class that gives its set can only be asked about that set
    new SoundProperty().has(class extends Category {});
    // @ts-expect-error neither the base options nor the class's categories have this
    new SoundProperty(0, { loudness: 1 });
  });
});

describe("the flag bits", () => {
  const bits: [
    keyof typeof PropFlags,
    "readOnly" | "private" | "optional" | "undo" | "saveLastValue" | "realtime" | "noDefault",
    boolean,
  ][] = [
    ["READ_ONLY", "readOnly", true],
    ["PRIVATE", "private", true],
    ["OPTIONAL", "optional", true],
    ["NO_UNDO", "undo", false],
    ["SAVE_LAST_VALUE", "saveLastValue", true],
    ["NO_REALTIME", "realtime", false],
    ["NO_DEFAULT", "noDefault", true],
  ];

  test.each(bits)("%s is access.%s", (bit, field, whenSet) => {
    const prop = new IntProperty();
    prop.flag |= PropFlags[bit];
    expect(prop.access[field]).toBe(whenSet);
    prop.flag &= ~PropFlags[bit];
    expect(prop.access[field]).toBe(!whenSet);
    prop.access[field] = whenSet;
    expect(prop.flag & PropFlags[bit]).toBe(PropFlags[bit]);
  });

  test("a new property only saves its last value", () => {
    expect(new FloatProperty().flag).toBe(PropFlags.SAVE_LAST_VALUE);
    expect(new ListProperty(new IntProperty()).flag).toBe(0);
  });

  test("bits that no category holds are kept, an app's own among them", () => {
    const mine = 1 << 25;
    const prop = new FloatProperty(
      0,
      "",
      "",
      "",
      mine | PropFlags.SIMPLE_SLIDER | PropFlags.NO_UNDO
    );
    prop.access.undo = true;
    const kept = mine | PropFlags.SIMPLE_SLIDER | PropFlags.SAVE_LAST_VALUE;
    expect(prop.flag).toBe(kept);
    expect(prop.copy().flag).toBe(kept);
    prop.flag = 0;
    expect(prop.flag).toBe(0);
  });
});

test("an app's first registered type id is not a built-in's", () => {
  class First extends ToolProperty<number> {}
  const id = ToolProperty.register(First);
  expect(Object.entries(PropTypes).filter(([name, v]) => v === id && name !== "First")).toEqual([]);
  expect(new First().type).toBe(id);

  // what an app that has not moved to the options object yet may still do, through an `any`
  class Old extends First {
    constructor(type: any) {
      super(type);
    }
  }
  expect(new Old(id).type).toBe(id);
});
