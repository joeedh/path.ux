import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DataAPI, DataPathError } from "../../scripts/path-controller/controller/controller";
import type { NumSlider } from "../../scripts/widgets/ui_numsliders";
import { FakeModel, mount, open, refresh, settle, stubDom, Root } from "./support";

let model: FakeModel;
let ctx: never;
let root: Root;
let api: DataAPI<never>;
let unmount: () => void;

beforeAll(stubDom);

beforeEach(() => {
  model = new FakeModel();
  const opened = open(model);
  ({ api, unmount } = opened);
  root = opened.ctx;
  ctx = opened.ctx as never;
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("a mounted model", () => {
  test("answers resolve, get, set and describe under its prefix", () => {
    expect(api.getValue(ctx, "doc.x")).toBe(0.0123456);
    const found = api.resolvePath(ctx, "doc.loc[1]")!;
    expect(found.subkey).toBe(1);
    expect(found.value).toBe(2);
    expect(found.prop).toBe(found.dpath.data);
    api.setValue(ctx, "doc.loc[1]", 9);
    expect(model.values.loc).toEqual([1, 9, 3]);
    expect(model.log).toEqual(["set loc[1] 9 undefined"]);
    // the root's own member of the same name is another value
    expect(api.getValue(ctx, "x")).toBe(5);
  });

  test("hears the run of a write that names one", () => {
    api.setValue(ctx, "doc.x", 1, undefined, "a:1");
    expect(model.log).toEqual(["set x 1 a:1"]);
  });

  test("is found under a leading slash, and the bare prefix is its empty path", () => {
    expect(api.modelOf("/doc.x")).toEqual({ model, path: "x" });
    expect(api.modelOf("doc")).toEqual({ model, path: "" });
    expect(api.getValue(ctx, "/doc.x")).toBe(0.0123456);
    expect(api.resolvePath(ctx, "/doc.x")?.prop).toBeDefined();
    api.setValue(ctx, "/doc.x", 1);
    expect(model.values.x).toBe(1);
  });

  test("isn't asked about a name that only starts with its prefix", () => {
    expect(api.modelOf("docs.x")).toBeUndefined();
    expect(api.modelOf("docs")).toBeUndefined();
  });

  test("a missing path resolves to undefined and leaves the model's reason", () => {
    expect(api.resolvePath(ctx, "doc.nope")).toBeUndefined();
    expect(api.lastResolveError).toContain('no "nope" in the document');
    expect(api.validPath(ctx, "doc.nope")).toBe(false);
    expect(api.resolvePath(ctx, "doc.gone")).toBeUndefined();
    expect(api.lastResolveError).toContain('"gone"');
    expect(api.validPath(ctx, "doc.x")).toBe(true);
    expect(() => api.setValue(ctx, "doc.gone", 1)).toThrow(DataPathError);
  });

  test("gives descriptions and fills in a missing UI name from the path", () => {
    expect(api.getDescription(ctx, "doc.x")).toBe("X");
    expect(api.resolvePath(ctx, "doc.loc[0]")!.prop!.uiname).toBe("Loc");
    const { prop } = api.resolvePath(ctx, "doc.count")!;
    prop!.uiname = undefined as never;
    expect(api.resolvePath(ctx, "doc.count")!.prop!.uiname).toBe("Count");
    api.resolvePath(ctx, "doc.mode")!.prop!.description = "How it works";
    expect(api.getDescription(ctx, "doc.mode")).toBe("How it works");
  });

  test("resolving reads no value until something asks for it", () => {
    const found = api.resolvePath(ctx, "doc.x")!;
    expect(model.calls.getValue).toBeUndefined();
    expect(found.value).toBe(0.0123456);
    expect(model.calls.getValue).toBe(1);
    model.getValue = () => {
      throw new Error("busy");
    };
    expect(found.value).toBeUndefined();
  });

  test("a read doesn't ask for a description", () => {
    api.getValue(ctx, "doc.x");
    expect(model.calls.describe).toBeUndefined();
  });

  test("a rootStruct skips the mounts", () => {
    const def = api.getStruct(root.constructor);
    expect(api.resolvePath(ctx, "x", false, def)?.value).toBe(5);
    const other = { doc: { x: 42 } };
    const st = api.mapStruct(class Other {}, true);
    const inner = st.struct("doc", "doc", "doc");
    inner.float("x", "x");
    expect(api.getValue(other as never, "doc.x", st as never)).toBe(42);
    api.setValue(other as never, "doc.x", 43, st);
    expect(other.doc.x).toBe(43);
    expect(model.log).toEqual([]);
  });
});

describe("a refusal", () => {
  test("of any kind comes out as a DataPathError with its cause", () => {
    const cause = new Error("Busy");
    model.refuse = cause;
    let caught: unknown;
    try {
      api.setValue(ctx, "doc.x", 1);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DataPathError);
    expect((caught as Error).message).toBe("Busy");
    expect((caught as Error).cause).toBe(cause);
  });

  test("that is a DataPathError already comes out as it is", () => {
    model.refuse = new DataPathError("no");
    expect(() => api.setValue(ctx, "doc.x", 1)).toThrow(model.refuse);
  });

  test("a read-only property is refused without asking the model", () => {
    expect(() => api.setValue(ctx, "doc.locked", 1)).toThrow(DataPathError);
    expect(model.log).toEqual([]);
  });

  test("false written to an enum key does nothing, and to a flag key clears it", () => {
    api.setValue(ctx, "doc.mode[B]", false);
    expect(model.log).toEqual([]);
    api.setValue(ctx, "doc.mode[C]", true);
    expect(model.values.mode).toBe(2);
    api.setValue(ctx, "doc.flags[P]", false);
    expect(model.values.flags).toBe(0);
  });
});

describe("mounting", () => {
  test("throws for a taken prefix, a root member or a path", () => {
    expect(() => api.mountModel("doc", model)).toThrow(/already mounted/);
    expect(() => api.mountModel("vec", model)).toThrow(/root struct/);
    expect(() => api.mountModel("a.b", model)).toThrow(/identifier/);
    // names every object inherits aren't members
    api.mountModel("constructor", model)();
  });

  test("a root struct set later can't have a mounted model's prefix as a member", () => {
    const late = new DataAPI<never>();
    const def = late.mapStruct(Root);
    def.float("x", "x");
    late.mountModel("x", model);
    expect(() => late.setRoot(def)).toThrow(/root struct/);
    expect(() => (late.rootContextStruct = def)).toThrow(/root struct/);
    expect(late.rootContextStruct).toBeUndefined();
  });

  test("a plain error from describe makes the path unresolved, with the model's reason", () => {
    model.describe = () => {
      throw new Error("ScriptError: Busy");
    };
    expect(api.resolvePath(ctx, "doc.x")).toBeUndefined();
    expect(api.lastResolveError).toContain("ScriptError: Busy");
  });

  test("a read without a context says so", () => {
    expect(() => api.getValue("doc.x" as never, "doc.x")).toThrow(/forgot to pass context/);
  });

  test("unmounting twice leaves a model mounted in between", () => {
    unmount();
    expect(api.modelOf("doc.x")).toBeUndefined();
    api.mountModel("doc", model);
    unmount();
    expect(api.modelOf("doc.x")).toBeDefined();
  });

  test("a write wakes the watchers of the full path", async () => {
    const seen: unknown[] = [];
    const watcher = api.watch(ctx, "doc.x", (value) => seen.push(value));
    await settle();
    api.setValue(ctx, "/doc.x", 2);
    await settle();
    expect(seen).toEqual([0.0123456, 2]);
    watcher.remove();
  });

  test("a live widget disables when its model is removed and comes back with it", async () => {
    const slider = await mount<NumSlider<never>>(root, "numslider-x", "doc.x");
    expect(slider.disabled).toBe(false);
    expect(slider.value).toBe(0.0123456);
    unmount();
    await settle();
    expect(slider.disabled).toBe(true);
    model.values.x = 4;
    api.mountModel("doc", model);
    await refresh(slider);
    expect(slider.disabled).toBe(false);
    expect(slider.value).toBe(4);
  });
});
