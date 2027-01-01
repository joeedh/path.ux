import { beforeEach, describe, expect, test, vi } from "vitest";

import { DataAPI, DataList } from "../scripts/path-controller/controller/controller";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import { DataPath, DataTypes } from "../scripts/path-controller/controller/controller_base";
import { Curve1D } from "../scripts/path-controller/curve/curve1d";
import "../scripts/path-controller/curve/curve1d_api";
import { ToolPropertyBase } from "../scripts/path-controller/toolsys/toolprop";
import { Vector3 } from "../scripts/path-controller/util/vectormath";

// What DataAPI.resolvePath returns for every kind of step a path can take. Each result is written
// out in full, since callers read all of its fields

class Inner {
  depth = 7;
}

class Item {
  constructor(
    public id: number,
    public name: string
  ) {}
  pos = new Vector3([1, 2, 3]);
  inner = new Inner();
}

class Special {
  size = 4;
}

class Doc {
  num = 5;
  deep = { nest: { num: 11 } };
  inner = new Inner();
  gone: Inner | undefined;
  mode = 2;
  flags = 5;
  secretMode = 1;
  secretFlags = 2;
  pos = new Vector3([10, 20, 30]);
  items = [new Item(3, "a"), new Item(9, "b")];
  active: Item | undefined = this.items[1];
  curve = new Curve1D();
  thing: object | undefined = new Special();
  named = 1;
}

class Ctx {
  doc = new Doc();
}

const MODES = { RED: 1, GREEN: 2, BLUE: 4 };

interface Names {
  [name: string]: unknown;
}

let ctx: Ctx;
let api: DataAPI;

function build(): DataAPI {
  const made = new DataAPI();

  const inner = made.mapStruct(Inner, true, "Inner");
  inner.float("depth", "depth");

  const item = made.mapStruct(Item, true, "Item");
  item.int("id", "id");
  item.string("name", "name");
  item.vec3("pos", "pos");
  item.struct("inner", "inner", "Inner", inner);

  const special = made.mapStruct(Special, true, "Special");
  special.float("size", "size");

  const doc = made.mapStruct(Doc, true, "Doc");
  doc.float("num", "num");
  doc.float("deep.nest.num", "deepNum");
  doc.struct("inner", "inner", "Inner", inner);
  doc.struct("gone", "gone", "Gone", inner);
  doc.struct("", "self", "Self", doc);
  doc.struct("inner", "gotInner", "Got", inner).customGet(function (this: { dataref: Doc }) {
    return this.dataref.inner;
  });
  doc.enum("mode", "mode", MODES);
  doc.flags("flags", "flags", MODES);
  doc.enum("secretMode", "gotMode", MODES).customGet(function (this: { dataref: Doc }) {
    return this.dataref.secretMode;
  });
  doc.enum("secretMode", "textMode", MODES).customGet(() => "BLUE" as unknown as number);
  doc.flags("secretFlags", "gotFlags", MODES).customGet(function (this: { dataref: Doc }) {
    return this.dataref.secretFlags;
  });
  doc.float("num", "throwing").customGet(() => {
    throw new Error("the getter failed");
  });
  doc.vec3("pos", "pos");
  doc.curve1d("curve", "curve");
  doc.dynamicStruct("thing", "thing", "Thing", inner);
  doc.dynamicStruct("thing", "gotThing", "GotThing").customGet(function (this: { dataref: Doc }) {
    return this.dataref.thing;
  });
  doc.int("named", "named").uiNameGetter(function (this: ToolPropertyBase) {
    return "named at " + (this as unknown as { datapath: string }).datapath;
  });
  doc.int("num", "ranged").customPropCallback((prop) => {
    (prop as unknown as { numeric: { range: number[] } }).numeric.range = [0, 99];
  });

  doc.list<Item[], number, Item>("items", "items", {
    getStruct: (a: DataAPI, list: Item[], key: number) =>
      list === undefined || key === undefined || list.some((i) => i.id === key)
        ? a.mapStruct(Item, false)
        : undefined,
    get      : (_a: DataAPI, list: Item[], key: number) => list?.find((i) => i.id === key),
    getLength: (_a: DataAPI, list: Item[]) => list.length,
    getKey   : (_a: DataAPI, _list: Item[], obj: Item) => obj.id,
    getActive: () => ctx.doc.active,
  } as never);
  doc.list<Item[], string, Item>("items", "byName", {
    getStruct: (a: DataAPI) => a.mapStruct(Item, false),
    get      : (_a: DataAPI, list: Item[], key: string) => list.find((i) => i.name === key),
    getLength: (_a: DataAPI, list: Item[]) => list.length,
    getKey   : (_a: DataAPI, _list: Item[], obj: Item) => obj.name,
  } as never);

  const root = made.mapStruct(Ctx, true, "Ctx");
  root.struct("doc", "doc", "Doc", doc);
  made.setRoot(root);
  return made;
}

/** The name of an object of the model, or the value itself. */
function nameOf(value: unknown): unknown {
  const { doc } = ctx;
  const names: Names = {
    ctx,
    doc,
    "doc.deep"       : doc.deep,
    "doc.deep.nest"  : doc.deep.nest,
    "doc.inner"      : doc.inner,
    "doc.pos"        : doc.pos,
    "doc.items"      : doc.items,
    "doc.items a"    : doc.items[0],
    "doc.items b"    : doc.items[1],
    "doc.items b.pos": doc.items[1].pos,
    "doc.curve"      : doc.curve,
    "doc.thing"      : doc.thing,
  };
  for (const k in names) {
    if (names[k] === value && value !== undefined) return `<${k}>`;
  }
  return typeof value === "object" && value !== null ? `<a ${value.constructor.name}>` : value;
}

function shape(path: string, ignoreExistence = false) {
  const res = api.resolvePath(ctx as unknown as ContextLike, path, ignoreExistence);
  if (res === undefined) {
    return `no result: ${api.lastResolveError}`;
  }

  const prop = res.prop as unknown;
  return {
    value  : nameOf(res.value),
    obj    : nameOf(res.obj),
    parent : nameOf(res.parent),
    key    : res.key,
    subkey : res.subkey,
    dpath  : res.dpath?.apiname,
    dstruct: res.dstruct?.name,
    prop:
      prop instanceof DataList
        ? "a DataList"
        : prop instanceof ToolPropertyBase
          ? `${prop.constructor.name} ${prop.apiname ?? ""}`
          : prop,
    ...(res.enclosing === undefined
      ? {}
      : { enclosing: [res.enclosing.path, nameOf(res.enclosing.owner)] }),
  };
}

beforeEach(() => {
  ctx = new Ctx();
  api = build();
  vi.restoreAllMocks();
});

describe("a path of members", () => {
  test("a property of a struct", () => {
    expect(shape("doc.num")).toMatchInlineSnapshot(`
      {
        "dpath": "num",
        "dstruct": "Doc",
        "key": "num",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": "FloatProperty num",
        "subkey": undefined,
        "value": 5,
      }
    `);
    expect(shape("/doc.num")).toEqual(shape("doc.num"));
  });
  test("a nested struct and its property", () => {
    expect(shape("doc.inner")).toMatchInlineSnapshot(`
      {
        "dpath": "inner",
        "dstruct": "Inner",
        "key": "inner",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": undefined,
        "subkey": undefined,
        "value": "<doc.inner>",
      }
    `);
    expect(shape("doc.inner.depth")).toMatchInlineSnapshot(`
      {
        "dpath": "depth",
        "dstruct": "Inner",
        "key": "depth",
        "obj": "<doc.inner>",
        "parent": "<doc>",
        "prop": "FloatProperty depth",
        "subkey": undefined,
        "value": 7,
      }
    `);
  });
  test("a struct with an empty path is its own owner", () => {
    expect(shape("doc.self.num")).toMatchInlineSnapshot(`
      {
        "dpath": "num",
        "dstruct": "Doc",
        "key": "num",
        "obj": "<doc>",
        "parent": "<doc>",
        "prop": "FloatProperty num",
        "subkey": undefined,
        "value": 5,
      }
    `);
  });
  test("a member whose own path has dots", () => {
    expect(shape("doc.deepNum")).toMatchInlineSnapshot(`
      {
        "dpath": "deepNum",
        "dstruct": "Doc",
        "key": "num",
        "obj": "<doc.deep.nest>",
        "parent": "<doc.deep>",
        "prop": "FloatProperty deepNum",
        "subkey": undefined,
        "value": 11,
      }
    `);
  });
  test("a struct with no value", () => {
    expect(shape("doc.gone")).toMatchInlineSnapshot(`
      {
        "dpath": "gone",
        "dstruct": "Inner",
        "key": "gone",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": undefined,
        "subkey": undefined,
        "value": undefined,
      }
    `);
    expect(shape("doc.gone.depth")).toMatchInlineSnapshot(
      `"no result: no data for doc.gone.depth"`
    );
    expect(shape("doc.gone.depth", true)).toMatchInlineSnapshot(`
      {
        "dpath": "depth",
        "dstruct": "Inner",
        "key": "depth",
        "obj": undefined,
        "parent": "<doc>",
        "prop": "FloatProperty depth",
        "subkey": undefined,
        "value": undefined,
      }
    `);
  });
  test("a struct and a property read through a getter", () => {
    expect(shape("doc.gotInner.depth")).toMatchInlineSnapshot(`
      {
        "dpath": "depth",
        "dstruct": "Inner",
        "key": "depth",
        "obj": "<doc.inner>",
        "parent": "<doc>",
        "prop": "FloatProperty depth",
        "subkey": undefined,
        "value": 7,
      }
    `);
    expect(shape("doc.gotMode")).toMatchInlineSnapshot(`
      {
        "dpath": "gotMode",
        "dstruct": "Doc",
        "key": "secretMode",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": "EnumProperty gotMode",
        "subkey": undefined,
        "value": 1,
      }
    `);
  });
  test("a getter that returns an item's name gives the item's value", () => {
    expect(shape("doc.textMode")).toMatchInlineSnapshot(`
      {
        "dpath": "textMode",
        "dstruct": "Doc",
        "key": "secretMode",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": "EnumProperty textMode",
        "subkey": undefined,
        "value": 4,
      }
    `);
  });
  test("a getter that throws leaves the value undefined", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(shape("doc.throwing")).toMatchInlineSnapshot(`
      {
        "dpath": "throwing",
        "dstruct": "Doc",
        "key": "num",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": "FloatProperty throwing",
        "subkey": undefined,
        "value": undefined,
      }
    `);
  });
  test("a dynamic struct takes the class of its value", () => {
    expect(shape("doc.thing.size")).toMatchInlineSnapshot(`
      {
        "dpath": "size",
        "dstruct": "Special",
        "key": "size",
        "obj": "<doc.thing>",
        "parent": "<doc>",
        "prop": "FloatProperty size",
        "subkey": undefined,
        "value": 4,
      }
    `);
    expect(shape("doc.gotThing.size")).toMatchInlineSnapshot(`
      {
        "dpath": "size",
        "dstruct": "Special",
        "key": "size",
        "obj": "<doc.thing>",
        "parent": "<doc>",
        "prop": "FloatProperty size",
        "subkey": undefined,
        "value": 4,
      }
    `);
  });
  test("a dynamic struct with no value falls back to the one it was given", () => {
    ctx.doc.thing = undefined;
    expect(shape("doc.thing")).toMatchInlineSnapshot(`
      {
        "dpath": "thing",
        "dstruct": "Inner",
        "key": "thing",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": undefined,
        "subkey": undefined,
        "value": undefined,
      }
    `);
    expect(shape("doc.gotThing")).toMatchInlineSnapshot(`
      {
        "dpath": "gotThing",
        "dstruct": "unnamed",
        "key": "thing",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": undefined,
        "subkey": undefined,
        "value": undefined,
      }
    `);
  });
  test("a property with a ui name getter and one with a property callback", () => {
    const named = api.resolvePath(ctx as unknown as ContextLike, "doc.named")!;
    expect(named.prop!.uiname).toBe("named at doc.named");

    const ranged = api.resolvePath(ctx as unknown as ContextLike, "doc.ranged")!;
    expect((ranged.prop as unknown as { numeric: { range: number[] } }).numeric.range).toEqual([
      0, 99,
    ]);
    expect(ranged.prop).not.toBe(ranged.dpath.data);
  });
  test("a property whose value has a struct of its own", () => {
    const res = shape("doc.curve.active");
    expect(res).toMatchInlineSnapshot(`
      {
        "dpath": "active",
        "dstruct": "curve1d.BSplineCurve",
        "enclosing": [
          "doc.curve",
          "<doc>",
        ],
        "key": "active",
        "obj": "<doc.curve>",
        "parent": "<doc>",
        "prop": undefined,
        "subkey": undefined,
        "value": "<a BSplineCurve>",
      }
    `);
  });
  test("an unknown member", () => {
    expect(shape("doc.numm")).toMatchInlineSnapshot(
      `"no result: doc.numm: unknown property "numm" (did you mean "num"?) available: byName, curve, deepNum, flags, gone, gotFlags, gotInner, gotMode, gotThing, inner, items, mode, named, num, pos, ranged, self, textMode, thing, throwing"`
    );
  });
  test("a dot after a plain property goes on in the struct that holds it", () => {
    expect(shape("doc.num.num")).toMatchInlineSnapshot(`
      {
        "dpath": "num",
        "dstruct": "Doc",
        "key": "num",
        "obj": 5,
        "parent": "<doc>",
        "prop": "FloatProperty num",
        "subkey": undefined,
        "value": undefined,
      }
    `);
  });
});

describe("an item of an enum or flags", () => {
  test("with =, ==, & and brackets, by name and by value", () => {
    for (const path of ["doc.mode=GREEN", "doc.mode==GREEN", "doc.mode=2", "doc.mode[GREEN]"]) {
      expect(shape(path), path).toMatchObject({ value: true, subkey: "GREEN", key: "mode" });
    }
    for (const path of ["doc.mode=RED", "doc.mode[RED]", "doc.mode[1]"]) {
      expect(shape(path), path).toMatchObject({ value: false, subkey: "RED" });
    }
    for (const path of ["doc.flags&RED", "doc.flags[RED]", "doc.flags&BLUE", "doc.flags[4]"]) {
      expect(shape(path), path).toMatchObject({ value: true, key: "flags" });
    }
    expect(shape("doc.flags[GREEN]")).toMatchObject({ value: false, subkey: "GREEN" });
    expect(shape("doc.flags=GREEN")).toMatchObject({ value: false, subkey: "GREEN" });
    expect(shape("doc.mode=GREEN")).toMatchInlineSnapshot(`
      {
        "dpath": "mode",
        "dstruct": "Doc",
        "key": "mode",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": "EnumProperty mode",
        "subkey": "GREEN",
        "value": true,
      }
    `);
    expect(shape("doc.flags[RED]")).toMatchInlineSnapshot(`
      {
        "dpath": "flags",
        "dstruct": "Doc",
        "key": "flags",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": "FlagProperty flags",
        "subkey": "RED",
        "value": true,
      }
    `);
  });
  test("brackets read a property that has a getter through it", () => {
    expect(shape("doc.gotMode[RED]")).toMatchObject({ value: true });
    expect(shape("doc.gotMode[BLUE]")).toMatchObject({ value: false });
    expect(shape("doc.gotFlags[GREEN]")).toMatchObject({ value: true });
    expect(shape("doc.gotFlags[RED]")).toMatchObject({ value: false });
  });
  test("a value that names no item has no subkey", () => {
    expect(shape("doc.flags[3]")).toMatchObject({ value: true, subkey: undefined });
  });
  test("an unknown item", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(shape("doc.mode=PINK")).toBe("no result: unknown value PINK");
    expect(shape("doc.flags&PINK")).toBe("no result: unknown value PINK");
    expect(shape("doc.mode[PINK]")).toBe("no result: unknown value PINK");
  });
  test("an item where the owner is missing", () => {
    (ctx as { doc: unknown }).doc = undefined;
    const res = api.resolvePath(ctx as unknown as ContextLike, "doc.mode[RED]", true);
    expect(res?.value).toBe(undefined);
    expect(res?.subkey).toBe("RED");
    expect(api.resolvePath(ctx as unknown as ContextLike, "doc.mode[RED]")).toBe(undefined);
    expect(api.lastResolveError).toMatchInlineSnapshot(`"no data for doc.mode[RED]"`);
  });
});

describe("a component of a vector", () => {
  test("by index", () => {
    expect(shape("doc.pos[1]")).toMatchInlineSnapshot(`
      {
        "dpath": "pos",
        "dstruct": "Doc",
        "key": "pos",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": "Vec3Property pos",
        "subkey": 1,
        "value": 20,
      }
    `);
    expect(shape("doc.pos")).toMatchInlineSnapshot(`
      {
        "dpath": "pos",
        "dstruct": "Doc",
        "key": "pos",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": "Vec3Property pos",
        "subkey": undefined,
        "value": "<doc.pos>",
      }
    `);
  });
});

describe("a list", () => {
  test("itself", () => {
    expect(shape("doc.items")).toMatchInlineSnapshot(`
      {
        "dpath": "items",
        "dstruct": "Doc",
        "key": "items",
        "obj": "<doc>",
        "parent": "<ctx>",
        "prop": "a DataList",
        "subkey": undefined,
        "value": "<doc.items>",
      }
    `);
  });
  test("an entry by number and by name, and what is under it", () => {
    expect(shape("doc.items[9]")).toMatchInlineSnapshot(`
      {
        "dpath": "items",
        "dstruct": "Item",
        "key": 9,
        "obj": "<doc.items>",
        "parent": "<ctx>",
        "prop": "a DataList",
        "subkey": undefined,
        "value": "<doc.items b>",
      }
    `);
    expect(shape("doc.items[9].name")).toMatchInlineSnapshot(`
      {
        "dpath": "name",
        "dstruct": "Item",
        "key": "name",
        "obj": "<doc.items b>",
        "parent": "<doc.items>",
        "prop": "StringProperty name",
        "subkey": undefined,
        "value": "b",
      }
    `);
    expect(shape("doc.items[9].pos[2]")).toMatchInlineSnapshot(`
      {
        "dpath": "pos",
        "dstruct": "Item",
        "key": "pos",
        "obj": "<doc.items b>",
        "parent": "<doc.items>",
        "prop": "Vec3Property pos",
        "subkey": 2,
        "value": 3,
      }
    `);
    expect(shape("doc.items[9].inner.depth")).toMatchInlineSnapshot(`
      {
        "dpath": "depth",
        "dstruct": "Inner",
        "key": "depth",
        "obj": "<a Inner>",
        "parent": "<doc.items b>",
        "prop": "FloatProperty depth",
        "subkey": undefined,
        "value": 7,
      }
    `);
    expect(shape("doc.byName['a'].id")).toMatchInlineSnapshot(`
      {
        "dpath": "id",
        "dstruct": "Item",
        "key": "id",
        "obj": "<doc.items a>",
        "parent": "<doc.items>",
        "prop": "IntProperty id",
        "subkey": undefined,
        "value": 3,
      }
    `);
  });
  test("an entry it does not have", () => {
    expect(shape("doc.items[4]")).toMatchInlineSnapshot(
      `"no result: doc.items[4]: list has no entry 4"`
    );
  });
  test("its length", () => {
    expect(shape("doc.items.length")).toMatchInlineSnapshot(`
      {
        "dpath": undefined,
        "dstruct": "Doc",
        "key": "length",
        "obj": "<doc.items>",
        "parent": "<doc>",
        "prop": "IntProperty ",
        "subkey": undefined,
        "value": 2,
      }
    `);
  });
  test("its length has a property of its own in each result", () => {
    const first = api.resolvePath(ctx as unknown as ContextLike, "doc.items.length")!;
    const second = api.resolvePath(ctx as unknown as ContextLike, "doc.items.length")!;
    expect(first.prop!.access.readOnly).toBe(true);

    first.prop!.uiname = "Count";
    expect(second.prop).not.toBe(first.prop);
    expect(second.prop!.uiname).not.toBe("Count");
  });
  test("its active entry, and what is under it", () => {
    expect(shape("doc.items.active")).toMatchInlineSnapshot(`
      {
        "dpath": undefined,
        "dstruct": "Item",
        "key": "items",
        "obj": "<doc.items>",
        "parent": "<ctx>",
        "prop": "a DataList",
        "subkey": undefined,
        "value": "<doc.items b>",
      }
    `);
    expect(shape("doc.items.active.name")).toMatchInlineSnapshot(`
      {
        "dpath": "name",
        "dstruct": "Item",
        "key": "name",
        "obj": "<doc.items b>",
        "parent": "<doc.items>",
        "prop": "StringProperty name",
        "subkey": undefined,
        "value": "b",
      }
    `);
    expect(shape("doc.items.active.pos[0]")).toMatchInlineSnapshot(`
      {
        "dpath": "pos",
        "dstruct": "Item",
        "key": "pos",
        "obj": "<doc.items b>",
        "parent": "<doc.items>",
        "prop": "Vec3Property pos",
        "subkey": 0,
        "value": 1,
      }
    `);
  });
  test("its active entry when there is none", () => {
    ctx.doc.active = undefined;
    expect(shape("doc.items.active")).toMatchInlineSnapshot(
      `"no result: no active elem ent for list"`
    );
    expect(shape("doc.items.active", true)).toMatchInlineSnapshot(`
      {
        "dpath": undefined,
        "dstruct": "Item",
        "key": "items",
        "obj": "<doc.items>",
        "parent": "<ctx>",
        "prop": "a DataList",
        "subkey": undefined,
        "value": undefined,
      }
    `);
    expect(shape("doc.items.active.name", true)).toMatchInlineSnapshot(`
      {
        "dpath": "name",
        "dstruct": "Item",
        "key": "name",
        "obj": undefined,
        "parent": "<doc.items>",
        "prop": "StringProperty name",
        "subkey": undefined,
        "value": undefined,
      }
    `);
  });
  test("a list with no active entry of its own", () => {
    expect(shape("doc.byName.active")).toMatchInlineSnapshot(
      `"no result: getActive not supported by this list"`
    );
  });
  test("a key on something that is no list", () => {
    expect(shape("doc.num[1]")).toMatchInlineSnapshot(`"no result: bad property, not a list"`);
  });
});

describe("resolving again", () => {
  test("from a getter that resolves another path", () => {
    const st = api.getStructByName("Doc")!;
    st.add(
      new DataPath(
        "num",
        "indirect",
        st.pathmap.num.data as ToolPropertyBase,
        DataTypes.PROP
      ).customGet(function () {
        return api.getValue(ctx as unknown as ContextLike, "doc.items[9].id");
      })
    );
    expect(shape("doc.indirect")).toMatchObject({ value: 9, key: "num" });
  });
  test("from a path given a struct to start in", () => {
    const res = api.resolvePath(
      ctx.doc as unknown as ContextLike,
      "inner.depth",
      false,
      api.getStruct(Doc)
    );
    expect(res?.value).toBe(7);
  });
});
