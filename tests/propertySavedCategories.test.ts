import { describe, expect, test } from "vitest";
import {
  Access,
  Category,
  EnumProperty,
  type FieldsOf,
  FloatProperty,
  IntProperty,
  ListProperty,
  Numeric,
  type OptionsOf,
  QuatProperty,
  StringSetProperty,
  ToolPropertyBase,
  Vec3Property,
} from "../scripts/path-controller/toolsys/toolprop";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import { oldProperties, readerOf, refusal } from "./support/oldPropertyFiles";
import {
  type Carrier,
  CARRIERS,
  NoSuperProperty,
  ReadsFirstProperty,
} from "./support/propertyCarriers";
import { differences, propertyState, rounded } from "./support/propertyState";
import { TRIPS, trips } from "./support/roundTrips";

// What a file holds of a property's categories, and what a load does with a file whose categories
// are not the ones of the class

type AnyProperty = ToolPropertyBase<any>;
type Loadable = new () => AnyProperty;
type CategoryJSON = Record<string, unknown> & { _structName: string };
interface PropertyJSON {
  schemaVersion: number;
  categories: CategoryJSON[];
}

const jsonOf = (prop: object) =>
  JSON.parse(JSON.stringify(nstructjs.writeJSON(prop))) as PropertyJSON;
const namesOf = (prop: object) => jsonOf(prop).categories.map(({ _structName }) => _structName);
const read = <P extends AnyProperty>(json: object, cls: new () => P): P =>
  nstructjs.readJSON(structuredClone(json), cls);

/** Reads `json` after a migration, which has to leave it valid. */
function migrate<P extends AnyProperty>(json: object, cls: new () => P): P {
  const copy = structuredClone(json);
  nstructjs.migrateJSON(copy, cls, { version: 0 });
  expect(refusal(copy, cls)).toBe("");
  return nstructjs.readJSON(copy, cls);
}

/** Saves `prop` as binary with the struct scripts of `schema`, and reads it with them. */
function readWithSchema<P extends AnyProperty>(prop: P, schema: string): P {
  const data = new Uint8Array(readerOf(schema).writeObject([], prop));
  return readerOf(schema).readObject(new DataView(data.buffer), prop.constructor as Loadable) as P;
}

const schema = () => nstructjs.write_scripts(nstructjs.manager, true);

describe.each(Object.keys(TRIPS) as (keyof typeof TRIPS)[])("a save and a load, by %s", (trip) => {
  test.each(Object.entries(CARRIERS))("%s", async (_name, carrier: Carrier) => {
    const statesOf = (object: object) =>
      Object.values(carrier.properties(object)).map((prop) => propertyState(prop));
    const object = await carrier.build();
    const wrong = differences(rounded(statesOf(object)), rounded(statesOf(TRIPS[trip](object))));
    // a file has the text "undefined" for no name, which only the base class turns back
    const expected = object instanceof NoSuperProperty ? ["0.apiname"] : [];
    expect(wrong).toEqual(expected);
  });
});

describe("what version 2 lost", () => {
  test("a number is as exact as the app gave it", () => {
    for (const trip of trips) {
      const { numeric } = trip(new FloatProperty(0.3, { step: 0.1, range: [-0.7, 0.3] }));
      expect(numeric.step).toBe(0.1);
      expect(numeric.range).toEqual([-0.7, 0.3]);
      expect(trip(new FloatProperty(0.3)).getValue()).toBe(0.3);
    }
  });

  test("a unit has any dimension", () => {
    for (const trip of trips) {
      const { units } = trip(new FloatProperty(1, { dimension: "length", base: "meter" }));
      expect(units.dimension).toBe("length");
      expect(units.base).toBe("meter");
      expect(units.display).toBeUndefined();
    }
  });

  test("the components of a vector have icons", () => {
    for (const trip of trips) {
      const { vector } = trip(new Vec3Property([1, 2, 3]).addIcons({ 0: 7, 2: 9 }));
      expect(vector.icons).toEqual({ 0: 7, 2: 9 });
      expect(vector.descriptions).toBeUndefined();
      expect(vector.arity).toBe(3);
    }
  });

  test("a set of strings has names, descriptions and icons", () => {
    const options = {
      values      : ["a", "b"],
      uiNames     : { a: "First" },
      descriptions: { b: "The second" },
      icons       : { a: 3 },
      icons2      : { a: 4 },
    };
    for (const trip of trips) {
      const { stringSet } = trip(new StringSetProperty("a", options));
      expect(stringSet.values).toEqual({ a: "a", b: "b" });
      expect(stringSet.uiNames).toEqual({ a: "First", b: "B" });
      expect(stringSet.descriptions).toEqual({ b: "The second" });
      expect(stringSet.icons).toEqual({ a: 3 });
      expect(stringSet.icons2).toEqual({ a: 4 });
    }
  });

  test("a quaternion has its slide speed", () => {
    for (const trip of trips) {
      const { numeric } = trip(new QuatProperty([0, 0, 0, 1], { slideSpeed: 3 }));
      expect(numeric.slideSpeed).toBe(3);
    }
  });

  test("a list can have no template", () => {
    for (const trip of trips) {
      const list = trip(new ListProperty());
      expect(list.elements.template).toBeUndefined();
      expect(list.value).toEqual([]);
    }
  });
});

test("an enum has the key of each value after a load", () => {
  for (const trip of trips) {
    const prop = trip(new EnumProperty(1, { enum: { A: 0, B: 1 }, descriptions: { A: "One" } }));
    expect(prop.enum.keys).toEqual({ 0: "A", 1: "B" });
    expect(prop.enum.given).toEqual(new Set(["A"]));
  }
});

test("a load does not make a field a choice", () => {
  for (const trip of trips) {
    const { numeric, access } = trip(new FloatProperty(1, { step: 0.5, decimalPlaces: 2 }));
    expect([...numeric.explicit]).toEqual(["decimalPlaces"]);
    expect([...access.explicit]).toEqual([]);
  }
});

describe("the version of the layout", () => {
  test("is the current one after a class read the fields before the base class", () => {
    const old = TRIPS.binary(new ReadsFirstProperty(2));
    expect(old.schemaVersion).toBe(3);
    expect(jsonOf(old).schemaVersion).toBe(3);
  });

  test("old JSON that was not migrated is refused", () => {
    const { json } = oldProperties.properties["FloatProperty, changed"];
    expect(() => read(json as object, FloatProperty)).toThrow(/FloatProperty.*migrateJSON/s);
  });
});

class Audio extends Category<number> {
  static readonly key = "audio";
  static readonly fields: FieldsOf<Audio> = {
    channel: { type: "int", default: 0 },
    gain   : { type: "float", default: 1 },
  };
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
savedCategories.Audio {
  channel : int;
  gain    : double;
}`
  );
  declare channel: number;
  declare gain: number;
}

/** Has no struct. */
class Note extends Category<number> {
  static readonly key = "note";
  static readonly fields: FieldsOf<Note> = { words: { type: "string", default: "" } };
  declare words: string;
}

const APP_CATEGORIES = [Access, Numeric, Audio, Note] as const;

class AppProperty extends ToolPropertyBase<number, "savedCategories.app", typeof APP_CATEGORIES> {
  static readonly type = "savedCategories.app";
  static categories = APP_CATEGORIES;
  static categoryDefaults = { audio: { gain: 0.5 }, numeric: { step: 2 } };
  static STRUCT = nstructjs.inlineRegister(this, `savedCategories.AppProperty { data : double; }`);

  declare audio: Audio;
  declare note: Note;
  declare numeric: Numeric;

  constructor(value = 0, options?: OptionsOf<typeof APP_CATEGORIES>) {
    super(options);
    this.data = value;
  }
}

describe("an app's category", () => {
  const build = () => new AppProperty(4, { channel: 6, words: "unsaved", range: [0, 8] });

  test("is saved when it has a struct", () => {
    expect(namesOf(build())).toEqual([
      "toolprop.Access",
      "toolprop.Numeric",
      "savedCategories.Audio",
    ]);
    for (const trip of trips) {
      const prop = trip(build());
      expect(prop.audio.channel).toBe(6);
      expect(prop.audio.gain).toBe(0.5);
      expect(prop.note.words).toBe("");
      expect(prop.numeric.range).toEqual([0, 8]);
    }
  });
});

describe("a file whose categories are not the ones of the class", () => {
  test("a category that the class no longer has is dropped", () => {
    const json = jsonOf(new FloatProperty(2, { range: [0, 4] }));
    json.categories.unshift(jsonOf(new AppProperty()).categories[2]);

    for (const load of [read, migrate]) {
      const prop = load(json, FloatProperty);
      expect(prop.numeric.range).toEqual([0, 4]);
      expect("audio" in prop).toBe(false);
      expect(namesOf(prop)).not.toContain("savedCategories.Audio");
    }
  });

  test("a category that the file lacks has the defaults of the class", () => {
    const json = jsonOf(new IntProperty(2, { range: [0, 4] }));
    json.categories = json.categories.filter((c) => c._structName !== "toolprop.UnitSpec");

    for (const load of [read, migrate]) {
      const prop = load(json, IntProperty);
      expect(prop.numeric.range).toEqual([0, 4]);
      expect(prop.units.base).toBe("none");
    }
  });

  test("a binary file that lacks one gives the defaults too", () => {
    const prop = new IntProperty(2, { base: "meter", range: [0, 4] });
    const [access, numeric] = prop.categories;
    Object.defineProperty(prop, "categories", { value: [access, numeric] });

    const loaded = TRIPS.binary(prop);
    expect(loaded.numeric.range).toEqual([0, 4]);
    expect(loaded.units.base).toBe("none");
  });

  test("a category with an unknown struct is dropped from a binary file", () => {
    class Gone extends Audio {}
    nstructjs.manager.add_class(Gone, "savedCategories.Gone");
    const prop = new AppProperty(4, { range: [0, 8] });
    const [access, numeric] = prop.categories;
    Object.defineProperty(prop, "categories", {
      value: [new Gone().assign({ channel: 6 }), access, numeric],
    });
    const data = new Uint8Array(nstructjs.manager.writeObject([], prop));
    const scripts = schema();
    nstructjs.manager.unregister(Gone);

    const loaded = readerOf(scripts).readObject(new DataView(data.buffer), AppProperty);
    expect(loaded.numeric.range).toEqual([0, 8]);
    expect(loaded.audio.channel).toBe(0);
  });

  test("JSON with an unknown struct is refused", () => {
    const json = jsonOf(new AppProperty());
    json.categories[2]._structName = "savedCategories.Gone";
    expect(() => read(json, AppProperty)).toThrow();
    expect(refusal(json, AppProperty)).not.toBe("");
  });

  test("a category gets the field that its file was saved without", () => {
    const json = jsonOf(new AppProperty(4, { channel: 6, step: 3 }));
    delete json.categories[1].step;
    delete json.categories[2].gain;
    delete (json.categories[1].ui as Record<string, unknown>).uniformSlider;

    for (const load of [read, migrate]) {
      const prop = load(json, AppProperty);
      expect(prop.numeric.step).toBe(2);
      expect(prop.audio.channel).toBe(6);
      expect(prop.audio.gain).toBe(0.5);
      expect(prop.numeric.ui.uniformSlider).toBe(false);
    }

    const without = schema().replace(/^ *gain .*\n/m, "");
    const prop = readWithSchema(new AppProperty(4, { channel: 6, gain: 9 }), without);
    expect(prop.audio.channel).toBe(6);
    expect(prop.audio.gain).toBe(0.5);
  });
});
